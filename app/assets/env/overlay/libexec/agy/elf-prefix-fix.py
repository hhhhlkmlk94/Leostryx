#!/usr/bin/env python3
"""Relocate Termux ELF path strings without changing offsets or file size.

Only the two known foreign prefixes are rewritten, at path boundaries. Existing
aliases are never replaced. Files are replaced atomically, preserving mode;
errors are reported and produce a nonzero exit status (stdout is a count).
"""
import argparse
from contextlib import nullcontext
import fcntl
import os
from pathlib import Path
import re
import stat
import sys
import tempfile

# Keep literals split so the installation text-rewrite pass leaves them intact.
FOREIGN = (("/data/" + "data/com." + "termux/files").encode(),
           ("/data/" + "user/0/com." + "termux/files").encode())


def derive_paths():
    supplied = os.environ.get("PREFIX")
    prefix = Path(supplied) if supplied else Path(__file__).absolute().parents[2]
    if not prefix.is_absolute() or prefix.name != "usr":
        raise ValueError("PREFIX must be an absolute application files/usr path")
    home = prefix.parent
    if home.name != "files":
        raise ValueError("PREFIX must end in files/usr")
    app = home.parent.name
    configured = os.environ.get("AGY_APPLICATION_ID")
    if configured and configured != app:
        raise ValueError("AGY_APPLICATION_ID disagrees with PREFIX")
    if not re.fullmatch(r"[A-Za-z0-9_]+(?:\.[A-Za-z0-9_]+)+", app):
        raise ValueError("invalid application id in PREFIX")
    # /data/data is the short alias for user 0 only. Never redirect a secondary
    # user's files into the user-0 application directory.
    short = Path("/data/data") / app / "files"
    if short.exists() and home.exists() and os.path.samefile(short, home):
        base = short.parent
    else:
        base = home.parent
    return prefix, home, base


def alias_for(home, base, size, create=True):
    width = size - len(os.fsencode(base)) - 1
    if width < 1 or width > 255:
        raise ValueError("application path is too long for an equal-length ELF alias")
    for char in "fghlx":
        candidate = base / (char * width)
        if os.path.lexists(candidate):
            if candidate.is_symlink() and candidate.resolve() == home.resolve():
                return os.fsencode(candidate)
            continue
        if not create:
            return os.fsencode(candidate)
        try:
            candidate.symlink_to("files")
        except FileExistsError:
            # Another helper may have created the same correct alias.
            if not candidate.is_symlink() or candidate.resolve() != home.resolve():
                continue
        if candidate.resolve() != home.resolve():
            raise ValueError("ELF alias does not resolve to application HOME")
        return os.fsencode(candidate)
    raise ValueError("all equal-length ELF alias names are already occupied")


def path_pattern(prefix):
    return re.compile(rb"(?<![A-Za-z0-9_./-])" + re.escape(prefix) + rb"(?=/|\x00)")


def rewrite(data, replacements):
    result = data
    for old, new in replacements:
        if len(old) != len(new):
            raise ValueError("ELF replacement changes byte length")
        result = path_pattern(old).sub(lambda _: new, result)
    if len(result) != len(data):
        raise ValueError("ELF length changed")
    return result


def iter_files(paths):
    seen = set()
    for target in paths:
        target = Path(target)
        if target.is_symlink():
            continue
        if target.is_dir():
            for root, dirs, files in os.walk(target, followlinks=False):
                dirs[:] = [d for d in dirs if not (Path(root) / d).is_symlink()]
                for name in files:
                    path = Path(root) / name
                    if not path.is_symlink() and path.is_file():
                        key = str(path.absolute())
                        if key not in seen:
                            seen.add(key)
                            yield path
        elif target.is_file():
            key = str(target.absolute())
            if key not in seen:
                seen.add(key)
                yield target
        else:
            raise FileNotFoundError(str(target))


def patch_file(path, home, base, check=False):
    with path.open("rb") as src:
        if src.read(4) != b"\x7fELF":
            return False
        src.seek(0)
        before = os.fstat(src.fileno())
        data = src.read()
    matches = [old for old in FOREIGN if path_pattern(old).search(data)]
    if not matches:
        return False
    replacements = [(old, alias_for(home, base, len(old), create=not check)) for old in matches]
    new = rewrite(data, replacements)
    if new == data:
        return False
    if check:
        return True
    # A hardlink may be used for multicall binaries; replacing one link would
    # leave its aliases behind. Require installation to materialize those first.
    if before.st_nlink != 1:
        raise ValueError("ELF has hard links; refusing partial relocation: " + str(path))
    fd, tmp = tempfile.mkstemp(prefix=".agyelf-", dir=path.parent)
    try:
        with os.fdopen(fd, "wb") as out:
            out.write(new)
            os.fchmod(out.fileno(), stat.S_IMODE(before.st_mode))
            out.flush()
            os.fsync(out.fileno())
        current = path.lstat()
        if (current.st_dev, current.st_ino, current.st_size, current.st_mtime_ns) != (
                before.st_dev, before.st_ino, before.st_size, before.st_mtime_ns):
            raise ValueError("ELF changed during relocation: " + str(path))
        os.replace(tmp, path)
    finally:
        if os.path.exists(tmp):
            os.unlink(tmp)
    return True


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("paths", nargs="*")
    parser.add_argument("--stdin", action="store_true", help="read newline-delimited paths")
    parser.add_argument("--check", action="store_true", help="count pending files without writing")
    args = parser.parse_args(argv)
    fixed = 0
    failed = False
    try:
        prefix, home, base = derive_paths()
        targets = args.paths
        if args.stdin:
            targets += [line.rstrip("\r\n") for line in sys.stdin if line.rstrip("\r\n")]
        if not targets:
            targets = [prefix]
        # Serialize helper invocations without deleting/recreating the lock inode.
        context = nullcontext() if args.check else (prefix / ".agy-elf-prefix.lock").open("a+b")
        with context as lock:
            if lock is not None:
                fcntl.flock(lock, fcntl.LOCK_EX)
            for path in iter_files(targets):
                try:
                    fixed += int(patch_file(path, home, base, args.check))
                except (OSError, ValueError) as exc:
                    print("elf-prefix-fix: " + str(exc), file=sys.stderr)
                    failed = True
    except (OSError, ValueError) as exc:
        print("elf-prefix-fix: " + str(exc), file=sys.stderr)
        failed = True
    print(fixed)
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
