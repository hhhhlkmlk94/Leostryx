#!/usr/bin/env python3
"""Fetch the Git-ignored runtime core (liblanguage_server.so) for a variant.

Both cores are large binaries (100+ MB) and are intentionally not tracked:

  standard -> app/assets/runtime/bin/liblanguage_server.so
  bypass   -> variants/bypass/assets/runtime/bin/liblanguage_server.so

The tool downloads the upstream Leostryx v3.2.6 APK for the requested variant,
extracts `assets/runtime/bin/liblanguage_server.so`, verifies its SHA-256 and
only then atomically replaces the target file. A failed download or hash check
leaves the existing target untouched.

Expected hashes:
  * standard — pinned below (same value as the release CI CORE_SHA);
  * bypass   — read from variants/bypass/assets/runtime/manifest.json,
               `files["bin/liblanguage_server.so"]` (the bypass core is
               independent and is never replaced with the standard core).

Usage:
    python3 tools/fetch_core.py --variant standard
    python3 tools/fetch_core.py --variant bypass
    python3 tools/fetch_core.py --variant both
    python3 tools/fetch_core.py --variant standard --force
    python3 tools/fetch_core.py --variant standard --apk /path/to/upstream.apk
        # offline: use an already downloaded upstream APK
"""
import argparse
import hashlib
import os
import shutil
import sys
import tempfile
import urllib.request
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
RELEASE_TAG = "v3.2.6"
RELEASE_BASE = f"https://github.com/Leostrange/Leostryx/releases/download/{RELEASE_TAG}"
APK_URLS = {
    "standard": f"{RELEASE_BASE}/Leostryx-3.2.6-standard.apk",
    "bypass": f"{RELEASE_BASE}/Leostryx-3.2.6-bypass.apk",
}
CORE_MEMBER = "assets/runtime/bin/liblanguage_server.so"
CORE_REL = "bin/liblanguage_server.so"
TARGETS = {
    "standard": ROOT / "app/assets/runtime/bin/liblanguage_server.so",
    "bypass": ROOT / "variants/bypass/assets/runtime/bin/liblanguage_server.so",
}
BYPASS_MANIFEST = ROOT / "variants/bypass/assets/runtime/manifest.json"
# Pinned expected hash for the standard core (upstream v3.2.6 standard APK).
STANDARD_SHA256 = "5c3fcdb6c0a155f586385fbd3de72e99de0ef7820a478544b90042286d2af5fd"
EXPECTED_SHA256 = {"standard": STANDARD_SHA256, "bypass": None}
CHUNK = 1024 * 1024


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as fh:
        for block in iter(lambda: fh.read(CHUNK), b""):
            h.update(block)
    return h.hexdigest()


def expected_sha256(variant: str) -> str:
    """Expected SHA-256 for `variant` (bypass comes from its manifest)."""
    pinned = EXPECTED_SHA256.get(variant)
    if pinned:
        return pinned
    if variant == "bypass":
        try:
            import json
            data = json.loads(BYPASS_MANIFEST.read_text(encoding="utf-8"))
            value = data["files"][CORE_REL]
        except (OSError, ValueError, KeyError) as exc:
            raise SystemExit(
                f"bypass: cannot read expected core hash from {BYPASS_MANIFEST}: {exc}"
            )
        if not isinstance(value, str) or len(value) != 64:
            raise SystemExit(
                f"bypass: invalid expected core hash in {BYPASS_MANIFEST}: {value!r}"
            )
        return value
    raise SystemExit(f"unknown variant: {variant}")


def _copy_verified(zf: zipfile.ZipFile, member: str, dest: Path, expected: str,
                   tmp: Path) -> None:
    """Stream `member` into `tmp` and verify its SHA-256; never touches `dest`."""
    h = hashlib.sha256()
    size = 0
    try:
        src = zf.open(member)
    except KeyError:
        raise SystemExit(f"core member not found in APK: {member}")
    with src, open(tmp, "wb") as out:
        for block in iter(lambda: src.read(CHUNK), b""):
            h.update(block)
            size += len(block)
            out.write(block)
        out.flush()
        os.fsync(out.fileno())
    actual = h.hexdigest()
    if actual != expected:
        tmp.unlink(missing_ok=True)
        raise SystemExit(
            "core SHA-256 mismatch: expected %s, got %s — target %s was not changed"
            % (expected, actual, dest)
        )
    print(f"verified {member}: {actual} ({size} bytes)")


def extract_core(apk: Path, dest: Path, expected: str, force: bool = False) -> bool:
    """Extract and verify the core from `apk` into `dest` atomically.

    Returns True when `dest` was (re)written, False when it was already valid.
    """
    apk = Path(apk)
    dest = Path(dest)
    if not apk.is_file():
        raise SystemExit(f"APK not found: {apk}")
    if dest.is_file() and not force:
        if sha256_file(dest) == expected:
            print(f"already present: {dest} (sha256 {expected})")
            return False
        print(f"existing {dest} does not match the expected hash; re-extracting")
    try:
        with zipfile.ZipFile(apk) as zf:
            dest.parent.mkdir(parents=True, exist_ok=True)
            fd, tmp_name = tempfile.mkstemp(prefix=dest.name + ".", suffix=".tmp",
                                            dir=str(dest.parent))
            os.close(fd)
            tmp = Path(tmp_name)
            try:
                _copy_verified(zf, CORE_MEMBER, dest, expected, tmp)
                os.chmod(tmp, 0o644)
                os.replace(tmp, dest)
            finally:
                tmp.unlink(missing_ok=True)
    except zipfile.BadZipFile as exc:
        raise SystemExit(f"not a valid APK/zip: {apk}: {exc}")
    print(f"wrote {dest} (sha256 {expected})")
    return True


def download_apk(url: str, dest: Path, attempts: int = 3) -> None:
    """Download `url` to `dest` with simple retries; raises SystemExit on failure."""
    last = None
    for attempt in range(1, attempts + 1):
        try:
            print(f"downloading {url} (attempt {attempt}/{attempts}) ...")
            req = urllib.request.Request(url, headers={"User-Agent": "Leostryx-fetch-core/1"})
            with urllib.request.urlopen(req, timeout=120) as resp, open(dest, "wb") as out:
                shutil.copyfileobj(resp, out, CHUNK)
            if dest.stat().st_size == 0:
                raise OSError("empty response")
            return
        except Exception as exc:  # network errors are retried, then reported clearly
            last = exc
            dest.unlink(missing_ok=True)
            print(f"download failed: {exc}", file=sys.stderr)
    raise SystemExit(
        f"failed to download {url} after {attempts} attempts: {last}\n"
        "Pass --apk /path/to/Leostryx-3.2.6-<variant>.apk with a local copy to work offline."
    )


def fetch_variant(variant: str, force: bool = False, apk: Path = None) -> bool:
    expected = expected_sha256(variant)
    dest = TARGETS[variant]
    if apk is None and dest.is_file() and not force:
        if sha256_file(dest) == expected:
            print(f"{variant}: already present: {dest} (sha256 {expected})")
            return False
    if apk is not None:
        print(f"{variant}: using local APK {apk}")
        return extract_core(apk, dest, expected, force=force)
    with tempfile.TemporaryDirectory(prefix=f"leostryx-{variant}-core-") as td:
        downloaded = Path(td) / f"Leostryx-3.2.6-{variant}.apk"
        download_apk(APK_URLS[variant], downloaded)
        return extract_core(downloaded, dest, expected, force=force)


def main() -> int:
    parser = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--variant", choices=("standard", "bypass", "both"),
                        default="standard", help="which variant core to fetch")
    parser.add_argument("--force", action="store_true",
                        help="re-extract even when the target already has the expected hash")
    parser.add_argument("--apk", type=Path, default=None,
                        help="use this local upstream APK instead of downloading")
    args = parser.parse_args()
    if args.apk is not None and args.variant == "both":
        parser.error("--apk needs a single --variant (standard or bypass)")
    variants = ["standard", "bypass"] if args.variant == "both" else [args.variant]
    changed = False
    for variant in variants:
        changed = fetch_variant(variant, force=args.force, apk=args.apk) or changed
    print("core fetch complete" + (" (files updated)" if changed else " (nothing to do)"))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
