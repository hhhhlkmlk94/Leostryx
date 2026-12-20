#!/usr/bin/env python3
"""Portable relocation tests; no application/device files are modified."""
import importlib.util
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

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
