#!/usr/bin/env python3
"""Static regression checks for the audit patches in app/classes.dex."""
import hashlib
import struct
import unittest
import zlib
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DEX = ROOT / "app/classes.dex"


class DexAuditTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.data = DEX.read_bytes()

    def test_header_and_checksums(self):
        data = self.data
        self.assertEqual(data[:4], b"dex\n")
        self.assertEqual(struct.unpack("<I", data[32:36])[0], len(data))
        self.assertEqual(struct.unpack("<I", data[36:40])[0], 112)
        self.assertEqual(zlib.adler32(data[12:]) & 0xFFFFFFFF,
                         struct.unpack("<I", data[8:12])[0])
        self.assertEqual(hashlib.sha1(data[32:]).digest(), data[12:32])

    def test_launch_and_bridge_markers(self):
        for marker in (b"GIT_SSL_CAINFO", b"CURL_CA_BUNDLE", b"SSL_CERT_FILE", b"CoreEnvironment"):
            self.assertIn(marker, self.data)

    def test_seed_status_markers(self):
        for marker in (
            b"failed: package-not-ready; see env-seed-install.log",
            b"failed: pkg-update-failed; see env-seed-install.log",
            b"SeedPackageInstaller",
        ):
            self.assertIn(marker, self.data)
        self.assertNotIn(b"pending-retry", self.data)

    def test_dns_and_shizuku_markers(self):
        for marker in (
            b"cannot write prefix resolv.conf",
            b"NetworkConfigWriter",
            b"moe.shizuku.privileged.api",
            b"openShizuku",
        ):
            self.assertIn(marker, self.data)


if __name__ == "__main__":
    unittest.main()
