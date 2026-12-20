# 00-env.sh -- core environment of the tlx prefix.
export HOME="${HOME:-${PREFIX%/usr}/home}"
export TMPDIR="${TMPDIR:-$PREFIX/tmp}"
# AGY-CORE-ENV-BEGIN: shared with profile.d/00-env.sh (checked by tests).
# AGY-P1-2: keep runtime bridges first, without discarding caller PATH entries.
_agy_join_unique() {
    _agy_joined=""
    _agy_saved_ifs="$IFS"
    _agy_had_noglob=0
    case "$-" in *f*) _agy_had_noglob=1 ;; esac
    set -f
    IFS="${2:-:}"
    for _agy_entry in $1; do
        [ -n "$_agy_entry" ] || continue
        case ":$_agy_joined:" in *":$_agy_entry:"*) ;; *) _agy_joined="${_agy_joined:+$_agy_joined:}$_agy_entry" ;; esac
    done
    IFS="$_agy_saved_ifs"
    [ "$_agy_had_noglob" = 1 ] || set +f
}
_agy_rb="$HOME/runtime/bin"
_agy_head="$PREFIX/bin:/system/bin"
[ ! -d "$_agy_rb" ] || _agy_head="$_agy_rb:$_agy_head"
_agy_join_unique "$_agy_head:${PATH:-}"
export PATH="$_agy_joined"
_agy_join_unique "$PREFIX/lib:${LD_LIBRARY_PATH:-}"
export LD_LIBRARY_PATH="$_agy_joined"
_agy_preload="${LD_PRELOAD:-}"
# LSE compatibility must precede termux-exec, and inherited preloads survive.
[ ! -f "$PREFIX/lib/liblse_compat.so" ] || _agy_preload="$PREFIX/lib/liblse_compat.so:$_agy_preload"
[ ! -f "$PREFIX/lib/libtermux-exec.so" ] || _agy_preload="$_agy_preload:$PREFIX/lib/libtermux-exec.so"
_agy_join_unique "$_agy_preload"
if [ -n "$_agy_joined" ]; then export LD_PRELOAD="$_agy_joined"; else unset LD_PRELOAD; fi
unset _agy_rb _agy_head _agy_preload _agy_joined _agy_saved_ifs _agy_entry _agy_had_noglob
unset -f _agy_join_unique
# AGY-CORE-ENV-END
export TERMUX__PREFIX="$PREFIX"
export TERMUX__ROOTFS="/"
export TERMUX_APP__DATA_DIR="${PREFIX%/*}"
# Bridges set the package id for core-launched tools; derive it for direct shells.
if [ -z "${AGY_APPLICATION_ID:-}" ]; then
    _agy_pkg_dir="${PREFIX%/files/usr}"
    AGY_APPLICATION_ID="${_agy_pkg_dir##*/}"
    unset _agy_pkg_dir
fi
export AGY_APPLICATION_ID
export SSL_CERT_FILE="$PREFIX/etc/tls/cert.pem"
export CURL_CA_BUNDLE="$PREFIX/etc/tls/cert.pem"
export GIT_SSL_CAINFO="$PREFIX/etc/tls/cert.pem"
export GIT_CONFIG_NOSYSTEM=1
export GIT_ATTR_NOSYSTEM=1
export GIT_TEMPLATE_DIR="$PREFIX/share/git-core/templates"
export GIT_EXEC_PATH="$PREFIX/libexec/git-core"
export PAGER="less"
export OPENSSL_CONF="$PREFIX/etc/tls/openssl.cnf"
export LANG="${LANG:-C.UTF-8}"
export TZ="${TZ:-UTC}"
# CPU & toolchain compatibility: baseline ARMv8.0-A with dynamic outline atomics
export CFLAGS="-march=armv8-a -moutline-atomics ${CFLAGS:-}"
export CXXFLAGS="-march=armv8-a -moutline-atomics ${CXXFLAGS:-}"
mkdir -p "$TMPDIR" "$HOME" 2>/dev/null || true
# Ignore Android 16 traced_perf / profiler signals in all interactive and child shells
trap '' 36 37 2>/dev/null || true
