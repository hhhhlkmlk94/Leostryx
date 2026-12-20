#!/data/user/0/com.agyru.t2/files/usr/bin/bash
# util.sh -- shared helpers for pkg.

PKG_VERSION="0.1.0"

: "${PREFIX:?PREFIX must be exported by the AGY shell profile or pkg wrapper}"
PKG_ROOT="${PKG_ROOT:-$PREFIX/var/lib/pkg}"
PKG_DB="$PKG_ROOT/installed"
PKG_CACHE="$PKG_ROOT/cache"
PKG_INDEX="$PKG_ROOT/index"
PKG_ETC="$PREFIX/etc/pkg"

# TLS trust: the overlay ships the bundle at $PREFIX/etc/tls/cert.pem. Termux's
# curl is compiled with a /data/data/com.termux/... default, so point it at ours.
PKG_CERT="$PREFIX/etc/tls/cert.pem"
export SSL_CERT_FILE="$PKG_CERT"
export CURL_CA_BUNDLE="$PKG_CERT"
export OPENSSL_CONF="${OPENSSL_CONF:-$PREFIX/etc/tls/openssl.cnf}"

log()  { printf 'pkg: %s\n' "$*" >&2; }
warn() { printf 'pkg: warn: %s\n' "$*" >&2; }
die()  { printf 'pkg: error: %s\n' "$*" >&2; exit 1; }

ensure_dirs() { mkdir -p "$PKG_DB" "$PKG_CACHE" "$PKG_INDEX" "$PKG_ROOT/tmp"; }

# Serialize package commands and standalone DB/index operations. Nested calls in
# the same command inherit the lock; a bounded wait avoids hanging on stale locks.
pkg_locked() (
    if [ "${PKG_LOCK_HELD:-}" = "$PKG_ROOT" ]; then "$@"; exit $?; fi
    ensure_dirs || exit 1
    local lock="$PKG_ROOT/.lock" attempts=0
    until mkdir "$lock" 2>/dev/null; do
        attempts=$((attempts + 1))
        [ "$attempts" -lt "${PKG_LOCK_ATTEMPTS:-300}" ] || {
            warn "package database busy (or stale lock): $lock"; exit 1;
        }
        sleep 0.1
    done
    trap 'rmdir "$lock" 2>/dev/null || true' EXIT
    trap 'exit 130' INT
    trap 'exit 143' TERM HUP
    PKG_LOCK_HELD="$PKG_ROOT"
    "$@"
)

# rewrite_prefix [FILES_OR_DIRS...] -- convert foreign app-private paths. Each
# source match is rewritten once; generated HOME/PREFIX strings are never scanned
# again in the same pass. Own installation paths and literal template tokens stay.
rewrite_prefix() {
    local f
    local pattern='/data/(data|user/[0-9]+)/[^/[:space:]]+/files(/usr)?([^a-zA-Z0-9_.-]|$)'
    local targets=("$@") item
    if [ "${#targets[@]}" -eq 0 ] && [ ! -t 0 ]; then
        while IFS= read -r item; do [ -n "$item" ] && targets+=("$item"); done
    fi
    [ "${#targets[@]}" -gt 0 ] || targets=("$PREFIX")

    local files=() dirs=() t
    for t in "${targets[@]}"; do
        if [ -f "$t" ] && [ ! -L "$t" ]; then files+=("$t")
        elif [ -d "$t" ] && [ ! -L "$t" ]; then dirs+=("$t")
        elif [ -e "$t" ]; then continue
        fi
    done

    while IFS= read -r -d '' f; do
        [ ! -L "$f" ] || continue
        python3 - "$f" "$PREFIX" "${HOME:-${PREFIX%/usr}}" <<'PY' || return 1
import os, re, sys
path, prefix, home = map(os.fsencode, sys.argv[1:4])
with open(path, 'rb') as stream:
    data = stream.read()
rx = re.compile(rb'(/data/(?:data|user/[0-9]+)/([^/\\s]+)/files)(/usr)?(?=[^A-Za-z0-9_.-]|$)')
own_root = prefix[:-4] if prefix.endswith(b'/usr') else prefix
def replace(match):
    root, app, has_usr = match.group(1), match.group(2), match.group(3)
    # A HOME such as .../files/home shares a prefix-root; protect that root too.
    if (root == own_root or home == root or home.startswith(root + b'/')
            or prefix == root or prefix.startswith(root + b'/')
            or any(token in app for token in (b'[', b']', b'{', b'}', b'$'))
            or app.upper().startswith((b'APP_ID', b'PACKAGE', b'YOUR_', b'PLACEHOLDER'))):
        return match.group(0)
    return prefix if has_usr else home
updated = rx.sub(replace, data)
if updated != data:
    with open(path, 'wb') as stream:
        stream.write(updated)
PY
    done < <(
        if [ "${#files[@]}" -gt 0 ]; then grep -IlZ -E -e "$pattern" -- "${files[@]}"; fi
        if [ "${#dirs[@]}" -gt 0 ]; then grep -rIlZ -E -e "$pattern" -- "${dirs[@]}"; fi
    )
    # Empty filtered targets must not invoke the helper's default whole-prefix scan.
    [ "${#files[@]}" -gt 0 ] || [ "${#dirs[@]}" -gt 0 ] || return 0
    local elf_fixer="$PREFIX/libexec/agy/elf-prefix-fix.py"
    [ -f "$elf_fixer" ] || { warn "missing ELF prefix helper: $elf_fixer"; return 1; }
    command -v python3 >/dev/null 2>&1 || { warn "python3 required for ELF prefix repair"; return 1; }
    python3 "$elf_fixer" "${files[@]}" "${dirs[@]}"
}

load_conf() {
    [ -f "$PKG_ETC/repo.conf" ] && . "$PKG_ETC/repo.conf"
    : "${PKG_REPOS:=https://packages.termux.dev/apt/termux-main}"
    : "${PKG_CHANNEL:=stable}"
    : "${PKG_COMPONENT:=main}"
    : "${PKG_ARCH:=aarch64}"
    # data.tar paths are ./data/user/0/com.agyru.t2/files/usr/... -> 6 components.
    # deb_files strips by component count, not by a hardcoded prefix string.
    : "${PKG_DEB_STRIP:=6}"
}
