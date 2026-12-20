#!/usr/bin/env python3
"""Refresh managed environment layer tokens in app/assets/env/manifest.json.

EnvInstaller treats overlaySha256 and pkgSha256 as VERSION TOKENS, not as
runtime content-verification digests. If either differs from its matching
field in $PREFIX/.installed, that managed layer is copied/reinstalled and the
marker is refreshed. This generator gives both fields reproducible content
provenance using the files that rebuild.collect() places in the APK:

    sha256(concat("<file-sha256> <APK-entry-path>\\n"), sorted by APK path)

Overlay APK paths are assets/env/overlay/<relative path>; package APK paths
are assets/env/pkg/<relative path>. Python bytecode is excluded exactly as in
rebuild.collect(). Updating pkgSha256 causes PkgInstaller to refresh the
existing PREFIX managed package tree on next install/start.

Usage:
    python3 tools/gen_env_overlay_sha.py           # print current tokens
    python3 tools/gen_env_overlay_sha.py --write   # update both manifest tokens
    python3 tools/gen_env_overlay_sha.py --check   # fail if either is stale
"""
import argparse
import hashlib
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OVERLAY = ROOT / "app/assets/env/overlay"
PKG = ROOT / "app/assets/env/pkg"
MANIFEST = ROOT / "app/assets/env/manifest.json"
APK_LAYER_PREFIX = {"overlaySha256": "assets/env/overlay/",
                    "pkgSha256": "assets/env/pkg/"}


def layer_files(root: Path) -> list[Path]:
    """Files shipped by rebuild.collect() for a layer, in APK entry order."""
    return sorted(p for p in root.rglob("*")
                  if p.is_file() and "__pycache__" not in p.relative_to(root).parts
                  and p.suffix != ".pyc")


def layer_sha256(root: Path, apk_prefix: str) -> str:
    h = hashlib.sha256()
    for path in layer_files(root):
        digest = hashlib.sha256(path.read_bytes()).hexdigest()
        apk_path = apk_prefix + path.relative_to(root).as_posix()
        h.update(f"{digest} {apk_path}\n".encode())
    return h.hexdigest()


def overlay_sha256() -> str:
    return layer_sha256(OVERLAY, APK_LAYER_PREFIX["overlaySha256"])


def pkg_sha256() -> str:
    return layer_sha256(PKG, APK_LAYER_PREFIX["pkgSha256"])


def layer_tokens() -> dict[str, str]:
    return {"overlaySha256": overlay_sha256(), "pkgSha256": pkg_sha256()}


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--write", action="store_true", help="update manifest")
    mode.add_argument("--check", action="store_true", help="exit 1 if stale; do not write")
    args = parser.parse_args()
    new_tokens = layer_tokens()
    data = json.loads(MANIFEST.read_text(encoding="utf-8"))
    stale = {key: (data.get(key, ""), value)
             for key, value in new_tokens.items() if data.get(key) != value}
    if args.write:
        if not stale:
            print("manifest unchanged: overlaySha256 and pkgSha256 are current")
        else:
            data.update(new_tokens)
            MANIFEST.write_text(json.dumps(data, indent=2) + "\n", encoding="utf-8")
            for key, (old, new) in stale.items():
                print(f"manifest.json: {key} {old[:12]}... -> {new}")
    else:
        for key, value in new_tokens.items():
            print(f"{key}={value}")
        for key, (old, new) in stale.items():
            print(f"(manifest {key} currently has {old} — run with --write to update to {new})",
                  file=sys.stderr)
    return 1 if args.check and stale else 0


if __name__ == "__main__":
    sys.exit(main())
