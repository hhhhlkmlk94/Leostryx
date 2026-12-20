#!/usr/bin/env python3
"""Offline tests for pkg selftest TLS/DNS probes and agy-daemon disk trigger."""
import os
from pathlib import Path
import shutil
import stat
import subprocess
import sys
import tempfile
import time
import types
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
PKG = ROOT / "app/assets/env/pkg/pkg"
OVERLAY = ROOT / "app/assets/env/overlay"


def write_exe(path, text):
    path.write_text(text, encoding="utf-8")
    path.chmod(0o755)


class PkgSelftestTests(unittest.TestCase):
    def setUp(self):
        self.td = tempfile.TemporaryDirectory(prefix="pkg-selftest-")
        self.root = Path(self.td.name)
        self.prefix = self.root / "prefix"
        for sub in ("bin", "etc/pkg", "etc/tls", "tmp"):
            (self.prefix / sub).mkdir(parents=True)
        bash = shutil.which("bash") or "/system/bin/sh"
        for name in ("sh", "bash"):
            (self.prefix / "bin" / name).symlink_to(bash)
        (self.prefix / "etc/tls/cert.pem").write_text("fixture cert\n")
        (self.prefix / "etc/resolv.conf").write_text("nameserver 127.0.0.1\n")
        (self.prefix / "etc/pkg/repo.conf").write_text(
            'PKG_REPOS=("https://example.invalid/apt")\n'
            'PKG_CHANNEL=stable\nPKG_COMPONENT=main\nPKG_ARCH=aarch64\n')
        write_exe(self.prefix / "bin/timeout",
                  '#!/bin/sh\nshift\nexec "$@"\n')
        # Default success stubs.
        write_exe(self.prefix / "bin/git", "#!/bin/sh\nexit 0\n")
        write_exe(self.prefix / "bin/python3",
                  '#!/bin/sh\nprintf "127.0.0.1\\n"\n')
        self.env = os.environ.copy()
        self.env.update(PREFIX=str(self.prefix), HOME=str(self.root / "home"),
                        PKG_ROOT=str(self.root / "db"), PKG_LIB=str(PKG.parent / "lib"))
        env_line = os.environ.get("PATH", "")
        self.env["PATH"] = f"{self.prefix / 'bin'}:{env_line}"

    def tearDown(self):
        self.td.cleanup()

    def run_selftest(self):
        return subprocess.run(["bash", str(PKG), "selftest"], env=self.env,
                              text=True, capture_output=True, timeout=60)

    def test_success_and_tls_error(self):
        p = self.run_selftest()
        self.assertEqual(p.returncode, 0, p.stdout + p.stderr)
        self.assertIn("PASS  git TLS probe", p.stdout)
        self.assertIn("PASS  DNS probe", p.stdout)

        write_exe(self.prefix / "bin/git",
                  '#!/bin/sh\n'
                  'echo "fatal: error adding trust anchors from file: '
                  '/data/data/com.termux/files/usr/etc/tls/cert.pem" >&2\n'
                  'exit 128\n')
        p = self.run_selftest()
        self.assertNotEqual(p.returncode, 0)
        self.assertIn("FAIL  git TLS probe failed", p.stdout)

    def test_network_unavailable_is_warning_only(self):
        write_exe(self.prefix / "bin/git",
                  '#!/bin/sh\n'
                  'echo "fatal: unable to access ...: Could not resolve host: github.com" >&2\n'
                  'exit 128\n')
        write_exe(self.prefix / "bin/python3",
                  '#!/bin/sh\n'
                  'echo "socket.gaierror: [Errno -3] Temporary failure in name resolution" >&2\n'
                  'exit 1\n')
        p = self.run_selftest()
        self.assertEqual(p.returncode, 0, p.stdout + p.stderr)
        self.assertIn("WARN  git TLS probe skipped", p.stdout)
        self.assertIn("WARN  DNS probe skipped", p.stdout)

    def test_git_receives_cainfo_environment(self):
        marker = self.root / "env.log"
        write_exe(self.prefix / "bin/git",
                  '#!/bin/sh\n'
                  f'printf "%s\\n" "$GIT_SSL_CAINFO" > "{marker}"\n'
                  'exit 0\n')
        p = self.run_selftest()
        self.assertEqual(p.returncode, 0, p.stdout + p.stderr)
        self.assertEqual(marker.read_text().strip(), str(self.prefix / "etc/tls/cert.pem"))


class DaemonDiskTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        lib = str(OVERLAY / "lib")
        if lib not in sys.path:
            sys.path.insert(0, lib)
        from daemon import triggers
        cls.triggers = triggers

    def fake_statvfs(self, pct):
        total = 1000
        free = total * (100 - pct) / 100
        return os.statvfs_result((1000, 1000, 1000, free, free, 0, 0, 0, 0, 255))

    def test_threshold_cooldown_and_reset(self):
        trigger = {"above_percent": 90, "cooldown_sec": 100,
                   "last_alert_ts": 0, "interval_sec": 300}
        now = 1000000.0
        with patch.object(self.triggers.os, "statvfs", return_value=self.fake_statvfs(92)):
            with patch.object(self.triggers.time, "time", return_value=now):
                self.assertTrue(self.triggers.check_disk_condition(trigger))
                self.assertFalse(self.triggers.check_disk_condition(trigger))
            with patch.object(self.triggers.time, "time", return_value=now + 101):
                self.assertTrue(self.triggers.check_disk_condition(trigger))
        with patch.object(self.triggers.os, "statvfs", return_value=self.fake_statvfs(50)):
            with patch.object(self.triggers.time, "time", return_value=now + 102):
                self.assertFalse(self.triggers.check_disk_condition(trigger))
                self.assertEqual(trigger["last_alert_ts"], 0)

    def test_daemon_cli_status_hint_and_task_add_validation(self):
        home = tempfile.TemporaryDirectory(prefix="daemon-home-")
        self.addCleanup(home.cleanup)
        env = os.environ.copy()
        env["HOME"] = home.name
        env["PREFIX"] = str(OVERLAY)
        p = subprocess.run(["python3", str(OVERLAY / "bin/agy-daemon"), "status"],
                           env=env, text=True, capture_output=True, timeout=20)
        self.assertEqual(p.returncode, 0, p.stderr)
        self.assertIn("STOPPED", p.stdout)
        self.assertIn("agy-daemon start", p.stdout)

        p = subprocess.run(["python3", str(OVERLAY / "bin/agy-daemon"), "task", "add",
                            "--name", "Disk low", "--disk-above", "90",
                            "--disk-cooldown", "3600", "--interval", "600",
                            "--command", "true", "--json"],
                           env=env, text=True, capture_output=True, timeout=20)
        self.assertEqual(p.returncode, 0, p.stderr + p.stdout)
        import json
        data = json.loads(p.stdout)
        trig = data["task"]["trigger"]
        self.assertEqual(trig["type"], "disk")
        self.assertEqual(trig["above_percent"], 90)
        self.assertEqual(trig["cooldown_sec"], 3600)
        self.assertEqual(trig["interval_sec"], 600)

        p = subprocess.run(["python3", str(OVERLAY / "bin/agy-daemon"), "task", "add",
                            "--disk-above", "101", "--command", "true", "--json"],
                           env=env, text=True, capture_output=True, timeout=20)
        self.assertNotEqual(p.returncode, 0)


if __name__ == "__main__":
    unittest.main()
