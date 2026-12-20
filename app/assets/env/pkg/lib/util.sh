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

# _pkg_proc_start PID -- field 22 (starttime) of /proc/PID/stat, used to tell a
# reused PID apart from the process that actually held a directory lock.
_pkg_proc_start() {
    local rest
    [ -r "/proc/$1/stat" ] || return 1
    rest="$(cat "/proc/$1/stat" 2>/dev/null)" || return 1
    rest="${rest##*) }"
    # shellcheck disable=SC2086
    set -- $rest
    [ "$#" -ge 20 ] || return 1
    printf '%s\n' "${20}"
}

# _pkg_proc_alive PID [START] -- true only when PID exists, is not a zombie and,
# when START is known, still has that start time (PID-reuse safe).
_pkg_proc_alive() {
    local pid="$1" start="${2:-}" rest state now
    case "$pid" in ''|*[!0-9]*) return 1 ;; esac
    [ -r "/proc/$pid/stat" ] || return 1
    rest="$(cat "/proc/$pid/stat" 2>/dev/null)" || return 1
    rest="${rest##*) }"
    # shellcheck disable=SC2086
    set -- $rest
    state="$1"; now="${20:-}"
    [ "$state" != "Z" ] || return 1
    [ -z "$start" ] || [ "$start" = "0" ] || [ "$start" = "$now" ]
}

# Serialize package commands and standalone DB/index operations. Nested calls in
# the same command inherit the lock through PKG_LOCK_HELD and never lock twice.
#
# The lock is a kernel flock(2) on $PKG_ROOT/.lock when flock(1) is available in
# $PREFIX/bin or PATH: the kernel releases it when the holder exits or is killed,
# so an abnormal exit can never leave the database permanently busy. A legacy
# empty .lock directory from older pkg versions is removed on first use; a
# non-empty directory is never deleted. Waiting is bounded by PKG_LOCK_TIMEOUT
# seconds (default 30, or PKG_LOCK_ATTEMPTS/10 when only that older knob is
# set) and times out with a readable "package database busy" error. Without
# flock(1), a directory lock carrying owner PID/starttime metadata is used; a
# lock is reclaimed only when its recorded owner is gone.
pkg_locked() (
    local root="${PKG_ROOT:?}"
    if [ "${PKG_LOCK_HELD:-}" = "$root" ]; then "$@"; exit $?; fi
    ensure_dirs || exit 1
    local lock="$root/.lock"
    local attempts="${PKG_LOCK_ATTEMPTS:-300}" timeout_s="${PKG_LOCK_TIMEOUT:-}"
    case "$attempts" in ''|*[!0-9]*) attempts=300 ;; esac
    if [ -n "$timeout_s" ]; then
        case "$timeout_s" in *[!0-9]*) timeout_s=30 ;; esac
    else
        timeout_s=$(( attempts / 10 ))
        [ "$timeout_s" -gt 0 ] || timeout_s=1
    fi
    local flock_bin=""
    if [ -x "$PREFIX/bin/flock" ]; then
        flock_bin="$PREFIX/bin/flock"
    elif command -v flock >/dev/null 2>&1; then
        flock_bin="$(command -v flock)"
    fi

    if [ -n "$flock_bin" ]; then
        # Legacy directory locks are empty by construction. rmdir is atomic and
        # can never remove a regular .lock file, so a new-style pkg that already
        # created the lock file cannot lose it to this cleanup.
        if [ -L "$lock" ]; then
            warn "package database busy (unexpected lock symlink): $lock"; exit 1
        elif [ -d "$lock" ]; then
            if ! rmdir "$lock" 2>/dev/null; then
                warn "package database busy (not an empty legacy lock): $lock"; exit 1
            fi
        elif [ -e "$lock" ] && [ ! -f "$lock" ]; then
            warn "package database busy (unexpected lock path): $lock"; exit 1
        fi
        if ! { : >>"$lock"; } 2>/dev/null; then
            warn "package database busy (cannot open lock): $lock"; exit 1
        fi
        exec 9>>"$lock"
        if ! "$flock_bin" -w "$timeout_s" 9; then
            warn "package database busy: $lock (waited ${timeout_s}s; another pkg process holds it)"
            exit 1
        fi
        # Diagnostic owner info; flock itself is released by the kernel when
        # this process (and every fd referring to it) goes away.
        printf '%s %s\n' "${BASHPID:-$$}" "$(_pkg_proc_start "${BASHPID:-$$}" 2>/dev/null || true)" >&9 2>/dev/null || true
        PKG_LOCK_HELD="$root"
        export PKG_LOCK_HELD
        "$@"
        exit $?
    fi

    # Fallback without flock(1): atomic directory lock whose owner file is named
    # owner.<pid>.<starttime>. That name makes stale-file removal precise: a
    # lock recreated by another process carries a different owner file, and
    # rmdir cannot remove a directory that still holds it. A directory with no
    # owner file (legacy leftover or a lock being initialized) is removed only
    # after this waiter watched it ownerless for a short grace period.
    local holder="${BASHPID:-$$}" grace="${PKG_LOCK_LEGACY_GRACE:-2}"
    local max_attempts=$(( timeout_s * 10 )) ownerless=0 entry foreign saw_owner owner_name owner_pid owner_start
    case "$grace" in ''|*[!0-9]*) grace=2 ;; esac
    [ "$max_attempts" -gt 0 ] || max_attempts=1
    attempts=0
    while ! mkdir "$lock" 2>/dev/null; do
        if [ -d "$lock" ] && [ ! -L "$lock" ]; then
            foreign=0; saw_owner=0
            for entry in "$lock"/* "$lock"/.[!.]*; do
                [ -e "$entry" ] || [ -L "$entry" ] || continue
                case "${entry##*/}" in
                    owner.*)
                        saw_owner=1
                        owner_name="${entry##*/}"
                        owner_pid="${owner_name#owner.}"; owner_pid="${owner_pid%%.*}"
                        owner_start="${owner_name##*.}"
                        if ! _pkg_proc_alive "$owner_pid" "$owner_start"; then
                            rm -f "$entry" 2>/dev/null
                            rmdir "$lock" 2>/dev/null || true
                        fi
                        ;;
                    *) foreign=1 ;;
                esac
            done
            if [ "$saw_owner" = 0 ] && [ "$foreign" = 0 ]; then
                ownerless=$((ownerless + 1))
                if [ "$ownerless" -ge $(( grace * 10 )) ]; then
                    rmdir "$lock" 2>/dev/null || true
                fi
            else
                ownerless=0
            fi
        fi
        attempts=$((attempts + 1))
        if [ "$attempts" -ge "$max_attempts" ]; then
            warn "package database busy: $lock (waited ${timeout_s}s; no lock was taken)"
            exit 1
        fi
        sleep 0.1
    done
    owner_name="owner.${holder}.$(_pkg_proc_start "$holder" 2>/dev/null || echo 0)"
    trap 'rm -f "$lock/$owner_name" 2>/dev/null; rmdir "$lock" 2>/dev/null || true' EXIT
    trap 'exit 130' INT
    trap 'exit 143' TERM HUP
    printf '%s %s\n' "$holder" "$(_pkg_proc_start "$holder" 2>/dev/null || echo 0)" > "$lock/$owner_name" 2>/dev/null || true
    PKG_LOCK_HELD="$root"
    export PKG_LOCK_HELD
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
