#!/usr/bin/env python3
"""Build metadata regression tests: cache-bust, signing/core preflight, fetch_core.

Everything uses tiny temporary fixtures; no network, no real APKs, no keystores,
no core downloads.
"""
import hashlib
import io
import json
import os
import sys
import tempfile
import unittest
import zipfile
from contextlib import redirect_stdout
from pathlib import Path
from unittest.mock import MagicMock, patch

HERE = Path(__file__).resolve().parent
for _path in (HERE, HERE.parent):
    if str(_path) not in sys.path:
        sys.path.insert(0, str(_path))

import fetch_core
import refresh_cache_bust as cb
import rebuild


def sha8(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()[:8]


class CacheBustTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory(prefix="leostryx-cachebust-")
        self.addCleanup(self.tmp.cleanup)
        self.web = Path(self.tmp.name) / "web"
        (self.web / "generated/boot").mkdir(parents=True)
        self.js = b"console.log('app');\n"
        self.css = b"body{color:red}\n"
        self.boot = b"boot();\n"
        self.helper = b"helper();\n"
        (self.web / "app.js").write_bytes(self.js)
        (self.web / "style.css").write_bytes(self.css)
        (self.web / "generated/boot/boot.js").write_bytes(self.boot)
        (self.web / "helper.js").write_bytes(self.helper)
        (self.web / "image.png").write_bytes(b"png")
        self.index_old = (
            '<script src="./app.js?v=old00000"></script>\n'
            '<link rel="stylesheet" href="./style.css?v=old11111" />\n'
            '<script src="./generated/boot/boot.js?v=old22222"></script>\n'
            '<script src="./missing.js?v=cafebabe"></script>\n'
            '<script src="https://example.com/x.js?v=remote00"></script>\n'
            '<img src="./image.png?v=keepme00">\n'
        )
        self.lazy_old = (
            'load("./helper.js?v=old33333");\n'
            'const p = "./generated/boot/boot.js?v=old22222";\n'
            'const remote = "./absent.css?v=deadbeef";\n'
            'const url = "https://example.com/a.css?v=nope";\n'
        )
        (self.web / "index.html").write_text(self.index_old, encoding="utf-8")
        (self.web / "agy_lazy.js").write_text(self.lazy_old, encoding="utf-8")

    def test_check_is_read_only_and_reports_every_stale_reference(self):
        before_index = (self.web / "index.html").read_bytes()
        before_lazy = (self.web / "agy_lazy.js").read_bytes()
        stale = cb.find_stale(self.web)
        pairs = {(doc, rel, old, new) for doc, rel, old, new in stale}
        self.assertIn(("index.html", "app.js", "old00000", sha8(self.js)), pairs)
        self.assertIn(("index.html", "style.css", "old11111", sha8(self.css)), pairs)
        self.assertIn(("index.html", "generated/boot/boot.js", "old22222", sha8(self.boot)), pairs)
        self.assertIn(("agy_lazy.js", "helper.js", "old33333", sha8(self.helper)), pairs)
        self.assertIn(("agy_lazy.js", "generated/boot/boot.js", "old22222", sha8(self.boot)), pairs)
        self.assertEqual(len(stale), 5)
        self.assertEqual(before_index, (self.web / "index.html").read_bytes())
        self.assertEqual(before_lazy, (self.web / "agy_lazy.js").read_bytes())

    def test_write_updates_only_hashes_and_is_idempotent(self):
        written = cb.apply_write(self.web)
        self.assertEqual(len(written), 5)
        index = (self.web / "index.html").read_text(encoding="utf-8")
        lazy = (self.web / "agy_lazy.js").read_text(encoding="utf-8")
        for rel, digest in (("app.js", sha8(self.js)), ("style.css", sha8(self.css)),
                            ("generated/boot/boot.js", sha8(self.boot))):
            self.assertIn(f"./{rel}?v={digest}", index)
        # Remote, missing-file and non js/css references are preserved verbatim.
        self.assertIn('src="https://example.com/x.js?v=remote00"', index)
        self.assertIn('src="./missing.js?v=cafebabe"', index)
        self.assertIn('src="./image.png?v=keepme00"', index)
        self.assertIn('"./absent.css?v=deadbeef"', lazy)
        self.assertIn('"https://example.com/a.css?v=nope"', lazy)
        self.assertIn(f'load("./helper.js?v={sha8(self.helper)}")', lazy)
        self.assertEqual(cb.find_stale(self.web), [])
        index_bytes = (self.web / "index.html").read_bytes()
        lazy_bytes = (self.web / "agy_lazy.js").read_bytes()
        self.assertEqual(cb.apply_write(self.web), [])
        self.assertEqual(index_bytes, (self.web / "index.html").read_bytes())
        self.assertEqual(lazy_bytes, (self.web / "agy_lazy.js").read_bytes())
        self.assertFalse((self.web / "index.html.tmp").exists())
        self.assertFalse((self.web / "agy_lazy.js.tmp").exists())

    def test_changed_asset_makes_reference_stale_again(self):
        cb.apply_write(self.web)
        (self.web / "app.js").write_bytes(b"console.log('changed');\n")
        stale = cb.find_stale(self.web)
        self.assertEqual(len(stale), 1)
        self.assertEqual(stale[0][0:2], ("index.html", "app.js"))
        self.assertEqual(stale[0][3], sha8(b"console.log('changed');\n"))

    def test_cli_check_then_write_then_check(self):
        with patch.object(cb, "WEB", self.web):
            with patch("sys.argv", ["refresh_cache_bust.py", "--check"]), \
                    redirect_stdout(io.StringIO()), patch("sys.stderr"):
                self.assertEqual(cb.main(), 1)
            with patch("sys.argv", ["refresh_cache_bust.py"]), \
                    redirect_stdout(io.StringIO()), patch("sys.stderr"):
                self.assertEqual(cb.main(), 1)          # no option == --check
            with patch("sys.argv", ["refresh_cache_bust.py", "--write"]), \
                    redirect_stdout(io.StringIO()) as out:
                self.assertEqual(cb.main(), 0)
                self.assertIn("updated 5 reference(s)", out.getvalue())
            with patch("sys.argv", ["refresh_cache_bust.py", "--check"]), \
                    redirect_stdout(io.StringIO()):
                self.assertEqual(cb.main(), 0)

    def test_missing_documents_are_not_an_error(self):
        empty = Path(self.tmp.name) / "empty"
        empty.mkdir()
        self.assertEqual(cb.find_stale(empty), [])
        self.assertEqual(cb.apply_write(empty), [])


class RebuildCacheBustTests(unittest.TestCase):
    def test_rebuild_check_does_not_edit_sources(self):
        with tempfile.TemporaryDirectory(prefix="leostryx-rebuild-cache-") as td:
            app = Path(td) / "app"
            web = app / "assets/web"
            web.mkdir(parents=True)
            (web / "a.js").write_text("a();\n", encoding="utf-8")
            doc = web / "index.html"
            doc.write_text('<script src="./a.js?v=bad00000"></script>\n', encoding="utf-8")
            before = doc.read_bytes()
            with patch.object(rebuild, "APP", app):
                with self.assertRaises(SystemExit) as err:
                    rebuild.refresh_index_cache_bust()
                self.assertIn("tools/refresh_cache_bust.py --write", str(err.exception))
                self.assertIn("index.html", str(err.exception))
            self.assertEqual(before, doc.read_bytes())   # build never edits sources

    def test_rebuild_check_passes_without_writing(self):
        with tempfile.TemporaryDirectory(prefix="leostryx-rebuild-cache-") as td:
            app = Path(td) / "app"
            web = app / "assets/web"
            web.mkdir(parents=True)
            (web / "a.js").write_text("a();\n", encoding="utf-8")
            doc = web / "index.html"
            digest = sha8(b"a();\n")
            doc.write_text(f'<script src="./a.js?v={digest}"></script>\n',
                           encoding="utf-8")
            before = doc.read_bytes()
            with patch.object(rebuild, "APP", app), redirect_stdout(io.StringIO()) as out:
                rebuild.refresh_index_cache_bust()
            self.assertIn("up to date", out.getvalue())
            self.assertEqual(before, doc.read_bytes())


class PreflightTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory(prefix="leostryx-preflight-")
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name)
        self.app = self.root / "app"
        self.keystore = self.root / "dist/antigravity-signing.p12"
        self.std_core = self.app / "assets/runtime/bin/liblanguage_server.so"
        self.byp_core = self.root / "variants/bypass/assets/runtime/bin/liblanguage_server.so"
        for path, data in ((self.std_core, b"std-core"), (self.byp_core, b"byp-core"),
                           (self.keystore, b"dummy-keystore")):
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(data)
        for module, values in ((rebuild, {"ROOT": self.root, "APP": self.app,
                                          "KEYSTORE": self.keystore}),):
            for name, value in values.items():
                p = patch.object(module, name, value)
                p.start()
                self.addCleanup(p.stop)
        envp = patch.dict(os.environ, {}, clear=False)
        envp.start()
        self.addCleanup(envp.stop)
        os.environ.pop("AGY_KEYSTORE", None)

    def test_preflight_passes_with_keystore_and_cores(self):
        self.assertEqual(rebuild.preflight([("standard", {}), ("bypass", {})]),
                         None)
        self.assertEqual(rebuild.check_signing_keystore(), self.keystore)

    def test_missing_standard_core_message_points_to_fetch_core(self):
        self.std_core.unlink()
        with self.assertRaises(SystemExit) as err:
            rebuild.preflight([("standard", {})])
        msg = str(err.exception)
        self.assertIn("standard: required runtime core is missing", msg)
        self.assertIn(str(self.std_core), msg)
        self.assertIn("Git-ignored build input", msg)
        self.assertIn("python3 tools/fetch_core.py standard", msg)

    def test_missing_bypass_core_never_falls_back_to_standard(self):
        self.byp_core.unlink()
        self.assertTrue(self.std_core.is_file())
        with self.assertRaises(SystemExit) as err:
            rebuild.preflight([("bypass", {})])
        msg = str(err.exception)
        self.assertIn("bypass: required runtime core is missing", msg)
        self.assertIn(str(self.byp_core), msg)
        self.assertIn("python3 tools/fetch_core.py bypass", msg)
        self.assertIn("never falls back to the standard core", msg)
        self.assertNotIn(str(self.std_core), msg)

    def test_missing_keystore_guidance_and_debug_keystore_not_auto(self):
        self.keystore.unlink()
        debug = self.root / "dist/antigravity-debug.keystore"
        debug.write_bytes(b"debug-key")
        with self.assertRaises(SystemExit) as err:
            rebuild.preflight([("standard", {})])
        msg = str(err.exception)
        self.assertIn("signing keystore not found", msg)
        self.assertIn(str(self.keystore), msg)
        self.assertIn("AGY_KEYSTORE", msg)
        self.assertIn(".p12", msg)
        self.assertIn("AGY_KEY_ALIAS", msg)
        self.assertIn("AGY_KEYSTORE_PASS", msg)
        self.assertIn("AGY_KEY_PASS", msg)
        self.assertIn("NOT selected automatically", msg)
        self.assertIn("never printed", msg)
        # Explicit override still works and is the only selected keystore.
        alt = self.root / "elsewhere/release.p12"
        alt.parent.mkdir(parents=True)
        alt.write_bytes(b"alt-key")
        os.environ["AGY_KEYSTORE"] = str(alt)
        self.addCleanup(os.environ.pop, "AGY_KEYSTORE", None)
        self.assertEqual(rebuild.check_signing_keystore(), alt)

    def test_main_fails_before_pack_and_sign_when_core_missing(self):
        self.std_core.unlink()
        pack = MagicMock(side_effect=AssertionError("pack must not run"))
        sign = MagicMock(side_effect=AssertionError("sign must not run"))
        brand = MagicMock(side_effect=AssertionError("brand must not run"))
        with patch.object(rebuild, "pack", pack), patch.object(rebuild, "sign", sign), \
                patch.object(rebuild, "zipalign4", pack), \
                patch.object(rebuild.brand, "load_brand", brand), \
                patch("sys.argv", ["rebuild.py", "standard"]):
            with self.assertRaises(SystemExit) as err:
                rebuild.main()
        self.assertIn("python3 tools/fetch_core.py standard", str(err.exception))
        pack.assert_not_called()
        sign.assert_not_called()
        brand.assert_not_called()

    def test_main_fails_before_pack_and_sign_when_keystore_missing(self):
        self.keystore.unlink()
        pack = MagicMock(side_effect=AssertionError("pack must not run"))
        sign = MagicMock(side_effect=AssertionError("sign must not run"))
        brand = MagicMock(side_effect=AssertionError("brand must not run"))
        with patch.object(rebuild, "pack", pack), patch.object(rebuild, "sign", sign), \
                patch.object(rebuild, "zipalign4", pack), \
                patch.object(rebuild.brand, "load_brand", brand), \
                patch("sys.argv", ["rebuild.py", "standard"]):
            with self.assertRaises(SystemExit) as err:
                rebuild.main()
        self.assertIn("signing keystore not found", str(err.exception))
        pack.assert_not_called()
        sign.assert_not_called()
        brand.assert_not_called()


class FetchCoreTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory(prefix="leostryx-fetchcore-")
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name)
        self.payload = b"fixture-core-binary" * 1024
        self.digest = hashlib.sha256(self.payload).hexdigest()
        self.apk = self.root / "upstream.apk"
        self.make_apk(self.apk, self.payload)
        self.dest = self.root / "targets/bin/liblanguage_server.so"

    def make_apk(self, path, payload, member=fetch_core.CORE_MEMBER):
        with zipfile.ZipFile(path, "w") as zf:
            zf.writestr("AndroidManifest.xml", b"manifest")
            zf.writestr(member, payload)

    def test_extract_core_verifies_and_replaces_atomically(self):
        self.assertTrue(fetch_core.extract_core(self.apk, self.dest, self.digest))
        self.assertEqual(self.dest.read_bytes(), self.payload)
        leftovers = [p.name for p in self.dest.parent.iterdir() if p != self.dest]
        self.assertEqual(leftovers, [])

    def test_extract_core_mismatch_leaves_existing_target_untouched(self):
        self.dest.parent.mkdir(parents=True)
        self.dest.write_bytes(b"old-target")
        other = self.root / "other.apk"
        self.make_apk(other, b"different payload")
        with self.assertRaises(SystemExit) as err:
            fetch_core.extract_core(other, self.dest, self.digest)
        self.assertIn("SHA-256 mismatch", str(err.exception))
        self.assertIn("was not changed", str(err.exception))
        self.assertEqual(self.dest.read_bytes(), b"old-target")
        leftovers = [p.name for p in self.dest.parent.iterdir() if p != self.dest]
        self.assertEqual(leftovers, [])

    def test_extract_core_skips_valid_target_and_force_rewrites(self):
        self.assertTrue(fetch_core.extract_core(self.apk, self.dest, self.digest))
        self.assertFalse(fetch_core.extract_core(self.apk, self.dest, self.digest))
        self.assertTrue(fetch_core.extract_core(self.apk, self.dest, self.digest, force=True))

    def test_extract_core_missing_member_and_bad_zip_are_clear(self):
        bad_member = self.root / "no-member.apk"
        self.make_apk(bad_member, b"x", member="assets/runtime/bin/other.so")
        with self.assertRaisesRegex(SystemExit, "core member not found in APK"):
            fetch_core.extract_core(bad_member, self.dest, self.digest)
        not_zip = self.root / "not.zip"
        not_zip.write_bytes(b"not a zip")
        with self.assertRaisesRegex(SystemExit, "not a valid APK/zip"):
            fetch_core.extract_core(not_zip, self.dest, self.digest)
        self.assertFalse(self.dest.exists())

    def test_expected_hash_standard_pinned_and_bypass_from_manifest(self):
        self.assertEqual(fetch_core.expected_sha256("standard"),
                         fetch_core.STANDARD_SHA256)
        self.assertEqual(fetch_core.STANDARD_SHA256,
                         "5c3fcdb6c0a155f586385fbd3de72e99de0ef7820a478544b90042286d2af5fd")
        manifest = self.root / "bypass-manifest.json"
        manifest.write_text(json.dumps(
            {"files": {"bin/liblanguage_server.so": self.digest}}), encoding="utf-8")
        with patch.object(fetch_core, "BYPASS_MANIFEST", manifest):
            self.assertEqual(fetch_core.expected_sha256("bypass"), self.digest)
        manifest.write_text(json.dumps({"files": {}}), encoding="utf-8")
        with patch.object(fetch_core, "BYPASS_MANIFEST", manifest):
            with self.assertRaisesRegex(SystemExit, "cannot read expected core hash"):
                fetch_core.expected_sha256("bypass")

    def test_fetch_variant_local_apk_and_no_network_when_present(self):
        with patch.dict(fetch_core.TARGETS, {"standard": self.dest}), \
                patch.dict(fetch_core.EXPECTED_SHA256, {"standard": self.digest}), \
                patch.object(fetch_core, "download_apk",
                             MagicMock(side_effect=AssertionError("network must not run"))):
            self.assertTrue(fetch_core.fetch_variant("standard", apk=self.apk))
            self.assertEqual(self.dest.read_bytes(), self.payload)
            self.assertFalse(fetch_core.fetch_variant("standard"))

    def test_cli_local_apk_and_both_rejection(self):
        with patch.dict(fetch_core.TARGETS, {"standard": self.dest}), \
                patch.dict(fetch_core.EXPECTED_SHA256, {"standard": self.digest}):
            with patch("sys.argv", ["fetch_core.py", "--variant", "standard",
                                    "--apk", str(self.apk)]), \
                    redirect_stdout(io.StringIO()):
                self.assertEqual(fetch_core.main(), 0)
            self.assertEqual(self.dest.read_bytes(), self.payload)
            with patch("sys.argv", ["fetch_core.py", "--variant", "both",
                                    "--apk", str(self.apk)]), \
                    redirect_stdout(io.StringIO()), patch("sys.stderr"):
                with self.assertRaises(SystemExit) as err:
                    fetch_core.main()
                self.assertEqual(err.exception.code, 2)


if __name__ == "__main__":
    unittest.main()
