#!/usr/bin/env python3
"""refresh_cache_bust.py — single check/write tool for web cache-bust hashes.

`app/assets/web/index.html` and `app/assets/web/agy_lazy.js` reference local
`./*.js` / `./*.css` assets with a `?v=<sha256[:8]>` suffix so the WebView does
not serve stale scripts/styles from its HTTP cache. The suffix is derived
deterministically from the referenced file's contents.

Historically the hash was rewritten in place during `rebuild.py`/CI, so the
committed sources drifted from the generated files. This tool is the only
writer now:

    python3 tools/refresh_cache_bust.py --check   # read-only; exit 1 when stale
    python3 tools/refresh_cache_bust.py --write   # update index.html / agy_lazy.js

Only relative `./name.js|css?v=...` references in those two documents are
touched; the surrounding markup/format and references to missing files are
kept verbatim. The build calls the same check code and never edits sources.

With no option the tool performs `--check`.
"""
import argparse
import hashlib
import os
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
WEB = ROOT / "app/assets/web"
DOCUMENTS = ("agy_lazy.js", "index.html")
REF_RE = re.compile(
    r'((?:src|href)=["\']|["\'])\./([^"\'?]+\.(?:js|css))\?v=([^"\']+)(["\'])'
)


def asset_hash(web_dir: Path, rel: str):
    target = Path(web_dir) / rel
    if not target.is_file():
        return None
    return hashlib.sha256(target.read_bytes()).hexdigest()[:8]


def rewrite_text(text: str, web_dir: Path):
    """Return (new_text, changes) where changes = [(rel, old_v, new_v), ...]."""
    changes = []

    def repl(match):
        prefix, rel, old_v, quote = (match.group(1), match.group(2),
                                     match.group(3), match.group(4))
        new_v = asset_hash(web_dir, rel)
        if new_v is None:
            return match.group(0)
        if new_v != old_v:
            changes.append((rel, old_v, new_v))
        return f"{prefix}./{rel}?v={new_v}{quote}"

    return REF_RE.sub(repl, text), changes


def find_stale(web_dir: Path = None):
    """Read-only: list (document, asset, old_v, new_v) for every stale reference."""
    web_dir = Path(WEB if web_dir is None else web_dir)
    stale = []
    for name in DOCUMENTS:
        doc = web_dir / name
        if not doc.is_file():
            continue
        text = doc.read_text(encoding="utf-8")
        _, changes = rewrite_text(text, web_dir)
        stale.extend((name, rel, old_v, new_v) for rel, old_v, new_v in changes)
    return stale


def apply_write(web_dir: Path = None):
    """Update stale references in place (atomic per document); returns changes."""
    web_dir = Path(WEB if web_dir is None else web_dir)
    written = []
    for name in DOCUMENTS:
        doc = web_dir / name
        if not doc.is_file():
            continue
        text = doc.read_text(encoding="utf-8")
        new_text, changes = rewrite_text(text, web_dir)
        if new_text == text:
            continue
        tmp = doc.with_name(doc.name + ".tmp")
        tmp.write_text(new_text, encoding="utf-8")
        try:
            os.chmod(tmp, doc.stat().st_mode & 0o7777)
        except OSError:
            pass
        tmp.replace(doc)
        written.extend((name, rel, old_v, new_v) for rel, old_v, new_v in changes)
    return written


def main() -> int:
    parser = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    group = parser.add_mutually_exclusive_group()
    group.add_argument("--check", action="store_true",
                       help="read-only; exit 1 when any ?v= hash is stale")
    group.add_argument("--write", action="store_true",
                       help="update stale ?v= hashes in index.html and agy_lazy.js")
    args = parser.parse_args()
    if args.write:
        changes = apply_write(WEB)
        for doc, rel, old_v, new_v in changes:
            print(f"{doc}: ./{rel}?v={old_v} -> ./{rel}?v={new_v}")
        if changes:
            print(f"cache-bust: updated {len(changes)} reference(s)")
        else:
            print("cache-bust: hashes already up to date")
        return 0
    stale = find_stale(WEB)
    for doc, rel, old_v, new_v in stale:
        print(f"{doc}: ./{rel}?v={old_v} -> ./{rel}?v={new_v}")
    if stale:
        print(f"cache-bust: {len(stale)} stale reference(s) — run: "
              f"python3 tools/refresh_cache_bust.py --write", file=sys.stderr)
        return 1
    print("cache-bust: hashes are up to date")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
