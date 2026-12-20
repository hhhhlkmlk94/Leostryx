#!/usr/bin/env python3
"""gen_runtime_manifest.py — refresh the sha256 table in runtime/manifest.json.

`assets/runtime/manifest.json` is the integrity table the Java RuntimeManager
checks before it starts the core: every listed file under `filesDir/runtime`
must hash to the value shipped in the APK. A single stale entry aborts startup:

    runtime integrity check failed: hash mismatch for seed/AGENTS.md
        (expected=<manifest> actual=<file>)

The table is *generated data*: it describes whatever is actually inside
`app/assets/runtime`, and the bypass variant adds its own patched
`bin/liblanguage_server.so` on top. Editing a runtime file without refreshing
the table is exactly what broke 3.1.12 (seed/AGENTS.md was rewritten on
2026-11-15, the table still carried the 2026-10-22 hash).

This tool recomputes the table from the real files:

  * standard — everything under app/assets/runtime;
  * bypass   — the same tree with variants/bypass/assets/runtime on top.
               The bypass core is independent: it is never taken from the
               standard tree, even when the standard core is present.

`bin/liblanguage_server.so` in both variants is a Git-ignored build input.
Therefore:

  * default `--check` verifies every file present. If the selected variant's
    core has not been fetched, it says so explicitly and verifies the tracked
    files only. The manifest's core entry is kept, not removed or guessed.
  * `--check --require-core` is the strict release gate: a missing core is an
    error. Run it after `tools/fetch_core.py` or after CI extracted and
    verified the upstream core.
  * `--source-only` (always check-only) explicitly skips the core entry, for
    source-only environments that never fetch binaries.
  * writing (`python3 tools/gen_runtime_manifest.py standard`) always requires
    the variant core: a manifest must never be generated without it.

`generated_at` is refreshed only when at least one hash changed, so a build
with an unchanged runtime keeps a byte-identical manifest (reproducible APKs,
and the device does not re-extract a runtime that did not change).

Usage:
    python3 tools/gen_runtime_manifest.py              # update both variants
    python3 tools/gen_runtime_manifest.py standard     # only the base table
    python3 tools/gen_runtime_manifest.py bypass       # only the bypass table
    python3 tools/gen_runtime_manifest.py --check      # report only, exit 1 if stale
    python3 tools/gen_runtime_manifest.py --check --require-core standard
        # strict: fail when the variant core has not been fetched
    python3 tools/gen_runtime_manifest.py --check --source-only
        # CI checkout: verify source assets; explicitly omit ignored core binaries.
        # Release CI MUST additionally run `--check --require-core standard`
        # after fetching and verifying its core.
"""
import argparse
import hashlib
import json
import sys
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
BASE = ROOT / "app/assets/runtime"
BYPASS = ROOT / "variants/bypass/assets/runtime"
MANIFESTS = {
    "standard": BASE / "manifest.json",
    "bypass": BYPASS / "manifest.json",
}
# The table itself is not one of the files it covers.
SKIP = {"manifest.json"}
# These two variant-specific blobs are intentionally excluded from Git (173+ MB).
# Source-only CI must never substitute the standard core for a missing bypass core.
CORE = "bin/liblanguage_server.so"
FETCH_HINT = {
    "standard": "python3 tools/fetch_core.py standard",
    "bypass": "python3 tools/fetch_core.py bypass",
}


def shipped_file(path: Path, root: Path) -> bool:
    rel = path.relative_to(root)
    return (path.is_file() and rel.as_posix() not in SKIP
            and "__pycache__" not in rel.parts and path.suffix != ".pyc")


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as fh:
        for block in iter(lambda: fh.read(1024 * 1024), b""):
            h.update(block)
    return h.hexdigest()


def core_path(variant: str) -> Path:
    """Absolute path of the core this variant must ship."""
    return (BASE if variant == "standard" else BYPASS) / CORE


def core_missing_message(variant: str) -> str:
    """Actionable error for a missing (Git-ignored) variant core."""
    lines = [
        f"{variant}: required variant core is absent: {core_path(variant)}",
        f"  {CORE} is a Git-ignored build input, not a tracked source file.",
        f"  Fetch it into the {variant} tree with: {FETCH_HINT[variant]}",
        "  (it downloads the upstream Leostryx v3.2.6 APK, extracts "
        f"{CORE} and verifies SHA-256; release CI does the same).",
    ]
    if variant == "bypass":
        lines.append("  bypass never falls back to the standard core.")
    lines.append("  Source-only checks without binaries: --check --source-only "
                 "(or plain --check, which verifies tracked files only); "
                 "add --require-core to make a missing core an error.")
    return "\n".join(lines)


def runtime_files(variant: str) -> dict:
    """rel path -> absolute path of every runtime file shipped for `variant`."""
    files = {}
    for p in BASE.rglob("*"):
        if shipped_file(p, BASE):
            files[p.relative_to(BASE).as_posix()] = p
    if variant == "bypass":
        # rebuild.BYPASS requires this independent artifact even if BASE has a core.
        files.pop(CORE, None)
        for p in BYPASS.rglob("*"):
            if shipped_file(p, BYPASS):
                files[p.relative_to(BYPASS).as_posix()] = p
    return files


def refresh(variant: str, write: bool = True, source_only: bool = False,
            require_core: bool = False) -> list:
    """Recompute one manifest.

    write=True always requires the variant core (fail-closed).
    write=False (check mode) verifies the core when present; when it is absent
    the core entry is skipped with an explicit message unless require_core or
    source_only is in effect (source_only always skips it).
    """
    if variant not in MANIFESTS:
        raise ValueError(f"unknown variant {variant!r}: use standard or bypass")
    if source_only and write:
        raise ValueError("source-only mode is check-only; core integrity is not verified")
    if source_only and require_core:
        raise ValueError("--source-only and --require-core conflict")
    manifest_path = MANIFESTS[variant]
    data = json.loads(manifest_path.read_text(encoding="utf-8"))
    listed = data.get("files", {})
    files = runtime_files(variant)
    if not isinstance(listed, dict) or CORE not in listed:
        raise SystemExit(f"{manifest_path}: missing required core manifest entry {CORE}")

    skip_core = False
    if source_only:
        print(f"{variant}: source-only check; {CORE} is NOT verified")
        skip_core = True
    elif CORE not in files:
        if write or require_core:
            raise SystemExit(core_missing_message(variant))
        print(f"{variant}: core not fetched; verifying tracked files only "
              f"({CORE} skipped; run {FETCH_HINT[variant]} to fetch it)")
        skip_core = True
    if skip_core:
        files.pop(CORE, None)

    missing = sorted(rel for rel in listed
                     if rel not in files and not (skip_core and rel == CORE))
    if missing:
        raise SystemExit(
            f"{manifest_path}: listed file(s) absent from the {variant} tree: "
            + ", ".join(missing)
        )

    stale = []
    for rel in sorted(files):
        digest = sha256_file(files[rel])
        old = listed.get(rel)          # None also covers files not yet listed
        if old != digest:
            stale.append((rel, old, digest))
            listed[rel] = digest

    # Nothing changed: leave the manifest byte-identical (stable manifest hash
    # means repeated builds produce the same APK and the device does not
    # re-extract a runtime that did not change).
    if not stale:
        return []

    data["files"] = dict(sorted(listed.items()))
    data["generated_at"] = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    data.setdefault("schema", 1)
    text = json.dumps(
        {"files": data["files"],
         "generated_at": data["generated_at"],
         "schema": data["schema"]},
        indent=2,
    ) + "\n"

    if write:
        tmp = manifest_path.with_suffix(".json.tmp")
        tmp.write_text(text, encoding="utf-8")
        tmp.replace(manifest_path)
        print(f"{variant}: {len(stale)} hash(es) refreshed -> {manifest_path.relative_to(ROOT)}")
    return stale


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__,
                                     formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("variants", nargs="*", metavar="VARIANT")
    parser.add_argument("--check", action="store_true")
    parser.add_argument("--source-only", action="store_true",
                        help="check tracked source assets only; exclude each variant's core")
    parser.add_argument("--require-core", action="store_true",
                        help="strict check: fail if the variant core has not been fetched")
    args = parser.parse_args()
    if args.source_only and not args.check:
        parser.error("--source-only requires --check (never writes partial integrity data)")
    if args.source_only and args.require_core:
        parser.error("--source-only and --require-core conflict")
    check_only = args.check
    variants = args.variants or ["standard", "bypass"]
    bad = []
    skipped_cores = []
    for variant in variants:
        if variant not in MANIFESTS:
            raise SystemExit(f"unknown variant {variant!r}: use standard or bypass")
        if check_only and CORE not in runtime_files(variant):
            skipped_cores.append(variant)
        stale = refresh(variant, write=not check_only, source_only=args.source_only,
                        require_core=args.require_core)
        for rel, old, new in stale:
            bad.append((variant, rel, old, new))
            print(f"  {variant}: {rel}\n    old={old}\n    new={new}")
    if check_only and bad:
        print("runtime manifest is stale — run: python3 tools/gen_runtime_manifest.py",
              file=sys.stderr)
        return 1
    if not bad:
        if args.source_only:
            print("runtime source assets match (core NOT verified)")
        elif check_only and skipped_cores:
            print("runtime source assets match (core NOT verified for: "
                  + ", ".join(skipped_cores) + ")")
        else:
            print("runtime manifest already matches the shipped files")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
