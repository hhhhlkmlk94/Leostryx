#!/usr/bin/env python3
"""Portable relocation tests; no application/device files are modified."""
import importlib.util
import os
import sys
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

sys.dont_write_bytecode = True
ROOT = Path(__file__).resolve().parents[1]
HELPER = ROOT / "app/assets/env/overlay/libexec/agy/elf-prefix-fix.py"
spec = importlib.util.spec_from_file_location("elf_prefix_fix", HELPER)
fix = importlib.util.module_from_spec(spec)
spec.loader.exec_module(fix)


class RelocationTests(unittest.TestCase):
    def test_equal_size_and_boundaries(self):
        old = fix.FOREIGN[0]
        new = b"/" + b"q" * (len(old) - 1)
        data = b"\x7fELF\x00" + old + b"/usr/lib/libx.so\x00" + old + b"\x00"
        result = fix.rewrite(data, [(old, new)])
        self.assertEqual(len(result), len(data))
        self.assertEqual(result.count(new), 2)
        untouched = b"\x7fELF\x00" + old + b"-backup\x00/foo" + old + b"/bar\x00"
        self.assertEqual(fix.rewrite(untouched, [(old, new)]), untouched)
        with self.assertRaises(ValueError):
            fix.rewrite(data, [(old, b"short")])

    def test_alias_does_not_destroy_existing_symlinks(self):
        with tempfile.TemporaryDirectory() as tmp:
            base = Path(tmp)
            home = base / "files"
            home.mkdir()
            foreign = base / "other"
            foreign.mkdir()
            (base / "f").symlink_to("other")
            size = len(os.fsencode(base)) + 2
            alias = Path(os.fsdecode(fix.alias_for(home, base, size)))
            self.assertEqual(alias.name, "g")
            self.assertEqual(alias.resolve(), home)
            self.assertEqual((base / "f").resolve(), foreign)
            self.assertEqual(fix.alias_for(home, base, size), os.fsencode(alias))
            with self.assertRaises(ValueError):
                fix.alias_for(home, base, 1)

    def test_same_path_prefers_samefile_then_normalized_fallback(self):
        with tempfile.TemporaryDirectory() as tmp:
            base = Path(tmp)
            real = base / "real"
            real.mkdir()
            alias = base / "alias"
            alias.symlink_to("real", target_is_directory=True)
            self.assertTrue(fix._same_path(real, alias))
            # Non-existent paths make samefile() fail; the normalized fallback
            # still has to recognize two spellings of the same location.
            self.assertTrue(fix._same_path(base / "missing", base / "x" / ".." / "missing"))
            self.assertFalse(fix._same_path(real, base / "other-missing"))
            with patch.object(fix.os.path, "samefile", side_effect=OSError("no samefile")):
                self.assertTrue(fix._same_path(real, alias))

    def test_samefile_bind_mount_alias_is_reused(self):
        """Android /data/data vs /data/user/0: resolve() differs, samefile matches."""
        with tempfile.TemporaryDirectory() as tmp:
            base = Path(tmp)
            files = base / "files"
            files.mkdir()
            mounted = base / "mounted-files"
            mounted.mkdir()
            # The alias was created against the bind-mounted spelling and
            # resolves to `files`, while HOME is passed as `mounted`.
            (base / "ff").symlink_to("files", target_is_directory=True)
            size = len(os.fsencode(base)) + 1 + 2
            real_samefile = os.path.samefile

            def fake_samefile(a, b):
                pair = {Path(a).resolve(), Path(b).resolve()}
                if pair == {files.resolve(), mounted.resolve()}:
                    return True
                return real_samefile(a, b)

            with patch.object(fix.os.path, "samefile", side_effect=fake_samefile):
                # Sanity: string resolution alone cannot unify these paths.
                self.assertTrue(fix._same_path(base / "ff", mounted))
                self.assertNotEqual((base / "ff").resolve(), mounted.resolve())
                chosen = Path(os.fsdecode(fix.alias_for(mounted, base, size)))
                self.assertEqual(chosen, base / "ff")
                self.assertTrue((base / "ff").is_symlink())
                # Existing correct alias is reused; nothing new was created.
                self.assertEqual(sorted(p.name for p in base.iterdir()),
                                 ["ff", "files", "mounted-files"])

    def test_alias_candidate_overflow_and_wrong_symlink_untouched(self):
        with tempfile.TemporaryDirectory() as tmp:
            base = Path(tmp)
            home = base / "files"
            home.mkdir()
            elsewhere = base / "elsewhere"
            elsewhere.mkdir()
            # Occupy every historical single-character slot with unrelated
            # paths; one of them is a wrong symlink that must not be replaced.
            for char in "fghlx":
                entry = base / char
                if char == "g":
                    entry.symlink_to("elsewhere", target_is_directory=True)
                else:
                    entry.mkdir()
            (base / "g" / "keep").write_text("data")
            size = len(os.fsencode(base)) + 1 + 1
            first = Path(os.fsdecode(fix.alias_for(home, base, size)))
            self.assertNotIn(first.name, "fghlx")
            self.assertEqual(len(first.name), 1)
            self.assertTrue(first.is_symlink())
            self.assertEqual(first.resolve(), home.resolve())
            # Historical entries are intact.
            self.assertTrue((base / "g").is_symlink())
            self.assertEqual(os.readlink(base / "g"), "elsewhere")
            self.assertEqual((base / "g" / "keep").read_text(), "data")
            for char in "fhlx":
                self.assertTrue((base / char).is_dir())
            # Idempotent: the freshly created alias is reused.
            self.assertEqual(Path(os.fsdecode(fix.alias_for(home, base, size))), first)

    def test_two_byte_alias_fallback_after_uniform_names_taken(self):
        with tempfile.TemporaryDirectory() as tmp:
            base = Path(tmp)
            home = base / "files"
            home.mkdir()
            for char in "fghlx":
                (base / (char * 2)).mkdir()
            size = len(os.fsencode(base)) + 1 + 2
            chosen = Path(os.fsdecode(fix.alias_for(home, base, size)))
            self.assertEqual(len(chosen.name), 2)
            self.assertNotIn(chosen.name, ["ff", "gg", "hh", "ll", "xx"])
            self.assertTrue(chosen.is_symlink())
            self.assertEqual(chosen.resolve(), home.resolve())
            self.assertEqual(Path(os.fsdecode(fix.alias_for(home, base, size))), chosen)

    def test_alias_names_bounded_and_exact_length(self):
        names = list(fix.alias_names(1))
        self.assertEqual(names[:5], ["f", "g", "h", "l", "x"])
        self.assertTrue(all(len(n) == 1 for n in names))
        self.assertEqual(len(names), len(set(names)))
        self.assertEqual(len(names), len(fix.ALIAS_CHARS))
        wide = list(fix.alias_names(4))
        self.assertEqual(len(wide), fix.ALIAS_LIMIT)
        self.assertTrue(all(len(n) == 4 for n in wide))
        self.assertEqual(len(wide), len(set(wide)))
        self.assertEqual(list(fix.alias_names(0)), [])

    def test_all_candidates_occupied_raises(self):
        with tempfile.TemporaryDirectory() as tmp:
            base = Path(tmp)
            home = base / "files"
            home.mkdir()
            for char in fix.ALIAS_CHARS:
                (base / char).mkdir()
            size = len(os.fsencode(base)) + 1 + 1
            with self.assertRaises(ValueError):
                fix.alias_for(home, base, size)
            self.assertFalse(any(p.is_symlink() for p in base.iterdir()))

    def test_check_alias_creates_nothing(self):
        with tempfile.TemporaryDirectory() as tmp:
            base = Path(tmp)
            home = base / "files"
            home.mkdir()
            result = fix.alias_for(home, base, len(os.fsencode(base)) + 2, create=False)
            self.assertFalse(Path(os.fsdecode(result)).exists())

    def test_patch_atomic_idempotent_preserves_mode(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "binary"
            original = b"\x7fELF\0" + fix.FOREIGN[0] + b"/usr/lib\0"
            path.write_bytes(original)
            path.chmod(0o751)
            replacement = b"/" + b"z" * (len(fix.FOREIGN[0]) - 1)
            with patch.object(fix, "alias_for", return_value=replacement):
                self.assertTrue(fix.patch_file(path, Path(tmp), Path(tmp), check=True))
                self.assertEqual(path.read_bytes(), original)
                self.assertTrue(fix.patch_file(path, Path(tmp), Path(tmp)))
                self.assertFalse(fix.patch_file(path, Path(tmp), Path(tmp)))
            self.assertEqual(path.stat().st_size, len(original))
            self.assertEqual(path.stat().st_mode & 0o777, 0o751)
            self.assertNotIn(fix.FOREIGN[0], path.read_bytes())

    def test_skip_non_elf_and_symlinks(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            text = root / "text"
            text.write_bytes(fix.FOREIGN[0] + b"/usr\0")
            self.assertFalse(fix.patch_file(text, root, root))
            (root / "link").symlink_to(text)
            (root / "dirlink").symlink_to(root, target_is_directory=True)
            self.assertEqual(list(fix.iter_files([root, text])), [text])

    def test_changed_file_not_replaced(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            binary = root / "binary"
            original = b"\x7fELF\0" + fix.FOREIGN[0] + b"/usr\0"
            binary.write_bytes(original)
            def change_file(*args, **kwargs):
                binary.write_bytes(b"modified")
                return b"/" + b"z" * (len(fix.FOREIGN[0]) - 1)
            with patch.object(fix, "alias_for", side_effect=change_file):
                with self.assertRaises(ValueError):
                    fix.patch_file(binary, root, root)
            self.assertEqual(binary.read_bytes(), b"modified")
            self.assertEqual(sorted(p.name for p in root.iterdir()), ["binary"])

    def test_derivation_and_application_id_validation(self):
        with patch.dict(os.environ, {"PREFIX": "/data/user/10/com.example.app/files/usr", "AGY_APPLICATION_ID": "com.example.app"}):
            prefix, home, base = fix.derive_paths()
            self.assertEqual(str(base), "/data/user/10/com.example.app")
            self.assertEqual(prefix.parent, home)
        with patch.dict(os.environ, {"PREFIX": "/data/user/0/com.example.app/files/usr", "AGY_APPLICATION_ID": "com.other.app"}):
            with self.assertRaises(ValueError):
                fix.derive_paths()


if __name__ == "__main__":
    unittest.main()
