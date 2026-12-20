#!/usr/bin/env python3
"""Offline regression tests for the pkg database lock (flock + fallback)."""
import os
from pathlib import Path
import shutil
import signal
import subprocess
import sys
import tempfile
import textwrap
import time
import unittest

ROOT = Path(__file__).resolve().parents[1]
LIB = ROOT / "app/assets/env/pkg/lib"


def make_root():
    td = tempfile.TemporaryDirectory(prefix="pkg-lock-")
    root = Path(td.name)
    (root / "prefix/bin").mkdir(parents=True)
    env = os.environ.copy()
    env.update(PREFIX=str(root / "prefix"), HOME=str(root / "home"),
               PKG_ROOT=str(root / "db"))
    env.pop("PKG_LOCK_HELD", None)
    env.pop("PKG_LOCK_TIMEOUT", None)
    env.pop("PKG_LOCK_ATTEMPTS", None)
    return td, root, env


def pkg_script(body):
    return "set -u\n. '%s'\n%s" % (LIB / "util.sh", textwrap.dedent(body))


def run_locked(env, body="", timeout=30):
    cmd = ["bash", "-c", pkg_script(body)]
    return subprocess.run(cmd, env=env, text=True, capture_output=True, timeout=timeout)


def hold(env, marker, seconds=60):
    """Start a live holder and wait until it actually owns the lock."""
    body = """
        pkg_locked sh -c 'echo locked > "$HOLD_MARKER"; sleep %d'
    """ % seconds
    out_env = env.copy()
    out_env["HOLD_MARKER"] = str(marker)
    proc = subprocess.Popen(["bash", "-c", pkg_script(body)], env=out_env, text=True,
                            stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                            start_new_session=True)
    deadline = time.time() + 10
    while time.time() < deadline:
        if Path(marker).exists():
            return proc
        if proc.poll() is not None:
            out, err = proc.communicate()
            raise AssertionError("holder exited early: %s %s" % (out, err))
        time.sleep(0.05)
    proc.kill()
    raise AssertionError("holder never acquired the lock")


def kill_holder(proc):
    try:
        os.killpg(proc.pid, signal.SIGKILL)
    except ProcessLookupError:
        pass
    proc.wait(timeout=10)


class LockTests(unittest.TestCase):
    def setUp(self):
        self.td, self.root, self.env = make_root()
        self.lock = self.root / "db/.lock"

    def tearDown(self):
        self.td.cleanup()

    def test_legacy_empty_directory_is_recovered(self):
        (self.root / "db/.lock").mkdir(parents=True)
        p = run_locked(self.env, "pkg_locked sh -c 'echo entered'")
        self.assertEqual(p.returncode, 0, p.stderr)
        self.assertEqual(p.stdout.strip(), "entered")
        # The legacy directory is gone; a regular flock file may remain.
        self.assertFalse(self.lock.is_dir())

    def test_non_empty_lock_directory_is_never_deleted(self):
        (self.root / "db/.lock").mkdir(parents=True)
        (self.root / "db/.lock/unknown").write_text("keep me")
        env = self.env.copy()
        env["PKG_LOCK_TIMEOUT"] = "1"
        p = run_locked(env, "pkg_locked true")
        self.assertNotEqual(p.returncode, 0)
        self.assertIn("package database busy", p.stderr)
        self.assertEqual((self.root / "db/.lock/unknown").read_text(), "keep me")

    def test_holder_wait_timeout_and_release_after_kill(self):
        marker = self.root / "held"
        proc = hold(self.env, marker)
        try:
            env = self.env.copy()
            env["PKG_LOCK_TIMEOUT"] = "1"
            started = time.time()
            p = run_locked(env, "pkg_locked true")
            elapsed = time.time() - started
            self.assertNotEqual(p.returncode, 0)
            self.assertIn("package database busy", p.stderr)
            self.assertGreaterEqual(elapsed, 0.8)
            self.assertLess(elapsed, 10)
        finally:
            kill_holder(proc)
        # SIGKILL bypasses every trap; the kernel flock must still be gone.
        env = self.env.copy()
        env["PKG_LOCK_TIMEOUT"] = "5"
        p = run_locked(env, "pkg_locked sh -c 'echo reacquired'")
        self.assertEqual(p.returncode, 0, p.stderr)
        self.assertEqual(p.stdout.strip(), "reacquired")

    def test_nested_call_reuses_inherited_lock(self):
        env = self.env.copy()
        env["PKG_LOCK_TIMEOUT"] = "0"
        body = """
            inner2() { pkg_locked sh -c 'echo nested-ok'; }
            inner() { pkg_locked inner2; }
            pkg_locked inner
        """
        p = run_locked(env, body)
        self.assertEqual(p.returncode, 0, p.stderr)
        self.assertEqual(p.stdout.strip(), "nested-ok")

    def test_two_holders_are_serialized(self):
        log = self.root / "order.log"
        env = self.env.copy()
        env["ORDER_LOG"] = str(log)
        env["PKG_LOCK_TIMEOUT"] = "20"
        body = """
            pkg_locked sh -c 'echo start >> "$ORDER_LOG"; sleep 0.6; echo end >> "$ORDER_LOG"'
        """
        procs = [subprocess.Popen(["bash", "-c", pkg_script(body)], env=env, text=True,
                                  stdout=subprocess.PIPE, stderr=subprocess.PIPE)
                 for _ in range(2)]
        for proc in procs:
            out, err = proc.communicate(timeout=30)
            self.assertEqual(proc.returncode, 0, err)
        lines = log.read_text().split()
        self.assertEqual(lines, ["start", "end", "start", "end"])

    def test_directory_fallback_reclaims_dead_owner_only(self):
        # PATH without flock forces the directory-lock fallback.
        tools = self.root / "tools"
        tools.mkdir()
        for name in ("bash", "sh", "sleep", "mkdir", "rmdir", "rm", "cat", "ls"):
            found = shutil.which(name)
            self.assertIsNotNone(found, name)
            (tools / name).symlink_to(found)
        env = self.env.copy()
        env["PATH"] = str(tools)
        (self.root / "db").mkdir()
        # Owner is long dead.
        stale = self.root / "db/.lock"
        stale.mkdir()
        (stale / "owner.999999.12345").write_text("999999 12345\n")
        p = run_locked(env, "pkg_locked sh -c 'echo fallback-ok'")
        self.assertEqual(p.returncode, 0, p.stderr)
        self.assertEqual(p.stdout.strip(), "fallback-ok")
        self.assertFalse(stale.exists())

        # A live fallback holder is never stolen; after SIGKILL its owner
        # metadata goes stale and the next call reclaims the lock.
        marker = self.root / "fallback-held"
        hold_env = env.copy()
        hold_env["HOLD_MARKER"] = str(marker)
        body = """
            pkg_locked sh -c 'echo locked > "$HOLD_MARKER"; sleep 60'
        """
        proc = subprocess.Popen(["bash", "-c", pkg_script(body)], env=hold_env, text=True,
                                stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                                start_new_session=True)
        try:
            deadline = time.time() + 10
            while time.time() < deadline and not marker.exists():
                time.sleep(0.05)
            self.assertTrue(marker.exists())
            busy_env = env.copy()
            busy_env["PKG_LOCK_TIMEOUT"] = "1"
            p = run_locked(busy_env, "pkg_locked true")
            self.assertNotEqual(p.returncode, 0)
            self.assertIn("package database busy", p.stderr)
        finally:
            kill_holder(proc)
        reclaim_env = env.copy()
        reclaim_env["PKG_LOCK_TIMEOUT"] = "5"
        p = run_locked(reclaim_env, "pkg_locked sh -c 'echo reclaimed'")
        self.assertEqual(p.returncode, 0, p.stderr)
        self.assertEqual(p.stdout.strip(), "reclaimed")


if __name__ == "__main__":
    unittest.main()
