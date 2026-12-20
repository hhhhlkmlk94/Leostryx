#!/usr/bin/env python3
"""Portable metadata regression tests; tiny fixtures only, no network/core blobs."""
import contextlib
import hashlib
import io
import json
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

HERE = Path(__file__).resolve().parent
for _path in (HERE, HERE.parent):
    if str(_path) not in sys.path:
        sys.path.insert(0, str(_path))

import gen_env_overlay_sha as env
import gen_runtime_manifest as runtime
import rebuild


class ManifestAudit(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory(prefix="leostryx-manifest-")
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name)
        self.base = self.root / "runtime"
        self.bypass = self.root / "bypass"
        self.overlay = self.root / "overlay"
        self.pkg = self.root / "pkg"
        self.apk_app = self.root / "app"
        for path in (self.base, self.bypass, self.overlay, self.pkg, self.apk_app):
            path.mkdir()
        self.manifests = {"standard": self.base / "manifest.json",
                          "bypass": self.bypass / "manifest.json"}
        self.env_manifest = self.root / "env.json"
        for module, values in ((runtime, {"ROOT": self.root, "BASE": self.base,
                                         "BYPASS": self.bypass, "MANIFESTS": self.manifests}),
                               (env, {"OVERLAY": self.overlay, "PKG": self.pkg,
                                      "MANIFEST": self.env_manifest}),
                               (rebuild, {"APP": self.apk_app})):
            for name, value in values.items():
                p = patch.object(module, name, value)
                p.start()
                self.addCleanup(p.stop)
        self.put(self.base / runtime.CORE, b"standard-fixture")
        self.put(self.bypass / runtime.CORE, b"bypass-fixture")
        self.put(self.base / "seed/a.txt", b"seed")
        for variant in self.manifests:
            files = {rel: runtime.sha256_file(path)
                     for rel, path in runtime.runtime_files(variant).items()}
            self.manifests[variant].write_text(json.dumps({
                "files": files, "generated_at": "fixed", "schema": 1}) + "\n")

    def put(self, path, content):
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(content)

    def test_overlay_hash_order_content_and_bytecode(self):
        self.put(self.overlay / "z", b"z")
        self.put(self.overlay / "a", b"a")
        expected = hashlib.sha256("".join(
            f"{hashlib.sha256(value).hexdigest()} assets/env/overlay/{name}\n"
            for name, value in (("a", b"a"), ("z", b"z"))).encode()).hexdigest()
        self.assertEqual(env.overlay_sha256(), expected)
        self.put(self.overlay / "__pycache__/a.pyc", b"not-shipped")
        self.put(self.overlay / "extra.pyc", b"not-shipped")
        self.assertEqual(env.overlay_sha256(), expected)
        self.put(self.overlay / "a", b"changed")
        self.assertNotEqual(env.overlay_sha256(), expected)

    def test_layer_token_check_is_read_only_and_write_preserves_manifest(self):
        self.put(self.overlay / "file", b"overlay")
        self.put(self.pkg / "pkg", b"package")
        self.env_manifest.write_text(
            '{"overlaySha256": "stale", "pkgSha256": "stale", "other": 1}\n')
        before = self.env_manifest.read_bytes()
        with patch("sys.argv", ["gen", "--check"]):
            self.assertEqual(env.main(), 1)
        self.assertEqual(before, self.env_manifest.read_bytes())
        with patch("sys.argv", ["gen", "--write"]):
            self.assertEqual(env.main(), 0)
        self.assertEqual(json.loads(self.env_manifest.read_text())["other"], 1)
        with patch("sys.argv", ["gen", "--check"]):
            self.assertEqual(env.main(), 0)

    def test_pkg_token_matches_files_rebuild_collect_places_in_apk(self):
        self.put(self.pkg / "pkg", b"wrapper")
        self.put(self.pkg / "lib/pkg-helper.sh", b"helper")
        self.put(self.pkg / "__pycache__/ignored.pyc", b"not-shipped")
        self.put(self.apk_app / "assets/env/pkg/pkg", b"wrapper")
        self.put(self.apk_app / "assets/env/pkg/lib/pkg-helper.sh", b"helper")
        self.put(self.apk_app / "assets/env/pkg/__pycache__/ignored.pyc", b"not-shipped")
        self.put(self.apk_app / "assets/env/pkg/ignored.pyc", b"not-shipped")
        self.put(self.pkg / "ignored.pyc", b"not-shipped")

        collected = rebuild.collect({})
        packaged = {name: path for name, path in collected.items()
                    if name.startswith("assets/env/pkg/")}
        expected = sorted("assets/env/pkg/" + p.relative_to(self.pkg).as_posix()
                          for p in env.layer_files(self.pkg))
        self.assertEqual(sorted(packaged), expected)
        self.assertEqual(env.pkg_sha256(), hashlib.sha256("".join(
            f"{hashlib.sha256(packaged[entry].read_bytes()).hexdigest()} {entry}\n"
            for entry in expected).encode()).hexdigest())
        self.put(self.pkg / "lib/pkg-helper.sh", b"changed")
        self.assertNotEqual(env.pkg_sha256(), hashlib.sha256("".join(
            f"{hashlib.sha256(packaged[entry].read_bytes()).hexdigest()} {entry}\n"
            for entry in expected).encode()).hexdigest())

    def test_runtime_noop_is_byte_identical_and_ignores_bytecode(self):
        before = self.manifests["standard"].read_bytes()
        self.put(self.base / "seed/__pycache__/extra.pyc", b"not-shipped")
        self.assertEqual(runtime.refresh("standard"), [])
        self.assertEqual(before, self.manifests["standard"].read_bytes())

    def test_runtime_check_detects_change_without_writing_then_refreshes(self):
        before = self.manifests["standard"].read_bytes()
        self.put(self.base / "seed/a.txt", b"changed")
        self.put(self.base / "seed/new.txt", b"new")
        self.assertEqual(len(runtime.refresh("standard", write=False)), 2)
        self.assertEqual(before, self.manifests["standard"].read_bytes())
        self.assertEqual(len(runtime.refresh("standard")), 2)
        self.assertEqual(runtime.refresh("standard", write=False), [])

    def test_bypass_overlay_hashes_and_missing_core_fail_closed(self):
        self.assertNotEqual(runtime.runtime_files("standard")[runtime.CORE],
                            runtime.runtime_files("bypass")[runtime.CORE])
        core = self.bypass / runtime.CORE
        self.assertEqual(core.resolve(), (self.root / "bypass/bin/liblanguage_server.so").resolve())
        core.unlink()  # Only our tiny TemporaryDirectory fixture.
        before = self.manifests["bypass"].read_bytes()
        with self.assertRaisesRegex(SystemExit, "required variant core is absent"):
            runtime.refresh("bypass")
        self.assertEqual(before, self.manifests["bypass"].read_bytes())
        self.assertEqual(runtime.refresh("bypass", write=False, source_only=True), [])
        self.assertEqual(before, self.manifests["bypass"].read_bytes())
        with self.assertRaises(ValueError):
            runtime.refresh("bypass", source_only=True)

    def test_source_only_never_ignores_missing_source(self):
        missing = self.base / "seed/a.txt"
        self.assertEqual(missing.resolve(), (self.root / "runtime/seed/a.txt").resolve())
        missing.unlink()
        with self.assertRaisesRegex(SystemExit, "listed file.*absent"):
            runtime.refresh("standard", write=False, source_only=True)

    def test_source_only_cli_requires_check_and_rejects_typo(self):
        for argv in (["gen", "--source-only"], ["gen", "--chek"],
                     ["gen", "--check", "--source-only", "--require-core"]):
            with patch("sys.argv", argv), self.assertRaises(SystemExit) as err:
                runtime.main()
            self.assertEqual(err.exception.code, 2)

    # ---- variant isolation, ignored-core wording, strict/optional checking ----

    def test_check_without_core_verifies_tracked_files_only(self):
        core = self.bypass / runtime.CORE
        core.unlink()
        before = self.manifests["bypass"].read_bytes()
        out = io.StringIO()
        with contextlib.redirect_stdout(out):
            self.assertEqual(runtime.refresh("bypass", write=False), [])
        text = out.getvalue()
        self.assertIn("core not fetched; verifying tracked files only", text)
        self.assertIn("fetch_core.py bypass", text)
        self.assertEqual(before, self.manifests["bypass"].read_bytes())

    def test_check_without_core_still_detects_stale_tracked_file(self):
        (self.base / runtime.CORE).unlink()
        self.put(self.base / "seed/a.txt", b"changed")
        before = self.manifests["standard"].read_bytes()
        out = io.StringIO()
        with contextlib.redirect_stdout(out):
            stale = runtime.refresh("standard", write=False)
        self.assertEqual([rel for rel, _old, _new in stale], ["seed/a.txt"])
        self.assertIn("core not fetched; verifying tracked files only", out.getvalue())
        self.assertEqual(before, self.manifests["standard"].read_bytes())

    def test_require_core_rejects_missing_core_with_actionable_error(self):
        # standard core exists, but bypass must never use it
        self.assertTrue((self.base / runtime.CORE).is_file())
        (self.bypass / runtime.CORE).unlink()
        before = self.manifests["bypass"].read_bytes()
        with self.assertRaises(SystemExit) as err:
            runtime.refresh("bypass", write=False, require_core=True)
        msg = str(err.exception)
        self.assertIn("bypass: required variant core is absent", msg)
        self.assertIn("Git-ignored build input", msg)
        self.assertIn("python3 tools/fetch_core.py bypass", msg)
        self.assertIn("never falls back to the standard core", msg)
        self.assertIn("--require-core", msg)
        self.assertEqual(before, self.manifests["bypass"].read_bytes())

    def test_write_missing_core_uses_same_actionable_error(self):
        (self.base / runtime.CORE).unlink()
        before = self.manifests["standard"].read_bytes()
        with self.assertRaises(SystemExit) as err:
            runtime.refresh("standard")
        msg = str(err.exception)
        self.assertIn("standard: required variant core is absent", msg)
        self.assertIn("Git-ignored build input", msg)
        self.assertIn("python3 tools/fetch_core.py standard", msg)
        self.assertIn("upstream Leostryx v3.2.6 APK", msg)
        self.assertEqual(before, self.manifests["standard"].read_bytes())

    def test_standard_check_never_reads_bypass_tree(self):
        self.put(self.bypass / "seed/bypass-only.txt", b"bypass-only")
        standard = runtime.runtime_files("standard")
        self.assertNotIn("seed/bypass-only.txt", standard)
        self.assertEqual(standard[runtime.CORE].resolve(),
                         (self.root / "runtime/bin/liblanguage_server.so").resolve())
        # Missing standard core: plain check skips it but never borrows bypass/tree files.
        (self.base / runtime.CORE).unlink()
        self.assertTrue((self.bypass / runtime.CORE).is_file())
        with contextlib.redirect_stdout(io.StringIO()):
            self.assertEqual(runtime.refresh("standard", write=False), [])
        with self.assertRaisesRegex(SystemExit, "required variant core is absent"):
            runtime.refresh("standard", write=False, require_core=True)
        listed = json.loads(self.manifests["standard"].read_text())["files"]
        self.assertEqual(listed[runtime.CORE],
                         hashlib.sha256(b"standard-fixture").hexdigest())

    def test_bypass_core_never_falls_back_to_standard(self):
        (self.bypass / runtime.CORE).unlink()
        self.assertIn(runtime.CORE, runtime.runtime_files("standard"))
        self.assertNotIn(runtime.CORE, runtime.runtime_files("bypass"))
        with self.assertRaisesRegex(SystemExit, "fetch_core\\.py bypass"):
            runtime.refresh("bypass")
        # Strict check also refuses, even though the standard core exists.
        with self.assertRaisesRegex(SystemExit, "never falls back to the standard core"):
            runtime.refresh("bypass", write=False, require_core=True)

    def test_cli_default_check_vs_require_core_and_stale(self):
        (self.bypass / runtime.CORE).unlink()
        with patch("sys.argv", ["gen", "--check", "bypass"]), \
                contextlib.redirect_stdout(io.StringIO()) as out:
            self.assertEqual(runtime.main(), 0)
        self.assertIn("core NOT verified", out.getvalue())
        with patch("sys.argv", ["gen", "--check", "--require-core", "bypass"]), \
                self.assertRaises(SystemExit) as err:
            runtime.main()
        self.assertIn("fetch_core.py bypass", str(err.exception))
        # Stale tracked file is still caught when the core is absent.
        self.put(self.bypass / "seed/a.txt", b"changed")
        with patch("sys.argv", ["gen", "--check", "bypass"]), \
                contextlib.redirect_stdout(io.StringIO()) as out, \
                contextlib.redirect_stderr(io.StringIO()):
            self.assertEqual(runtime.main(), 1)
        self.assertIn("seed/a.txt", out.getvalue())


if __name__ == "__main__":
    unittest.main()
