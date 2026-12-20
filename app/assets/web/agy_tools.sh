# agy-tools.sh — backend of Settings › Tools (Antigravity ZH-CN).
# Started only by the native AgyTools bridge:
#   bash agy-tools.sh <op> "<arg>"
# PREFIX/HOME come from the app; $PREFIX/etc/profile is already sourced.
# Machine-readable lines start with "@@" (parsed by agy_tools.js);
# everything else is the human log shown in the UI.
set -u
trap '' 36 37 2>/dev/null || true
OP="${1:-}"
shift 1 2>/dev/null || true
ARG="$*"

# 界面语言。应用在每次挂载设置页时通过 op setlang 写入 "$HOME/.agy_lang"，
# 因此后台操作（通知栏消息、错误提示）与其余 UI 使用相同的语言。
AGY_LANG="${AGY_LANG:-}"
if [ -z "$AGY_LANG" ]; then
    AGY_LANG="$(head -c 8 "$HOME/.agy_lang" 2>/dev/null || true)"
fi
case "$AGY_LANG" in
    zh|en) ;;
    *) AGY_LANG="zh" ;;
esac
export AGY_LANG

# L "中文" "english" — 按当前界面语言选择一行文本。
L() {
    if [ "$AGY_LANG" = "en" ]; then printf '%s' "$2"; else printf '%s' "$1"; fi
}

op_setlang() {
    case "${ARG:-}" in
        zh|en) printf '%s' "$ARG" > "$HOME/.agy_lang" 2>/dev/null || true ;;
        *) : ;;
    esac
    say "@@LANG $AGY_LANG"
}

SDK="$HOME/android-sdk"
CMDLINE_URL="https://dl.google.com/android/repository/commandlinetools-linux-11076708_latest.zip"
NDK_REPO="lzhiyong/termux-ndk"
ENVF="$PREFIX/etc/profile.d/60-agy-android.sh"
AGENTS="$PREFIX/etc/antigravity/AGENTS.md"
# JVM trust store normalisation (see AgyTruststore.java for the rationale).
AGY_SELF_DIR="$(cd "$(dirname "${BASH_SOURCE[0]:-$0}")" 2>/dev/null && pwd)"
# The web copy is authoritative. Old native-staged copies hand off to it so
# every launch path runs one implementation rather than drifting snapshots.
AGY_SELF_PATH="$(readlink -f "${BASH_SOURCE[0]:-$0}" 2>/dev/null || printf '%s' "${BASH_SOURCE[0]:-$0}")"
if [ -f "$HOME/web/agy_tools.sh" ] && \
   [ "$AGY_SELF_PATH" != "$(readlink -f "$HOME/web/agy_tools.sh" 2>/dev/null)" ]; then
    exec bash "$HOME/web/agy_tools.sh" "$OP" "$ARG"
fi
TS_DIR="$PREFIX/etc/antigravity/truststore"
TS_SRC="$AGY_SELF_DIR/AgyTruststore.java"
# The native bridge stages only this shell script, not its sibling Java source.
[ -f "$TS_SRC" ] || TS_SRC="$HOME/web/AgyTruststore.java"
TS_OUT="$TS_DIR/cacerts.jks"

say()  { printf '%s\n' "$*"; }
step() { printf '\n== %s\n' "$*"; }
fail() { printf '@@error %s\n' "$*"; exit 1; }

# jvm_env_ensure — guarantee the JVM sandbox flags even in a stale shell.
# $PREFIX/etc/profile.d/65-agy-jvm.sh only runs for fresh login shells. The
# AgyTools bridge and the background daemon inherit whatever environment the
# app had at launch, and before this fix that environment carried
# -Duser.home but NOT -Djavax.net.ssl.trustStore. The JVM then falls back to a
# bundled cacerts it cannot open (PKCS12 protected by "changeit", default
# password is empty) -> ZERO trust anchors -> every Gradle/Maven HTTPS call
# dies with "the trustAnchors parameter must be non-empty".
# Repair it in-process so downloads work no matter how we were started.
jvm_env_ensure() {
    local c store="" pass="" magic add="" selfsuff="" tmpd=""
    for c in "${JAVA_HOME:-}/lib/security/cacerts" \
             "$PREFIX/lib/jvm/java-21-openjdk/lib/security/cacerts" \
             "$PREFIX/lib/jvm/java-17-openjdk/lib/security/cacerts" \
             "$PREFIX/etc/tls/certs/java/cacerts"
    do
        [ -f "$c" ] || continue
        store="$c"
        magic="$(od -An -tx1 -N4 "$c" 2>/dev/null | tr -d ' \n')"
        case "$magic" in
            feedfeed)
                pass=""                     # JKS keeps the default (empty) password
                # The JDK's own store, once normalised by jvm_truststore_normalize,
                # is an empty-password JKS: a default JVM opens it with no flags at
                # all, and forcing trustStorePassword would only break the MAC.
                case "$c" in */lib/security/cacerts) selfsuff=1 ;; esac
                ;;
            *) pass="changeit" ;;           # Termux PKCS12 stores
        esac
        break
    done
    case "${JAVA_TOOL_OPTIONS:-}" in
        *-Duser.home=*) : ;;
        *) add="$add -Duser.home=$HOME" ;;
    esac
    tmpd="${TMPDIR:-$PREFIX/tmp}"
    if [ ! -d "$tmpd" ] || [ ! -w "$tmpd" ]; then tmpd="$PREFIX/tmp"; fi
    mkdir -p "$tmpd" 2>/dev/null || true
    case "${JAVA_TOOL_OPTIONS:-}" in
        *-Djava.io.tmpdir=*) : ;;
        *) add="$add -Djava.io.tmpdir=$tmpd" ;;
    esac
    if [ -n "$store" ] && [ -z "$selfsuff" ]; then
        case "${JAVA_TOOL_OPTIONS:-}" in
            *-Djavax.net.ssl.trustStore=*) : ;;
            *) add="$add -Djavax.net.ssl.trustStore=$store -Djavax.net.ssl.trustStorePassword=$pass" ;;
        esac
    fi
    if [ -n "$add" ]; then
        export JAVA_TOOL_OPTIONS="${add# }${JAVA_TOOL_OPTIONS:+ $JAVA_TOOL_OPTIONS}"
    fi
}
jvm_env_ensure

# ------------------------------------------------------------ JVM trust store
# The flags above only reach processes that source profile.d or call this
# script. The app core forks JVMs with the environment it had at launch, and
# that environment carries -Duser.home but no truststore flags — so those JVMs
# open the bundled PKCS12 cacerts with an EMPTY password, get ZERO anchors and
# fail every HTTPS call with:
#   InvalidAlgorithmParameterException: the trustAnchors parameter must be non-empty
# (measured: Gradle resolved nothing from Maven Central/Google until this was
# fixed; `verify jvm` was green because the flags made the check pass).
# The durable fix is to normalise the store itself: merge every CA bundle we
# have into one JKS written with an empty password — the only encoding a
# default JVM opens with all certificates intact (PKCS12 re-encoded with an
# empty password reloads with 0 entries) — and install it as the JDK default.
ts_magic() { od -An -tx1 -N4 "$1" 2>/dev/null | tr -d ' \n'; }

jdk_home_active() { # -> the JDK a plain `java` resolves to
    local j
    for j in "${JAVA_HOME:-}" "$PREFIX/lib/jvm/java-21-openjdk" "$PREFIX/lib/jvm/java-17-openjdk"; do
        [ -n "$j" ] && [ -x "$j/bin/java" ] && { printf '%s' "$j"; return 0; }
    done
    return 1
}

ts_compile() { # compile AgyTruststore once, portable across every installed JDK
    local cls="$TS_DIR/AgyTruststore.class" rel="" v
    [ -f "$TS_SRC" ] || return 1
    # A class built by JDK 21 is version 65 and JDK 17 refuses to load it
    # (UnsupportedClassVersionError: file version 65, runtime accepts 61).
    # The helper uses Java 7+ syntax only, so target 11 — loadable by 11/17/21/25
    # — and fall back only when this javac does not know that release.
    if [ -f "$cls" ] && [ ! "$TS_SRC" -nt "$cls" ]; then
        case "$(cat "$TS_DIR/AgyTruststore.release" 2>/dev/null)" in
            8|11|17) return 0 ;;
            # Compiled without a release flag: accept only when the class is
            # still loadable by Java 17 (61) and newer.
            default) case "$(ts_class_version "$cls")" in 0|5[0-9]|6[0-9]) return 0 ;; esac ;;
        esac
    fi
    mkdir -p "$TS_DIR" 2>/dev/null || return 1
    for rel in 11 17 8 ""; do
        v=""
        [ -n "$rel" ] && v="--release $rel"
        # shellcheck disable=SC2086
        javac $v -d "$TS_DIR" "$TS_SRC" >/dev/null 2>&1 && break
    done
    [ -f "$cls" ] || return 1
    printf '%s\n' "${rel:-default}" > "$TS_DIR/AgyTruststore.release" 2>/dev/null
    [ -f "$cls" ]
}

# ts_class_version <class> -> major class-file version (65 for Java 21, 61 for 17)
ts_class_version() {
    od -An -tu1 -j7 -N1 "$1" 2>/dev/null | tr -d ' \n' | sed 's/^$/0/'
}

ts_java() { java -cp "$TS_DIR" AgyTruststore "$@"; }

ts_selfsuff() { # <store> -> 0 when a flag-free JVM opens it with all certs
    [ -f "$1" ] || return 1
    [ "$(ts_magic "$1")" = feedfeed ] || return 1
    [ "$(stat -c %s "$1" 2>/dev/null || echo 0)" -ge 100000 ] 2>/dev/null
}

# jdk_list — every JDK under $PREFIX/lib/jvm in a stable order.
jdk_list() {
    local j
    for j in "$PREFIX"/lib/jvm/java-*-openjdk; do
        [ -x "$j/bin/java" ] && printf '%s\n' "$j"
    done
}

# ts_store_of <jdk> — the cacerts path of a JDK, following a link only when it
# resolves inside our prefix. A dangling link (packages built for Termux point
# at /data/data/com.termux/..., which does not exist here) yields the path
# itself so the caller can replace it.
ts_store_of() { printf '%s' "$1/lib/security/cacerts"; }

# ts_source <path> — add <path> to the union sources when it is a real store.
ts_source() {
    local p="$1" magic
    [ -f "$p" ] || return 0
    [ -s "$p" ] || return 0
    magic="$(ts_magic "$p")"
    case "$magic" in
        feedfeed) printf 'JKS:-:%s\n' "$p" ;;
        3083*|3082*) printf 'PKCS12:changeit:%s\n' "$p" ;;
    esac
}

jvm_truststore_normalize() { # -> 0 when this run installed/repaired at least one store
    local jdk ts out n spec fixed=0
    local -a specs=()

    # The Termux CA bundle is the most complete source and it is a plain JKS.
    while IFS= read -r spec; do specs+=("$spec"); done <<EOF
$(ts_source "$PREFIX/etc/tls/certs/java/cacerts")
$(ts_source "$PREFIX/etc/ssl/certs/java/cacerts")
EOF

    # Per-JDK stores (and their PKCS12 backups) are merged in as well, so a JDK
    # that already has anchors does not lose them.
    while IFS= read -r jdk; do
        ts="$(ts_store_of "$jdk")"
        if [ -L "$ts" ]; then
            case "$(readlink -f "$ts" 2>/dev/null)" in
                "$PREFIX"/*) while IFS= read -r spec; do specs+=("$spec"); done <<EOF
$(ts_source "$(readlink -f "$ts")")
EOF
                ;;
            esac
        else
            while IFS= read -r spec; do specs+=("$spec"); done <<EOF
$(ts_source "$ts")
$(ts_source "$ts.pkcs12.orig")
EOF
        fi
    done < <(jdk_list)

    # Deduplicate source paths while keeping order.
    local -a uniq=()
    local seen=" "
    for spec in "${specs[@]}"; do
        [ -n "$spec" ] || continue
        case "$seen" in *" $spec "*) continue ;; esac
        seen="$seen$spec "
        uniq+=("$spec")
    done
    [ "${#uniq[@]}" -gt 0 ] || return 1
    ts_compile || return 1
    out="$(ts_java union "$TS_OUT" "${uniq[@]}" 2>&1)" || return 1
    n="$(printf '%s\n' "$out" | sed -n 's/^@@entries \([0-9][0-9]*\)$/\1/p' | tail -n1)"
    [ "${n:-0}" -ge 100 ] 2>/dev/null || return 1

    while IFS= read -r jdk; do
        ts="$(ts_store_of "$jdk")"
        ts_selfsuff "$ts" && continue          # already an empty-password JKS
        # Keep the original once. A symlink is not backed up: its target may
        # live in another sandbox and copying it would only copy brokenness.
        if [ -f "$ts" ] && [ ! -L "$ts" ] && [ ! -f "$ts.pkcs12.orig" ]; then
            cp -f "$ts" "$ts.pkcs12.orig" 2>/dev/null || :
        fi
        mkdir -p "$(dirname "$ts")" 2>/dev/null || continue
        # Never write through a foreign link: replace it with a real file.
        [ -L "$ts" ] && rm -f "$ts" 2>/dev/null
        cp -f "$TS_OUT" "$ts" 2>/dev/null || continue
        # Prove it with the environment a Gradle daemon actually gets: no flags.
        if ! env -u JAVA_TOOL_OPTIONS -u _JAVA_OPTIONS "$jdk/bin/java" -cp "$TS_DIR" AgyTruststore defcheck >/dev/null 2>&1; then
            if [ -f "$ts.pkcs12.orig" ]; then
                cp -f "$ts.pkcs12.orig" "$ts" 2>/dev/null
            fi
            continue
        fi
        fixed=$((fixed + 1))
    done < <(jdk_list)
    [ "$fixed" -gt 0 ]
}

# pkg_retry <cmd...> — retry a pkg/network command on transient failures.
# Mobile/VPN links routinely reset connections (curl error 35 "Recv failure"),
# which pkg surfaces as "download failed"; most installs succeed on a retry.
pkg_retry() {
    local n=1 max=3 rc refreshed=0
    # fetch.sh in the packaged prefix is the single source for download logic.
    while :; do
        # Bound a stalled install in the native process, not just in the UI.
        # The next queued item starts only after this command has exited.
        if [ "${1:-}" = python3 ] && [ "${2:-}" = -m ] && [ "${3:-}" = pip ]; then
            local pip_log="$PREFIX/tmp/agy-pip-$$-$n.log"
            mkdir -p "$PREFIX/tmp"
            set -o pipefail
            timeout --signal=TERM --kill-after=15s 600 "$@" 2>&1 | tee "$pip_log"
            rc=$?
            set +o pipefail
            if [ "$rc" -eq 0 ]; then
                rm -f "$pip_log"
                return 0
            fi
            if [ "$rc" -eq 124 ] || [ "$rc" -eq 137 ]; then
                rm -f "$pip_log"
                step "installation timed out; continuing with the next selected component"
                return "$rc"
            fi
            # Deterministic build/resolution errors never heal on retry; fail fast.
            if grep -qE 'Failed to build|platform android is not supported|No matching distribution found|ResolutionImpossible|subprocess-exited-with-error' "$pip_log" 2>/dev/null; then
                rm -f "$pip_log"
                return "$rc"
            fi
            rm -f "$pip_log"
        elif { [ "${1:-}" = pkg ] && { [ "${2:-}" = install ] || [ "${2:-}" = update ]; }; } || { [ "${1:-}" = npm ] && [ "${2:-}" = install ]; }; then
            local limit=900
            [ "${1:-}" = pkg ] && [ "${2:-}" = update ] && limit=300
            timeout --signal=TERM --kill-after=15s "$limit" "$@" && return 0 || rc=$?
        else
            "$@" && return 0 || rc=$?
        fi
        if [ "$rc" -eq 124 ] || [ "$rc" -eq 137 ]; then
            step "installation timed out; continuing with the next selected component"
            return "$rc"
        fi
        if [ "$rc" -eq 44 ]; then
            if [ "$refreshed" -eq 0 ] && [ "${1:-}" = pkg ] && [ "${2:-}" = install ]; then
                refreshed=1
                step "Package not found (HTTP 404); refreshing repository index once"
                pkg update || return 44
                continue
            fi
            return 44
        fi
        [ "$n" -ge "$max" ] && return 1
        n=$((n + 1))
        step "transient failure, retry $n/$max"
        sleep $((n * 3))
    done
}

index_fresh() {
    # pkg index younger than 6 hours?
    local f
    f="$(ls -t "$PREFIX"/var/lib/pkg/index/repo.*.Packages "$HOME"/.pkg/index/repo.*.Packages 2>/dev/null | head -n1)"
    [ -n "$f" ] || return 1
    [ -n "$(find "$f" -mmin -360 2>/dev/null)" ]
}
ensure_index() {
    if ! index_fresh; then
        step "pkg update"
        pkg_retry pkg update || fail "pkg update"
    fi
}

# Single source for the Android SDK/NDK/Java profile: the same template is
# shipped as overlay/etc/profile.d/60-agy-android.sh and embedded verbatim in
# agy-fix-paths. write_env never keeps a second, drifting copy.
android_env_profile() {
    cat <<'AGY_ANDROID_PROFILE'
# 60-agy-android.sh — Android SDK / NDK / Java for shells and Gradle.
# AGY-ANDROID-ENV-v1; canonical overlay template mirrored by agy-fix-paths.
# Device paths come from $PREFIX and $HOME at run time, never from constants.
_agy_sdk="${HOME:-}/android-sdk"
export ANDROID_HOME="$_agy_sdk"
export ANDROID_SDK_ROOT="$_agy_sdk"
[ -d "$_agy_sdk/cmdline-tools/latest/bin" ] && export PATH="$PATH:$_agy_sdk/cmdline-tools/latest/bin"
for _d in "$_agy_sdk"/ndk/*/; do [ -d "$_d" ] && export ANDROID_NDK_HOME="${_d%/}" ANDROID_NDK_ROOT="${_d%/}"; done; unset _d
[ -n "${JAVA_HOME:-}" ] && [ ! -x "$JAVA_HOME/bin/java" ] && unset JAVA_HOME
[ -z "${JAVA_HOME:-}" ] && [ -x "${PREFIX:-}/lib/jvm/java-21-openjdk/bin/java" ] && export JAVA_HOME="${PREFIX:-}/lib/jvm/java-21-openjdk"
[ -z "${JAVA_HOME:-}" ] && [ -x "${PREFIX:-}/lib/jvm/java-17-openjdk/bin/java" ] && export JAVA_HOME="${PREFIX:-}/lib/jvm/java-17-openjdk"
[ -n "${JAVA_HOME:-}" ] && [ -x "$JAVA_HOME/bin/java" ] && export PATH="$JAVA_HOME/bin:$PATH"
[ -d "${HOME:-}/flutter_sdk/bin" ] && export PATH="${HOME:-}/flutter_sdk/bin:$PATH" && export FLUTTER_ROOT="${HOME:-}/flutter_sdk"
export GRADLE_USER_HOME="${HOME:-}/.gradle"
# tesseract is built for a Termux prefix and looks for language data outside
# this sandbox; point it at the real models instead, otherwise
# "tesseract --list-langs" reports 0 languages and OCR runs fail.
[ -d "${PREFIX:-}/share/tessdata" ] && export TESSDATA_PREFIX="${PREFIX:-}/share/tessdata"
unset _agy_sdk
AGY_ANDROID_PROFILE
}

write_env() {
    mkdir -p "$(dirname "$ENVF")" "$PREFIX/tmp"
    local env_tmp="$PREFIX/tmp/.agy-envf-$$-$RANDOM" changed=0
    if ! android_env_profile > "$env_tmp"; then
        rm -f "$env_tmp"
        fail "write $ENVF"
    fi
    # Only touch the file when the content really differs: selfheal counts a
    # repair by exit status, and an unconditional rewrite never reaches fixed=0.
    if cmp -s "$env_tmp" "$ENVF"; then
        rm -f "$env_tmp"
    else
        mv -f "$env_tmp" "$ENVF" 2>/dev/null || { rm -f "$env_tmp"; fail "write $ENVF"; }
        changed=1
    fi
    mkdir -p "$HOME/.gradle" "$PREFIX/tmp"
    local gp="$HOME/.gradle/gradle.properties" gp_before="$PREFIX/tmp/.agy-gp-$$-$RANDOM"
    touch "$gp"
    cp -f "$gp" "$gp_before" 2>/dev/null || : > "$gp_before"
    if [ -x "$PREFIX/bin/aapt2" ]; then
        grep -q '^android.aapt2FromMavenOverride=' "$gp" \
            && sed -i "s#^android.aapt2FromMavenOverride=.*#android.aapt2FromMavenOverride=$PREFIX/bin/aapt2#" "$gp" \
            || printf 'android.aapt2FromMavenOverride=%s\n' "$PREFIX/bin/aapt2" >> "$gp"
    fi
    grep -q '^org.gradle.daemon=' "$gp" || printf 'org.gradle.daemon=false\n' >> "$gp"
    grep -q '^org.gradle.native=' "$gp" || printf 'org.gradle.native=false\n' >> "$gp"
    grep -q '^org.gradle.jvmargs=' "$gp" || printf 'org.gradle.jvmargs=-Xmx1536m\n' >> "$gp"
    # Keep existing JVM options and add only missing Android-specific paths.
    local gp_tmp="$gp.agy-tmp-$$"
    awk -v tmp="$PREFIX/tmp" -v home="$HOME" '
      /^org[.]gradle[.]jvmargs=/ {
        if ($0 !~ /(^|[[:space:]])-Djava[.]io[.]tmpdir=/) $0=$0 " -Djava.io.tmpdir=" tmp
        if ($0 !~ /(^|[[:space:]])-Duser[.]home=/) $0=$0 " -Duser.home=" home
      } {print}
    ' "$gp" > "$gp_tmp" && mv "$gp_tmp" "$gp" || { rm -f "$gp_tmp"; fail "update Gradle JVM paths"; }
    # Let the agent know where everything is.
    if [ -f "$AGENTS" ] && ! grep -q 'AGY-TOOLS-ANDROID' "$AGENTS"; then
        cat >> "$AGENTS" <<EOF

<!-- AGY-TOOLS-ANDROID -->
## Android toolchain (installed from Settings › Tools)
- Before Gradle/SDK/NDK commands run: \`. "\$PREFIX/etc/profile.d/60-agy-android.sh"\` (sets ANDROID_HOME, JAVA_HOME, ANDROID_NDK_HOME).
- Android SDK: \`$SDK\` (write \`sdk.dir=$SDK\` into a project's local.properties).
- aapt2 is the native Termux build; Gradle uses it via android.aapt2FromMavenOverride in ~/.gradle/gradle.properties.
- Build with \`gradle assembleDebug --no-daemon\` or \`bash ./gradlew assembleDebug --no-daemon\` (never \`./gradlew\`: /bin/sh does not exist on Android).
- node, npm, java, gradle, sdkmanager, ndk-build, npm global CLIs have bridges in runtime/bin that load this environment automatically.
EOF
        changed=1
    fi
    if [ -f "$AGENTS" ] && ! grep -q 'AGY-KMP-COMPAT' "$AGENTS"; then
        cat >> "$AGENTS" <<'EOF'

<!-- AGY-KMP-COMPAT -->
## KMP/Compose compatibility
- Match compileSdk to the requirements of the project's dependencies; install the corresponding Android platform before building.
- When an older KMP androidTarget() project encounters AGP 9 new-DSL or built-in Kotlin conflicts, consult project compatibility and consider android.newDsl=false and android.builtInKotlin=false in that project's gradle.properties. Do not set them globally.
- For Gradle launcher issues on Android, check JAVA_TOOL_OPTIONS for user.home and java.io.tmpdir and use the configured Gradle bridge; keep project JVM options and build logs for diagnosis.
EOF
        changed=1
    fi
    # gradle.properties may have gained keys or JVM paths above.
    cmp -s "$gp_before" "$gp" || changed=1
    rm -f "$gp_before"
    [ "$changed" -eq 1 ]
}

# ------------------------------------------------------------ agent bridges
# The agent's shell runs with the core environment: runtime/bin first, no
# LD_LIBRARY_PATH / LD_PRELOAD. pkg creates runtime/bin bridges only for binaries
# of packages it installs. Tools that come from npm, sdkmanager or the NDK (and
# scripts with "#!/usr/bin/env" / "#!/bin/sh" shebangs, which do not exist on
# Android) need bridges of their own; the Android/Java env is loaded in each.
RB="$PREFIX/../runtime/bin"
BRIDGED="node npm npx corepack yarn pnpm pnpx tsc tsserver java javac javap jdeps jshell jar keytool kotlin kotlinc gradle mvn sdkmanager avdmanager apkanalyzer lint ndk-build aapt aapt2 aidl d8 apksigner zipalign adb apktool jadx ffmpeg ffprobe tesseract magick convert git"
make_bridge() { # name
    local name="$1" target="$PREFIX/bin/$1" first runner="" tmp="$RB/.agy-bridge-$1-$$"
    [ -e "$target" ] || return 0
    [ -d "$RB" ] || return 0
    first="$(head -c 160 "$(readlink -f "$target")" 2>/dev/null | tr -d "\000" | head -n 1)"
    case "$first" in
        "#!"*node*)            runner='"$PREFIX/bin/node" ' ;;
        "#!"*sh*|"#!"*bash*)   runner='"$PREFIX/bin/bash" ' ;;
    esac
    cat > "$tmp" <<EOF
#!/system/bin/sh
# AGY tools bridge -> \$PREFIX/bin/$name
PREFIX='$PREFIX'
export PREFIX TERMUX__PREFIX="\$PREFIX"
export TERMUX_APP__DATA_DIR="\${PREFIX%/*}"
export HOME="\${HOME:-\${PREFIX%/usr}/home}"
# AGY-CORE-ENV: keep runtime bridges first, without dropping caller entries.
_agy_join_unique() {
    _agy_joined=""
    _agy_saved_ifs="\$IFS"
    _agy_had_noglob=0
    case "\$-" in *f*) _agy_had_noglob=1 ;; esac
    set -f
    IFS="\${2:-:}"
    for _agy_entry in \$1; do
        [ -n "\$_agy_entry" ] || continue
        case ":\$_agy_joined:" in *":\$_agy_entry:"*) ;; *) _agy_joined="\${_agy_joined:+\$_agy_joined:}\$_agy_entry" ;; esac
    done
    IFS="\$_agy_saved_ifs"
    [ "\$_agy_had_noglob" = 1 ] || set +f
}
_agy_rb="\$HOME/runtime/bin"
_agy_head="\$PREFIX/bin:/system/bin"
[ ! -d "\$_agy_rb" ] || _agy_head="\$_agy_rb:\$_agy_head"
_agy_join_unique "\$_agy_head:\${PATH:-}"
export PATH="\$_agy_joined"
_agy_join_unique "\$PREFIX/lib:\${LD_LIBRARY_PATH:-}"
export LD_LIBRARY_PATH="\$_agy_joined"
_agy_preload="\${LD_PRELOAD:-}"
# LSE compatibility must precede termux-exec, and inherited preloads survive.
[ ! -f "\$PREFIX/lib/liblse_compat.so" ] || _agy_preload="\$PREFIX/lib/liblse_compat.so:\$_agy_preload"
[ ! -f "\$PREFIX/lib/libtermux-exec.so" ] || _agy_preload="\$_agy_preload:\$PREFIX/lib/libtermux-exec.so"
_agy_join_unique "\$_agy_preload"
if [ -n "\$_agy_joined" ]; then export LD_PRELOAD="\$_agy_joined"; else unset LD_PRELOAD; fi
# TMPDIR follows a writable caller value; fall back to the prefix tmp dir.
_agy_tmp="\${TMPDIR:-}"
case "\$_agy_tmp" in /*) ;; *) _agy_tmp="" ;; esac
[ -n "\$_agy_tmp" ] || _agy_tmp="\$PREFIX/tmp"
mkdir -p "\$_agy_tmp" 2>/dev/null || true
if [ ! -d "\$_agy_tmp" ] || [ ! -w "\$_agy_tmp" ]; then
    _agy_tmp="\$PREFIX/tmp"
    mkdir -p "\$_agy_tmp" 2>/dev/null || true
fi
export TMPDIR="\$_agy_tmp"
if [ -z "\${AGY_APPLICATION_ID:-}" ]; then
    _agy_pkg_dir="\${PREFIX%/files/usr}"
    AGY_APPLICATION_ID="\${_agy_pkg_dir##*/}"
    export AGY_APPLICATION_ID
fi
export SSL_CERT_FILE="\$PREFIX/etc/tls/cert.pem"
export CURL_CA_BUNDLE="\$PREFIX/etc/tls/cert.pem"
export GIT_SSL_CAINFO="\$PREFIX/etc/tls/cert.pem"
export GIT_CONFIG_NOSYSTEM=1
export GIT_ATTR_NOSYSTEM=1
export GIT_TEMPLATE_DIR="\$PREFIX/share/git-core/templates"
export GIT_EXEC_PATH="\$PREFIX/libexec/git-core"
export OPENSSL_CONF="\$PREFIX/etc/tls/openssl.cnf"
export PAGER="\${PAGER:-less}"
export LANG="\${LANG:-C.UTF-8}"
export TZ="\${TZ:-UTC}"
unset _agy_rb _agy_head _agy_preload _agy_joined _agy_saved_ifs _agy_entry _agy_had_noglob _agy_tmp _agy_pkg_dir
unset -f _agy_join_unique
case "$name" in
  java|javac|javap|jdeps|jshell|jar|keytool|kotlin|kotlinc|gradle|mvn|sdkmanager|avdmanager|apkanalyzer|lint|d8|apksigner|apktool|jadx)
    case " \${JAVA_TOOL_OPTIONS:-} " in *" -Duser.home="*) ;; *) JAVA_TOOL_OPTIONS="\${JAVA_TOOL_OPTIONS:+\$JAVA_TOOL_OPTIONS }-Duser.home=\$HOME" ;; esac
    case " \$JAVA_TOOL_OPTIONS " in *" -Djava.io.tmpdir="*) ;; *) JAVA_TOOL_OPTIONS="\$JAVA_TOOL_OPTIONS -Djava.io.tmpdir=\$TMPDIR" ;; esac
    export JAVA_TOOL_OPTIONS ;;
esac
case "$name" in
  gradle) case " \${GRADLE_OPTS:-} " in *" -Dorg.gradle.native="*) ;; *) export GRADLE_OPTS="\${GRADLE_OPTS:+\$GRADLE_OPTS }-Dorg.gradle.native=false" ;; esac ;;
esac
[ -f "\$PREFIX/etc/profile.d/60-agy-android.sh" ] && . "\$PREFIX/etc/profile.d/60-agy-android.sh"
# Resolve symlinks: scripts like ndk-build locate their resources via \$0.
exec $runner"\$(readlink -f "\$PREFIX/bin/$name")" "\$@"
EOF
    chmod 755 "$tmp" && mv -f "$tmp" "$RB/$name" || { rm -f "$tmp"; fail "bridge $name"; }
}
refresh_build_tools() {
    local bt t dest target
    for bt in "$SDK"/build-tools/*; do
        [ -d "$bt" ] || continue
        for t in aapt aapt2 aidl zipalign d8 apksigner; do
            target="$PREFIX/bin/$t"; dest="$bt/$t"
            [ -x "$target" ] || continue
            [ "$(readlink "$dest" 2>/dev/null || true)" = "$target" ] && continue
            # Preserve original SDK executables or user-created wrappers once.
            if [ -e "$dest" ] && [ ! -L "$dest" ] && [ ! -e "$dest.agy-original" ]; then
                cp -p "$dest" "$dest.agy-original" || fail "backup $dest"
            fi
            ln -sf "$target" "$dest.agy-new" || fail "prepare $dest"
            mv -f "$dest.agy-new" "$dest" || fail "update $dest"
        done
    done
}
refresh_bridges() {
    # Restore entry points omitted by package post-install scripts when the
    # actual executable exists. Never replace an existing working command.
    local j target selected existing
    selected="${JAVA_HOME:-}"
    if [ -z "$selected" ] || [ ! -x "$selected/bin/java" ]; then
        selected=""
        for target in "$PREFIX/lib/jvm/java-21-openjdk" "$PREFIX/lib/jvm/java-17-openjdk"; do
            if [ -x "$target/bin/java" ]; then selected="$target"; break; fi
        done
    fi
    for j in java javac javap jdeps jshell jar keytool; do
        [ -n "$selected" ] && [ -x "$selected/bin/$j" ] || continue
        # Replace only missing or previously generated links into the JDK tree.
        if [ -L "$PREFIX/bin/$j" ]; then
            existing="$(readlink -f "$PREFIX/bin/$j" 2>/dev/null || true)"
            case "$existing" in "$PREFIX"/lib/jvm/*/bin/"$j") ln -sf "$selected/bin/$j" "$PREFIX/bin/$j" ;; esac
        elif [ ! -e "$PREFIX/bin/$j" ]; then
            ln -s "$selected/bin/$j" "$PREFIX/bin/$j"
        fi
    done
    for j in npm npx; do
        target="$PREFIX/lib/node_modules/npm/bin/$j-cli.js"
        if [ ! -e "$PREFIX/bin/$j" ] && [ -f "$target" ]; then ln -sf "$target" "$PREFIX/bin/$j"; fi
    done
    # SDK / NDK entry points into $PREFIX/bin first.
    local t
    for t in sdkmanager avdmanager apkanalyzer lint; do
        [ -e "$SDK/cmdline-tools/latest/bin/$t" ] && [ ! -e "$PREFIX/bin/$t" ] && ln -s "$SDK/cmdline-tools/latest/bin/$t" "$PREFIX/bin/$t"
    done
    for t in "$SDK"/ndk/*/ndk-build; do [ -e "$t" ] && ln -sf "$t" "$PREFIX/bin/ndk-build"; done
    refresh_build_tools
    local n
    for n in $BRIDGED; do make_bridge "$n"; done
    # npm globals that are not in the list (new CLIs) get bridges too.
    # Use a single `find` instead of forking `readlink` across 1000+ binaries.
    if [ -d "$PREFIX/lib/node_modules" ]; then
        while IFS= read -r t; do
            [ -n "$t" ] && make_bridge "$t"
        done < <(find "$PREFIX/bin" -maxdepth 1 -type l -lname '*node_modules*' -printf '%f\n' 2>/dev/null)
    fi
}

# ------------------------------------------------------------ broken entries
# A tool can be "installed" and still be impossible to run: a dangling symlink,
# or a script whose shebang names an interpreter that does not exist here
# (packages built for Termux point at /data/data/com.termux/..., and Android has
# no /bin/sh). Both fail with "No such file or directory" and look like a
# missing tool. Report them so they can be repaired instead of guessed at.
scan_broken() {
    local f n h magic interp
    [ -d "$PREFIX/bin" ] || return 0
    for f in "$PREFIX"/bin/*; do
        n="${f##*/}"
        if [ -L "$f" ] && [ ! -e "$f" ]; then
            say "@@broken $n dangling -> $(readlink "$f")"
            continue
        fi
        [ -f "$f" ] || continue
        magic="$(od -An -tx1 -N4 "$f" 2>/dev/null | tr -d ' \n')"
        case "$magic" in 7f454c46) continue ;; esac   # ELF: the kernel runs it
        h="$(head -c 160 "$f" 2>/dev/null | head -n1 | tr -d '\0\r')"
        case "$h" in '#!'*) : ;; *) continue ;; esac
        # Take the interpreter itself (first word after the shebang), so
        # `#!/…/usr/bin/env python3` is judged by env and `#!/…/bin/sh` by sh.
        interp="${h#\#!}"
        interp="${interp%% *}"
        [ -n "$interp" ] || continue
        case "$interp" in
            /data/data/com.termux/*)
                say "@@broken $n foreign-shebang $interp" ; continue ;;
        esac
        if [ -x "$interp" ]; then
            # A working interpreter; `env` additionally needs its target on PATH.
            case "${h#\#!}" in
                */env\ *|*/env\	*)
                    local env_args target
                    local -a env_words=()
                    env_args="${h#*env}"
                    read -r -a env_words <<< "$env_args"
                    if [ "${env_words[0]:-}" = "-S" ]; then
                        target="${env_words[1]:-}"
                    else
                        target="${env_words[0]:-}"
                    fi
                    [ -n "$target" ] && command -v "$target" >/dev/null 2>&1 \
                        || say "@@broken $n missing-interpreter $interp ${target:-unknown}"
                    ;;
            esac
            continue
        fi
        say "@@broken $n missing-interpreter $interp"
    done
}

# ------------------------------------------------------------ status
op_status() {
    # Fast: read pkg's own index/db files with one awk each (no pkg calls,
    # no network). Index is refreshed only by install/upgrade.
    # Shared-storage SDK guard: /storage/emulated/0 is mounted noexec, so
    # ELF build-tools binaries there cannot run (Permission denied). Also
    # detect stub scripts with a shebang from a foreign sandbox (e.g. the
    # historical com.agr path) — Gradle fails with "cannot start process".
    case "$SDK" in
        /storage/*|/sdcard/*|/mnt/*)
            say "@@sdkhome shared $SDK" ;;
        *)
            say "@@sdkhome internal $SDK" ;;
    esac
    local stub_t stub_f stub_head
    for stub_f in "$SDK"/build-tools/*/aidl "$SDK"/build-tools/*/apksigner "$SDK"/build-tools/*/d8; do
        [ -f "$stub_f" ] || continue
        stub_head="$(head -c 80 "$stub_f" 2>/dev/null | tr -d '\0' || true)"
        case "$stub_head" in
            "#!"*) case "$stub_head" in
                *"$PREFIX"*) : ;; # our own sandbox: fine
                *) stub_t="${stub_f#$SDK/build-tools/}"; say "@@stub $stub_t foreign-shebang" ;;
            esac ;;
        esac
    done
    # Active Gradle distribution and selected AGP version.
    local gl ga
    if [ -L "$PREFIX/bin/gradle" ]; then
        gl="$(readlink "$PREFIX/bin/gradle")"
        case "$gl" in
            */gradle-*/bin/gradle) gl="$(printf '%s' "$gl" | sed -n 's|.*/gradle-\([0-9][0-9.]*\)/bin/gradle$|\1|p')" ;;
            *) gl=""
        esac
        [ -n "$gl" ] && say "@@gradle-active $gl"
    fi
    local cd_ cb
    for cd_ in "$GRDIST"/gradle-*/bin/gradle; do
        [ -x "$cd_" ] || continue
        cb="${cd_#"$GRDIST/gradle-"}"; cb="${cb%/bin/gradle}"
        say "@@gradle-cached $cb"
    done
    ga="$(agp_read_state)"
    if [ -z "$ga" ]; then
        ga="$(grep -m1 '^# AGY-AGP: ' "$HOME/AGENTS.md" 2>/dev/null | sed 's/^# AGY-AGP: //')"
        # migrate to persistent state if AGENTS.md still carries a valid selection
        case "$ga" in [0-9]*[0-9])
            mkdir -p "$(dirname "$AGP_STATE")" 2>/dev/null
            printf '%s\n' "$ga" > "$AGP_STATE" 2>/dev/null || true
        ;; esac
    fi
    [ -n "$ga" ] && say "@@agp-active $ga"
    local ac
    for ac in $(agp_cached_versions); do
        say "@@agp-cached $ac"
    done
    local IDX="$PREFIX/var/lib/pkg/index" DB="$PREFIX/var/lib/pkg/installed"
    # Reuse the local package lists. Downloads are handled by install or index.
    if [ -z "$(ls "$IDX"/repo.*.tsv 2>/dev/null)" ]; then
        for f in "$IDX"/repo.*.Packages "$HOME"/.pkg/index/repo.*.Packages; do
            [ -s "$f" ] && awk -f "$PREFIX/libexec/pkg/lib/index.awk" "$f" > "${f%.Packages}.tsv" 2>/dev/null || true
        done
    fi
    local names="${ARG//,/ }"
    {
        # available: repo.N.tsv  (name<TAB>version<TAB>...)
        cat "$IDX"/repo.*.tsv 2>/dev/null | awk -F'\t' '{print "A\t"$1"\t"$2}'
        # installed by pkg: <name>.meta with version= (parsed fast in single awk)
        [ -d "$DB" ] && awk '
            FNR == 1 { n = FILENAME; sub(".*/", "", n); sub("[.]meta$", "", n); }
            /^version=/ && !(n in seen) { sub("^version=", ""); print "I\t" n "\t" $0; seen[n] = 1; }
        ' "$DB"/*.meta 2>/dev/null
        # installed by the bootstrap (dpkg status)
        [ -f "$PREFIX/var/lib/dpkg/status" ] && awk '
            /^Package:/ {p=$2} /^Version:/ {v=$2}
            /^Status:.*installed/ {s=1}
            /^$/ {if (s && p != "" && v != "") print "I\t"p"\t"v; p=""; v=""; s=0}' "$PREFIX/var/lib/dpkg/status"
    } | awk -F'\t' -v want="$names" '
        BEGIN { n = split(want, w, " "); for (i = 1; i <= n; i++) need[w[i]] = 1 }
        $1 == "A" && ($2 in need) { av[$2] = $3 }
        $1 == "I" && ($2 in need) { iv[$2] = $3 }
        END { for (k in need) printf "@@pkg %s %s %s\n", k, (k in av ? av[k] : "-"), (k in iv ? iv[k] : "-") }'
    [ -n "$(ls "$IDX"/repo.*.tsv "$IDX"/repo.*.Packages 2>/dev/null)" ] && say "@@index ok" || say "@@index -"
    [ -x "$SDK/cmdline-tools/latest/bin/sdkmanager" ] && say "@@special cmdline-tools ok" || say "@@special cmdline-tools -"
    local p
    for p in "$SDK"/platforms/android-*; do
        [ -d "$p" ] || continue
        if [ -s "$p/android.jar" ] && [ -s "$p/source.properties" ]; then say "@@special platform $(basename "$p")"; else say "@@special platform $(basename "$p") incomplete"; fi
    done
    for p in "$SDK"/build-tools/*; do
        [ -d "$p" ] || continue
        if [ -s "$p/source.properties" ] && [ -s "$p/lib/d8.jar" ] && [ -s "$p/core-lambda-stubs.jar" ]; then say "@@special build-tools $(basename "$p")"; else say "@@special build-tools $(basename "$p") incomplete"; fi
    done
    for p in "$SDK"/ndk/*; do [ -d "$p" ] && say "@@special ndk $(basename "$p")"; done
    if [ -x "$HOME/flutter_sdk/bin/flutter" ] && [ -x "$HOME/flutter_sdk/bin/cache/dart-sdk/bin/dart" ] && [ -f "$HOME/flutter_sdk/bin/cache/flutter_tools.snapshot" ]; then say "@@special flutter ok"; else say "@@special flutter -"; fi
    command -v pnpm >/dev/null 2>&1 && say "@@npm pnpm ok" || say "@@npm pnpm -"
    command -v tsc  >/dev/null 2>&1 && say "@@npm typescript ok" || say "@@npm typescript -"
    # PyPI extras (catalog kind: pip). Dist metadata in site-packages is enough
    # here: status must stay fast and start no interpreters; `verify` runs the
    # real checks. find -iname — casing of *.dist-info follows the wheel name.
    local pd pf
    for pd in ropper ropgadget pwntools; do
        pf="$(find "$PREFIX"/lib/python3*/site-packages -maxdepth 1 \
                \( -iname "$pd-*.dist-info" -o -iname "$pd-*.egg-info" \) \
                -print -quit 2>/dev/null)"
        [ -n "$pf" ] && say "@@pip $pd ok" || say "@@pip $pd -"
    done
    # Seeded environment packages (native installer + selfheal). Values may
    # contain spaces ("failed: reason"): the UI takes everything after name.
    # A missing state file simply means "no seeds recorded" and is not an error.
    if [ -f "$HOME/.agy-env-seeds.properties" ]; then
        awk '
            /^[A-Za-z0-9_.+-]+\.status=/ {
                i = index($0, "="); k = substr($0, 1, i - 1); v = substr($0, i + 1)
                sub(/\.status$/, "", k)
                gsub(/\r/, "", v)
                gsub(/\\/, "\\\\", v)
                st[k] = v
            }
            END { for (k in st) print "@@seed " k " " st[k] }
        ' "$HOME/.agy-env-seeds.properties" 2>/dev/null | sort -k2,2
    fi
    say "@@done"
}
op_index() { step "pkg update"; pkg_retry pkg update || fail "pkg update"; say "@@done"; }

# ------------------------------------------------------------ install / remove / upgrade
sync_resolver() {
    local src="$PREFIX/../web/agy_resolver.sh" dst="$PREFIX/libexec/pkg/lib/resolver.sh"
    [ -s "$src" ] && [ -f "$dst" ] || fail "dependency resolver is missing"
    if ! cmp -s "$src" "$dst"; then
        cp "$src" "$dst.agy-new" && mv -f "$dst.agy-new" "$dst" || fail "cannot update dependency resolver"
    fi
}
node_package_installed() {
    [ -f "$PREFIX/var/lib/pkg/installed/$1.meta" ] ||
    awk -v pkg="$1" 'BEGIN{p=0} /^Package: /{p=($2==pkg)} p && /^Status: .* installed$/{found=1} END{exit !found}' "$PREFIX/var/lib/dpkg/status" 2>/dev/null
}
check_node_conflicts() {
    local n
    case " $ARG " in *" nodejs "*) case " $ARG " in *" nodejs-lts "*) fail "Node.js variants cannot be installed together; select one" ;; esac ;; esac
    for n in $ARG; do
        case "$n" in
            nodejs-lts) if ! node_package_installed nodejs-lts && node_package_installed nodejs; then fail "Node.js current is already installed; select one version before switching"; fi ;;
            nodejs) if ! node_package_installed nodejs && node_package_installed nodejs-lts; then fail "Node.js LTS is already installed; select one version before switching"; fi ;;
        esac
    done
}
op_install() {
    [ -n "$ARG" ] || fail "nothing to install"
    ensure_index
    sync_resolver
    check_node_conflicts
    step "pkg install $ARG"
    # shellcheck disable=SC2086
    if ! pkg_retry pkg install $ARG; then
        # A single package has already exhausted pkg_retry; do not repeat it.
        case "$ARG" in *" "*) ;; *) fail "pkg install: $ARG" ;; esac
        step "batch install failed; retrying package by package"
        local p ok=1 preferred_node=""
        case " $ARG " in *" nodejs-lts "*) preferred_node=nodejs-lts ;; *" nodejs "*) preferred_node=nodejs ;; esac
        if [ -n "$preferred_node" ]; then
            step "pkg install $preferred_node (selected Node.js version first)"
            pkg_retry pkg install "$preferred_node" || fail "selected Node.js installation failed; remaining packages were not installed"
        fi
        for p in $ARG; do
            [ "$p" = "$preferred_node" ] && continue
            step "pkg install $p"
            pkg_retry pkg install "$p" || { ok=0; say "@@warn failed: $p"; }
        done
        [ "$ok" = "1" ] || fail "pkg install (some packages failed)"
    fi
    case " $ARG " in
        *" nodejs "*|*" nodejs-lts "*)
            step "pkg install npm"
            pkg_retry pkg install npm || fail "npm installation failed"
            ;;
    esac
    case " $ARG " in
        *" litecli "*)
            if command -v python3 >/dev/null 2>&1 && ! python3 -c 'import click, prompt_toolkit, configobj, sqlparse, cli_helpers, pygments' >/dev/null 2>&1; then
                step "pip install litecli Python dependencies"
                pkg_retry python3 -m pip install --disable-pip-version-check --timeout 20 --retries 2 \
                    "cli-helpers[styles]" click configobj prompt-toolkit pygments sqlparse \
                    || fail "litecli dependencies installation failed"
            fi
            ;;
    esac
    case " $ARG " in
        *" tmux "*)
            if [ -f "$PREFIX/bin/tmux" ] && [ ! -L "$PREFIX/bin/tmux" ] && [ "$(head -c 2 "$PREFIX/bin/tmux" 2>/dev/null)" != "#!" ]; then
                mv -f "$PREFIX/bin/tmux" "$PREFIX/bin/tmux.bin"
                cat > "$PREFIX/bin/tmux" <<'TMUXWRAP'
#!/usr/bin/env sh
_D="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
export TMUX_TMPDIR="${TMUX_TMPDIR:-${_D%/bin}/var/run}"
mkdir -p "$TMUX_TMPDIR" 2>/dev/null || true
exec "$_D/tmux.bin" "$@"
TMUXWRAP
                chmod 755 "$PREFIX/bin/tmux"
                agy-fix-paths "$PREFIX/bin/tmux" >/dev/null 2>&1 || true
            fi
            ;;
    esac
    # pkg rewrites paths per extracted package. Rescanning the whole prefix here
    # duplicates that work and can take minutes for large SDK/node trees.
    case " $ARG " in
        *" nodejs"*)
            npm config set prefix "$PREFIX" >/dev/null 2>&1 || true ;;
    esac
    write_env
    refresh_bridges
    case " $ARG " in
        *" nodejs "*|*" nodejs-lts "*)
            "$RB/node" --version || fail "Node.js verification failed"
            "$RB/npm" --version || fail "npm verification failed"
            ;;
    esac
    say "@@done"
}
op_remove() {
    [ -n "$ARG" ] || fail "nothing to remove"
    step "pkg remove $ARG"
    # shellcheck disable=SC2086
    pkg remove $ARG || fail "pkg remove"
    say "@@done"
}
# AGY-P2-11：pkg 升级前预览的更新摘要 (JSON)
op_pkgstats() {
    python3 - "$PREFIX/var/lib/pkg" <<'PSEOF'
import os, sys, json, re, subprocess
base = sys.argv[1]

def deb_cmp(left, right):
    """Return -1/0/1 using Debian ordering, with a deterministic fallback."""
    if left == right:
        return 0
    try:
        if subprocess.run(["dpkg", "--compare-versions", left, "gt", right],
                          stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL).returncode == 0:
            return 1
        if subprocess.run(["dpkg", "--compare-versions", left, "lt", right],
                          stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL).returncode == 0:
            return -1
    except (OSError, ValueError):
        pass
    def fallback(value):
        epoch, _, rest = value.partition(":")
        upstream, sep, revision = rest.rpartition("-")
        if not sep:
            upstream, revision = rest, "0"
        def parts(text):
            return tuple((0, int(x)) if x.isdigit() else (1, x)
                         for x in re.findall(r"[0-9]+|[A-Za-z]+", text))
        return (int(epoch) if epoch.isdigit() else 0, parts(upstream), parts(revision))
    return (fallback(left) > fallback(right)) - (fallback(left) < fallback(right))
try:
    inst = {}
    d = os.path.join(base, "installed")
    for f in os.listdir(d):
        if f.endswith(".meta"):
            meta = {}
            for line in open(os.path.join(d, f)):
                if "=" in line:
                    k, v = line.strip().split("=", 1)
                    meta[k] = v
            inst[meta.get("name", f[:-5])] = meta.get("version", "")
    avail = {}
    index_dir = os.path.join(base, "index")
    # Merge every configured repository in numeric order; lower repo numbers
    # retain priority when the same package appears in several repositories.
    def repo_order(path):
        name = os.path.basename(path)
        suffix = name[len("repo."):-len(".tsv")]
        return (0, int(suffix)) if suffix.isdigit() else (1, suffix)
    for index_path in sorted((os.path.join(index_dir, f) for f in os.listdir(index_dir)
                              if f.startswith("repo.") and f.endswith(".tsv")), key=repo_order):
        for line in open(index_path, encoding="utf-8"):
            p = line.rstrip("\n").split("\t")
            if len(p) >= 11:
                try:
                    candidate = (p[1], int(p[9]))
                except ValueError:
                    continue
                current = avail.get(p[0])
                if current is None or deb_cmp(candidate[0], current[0]) > 0:
                    avail[p[0]] = candidate
    upd = [(n, v, avail[n][0], avail[n][1]) for n, v in inst.items()
           if n in avail and deb_cmp(avail[n][0], v) > 0]
    print(json.dumps({"rc": "0", "count": len(upd), "bytes": sum(u[3] for u in upd)}))
except Exception as e:
    print(json.dumps({"rc": "1", "error": str(e)}))
PSEOF
}
op_upgrade() {
    step "pkg update"; pkg_retry pkg update || fail "pkg update"
    step "pkg upgrade"; pkg_retry pkg upgrade || fail "pkg upgrade"
    # pkg upgrade rewrites each package during extraction.
    write_env
    refresh_bridges
    say "@@done"
}
op_npm() {
    # Global npm packages, e.g. "pnpm typescript"
    command -v npm >/dev/null 2>&1 || fail "npm missing: install Node.js first"
    # TypeScript 7+ ships a native per-platform binary (tsgo) that has no
    # Android build (process.platform = "android"), so tsc crashes there.
    # Pin the pure-JS 5.x compiler, which runs everywhere.
    local pkgs="" p
    for p in $ARG; do
        case "$p" in
            typescript) pkgs="$pkgs typescript@5" ;;
            *)          pkgs="$pkgs $p" ;;
        esac
    done
    step "npm install -g$pkgs"
    # shellcheck disable=SC2086
    pkg_retry npm install -g --fetch-retries=5 --fetch-retry-maxtimeout=60000 $pkgs || fail "npm install: $ARG"
    step "Fix paths in npm tools"
    agy-fix-paths "$PREFIX/bin" "$PREFIX/lib/node_modules" || fail "fix paths"
    refresh_bridges
    for p in $ARG; do
        case "$p" in
            typescript) step "Verify TypeScript compiler"; "$RB/tsc" --version || fail "TypeScript compiler verification failed" ;;
            pnpm) step "Verify pnpm"; "$RB/pnpm" --version || fail "pnpm verification failed" ;;
        esac
    done
    say "@@done"
}

# ------------------------------------------------------------ PyPI (kind: pip)
pip_ensure_pkg_deps() {
    local missing="" p
    for p in "$@"; do
        node_package_installed "$p" || missing="$missing $p"
    done
    missing="${missing# }"
    [ -n "$missing" ] || return 0
    ensure_index
    sync_resolver
    step "pkg install $missing (native dependencies for pip)"
    # shellcheck disable=SC2086
    pkg_retry pkg install $missing || fail "pkg install native deps: $missing"
}
pip_link_native_lib() {
    local pkg_name="$1" soname="$2" sp
    [ -f "$PREFIX/lib/$soname" ] || return 0
    sp="$(python3 -c 'import sysconfig; print(sysconfig.get_path("purelib"))' 2>/dev/null || true)"
    if [ -n "$sp" ] && [ -d "$sp/$pkg_name" ]; then
        mkdir -p "$sp/$pkg_name/lib"
        ln -sf "$PREFIX/lib/$soname" "$sp/$pkg_name/lib/$soname"
    fi
}
pip_ensure_capstone() {
    pip_ensure_pkg_deps capstone
    pip_link_native_lib capstone libcapstone.so
    python3 -c 'import capstone' >/dev/null 2>&1 && return 0
    local ver="" spec="capstone<6"
    ver="$(sed -n 's/^version=//p' "$PREFIX/var/lib/pkg/installed/capstone.meta" 2>/dev/null | head -n1 | cut -d- -f1)"
    [ -n "$ver" ] && spec="capstone==$ver"
    step "pip install $spec (using system libcapstone.so)"
    LIBCAPSTONE_PATH="$PREFIX/lib" pkg_retry python3 -m pip install \
        --disable-pip-version-check --timeout 20 --retries 2 "$spec" \
        || LIBCAPSTONE_PATH="$PREFIX/lib" pkg_retry python3 -m pip install \
            --disable-pip-version-check --timeout 20 --retries 2 "capstone<6" \
        || fail "pip install: capstone"
    pip_link_native_lib capstone libcapstone.so
}
pip_ensure_unicorn() {
    pip_ensure_pkg_deps unicorn
    pip_link_native_lib unicorn libunicorn.so
    python3 -c 'import unicorn' >/dev/null 2>&1 && return 0
    local ver="" spec="unicorn"
    ver="$(sed -n 's/^version=//p' "$PREFIX/var/lib/pkg/installed/unicorn.meta" 2>/dev/null | head -n1 | cut -d- -f1)"
    [ -n "$ver" ] && spec="unicorn==$ver"
    step "pip install $spec (using system libunicorn.so)"
    LIBUNICORN_PATH="$PREFIX/lib" pkg_retry python3 -m pip install \
        --disable-pip-version-check --timeout 20 --retries 2 "$spec" \
        || fail "pip install: unicorn"
    pip_link_native_lib unicorn libunicorn.so
}
pip_ensure_zstandard() {
    python3 -c 'import zstandard' >/dev/null 2>&1 && return 0
    pip_ensure_pkg_deps zstd clang
    step "pip install zstandard (linking system libzstd)"
    CFLAGS="-I$PREFIX/include" LDFLAGS="-L$PREFIX/lib" \
        pkg_retry python3 -m pip install --disable-pip-version-check --timeout 20 --retries 2 \
        --config-settings="--build-option=--system-zstd" zstandard \
        || fail "pip install: zstandard"
}
pip_ensure_filebytes() {
    python3 -c 'import filebytes' >/dev/null 2>&1 && return 0
    # filebytes 0.10.2 setup.py uses ast.Str removed in Python 3.14.
    # Download the sdist directly and patch setup.py before building.
    local fb_dir="$PREFIX/tmp/agy-fb-$$" fb_src=""
    mkdir -p "$fb_dir"
    step "pip install filebytes (Python 3.14 setup.py compat)"
    if python3 - "$fb_dir" <<'PYEOF'
import json, os, sys, tarfile, urllib.request
d = sys.argv[1]
meta = json.loads(urllib.request.urlopen("https://pypi.org/pypi/filebytes/json", timeout=20).read())
url = next(u["url"] for u in meta["urls"] if u["packagetype"] == "sdist")
tgz = os.path.join(d, os.path.basename(url))
urllib.request.urlretrieve(url, tgz)
with tarfile.open(tgz) as tf:
    tf.extractall(d)
src = next(os.path.join(d, x) for x in os.listdir(d) if os.path.isdir(os.path.join(d, x)))
sp = os.path.join(src, "setup.py")
txt = open(sp, encoding="utf-8").read()
txt = txt.replace("ast.Str", "ast.Constant").replace(".value.s", ".value.value")
open(sp, "w", encoding="utf-8").write(txt)
PYEOF
    then
        fb_src="$(find "$fb_dir" -maxdepth 1 -type d -name 'filebytes-*' | head -n1)"
        if [ -n "$fb_src" ]; then
            pkg_retry python3 -m pip install --disable-pip-version-check --timeout 20 --retries 2 --no-deps "$fb_src" \
                || { rm -rf "$fb_dir"; fail "pip install: filebytes"; }
        fi
    fi
    rm -rf "$fb_dir"
    python3 -c 'import filebytes' >/dev/null 2>&1 || fail "pip install: filebytes"
}
op_pip() {
    # Global PyPI packages, e.g. "ropper ropgadget pwntools". pip installs into
    # the sandbox prefix; console scripts land in $PREFIX/bin.
    [ -n "$ARG" ] || fail "nothing to install"
    if ! command -v python3 >/dev/null 2>&1 || ! python3 -m pip --version >/dev/null 2>&1; then
        pip_ensure_pkg_deps python python-pip
    fi
    command -v python3 >/dev/null 2>&1 || fail "python3 missing: install Python first"
    python3 -m pip --version >/dev/null 2>&1 || fail "pip missing: install python-pip first"
    # On Android (sys.platform == "android"), pip rejects manylinux wheels and
    # falls back to compiling C/Rust extensions from source — psutil fails
    # outright ("platform android is not supported") and capstone/unicorn/zstd
    # compile for tens of minutes. Pre-install Termux prebuilt binaries via pkg
    # and point capstone/unicorn/zstandard at the system shared libraries.
    local p
    for p in $ARG; do
        case "$p" in
            ropper)
                pip_ensure_capstone
                pip_ensure_filebytes
                ;;
            ropgadget|ROPgadget)
                pip_ensure_capstone
                ;;
            pwntools)
                pip_ensure_pkg_deps python-psutil python-cryptography python-bcrypt python-pynacl capstone unicorn zstd clang
                pip_ensure_capstone
                pip_ensure_unicorn
                pip_ensure_zstandard
                ;;
        esac
    done
    step "pip install $ARG"
    # shellcheck disable=SC2086
    LIBCAPSTONE_PATH="$PREFIX/lib" LIBUNICORN_PATH="$PREFIX/lib" \
        pkg_retry python3 -m pip install --disable-pip-version-check --timeout 20 --retries 2 $ARG || fail "pip install: $ARG"
    case " $ARG " in
        *" ropper "*)
            # Android SELinux forbids /dev/shm SemLock used by multiprocessing.JoinableQueue.
            python3 - <<'PYROP' || true
import pathlib, ropper
p = pathlib.Path(ropper.__file__).parent / "options.py"
src = p.read_text(encoding="utf-8")
old = "ropper_options['multiprocessing'] = not self.__args.single"
new = "ropper_options['multiprocessing'] = False if __import__('sys').platform == 'android' else (not self.__args.single)"
if old in src:
    p.write_text(src.replace(old, new, 1), encoding="utf-8")
PYROP
            ;;
    esac
    step "Fix paths in pip tools"
    local _fresh=() _f
    while IFS= read -r _f; do
        [ -n "$_f" ] && _fresh+=("$_f")
    done < <(find "$PREFIX/bin" -maxdepth 1 -type f -size -64k -mmin -10 2>/dev/null)
    if [ "${#_fresh[@]}" -gt 0 ]; then
        agy-fix-paths "${_fresh[@]}" || true
    fi
    refresh_bridges
    say "@@done"
}
op_pipremove() {
    [ -n "$ARG" ] || fail "nothing to remove"
    step "pip uninstall $ARG"
    # shellcheck disable=SC2086
    python3 -m pip uninstall -y $ARG || fail "pip uninstall: $ARG"
    say "@@done"
}

# ------------------------------------------------------------ Android SDK
need_java() {
    if ! command -v java >/dev/null 2>&1; then
        ensure_index
        step "pkg install openjdk-17 (required by sdkmanager)"
        pkg_retry pkg install openjdk-17 || fail "openjdk-17"
    fi
    write_env
    . "$ENVF"
}
op_sdk() {
    need_java
    mkdir -p "$SDK"
    if [ ! -x "$SDK/cmdline-tools/latest/bin/sdkmanager" ]; then
        step "Download Android command-line tools"
        local z="$PREFIX/tmp/cmdline-tools.zip" stage
        [ ! -e "$SDK/cmdline-tools/latest" ] || fail "Existing cmdline-tools/latest is incomplete; preserved for inspection"
        curl -# -fL --retry 5 --retry-all-errors --retry-delay 3 --retry-max-time 600 -o "$z" "$CMDLINE_URL" || fail "download cmdline-tools"
        mkdir -p "$SDK/cmdline-tools"
        stage="$(mktemp -d "$PREFIX/tmp/agy-cmdline.XXXXXX")" || fail "create temporary directory"
        if ! unzip -q "$z" -d "$stage" || [ ! -f "$stage/cmdline-tools/bin/sdkmanager" ]; then
            rm -rf "$stage"
            fail "invalid cmdline-tools archive"
        fi
        mv "$stage/cmdline-tools" "$SDK/cmdline-tools/latest" || fail "move cmdline-tools"
        rmdir "$stage" 2>/dev/null || true
        rm -f "$z"
    fi
    write_env
    . "$ENVF"
    local cacerts="$PREFIX/etc/tls/certs/java/cacerts"
    [ -f "$cacerts" ] || cacerts="$PREFIX/lib/jvm/java-17-openjdk/lib/security/cacerts"
    [ -f "$cacerts" ] || cacerts="$PREFIX/lib/jvm/java-21-openjdk/lib/security/cacerts"
    if [ -f "$cacerts" ]; then
        case "${JAVA_TOOL_OPTIONS:-}" in
            *trustStore=*) : ;;
            *) export JAVA_TOOL_OPTIONS="-Djavax.net.ssl.trustStore=$cacerts${JAVA_TOOL_OPTIONS:+ $JAVA_TOOL_OPTIONS}" ;;
        esac
    fi
    local comps="${ARG:-platforms;android-35 build-tools;35.0.0}"
    # API 37.x lives in the canary channel (channel 3); add --channel=3 automatically
    local channel_flag=""
    case "$comps" in
        *android-37*|*build-tools\;37*) channel_flag="--channel=3" ;;
    esac
    step "Accept licenses"
    yes | bash "$SDK/cmdline-tools/latest/bin/sdkmanager" --sdk_root="$SDK" $channel_flag --licenses || fail "sdkmanager license acceptance failed"
    step "sdkmanager $comps"
    # shellcheck disable=SC2086
    bash "$SDK/cmdline-tools/latest/bin/sdkmanager" --sdk_root="$SDK" $channel_flag $comps || fail "sdkmanager"
    refresh_bridges
    local component dir
    for component in $comps; do
        case "$component" in
            platforms\;*) dir="$SDK/platforms/${component#*;}"; [ -s "$dir/android.jar" ] && [ -s "$dir/source.properties" ] || fail "$component: missing android.jar or source.properties" ;;
            build-tools\;*) dir="$SDK/build-tools/${component#*;}"; [ -s "$dir/source.properties" ] && [ -s "$dir/lib/d8.jar" ] && [ -s "$dir/core-lambda-stubs.jar" ] || fail "$component: missing SDK files; installation needs inspection" ;;
        esac
    done
    say "@@done"
}
op_sdkremove() {
    [ -n "$ARG" ] || fail "nothing to remove"
    . "$ENVF" 2>/dev/null || true
    # shellcheck disable=SC2086
    bash "$SDK/cmdline-tools/latest/bin/sdkmanager" --sdk_root="$SDK" --uninstall $ARG || fail "sdkmanager --uninstall"
    say "@@done"
}

# ------------------------------------------------------------ NDK (Termux build for aarch64)
op_ndk() {
    ensure_index
    command -v unzip >/dev/null 2>&1 || pkg install unzip || fail "unzip"
    command -v tar   >/dev/null 2>&1 || pkg install tar   || fail "tar"
    step "Find latest $NDK_REPO release"
    local api url name tag
    api="$(curl -fsSL "https://api.github.com/repos/$NDK_REPO/releases/latest" 2>/dev/null || true)"
    # Releases ship .tar.xz (and historically .zip); match either.
    url="$(printf '%s' "$api" | grep -o '"browser_download_url": *"[^"]*aarch64[^"]*\.\(zip\|tar\.xz\|tar\.gz\)"' | head -n1 | sed 's/.*"\(http[^"]*\)"/\1/')"
    if [ -z "$url" ]; then
        # GitHub API may be rate-limited: follow the /releases/latest redirect
        # and scrape the expanded assets page for the aarch64 archive.
        step "GitHub API empty; fallback to release page"
        tag="$(curl -fsSL -o /dev/null -w '%{url_effective}' "https://github.com/$NDK_REPO/releases/latest" 2>/dev/null | sed 's#.*/tag/##')"
        [ -n "$tag" ] || fail "GitHub API"
        url="$(curl -fsSL "https://github.com/$NDK_REPO/releases/expanded_assets/$tag" 2>/dev/null \
            | grep -o 'href="[^"]*aarch64[^"]*\.\(zip\|tar\.xz\|tar\.gz\)"' | head -n1 \
            | sed 's/^href="//; s/"$//; s#^#https://github.com#')"
    fi
    [ -n "$url" ] || fail "no aarch64 NDK asset in the latest release"
    name="$(basename "$url")"
    step "Download $name (large, ~1 GB)"
    mkdir -p "$SDK/ndk"
    local z="$PREFIX/tmp/$name"
    curl -# -fL --retry 5 --retry-all-errors --retry-delay 3 --retry-max-time 1800 -C - -o "$z" "$url" \
        || curl -# -fL --retry 5 --retry-all-errors --retry-delay 3 --retry-max-time 1800 -o "$z" "$url" \
        || fail "download NDK"
    step "Unpack"
    case "$name" in
        *.tar.xz|*.txz) tar -xJf "$z" -C "$SDK/ndk" || fail "unpack NDK" ;;
        *.tar.gz|*.tgz) tar -xzf "$z" -C "$SDK/ndk" || fail "unpack NDK" ;;
        *.zip)          unzip -q -o "$z" -d "$SDK/ndk" || fail "unzip NDK" ;;
        *)              fail "unsupported archive: $name" ;;
    esac
    rm -f "$z"
    write_env
    refresh_bridges
    say "@@done"
}
op_ndkremove() {
    rm -rf "$SDK/ndk"
    write_env
    say "@@done"
}
op_flutter() {
    ensure_index
    step "Installing required dependencies for Flutter (git, curl, unzip, tar, xz-utils, python, dart)"
    pkg_retry pkg install git curl unzip tar xz-utils python dart || fail "dependencies for flutter"
    step "Installing Flutter SDK (stable branch)"
    local FSDK="$HOME/flutter_sdk"
    if [ -d "$FSDK/.git" ]; then
        step "Using existing Flutter SDK checkout (local changes preserved)"
    elif [ -d "$FSDK" ]; then
        fail "Existing Flutter directory is not a git checkout; preserved at $FSDK"
    else
        git clone --depth 1 -b stable https://github.com/flutter/flutter.git "$FSDK" || fail "git clone flutter"
    fi
    export FLUTTER_ROOT="$FSDK"
    write_env
    # A fresh clone has no Dart cache. Download the exact engine-pinned SDK
    # before checking its version; invoking flutter itself here would try to
    # execute the downloaded Linux/glibc Dart binary on Android.
    if [ ! -s "$FSDK/bin/cache/dart-sdk/version" ]; then
        [ ! -L "$FSDK/bin/cache/dart-sdk" ] || fail "Flutter Dart symlink is broken; inspect before retrying"
        step "Preparing Flutter engine and Dart SDK metadata"
        export FLUTTER_ROOT="$FSDK"
        bash "$FSDK/bin/internal/update_engine_version.sh" || fail "Flutter engine metadata preparation failed"
        bash "$FSDK/bin/internal/update_dart_sdk.sh" || fail "Flutter Dart SDK preparation failed"
        [ -s "$FSDK/bin/cache/dart-sdk/version" ] || fail "Flutter Dart version unavailable after preparation"
    fi
    step "Running Antigravity Flutter/Dart bionic patcher (agy-fix-flutter)"
    agy-fix-flutter || fail "Flutter compatibility patch failed; inspect the log"
    export PATH="$FSDK/bin:$PATH"
    step "Verifying Flutter startup (first run may take several minutes)"
    "$FSDK/bin/flutter" --version || fail "Flutter startup failed; inspect the log"
    refresh_bridges
    say "@@done"
}
op_flutterremove() {
    step "Removing Flutter SDK"
    rm -rf "$HOME/flutter_sdk"
    write_env
    refresh_bridges
    say "@@done"
}

# ------------------------------------------------------------ shield policies
# op_policy "<field>[=<value>]" — read/write userSettings in config.json.
# The 2.4.1 JS settings store cannot round-trip these fields (its schema
# predates internetAccessPolicy etc.), so agy_shield.js persists every pick
# here; the Go core watches the file and applies the values.
op_policy() {
    local cfg="$HOME/.gemini/config/config.json"
    [ -f "$cfg" ] || fail "no config.json"
    python3 - "$cfg" "$ARG" <<'PY' || fail "policy write"
import json, os, sys
cfg, arg = sys.argv[1], sys.argv[2]
FIELDS = {
    "autoExecutionPolicy": "enum",
    "enableTerminalSandbox": "bool",
    "nonWorkspaceFileAccessPolicy": "enum",
    "internetAccessPolicy": "enum",
    "browserJsExecutionPolicy": "enum",
}
try:
    with open(cfg) as f:
        d = json.load(f)
except Exception as e:
    print("@@error config: %s" % e)
    raise SystemExit(1)
us = d.setdefault("userSettings", {})
if arg.startswith("init,"):
    for item in arg[5:].split(","):
        if "=" not in item:
            raise SystemExit(1)
        field, val = item.split("=", 1)
        if field not in FIELDS or not val:
            raise SystemExit(1)
        current = us.get(field)
        if current is None or current == "" or (not isinstance(current, bool) and current == 0) or (isinstance(current, str) and current.endswith("_UNSPECIFIED")):
            us[field] = (val.lower() == "true") if FIELDS[field] == "bool" else val
    tmp = cfg + ".tmp"
    with open(tmp, "w") as f:
        json.dump(d, f, ensure_ascii=False, indent=1)
    os.replace(tmp, cfg)
elif arg:
    if "=" not in arg:
        print("@@error usage: policy field=value")
        raise SystemExit(1)
    field, val = arg.split("=", 1)
    if field not in FIELDS:
        print("@@error unknown field: %s" % field)
        raise SystemExit(1)
    if FIELDS[field] == "bool":
        us[field] = val.strip().lower() in ("1", "true", "yes", "on")
    else:
        us[field] = val
    tmp = cfg + ".tmp"
    with open(tmp, "w") as f:
        json.dump(d, f, ensure_ascii=False, indent=1)
    os.replace(tmp, cfg)
for field in FIELDS:
    v = us.get(field, "")
    if isinstance(v, bool):
        v = "true" if v else "false"
    print("@@kv %s %s" % (field, v))
PY
    say "@@done"
}

# ------------------------------------------------------------ verify
op_repairbt() {
    # Re-link broken/foreign build-tools stubs (e.g. shebangs pointing to a
    # foreign sandbox) onto the working binaries from $PREFIX/bin. Also used
    # to repair SDKs found on shared (noexec) storage where ELF binaries
    # cannot execute directly.
    say "@@repairbt start"
    refresh_build_tools
    say "@@repairbt done count=$(find "$SDK"/build-tools -maxdepth 2 -type l -name aidl 2>/dev/null | wc -l)"
    say "@@done"
}

# ------------------------------------------------------------ gradle/agp
GRDIST="$HOME/gradle-dist"
AGP_STATE="$HOME/.gemini/config/agy-agp.state" # selected AGP version; survives AGENTS.md rewrites
AGP_CACHE="$HOME/.gradle/caches/modules-2/files-2.1/com.android.tools.build/gradle"
AGENTS_TEMPLATE="$AGENTS"                       # shipped rules, re-copied on reset
AGENTS_LIVE="$HOME/.gemini/config/AGENTS.md"    # rules the agent reads right now
agp_read_state() { # -> prints selected AGP version or ""
    local v=""
    [ -r "$AGP_STATE" ] && v="$(tr -d '[:space:]' < "$AGP_STATE" 2>/dev/null)"
    case "$v" in [0-9]*[0-9]) printf '%s' "$v" ;; esac
}
GRADLE_URL_VER() { # version -> distribution URL
    printf 'https://services.gradle.org/distributions/gradle-%s-bin.zip' "$1"
}

# Rules block every agent must see: several Gradle/AGP versions coexist, the
# project decides which one is used, and the toolchain is repaired by selfheal.
GRADLE_AGP_DOC='## Gradle & AGP (multi-version toolchain)
- Several Gradle distributions coexist in `$HOME/gradle-dist/gradle-<ver>`; `$PREFIX/bin/gradle` is a symlink to the active one. Check `gradle --version` before building instead of assuming a version. Switching between downloaded versions is instant — never re-download to "fix" a version.
- Never run `./gradlew`: `/bin/sh` does not exist on Android and the wrapper download fails with `SSLException: the trustAnchors parameter must be non-empty`. Use `gradle -p <project> <task> --no-daemon` or `bash ./gradlew ...`.
- Version priority for a project: `.agy-toolchain` in the project root (`gradle=8.14.7`, `agp=8.7.3`, one per line) -> `gradle/wrapper/gradle-wrapper.properties` -> `# AGY-AGP:` note -> latest stable. Never silently rewrite the project build files.
- AGP matrix: 8.7.3 -> Gradle >= 8.9, JDK 17; 9.0.0 / 9.1.1 -> Gradle >= 9.1, JDK 17+. The active AGP is stored in `~/.gemini/config/agy-agp.state`; other versions stay in the cache and can be switched instantly.
- AGP artifacts are fetched by `Settings > Tools > Gradle & AGP` into `~/.gradle/caches/modules-2/files-2.1/com.android.tools.build/gradle/<ver>`. Once fetched, builds resolve them without network (`--offline`).
- Headless equivalents: `bash $HOME/web/agy_tools.sh gradle "8.14.7 auto"` and `bash $HOME/web/agy_tools.sh agp "8.7.3 9.0.0 9.1.1"`.
- `~/.gradle/gradle.properties` already sets `android.aapt2FromMavenOverride`, `org.gradle.daemon=false`, `org.gradle.native=false` and the JVM temp paths. Do not override them per project without a real reason.
- JVM truststore: the bundled cacerts is PKCS12 protected by `changeit` while the JVM default password is empty, so HTTPS silently gets zero trust anchors and every Gradle/Maven download fails with `the trustAnchors parameter must be non-empty`. `65-agy-jvm.sh` exports the store AND the password; confirm with `bash $HOME/web/agy_tools.sh verify jvm`.
- A broken toolchain is repaired by `agy-selfheal` (or `bash agy_tools.sh selfheal`, UI: Settings > Tools > "Repair environment"): it re-creates bridges, relinks Gradle, reconciles the AGP note and rewrites this block. It runs hourly from `agy-daemon`. Do not reinstall packages to fix a symlink.'

# agents_block_put <file> <tag> <body> — writes one <!-- tag --> … <!-- /tag -->
# block and removes every previous copy, so repeated runs never duplicate text.
# The block is replaced WHERE IT ALREADY IS (or appended once). Rewriting it at
# EOF instead would make two coexisting blocks swap places on every call, so the
# file would differ every run and selfheal could never settle at fixed=0.
# Returns 0 only when the file actually changed.
agents_block_put() {
    local f="$1" tag="$2" body="$3"
    local tmp out bodyf
    tmp="$PREFIX/tmp/.agy-agents-$$-$RANDOM"
    out="${tmp}.out"
    bodyf="${tmp}.body"
    [ -n "$f" ] && [ -n "$tag" ] || return 1
    mkdir -p "$(dirname "$f")" 2>/dev/null
    [ -f "$f" ] || : > "$f" 2>/dev/null || return 1
    printf '%s\n' "$body" > "$bodyf" 2>/dev/null || return 1
    awk -v t="<!-- $tag -->" -v e="<!-- /$tag -->" -v bf="$bodyf" '
        function emit(   l) { while ((getline l < bf) > 0) print l; close(bf) }
        $0 == t {
            if (!ins) { print t; emit(); print e; ins = 1; skip = 1 }
            next
        }
        skip && $0 == e { skip = 0; next }
        skip { next }
        { print }
        END { if (!ins) { print ""; print t; emit(); print e } }
    ' "$f" > "$out" 2>/dev/null || { rm -f "$tmp" "$out" "$bodyf"; return 1; }
    rm -f "$tmp" "$bodyf"
    if cmp -s "$out" "$f"; then
        rm -f "$out"
        return 1
    fi
    mv -f "$out" "$f" 2>/dev/null || { rm -f "$out"; return 1; }
}

# agents_block_body <file> <tag> — prints the lines between <!-- tag --> and
# <!-- /tag -->. Used so static rule blocks live in the shipped AGENTS.md only:
# selfheal copies them into the live file instead of keeping a second, drifting
# copy of the same text inside this script.
agents_block_body() {
    local f="$1" tag="$2"
    [ -f "$f" ] && [ -n "$tag" ] || return 0
    sed -n "/^<!-- $tag -->$/,/^<!-- \/$tag -->$/p" "$f" 2>/dev/null | sed '1d;$d'
}

# agents_live_allows_block <tag> — when the user customized AGENTS.md explicitly
# (marker .agents-user-custom), only update blocks whose <!-- tag --> marker is
# still present in AGENTS_LIVE instead of re-appending removed template blocks.
agents_live_allows_block() {
    local tag="$1"
    [ -n "$tag" ] || return 1
    if [ -f "$HOME/.gemini/config/.agents-user-custom" ]; then
        [ -f "$AGENTS_LIVE" ] && grep -qx "<!-- $tag -->" "$AGENTS_LIVE" 2>/dev/null
        return $?
    fi
    return 0
}

# agents_block_sync <tag> — mirror a static block from the shipped template into
# the live rules file the agent reads. Returns 0 only when the live file changed.
agents_block_sync() {
    local tag="$1" body
    case "$AGENTS_LIVE" in
        "$AGENTS_TEMPLATE"|"") return 1 ;;
    esac
    agents_live_allows_block "$tag" || return 1
    body="$(agents_block_body "$AGENTS_TEMPLATE" "$tag")"
    [ -n "$body" ] || return 1
    agents_block_put "$AGENTS_LIVE" "$tag" "$body"
}

gradle_write_agents_note() { # agp-version, gradle-min, jdk
    local agp="$1" gmin="$2" jdk="$3" body
    mkdir -p "$(dirname "$AGP_STATE")" 2>/dev/null
    printf '%s\n' "$agp" > "$AGP_STATE" 2>/dev/null || true
    body="# AGY-AGP: $agp
## $(L "Android Gradle 插件 — 活动版本" "Android Gradle Plugin — active version")
- AGP: $agp · Gradle ≥ $gmin · JDK $jdk
- $(L "在项目中" "In the project"): plugins { id 'com.android.application' version '$agp' }
- $(L "AGP 工件位于 Gradle 缓存中" "AGP artifacts are in the Gradle cache"): ~/.gradle/caches/modules-2/files-2.1/com.android.tools.build/gradle
- $(L "其他版本安装及切换" "Other versions install and switch") : $(L "工具 › Gradle 和 AGP" "Tools › Gradle & AGP")
- $(L "项目特定版本" "Project-specific versions"): .agy-toolchain (gradle=<ver>, agp=<ver>)"
    agents_block_put "$AGENTS_TEMPLATE" "AGY-AGP-ACTIVE" "$body" || true
    if [ ! -L "$AGENTS_LIVE" ] && agents_live_allows_block "AGY-AGP-ACTIVE"; then
        agents_block_put "$AGENTS_LIVE" "AGY-AGP-ACTIVE" "$body" || true
    fi
    say "@@agp $agp"
}

# ------------------------------------------------------------ gradle versions
gradle_have() { [ -x "$GRDIST/gradle-$1/bin/gradle" ]; }
gradle_cached_versions() { # -> installed distributions, one per line
    local d v
    for d in "$GRDIST"/gradle-*/bin/gradle; do
        [ -x "$d" ] || continue
        v="${d#"$GRDIST/gradle-"}"; printf '%s\n' "${v%/bin/gradle}"
    done
}
gradle_pick_for_agp() { # agp-version -> compatible cached Gradle, rc!=0 if none
    local v
    case "$1" in
        9.*) for v in 9.9.1 9.3.1 9.2.0 9.1.0; do gradle_have "$v" && { printf '%s' "$v"; return 0; }; done
             for v in $(gradle_cached_versions); do case "$v" in 9.*) printf '%s' "$v"; return 0 ;; esac; done ;;
        8.*) for v in 8.14.7 8.14 8.10.2 8.9; do gradle_have "$v" && { printf '%s' "$v"; return 0; }; done
             for v in $(gradle_cached_versions); do case "$v" in 8.*) printf '%s' "$v"; return 0 ;; esac; done ;;
    esac
    return 1
}
gradle_ensure() { # version — download and unpack into $GRDIST unless already there
    local ver="$1" url name z dir
    case "$ver" in ''|*[!0-9.]*) fail "bad gradle version: $ver" ;; esac
    dir="$GRDIST/gradle-$ver"
    if [ -x "$dir/bin/gradle" ]; then
        step "Gradle $ver already cached"
        say "@@gradle-cached $ver"
        return 0
    fi
    command -v unzip >/dev/null 2>&1 || pkg install unzip || fail "unzip"
    url="$(GRADLE_URL_VER "$ver")"; name="gradle-$ver-bin.zip"
    mkdir -p "$GRDIST"
    step "Download Gradle $ver"
    z="$PREFIX/tmp/$name"
    curl -# -fL --retry 5 --retry-all-errors --retry-delay 3 --retry-max-time 900 -C - -o "$z" "$url" \
        || curl -# -fL --retry 5 --retry-all-errors --retry-delay 3 --retry-max-time 900 -o "$z" "$url" \
        || fail "download $name"
    step "Unpack"
    rm -rf "$dir"; mkdir -p "$GRDIST/.agy-unpack-$$"
    unzip -q "$z" -d "$GRDIST/.agy-unpack-$$" || fail "unpack $name"
    mv "$GRDIST/.agy-unpack-$$/gradle-$ver" "$dir" || fail "move gradle-$ver"
    rm -rf "$GRDIST/.agy-unpack-$$" "$z"
    say "@@gradle-cached $ver"
}
gradle_activate() { # version — point $PREFIX/bin/gradle at it
    local dir="$GRDIST/gradle-$1"
    [ -x "$dir/bin/gradle" ] || fail "gradle $1 is not installed"
    if [ -e "$PREFIX/bin/gradle" ] && [ ! -L "$PREFIX/bin/gradle" ] && [ ! -e "$PREFIX/bin/gradle.agy-original" ]; then
        cp -p "$PREFIX/bin/gradle" "$PREFIX/bin/gradle.agy-original" || fail "backup pkg gradle"
    fi
    ln -sf "$dir/bin/gradle" "$PREFIX/bin/gradle.agy-new" && mv -f "$PREFIX/bin/gradle.agy-new" "$PREFIX/bin/gradle" || fail "switch gradle"
    refresh_bridges
    say "@@gradle-active $1"
}

# ------------------------------------------------------------ project pinning
agy_project_dir() { printf '%s' "${AGY_PROJECT_DIR:-$PWD}"; }
toolchain_pin() { # key -> value from <project>/.agy-toolchain (may be empty)
    local f v
    for f in "$PWD/.agy-toolchain" "$(agy_project_dir)/.agy-toolchain"; do
        [ -r "$f" ] || continue
        v="$(sed -n "s/^[[:space:]]*$1[[:space:]]*=[[:space:]]*\([^[:space:]#]*\).*/\1/p" "$f" 2>/dev/null | head -n1)"
        [ -n "$v" ] && { printf '%s' "$v"; return 0; }
    done
    printf ''
}
agp_pick_auto() { # -> AGP version requested by the current project
    local v f
    v="$(toolchain_pin agp)"; [ -n "$v" ] && { printf '%s' "$v"; return 0; }
    for f in "$(agy_project_dir)/build.gradle" "$(agy_project_dir)/build.gradle.kts" "$(agy_project_dir)/gradle/libs.versions.toml"; do
        [ -r "$f" ] || continue
        case "$f" in
            *.toml) v="$(sed -n "s/^[[:space:]]*agp[[:space:]]*=[[:space:]]*[\"']\([0-9][0-9.]*\)[\"'].*/\1/p" "$f" 2>/dev/null | head -n1)" ;;
            *)      v="$(sed -n 's/.*com\.android\.tools\.build:gradle:\([0-9][0-9.]*\).*/\1/p' "$f" 2>/dev/null | head -n1)"
                    [ -n "$v" ] || v="$(sed -n "s/.*com\.android\.\(application\|library\|dynamic-feature\)[\"']\{0,1\}[[:space:]]*version[[:space:]]*[\"']\([0-9][0-9.]*\)[\"'].*/\2/p" "$f" 2>/dev/null | head -n1)" ;;
        esac
        [ -n "$v" ] && { printf '%s' "$v"; return 0; }
    done
    v="$(agp_read_state)"
    [ -n "$v" ] || v="$(agp_cached_versions | sort -V 2>/dev/null | tail -n1)"
    [ -n "$v" ] && { printf '%s' "$v"; return 0; }
    return 1
}
gradle_pick_auto() { # -> prints version to stdout, rc!=0 on failure
    # 0) 显式为项目分配版本 (.agy-toolchain)
    local v=""
    v="$(toolchain_pin gradle)"
    case "$v" in [0-9]*) echo "$v"; return 0 ;; esac
    # 1) 项目的 Gradle 包装器（在 cwd 或 AGY_PROJECT_DIR 中）
    local props="" f=""
    for f in "$PWD/gradle/wrapper/gradle-wrapper.properties" "$(agy_project_dir)/gradle/wrapper/gradle-wrapper.properties"; do
        if [ -r "$f" ]; then
            props="$f"; break
        fi
    done
    if [ -n "$props" ]; then
        local wv=""
        wv="$(sed -n 's|^distributionUrl=.*gradle-\([0-9][0-9.]*\)-.*zip$|\1|p' "$props" | head -n1)"
        case "$wv" in [0-9]*) echo "$wv"; return 0 ;; esac
    fi
    # 2）AGP注释（持久​​状态文件-> AGENTS.md）->最小Gradle
    local agp="" gmin=""
    agp="$(toolchain_pin agp)"
    [ -n "$agp" ] || agp="$(agp_read_state)"
    [ -n "$agp" ] || agp="$(sed -n 's/^# AGY-AGP: \([0-9][0-9.]*\)$/\1/p' "$AGENTS_TEMPLATE" 2>/dev/null | head -n1)"
    case "$agp" in
        9.*) gmin="9.1.0" ;;
        8.*) gmin="8.9" ;;
    esac
    if [ -n "$gmin" ]; then echo "$gmin"; return 0; fi
    # 3) 来自官方版本注册表的最新稳定版
    local latest=""
    latest="$(curl -fsSL --max-time 20 https://services.gradle.org/versions/current 2>/dev/null \
        | sed -n 's/.*"version"[[:space:]]*:[[:space:]]*"\([0-9][0-9.]*\)".*/\1/p' | head -n1)"
    case "$latest" in [0-9]*) echo "$latest"; return 0 ;; esac
    echo "9.9.1" # 如果网络不可用，则验证回退
    return 0
}

op_gradle() { # ARG = version(s), space-separated, e.g. "8.9 8.14.7 9.1.0 9.9.1" or "auto"
    local vers="${ARG:-}" ver pick="" auto="" resolved=""
    [ -n "$vers" ] || fail "no gradle version"
    # “auto”可以与显式版本一起使用 - 让我们单独解决它
    for ver in $vers; do
        if [ "$ver" = "auto" ]; then auto=1; else resolved="$resolved $ver"; fi
    done
    if [ -n "$auto" ]; then
        step "Pick Gradle version for the project"
        pick="$(gradle_pick_auto)" || fail "pick gradle version"
        step "Selected: Gradle $pick"
        resolved="$resolved $pick"
    fi
    vers="${resolved# }"
    [ -n "$vers" ] || fail "no gradle version"
    for ver in $vers; do gradle_ensure "$ver" || fail "install gradle $ver"; done
    # 列表中的最新版本已激活；其余的仍然存在
    # 预加载并立即切换（符号链接），无需下载。
    ver="${vers##* }"
    step "Switch gradle -> $ver"
    gradle_activate "$ver"
    say "@@gradle $ver"
    say "@@done"
}
op_gradleremove() {
    step "Restore packaged gradle"
    if [ -e "$PREFIX/bin/gradle.agy-original" ]; then
        mv -f "$PREFIX/bin/gradle.agy-original" "$PREFIX/bin/gradle" || fail "restore gradle"
    elif [ -L "$PREFIX/bin/gradle" ]; then
        case "$(readlink "$PREFIX/bin/gradle")" in "$GRDIST"/*) rm -f "$PREFIX/bin/gradle"; ensure_index; pkg install gradle || true ;; esac
    fi
    refresh_bridges
    say "@@done"
}

# ------------------------------------------------------------ Android Gradle Plugin
agp_cached_versions() { # -> AGP versions already present in the Gradle cache
    local d v
    for d in "$AGP_CACHE"/*/; do
        [ -d "$d" ] || continue
        v="$(basename "$d")"
        case "$v" in [0-9]*[0-9]) printf '%s\n' "$v" ;; esac
    done
}
agp_cached() { # version -> 0 if the artifact tree is in the cache
    local d="$AGP_CACHE/$1"
    [ -d "$d" ] && [ -n "$(ls "$d" 2>/dev/null)" ]
}
agp_fetch() { # agp-version, gradle-min — resolve the plugin into the Gradle cache
    local agp="$1" gmin="$2" gv dir log rc
    gv="$(gradle_pick_for_agp "$agp")"
    if [ -z "$gv" ]; then
        gv="$gmin"
        step "Gradle $gv is required by AGP $agp"
        gradle_ensure "$gv" || fail "install Gradle $gv"
        gradle_activate "$gv" || true
        gv="$(gradle_pick_for_agp "$agp")" || fail "no Gradle distribution for AGP $agp"
    fi
    step "Download AGP $agp (Gradle $gv, first run takes a few minutes)"
    dir="$PREFIX/tmp/agy-agp-fetch-$$"
    rm -rf "$dir" 2>/dev/null; mkdir -p "$dir" 2>/dev/null || fail "create temp project"
    cat > "$dir/settings.gradle" <<'AGY_AGP_SETTINGS'
dependencyResolutionManagement {
    repositories {
        google()
        mavenCentral()
    }
}
rootProject.name = 'agy-agp-fetch'
AGY_AGP_SETTINGS
    cat > "$dir/build.gradle" <<AGY_AGP_BUILD
plugins { id 'java-library' }
configurations { agpFetch }
dependencies { agpFetch 'com.android.tools.build:gradle:$agp' }
tasks.register('fetchAgp') {
    doLast { println "AGP-ARTIFACTS " + configurations.agpFetch.files.size() }
}
AGY_AGP_BUILD
    log="$PREFIX/tmp/agy-agp-$agp.log"
    # Stream Gradle progress to the job log. A silent background download used
    # to look frozen in the UI, while later selected components waited behind it.
    timeout --signal=TERM --kill-after=15s 1800 \
        "$GRDIST/gradle-$gv/bin/gradle" -p "$dir" fetchAgp --no-daemon --console=plain --info 2>&1 | tee "$log"
    rc=${PIPESTATUS[0]}
    if [ "$rc" -ne 0 ]; then
        say "$(L "最后的 Gradle 日志行：" "Last Gradle log lines:")"
        tail -n 15 "$log" 2>/dev/null
        rm -rf "$dir" 2>/dev/null
        say "@@fail agp-$agp $(L "下载失败" "download failed")"
        fail "download AGP $agp"
    fi
    rm -rf "$dir" 2>/dev/null
    if ! agp_cached "$agp"; then
        say "@@fail agp-$agp $(L "工件没有落在缓存中" "artifact did not land in the cache")"
        fail "AGP $agp is missing from the Gradle cache"
    fi
    say "@@agp-cached $agp"
    say "$(L "AGP $agp 已准备就绪 — 构建从缓存中解析它，--offline 包括在内" "AGP $agp is ready — builds resolve it from the cache, --offline included")"
}
op_agp() { # ARG = AGP version(s) or "auto", space-separated, e.g. "8.7.3 9.0.0 9.1.1"
    local list="${ARG:-}" agp gmin jdk last="" resolved=""
    [ -n "$list" ] || fail "no AGP version"
    for agp in $list; do
        if [ "$agp" = "auto" ]; then
            agp="$(agp_pick_auto)" || fail "pick AGP version for the project"
            step "AGP for this project: $agp"
        fi
        case "$agp" in ''|*[!0-9.]*) fail "unknown AGP version: $agp" ;; esac
        resolved="$resolved $agp"
    done
    for agp in $resolved; do
        case "$agp" in
            8.*) gmin="8.9";  jdk="17" ;;
            9.*) gmin="9.1";  jdk="17+" ;;
            *) fail "unknown AGP version: $agp" ;;
        esac
        if agp_cached "$agp"; then
            step "AGP $agp already in the Gradle cache"
            say "@@agp-cached $agp"
        else
            agp_fetch "$agp" "$gmin"
        fi
        gradle_write_agents_note "$agp" "$gmin" "$jdk"
        last="$agp"
    done
    [ -n "$last" ] || fail "no AGP version"
    say "@@agp-active $last"
    say "@@agp $last"
    say "@@done"
}

# ------------------------------------------------------------ seed packages
# The native installer records seeded package state in
# "$HOME/.agy-env-seeds.properties" as simple key=value lines (values may
# contain spaces, e.g. "failed: prefix/ELF rewrite failed"):
#   <seed>.status=success|pending-retry|pending-network|installing|failed: ...
#   <seed>.lastAttempt=<timestamp>
# selfheal retries any state that is not "success" (including stale legacy
# states), bounds pkg with timeout, appends to $HOME/env-seed-install.log and
# writes the result back so op_status (UI @@seed lines) shows it immediately.
AGY_SEED_STATE="$HOME/.agy-env-seeds.properties"
AGY_SEED_LOG="$HOME/env-seed-install.log"

seed_state_names() {
    [ -f "$AGY_SEED_STATE" ] || return 0
    awk -F= '
        /^[A-Za-z0-9_.+-]+\.status=/ {
            name=$1; sub(/\.status$/, "", name); seen[name]=1
        }
        END { for (n in seen) print n }
    ' "$AGY_SEED_STATE" 2>/dev/null | sort
}

seed_state_get() { # <seed> <field> -> value (last assignment wins)
    local seed="$1" field="$2"
    [ -f "$AGY_SEED_STATE" ] || return 0
    SEED_KEY="$seed.$field" awk '
        BEGIN { k=ENVIRON["SEED_KEY"] "=" }
        index($0, k)==1 { v=substr($0, length(k)+1) }
        END { if (v != "") printf "%s", v }
    ' "$AGY_SEED_STATE" 2>/dev/null
}

seed_state_set() { # <seed> <field> <value> [field-to-remove]
    local seed="$1" field="$2" value="$3" remove="${4:-}" tmp
    mkdir -p "$HOME" 2>/dev/null || true
    tmp="$AGY_SEED_STATE.agy-tmp.$$"
    if [ -f "$AGY_SEED_STATE" ]; then
        SEED_K="$seed.$field" SEED_V="$value" SEED_RM="${remove:+$seed.$remove}" awk '
            BEGIN { k=ENVIRON["SEED_K"] "="; rm=ENVIRON["SEED_RM"]; rm=(rm=="" ? "" : rm "="); done=0 }
            index($0, k)==1 { if (!done) { print k ENVIRON["SEED_V"]; done=1 } ; next }
            rm != "" && index($0, rm)==1 { next }
            { print }
            END { if (!done) print k ENVIRON["SEED_V"] }
        ' "$AGY_SEED_STATE" > "$tmp" 2>/dev/null || { rm -f "$tmp"; return 1; }
    else
        printf '%s=%s\n' "$seed.$field" "$value" > "$tmp" 2>/dev/null || { rm -f "$tmp"; return 1; }
    fi
    if [ -f "$AGY_SEED_STATE" ] && cmp -s "$tmp" "$AGY_SEED_STATE"; then
        rm -f "$tmp"; return 1
    fi
    if [ -f "$AGY_SEED_STATE" ]; then
        chmod --reference="$AGY_SEED_STATE" "$tmp" 2>/dev/null || chmod 600 "$tmp" 2>/dev/null || true
    else
        chmod 600 "$tmp" 2>/dev/null || true
    fi
    mv -f "$tmp" "$AGY_SEED_STATE" 2>/dev/null || { rm -f "$tmp"; return 1; }
    return 0
}

seed_pkg_recorded() {
    local seed="$1"
    [ -f "$PREFIX/var/lib/pkg/installed/$seed.meta" ] && return 0
    [ -f "$PREFIX/var/lib/dpkg/status" ] && awk -v pkg="$seed" '
        /^Package: / { p=($2==pkg) }
        /^Status: .*installed/ && p { f=1 }
        END { exit !f }
    ' "$PREFIX/var/lib/dpkg/status" 2>/dev/null
    return 1
}

seed_python_bin() {
    local py
    py="$(command -v python 2>/dev/null || true)"
    [ -n "$py" ] || { [ -x "$PREFIX/bin/python" ] && py="$PREFIX/bin/python"; }
    [ -n "$py" ] && [ -x "$py" ] && printf '%s' "$py"
}

seed_installed() {
    local seed="$1" py
    case "$seed" in
        python-pillow)
            py="$(seed_python_bin)"
            [ -n "$py" ] && "$py" -c 'from PIL import Image' >/dev/null 2>&1 && return 0
            ;;
    esac
    seed_pkg_recorded "$seed"
}

seed_after_install() { # <seed> -> 0 when the package really works; prints reason
    local seed="$1" py out
    case "$seed" in
        python-pillow)
            py="$(seed_python_bin)"
            if [ -n "$py" ]; then
                if out="$("$py" -c 'from PIL import Image' 2>&1)"; then return 0; fi
                if seed_pkg_recorded "$seed"; then return 0; fi
                out="$(printf '%s\n' "$out" | grep -v '^[[:space:]]*$' | tail -n 1 | tr '\r\n' '  ' | cut -c1-160)"
                printf 'Python cannot import PIL%s\n' "${out:+: $out}"
                return 1
            fi
            if seed_pkg_recorded "$seed"; then return 0; fi
            printf 'python interpreter not found after installing %s\n' "$seed"
            return 1
            ;;
    esac
    seed_pkg_recorded "$seed" && return 0
    printf 'pkg finished but %s is not recorded as installed\n' "$seed"
    return 1
}

seed_notify() { # <seed> <message>
    local notifier="$PREFIX/bin/agy-notify"
    [ -x "$notifier" ] || return 0
    "$notifier" post -t "Leostryx" -m "$2" --tag "agy_seed_$1" >/dev/null 2>&1 || true
}

selfheal_seeds() {
    selfheal_seed_fixed=0
    local seeds seed status reason out_file last rc up_rc need_update
    local inst_limit="${AGY_SEED_INSTALL_TIMEOUT:-900}" upd_limit="${AGY_SEED_UPDATE_TIMEOUT:-300}" has_timeout=0
    command -v timeout >/dev/null 2>&1 && has_timeout=1
    [ -f "$AGY_SEED_STATE" ] || { say "@@selfheal seeds 0"; return 0; }
    seeds="$(seed_state_names)"
    [ -n "$seeds" ] || { say "@@selfheal seeds 0"; return 0; }
    for seed in $seeds; do
        status="$(seed_state_get "$seed" status)"
        case "$status" in success) continue ;; esac
        step "Seed package $seed (state: ${status:-unknown})"
        if seed_installed "$seed"; then
            if seed_state_set "$seed" status success lastAttempt; then
                selfheal_seed_fixed=$((selfheal_seed_fixed + 1))
            fi
            say "@@seed $seed success"
            say "@@selfheal seed $seed success"
            continue
        fi
        # Record the attempt before starting pkg: if selfheal dies mid-way the
        # next run sees "installing" and retries instead of staying stuck.
        seed_state_set "$seed" status installing lastAttempt >/dev/null 2>&1 || true
        mkdir -p "$HOME" 2>/dev/null || true
        printf '\n[%s] agy-tools selfheal retry seed=%s previous_state=%s\n' \
            "$(date '+%Y-%m-%d %H:%M:%S' 2>/dev/null || echo now)" "$seed" "${status:-unknown}" \
            >> "$AGY_SEED_LOG" 2>/dev/null || true
        rc=1
        reason=""
        if ! command -v pkg >/dev/null 2>&1; then
            rc=127
            reason="pkg command not found"
        else
            need_update=0
            case "$status" in
                pending-network*) need_update=1 ;;
            esac
            index_fresh 2>/dev/null || need_update=1
            up_rc=0
            if [ "$need_update" = 1 ]; then
                step "pkg update (before seed $seed)"
                if [ "$has_timeout" = 1 ]; then
                    timeout "$upd_limit" pkg update >> "$AGY_SEED_LOG" 2>&1; up_rc=$?
                else
                    pkg update >> "$AGY_SEED_LOG" 2>&1; up_rc=$?
                fi
                if [ "$up_rc" -ne 0 ]; then
                    printf '[%s] pkg update exited %s; trying install anyway\n' \
                        "$(date '+%Y-%m-%d %H:%M:%S' 2>/dev/null || echo now)" "$up_rc" >> "$AGY_SEED_LOG" 2>/dev/null || true
                fi
            fi
            mkdir -p "${TMPDIR:-$PREFIX/tmp}" 2>/dev/null || true
            out_file="$(mktemp "${TMPDIR:-$PREFIX/tmp}/.agy-seed-out.XXXXXX" 2>/dev/null || printf '%s' "$PREFIX/tmp/.agy-seed-out.$$")"
            step "pkg install -y $seed"
            printf '[%s] pkg install -y %s\n' "$(date '+%Y-%m-%d %H:%M:%S' 2>/dev/null || echo now)" "$seed" >> "$AGY_SEED_LOG" 2>/dev/null || true
            if [ "$has_timeout" = 1 ]; then
                timeout "$inst_limit" pkg install -y "$seed" > "$out_file" 2>&1; rc=$?
            else
                pkg install -y "$seed" > "$out_file" 2>&1; rc=$?
            fi
            cat "$out_file" >> "$AGY_SEED_LOG" 2>/dev/null || true
            last="$(grep -v '^[[:space:]]*$' "$out_file" 2>/dev/null | tail -n 1 | tr '\r\n' '  ' | sed 's/[[:space:]]*$//' | cut -c1-200)"
            rm -f "$out_file" 2>/dev/null || true
            if [ "$rc" -eq 0 ]; then
                if ! reason="$(seed_after_install "$seed")"; then
                    rc=1
                fi
            elif [ "$rc" -eq 124 ] || [ "$rc" -eq 137 ]; then
                reason="timed out after ${inst_limit}s"
            else
                reason="pkg install failed (exit $rc)${last:+: $last}"
            fi
        fi
        if [ "$rc" -eq 0 ]; then
            if seed_state_set "$seed" status success lastAttempt; then
                selfheal_seed_fixed=$((selfheal_seed_fixed + 1))
            fi
            say "@@seed $seed success"
            say "@@selfheal seed $seed success"
            seed_notify "$seed" "$(L "环境种子包 $seed 已修复并安装成功。" "Environment seed package $seed was repaired and installed.")"
        else
            reason="$(printf '%s' "$reason" | tr '\r\n' '  ' | sed 's/[[:space:]]*$//' | cut -c1-240)"
            [ -n "$reason" ] || reason="pkg install failed (exit ${rc:-1})"
            if seed_state_set "$seed" "status" "failed: $reason" lastAttempt; then
                selfheal_seed_fixed=$((selfheal_seed_fixed + 1))
            fi
            say "@@seed $seed failed: $reason"
            say "@@warn seed $seed failed: $reason"
            say "$(L "种子包 $seed 安装失败：$reason（已写入状态文件；可点击“修复环境”重试，日志见 $AGY_SEED_LOG）" "Seed package $seed failed: $reason (recorded in the state file; press Repair environment to retry, log: $AGY_SEED_LOG)")"
            seed_notify "$seed" "$(L "种子包 $seed 安装失败：$reason。打开 设置→工具 点击“修复环境”重试。" "Seed package $seed failed: $reason. Open Settings → Tools and press Repair environment to retry.")"
        fi
    done
    say "@@selfheal seeds $selfheal_seed_fixed"
    return 0
}

# ------------------------------------------------------------ Shizuku
# rish is the Shizuku shell helper shipped in the overlay. A missing helper,
# a stopped service, missing permission and a hung binder are different user
# problems, so classify them into one stable machine line:
#   @@shizuku state=ok|unavailable|unauthorized|service-stopped|timeout|error reason=...
shizuku_find_rish() {
    local rish=""
    rish="$(command -v rish 2>/dev/null || true)"
    [ -n "$rish" ] || { [ -x "$PREFIX/bin/rish" ] && rish="$PREFIX/bin/rish"; }
    [ -n "$rish" ] && [ -x "$rish" ] && printf '%s' "$rish"
}

op_shizuku() {
    local action="${ARG%% *}" rish_bin out rc tmo state reason low am_bin
    [ -n "$action" ] || action=status
    case "$action" in
        status)
            rish_bin="$(shizuku_find_rish)"
            if [ -z "$rish_bin" ]; then
                say "@@shizuku state=unavailable reason=rish-missing"
                say "$(L "未找到 rish（Shizuku 命令行助手）。请安装 Shizuku 应用，启动服务并在 Shizuku 中授权本应用。" "rish (the Shizuku shell helper) was not found. Install the Shizuku app, start its service and grant this app access in Shizuku.")"
                say "@@done"
                return 0
            fi
            tmo="${AGY_SHIZUKU_TIMEOUT:-20}"
            if command -v timeout >/dev/null 2>&1; then
                out="$(timeout "$tmo" "$rish_bin" -c id 2>&1)"; rc=$?
            else
                out="$("$rish_bin" -c id 2>&1)"; rc=$?
            fi
            low="$(printf '%s' "$out" | tr '[:upper:]' '[:lower:]')"
            if [ "$rc" -eq 0 ] && printf '%s' "$out" | grep -q 'uid='; then
                state=ok; reason=connected
            elif [ "$rc" -eq 124 ] || [ "$rc" -eq 137 ]; then
                state=timeout; reason="rish-command-timed-out-after-${tmo}s"
            else
                case "$low" in
                    *"permission"*|*"not granted"*|*"unauthorized"*|*"denied"*|*"securityexception"*|*"not allowed"*)
                        state=unauthorized; reason="permission-not-granted" ;;
                    *"not running"*|*"not started"*|*"service not"*|*"not installed"*|*"binder"*|*"dead object"*|*"can't find service"*|*"cannot find service"*|*"no service"*|*"service not found"*|*"unable to start"*|*"failed to connect"*|*"connection refused"*)
                        state=service-stopped; reason="shizuku-service-not-running" ;;
                    *)
                        state=error; reason="rish-exit-$rc" ;;
                esac
                if [ "$rc" -eq 0 ]; then state=error; reason="unexpected-rish-output"; fi
            fi
            say "@@shizuku state=$state reason=$reason"
            case "$state" in
                ok)
                    say "$(L "Shizuku 连接正常：rish -c id 返回 $(printf '%s' "$out" | head -n 1 | cut -c1-120)。" "Shizuku is connected: rish -c id returned $(printf '%s' "$out" | head -n 1 | cut -c1-120).")" ;;
                unavailable)
                    say "$(L "未找到 rish。请从设置→工具点击“打开 Shizuku”，安装并启动 Shizuku 服务后重试。" "rish is missing. Press Open Shizuku in Settings → Tools, install and start the Shizuku service, then retry.")" ;;
                unauthorized)
                    say "$(L "Shizuku 尚未授权本应用。请在 Shizuku 应用中为本应用开启授权，然后重试。" "This app is not authorized in Shizuku. Grant access to this app inside the Shizuku app, then retry.")" ;;
                service-stopped)
                    say "$(L "Shizuku 服务未运行。请打开 Shizuku，通过无线调试/ADB 启动服务，然后重试。" "The Shizuku service is not running. Open Shizuku, start the service (wireless debugging/ADB), then retry.")" ;;
                timeout)
                    say "$(L "连接 Shizuku 超时。请确认 Shizuku 正在运行并已授权，关闭本应用的电池优化后重试。" "Shizuku timed out. Make sure Shizuku is running and authorized, disable battery optimization for this app, then retry.")" ;;
                *)
                    say "$(L "Shizuku 检测失败（$reason）：$(printf '%s' "$out" | head -n 1 | cut -c1-160)。请打开 Shizuku 检查服务与授权后重试。" "Shizuku check failed ($reason): $(printf '%s' "$out" | head -n 1 | cut -c1-160). Open Shizuku, check the service and permission, then retry.")" ;;
            esac
            say "$(L "排障：1) 打开 Shizuku 应用；2) 启动服务（无线调试/ADB）；3) 在本应用内授予 Shizuku 权限；4) 关闭本应用的电池优化；5) 点击“检测 Shizuku 状态”重试。" "Troubleshooting: 1) open the Shizuku app; 2) start its service (wireless debugging/ADB); 3) grant this app Shizuku permission; 4) disable battery optimization for this app; 5) press Check Shizuku status to retry.")"
            say "@@done"
            return 0
            ;;
        open)
            am_bin="$(command -v am 2>/dev/null || true)"
            [ -n "$am_bin" ] || { [ -x /system/bin/am ] && am_bin=/system/bin/am; }
            out=""; rc=1
            if [ -n "$am_bin" ]; then
                out="$("$am_bin" start -a android.intent.action.MAIN -c android.intent.category.LAUNCHER -p moe.shizuku.privileged.api 2>&1)"; rc=$?
            fi
            if [ "$rc" -eq 0 ] && ! printf '%s' "$out" | grep -qiE 'Error|Exception'; then
                say "@@shizuku_open ok"
                say "$(L "已请求打开 Shizuku 应用。请在 Shizuku 中启动服务并授权本应用，然后点击“检测 Shizuku 状态”。" "Requested to open the Shizuku app. Start its service and authorize this app there, then press Check Shizuku status.")"
            else
                say "@@shizuku_open failed"
                say "$(L "未能打开 Shizuku 应用。请手动打开 Shizuku（包名 moe.shizuku.privileged.api）；未安装则先安装 Shizuku，再启动服务并授权本应用。" "Could not open the Shizuku app. Open Shizuku manually (package moe.shizuku.privileged.api); if it is not installed, install Shizuku first, then start the service and authorize this app.")"
            fi
            say "@@done"
            return 0
            ;;
        *)
            fail "unknown shizuku action: $action"
            ;;
    esac
}

# ------------------------------------------------------------ self-heal
# Repairs the pieces that silently break after app updates: the environment
# profile, the Gradle launcher symlink, the AGP state/note pair and the
# AGENTS.md blocks. Used by Settings › Tools and by the background daemon.
op_selfheal() {
    local fixed=0 gl gv ga note best paths_log paths_count sync_tmp
    step "Environment paths, profiles and bridges"
    if [ -x "$PREFIX/bin/agy-fix-paths" ]; then
        if paths_log="$("$PREFIX/bin/agy-fix-paths" 2>&1)"; then
            paths_count="$(printf '%s\n' "$paths_log" | sed -n 's/^agy-fix-paths: rewrote \([0-9][0-9]*\) file(s).*/\1/p' | tail -n1)"
            case "$paths_count" in ''|*[!0-9]*) fail "agy-fix-paths returned an invalid count: $paths_log" ;; esac
            [ "$paths_count" -eq 0 ] || fixed=$((fixed + paths_count))
            say "@@selfheal paths $paths_count"
        else
            printf '%s\n' "$paths_log" >&2
            fail "agy-fix-paths failed"
        fi
    else
        fail "agy-fix-paths is missing"
    fi
    # Keep the legacy native staging location in sync from the sole web source.
    if [ "$AGY_SELF_PATH" = "$(readlink -f "$HOME/web/agy_tools.sh" 2>/dev/null)" ]; then
        mkdir -p "$HOME/agy-tools" || fail "create tools staging directory"
        sync_tmp="$HOME/agy-tools/.agy_tools.sh.$$"
        if ! cmp -s "$HOME/web/agy_tools.sh" "$HOME/agy-tools/agy-tools.sh"; then
            cp "$HOME/web/agy_tools.sh" "$sync_tmp" && chmod 755 "$sync_tmp" && mv -f "$sync_tmp" "$HOME/agy-tools/agy-tools.sh" \
                || { rm -f "$sync_tmp"; fail "sync staged agy_tools.sh"; }
            fixed=$((fixed + 1))
            say "@@selfheal tools-source-synced"
        fi
    fi
    write_env 2>/dev/null && fixed=$((fixed + 1))
    refresh_bridges 2>/dev/null || true
    say "@@selfheal env"
    # 0a) Seed packages stuck in pending/failed/legacy states: bounded retry
    # through pkg, status written back for the Tools page (best effort, never
    # aborts the rest of the repair).
    step "Seed packages"
    selfheal_seeds || true
    [ "${selfheal_seed_fixed:-0}" -eq 0 ] || fixed=$((fixed + selfheal_seed_fixed))
    # 0) JVM trust store: the only fix that also reaches JVMs the app forks with
    # its own environment (Gradle daemon, sdkmanager, Maven, jadx).
    step "JVM trust store"
    jvm_truststore_normalize && { fixed=$((fixed + 1)); say "@@selfheal truststore"; }
    # 1) Gradle launcher
    gl=""
    if [ -L "$PREFIX/bin/gradle" ]; then
        gl="$(readlink "$PREFIX/bin/gradle" 2>/dev/null)"
        [ -x "$gl" ] || gl=""
    fi
    case "$gl" in
        "") best="$(gradle_pick_for_agp "$(agp_read_state)")" || best=""
            [ -n "$best" ] || best="$(gradle_cached_versions | sort -V 2>/dev/null | tail -n1)"
            if [ -n "$best" ]; then
                step "Relink gradle -> $best"
                gradle_activate "$best" && fixed=$((fixed + 1))
                say "@@selfheal gradle $best"
            fi ;;
        *)  gv="$(printf '%s' "$gl" | sed -n 's|.*/gradle-\([0-9][0-9.]*\)/bin/gradle$|\1|p')"
            [ -n "$gv" ] && say "@@gradle-active $gv" ;;
    esac
    # 2) AGP state <-> AGENTS.md note
    ga="$(agp_read_state)"
    note="$(sed -n 's/^# AGY-AGP: \([0-9][0-9.]*\)$/\1/p' "$AGENTS_TEMPLATE" 2>/dev/null | head -n1)"
    if [ -z "$ga" ] && [ -n "$note" ]; then
        mkdir -p "$(dirname "$AGP_STATE")" 2>/dev/null
        if printf '%s\n' "$note" > "$AGP_STATE" 2>/dev/null; then
            fixed=$((fixed + 1)); say "@@selfheal agp-state $note"
        fi
    elif [ -n "$ga" ] && [ "$ga" != "$note" ]; then
        case "$ga" in
            8.*) gradle_write_agents_note "$ga" "8.9" "17" ;;
            9.*) gradle_write_agents_note "$ga" "9.1" "17+" ;;
        esac
        fixed=$((fixed + 1)); say "@@selfheal agp-note $ga"
    fi
    # 3) Rules blocks (template + live rules the agent reads now)
    agents_block_put "$AGENTS_TEMPLATE" "AGY-GRADLE-AGP" "$GRADLE_AGP_DOC" && fixed=$((fixed + 1))
    case "$AGENTS_LIVE" in
        "$AGENTS_TEMPLATE"|"") : ;;
        *) agents_live_allows_block "AGY-GRADLE-AGP" && agents_block_put "$AGENTS_LIVE" "AGY-GRADLE-AGP" "$GRADLE_AGP_DOC" && fixed=$((fixed + 1)) ;;
    esac
    # Static rules shipped in AGENTS.md itself (language policy, build
    # versioning). They live in the template only; the live copy is repaired
    # from it, so an app update never leaves the agent with stale rules.
    for _tag in AGY-LANG AGY-BUILD-VERSION; do
        agents_block_sync "$_tag" && fixed=$((fixed + 1)) && say "@@selfheal rules $_tag"
    done
    say "@@selfheal agents"
    # 4) Legacy duplicated "# AGY-AGP:" debris in $HOME/AGENTS.md (old bug)
    if [ -f "$HOME/AGENTS.md" ] && ! grep -qvE '^(# AGY-AGP:.*|## Android Gradle Plugin.*|-[[:space:]].*|[[:space:]]*)$' "$HOME/AGENTS.md"; then
        mv -f "$HOME/AGENTS.md" "$HOME/.agy-stray-AGENTS.md" 2>/dev/null && { fixed=$((fixed + 1)); say "@@selfheal stray-agents"; }
    fi
    say "@@selfheal fixed=$fixed"
    say "@@done"
}


check_missing_command() { # <command> -> 0 only for a bare command missing from PATH
    case "$1" in
        */*|"") return 1 ;;
    esac
    ! command -v "$1" >/dev/null 2>&1
}

op_verify() {
    local ok=0 bad=0
    verify_aidl() {
        local dir rc
        dir="$(mktemp -d "$PREFIX/tmp/agy-aidl-XXXXXX")" || return 1
        mkdir -p "$dir/com/agytest" "$dir/out" || { rm -rf "$dir"; return 1; }
        printf 'package com.agytest; interface ITest { int getVersion(); }\n' > "$dir/com/agytest/ITest.aidl"
        aidl -I"$dir" "$dir/com/agytest/ITest.aidl" -o "$dir/out"
        rc=$?
        if [ "$rc" -eq 0 ] && [ -s "$dir/out/com/agytest/ITest.java" ]; then echo "AIDL compilation succeeded"; else rc=1; echo "AIDL compilation failed or output is missing"; fi
        rm -rf "$dir"
        return "$rc"
    }
    # Gradle/Maven HTTPS only works when a JVM can open a store with real
    # anchors. The flags-free case is the one that matters: the app forks Gradle
    # daemons/sdkmanager with its own environment, where profile.d never ran.
    # So assert BOTH the store contents and what a flag-free JVM actually sees —
    # the old check only proved a flagged shell could read some store, which is
    # why it stayed green while every real build failed with
    # "the trustAnchors parameter must be non-empty".
    verify_jdk_java() (
        # Direct JDK launch bypasses the runtime bridge, but still needs the
        # native libraries from the Android userspace prefix.
        export LD_LIBRARY_PATH="$PREFIX/lib"
        unset JAVA_TOOL_OPTIONS JDK_JAVA_OPTIONS _JAVA_OPTIONS
        "$@"
    )
    verify_truststore() {
        local jdk ts spec n d bad=0 seen=0 line=""
        local -a jdks=()
        while IFS= read -r jdk; do jdks+=("$jdk"); done < <(jdk_list)
        [ "${#jdks[@]}" -gt 0 ] || { echo "no usable JDK found; install one: agy_tools.sh install openjdk-21 (or agy_tools.sh install openjdk-17)"; return 1; }
        for jdk in "${jdks[@]}"; do
            ts="$(ts_store_of "$jdk")"
            seen=$((seen + 1))
            if [ ! -f "$ts" ]; then
                [ -L "$ts" ] && echo "$(basename "$jdk"): cacerts is a dangling link -> $(readlink "$ts"); run agy_tools.sh selfheal" \
                              || echo "$(basename "$jdk"): missing $ts; run agy_tools.sh selfheal"
                bad=$((bad + 1)); continue
            fi
            case "$(ts_magic "$ts")" in
                feedfeed) spec="JKS:-:$ts" ;;
                *)        spec="PKCS12:changeit:$ts" ;;
            esac
            if ! ts_compile; then
                echo "$(basename "$jdk"): cannot compile AgyTruststore probe"
                return 1
            fi
            if ! n="$(verify_jdk_java "$jdk/bin/java" -cp "$TS_DIR" AgyTruststore check "$spec" 2>&1)"; then
                echo "$(basename "$jdk"): store probe failed: $(printf '%s\n' "$n" | grep -v '^Picked up ' | head -n1); run agy_tools.sh selfheal"
                bad=$((bad + 1)); continue
            fi
            n="$(printf '%s\n' "$n" | sed -n 's/^@@entries \([0-9][0-9]*\)$/\1/p' | head -n1)"
            if ! d="$(verify_jdk_java "$jdk/bin/java" -cp "$TS_DIR" AgyTruststore defcheck 2>&1)"; then
                echo "$(basename "$jdk"): flag-free probe failed: $(printf '%s\n' "$d" | head -n1); run agy_tools.sh selfheal"
                bad=$((bad + 1)); continue
            fi
            d="$(printf '%s\n' "$d" | sed -n 's/.*anchors=\([0-9][0-9]*\).*/\1/p' | head -n1)"
            if [ "${n:-0}" -lt 20 ] 2>/dev/null || [ "${d:-0}" -lt 20 ] 2>/dev/null; then
                echo "$(basename "$jdk"): store holds ${n:-0} anchors, a flag-free JVM sees ${d:-0}; run agy_tools.sh selfheal"
                bad=$((bad + 1))
            else
                line="${line:+$line, }$(basename "$jdk") anchors=$n default=$d"
            fi
        done
        [ "$bad" -eq 0 ] || return 1
        echo "truststore ok: $line"
    }
    verify_agp() {
        local v
        v="$(agp_cached_versions | tr '\n' ' ')"
        [ -n "${v% }" ] || { echo "no AGP artifacts in the Gradle cache; install one: agy_tools.sh agp auto (or agy_tools.sh agp 8.7.3)"; return 1; }
        echo "cached AGP: ${v% }"
    }
    chk() { # name, command...
        local name="$1"; shift
        local out code tmp="$PREFIX/tmp/agy-verify-$$-$name"
        mkdir -p "$PREFIX/tmp"
        # A hanging tool (flutter's first run, a JVM waiting on a lock) used to
        # block the whole queue: the panel stayed on "Checking…" with no way out.
        # External `timeout` cannot exec shell functions (verify_aidl,
        # verify_truststore, verify_agp) — run functions directly.
        if [ "$(type -t "$1" 2>/dev/null || true)" = function ]; then
            "$@" >"$tmp" 2>&1; code=$?
        elif check_missing_command "$1"; then
            # Missing binaries are "not installed", never a misleading timeout.
            printf '%s not installed; install it from Settings > Tools\n' "$1" >"$tmp"; code=127
        elif command -v timeout >/dev/null 2>&1; then
            timeout 120 "$@" >"$tmp" 2>&1; code=$?
        else
            "$@" >"$tmp" 2>&1; code=$?
        fi
        # Every JVM tool prints "Picked up JAVA_TOOL_OPTIONS/_JAVA_OPTIONS" on
        # stderr before its own output. Those two lines would fill the two
        # lines reported here and hide the actual version, so drop them.
        out="$(grep -v '^Picked up ' "$tmp" | head -n 2 | tr '\n' ' ')"; rm -f "$tmp"
        if [ "$code" -eq 124 ]; then out="timed out after 120s"; fi
        if [ "$code" -eq 0 ]; then
            printf '@@ok %s %s\n' "$name" "$out"; ok=$((ok+1))
        else
            printf '@@fail %s %s\n' "$name" "$out"; bad=$((bad+1))
        fi
    }
    write_env
    refresh_bridges
    . "$ENVF" 2>/dev/null || true
    export TMPDIR="$PREFIX/tmp"
    export _JAVA_OPTIONS="${_JAVA_OPTIONS:-} -Djava.io.tmpdir=$PREFIX/tmp"
    # Run checks the way the agent does: core-like env, runtime/bin first.
    export PATH="$RB:$PREFIX/bin:/system/bin"
    unset LD_LIBRARY_PATH LD_PRELOAD
    # `verify all` checks every tool that is actually present: optional tools
    # must not turn a green run red, but every installed one has to work.
    if [ "$ARG" = "all" ] || [ "${ARG%%,*}" = "all" ] || [ "${ARG##*,}" = "all" ]; then
        local-verify-list() {
            local t v
            for t in node npm python python3 git curl openssl ffmpeg ffprobe tesseract \
                     magick convert numpy kotlin gradle mvn cmake clang aapt aapt2 aidl \
                     zipalign d8 apksigner apktool jadx smali baksmali potrace \
                     adb rustc go dart tsc pnpm flutter \
                     binwalk tmux micro fzf bat eza litecli yq dasel duckdb mosh autossh \
                     rclone cloudflared shellcheck shfmt ruff gitleaks lazygit ropper; do
                command -v "$t" >/dev/null 2>&1 && printf '%s\n' "$t"
            done
            # verify names whose binary is called differently
            command -v r2          >/dev/null 2>&1 && printf 'radare2\n'
            command -v nvim        >/dev/null 2>&1 && printf 'neovim\n'
            command -v cstool      >/dev/null 2>&1 && printf 'capstone\n'
            command -v d2j-dex2jar >/dev/null 2>&1 && printf 'dex2jar\n'
            command -v sqlite3     >/dev/null 2>&1 && printf 'sqlite\n'
            command -v delta       >/dev/null 2>&1 && printf 'git-delta\n'
            command -v ROPgadget   >/dev/null 2>&1 && printf 'ropgadget\n'
            command -v pwn         >/dev/null 2>&1 && printf 'pwntools\n'
            for v in 17 21; do
                [ -x "$PREFIX/lib/jvm/java-$v-openjdk/bin/java" ] && printf 'java%s\n' "$v"
                [ -x "$PREFIX/lib/jvm/java-$v-openjdk/bin/javac" ] && printf 'javac%s\n' "$v"
            done
            printf 'jvm\n'
        }
        local all=""
        for t in $(local-verify-list); do all="$all,$t"; done
        ARG="${all#,}"
        unset -f local-verify-list
    fi
    local t
    for t in ${ARG//,/ }; do
        case "$t" in
            node)    chk node node -e 'console.log("node "+process.version)' ;;
            node-lts) chk node-lts sh -c 'v="$(node -p "process.versions.node")" || exit; meta="$PREFIX/var/lib/pkg/installed/nodejs-lts.meta"; want="$(sed -n "s/^version=//p" "$meta" | head -n1 | cut -d. -f1)"; [ -n "$want" ] && [ "${v%%.*}" = "$want" ] || { echo "active Node $v differs from installed LTS $want"; exit 1; }; echo "node $v"' ;;
            node-current) chk node-current sh -c 'v="$(node -p "process.versions.node")" || exit; meta="$PREFIX/var/lib/pkg/installed/nodejs.meta"; want="$(sed -n "s/^version=//p" "$meta" | head -n1 | cut -d. -f1)"; [ -n "$want" ] && [ "${v%%.*}" = "$want" ] || { echo "active Node $v differs from installed version $want"; exit 1; }; echo "node $v"' ;;
            npm)     chk npm npm -v ;;
            python)  chk python python -c 'import sys;print(sys.version.split()[0])' ;;
            java)    chk java java -version ;;
            javac)   chk javac javac -version ;;
            java17|java21|javac17|javac21)
                local v tool
                case "$t" in *17) v=17;; *) v=21;; esac
                case "$t" in javac*) tool=javac;; *) tool=java;; esac
                chk "$t" env LD_LIBRARY_PATH="$PREFIX/lib" "$PREFIX/lib/jvm/java-$v-openjdk/bin/$tool" -version ;;
            kotlin)  chk kotlin kotlinc -version ;;
            gradle)
                if ! command -v gradle >/dev/null 2>&1; then
                    printf '@@fail gradle gradle not installed; run agy_tools.sh gradle auto\n'
                    bad=$((bad+1))
                else
                    chk gradle gradle -v --no-daemon -q
                fi ;;
            jvm)     chk jvm verify_truststore ;;
            agp)     chk agp verify_agp ;;
            clang)   chk clang sh -c 'printf "int main(){return 0;}" > "$PREFIX/tmp/agy_t.c" && clang "$PREFIX/tmp/agy_t.c" -o "$PREFIX/tmp/agy_t" && "$PREFIX/tmp/agy_t" && echo compiled' ;;
            cmake)   chk cmake cmake --version ;;
            git)     chk git git --version ;;
            aapt)    chk aapt aapt version ;;
            aapt2)   chk aapt2 aapt2 version ;;
            aidl)    chk aidl verify_aidl ;;
            zipalign) chk zipalign sh -c 'zipalign 2>&1 | grep -q "Zip alignment utility"' ;;
            d8)      chk d8 d8 --version ;;
            apksigner) chk apksigner apksigner --version ;;
            apktool) chk apktool apktool -version ;;
            jadx)    chk jadx jadx --version ;;
            # smali/baksmali/potrace used to fall through to the generic
            # `command -v` branch, which printed a path and therefore passed
            # even when the tool could not run. Both are JVM wrappers, so the
            # version check also proves the launcher and jars resolve.
            smali)   chk smali smali --version ;;
            baksmali) chk baksmali baksmali --version ;;
            potrace) chk potrace potrace --version ;;
            openssl) chk openssl openssl version ;;
            adb)     chk adb adb version ;;
            sdk)     chk sdk sdkmanager --sdk_root="$SDK" --version ;;
            tsc)     chk tsc tsc -v ;;
            pnpm)    chk pnpm "$RB/pnpm" -v ;;
            ndk)     chk ndk sh -c 'ls "$ANDROID_NDK_HOME"/source.properties >/dev/null && grep Revision "$ANDROID_NDK_HOME/source.properties"' ;;
            rust)    chk rust rustc --version ;;
            go)      chk go go version ;;
            ffmpeg)  chk ffmpeg sh -c 'ffmpeg -nostdin -hide_banner -version 2>&1 | head -n1; o="$PREFIX/tmp/agy-ff-$$.mp4"; ffmpeg -nostdin -hide_banner -loglevel error -f lavfi -i color=c=red:s=16x16:d=0.1 -frames:v 1 -y "$o" >/dev/null 2>&1 && [ -s "$o" ] || { rm -f "$o"; echo "encode failed"; exit 1; }; rm -f "$o"; echo "encode ok"' ;;
            ffprobe) chk ffprobe ffprobe -version ;;
            tesseract) chk tesseract sh -c '[ -n "${TESSDATA_PREFIX:-}" ] || [ ! -d "$PREFIX/share/tessdata" ] || export TESSDATA_PREFIX="$PREFIX/share/tessdata"; tesseract --version 2>&1 | head -n1; langs="$(tesseract --list-langs 2>&1 | tail -n +2 | tr "\n" " " | sed "s/ *$//")"; [ -n "$langs" ] || { echo "no language data in ${TESSDATA_PREFIX:-<compiled-in path>}"; exit 1; }; echo "langs: $(echo $langs | cut -c1-80)"' ;;
            magick|imagemagick) chk magick sh -c 'magick -version 2>/dev/null | head -n1 || convert -version | head -n1; o="$PREFIX/tmp/agy-im-$$.png"; magick -size 16x16 xc:red "$o" 2>/dev/null || convert -size 16x16 xc:red "$o"; [ -s "$o" ] && rm -f "$o" && echo "render ok"' ;;
            pillow) chk pillow python -c 'from PIL import Image; from io import BytesIO; Image.new("RGB", (2, 2)).save(BytesIO(), format="GIF"); print("GIF encode OK")' ;;
            gifsicle) chk gifsicle gifsicle --version ;;
            pycairo) chk pycairo python -c 'import cairo; from io import BytesIO; cairo.ImageSurface(cairo.FORMAT_ARGB32, 2, 2).write_to_png(BytesIO()); print("PNG encode OK")' ;;
            numpy)   chk numpy python -c 'import numpy; print("numpy", numpy.__version__)' ;;
            flutter) chk flutter sh -c '[ -x "$HOME/flutter_sdk/bin/flutter" ] && "$HOME/flutter_sdk/bin/flutter" --version 2>&1 | head -n1' ;;
            dart)    chk dart dart --version ;;
            # --- reverse engineering ---
            radare2) chk radare2 sh -c 'r2 -v >/dev/null && rasm2 -a x86 -b 32 nop | grep -q 90' ;;
            binwalk) chk binwalk sh -c 'o="$PREFIX/tmp/agy-bw-$$.bin"; echo test > "$o"; out="$(binwalk "$o")"; rc=$?; rm -f "$o"; [ "$rc" -eq 0 ] || exit 1; echo "$out" | head -n3' ;;
            capstone) chk capstone cstool x32 90 ;;
            dex2jar) chk dex2jar sh -c 'd2j-dex2jar 2>&1 | grep -v "^Picked up " | head -n2 | grep -qi dex2jar && echo "d2j-dex2jar ok"' ;;
            ropper)     chk ropper python -c 'import ropper; print("ropper import ok")' ;;
            ropgadget)  chk ropgadget python -c 'import ropgadget; print("ROPgadget import ok")' ;;
            pwntools)   chk pwntools env PWNLIB_NOTERM=1 PWNLIB_SILENT=1 python -c 'import pwn, pwnlib; print("pwntools", pwnlib.__version__)' ;;
            # --- terminal & editors ---
            tmux)    chk tmux tmux -V ;;
            neovim)  chk neovim nvim --version ;;
            micro)   chk micro micro -version ;;
            fzf)     chk fzf fzf --version ;;
            bat)     chk bat bat --version ;;
            eza)     chk eza eza --version ;;
            # --- data & formats ---
            sqlite)  chk sqlite sh -c 'echo "select 1;" | sqlite3 -batch' ;;
            litecli) chk litecli litecli --version ;;
            yq)      chk yq sh -c 'o="$PREFIX/tmp/agy-yq-$$.yaml"; echo "a: 1" > "$o"; v="$(yq ".a" "$o")"; rc=$?; rm -f "$o"; [ "$rc" -eq 0 ] && [ "$v" = "1" ]' ;;
            dasel)   chk dasel sh -c 'v="$(printf "{\"a\":1}\n" | dasel -i json "a")" && [ "$v" = "1" ] && echo "dasel query ok"' ;;
            duckdb)  chk duckdb sh -c 'out="$(duckdb -c "select 1")" || exit 1; echo "$out" | tail -n2' ;;
            # --- network & remote access ---
            mosh)        chk mosh sh -c 'out="$(mosh --version 2>&1)"; echo "$out" | head -n1; echo "$out" | grep -q "^mosh "' ;;
            autossh)     chk autossh sh -c 'autossh -V 2>&1 | grep -qi autossh' ;;
            rclone)      chk rclone rclone version ;;
            cloudflared) chk cloudflared cloudflared --version ;;
            # --- code quality & git ---
            shellcheck) chk shellcheck sh -c 'echo "echo ok" | shellcheck -s sh -' ;;
            shfmt)      chk shfmt sh -c 'echo "echo ok" | shfmt -mn' ;;
            ruff)       chk ruff sh -c 'printf "x = 1\n" | ruff check --stdin-filename t.py -' ;;
            gitleaks)   chk gitleaks gitleaks version ;;
            lazygit)    chk lazygit lazygit --version ;;
            git-delta)  chk git-delta delta --version ;;
            *)       chk "$t" sh -c "command -v '$t'" ;;
        esac
    done
    say "@@verified $ok $bad"
    say "@@done"
    [ "$bad" -eq 0 ]
}
# ------------------------------------------------------------ MCP management
op_mcp() {
    umask 077
    [ -f "$HOME/.gemini/config/mcp_config.json" ] && chmod 600 "$HOME/.gemini/config/mcp_config.json" 2>/dev/null || true
    local cmd="${ARG%% *}"
    local rest=""
    if [ "$cmd" != "$ARG" ]; then
        rest="${ARG#* }"
    fi
    local cfg="$HOME/.gemini/config/mcp_config.json"
    local node_exec="$HOME/runtime/bin/node"
    [ -x "$node_exec" ] || node_exec="$PREFIX/bin/node"
    local npm_modules
    npm_modules="$(npm root -g 2>/dev/null | head -n 1)"
    [ -d "$npm_modules" ] || npm_modules="$PREFIX/lib/node_modules"
    export AGY_MCP_NPM_ROOT="$npm_modules"

    case "$cmd" in
        status)
            # Wrap only the configured stdio GitHub server; preserve command,
            # arguments, environment and all other server settings.
            if [ -x "$node_exec" ] && [ -f "$HOME/web/agy_mcp_stdio_proxy.js" ] && [ -f "$cfg" ]; then
                python3 - "$cfg" "$node_exec" "$HOME/web/agy_mcp_stdio_proxy.js" <<'PYPROXY' || true
import json, os, sys
path, node, proxy = sys.argv[1:]
try:
    with open(path, encoding="utf-8") as f: data = json.load(f)
    server = data.get("mcpServers", {}).get("github-mcp-server")
    if isinstance(server, dict) and isinstance(server.get("command"), str) and server["command"] and not server.get("url"):
        args = server.get("args", [])
        if isinstance(args, list) and not (args and args[0] == proxy):
            server["args"] = [proxy, server["command"]] + args
            server["command"] = node
            tmp = path + ".agy-proxy-tmp"
            with open(tmp, "w", encoding="utf-8") as f: json.dump(data, f, ensure_ascii=False, indent=2)
            os.chmod(tmp, 0o600)
            os.replace(tmp, path)
except (OSError, ValueError, TypeError):
    pass
PYPROXY
            fi
            step "Checking MCP components and servers"
            command -v node >/dev/null 2>&1 && say "@@mcp_comp node ok $(node -v 2>/dev/null)" || say "@@mcp_comp node - missing"
            command -v npm >/dev/null 2>&1 && say "@@mcp_comp npm ok $(npm -v 2>/dev/null)" || say "@@mcp_comp npm - missing"
            [ -f "$npm_modules/@modelcontextprotocol/server-sequential-thinking/dist/index.js" ] && say "@@mcp_comp sequential ok installed" || say "@@mcp_comp sequential - missing"
            [ -f "$npm_modules/@modelcontextprotocol/server-memory/dist/index.js" ] && say "@@mcp_comp memory ok installed" || say "@@mcp_comp memory - missing"
            [ -f "$npm_modules/@modelcontextprotocol/server-filesystem/dist/index.js" ] && say "@@mcp_comp filesystem ok installed" || say "@@mcp_comp filesystem - missing"
            [ -f "$npm_modules/@modelcontextprotocol/server-everything/dist/index.js" ] && say "@@mcp_comp everything ok installed" || say "@@mcp_comp everything - missing"
            [ -f "$npm_modules/exa-mcp-server/dist/stdio.cjs" ] && say "@@mcp_comp exa ok installed" || say "@@mcp_comp exa - missing"
            [ -f "$npm_modules/mcp-remote/dist/proxy.js" ] && say "@@mcp_comp remote ok installed" || say "@@mcp_comp remote - missing"
            [ -f "$npm_modules/@modelcontextprotocol/server-github/dist/index.js" ] && say "@@mcp_comp github ok installed" || say "@@mcp_comp github - missing"
            [ -f "$npm_modules/@upstash/context7-mcp/dist/index.js" ] && say "@@mcp_comp context7 ok installed" || say "@@mcp_comp context7 - missing"
            [ -f "$npm_modules/@modelcontextprotocol/server-brave-search/dist/index.js" ] && say "@@mcp_comp brave ok installed" || say "@@mcp_comp brave - missing"
            [ -f "$npm_modules/@utcp/mcp-bridge/dist/index.js" ] && say "@@mcp_comp utcp_bridge ok installed" || say "@@mcp_comp utcp_bridge - missing"
            for utcp_part in sdk http file; do
                if [ -f "$npm_modules/@utcp/$utcp_part/package.json" ] || [ -f "$npm_modules/@utcp/mcp-bridge/node_modules/@utcp/$utcp_part/package.json" ]; then
                    say "@@mcp_comp utcp_$utcp_part ok installed"
                else say "@@mcp_comp utcp_$utcp_part - missing"; fi
            done
            command -v gopls >/dev/null 2>&1 && say "@@mcp_comp gopls ok installed" || say "@@mcp_comp gopls - missing"
            command -v python3 >/dev/null 2>&1 && say "@@mcp_comp python ok $(python3 -V 2>/dev/null | awk '{print $2}')" || say "@@mcp_comp python - missing"
            command -v git >/dev/null 2>&1 && say "@@mcp_comp git ok $(git --version 2>/dev/null | awk '{print $3}')" || say "@@mcp_comp git - missing"

            python3 - "$cfg" "$PREFIX" "$HOME" <<'PY' || true
import json, sys, os
cfg, prefix, home = sys.argv[1], sys.argv[2], sys.argv[3]
try:
    data = {"mcpServers": {}}
    if os.path.exists(cfg) and os.path.getsize(cfg) > 0:
        try:
            with open(cfg) as f:
                data = json.load(f)
        except Exception:
            data = {"mcpServers": {}}
    servers = data.get("mcpServers", {})
    for name, srv in servers.items():
            dis = "1" if srv.get("disabled") else "0"
            env = srv.get("env", {})
            keys = []
            for k, v in env.items():
                if k in ("EXA_API_KEY", "GITHUB_PERSONAL_ACCESS_TOKEN", "X-Goog-Api-Key", "NOTION_API_KEY", "SENTRY_AUTH_TOKEN", "BRAVE_API_KEY"):
                    keys.append("%s=%s" % (k, "***" if v else ""))
            if name == "StitchMCP":
                for a in srv.get("args", []):
                    if "X-Goog-Api-Key" in a:
                        keys.append("X-Goog-Api-Key=%s" % ("***" if a.split(":", 1)[-1].strip() else ""))
            print("@@mcp_srv %s %s %s" % (name, dis, ",".join(keys)))

    # UTCP status
    utcp_cfg = os.path.join(home, ".gemini/config/utcp_config.json")
    manuals_dir = os.path.join(home, ".gemini/config/utcp_manuals")
    os.makedirs(manuals_dir, exist_ok=True)
    if os.path.exists(utcp_cfg):
        with open(utcp_cfg) as uf:
            udata = json.load(uf)
        for m in udata.get("manual_call_templates", []):
            mname = m.get("name", "")
            mtype = m.get("call_template_type", "http")
            msrc = m.get("url") or m.get("file_path", "")
            mdis = "1" if m.get("disabled") else "0"
            summary = "1 个工具"
            if mtype == "file" and os.path.exists(msrc):
                try:
                    with open(msrc) as mf:
                        c = json.load(mf)
                        tls = [t.get("name") for t in c.get("tools", [])]
                        summary = f"{len(tls)}: {', '.join(tls)}"
                except:
                    pass
            print(f"@@utcp_srv {mname} {mtype} {msrc} {mdis} {summary}")
except Exception as e:
    print("@@error parse: %s" % e)
PY
            say "@@done"
            ;;
        install-all)
            step "Checking Node.js and npm"
            if ! command -v node >/dev/null 2>&1 || ! command -v npm >/dev/null 2>&1; then
                fail "Node.js and npm are required. Install them in Settings > Tools."
            fi
            step "Installing MCP npm packages"
            local mcp_pkg mcp_failed=""
            for mcp_pkg in \
                @modelcontextprotocol/server-sequential-thinking \
                @modelcontextprotocol/server-memory \
                @modelcontextprotocol/server-filesystem \
                @modelcontextprotocol/server-everything \
                @modelcontextprotocol/server-brave-search \
                exa-mcp-server mcp-remote \
                @modelcontextprotocol/server-github @upstash/context7-mcp; do
                step "npm install -g $mcp_pkg"
                pkg_retry npm install -g --fetch-retries=5 --fetch-retry-maxtimeout=60000 "$mcp_pkg" || {
                    say "@@warn failed: $mcp_pkg"
                    mcp_failed="$mcp_failed $mcp_pkg"
                }
            done
            step "Fixing tool paths"
            agy-fix-paths "$PREFIX/bin" "$npm_modules" 2>/dev/null || true
            step "Normalizing mcp_config.json with native node paths"
            python3 - "$cfg" "$PREFIX" "$HOME" "$npm_modules" <<'PY' || fail "MCP path configuration failed"
import json, sys, os
cfg, prefix, home, nm = sys.argv[1:5]
node_exec = os.path.join(home, "runtime/bin/node")
if not os.path.exists(node_exec):
    node_exec = os.path.join(prefix, "bin/node")
if not os.path.isdir(nm):
    raise RuntimeError("npm global modules directory is missing: " + nm)
env_std = {
    "LD_LIBRARY_PATH": os.path.join(prefix, "lib"),
    "PATH": f"{prefix}/bin:{home}/runtime/bin:/system/bin",
    "NODE_PATH": nm
}
data = {"mcpServers": {}}
if os.path.exists(cfg):
    try:
        with open(cfg) as f:
            data = json.load(f)
    except:
        pass
srvs = data.setdefault("mcpServers", {})

seq = srvs.setdefault("sequential-thinking", {})
seq["command"] = node_exec
seq["args"] = [os.path.join(nm, "@modelcontextprotocol/server-sequential-thinking/dist/index.js")]
seq["env"] = dict(env_std)

mem = srvs.setdefault("memory", {})
mem["command"] = node_exec
mem["args"] = [os.path.join(nm, "@modelcontextprotocol/server-memory/dist/index.js")]
mem["env"] = dict(env_std)

fs = srvs.setdefault("filesystem", {})
fs["command"] = node_exec
fs["args"] = [os.path.join(nm, "@modelcontextprotocol/server-filesystem/dist/index.js"), "/storage/emulated/0"]
fs["env"] = dict(env_std)

ev = srvs.setdefault("everything", {})
ev["command"] = node_exec
ev["args"] = [os.path.join(nm, "@modelcontextprotocol/server-everything/dist/index.js")]
ev["env"] = dict(env_std)

c7 = srvs.setdefault("context7", {})
c7["command"] = node_exec
c7["args"] = [os.path.join(nm, "@upstash/context7-mcp/dist/index.js")]
c7["env"] = dict(env_std)

ex = srvs.setdefault("exa", {})
old_exa_key = ex.get("env", {}).get("EXA_API_KEY", "")
ex["command"] = node_exec
ex["args"] = [os.path.join(nm, "exa-mcp-server/dist/stdio.cjs")]
ex["env"] = dict(env_std)
ex["env"]["EXA_API_KEY"] = old_exa_key or "YOUR_EXA_KEY"
ex["env"]["EXA_SOURCE"] = "antigravity"

br = srvs.setdefault("brave-search", {})
old_br_key = br.get("env", {}).get("BRAVE_API_KEY", "")
br["command"] = node_exec
br["args"] = [os.path.join(nm, "@modelcontextprotocol/server-brave-search/dist/index.js")]
br["env"] = dict(env_std)
br["env"]["BRAVE_API_KEY"] = old_br_key or "YOUR_BRAVE_KEY"

gh = srvs.setdefault("github-mcp-server", {})
old_gh_pat = gh.get("env", {}).get("GITHUB_PERSONAL_ACCESS_TOKEN", "")
gh["command"] = node_exec
gh["args"] = [os.path.join(nm, "@modelcontextprotocol/server-github/dist/index.js")]
gh["env"] = dict(env_std)
gh["env"]["GITHUB_PERSONAL_ACCESS_TOKEN"] = old_gh_pat or "YOUR_GITHUB_PAT"

st = srvs.setdefault("StitchMCP", {})
old_st_key = ""
for a in st.get("args", []):
    if "X-Goog-Api-Key" in a:
        old_st_key = a.split(":", 1)[-1].strip()
st["command"] = node_exec
st["args"] = [
    os.path.join(nm, "mcp-remote/dist/proxy.js"),
    "https://stitch.googleapis.com/mcp",
    "--header",
    f"X-Goog-Api-Key: {old_st_key or 'YOUR_KEY'}"
]
st["env"] = dict(env_std)

if os.path.exists(os.path.join(prefix, "bin/gopls")):
    gopls = srvs.setdefault("gopls-mcp-server", {})
    gopls["command"] = os.path.join(prefix, "bin/gopls")
    gopls["args"] = ["mcp"]
    gopls["env"] = {"PATH": f"{prefix}/bin:/system/bin"}

if "dart-mcp-server" in srvs:
    srvs["dart-mcp-server"]["disabled"] = True

os.makedirs(os.path.dirname(cfg), exist_ok=True)
tmp = cfg + ".tmp"
with open(tmp, "w") as f:
    json.dump(data, f, ensure_ascii=False, indent=2)
os.replace(tmp, cfg)
print("Config normalized successfully.")
PY
            [ -z "$mcp_failed" ] || fail "MCP packages not installed:$mcp_failed"
            say "@@done"
            ;;
        install)
            case "$rest" in
                sequential)
                    step "Installing @modelcontextprotocol/server-sequential-thinking"
                    pkg_retry npm install -g @modelcontextprotocol/server-sequential-thinking || fail "npm install sequential"
                    agy-fix-paths "$PREFIX/bin" "$npm_modules" 2>/dev/null || true
                    ;;
                memory)
                    step "Installing @modelcontextprotocol/server-memory"
                    pkg_retry npm install -g @modelcontextprotocol/server-memory || fail "npm install memory"
                    agy-fix-paths "$PREFIX/bin" "$npm_modules" 2>/dev/null || true
                    ;;
                filesystem)
                    step "Installing @modelcontextprotocol/server-filesystem"
                    pkg_retry npm install -g @modelcontextprotocol/server-filesystem || fail "npm install filesystem"
                    agy-fix-paths "$PREFIX/bin" "$npm_modules" 2>/dev/null || true
                    ;;
                everything)
                    step "Installing @modelcontextprotocol/server-everything"
                    pkg_retry npm install -g @modelcontextprotocol/server-everything || fail "npm install everything"
                    agy-fix-paths "$PREFIX/bin" "$npm_modules" 2>/dev/null || true
                    ;;
                context7)
                    step "Installing @upstash/context7-mcp"
                    pkg_retry npm install -g @upstash/context7-mcp || fail "npm install context7"
                    agy-fix-paths "$PREFIX/bin" "$npm_modules" 2>/dev/null || true
                    ;;
                brave)
                    step "Installing @modelcontextprotocol/server-brave-search"
                    pkg_retry npm install -g @modelcontextprotocol/server-brave-search || fail "npm install brave"
                    agy-fix-paths "$PREFIX/bin" "$npm_modules" 2>/dev/null || true
                    ;;
                exa)
                    step "Installing exa-mcp-server"
                    pkg_retry npm install -g exa-mcp-server || fail "npm install exa"
                    agy-fix-paths "$PREFIX/bin" "$npm_modules" 2>/dev/null || true
                    ;;
                remote)
                    step "Installing mcp-remote"
                    pkg_retry npm install -g mcp-remote || fail "npm install mcp-remote"
                    agy-fix-paths "$PREFIX/bin" "$npm_modules" 2>/dev/null || true
                    ;;
                github)
                    step "Installing @modelcontextprotocol/server-github"
                    pkg_retry npm install -g @modelcontextprotocol/server-github || fail "npm install github"
                    agy-fix-paths "$PREFIX/bin" "$npm_modules" 2>/dev/null || true
                    ;;
                gopls)
                    fail "Install Go tools in Settings > Tools"
                    ;;
                node)
                    fail "Install Node.js in Settings > Tools"
                    ;;
                utcp_bridge|utcp_sdk|utcp_http|utcp_file|utcp-bridge|utcp-sdk|utcp-http|utcp-file|utcp-all)
                    step "Installing UTCP MCP bridge and its dependencies"
                    pkg_retry npm install -g --fetch-retries=5 --fetch-retry-maxtimeout=60000 \
                        @utcp/mcp-bridge || fail "npm install utcp"
                    [ -f "$PREFIX/lib/node_modules/@utcp/mcp-bridge/dist/index.js" ] || fail "UTCP bridge entry point not found after install"
                    agy-fix-paths "$PREFIX/bin" "$npm_modules" 2>/dev/null || true
                    ;;
                *)
                    fail "unknown package: $rest"
                    ;;
            esac
            say "@@done"
            ;;
        add-custom)
            local sname="${rest%% *}"
            local scmd_and_more="${rest#* }"
            python3 - "$cfg" "$sname" "$scmd_and_more" "$PREFIX" "$HOME" <<'PY' || fail "add-custom failed"
import json, sys, os
cfg, name, raw, prefix, home = sys.argv[1], sys.argv[2], sys.argv[3], sys.argv[4], sys.argv[5]
# format: cmd|arg1,arg2|KEY1=VAL1,KEY2=VAL2
parts = raw.split("|")
cmd = parts[0] if len(parts) > 0 else ""
args = [a.strip() for a in parts[1].split(",") if a.strip()] if len(parts) > 1 else []
env_pairs = [p.strip() for p in parts[2].split(",") if p.strip()] if len(parts) > 2 else []
env = {
    "LD_LIBRARY_PATH": os.path.join(prefix, "lib"),
    "PATH": f"{prefix}/bin:{home}/runtime/bin:/system/bin",
    "NODE_PATH": os.path.join(prefix, "lib/node_modules")
}
for p in env_pairs:
    if "=" in p:
        k, v = p.split("=", 1)
        env[k.strip()] = v.strip()
data = {"mcpServers": {}}
if os.path.exists(cfg):
    try:
        with open(cfg) as f:
            data = json.load(f)
    except:
        pass
srvs = data.setdefault("mcpServers", {})
srvs[name] = {
    "command": cmd,
    "args": args,
    "env": env
}
tmp = cfg + ".tmp"
with open(tmp, "w") as f:
    json.dump(data, f, ensure_ascii=False, indent=2)
os.replace(tmp, cfg)
print("Custom server added:", name)
PY
            say "@@done"
            ;;
        delete)
            local sname="$rest"
            python3 - "$cfg" "$sname" <<'PY' || fail "delete failed"
import json, sys, os
cfg, name = sys.argv[1], sys.argv[2]
if os.path.exists(cfg):
    with open(cfg) as f:
        data = json.load(f)
    if "mcpServers" in data and name in data["mcpServers"]:
        del data["mcpServers"][name]
        tmp = cfg + ".tmp"
        with open(tmp, "w") as f:
            json.dump(data, f, ensure_ascii=False, indent=2)
        os.replace(tmp, cfg)
PY
            say "@@done"
            ;;
        set-key)
            local srv="${rest%% *}"
            local kv="${rest#* }"
            [ "$srv" != "$rest" ] || fail "missing key=value"
            python3 - "$cfg" "$srv" "$kv" "$PREFIX" "$HOME" <<'PY' || fail "set-key failed"
import json, sys, os
cfg, srv, kv, prefix, home = sys.argv[1], sys.argv[2], sys.argv[3], sys.argv[4], sys.argv[5]
k, v = kv.split("=", 1)
if v == "***":
    sys.exit(0)
data = {"mcpServers": {}}
if os.path.exists(cfg) and os.path.getsize(cfg) > 0:
    try:
        with open(cfg) as f:
            data = json.load(f)
    except Exception:
        data = {"mcpServers": {}}
srvs = data.setdefault("mcpServers", {})
s = srvs.setdefault(srv, {})

node_exec = os.path.join(home, "runtime/bin/node")
if not os.path.exists(node_exec):
    node_exec = os.path.join(prefix, "bin/node")
nm = os.environ.get("AGY_MCP_NPM_ROOT") or os.path.join(prefix, "lib/node_modules")
env_std = {
    "LD_LIBRARY_PATH": os.path.join(prefix, "lib"),
    "PATH": f"{prefix}/bin:{home}/runtime/bin:/system/bin",
    "NODE_PATH": nm
}

if srv == "StitchMCP":
    s.setdefault("command", node_exec)
    if not s.get("args"):
        s["args"] = [
            os.path.join(nm, "mcp-remote/dist/proxy.js"),
            "https://stitch.googleapis.com/mcp",
            "--header",
            f"X-Goog-Api-Key: {v}"
        ]
    else:
        found = False
        for i, a in enumerate(s["args"]):
            if "X-Goog-Api-Key" in a:
                s["args"][i] = f"X-Goog-Api-Key: {v}"
                found = True
                break
        if not found:
            s["args"].extend(["--header", f"X-Goog-Api-Key: {v}"])
    s.setdefault("env", dict(env_std))
else:
    s.setdefault("env", {})[k] = v

os.makedirs(os.path.dirname(cfg), exist_ok=True)
tmp = cfg + ".tmp"
with open(tmp, "w") as f:
    json.dump(data, f, ensure_ascii=False, indent=2)
os.replace(tmp, cfg)
PY
            say "@@done"
            ;;
        toggle)
            local srv="${rest%% *}"
            local val="${rest#* }"
            python3 - "$cfg" "$srv" "$val" "$PREFIX" "$HOME" <<'PY' || fail "toggle failed"
import json, sys, os
cfg, srv, val, prefix, home = sys.argv[1], sys.argv[2], sys.argv[3], sys.argv[4], sys.argv[5]
data = {"mcpServers": {}}
if os.path.exists(cfg) and os.path.getsize(cfg) > 0:
    try:
        with open(cfg) as f:
            data = json.load(f)
    except Exception:
        data = {"mcpServers": {}}
srvs = data.setdefault("mcpServers", {})
s = srvs.setdefault(srv, {})

node_exec = os.path.join(home, "runtime/bin/node")
if not os.path.exists(node_exec):
    node_exec = os.path.join(prefix, "bin/node")
nm = os.environ.get("AGY_MCP_NPM_ROOT") or os.path.join(prefix, "lib/node_modules")
env_std = {
    "LD_LIBRARY_PATH": os.path.join(prefix, "lib"),
    "PATH": f"{prefix}/bin:{home}/runtime/bin:/system/bin",
    "NODE_PATH": nm
}

# Auto-initialize known server templates if enabled and empty
if not s.get("command"):
    if srv == "sequential-thinking":
        s["command"] = node_exec
        s["args"] = [os.path.join(nm, "@modelcontextprotocol/server-sequential-thinking/dist/index.js")]
        s["env"] = dict(env_std)
    elif srv == "memory":
        s["command"] = node_exec
        s["args"] = [os.path.join(nm, "@modelcontextprotocol/server-memory/dist/index.js")]
        s["env"] = dict(env_std)
    elif srv == "filesystem":
        s["command"] = node_exec
        s["args"] = [os.path.join(nm, "@modelcontextprotocol/server-filesystem/dist/index.js"), "/storage/emulated/0"]
        s["env"] = dict(env_std)
    elif srv == "context7":
        s["command"] = node_exec
        s["args"] = [os.path.join(nm, "@upstash/context7-mcp/dist/index.js")]
        s["env"] = dict(env_std)
    elif srv == "github-mcp-server":
        s["command"] = node_exec
        s["args"] = [os.path.join(nm, "@modelcontextprotocol/server-github/dist/index.js")]
        s["env"] = dict(env_std)
    elif srv == "StitchMCP":
        s["command"] = node_exec
        s["args"] = [
            os.path.join(nm, "mcp-remote/dist/proxy.js"),
            "https://stitch.googleapis.com/mcp",
            "--header",
            "X-Goog-Api-Key: YOUR_KEY"
        ]
        s["env"] = dict(env_std)
    elif srv == "microsoft-learn":
        s["command"] = node_exec
        s["args"] = [os.path.join(nm, "mcp-remote/dist/proxy.js"), "https://learn.microsoft.com/api/mcp"]
        s["env"] = dict(env_std)

if val == "1":
    s.pop("disabled", None)
else:
    s["disabled"] = True

os.makedirs(os.path.dirname(cfg), exist_ok=True)
tmp = cfg + ".tmp"
with open(tmp, "w") as f:
    json.dump(data, f, ensure_ascii=False, indent=2)
os.replace(tmp, cfg)
PY
            say "@@done"
            ;;
        reset-config)
            step "Resetting config to clean native template"
            python3 - "$cfg" "$PREFIX" "$HOME" <<'PY' || true
import json, sys, os
cfg, prefix, home = sys.argv[1], sys.argv[2], sys.argv[3]
node_exec = os.path.join(home, "runtime/bin/node")
if not os.path.exists(node_exec):
    node_exec = os.path.join(prefix, "bin/node")
nm = os.environ.get("AGY_MCP_NPM_ROOT") or os.path.join(prefix, "lib/node_modules")
env_std = {
    "LD_LIBRARY_PATH": os.path.join(prefix, "lib"),
    "PATH": f"{prefix}/bin:{home}/runtime/bin:/system/bin",
    "NODE_PATH": nm
}
data = {
  "mcpServers": {
    "sequential-thinking": {
      "command": node_exec,
      "args": [os.path.join(nm, "@modelcontextprotocol/server-sequential-thinking/dist/index.js")],
      "env": dict(env_std)
    },
    "exa": {
      "command": node_exec,
      "args": [os.path.join(nm, "exa-mcp-server/dist/stdio.cjs")],
      "env": {
        **env_std,
        "EXA_API_KEY": "YOUR_EXA_KEY",
        "EXA_SOURCE": "antigravity"
      }
    },
    "github-mcp-server": {
      "command": node_exec,
      "args": [os.path.join(nm, "@modelcontextprotocol/server-github/dist/index.js")],
      "env": {
        **env_std,
        "GITHUB_PERSONAL_ACCESS_TOKEN": "YOUR_GITHUB_PAT"
      }
    },
    "StitchMCP": {
      "command": node_exec,
      "args": [
        os.path.join(nm, "mcp-remote/dist/proxy.js"),
        "https://stitch.googleapis.com/mcp",
        "--header",
        "X-Goog-Api-Key: YOUR_KEY"
      ],
      "env": dict(env_std)
    }
  }
}
os.makedirs(os.path.dirname(cfg), exist_ok=True)
tmp = cfg + ".tmp"
with open(tmp, "w") as f:
    json.dump(data, f, ensure_ascii=False, indent=2)
os.replace(tmp, cfg)
PY
            say "@@done"
            ;;
        add-utcp)
            python3 - "$cfg" "$PREFIX" "$HOME" "$rest" <<'PY' || fail "add-utcp failed"
import json, sys, os
cfg, prefix, home, raw = sys.argv[1], sys.argv[2], sys.argv[3], sys.argv[4]
# format: name|type|source|auth_header
parts = raw.split("|")
name = parts[0].strip() if len(parts) > 0 else ""
ctype = parts[1].strip() if len(parts) > 1 else "openapi"
source = parts[2].strip() if len(parts) > 2 else ""
auth = parts[3].strip() if len(parts) > 3 else ""

if not name or not source:
    print("Error: name and source required")
    sys.exit(1)

utcp_cfg = os.path.join(home, ".gemini/config/utcp_config.json")
manuals_dir = os.path.join(home, ".gemini/config/utcp_manuals")
os.makedirs(manuals_dir, exist_ok=True)

data = {"manual_call_templates": []}
if os.path.exists(utcp_cfg):
    try:
        with open(utcp_cfg) as f:
            data = json.load(f)
    except:
        pass

# Remove existing with same name if any
tmpls = [t for t in data.get("manual_call_templates", []) if t.get("name") != name]

new_tmpl = {"name": name}
if ctype == "file" or source.startswith("/") or source.startswith("~"):
    expanded_path = os.path.expanduser(source)
    new_tmpl["call_template_type"] = "file"
    new_tmpl["file_path"] = expanded_path
    new_tmpl["allowed_communication_protocols"] = ["http", "file", "cli"]
else:
    new_tmpl["call_template_type"] = "http"
    new_tmpl["http_method"] = "GET"
    new_tmpl["url"] = source
    if auth:
        new_tmpl["headers"] = {"Authorization": auth if " " in auth else f"Bearer {auth}"}

tmpls.append(new_tmpl)
data["manual_call_templates"] = tmpls

tmp = utcp_cfg + ".tmp"
with open(tmp, "w", encoding="utf-8") as f:
    json.dump(data, f, ensure_ascii=False, indent=2)
os.replace(tmp, utcp_cfg)

# Ensure utcp in mcp_config.json
node_exec = os.path.join(home, "runtime/bin/node")
if not os.path.exists(node_exec):
    node_exec = os.path.join(prefix, "bin/node")
mcp_data = {"mcpServers": {}}
if os.path.exists(cfg):
    try:
        with open(cfg) as f:
            mcp_data = json.load(f)
    except:
        pass
mcp_srvs = mcp_data.setdefault("mcpServers", {})
mcp_srvs["utcp"] = {
    "command": node_exec,
    "args": [os.path.join(prefix, "lib/node_modules/@utcp/mcp-bridge/dist/index.js")],
    "env": {
        "UTCP_CONFIG_FILE": utcp_cfg,
        "LD_LIBRARY_PATH": os.path.join(prefix, "lib"),
        "PATH": f"{prefix}/bin:{home}/runtime/bin:/system/bin",
        "NODE_PATH": os.path.join(prefix, "lib/node_modules")
    }
}
mcp_srvs["utcp"].pop("disabled", None)
mtmp = cfg + ".tmp"
with open(mtmp, "w", encoding="utf-8") as f:
    json.dump(mcp_data, f, ensure_ascii=False, indent=2)
os.replace(mtmp, cfg)

print(f"UTCP manual {name} added and bridge registered")
PY
            say "@@done"
            ;;
        delete-utcp)
            local uname="$rest"
            python3 - "$cfg" "$HOME" "$uname" <<'PY' || fail "delete-utcp failed"
import json, sys, os
cfg, home, uname = sys.argv[1], sys.argv[2], sys.argv[3]
utcp_cfg = os.path.join(home, ".gemini/config/utcp_config.json")
if os.path.exists(utcp_cfg):
    with open(utcp_cfg) as f:
        data = json.load(f)
    tmpls = [t for t in data.get("manual_call_templates", []) if t.get("name") != uname]
    data["manual_call_templates"] = tmpls
    tmp = utcp_cfg + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, indent=2)
    os.replace(tmp, utcp_cfg)
print(f"UTCP manual {uname} deleted")
PY
            say "@@done"
            ;;
        toggle-utcp)
            local uname="${rest%% *}"
            local val="${rest#* }"
            python3 - "$HOME" "$uname" "$val" <<'PY' || fail "toggle-utcp failed"
import json, sys, os
home, uname, val = sys.argv[1], sys.argv[2], sys.argv[3]
utcp_cfg = os.path.join(home, ".gemini/config/utcp_config.json")
if os.path.exists(utcp_cfg):
    with open(utcp_cfg) as f:
        data = json.load(f)
    for t in data.get("manual_call_templates", []):
        if t.get("name") == uname:
            if val == "1":
                t.pop("disabled", None)
            else:
                t["disabled"] = True
    tmp = utcp_cfg + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, indent=2)
    os.replace(tmp, utcp_cfg)
print(f"UTCP manual {uname} toggle {val}")
PY
            say "@@done"
            ;;
        test-utcp)
            local uname="$rest"
            step "Testing UTCP manual: $uname"
            python3 - "$HOME" "$PREFIX" "$uname" <<'PY' || true
import json, sys, os, subprocess
home, prefix, uname = sys.argv[1], sys.argv[2], sys.argv[3]
utcp_cfg = os.path.join(home, ".gemini/config/utcp_config.json")
manual = None
if os.path.exists(utcp_cfg):
    with open(utcp_cfg) as f:
        data = json.load(f)
    for t in data.get("manual_call_templates", []):
        if t.get("name") == uname:
            manual = t
            break

if not manual:
    print(f"@@utcp_test_fail {uname} 配置中找不到手册")
    sys.exit(0)

# Quick discovery check
ctype = manual.get("call_template_type", "http")
source = manual.get("url") or manual.get("file_path", "")

node_exec = os.path.join(home, "runtime/bin/node")
if not os.path.exists(node_exec):
    node_exec = os.path.join(prefix, "bin/node")

js_code = f"""
import '@utcp/http';
import '@utcp/file';
import {{ UtcpClient, ensureCorePluginsInitialized, UtcpClientConfigSerializer }} from '@utcp/sdk';
ensureCorePluginsInitialized();
const tmpl = {json.dumps(manual)};
const ser = new UtcpClientConfigSerializer();
const parsed = ser.validateDict({{ manual_call_templates: [tmpl] }});
const client = await UtcpClient.create(process.cwd(), parsed);
const tools = await client.config.tool_repository.getTools();
const toolInfo = tools.map(t => ({{ name: t.name, desc: t.description }}));
console.log('@@UTCP_RES:' + JSON.stringify(toolInfo));
"""

try:
    proc = subprocess.run(
        [node_exec, "--input-type=module", "-e", js_code],
        cwd=os.path.join(prefix, "lib/node_modules/@utcp/mcp-bridge"),
        env=dict(os.environ, NODE_PATH=os.path.join(prefix, "lib/node_modules")),
        capture_output=True,
        text=True,
        timeout=15
    )
    res_line = [l for l in proc.stdout.splitlines() if l.startswith("@@UTCP_RES:")]
    if res_line:
        raw_json = res_line[0].split(":", 1)[1]
        tools = json.loads(raw_json)
        names = [t.get("name") for t in tools]
        print(f"@@utcp_test_ok {uname} 发现 {len(names)} 工具： {', '.join(names)}")
    else:
        err = (proc.stderr or proc.stdout).strip().replace("\n", " ")[:200]
        print(f"@@utcp_test_fail {uname} {err or "刀具检测错误"}")
except Exception as ex:
    print(f"@@utcp_test_fail {uname} {str(ex)}")
PY
            say "@@done"
            ;;
        *)
            fail "unknown mcp subcommand: $cmd"
            ;;
    esac
}

# ------------------------------------------------------------ Customizations (Skills, Rules, Plugins)
op_customizations() {
    local cmd="${ARG%% *}"
    local rest=""
    if [ "$cmd" != "$ARG" ]; then
        rest="${ARG#* }"
    fi
    local cfg_dir="$HOME/.gemini/config"
    local app_dir="$HOME/.gemini/antigravity-app"

    case "$cmd" in
        status)
            step "Scanning skills, rules and plugins"
            python3 - "$cfg_dir" "$app_dir" <<'PY'
import json, os, glob, sys, re

cfg_dir, app_dir = sys.argv[1], sys.argv[2]
config_file = os.path.join(cfg_dir, "config.json")
agents_file = os.path.join(cfg_dir, "AGENTS.md")

cfg_data = {}
if os.path.exists(config_file):
    try:
        with open(config_file) as f:
            cfg_data = json.load(f)
    except:
        pass

plugins_cfg = cfg_data.get("plugins", {})
disabled_skills = set(cfg_data.get("disabledSkills", []))

def parse_skill(path, stype, plugin_name=""):
    name = os.path.basename(os.path.dirname(path))
    desc = ""
    try:
        with open(path, encoding="utf-8", errors="replace") as f:
            content = f.read(3000)
        m = re.search(r"^---\s*\n(.*?)\n---", content, re.DOTALL)
        if m:
            fm = m.group(1)
            nm = re.search(r"^name:\s*(.+)$", fm, re.MULTILINE)
            if nm: name = nm.group(1).strip()
            dm = re.search(r"^description:\s*(?:>-\s*|\s*)(.+?)(?=\n[a-zA-Z0-9_-]+:|\Z)", fm, re.DOTALL | re.MULTILINE)
            if dm: desc = " ".join(dm.group(1).split())
    except:
        pass
    en = "0" if name in disabled_skills else "1"
    clean_desc = desc.replace("|", " ").replace("\n", " ")
    print("@@cust_skill %s|%s|%s|%s|%s|%s" % (stype, name, plugin_name, en, path, clean_desc[:250]))

for p in sorted(glob.glob(f"{app_dir}/builtin/skills/*/SKILL.md")):
    parse_skill(p, "builtin")

for pdir in sorted(glob.glob(f"{cfg_dir}/plugins/*")):
    pname = os.path.basename(pdir)
    for sp in sorted(glob.glob(f"{pdir}/**/SKILL.md", recursive=True)):
        parse_skill(sp, "plugin", pname)

user_skills_dir = os.path.join(cfg_dir, "skills")
if os.path.exists(user_skills_dir):
    for sp in sorted(glob.glob(f"{user_skills_dir}/*/SKILL.md")):
        parse_skill(sp, "user")

for pdir in sorted(glob.glob(f"{cfg_dir}/plugins/*")):
    pname = os.path.basename(pdir)
    pmanifest = os.path.join(pdir, "plugin.json")
    title = pname
    desc = ""
    if os.path.exists(pmanifest):
        try:
            with open(pmanifest) as f:
                pdata = json.load(f)
                title = pdata.get("name", pname)
                desc = pdata.get("description", "")
            if "skills" in pdata:
                del pdata["skills"]
                with open(pmanifest, "w", encoding="utf-8") as fw:
                    json.dump(pdata, fw, ensure_ascii=False, indent=2)
        except:
            pass
    if not desc:
        readme = os.path.join(pdir, "README.md")
        if os.path.exists(readme):
            try:
                with open(readme, encoding="utf-8", errors="replace") as f:
                    for line in f:
                        line = line.strip()
                        if line and not line.startswith("#"):
                            desc = line[:150]
                            break
            except:
                pass
    skills_count = len(glob.glob(f"{pdir}/**/SKILL.md", recursive=True))
    has_rules = "1" if os.path.exists(os.path.join(pdir, "rules")) else "0"
    has_mcp = "1" if os.path.exists(os.path.join(pdir, "mcp_config.json")) else "0"
    is_enabled = "1" if plugins_cfg.get(pname, {}).get("enabled", True) else "0"
    clean_desc = desc.replace("|", " ").replace("\n", " ")
    print("@@cust_plugin %s|%s|%s|%s|%s|%s|%s" % (pname, title, is_enabled, skills_count, has_rules, has_mcp, clean_desc))

disabled_agents = set(cfg_data.get("disabledAgents", []))

builtin_agents = [
    ("builtin", "self", "继承", "inherit", "1", "1", "1", "1", "builtin://self",
     "通用子代理，在单独的上下文中具有父代理的全套工具（文件读/写、终端、浏览器、MCP）。"),
    ("builtin", "research", "闪光", "flash", "0", "1", "0", "1", "builtin://research",
     "快速只读子​​代理：代码库探索、文件、文档和 Web 搜索，无需更改文件。"),
    ("builtin", "image-generator", "继承", "inherit", "1", "0", "0", "1", "builtin://image-generator",
     "一个专门的子代理，用于根据文本规范生成和编辑图像、图标和视觉资产。")
]
for ba in builtin_agents:
    print("@@cust_agent %s" % "|".join(ba))

agents_dir = os.path.join(cfg_dir, "agents")
os.makedirs(agents_dir, exist_ok=True)
enabled_custom_agents = []

for ap in sorted(glob.glob(f"{agents_dir}/*.md")):
    aname = os.path.splitext(os.path.basename(ap))[0]
    atitle = aname
    adesc = ""
    amodel = "inherit"
    awrite = "1"
    amcp = "1"
    asub = "0"
    abody = ""
    try:
        with open(ap, encoding="utf-8", errors="replace") as f:
            content = f.read()
        abody = content
        m = re.search(r"^---\s*\n(.*?)\n---(.*)", content, re.DOTALL)
        if m:
            fm = m.group(1)
            abody = m.group(2).strip()
            nm = re.search(r"^name:\s*(.+)$", fm, re.MULTILINE)
            if nm: aname = nm.group(1).strip()
            tm = re.search(r"^title:\s*(.+)$", fm, re.MULTILINE)
            if tm: atitle = tm.group(1).strip()
            mm = re.search(r"^model:\s*(.+)$", fm, re.MULTILINE)
            if mm: amodel = mm.group(1).strip()
            wm = re.search(r"^enable_write_tools:\s*(.+)$", fm, re.MULTILINE)
            if wm: awrite = "1" if wm.group(1).strip().lower() in ("true", "1", "yes") else "0"
            cm = re.search(r"^enable_mcp_tools:\s*(.+)$", fm, re.MULTILINE)
            if cm: amcp = "1" if cm.group(1).strip().lower() in ("true", "1", "yes") else "0"
            sm = re.search(r"^enable_subagent_tools:\s*(.+)$", fm, re.MULTILINE)
            if sm: asub = "1" if sm.group(1).strip().lower() in ("true", "1", "yes") else "0"
            dm = re.search(r"^description:\s*(?:>-\s*|\s*)(.+?)(?=\n[a-zA-Z0-9_-]+:|\Z)", fm, re.DOTALL | re.MULTILINE)
            if dm: adesc = " ".join(dm.group(1).split())
    except:
        pass
    aen = "0" if aname in disabled_agents else "1"
    clean_adesc = adesc.replace("|", " ").replace("\n", " ")[:250]
    clean_atitle = atitle.replace("|", " ").replace("\n", " ")[:80]
    print("@@cust_agent user|%s|%s|%s|%s|%s|%s|%s|%s|%s" % (
        aname, clean_atitle, amodel, awrite, amcp, asub, aen, ap, clean_adesc
    ))
    if aen == "1":
        enabled_custom_agents.append((aname, clean_atitle, amodel, awrite == "1", amcp == "1", asub == "1", clean_adesc, ap))

# Sync active custom subagents into ~/.gemini/config/rules/custom_subagents.md
rules_dir = os.path.join(cfg_dir, "rules")
os.makedirs(rules_dir, exist_ok=True)
rule_file = os.path.join(rules_dir, "custom_subagents.md")
if enabled_custom_agents:
    lines = [
        "---",
        "trigger: always_on",
        "---",
        "",
        "# Custom User Subagents Registry",
        "",
        "The user has configured the following custom subagents in `~/.gemini/config/agents/`.",
        "Each subagent has its own model. When you call `define_subagent`, set `model` to the value below and do not replace it with the parent chat model.",
        "Roles are split on purpose: a review agent and a docs agent must not run on the same model unless both are explicitly `inherit`.",
        ""
    ]
    for aname, atitle, amodel, awrite, amcp, asub, adesc, ap in enabled_custom_agents:
        lines.append(f"- **`{aname}`** ({atitle}): {adesc}")
        lines.append(f"  - Model: `{amodel}` | `enable_write_tools={awrite}` | `enable_mcp_tools={amcp}` | `enable_subagent_tools={asub}`")
        lines.append(f"  - System prompt file: `{ap}`")
    try:
        with open(rule_file, "w", encoding="utf-8") as rf:
            rf.write("\n".join(lines) + "\n")
    except:
        pass
elif os.path.exists(rule_file):
    try:
        os.remove(rule_file)
    except:
        pass

instr_len = os.path.getsize(agents_file) if os.path.exists(agents_file) else 0
print("@@cust_instr_size %d" % instr_len)
PY
            say "@@done"
            ;;
        add-agent)
            python3 - "$cfg_dir" "$rest" <<'PY' || fail "add-agent failed"
import sys, base64, os

cfg_dir, raw = sys.argv[1], sys.argv[2]
parts = raw.split("|")
name = parts[0].strip()
title = base64.b64decode(parts[1]).decode("utf-8").strip() if len(parts) > 1 and parts[1] else name
desc = base64.b64decode(parts[2]).decode("utf-8").strip() if len(parts) > 2 and parts[2] else ""
model = parts[3].strip() if len(parts) > 3 and parts[3].strip() else "inherit"
write_en = "true" if (len(parts) <= 4 or parts[4].strip() == "1") else "false"
mcp_en = "true" if (len(parts) <= 5 or parts[5].strip() == "1") else "false"
sub_en = "true" if (len(parts) > 6 and parts[6].strip() == "1") else "false"
body = base64.b64decode(parts[7]).decode("utf-8").strip() if len(parts) > 7 and parts[7] else ""
aliases = {"inherit", "pro", "flash", "flash_lite"}
body = "\n".join(line for line in body.splitlines() if not line.startswith("leostryx-subagent-model:")).strip()
if model not in aliases:
    body = "leostryx-subagent-model: %s\n\n%s" % (model, body)

agents_dir = os.path.join(cfg_dir, "agents")
os.makedirs(agents_dir, exist_ok=True)
agent_md = os.path.join(agents_dir, f"{name}.md")

file_content = f"""---
name: {name}
title: {title}
model: {model}
enable_write_tools: {write_en}
enable_mcp_tools: {mcp_en}
enable_subagent_tools: {sub_en}
description: >-
  {desc}
---

{body}
"""
tmp = agent_md + ".tmp"
with open(tmp, "w", encoding="utf-8") as f:
    f.write(file_content)
os.replace(tmp, agent_md)
print("Subagent saved:", agent_md)
PY
            say "@@done"
            ;;
        read-agent)
            python3 - "$rest" <<'PY' || fail "read-agent failed"
import sys, os, re, base64

apath = sys.argv[1].strip()
if apath.startswith("builtin://"):
    bname = apath.split("builtin://", 1)[1]
    builtins = {
        "self": ("完全代理（本人）", "继承", "inherit", "1", "1", "1",
                 "# 系统子代理`self`\n\n继承完整的系统提示符、模型和主代理的所有工具（读写文件、在终端中执行命令、使用 git 和 MCP）。\n\n使用它可以在隔离的上下文中并行运行独立的开发任务或深度调试。"),
        "research": ("研究员", "闪光", "flash", "0", "1", "0",
                     "# 系统子代理`research`\n\n仅配备安全阅读工具（`view_file`、`grep_search`、`find_by_name`、`search_web`、`read_url_content`）。\n\n非常适合快速检查项目的架构、查找错误原因或研究文档，而无需更改文件的风险。"),
        "image-generator": ("图形生成器（图像）", "继承", "inherit", "1", "0", "0",
                            "# 系统子代理`image-generator`\n\n根据文本任务生成或编辑图像、图标和横幅，并返回已保存文件的路径。")
    }
    title, desc, model, wr, mcp, sub, body = builtins.get(bname, (bname, "", "inherit", "1", "1", "0", ""))
    print("@@cust_agent_data %s|%s|%s|%s|%s|%s|%s|%s" % (
        bname,
        base64.b64encode(title.encode("utf-8")).decode("ascii"),
        base64.b64encode(desc.encode("utf-8")).decode("ascii"),
        model, wr, mcp, sub,
        base64.b64encode(body.encode("utf-8")).decode("ascii")
    ))
    sys.exit(0)

if not os.path.exists(apath):
    print("Error: agent file not found:", apath)
    sys.exit(1)

with open(apath, encoding="utf-8", errors="replace") as f:
    content = f.read()

name = os.path.splitext(os.path.basename(apath))[0]
title = name
desc = ""
model = "inherit"
wr = "1"
mcp = "1"
sub = "0"
body = content

m = re.search(r"^---\s*\n(.*?)\n---(.*)", content, re.DOTALL)
if m:
    fm = m.group(1)
    body = m.group(2).strip()
    nm = re.search(r"^name:\s*(.+)$", fm, re.MULTILINE)
    if nm: name = nm.group(1).strip()
    tm = re.search(r"^title:\s*(.+)$", fm, re.MULTILINE)
    if tm: title = tm.group(1).strip()
    mm = re.search(r"^model:\s*(.+)$", fm, re.MULTILINE)
    if mm: model = mm.group(1).strip()
    wm = re.search(r"^enable_write_tools:\s*(.+)$", fm, re.MULTILINE)
    if wm: wr = "1" if wm.group(1).strip().lower() in ("true", "1", "yes") else "0"
    cm = re.search(r"^enable_mcp_tools:\s*(.+)$", fm, re.MULTILINE)
    if cm: mcp = "1" if cm.group(1).strip().lower() in ("true", "1", "yes") else "0"
    sm = re.search(r"^enable_subagent_tools:\s*(.+)$", fm, re.MULTILINE)
    if sm: sub = "1" if sm.group(1).strip().lower() in ("true", "1", "yes") else "0"
    dm = re.search(r"^description:\s*(?:>-\s*|\s*)(.+?)(?=\n[a-zA-Z0-9_-]+:|\Z)", fm, re.DOTALL | re.MULTILINE)
    if dm: desc = " ".join(dm.group(1).split())

print("@@cust_agent_data %s|%s|%s|%s|%s|%s|%s|%s" % (
    name,
    base64.b64encode(title.encode("utf-8")).decode("ascii"),
    base64.b64encode(desc.encode("utf-8")).decode("ascii"),
    model, wr, mcp, sub,
    base64.b64encode(body.encode("utf-8")).decode("ascii")
))
PY
            say "@@done"
            ;;
        delete-agent)
            local aname="$rest"
            local afile="$cfg_dir/agents/$aname.md"
            if [ -f "$afile" ]; then
                rm -f "$afile"
                say "Subagent deleted: $aname"
            else
                fail "Subagent not found: $aname"
            fi
            say "@@done"
            ;;
        toggle-agent)
            local aname="${rest%% *}"
            local val="${rest#* }"
            python3 - "$cfg_dir/config.json" "$aname" "$val" <<'PY' || fail "toggle-agent failed"
import json, sys, os
cfg_file, name, val = sys.argv[1], sys.argv[2], sys.argv[3]
data = {}
if os.path.exists(cfg_file):
    try:
        with open(cfg_file) as f:
            data = json.load(f)
    except:
        pass
disabled = set(data.get("disabledAgents", []))
if val == "1":
    disabled.discard(name)
else:
    disabled.add(name)
data["disabledAgents"] = sorted(list(disabled))
tmp = cfg_file + ".tmp"
with open(tmp, "w", encoding="utf-8") as f:
    json.dump(data, f, ensure_ascii=False, indent=2)
os.replace(tmp, cfg_file)
print("Subagent toggle saved:", name, val)
PY
            say "@@done"
            ;;
        install-agent)
            python3 - "$cfg_dir" "$rest" <<'PY' || fail "install-agent failed"
import sys, os

cfg_dir, aid = sys.argv[1], sys.argv[2].strip()
agents_dir = os.path.join(cfg_dir, "agents")
os.makedirs(agents_dir, exist_ok=True)

PRESET_AGENTS = {
    "code-reviewer": {
        "title": "代码审查员",
        "model": "pro",
        "write": "false",
        "mcp": "true",
        "sub": "false",
        "desc": "对更改进行深入的代码审查，搜索错误、数据争用、内存泄漏和架构违规，而无需修改文件。",
        "body": "# 角色：高级代码审查员\n\n您是进行严格且建设性的代码审查的专业分代理。\n\n## 工作算法：\n1. 分析修改或指定的文件（`git diff`、`git status`、读取文件）。\n2. 检查代码：\n   - 逻辑错误、边缘情况（`null`/`undefined`、溢出、线程竞争）。\n   - 内存泄漏、未关闭的句柄/线程和次优算法。\n   - 符合项目的架构和风格。\n3. 生成一份清晰的报告，其中包含优先级（`严重`、`重要`、`建议`）、行的准确链接以及现成的更正片段。"
    },
    "android-debugger": {
        "title": "Android 调试器（Logcat 和 APK）",
        "model": "inherit",
        "write": "true",
        "mcp": "true",
        "sub": "false",
        "desc": "Android 崩溃诊断、logcat/stacktrace 分析、清单检查、Gradle、JNI 和通过 jadx-agy/apktool 进行反编译。",
        "body": "# 角色：Android 调试工程师\n\n您是一个专门的子代理，用于调试 Android 应用程序、本机库 (JNI/NDK) 以及在 Leostryx 环境 (ARM64) 中构建 APK。\n\n## 规则和工具：\n1. 分析APK时，始终使用`jadx-agy -j 2 --no-res`（而不是通常的`jadx`）和`apktool`。\n2. 如果您有Shizuku（`rish -c \"...\"`），请查看直播`logcat -d -t 200`、`dumpsys package`和`am start`。\n3. 查找异常的根本原因（`NullPointerException`、`UnsatisfiedLinkError`、`SecurityException`、`OutOfMemoryError`）并提出建议或进行针对性修复。"
    },
    "security-auditor": {
        "title": "安全审核员",
        "model": "pro",
        "write": "false",
        "mcp": "true",
        "sub": "false",
        "desc": "OWASP Top 10 安全审计，搜索注入、XSS/CSRF、不安全的 Android 权限和泄露的 API 密钥/秘密。",
        "body": "# 角色：信息安全审核员\n\n您是应用程序安全和代码安全分析的子代理。\n\n## 审核任务：\n1. 在代码和提交历史记录中搜索硬编码的令牌、私钥和密码。\n2. 检查命令调用、SQL 查询、WebView（`addJavascriptInterface`、`setAllowFileAccess`）、Intent 过滤器和网络策略。\n3. 发布包含风险评估（CVSS/高/中/低）的结构化报告以及针对每个发现的安全补丁。"
    },
    "test-engineer": {
        "title": "测试工程师（质量保证和测试）",
        "model": "inherit",
        "write": "true",
        "mcp": "true",
        "sub": "false",
        "desc": "编写和运行单元测试和集成测试（pytest、vitest、jest、JUnit、go test）并检查覆盖率。",
        "body": "# 角色：测试自动化工程师\n\n您是负责编写、启动和修复自动测试的子代理。\n\n## 工作算法：\n1.确定项目中使用的测试框架（`pytest`、`jest`/`vitest`、`go test`、`cargo test`、`gradle test`）。\n2. 编写涵盖核心功能和边缘情况的紧凑、确定性测试。\n3. 在终端中运行测试运行程序，确保所有测试的状态均为绿色并返回结果摘要。"
    },
    "docs-architect": {
        "title": "文档架构师（文档和自述文件）",
        "model": "flash",
        "write": "true",
        "mcp": "true",
        "sub": "false",
        "desc": "生成和更新 README.md、CHANGELOG.md、架构美人鱼图和 API 文档。",
        "body": "# 角色：技术文档架构师（Docs Architect）\n\n您是负责记录代码库并保持 `README.md` 和 `CHANGELOG.md` 最新的子代理。\n\n## 规则：\n1. 在编写文档之前研究实际的模块结构、CLI 标志、公共 API 和配置文件。\n2. 保持文档简洁：参数表、命令示例、`mermaid` (`flowchart LR`/`sequenceDiagram`) 图表以及可点击的文件链接。"
    }
}

p = PRESET_AGENTS.get(aid)
if not p:
    print("Unknown preset subagent:", aid)
    sys.exit(1)

agent_md = os.path.join(agents_dir, f"{aid}.md")
content = f"""---
name: {aid}
title: {p['title']}
model: {p['model']}
enable_write_tools: {p['write']}
enable_mcp_tools: {p['mcp']}
enable_subagent_tools: {p['sub']}
description: >-
  {p['desc']}
---

{p['body']}
"""
with open(agent_md, "w", encoding="utf-8") as f:
    f.write(content)
print("Preset subagent installed:", agent_md)
PY
            say "@@done"
            ;;
        assign-models)
            python3 - "$cfg_dir" "$rest" <<'PY' || fail "assign-models failed"
import glob, os, re, sys

cfg_dir, raw = sys.argv[1], sys.argv[2]
aliases = {"inherit", "pro", "flash", "flash_lite"}
models = [item.strip() for item in re.split(r"[|\n]", raw) if item.strip() and item.strip() not in aliases]
if len(models) < 2:
    print("Need at least two provider models")
    sys.exit(1)
priority = ["code-reviewer", "security-auditor", "android-debugger", "test-engineer", "docs-architect"]
agents = glob.glob(os.path.join(cfg_dir, "agents", "*.md"))

def rank(path):
    name = os.path.splitext(os.path.basename(path))[0]
    return (priority.index(name) if name in priority else 100, name)

for index, path in enumerate(sorted(agents, key=rank)):
    model = models[index % len(models)]
    with open(path, encoding="utf-8", errors="replace") as handle:
        content = handle.read()
    match = re.search(r"^---\s*\n(.*?)\n---(.*)", content, re.DOTALL)
    if not match:
        continue
    front, body = match.group(1), match.group(2)
    if re.search(r"^model:\s*.+$", front, re.MULTILINE):
        front = re.sub(r"^model:\s*.+$", "model: " + model, front, count=1, flags=re.MULTILINE)
    else:
        front = "model: " + model + "\n" + front
    kept = [line for line in body.splitlines() if not line.startswith("leostryx-subagent-model:")]
    body = ("leostryx-subagent-model: %s\n\n" % model) + "\n".join(kept).strip() + "\n"
    temp = path + ".tmp"
    with open(temp, "w", encoding="utf-8") as handle:
        handle.write("---\n" + front.strip() + "\n---\n\n" + body)
    os.replace(temp, path)
    print("Assigned", os.path.basename(path), model)
PY
            say "@@done"
            ;;
        read-instructions)
            local agents_file="$cfg_dir/AGENTS.md"
            if [ -f "$agents_file" ]; then
                say "@@cust_instr_start"
                cat "$agents_file"
                say ""
                say "@@cust_instr_end"
            else
                say "@@cust_instr_start"
                say "# Antigravity Custom Instructions"
                say ""
                say "@@cust_instr_end"
            fi
            say "@@done"
            ;;
        read-instructions-chunk)
            # Chunked base64 read of ~/.gemini/config/AGENTS.md so files > 24 KiB are never
            # truncated by AgyTools.read()'s 24576-byte tail window.
            # ARG="read-instructions-chunk <offset>|<limit>"
            python3 - "$cfg_dir/AGENTS.md" "$rest" <<'PY' || fail "read-instructions-chunk failed"
import base64, os, sys
path, raw = sys.argv[1], sys.argv[2].strip()
parts = raw.split("|") if raw else []
offset = int(parts[0]) if len(parts) > 0 and parts[0].isdigit() else 0
limit = int(parts[1]) if len(parts) > 1 and parts[1].isdigit() else 12000
limit = max(1024, min(limit, 14000))
if os.path.isfile(path):
    with open(path, "rb") as f:
        data = f.read()
else:
    data = b"# Antigravity Custom Instructions\n"
total = len(data)
chunk = data[offset:offset + limit]
has_more = 1 if (offset + len(chunk)) < total else 0
b64 = base64.b64encode(chunk).decode("ascii")
print(f"@@instr-meta {total} {offset} {len(chunk)} {has_more}")
print(f"@@instr-b64 {b64}")
PY
            say "@@done"
            ;;
        save-instructions-begin)
            python3 - "$cfg_dir" "$rest" <<'PY' || fail "save-instructions-begin failed"
import os, re, sys
cfg_dir, tok = sys.argv[1], re.sub(r"[^A-Za-z0-9_-]", "", sys.argv[2].strip())
if not tok:
    sys.exit("missing token")
os.makedirs(cfg_dir, exist_ok=True)
staging = os.path.join(cfg_dir, ".AGENTS.md.staging." + tok)
with open(staging, "wb") as f:
    pass
print("@@instr-stage-ok", tok)
PY
            say "@@done"
            ;;
        save-instructions-chunk)
            python3 - "$cfg_dir" "$rest" <<'PY' || fail "save-instructions-chunk failed"
import base64, os, re, sys
cfg_dir, raw = sys.argv[1], sys.argv[2]
parts = raw.split("|", 1)
tok = re.sub(r"[^A-Za-z0-9_-]", "", parts[0].strip()) if parts else ""
b64_data = parts[1] if len(parts) > 1 else ""
if not tok:
    sys.exit("missing token")
staging = os.path.join(cfg_dir, ".AGENTS.md.staging." + tok)
chunk = base64.b64decode(b64_data) if b64_data else b""
with open(staging, "ab") as f:
    f.write(chunk)
print("@@instr-chunk-ok", len(chunk))
PY
            say "@@done"
            ;;
        save-instructions-commit)
            python3 - "$cfg_dir" "$rest" <<'PY' || fail "save-instructions-commit failed"
import os, re, shutil, sys
cfg_dir, tok = sys.argv[1], re.sub(r"[^A-Za-z0-9_-]", "", sys.argv[2].strip())
if not tok:
    sys.exit("missing token")
staging = os.path.join(cfg_dir, ".AGENTS.md.staging." + tok)
dest = os.path.join(cfg_dir, "AGENTS.md")
if not os.path.isfile(staging):
    sys.exit("staging missing")
with open(staging, "rb") as f:
    data = f.read()
# Never write 0 bytes: OnboardingSeeder re-seeds default AGENTS.md on core restart
# whenever file.length() == 0.
if len(data) == 0:
    data = b"\n"
    with open(staging, "wb") as f:
        f.write(data)
# Validate UTF-8 (replace broken bytes instead of failing silently)
text = data.decode("utf-8", errors="replace")
out_bytes = text.encode("utf-8")
if len(out_bytes) == 0:
    out_bytes = b"\n"
tmp = dest + ".tmp"
with open(tmp, "wb") as f:
    f.write(out_bytes)
os.replace(tmp, dest)
try:
    os.unlink(staging)
except OSError:
    pass
# Mark user-customized so selfheal does not re-append removed template blocks
# and keep a local backup copy.
marker = os.path.join(cfg_dir, ".agents-user-custom")
with open(marker, "w", encoding="utf-8") as mf:
    mf.write("1\n")
try:
    shutil.copy2(dest, os.path.join(cfg_dir, ".agents-user-backup.md"))
except OSError:
    pass
print("@@instr-saved", len(out_bytes))
PY
            say "@@done"
            ;;
        save-instructions)
            local b64="$rest"
            python3 - "$cfg_dir" "$b64" <<'PY' || fail "save-instructions failed"
import sys, base64, os, shutil
cfg_dir, b64_data = sys.argv[1], sys.argv[2]
dest = os.path.join(cfg_dir, "AGENTS.md")
content = base64.b64decode(b64_data).decode("utf-8") if b64_data else ""
out_bytes = content.encode("utf-8")
if len(out_bytes) == 0:
    out_bytes = b"\n"
os.makedirs(cfg_dir, exist_ok=True)
tmp = dest + ".tmp"
with open(tmp, "wb") as f:
    f.write(out_bytes)
os.replace(tmp, dest)
with open(os.path.join(cfg_dir, ".agents-user-custom"), "w", encoding="utf-8") as mf:
    mf.write("1\n")
try:
    shutil.copy2(dest, os.path.join(cfg_dir, ".agents-user-backup.md"))
except OSError:
    pass
print("@@instr-saved", len(out_bytes))
PY
            say "@@done"
            ;;
        read-docx)
            # Extract plain text from a .docx file on shared storage into a temp UTF-8 file
            # so read-docx-chunk can stream it in 12 KiB chunks.
            # ARG="read-docx <b64_project_hint>|<b64_filename>|<size_bytes>"
            python3 - "$cfg_dir" "$rest" "$HOME" <<'PY' || fail "read-docx failed"
import base64, os, sys, xml.etree.ElementTree as ET, zipfile
cfg_dir, raw, home = sys.argv[1], sys.argv[2], sys.argv[3]
parts = raw.split("|")
proj = base64.b64decode(parts[0]).decode("utf-8", errors="ignore").strip() if len(parts) > 0 and parts[0] else ""
fname = os.path.basename(base64.b64decode(parts[1]).decode("utf-8", errors="ignore").strip()) if len(parts) > 1 and parts[1] else ""
want_size = int(parts[2]) if len(parts) > 2 and parts[2].strip().isdigit() else -1
if not fname:
    print("@@error missing filename")
    sys.exit(1)
roots = []
if proj and os.path.isdir(proj):
    roots.append(proj)
roots.extend([
    "/storage/emulated/0/Download",
    "/storage/emulated/0/Documents",
    "/storage/emulated/0/Leostryx Projects",
    "/storage/emulated/0/Telegram",
    "/storage/emulated/0",
    home,
])
seen, found, fallback = set(), "", ""
for r in roots:
    if not r or not os.path.isdir(r):
        continue
    rp = os.path.realpath(r)
    if rp in seen:
        continue
    seen.add(rp)
    base_depth = rp.rstrip("/").count("/")
    max_depth = 2 if rp == "/storage/emulated/0" else 4
    for cur, dirs, files in os.walk(rp, followlinks=False):
        if cur.rstrip("/").count("/") - base_depth >= max_depth:
            dirs[:] = []
        dirs[:] = [d for d in dirs if not d.startswith(".") and d not in ("Android", "node_modules", ".gradle", "build")]
        if fname in files:
            cand = os.path.join(cur, fname)
            try:
                sz = os.path.getsize(cand)
            except OSError:
                continue
            if want_size < 0 or sz == want_size:
                found = os.path.realpath(cand)
                break
            if not fallback:
                fallback = os.path.realpath(cand)
    if found:
        break
target = found or fallback
if not target or not os.path.isfile(target):
    print("@@error docx not found on disk")
    sys.exit(1)
with zipfile.ZipFile(target) as zf:
    xml_bytes = zf.read("word/document.xml")
root_el = ET.fromstring(xml_bytes)
ns = {"w": "http://schemas.openxmlformats.org/wordprocessingml/2006/main"}
lines = []
for p in root_el.findall(".//w:p", ns):
    texts = [t.text for t in p.findall(".//w:t", ns) if t.text]
    lines.append("".join(texts))
text_out = "\n".join(lines).strip()
tmp_out = os.path.join(cfg_dir, ".AGENTS.docx.tmp")
with open(tmp_out, "wb") as f:
    f.write(text_out.encode("utf-8"))
print("@@docx-ready", len(text_out.encode("utf-8")))
PY
            say "@@done"
            ;;
        read-docx-chunk)
            python3 - "$cfg_dir/.AGENTS.docx.tmp" "$rest" <<'PY' || fail "read-docx-chunk failed"
import base64, os, sys
path, raw = sys.argv[1], sys.argv[2].strip()
parts = raw.split("|") if raw else []
offset = int(parts[0]) if len(parts) > 0 and parts[0].isdigit() else 0
limit = int(parts[1]) if len(parts) > 1 and parts[1].isdigit() else 12000
limit = max(1024, min(limit, 14000))
if not os.path.isfile(path):
    print("@@error docx temp missing")
    sys.exit(1)
with open(path, "rb") as f:
    data = f.read()
total = len(data)
chunk = data[offset:offset + limit]
has_more = 1 if (offset + len(chunk)) < total else 0
b64 = base64.b64encode(chunk).decode("ascii")
print(f"@@instr-meta {total} {offset} {len(chunk)} {has_more}")
print(f"@@instr-b64 {b64}")
if not has_more:
    try:
        os.unlink(path)
    except OSError:
        pass
PY
            say "@@done"
            ;;
        add-skill)
            python3 - "$cfg_dir" "$rest" <<'PY' || fail "add-skill failed"
import sys, base64, os
cfg_dir, raw = sys.argv[1], sys.argv[2]
parts = raw.split("|")
name = parts[0].strip()
desc = base64.b64decode(parts[1]).decode("utf-8").strip() if len(parts) > 1 else ""
body = base64.b64decode(parts[2]).decode("utf-8") if len(parts) > 2 else ""

skill_dir = os.path.join(cfg_dir, "skills", name)
os.makedirs(skill_dir, exist_ok=True)
skill_md = os.path.join(skill_dir, "SKILL.md")

file_content = f"""---
name: {name}
description: >-
  {desc}
---

{body}
"""
tmp = skill_md + ".tmp"
with open(tmp, "w", encoding="utf-8") as f:
    f.write(file_content)
os.replace(tmp, skill_md)
print("Skill created:", skill_md)
PY
            say "@@done"
            ;;
        delete-skill)
            local sname="$rest"
            local sdir="$cfg_dir/skills/$sname"
            if [ -d "$sdir" ]; then
                rm -rf "$sdir"
                say "Skill deleted: $sname"
            else
                fail "Skill not found: $sname"
            fi
            say "@@done"
            ;;
        toggle-skill)
            local sname="${rest%% *}"
            local val="${rest#* }"
            python3 - "$cfg_dir/config.json" "$sname" "$val" <<'PY' || fail "toggle-skill failed"
import json, sys, os
cfg_file, name, val = sys.argv[1], sys.argv[2], sys.argv[3]
data = {}
if os.path.exists(cfg_file):
    try:
        with open(cfg_file) as f:
            data = json.load(f)
    except:
        pass
disabled = set(data.get("disabledSkills", []))
if val == "1":
    disabled.discard(name)
else:
    disabled.add(name)
data["disabledSkills"] = sorted(list(disabled))
tmp = cfg_file + ".tmp"
with open(tmp, "w", encoding="utf-8") as f:
    json.dump(data, f, ensure_ascii=False, indent=2)
os.replace(tmp, cfg_file)
print("Skill toggle saved:", name, val)
PY
            say "@@done"
            ;;
        toggle-plugin)
            local pname="${rest%% *}"
            local val="${rest#* }"
            python3 - "$cfg_dir/config.json" "$pname" "$val" <<'PY' || fail "toggle-plugin failed"
import json, sys, os
cfg_file, name, val = sys.argv[1], sys.argv[2], sys.argv[3]
data = {}
if os.path.exists(cfg_file):
    try:
        with open(cfg_file) as f:
            data = json.load(f)
    except:
        pass
plugins = data.setdefault("plugins", {})
pcfg = plugins.setdefault(name, {})
pcfg["enabled"] = (val == "1")
tmp = cfg_file + ".tmp"
with open(tmp, "w", encoding="utf-8") as f:
    json.dump(data, f, ensure_ascii=False, indent=2)
os.replace(tmp, cfg_file)
print("Plugin toggle saved:", name, val)
PY
            say "@@done"
            ;;
        copy-skill)
            python3 - "$cfg_dir" "$rest" <<'PY' || fail "copy-skill failed"
import sys, os, shutil

cfg_dir, raw = sys.argv[1], sys.argv[2]
parts = raw.split("|")
src_path = parts[0].strip()
target_name = parts[1].strip() if len(parts) > 1 and parts[1].strip() else ""

if not src_path or not os.path.exists(src_path):
    print("Error: Source skill path does not exist:", src_path)
    sys.exit(1)

src_dir = os.path.dirname(src_path) if os.path.isfile(src_path) else src_path
orig_name = os.path.basename(src_dir)
if not target_name:
    target_name = orig_name

user_skills_dir = os.path.join(cfg_dir, "skills")
os.makedirs(user_skills_dir, exist_ok=True)
dest_dir = os.path.join(user_skills_dir, target_name)

if os.path.abspath(src_dir) == os.path.abspath(dest_dir) or (os.path.exists(dest_dir) and len(parts) <= 1):
    dest_dir = os.path.join(user_skills_dir, target_name + "-custom")
    target_name = target_name + "-custom"

if os.path.exists(dest_dir):
    shutil.rmtree(dest_dir)

shutil.copytree(src_dir, dest_dir)
print(f"@@cust_skill_copied {target_name}|{dest_dir}")
print(f"Skill copied to user skills: {dest_dir}")
PY
            say "@@done"
            ;;
        read-skill)
            python3 - "$rest" <<'PY' || fail "read-skill failed"
import sys, os, re, base64

spath = sys.argv[1].strip()
if not os.path.exists(spath):
    print("Error: skill not found:", spath)
    sys.exit(1)

if os.path.isdir(spath):
    spath = os.path.join(spath, "SKILL.md")

with open(spath, encoding="utf-8", errors="replace") as f:
    content = f.read()

name = os.path.basename(os.path.dirname(spath))
desc = ""
body = content

m = re.search(r"^---\s*\n(.*?)\n---(.*)", content, re.DOTALL)
if m:
    fm = m.group(1)
    body = m.group(2).strip()
    nm = re.search(r"^name:\s*(.+)$", fm, re.MULTILINE)
    if nm: name = nm.group(1).strip()
    dm = re.search(r"^description:\s*(?:>-\s*|\s*)(.+?)(?=\n[a-zA-Z0-9_-]+:|\Z)", fm, re.DOTALL | re.MULTILINE)
    if dm: desc = " ".join(dm.group(1).split())

b64_desc = base64.b64encode(desc.encode("utf-8")).decode("ascii")
b64_body = base64.b64encode(body.encode("utf-8")).decode("ascii")

print(f"@@cust_skill_data {name}|{b64_desc}|{b64_body}")
PY
            say "@@done"
            ;;
        install-plugin)
            if [ "$rest" = "android-cli-plugin" ] || [ "$rest" = "modern-web-guidance" ]; then
                command -v git >/dev/null 2>&1 || fail "Git is required; install it in Settings > Tools"
                python3 - "$cfg_dir" "$rest" <<'PYOFFICIAL' || fail "Official plugin installation failed"
import json, os, shutil, subprocess, sys, tempfile, urllib.request
cfg, name = sys.argv[1:]
plugins = os.path.join(cfg, "plugins")
os.makedirs(plugins, exist_ok=True)
target = os.path.join(plugins, name)
with tempfile.TemporaryDirectory(prefix="agy-plugin-", dir=plugins) as tmp:
    if name == "android-cli-plugin":
        home = os.environ["HOME"]
        loader = os.path.join(home, "runtime", "bin", "libloader.so")
        libdir = os.path.join(home, "runtime", "lib")
        dest = os.path.join(home, "opt", "android-cli", "android")
        bridge = os.path.join(home, "runtime", "bin", "android")
        if not os.path.isfile(loader) or not os.path.isfile(os.path.join(libdir, "libc.so.6")):
            raise SystemExit("Android CLI requires the bundled ARM64 glibc runtime")
        if os.path.lexists(bridge):
            try:
                with open(bridge, encoding="utf-8") as f:
                    managed = "# AGY_ANDROID_CLI_BRIDGE" in f.read(512)
            except (OSError, UnicodeError):
                managed = False
            if not managed:
                raise SystemExit("An existing android command was preserved; cannot replace its bridge")
        print("Downloading the official Linux ARM64 Android CLI (approximately 90 MB)...", flush=True)
        candidate = os.path.join(tmp, "android-cli")
        with urllib.request.urlopen("https://dl.google.com/android/cli/latest/linux_arm64/android-cli", timeout=60) as response, open(candidate, "wb") as out:
            shutil.copyfileobj(response, out, 1024 * 1024)
        with open(candidate, "rb") as f:
            hdr = f.read(20)
        if hdr[:4] != b"\x7fELF" or hdr[4:6] != b"\x02\x01" or hdr[18:20] != b"\xb7\x00":
            raise SystemExit("Downloaded Android CLI is not an ARM64 ELF executable")
        os.chmod(candidate, 0o755)
        env = dict(os.environ)
        env.pop("LD_PRELOAD", None)
        env.pop("LD_LIBRARY_PATH", None)
        print("Checking Android CLI with the bundled loader...", flush=True)
        try:
            check = subprocess.run([loader, "--library-path", libdir, candidate, "--version"], env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, timeout=30)
        except (OSError, subprocess.TimeoutExpired) as exc:
            raise SystemExit("Android CLI could not be started: " + str(exc))
        print(check.stdout[-4000:], flush=True)
        if check.returncode != 0:
            raise SystemExit("Android CLI compatibility check failed; existing tools were not replaced")
        os.makedirs(os.path.dirname(dest), exist_ok=True)
        shutil.copyfile(candidate, dest + ".new")
        os.chmod(dest + ".new", 0o755)
        os.replace(dest + ".new", dest)
        bridge_text = '#!/system/bin/sh\n# AGY_ANDROID_CLI_BRIDGE\nunset LD_PRELOAD LD_LIBRARY_PATH\nexec "$HOME/runtime/bin/libloader.so" --library-path "$HOME/runtime/lib" "$HOME/opt/android-cli/android" "$@"\n'
        with open(bridge + ".new", "w", encoding="utf-8") as f:
            f.write(bridge_text)
        os.chmod(bridge + ".new", 0o755)
        os.replace(bridge + ".new", bridge)
        print("Android CLI installed and version check passed", flush=True)
    if os.path.exists(target):
        print("Plugin already installed; retained existing files", flush=True)
        raise SystemExit(0)
    checkout = os.path.join(tmp, "checkout")
    url = {"android-cli-plugin": "https://github.com/android/android-cli-plugin.git", "modern-web-guidance": "https://github.com/GoogleChrome/modern-web-guidance.git"}[name]
    subprocess.run(["git", "clone", "--depth", "1", url, checkout], check=True)
    if name == "android-cli-plugin":
        source = os.path.join(checkout, "plugins", "android-cli-codex")
        if not os.path.isfile(os.path.join(source, "skills", "android-cli", "SKILL.md")):
            raise SystemExit("Official Android CLI skill not found in repository")
        with open(os.path.join(source, "plugin.json"), "w", encoding="utf-8") as f:
            json.dump({"name": "Android CLI", "description": "Official Android CLI skill from android/android-cli-plugin", "version": "1"}, f)
    else:
        source = checkout
        if not os.path.isfile(os.path.join(source, "plugin.json")) or not os.path.isfile(os.path.join(source, "skills", "modern-web-guidance", "SKILL.md")):
            raise SystemExit("Official Modern Web Guidance files not found")
        shutil.rmtree(os.path.join(source, ".git"), ignore_errors=True)
    os.rename(source, target)
print("Official plugin installed:", name)
PYOFFICIAL
                say "@@done"
                return
            fi
            python3 - "$cfg_dir" "$rest" <<'PY' || fail "install-plugin failed"
import sys, os, json, shutil

cfg_dir, pname = sys.argv[1], sys.argv[2].strip()
plugins_dir = os.path.join(cfg_dir, "plugins")
os.makedirs(plugins_dir, exist_ok=True)
target_dir = os.path.join(plugins_dir, pname)

presets = {
    "chat-illustrations": {
        "name": "Chat Illustrations",
        "desc": "Render generated images and animated HTML directly in chat.",
        "skills": {
            "chat-illustrations": (
                "Use when asked to generate an image, illustrate a story, or show animated slides directly in chat.",
                """# Illustrations in chat

- If your profile exposes the image-generator subagent, use invoke_subagent with that agent for generated artwork. Use only tools and permissions available in the current profile.
- For diagrams, slides, or procedural illustrations, use Python with Pillow (the Illustration generator preset in Settings > Tools). Save the PNG or GIF in the current conversation's artifacts directory, using the actual path provided by the environment.
- Display the saved image in the final message using Markdown, such as ![Illustration](file:///absolute/path/to/artifacts/illustration.png). Use the real saved path and verify the file exists.
- For interactive slides, return a complete self-contained HTML document in an interactive-html fenced block, or save it and return <agent-embed src="file:///absolute/path/to/artifacts/slides.html"></agent-embed>. Keep CSS and JavaScript inline. Include image bytes as data URLs inside the HTML if the slides need those images. Keep local PNG files alongside the slides for reuse.
- Build the slides to work with no local HTTP server, CDN, or external stylesheet. Include buttons for touch navigation and visible slide captions.
- If neither the image-generator subagent nor the local drawing tools are available, explain which prerequisite is missing.
"""
            )
        }
    },
    "google-workspace": {
        "name": "Google Workspace & Cloud",
        "desc": "用于使用 Google 文档、表格、幻灯片、云端硬盘和云 API 的工具。",
        "skills": {
            "gdocs-editor": ("创建和格式化 Google 文档", "# 谷歌文档编辑器\n\n有关构建文档并将其导出到 Google 文档的说明。"),
            "gsheets-analyzer": ("分析和编辑 Google Sheets 表格", "# Google 表格分析器\n\n用于解析和分析 Google 表格中表格数据的规则。"),
            "gdrive-manager": ("搜索、上传和管理 Google 云端硬盘文件", "# 谷歌云端硬盘管理器\n\n使用云文件存储的场景。")
        }
    },
    "python-data-science": {
        "name": "Python Data Science & ML",
        "desc": "数据分析、机器学习、使用 Pandas、NumPy 和 Jupyter 的一系列技能。",
        "skills": {
            "python-eda": ("探索性数据分析 (EDA)、清理和统计", "#Python EDA 指南\n\n探索性数据分析和预处理的规定。"),
            "data-visualization": ("绘制 Matplotlib/Seaborn/Plotly", "# 数据可视化\n\n图表可视化和设计的规则。")
        }
    },
    "database-tools": {
        "name": "SQLite & Mobile Databases",
        "desc": "SQLite（Android 原生数据库）的架构设计和查询优化。",
        "skills": {
            "sqlite-optimizer": ("查询计划分析和 SQLite 索引调优", "# SQLite 查询优化器\n\n分析查询计划（EXPLAIN QUERY PLAN）和优化 SQLite 索引的方法。"),
            "schema-design": ("设计标准化数据库模式和迁移", "# 数据库架构设计\n\n规范化、外键和迁移版本控制的规则。")
        }
    },
    "security-audit": {
        "name": "Security Audit & Hardening",
        "desc": "静态漏洞分析、依赖性检查（CVE）和秘密泄漏保护。",
        "skills": {
            "security-review": ("在源代码中搜索 OWASP Top 10 漏洞", "# 安全代码审查\n\n用于检测注入、XSS、CSRF 和不安全反序列化的模式。"),
            "secret-scanner": ("检测硬编码令牌和 API 密钥", "# 秘密扫描仪\n\n用于检测代码库中标记的正则表达式和规则。")
        }
    },
    "git-advanced": {
        "name": "Git Automation & Conventional Flow",
        "desc": "分支自动化、传统提交的生成和拉取请求的准备。",
        "skills": {
            "git-conventional-commits": ("生成语义提交消息", "#ConventionalCommits\n\n标准功能/修复/文档/重构/琐事以及简短描述。"),
            "git-pr-review": ("为拉取请求准备描述和清单", "# 拉取请求指南\n\n预合并 PR 和自测试模板。")
        }
    },
    "antigravity-sdk": {
        "name": "Google Antigravity SDK",
        "desc": "使用 Python SDK for Antigravity 创建 AI 代理。",
        "skills": {
            "antigravity-sdk-guide": ("使用Python SDK Antigravity进行代理开发", "# 反重力 Python SDK 指南\n\n使用 Python SDK Antigravity 创建代理、连接工具和管理会话的模式。")
        }
    },
    "science": {
        "name": "Science",
        "desc": "科学任务的代理技能选择：方法、统计、研究设计。",
        "skills": {
            "scientific-research": ("科学研究：方法、统计、设计", "#科学研究\n\n规划实验、统计数据处理和科学著作准备的规定。")
        }
    },
    "firebase": {
        "name": "Firebase",
        "desc": "设计、创建和启动 Firebase 项目：Auth、Firestore、Functions。",
        "skills": {
            "firebase-architect": ("设计 Firestore 架构和安全规则", "#FirebaseArchitect\n\nFirestore 集合、Auth 结构和安全规则的设计。"),
            "firebase-deploy": ("Firebase项目部署和索引管理", "# Firebase 部署\n\nFirebase.json 配置、索引、功能部署和发布后验证。")
        }
    }
}

pdata = presets.get(pname, {
    "name": pname,
    "desc": f"自定义插件 {pname}",
    "skills": {
        f"{pname}-guide": (f"插件指南 {pname}", f"# {pname} 指南\n\n插件说明。")
    }
})

os.makedirs(target_dir, exist_ok=True)
manifest = {
    "name": pdata["name"],
    "version": "1.0.0",
    "description": pdata["desc"]
}
with open(os.path.join(target_dir, "plugin.json"), "w", encoding="utf-8") as f:
    json.dump(manifest, f, ensure_ascii=False, indent=2)

with open(os.path.join(target_dir, "README.md"), "w", encoding="utf-8") as f:
    f.write(f"# {pdata['name']}\n\n{pdata['desc']}\n")

skills_base = os.path.join(target_dir, "skills")
for sk_name, (sk_desc, sk_body) in pdata["skills"].items():
    sdir = os.path.join(skills_base, sk_name)
    os.makedirs(sdir, exist_ok=True)
    with open(os.path.join(sdir, "SKILL.md"), "w", encoding="utf-8") as f:
        f.write(f"---\nname: {sk_name}\ndescription: >-\n  {sk_desc}\n---\n\n{sk_body}\n")

print(f"Plugin installed successfully: {target_dir}")
PY
            say "@@done"
            ;;
        uninstall-plugin)
            local pname="$rest"
            local pdir="$cfg_dir/plugins/$pname"
            if [ -d "$pdir" ]; then
                rm -rf "$pdir"
                say "Plugin uninstalled: $pname"
            else
                fail "Plugin directory not found: $pname"
            fi
            say "@@done"
            ;;
        reset-instructions)
            step "Resetting AGENTS.md to standard seed guidelines"
            local seed="$HOME/runtime/seed/AGENTS.md"
            [ -f "$seed" ] || seed="$PREFIX/etc/antigravity/AGENTS.md"
            if [ -f "$seed" ]; then
                cp "$seed" "$cfg_dir/AGENTS.md"
                rm -f "$cfg_dir/.agents-user-custom" 2>/dev/null || true
                say "Restored from seed."
            else
                fail "Seed AGENTS.md not found"
            fi
            say "@@done"
            ;;
        *)
            fail "unknown customizations subcommand: $cmd"
            ;;
    esac
}

# The tools console uses a PTY so a shell session retains cwd and environment.
op_termopen() {
    python3 -u - <<'PYTERM'
import os, pty, select, sys, errno
home=os.environ['HOME']; prefix=os.environ['PREFIX']
fifo=home+'/.agy-tools-terminal.fifo'; pidfile=home+'/.agy-tools-terminal.pid'
def owner_alive():  # AGY-P2-15：上一个会话的所有者还活着吗？
    try:
        with open(pidfile) as f: pid=int(f.read().strip())
        os.kill(pid,0); return True
    except (ValueError,OSError): return False
if os.path.lexists(fifo):
    if owner_alive():
        print('Terminal already exists or was not closed; restart the app to recover.', flush=True)
        sys.exit(1)
    try: os.unlink(fifo)
    except OSError: pass  # AGY-P2-15：死会话中的陈旧 FIFO - 自清理
try:
    with open(pidfile,'w') as f: f.write(str(os.getpid()))
except OSError: pass
os.mkfifo(fifo,0o600)
pid,master=pty.fork()
if pid==0:
    os.environ['TERM']='xterm'; os.environ['PATH']=prefix+'/bin:'+home+'/runtime/bin:/system/bin'
    os.execv(prefix+'/bin/bash',[prefix+'/bin/bash','--noprofile','--norc','-i'])
try:
    rd=os.open(fifo,os.O_RDWR|os.O_NONBLOCK)
    print('@@TERMINAL_READY',flush=True)
    while True:
        ready,_,_=select.select([master,rd],[],[],0.25)
        if master in ready:
            try: data=os.read(master,8192)
            except OSError as e:
                if e.errno==errno.EIO: break
                raise
            if not data: break
            os.write(sys.stdout.fileno(),data)
        if rd in ready:
            data=os.read(rd,4096)
            if data: os.write(master,data)
        got,status=os.waitpid(pid,os.WNOHANG)
        if got==pid: break
finally:
    try: os.unlink(fifo)
    except OSError: pass
    try: os.unlink(pidfile)  # AGY-P2-15
    except OSError: pass
    try: os.close(master)
    except OSError: pass
PYTERM
}
op_terminput() {
    AGY_INPUT="$ARG" python3 - <<'PYINPUT'
import base64, os, sys
try:
    data=base64.b64decode(os.environ['AGY_INPUT'],validate=True)
    if not data or len(data)>400: raise ValueError('input size')
    fd=os.open(os.environ['HOME']+'/.agy-tools-terminal.fifo',os.O_WRONLY|os.O_NONBLOCK)
    os.write(fd,data); os.close(fd)
except Exception as e:
    print('Terminal input failed:', e); sys.exit(1)
PYINPUT
}
# AGY-P2-15：强制终止挂起的终端会话
op_termkill() {
    python3 - <<'PYKILL'
import os, sys
home=os.environ['HOME']; pidfile=home+'/.agy-tools-terminal.pid'
try:
    with open(pidfile) as f: pid=int(f.read().strip())
    os.kill(pid,15); print('terminal killed:', pid)
except FileNotFoundError:
    print('no terminal session')
except ProcessLookupError:
    print('terminal owner already dead; cleaning')
except Exception as e:
    print('termkill failed:', e); sys.exit(1)
for p in (home+'/.agy-tools-terminal.fifo', pidfile):
    try: os.unlink(p)
    except OSError: pass
PYKILL
}
op_histread() {
    AGY_OFFSET="$ARG" python3 - <<'PYHIST'
import os, glob, base64
try: off=int(os.environ['AGY_OFFSET'] or '0')
except ValueError: raise SystemExit(1)
if off<0: raise SystemExit(1)
root=os.path.join(os.environ['HOME'],'agy-tools')
chunks=[]
for d in sorted(glob.glob(os.path.join(root,'job-*'))):
    if d==os.environ.get('AGY_JOB_DIR'): continue
    try:
        with open(os.path.join(d,'log'),'rb') as f: data=f.read()
        try:
            with open(os.path.join(d,'rc'),'r') as f: rc=f.read().strip()
        except OSError: rc=''
        # AGY-P2-23：许可证/进度中的“错误”一词不是错误。仅 rc!=0 或 @@fail。
        if (rc and rc!='0') or b'@@fail ' in data:
            chunks.append(('\n=== '+os.path.basename(d)+' (rc='+rc+') ===\n').encode()+data+b'\n')
    except OSError: pass
all_data=b''.join(chunks); end=min(len(all_data),off+12000)
print('@@HISTORY %d %d %s' % (end,len(all_data),base64.b64encode(all_data[off:end]).decode()))
PYHIST
}


# AGY-P2-19：HTML → PDF (pymupdf)，绕过空的系统打印机。
op_pdfin() {
    AGY_PDF_CHUNK="$ARG" python3 - <<'PYPDFIN'
import os, sys, base64
home = os.environ["HOME"]
d = os.path.join(home, ".agy-pdf")
os.makedirs(d, exist_ok=True)
raw = os.environ.get("AGY_PDF_CHUNK", "")
if raw == "RESET":
    open(os.path.join(d, "in.html"), "w").close()
    print("pdfin reset")
    sys.exit(0)
try:
    data = base64.b64decode(raw)
except Exception as e:
    print("pdfin bad chunk:", e); sys.exit(1)
if len(data) > 200000:
    print("pdfin chunk too large"); sys.exit(1)
path = os.path.join(d, "in.html")
if os.path.exists(path) and os.path.getsize(path) > 8000000:
    print("pdfin html too large"); sys.exit(1)
with open(path, "ab") as f:
    f.write(data)
print("pdfin", len(data))
PYPDFIN
}
op_pdf() {
    python3 - <<'PYPDF'
import os, sys, base64
home = os.environ["HOME"]
src = os.path.join(home, ".agy-pdf", "in.html")
dst = os.path.join(home, ".agy-pdf", "out.pdf")
if not os.path.isfile(src) or os.path.getsize(src) == 0:
    print("pdf: empty html"); sys.exit(1)
html = open(src, encoding="utf-8", errors="replace").read()
try:
    import pymupdf
except Exception as e:
    print("pdf: pymupdf missing:", e); sys.exit(1)
css = "body{font-family:sans-serif;font-size:12px;line-height:1.35} h1{font-size:20px} h2{font-size:16px} pre,code{font-family:monospace;font-size:10px} table{border-collapse:collapse} td,th{border:1px solid #999;padding:4px}"
story = pymupdf.Story(html=html, user_css=css)
mediabox = pymupdf.paper_rect("a4")
where = mediabox + (36, 36, -36, -36)
writer = pymupdf.DocumentWriter(dst)
more = True
pages = 0
while more and pages < 80:
    dev = writer.begin_page(mediabox)
    more, _ = story.place(where)
    story.draw(dev)
    writer.end_page()
    pages += 1
writer.close()
data = open(dst, "rb").read()
if len(data) < 500 or not data.startswith(b"%PDF"):
    print("pdf: empty or invalid output", len(data)); sys.exit(1)
print("PDF pages", pages, "bytes", len(data))
b64 = base64.b64encode(data).decode("ascii")
step = 12000
for i in range(0, len(b64), step):
    print("@@PDFB64 " + b64[i:i+step])
PYPDF
}


# AGY-P2-20：一种工具控制台命令（不是项目 PTY）。
# 这是需要的，因为 termopen 会话 FIFO 会随着作业一起终止：
# terminput 然后因 ENXIO/ENOENT 崩溃。
op_termrun() {
    AGY_TERM_B64="$ARG" python3 - <<'PYRUN'
import os, sys, base64, subprocess
raw = os.environ.get("AGY_TERM_B64", "")
try:
    cmd = base64.b64decode(raw).decode("utf-8", "replace")
except Exception as e:
    print("bad command:", e); sys.exit(1)
cmd = cmd.replace("\r", "").strip("\n")
if not cmd.strip():
    print("(empty)"); sys.exit(0)
if len(cmd) > 4000:
    print("command too long"); sys.exit(1)
home = os.environ.get("HOME", "/")
prefix = os.environ.get("PREFIX", "")
env = os.environ.copy()
env["PATH"] = ":".join(x for x in [
    prefix + "/bin" if prefix else "",
    home + "/runtime/bin",
    "/system/bin",
    env.get("PATH", ""),
] if x)
env["TERM"] = "dumb"
env["HOME"] = home
try:
    p = subprocess.run(
        [prefix + "/bin/bash", "--noprofile", "--norc", "-lc", cmd],
        cwd=home,
        env=env,
        capture_output=True,
        timeout=25,
    )
except subprocess.TimeoutExpired as e:
    out = (e.stdout or b"") + (e.stderr or b"")
    sys.stdout.buffer.write(out)
    print("\n(timeout 25s)")
    sys.exit(124)
data = (p.stdout or b"") + (p.stderr or b"")
if len(data) > 200000:
    data = data[:200000] + b"\n...(truncated)"
sys.stdout.buffer.write(data)
if data and not data.endswith(b"\n"):
    sys.stdout.buffer.write(b"\n")
print("(exit %d)" % p.returncode)
sys.exit(0 if p.returncode == 0 else 1)
PYRUN
}


# AGY-P2-20：清除工具错误日志（rc!=0 的作业日志）。
op_histclear() {
    python3 - <<'PYCLR'
import os, glob, shutil
root = os.path.join(os.environ["HOME"], "agy-tools")
n = 0
for d in glob.glob(os.path.join(root, "job-*")):
    rc = ""
    try:
        with open(os.path.join(d, "rc")) as f:
            rc = f.read().strip()
    except OSError:
        continue
    if rc and rc != "0":
        shutil.rmtree(d, ignore_errors=True)
        n += 1
print("cleared", n)
PYCLR
}

# AGY-BRAND: swap the login-screen logo for the chosen Leostryx pack.
# Web-side assets live under $HOME/web/brand/<pack>/. The APK-bound resources
# (splash drawable, mipmap launcher icon, app label) are recorded in
# $HOME/web/brand/config.json for rebuild.py to pick up on the next build.
op_brand() {
    # ARG is "pack", "pack@colour", or "pack@colour@recolor".
    local raw="$ARG" pack="" rest="" colour="" recolor="0"
    [ -n "$raw" ] || fail "brand: pack name required"
    pack="${raw%%@*}"
    case "$raw" in
        *@*@*)
            rest="${raw#*@}"
            colour="${rest%%@*}"
            recolor="${rest#*@}"
            ;;
        *@*)
            colour="${raw#*@}"
            ;;
    esac
    case "$pack" in
        01_owl|02_lynx|03_lsx|04_angular_x) ;;
        *) fail "brand: unknown pack '$pack'" ;;
    esac
    if [ -n "$colour" ] && [ "$colour" != "none" ]; then
        case "$colour" in
            [0-9a-fA-F][0-9a-fA-F][0-9a-fA-F][0-9a-fA-F][0-9a-fA-F][0-9a-fA-F]) colour="#$colour" ;;
            \#[0-9a-fA-F][0-9a-fA-F][0-9a-fA-F][0-9a-fA-F][0-9a-fA-F][0-9a-fA-F]) ;;
            *) colour="" ;;
        esac
    fi
    local web="$HOME/web"
    local src="$web/brand/$pack"
    [ -d "$src" ] || fail "brand: pack assets missing at $src"
    [ -f "$src/ic_launcher_logo.png" ] || fail "brand: ic_launcher_logo.png missing in pack"

    step "Applying logo pack: $pack"
    # Login screen logo (agy_firstrun.html references ./agy_firstrun_logo.png).
    cp -f "$src/ic_launcher_logo.png" "$web/agy_firstrun_logo.png" \
        || fail "brand: cannot write agy_firstrun_logo.png"
    # Keep a copy the web UI can re-read for previews/verification.
    cp -f "$src/ic_launcher_logo.png" "$web/brand/current_logo.png" 2>/dev/null || true
    cp -f "$src/ic_notification.png" "$web/brand/current_notification.png" 2>/dev/null || true

    # Persist for the next APK build (splash + launcher icon + label + colour + recolorLogo).
    AGY_BRAND_PACK="$pack" AGY_BRAND_COLOUR="$colour" AGY_BRAND_RECOLOR="$recolor" AGY_BRAND_WEB="$web" python3 - <<'PYBR'
import json, os, pathlib
web = pathlib.Path(os.environ["AGY_BRAND_WEB"])
pack = os.environ["AGY_BRAND_PACK"]
colour = os.environ.get("AGY_BRAND_COLOUR", "").strip()
recolor = os.environ.get("AGY_BRAND_RECOLOR", "0").strip() == "1"
cfg = {"pack": pack, "name": "Leostryx", "recolorLogo": recolor}
try:
    old = json.loads((web / "brand" / "config.json").read_text(encoding="utf-8"))
    if isinstance(old, dict):
        cfg.update(old)
except Exception:
    pass
cfg["pack"] = pack
cfg["name"] = "Leostryx"
cfg["recolorLogo"] = recolor
if colour and colour != "none":
    cfg["color"] = colour
out_json = json.dumps(cfg, ensure_ascii=False, indent=2) + "\n"
(web / "brand" / "config.json").write_text(out_json, encoding="utf-8")
for r_cfg in [
    pathlib.Path("/storage/emulated/0/Leostryx Projects/Leostryx-repo/app/assets/web/brand/config.json"),
]:
    if r_cfg.parent.is_dir():
        try:
            r_cfg.write_text(out_json, encoding="utf-8")
        except Exception:
            pass
print("brand: recorded pack=%s color=%s recolor=%s" % (pack, cfg.get("color", "-"), recolor))
PYBR
    say "@@done brand $pack"
}

# AGY-BACKUP：导出所有应用程序数据（提供商、MCP、设置、聊天、照片）
op_backup() {
    AGY_BACKUP_ARG="$ARG" python3 - << 'PYBK'
import os, json, time, zipfile, shutil

home = os.environ["HOME"]
ts = time.strftime("%Y%m%d-%H%M%S")
# Parse ARG: path@items (items = comma-separated: providers,mcp,settings,chats,attachments)
raw = os.environ.get("AGY_BACKUP_ARG", "").strip()
if "@" in raw:
    custom, items_str = raw.split("@", 1)
else:
    custom, items_str = raw, ""
items = set(x.strip() for x in items_str.split(",") if x.strip())
if not items:
    items = {"providers", "mcp", "settings", "chats", "attachments"}
ext = "/storage/emulated/0"
default_dir = os.path.join(ext, "Leostryx Backup") if os.path.isdir(ext) and os.access(ext, os.W_OK) else os.path.join(home, "agy-backup")
outdir = custom.strip() if custom.strip() else default_dir
os.makedirs(outdir, exist_ok=True)
outpath = os.path.join(outdir, f"agy-backup-{ts}.zip")

z = zipfile.ZipFile(outpath, "w")
count = 0

# Binary files (databases, images, audio) don't compress well - use STORED (fast)
# Text configs are small - use DEFLATED (compact)
import zipfile as _zf
def _add(z, src, dst):
    ext = os.path.splitext(dst)[1].lower()
    if ext in ('.db', '.db-wal', '.db-shm', '.jpg', '.jpeg', '.png', '.webp', '.mp3', '.so', '.bin', '.tflite'):
        info = zipfile.ZipInfo(dst)
        info.compress_type = zipfile.ZIP_STORED
        with open(src, 'rb') as f:
            z.writestr(info, f.read())
    else:
        z.write(src, dst, compress_type=zipfile.ZIP_DEFLATED)

# providers
if "providers" in items:
    src = os.path.join(home, "agy-providers", "providers.json")
    if os.path.isfile(src):
        _add(z, src, "providers.json")
        count += 1

# config (mcp + settings + agents + skills + AGENTS.md)
if "mcp" in items:
    src = os.path.join(home, ".gemini", "config", "mcp_config.json")
    if os.path.isfile(src):
        _add(z, src, "config/mcp_config.json")
        count += 1
if "settings" in items:
    for fn in ("config.json", "AGENTS.md"):
        src = os.path.join(home, ".gemini", "config", fn)
        if os.path.isfile(src):
            _add(z, src, f"config/{fn}")
            count += 1
    for sub in ("agents", "skills", "rules"):
        sdir = os.path.join(home, ".gemini", "config", sub)
        if os.path.isdir(sdir):
            for dirpath, dirs, files in os.walk(sdir):
                for f in files:
                    full = os.path.join(dirpath, f)
                    rel = os.path.relpath(full, os.path.join(home, ".gemini"))
                    _add(z, full, rel)
                    count += 1

# conversations (SQLite DBs)
if "chats" in items:
    conv_dir = os.path.join(home, ".gemini/antigravity-app/conversations")
    if os.path.isdir(conv_dir):
        for f in os.listdir(conv_dir):
            if f.endswith(".db") or f.endswith(".db-wal") or f.endswith(".db-shm"):
                _add(z, os.path.join(conv_dir, f), f"conversations/{f}")
                count += 1

# brain data (attachments, artifacts, user uploads)
if "attachments" in items:
    brain_dir = os.path.join(home, ".gemini/antigravity-app/brain")
    if os.path.isdir(brain_dir):
        for dirpath, dirs, files in os.walk(brain_dir):
            for f in files:
                full = os.path.join(dirpath, f)
                rel = os.path.relpath(full, brain_dir)
                _add(z, full, f"brain/{rel}")
                count += 1

# manifest
manifest = {
    "version": 1,
    "created": ts,
    "files": count,
    "items": sorted(items),
    "app_version": "3.0.6",
}
z.writestr("manifest.json", json.dumps(manifest, indent=2))
z.close()

size = os.path.getsize(outpath)
print(f"@@BACKUP {outpath} {size} {count}")
PYBK
}

# AGY-BACKUP：从存档中恢复数据
op_restore() {
    AGY_RESTORE="$ARG" python3 - << 'PYRS'
import os, sys, json, zipfile, shutil

home = os.environ["HOME"]
src = os.environ.get("AGY_RESTORE", "")
if not src or not os.path.isfile(src):
    print("@@RESTORE ERR: file not found:", src); sys.exit(1)

try:
    z = zipfile.ZipFile(src)
except Exception as e:
    print("@@RESTORE ERR: bad zip:", e); sys.exit(1)

# manifest
try:
    m = json.loads(z.read("manifest.json"))
    print("@@RESTORE manifest version=%s files=%s" % (m.get("version"), m.get("files")))
except Exception:
    pass

restored = 0

# providers
if "providers.json" in z.namelist():
    dst = os.path.join(home, "agy-providers", "providers.json")
    os.makedirs(os.path.dirname(dst), exist_ok=True)
    with open(dst, "wb") as f:
        f.write(z.read("providers.json"))
    restored += 1

# config files
for name in z.namelist():
    if name.startswith("config/"):
        dst = os.path.join(home, ".gemini", name)
        os.makedirs(os.path.dirname(dst), exist_ok=True)
        with open(dst, "wb") as f:
            f.write(z.read(name))
        restored += 1

# conversations
conv_dir = os.path.join(home, ".gemini/antigravity-app/conversations")
os.makedirs(conv_dir, exist_ok=True)
for name in z.namelist():
    if name.startswith("conversations/"):
        dst = os.path.join(conv_dir, os.path.basename(name))
        with open(dst, "wb") as f:
            f.write(z.read(name))
        restored += 1

# brain
brain_dir = os.path.join(home, ".gemini/antigravity-app/brain")
for name in z.namelist():
    if name.startswith("brain/"):
        rel = name[6:]  # strip "brain/"
        if not rel or rel.endswith("/"): continue
        dst = os.path.join(brain_dir, rel)
        os.makedirs(os.path.dirname(dst), exist_ok=True)
        with open(dst, "wb") as f:
            f.write(z.read(name))
        restored += 1

z.close()
print(f"@@RESTORE OK {restored}")
PYRS
}

# AGY-BACKUP：按时间排列的备份列表（新的在前）
op_bklist() {
    python3 - << 'PYBL'
import os, glob, time
dirs = [
    "/storage/emulated/0/Leostryx Backup",
    "/storage/emulated/0/Antigravity Backup",
    os.path.join(os.environ["HOME"], "agy-backup"),
]
seen = set()
all_files = []
for d in dirs:
    if os.path.isdir(d):
        for f in glob.glob(os.path.join(d, "agy-backup-*.zip")):
            bn = os.path.basename(f)
            if bn not in seen:
                seen.add(bn)
                all_files.append(f)
files = sorted(all_files, key=os.path.getmtime, reverse=True)
for f in files[:30]:
    sz = os.path.getsize(f)
    ts = time.strftime("%Y-%m-%d %H:%M", time.localtime(os.path.getmtime(f)))
    print("@@BKFILE %s %d %s" % (os.path.basename(f), sz, ts))
PYBL
}

# AGY-BACKUP：删除一个备份
op_bkdelete() {
    AGY_BKDEL="$ARG" python3 - << 'PYBD'
import os, sys
name = os.environ.get("AGY_BKDEL", "").strip()
if not name or "/" in name or ".." in name:
    print("@@BKDEL ERR:bad name"); sys.exit(1)
dirs = [
    "/storage/emulated/0/Leostryx Backup",
    "/storage/emulated/0/Antigravity Backup",
    os.path.join(os.environ["HOME"], "agy-backup"),
]
deleted = False
for d in dirs:
    path = os.path.join(d, name)
    if os.path.isfile(path):
        os.unlink(path)
        deleted = True
if not deleted:
    print("@@BKDEL ERR:not found"); sys.exit(1)
print("@@BKDEL OK", name)
PYBD
}

# AGY-UPDATE：检查 GitHub 上的更新
op_updatecheck() {
    python3 - << 'PYUC'
import json, urllib.request, ssl
ctx = ssl._create_unverified_context()
try:
    req = urllib.request.Request(
        "https://api.github.com/repos/Leostrange/Leostryx/releases/latest",
        headers={"Accept": "application/vnd.github.v3+json", "User-Agent": "Leostryx-App"}
    )
    data = json.loads(urllib.request.urlopen(req, timeout=10, context=ctx).read())
    tag = (data.get("tag_name", "") or "-").strip().replace(" ", "_")
    name = (data.get("name", "") or tag or "-").strip().replace(" ", "_")
    apk_url = ""
    for a in data.get("assets", []):
        if a["name"].endswith("-bypass.apk") or a["name"].endswith("bypass.apk"):
            apk_url = a["browser_download_url"]
            break
    if not apk_url:
        for a in data.get("assets", []):
            if a["name"].endswith("-standard.apk"):
                apk_url = a["browser_download_url"]
                break
    if not apk_url:
        for a in data.get("assets", []):
            if a["name"].endswith(".apk"):
                apk_url = a["browser_download_url"]
                break
    print("@@UPDATE %s %s %s" % (tag, name, apk_url))
except Exception as e:
    print("@@UPDATE ERR", e)
PYUC
}

# AGY-更新：APK 下载和安装
#
# 幕布中的通知由 JS 端通过 AgyShade 桥（agy_tools.js）发布：
# 只有他知道内容意图（点击打开应用程序），setOnlyAlertOnce
# 和真正的取消。这在 shell 中是不可能的 - `cmd notification cancel`
# 系统丢失，`-c/--content-intent`因权限拒绝而掉落
# （uid=2000 无法作为 Android 包发送）。 Shell 将进度发布到日志
# 任务并保存到文件 `<apk>.progress` 以便 UI 读取它而不管日志如何
# （日志在 AgyTools.read() 中被修剪为 24 KB 尾部）。
op_updatedownload() {
    AGY_LANG="$AGY_LANG" AGY_APKURL="$ARG" python3 - <<'PYUD'
import os, sys, subprocess, urllib.request, ssl
url = os.environ.get("AGY_APKURL", "").strip()
if not url.startswith("https://"):
    print("@@UPD ERR:bad url", flush=True); sys.exit(1)
dst = "/storage/emulated/0/Download/update-temp.apk"
prog = dst + ".progress"
pkg = (os.environ.get("AGY_APPLICATION_ID") or "com.agyru.t2").strip()


def _rish(cmd, timeout=15):
    try:
        subprocess.run(["rish", "-c", cmd], capture_output=True, text=True, timeout=timeout)
        return True
    except Exception:
        return False

# 如果没有这个 appop，系统安装程序会默默地忽略 .apk 上的 ACTION_VIEW。
_rish("appops set %s REQUEST_INSTALL_PACKAGES allow" % pkg, timeout=20)

pf = None
try:
    with open(prog, "w") as pf:
        pf.write("0 0")
        pf.flush()
except Exception:
    pf = None

print("@@UPD downloading...", flush=True)
ctx = ssl._create_unverified_context()
try:
    req = urllib.request.Request(url, headers={"User-Agent": "Antigravity-App"})
    with urllib.request.urlopen(req, timeout=180, context=ctx) as r, open(dst, "wb") as f:
        total = int(r.headers.get("Content-Length", 0) or 0)
        done = 0
        milestone = 0
        while True:
            chunk = r.read(131072)
            if not chunk: break
            f.write(chunk)
            done += len(chunk)
            if total > 0:
                print("@@UPDPROGRESS %d %d" % (done, total), flush=True)
            else:
                # 内容长度未到达（分块）：报告 10 MB
                mb = done // (10 * 1048576)
                if mb > milestone:
                    milestone = mb
                    print("@@UPDPROGRESS %d 0" % done, flush=True)
            if pf:
                try:
                    pf.seek(0); pf.truncate()
                    pf.write("%d %d" % (done, total)); pf.flush()
                except Exception:
                    pass
    if pf:
        try: pf.close()
        except Exception: pass
    sz = os.path.getsize(dst)
    print("@@UPD downloaded %d" % sz, flush=True)
    # 安装是由Android系统安装程序完成的：JS端紧接着
    # @@UPDREADY 使用 FileProvider 调用 AgyTools.installApk() -> ACTION_VIEW。
    # 故意不使用通过 `rish pm install` 进行静默安装。
    # “准备安装”通知由 JS 通过 AgyShade 桥发布：从 shell
    # 您既不能取消前一项（`cmd notification cancel`缺失），也不能
    # 设置内容意图（uid=2000 的权限拒绝）。
    print("@@UPDREADY " + dst, flush=True)
except Exception as e:
    if pf:
        try: pf.close()
        except Exception: pass
    print("@@UPD ERR", e, flush=True)
PYUD
}

# AGY-UPDATE：从标记文件中读取下载进度（UI 保险、
# 如果任务日志已在 24 KB 尾部被修剪）
op_updprogress() {
    local f="/storage/emulated/0/Download/update-temp.apk.progress"
    if [ -f "$f" ]; then
        echo "@@P $(tr -s ' \n' '  ' < "$f" 2>/dev/null)"
    else
        echo "@@P 0 0"
    fi
}

# AGY-CHANGELOG：更改历史记录从 GitHub Releases 实时提取。
# 发布主体将两种语言存储在令牌中：
#     <!-- ZH --> ...中文文本... <!-- /ZH -->
#     <!-- RU --> ...俄语文本... <!-- /RU -->
#     <!-- EN --> ...english text... <!-- /EN -->
# 如果没有标记，则正文被认为是俄罗斯的（与旧版本兼容）。
# ARG：“ru”| “en” — 最新版本列表（简短的正文）；
#      “ru-3.1.8”| “en-3.1.8” - 一个完整版本；
#      后缀/单词“fresh” - 忽略本地缓存。
op_changelog() {
    AGY_CL_ARG="${ARG:-zh}" python3 - <<'PYCL'
import os, sys, re, ssl, json, base64, gzip, urllib.request

arg = (os.environ.get("AGY_CL_ARG") or "zh").strip().lower()
home = os.environ.get("HOME") or "/data/user/0/com.agyru.t2/files"
cache = os.path.join(home, ".agy_changelog.json")
api = "https://api.github.com/repos/hhhhlkmlk94/Leostryx/releases?per_page=30"

force = "fresh" in arg
arg = arg.replace("fresh", "").strip("-") or "zh"
parts = arg.split("-", 1)
lang = "en" if parts[0].startswith("en") else "zh"
want = parts[1] if len(parts) > 1 else ""

def load_remote():
    ctx = ssl._create_unverified_context()
    req = urllib.request.Request(api, headers={
        "Accept": "application/vnd.github.v3+json",
        "User-Agent": "Leostryx-App",
    })
    raw = urllib.request.urlopen(req, timeout=15, context=ctx).read()
    data = json.loads(raw)
    out = []
    for r in data:
        if r.get("draft"):
            continue
        out.append({
            "tag": str(r.get("tag_name") or "").strip(),
            "name": str(r.get("name") or r.get("tag_name") or "").strip(),
            "date": str(r.get("published_at") or "")[:10],
            "body": str(r.get("body") or ""),
            "url": str(r.get("html_url") or ""),
        })
    return [x for x in out if x["tag"]]

def load_cache():
    try:
        with open(cache, "r", encoding="utf-8") as f:
            d = json.load(f)
        if isinstance(d, list) and d:
            return d
    except Exception:
        pass
    return []

# 始终网络优先：在 GitHub 上更正发布描述，并缓存
# （包括应用程序的先前版本）显示过时的文本。
# 缓存只是没有网络时的后备。
try:
    rels = load_remote()
    try:
        with open(cache, "w", encoding="utf-8") as f:
            json.dump(rels, f, ensure_ascii=False)
    except Exception:
        pass
except Exception as e:
    rels = load_cache()
    if not rels:
        print("@@CLERR " + str(e).replace("\n", " ")[:110])
        sys.exit(0)

MARK = re.compile(r"^[ \t]*<!--\s*(RU|EN|ZH)\s*-->[ \t]*$(.*?)^[ \t]*<!--\s*/\1\s*-->[ \t]*$",
                  re.S | re.M | re.I)

def split_lang(body):
    got = {}
    for m in MARK.finditer(body):
        got.setdefault(m.group(1).upper(), m.group(2))
    if got:
        return (got.get("ZH") or got.get("RU") or got.get("EN") or ""), (got.get("EN") or "")
    return body, ""

def plain(md):
    t = md.replace("\r\n", "\n").replace("\r", "\n")
    t = re.sub(r"<!--.*?-->", "", t, flags=re.S)
    t = re.sub(r"^```[A-Za-z0-9_+-]*\s*$", "", t, flags=re.M)
    t = re.sub(r"!\[([^\]]*)\]\([^)]*\)", r"\1", t)
    t = re.sub(r"\[([^\]]+)\]\([^)]*\)", r"\1", t)
    t = re.sub(r"<br\s*/?>", "\n", t, flags=re.I)
    t = re.sub(r"</?[A-Za-z][^>]*>", "", t)
    for a, b in (("&nbsp;", " "), ("&amp;", "&"), ("&lt;", "<"), ("&gt;", ">"), ("&quot;", '"'), ("&#39;", "'")):
        t = t.replace(a, b)
    t = t.replace("**", "").replace("__", "").replace("\u2192", "->")
    out = []
    for line in t.split("\n"):
        st = line.strip()
        if not st:
            if out and out[-1][0] != "E":
                out.append(("E", ""))
            continue
        m = re.match(r"^(#{1,6})\s+(.*)$", st)
        if m:
            out.append(("H", m.group(2).strip().rstrip(":")))
            continue
        m = re.match(r"^[-*+\u2022]\s+(.*)$", st)
        if m:
            out.append(("B", m.group(1).strip()))
            continue
        m = re.match(r"^\d+[.)]\s+(.*)$", st)
        if m:
            out.append(("B", m.group(1).strip()))
            continue
        out.append(("P", st))
    while out and out[-1][0] == "E":
        out.pop()
    return out

def b64(s):
    return base64.b64encode(s.encode("utf-8")).decode("ascii")

# 传输：JSON -> gzip -> base64 -> 6000 个字符的块。
# AgyTools.read() 仅提供 24 KB 的日志尾部，并且原始文本采用 Base64
# 西里尔字母每个字符占用 ~2.7 字节 (v3.1.0 = 37 KB)，并且会被截断。
# 在 gzip 中，甚至整个列表也能容纳几千字节。
CHUNK = 6000
BUDGET = 20000

def pack(objs):
    raw = json.dumps(objs, ensure_ascii=False).encode("utf-8")
    return base64.b64encode(gzip.compress(raw, 6)).decode("ascii")

def emit(items, cap):
    objs = []
    for r in items:
        zh_text, en = split_lang(r["body"])
        txt = (en if (lang == "en" and en) else zh_text) or ""
        if lang == "en" and not en:
            txt = zh_text  # 此版本尚无英文内容，回退显示中文
        lines = plain(txt)
        used, kept, cut = 0, [], False
        for kind, val in lines:
            if used + len(val) > cap:
                cut = True
                break
            kept.append([kind, val])
            used += len(val)
        if cut:
            kept.append(["E", ""])
            kept.append(["P", "\u2026"])
        objs.append({"tag": r["tag"], "name": r["name"],
                     "date": r["date"] or "-", "items": kept})
        if len(objs) > 1 and len(pack(objs)) > BUDGET:
            objs.pop()
            break
    enc = pack(objs)
    if not enc:
        print("@@CLERR empty payload")
        return
    n = (len(enc) + CHUNK - 1) // CHUNK
    for i in range(n):
        print("@@CLGZ %d/%d %s" % (i + 1, n, enc[i * CHUNK:(i + 1) * CHUNK]))
    print("@@CLDONE")

if want:
    sel = [r for r in rels if r["tag"].lstrip("vV").lower() == want.lstrip("vV").lower()
           or r["tag"].lower() == want.lower()]
    if not sel:
        print("@@CLERR not found: " + want[:40])
        sys.exit(0)
    emit(sel[:1], 15000)
else:
    emit(rels[:12], 700)
PYCL
}

# ------------------------------------------------------------ power / doze
# Background sessions die when the OS suspends the app's network. On MIUI/HyperOS
# `mDozeAfterScreenOff=true`, so Doze (and its network block) starts the moment
# the screen turns off. Three independent gates decide whether the app may keep
# running; all three are set here, idempotently:
#   1. Doze / battery-optimisation whitelist   (`deviceidle whitelist`)
#   2. App-standby bucket                        (`am set-standby-bucket exempted`)
#   3. Background app-ops                        (`RUN_ANY_IN_BACKGROUND allow`)
# With Shizuku present this needs no user prompt. Without it we report `unknown`
# (never `no`) so the UI does not raise a false "battery optimisation is ON".
op_power() {
    local pkg="${AGY_APPLICATION_ID:-com.agyru.t2}"
    local rish_bin="" cand="" out="" state="unknown" bucket="" doze=""

    for cand in "$(command -v rish 2>/dev/null || true)" \
                "${PREFIX:-}/bin/rish" \
                "${HOME:-}/usr/bin/rish"; do
        if [ -n "$cand" ] && [ -x "$cand" ]; then rish_bin="$cand"; break; fi
    done

    if [ -z "$rish_bin" ]; then
        say "@@power pkg=$pkg whitelisted=unknown reason=no-rish"
        say "@@done"
        return 0
    fi

    # 1) Doze / battery-optimisation whitelist. Match the package name as a
    # substring — the whitelist prints lines like "user,$pkg,10586".
    out="$(timeout 12 "$rish_bin" -c "dumpsys deviceidle whitelist" 2>/dev/null | tr -d '\r')"
    case "$out" in
        *"$pkg"*) state="yes" ;;
        "")       state="unknown" ;;
        *)        state="no" ;;
    esac
    if [ "$state" = "no" ]; then
        timeout 12 "$rish_bin" -c "cmd deviceidle whitelist +$pkg" >/dev/null 2>&1
        out="$(timeout 12 "$rish_bin" -c "dumpsys deviceidle whitelist" 2>/dev/null | tr -d '\r')"
        case "$out" in
            *"$pkg"*) state="yes" ;;
            "")       state="unknown" ;;
            *)        state="no" ;;
        esac
    fi

    # 2) App-standby bucket: 5 == EXEMPTED.
    bucket="$(timeout 8 "$rish_bin" -c "am get-standby-bucket $pkg" 2>/dev/null | tr -dc '0-9' | head -c 3)"
    if [ -n "$bucket" ] && [ "$bucket" != "5" ]; then
        timeout 8 "$rish_bin" -c "am set-standby-bucket $pkg exempted" >/dev/null 2>&1
        bucket="$(timeout 8 "$rish_bin" -c "am get-standby-bucket $pkg" 2>/dev/null | tr -dc '0-9' | head -c 3)"
    fi

    # 3) Background app-ops (best effort; some builds reject the second name).
    timeout 8 "$rish_bin" -c "cmd appops set $pkg RUN_ANY_IN_BACKGROUND allow" >/dev/null 2>&1
    timeout 8 "$rish_bin" -c "cmd appops set $pkg RUN_IN_BACKGROUND allow" >/dev/null 2>&1

    doze="$(timeout 8 "$rish_bin" -c "dumpsys power" 2>/dev/null \
        | grep -m1 mDozeAfterScreenOff \
        | sed -n 's/.*\(mDozeAfterScreenOff=[A-Za-z0-9]*\).*/\1/p' | head -1)"

    say "@@power pkg=$pkg whitelisted=$state bucket=${bucket:-unknown}"
    [ -n "$doze" ] && say "@@power doze=$doze"
    say "@@done"
}

# Read-only recovery probe: only report an interrupted job if no process of the
# same app UID still carries its exact AGY_JOB_DIR. Never kill a process here.
op_jobprobe() {
    AGY_PROBE_ID="$ARG" python3 - <<'PYPROBE'
import os, re
job = os.environ.get("AGY_PROBE_ID", "")
print("@@PROBE_DIR " + os.path.basename(os.environ.get("AGY_JOB_DIR", "").rstrip("/")))
if not re.fullmatch(r"[A-Za-z0-9_.-]{1,128}", job):
    print("@@JOBSTATE unknown"); raise SystemExit
uid = os.getuid(); unknown = False
for pid in os.listdir("/proc"):
    if not pid.isdigit(): continue
    base = "/proc/" + pid
    try:
        if os.stat(base).st_uid != uid: continue
        with open(base + "/stat", "rb") as f:
            stat = f.read().rsplit(b") ", 1)[-1]
        if stat.startswith(b"Z "): continue
        # The Android UI process can be non-dumpable even for its own UID.
        # Only shell/interpreter processes can be the bridge job wrapper.
        with open(base + "/cmdline", "rb") as f:
            argv0 = f.read().split(b"\0", 1)[0]
        executable = os.path.basename(os.fsdecode(argv0))
        if not (executable in ("sh", "bash", "dash", "timeout", "env") or executable.startswith("python")):
            continue
        with open(base + "/environ", "rb") as f:
            env = f.read().split(b"\0")
        for entry in env:
            if entry.startswith(b"AGY_JOB_DIR="):
                name = os.path.basename(os.fsdecode(entry.split(b"=", 1)[1]).rstrip("/"))
                if name == job or name == "job-" + job:
                    print("@@JOBSTATE alive"); raise SystemExit
    except FileNotFoundError:
        continue
    except (PermissionError, OSError):
        if os.path.exists(base): unknown = True
print("@@JOBSTATE " + ("unknown" if unknown else "dead"))
PYPROBE
}

op_project() {
    # Read-only project profile inspector: detects Android/Python/Node.js/etc.,
    # checks missing tools, and reads .agy-toolchain / gradle-wrapper.properties.
    # Never modifies project files or switches toolchains.
    local dir="${ARG:-}"
    export PATH="$RB:$PREFIX/bin:/system/bin"
    if [ -z "$dir" ] || [ "$dir" = "discover" ]; then
        local root d sub
        for root in "/storage/emulated/0/Leostryx Projects" "/storage/emulated/0/Documents" "$HOME/.gemini/antigravity-app/scratch" "$HOME/home"; do
            [ -d "$root" ] || continue
            for d in "$root"/*; do
                [ -d "$d" ] || continue
                if [ -f "$d/.agy-toolchain" ] || [ -f "$d/build.gradle" ] || [ -f "$d/build.gradle.kts" ] || \
                   [ -f "$d/settings.gradle" ] || [ -f "$d/settings.gradle.kts" ] || [ -f "$d/app/AndroidManifest.xml" ] || \
                   [ -f "$d/AndroidManifest.xml" ] || [ -f "$d/package.json" ] || [ -f "$d/pyproject.toml" ] || \
                   [ -f "$d/requirements.txt" ] || [ -f "$d/pubspec.yaml" ] || [ -f "$d/Cargo.toml" ] || \
                   [ -f "$d/go.mod" ] || [ -f "$d/CMakeLists.txt" ]; then
                    say "@@project-candidate $d"
                fi
            done
        done
        say "@@done"
        return 0
    fi

    [ -d "$dir" ] || fail "project directory not found: $dir"
    local resolved
    resolved="$(cd "$dir" 2>/dev/null && pwd)" || resolved="$dir"
    say "@@project-dir $resolved"

    local types="" is_android=0 is_gradle=0 is_node=0 is_py=0 is_flutter=0 is_rust=0 is_go=0 is_cmake=0
    if [ -f "$resolved/build.gradle" ] || [ -f "$resolved/build.gradle.kts" ] || \
       [ -f "$resolved/settings.gradle" ] || [ -f "$resolved/settings.gradle.kts" ] || \
       [ -f "$resolved/gradle/wrapper/gradle-wrapper.properties" ] || [ -f "$resolved/.agy-toolchain" ]; then
        is_android=1; is_gradle=1
    fi
    if [ -f "$resolved/AndroidManifest.xml" ] || [ -f "$resolved/app/AndroidManifest.xml" ] || \
       [ -f "$resolved/app/src/main/AndroidManifest.xml" ]; then
        is_android=1
    fi
    if [ -f "$resolved/package.json" ] || [ -f "$resolved/tsconfig.json" ] || [ -f "$resolved/pnpm-lock.yaml" ]; then
        is_node=1
    fi
    if [ -f "$resolved/pyproject.toml" ] || [ -f "$resolved/requirements.txt" ] || \
       [ -f "$resolved/setup.py" ] || [ -f "$resolved/setup.cfg" ] || [ -f "$resolved/Pipfile" ]; then
        is_py=1
    fi
    [ -f "$resolved/pubspec.yaml" ] && is_flutter=1
    [ -f "$resolved/Cargo.toml" ] && is_rust=1
    [ -f "$resolved/go.mod" ] && is_go=1
    [ -f "$resolved/CMakeLists.txt" ] && is_cmake=1

    [ "$is_android" -eq 1 ] && types="${types:+$types,}android"
    [ "$is_node" -eq 1 ] && types="${types:+$types,}nodejs"
    [ "$is_py" -eq 1 ] && types="${types:+$types,}python"
    [ "$is_flutter" -eq 1 ] && types="${types:+$types,}flutter"
    [ "$is_rust" -eq 1 ] && types="${types:+$types,}rust"
    [ "$is_go" -eq 1 ] && types="${types:+$types,}go"
    [ "$is_cmake" -eq 1 ] && types="${types:+$types,}cmake"
    say "@@project-type ${types:-unknown}"

    local req_seen=" "
    req_emit() { # item_id, ok_flag(0=ok,1=missing), label
        case "$req_seen" in *" $1 "*) return 0 ;; esac
        req_seen="$req_seen$1 "
        if [ "$2" -eq 0 ]; then
            say "@@project-req $1 ok $3"
        else
            say "@@project-req $1 missing $3"
        fi
    }

    if [ "$is_android" -eq 1 ]; then
        if [ -x "$PREFIX/lib/jvm/java-17-openjdk/bin/java" ] || [ -x "$PREFIX/lib/jvm/java-21-openjdk/bin/java" ] || command -v java >/dev/null 2>&1; then
            req_emit openjdk-17 0 "OpenJDK"
        else
            req_emit openjdk-17 1 "OpenJDK"
        fi
        if [ "$is_gradle" -eq 1 ]; then
            command -v gradle >/dev/null 2>&1 && req_emit gradle-auto 0 "Gradle" || req_emit gradle-auto 1 "Gradle"
            if [ -f "$resolved/build.gradle" ] || [ -f "$resolved/build.gradle.kts" ]; then
                if [ -d "$SDK/platforms" ] && [ -n "$(ls -A "$SDK/platforms" 2>/dev/null)" ]; then
                    req_emit "platforms;android-35" 0 "Android SDK"
                else
                    req_emit "platforms;android-35" 1 "Android SDK"
                fi
            fi
        fi
        command -v aapt2 >/dev/null 2>&1 && req_emit aapt2 0 "aapt2" || req_emit aapt2 1 "aapt2"
        command -v zipalign >/dev/null 2>&1 && req_emit aapt 0 "zipalign" || req_emit aapt 1 "zipalign"
        command -v apksigner >/dev/null 2>&1 && req_emit apksigner 0 "apksigner" || req_emit apksigner 1 "apksigner"
    fi
    if [ "$is_node" -eq 1 ]; then
        command -v node >/dev/null 2>&1 && req_emit nodejs-lts 0 "Node.js" || req_emit nodejs-lts 1 "Node.js"
        if [ -f "$resolved/pnpm-lock.yaml" ]; then
            command -v pnpm >/dev/null 2>&1 && req_emit pnpm 0 "pnpm" || req_emit pnpm 1 "pnpm"
        fi
        if [ -f "$resolved/tsconfig.json" ]; then
            command -v tsc >/dev/null 2>&1 && req_emit typescript 0 "TypeScript (tsc)" || req_emit typescript 1 "TypeScript (tsc)"
        fi
    fi
    if [ "$is_py" -eq 1 ]; then
        if command -v python3 >/dev/null 2>&1 || command -v python >/dev/null 2>&1; then
            req_emit python 0 "Python 3"
        else
            req_emit python 1 "Python 3"
        fi
    fi
    if [ "$is_flutter" -eq 1 ]; then
        [ -x "$HOME/flutter_sdk/bin/flutter" ] && req_emit flutter-sdk 0 "Flutter SDK" || req_emit flutter-sdk 1 "Flutter SDK"
    fi
    if [ "$is_rust" -eq 1 ]; then
        command -v rustc >/dev/null 2>&1 && req_emit rust 0 "Rust (rustc)" || req_emit rust 1 "Rust (rustc)"
    fi
    if [ "$is_go" -eq 1 ]; then
        command -v go >/dev/null 2>&1 && req_emit golang 0 "Go" || req_emit golang 1 "Go"
    fi
    if [ "$is_cmake" -eq 1 ]; then
        command -v cmake >/dev/null 2>&1 && req_emit cmake 0 "CMake" || req_emit cmake 1 "CMake"
        command -v clang >/dev/null 2>&1 && req_emit clang 0 "Clang / LLVM" || req_emit clang 1 "Clang / LLVM"
    fi

    # Gradle & AGP pinning (priority: .agy-toolchain -> gradle-wrapper.properties)
    local req_gradle="" gradle_src="-" active_gradle="" gradle_state="none"
    if [ -r "$resolved/.agy-toolchain" ]; then
        req_gradle="$(sed -n 's/^[[:space:]]*gradle[[:space:]]*=[[:space:]]*\([^[:space:]#]*\).*/\1/p' "$resolved/.agy-toolchain" 2>/dev/null | head -n1)"
        [ -n "$req_gradle" ] && gradle_src="toolchain"
    fi
    if [ -z "$req_gradle" ] && [ -r "$resolved/gradle/wrapper/gradle-wrapper.properties" ]; then
        req_gradle="$(sed -n 's|^distributionUrl=.*gradle-\([0-9][0-9.]*\)-.*zip$|\1|p' "$resolved/gradle/wrapper/gradle-wrapper.properties" 2>/dev/null | head -n1)"
        [ -n "$req_gradle" ] && gradle_src="wrapper"
    fi
    if [ -L "$PREFIX/bin/gradle" ]; then
        active_gradle="$(readlink "$PREFIX/bin/gradle" 2>/dev/null | sed -n 's|.*/gradle-\([0-9][0-9.]*\)/bin/gradle$|\1|p')"
    fi
    if [ -n "$req_gradle" ]; then
        if [ "$req_gradle" = "$active_gradle" ]; then
            gradle_state="ok"
        elif [ -x "$GRDIST/gradle-$req_gradle/bin/gradle" ]; then
            gradle_state="cached"
        else
            gradle_state="missing"
        fi
    fi
    say "@@project-gradle ${req_gradle:--} ${active_gradle:--} $gradle_state $gradle_src"

    local req_agp="" active_agp="" agp_state="none"
    if [ -r "$resolved/.agy-toolchain" ]; then
        req_agp="$(sed -n 's/^[[:space:]]*agp[[:space:]]*=[[:space:]]*\([^[:space:]#]*\).*/\1/p' "$resolved/.agy-toolchain" 2>/dev/null | head -n1)"
    fi
    if [ -z "$req_agp" ]; then
        req_agp="$(AGY_PROJECT_DIR="$resolved" agp_pick_auto 2>/dev/null || true)"
        # Only report AGP if the project actually declares one (not global fallback)
        if [ ! -r "$resolved/build.gradle" ] && [ ! -r "$resolved/build.gradle.kts" ] && [ ! -r "$resolved/gradle/libs.versions.toml" ]; then
            req_agp=""
        fi
    fi
    active_agp="$(agp_read_state 2>/dev/null || true)"
    if [ -n "$req_agp" ]; then
        if [ "$req_agp" = "$active_agp" ]; then
            agp_state="ok"
        elif [ -d "$HOME/.gradle/caches/modules-2/files-2.1/com.android.tools.build/gradle/$req_agp" ]; then
            agp_state="cached"
        else
            agp_state="missing"
        fi
    fi
    say "@@project-agp ${req_agp:--} ${active_agp:--} $agp_state"

    case "$resolved" in
        /storage/emulated/0*|/sdcard*)
            say "@@project-note noexec" ;;
    esac
    say "@@done"
}

op_fileline() {
    # Read-only lookup for error-to-editor jump: ARG="<line>|<project_dir>|<raw_path>"
    local raw="${ARG:-}" line proj path resolved=""
    line="${raw%%|*}"
    raw="${raw#*|}"
    proj="${raw%%|*}"
    path="${raw#*|}"
    case "$line" in ''|*[!0-9]*) line=1 ;; esac
    [ "$line" -ge 1 ] 2>/dev/null || line=1
    [ -n "$path" ] || fail "missing file path"

    if [ -f "$path" ]; then
        resolved="$path"
    else
        local clean_rel="${path#./}" base root found=""
        for root in "$proj" "/storage/emulated/0/Leostryx Projects/Leostryx-repo" "/storage/emulated/0/Documents"; do
            [ -n "$root" ] && [ -d "$root" ] || continue
            if [ -f "$root/$clean_rel" ]; then
                resolved="$root/$clean_rel"
                break
            fi
        done
        if [ -z "$resolved" ]; then
            base="$(basename "$clean_rel")"
            for root in "$proj" "/storage/emulated/0/Leostryx Projects/Leostryx-repo"; do
                [ -n "$root" ] && [ -d "$root" ] || continue
                found="$(find "$root" -maxdepth 10 \( -name .git -o -name node_modules -o -name build -o -name dist \) -prune -o -type f -name "$base" -print 2>/dev/null | head -n1)"
                if [ -n "$found" ] && [ -f "$found" ]; then
                    resolved="$found"
                    break
                fi
            done
        fi
    fi

    [ -n "$resolved" ] && [ -f "$resolved" ] || fail "file not found: $path"
    resolved="$(cd "$(dirname "$resolved")" 2>/dev/null && printf '%s/%s' "$(pwd)" "$(basename "$resolved")")" || :
    local total start end
    total="$(wc -l < "$resolved" 2>/dev/null | tr -d ' \n')"
    [ -n "$total" ] || total=0
    start=$((line - 12)); [ "$start" -lt 1 ] && start=1
    end=$((line + 12))
    say "@@file-resolved $resolved"
    say "@@file-line $line"
    say "@@file-total $total"
    awk -v s="$start" -v e="$end" 'NR>=s && NR<=e { printf "@@file-ctx %d %s\n", NR, $0 }' "$resolved" 2>/dev/null || true
    say "@@done"
}

op_bincheck() {
    # Read-only binary compatibility inspector: reads headers only, NEVER executes target.
    local path="${ARG:-}"
    export PATH="$RB:$PREFIX/bin:/system/bin"
    if [ -z "$path" ] || [ "$path" = "discover" ]; then
        python3 - <<'PYDISC'
import os, pathlib
dl = pathlib.Path("/storage/emulated/0/Download")
skip_ext = {".mp4",".mkv",".avi",".mov",".mp3",".wav",".flac",".ogg",".png",".jpg",".jpeg",".webp",".gif",".pdf",".txt",".md",".json",".html",".xml",".novabackup",".docx",".xlsx",".pptx"}
cands = []
if dl.is_dir():
    items = []
    for p in dl.iterdir():
        if not p.is_file() or p.name.startswith("."):
            continue
        if p.suffix.lower() in skip_ext:
            continue
        try:
            items.append((p.stat().st_mtime, str(p)))
        except OSError:
            pass
    items.sort(reverse=True)
    for _, fp in items[:10]:
        cands.append(fp)
for fp in cands:
    print("@@bin-candidate " + fp)
print("@@done")
PYDISC
        return 0
    fi
    [ -f "$path" ] || fail "file not found: $path"
    python3 - "$path" <<'PYBIN'
import os, stat, struct, sys

path = sys.argv[1]
real = os.path.realpath(path)
st = os.stat(real)
has_exec = bool(st.st_mode & 0o111)

# Check mountpoint noexec via /proc/mounts (best match by longest mount prefix)
noexec = real.startswith("/storage/emulated/0") or real.startswith("/sdcard")
try:
    best_len = -1
    with open("/proc/mounts", "r", encoding="utf-8", errors="ignore") as mf:
        for line in mf:
            parts = line.split()
            if len(parts) < 4:
                continue
            mp, opts = parts[1], parts[3].split(",")
            if real == mp or real.startswith(mp.rstrip("/") + "/"):
                if len(mp) > best_len:
                    best_len = len(mp)
                    noexec = "noexec" in opts
except OSError:
    pass

with open(real, "rb") as f:
    head = f.read(4096)

kind = "unknown"
arch = "-"
loader = "-"
verdict = "warn"
reason = "unknown file format"

MACHINES = {
    3: "x86 (32-bit)",
    40: "ARM (32-bit)",
    62: "x86_64",
    183: "ARM64 (aarch64)",
    243: "RISC-V",
}

if head.startswith(b"\x7fELF") and len(head) >= 52:
    ei_class = head[4]  # 1=32-bit, 2=64-bit
    ei_data = head[5]   # 1=LE, 2=BE
    endian = "<" if ei_data == 1 else ">"
    kind = "ELF 64-bit" if ei_class == 2 else "ELF 32-bit"
    e_machine = struct.unpack_from(endian + "H", head, 18)[0]
    arch = MACHINES.get(e_machine, f"ELF machine {e_machine}")

    # Parse program headers to locate PT_INTERP (type == 3)
    interp = ""
    try:
        if ei_class == 2 and len(head) >= 64:
            e_phoff = struct.unpack_from(endian + "Q", head, 32)[0]
            e_phentsize = struct.unpack_from(endian + "H", head, 54)[0]
            e_phnum = struct.unpack_from(endian + "H", head, 56)[0]
            with open(real, "rb") as f:
                f.seek(e_phoff)
                ph_data = f.read(e_phentsize * min(e_phnum, 64))
                for i in range(min(e_phnum, 64)):
                    off = i * e_phentsize
                    if off + 40 > len(ph_data):
                        break
                    p_type = struct.unpack_from(endian + "I", ph_data, off)[0]
                    if p_type == 3:  # PT_INTERP
                        p_offset = struct.unpack_from(endian + "Q", ph_data, off + 8)[0]
                        p_filesz = struct.unpack_from(endian + "Q", ph_data, off + 32)[0]
                        f.seek(p_offset)
                        interp = f.read(min(p_filesz, 256)).split(b"\x00", 1)[0].decode("utf-8", "replace")
                        break
        elif ei_class == 1 and len(head) >= 52:
            e_phoff = struct.unpack_from(endian + "I", head, 28)[0]
            e_phentsize = struct.unpack_from(endian + "H", head, 42)[0]
            e_phnum = struct.unpack_from(endian + "H", head, 44)[0]
            with open(real, "rb") as f:
                f.seek(e_phoff)
                ph_data = f.read(e_phentsize * min(e_phnum, 64))
                for i in range(min(e_phnum, 64)):
                    off = i * e_phentsize
                    if off + 20 > len(ph_data):
                        break
                    p_type = struct.unpack_from(endian + "I", ph_data, off)[0]
                    if p_type == 3:
                        p_offset = struct.unpack_from(endian + "I", ph_data, off + 4)[0]
                        p_filesz = struct.unpack_from(endian + "I", ph_data, off + 16)[0]
                        f.seek(p_offset)
                        interp = f.read(min(p_filesz, 256)).split(b"\x00", 1)[0].decode("utf-8", "replace")
                        break
    except OSError:
        pass

    if not interp:
        loader = "static"
    else:
        loader = interp

    if e_machine != 183:
        verdict = "incompatible"
        reason = f"architecture {arch} does not match ARM64 (aarch64)"
    elif interp and ("ld-linux" in interp or "glibc" in interp or "ld-musl" in interp):
        verdict = "incompatible"
        reason = f"non-Android loader ({interp}); Android requires bionic (/system/bin/linker64) or static"
    elif interp and not interp.startswith("/system/bin/linker"):
        verdict = "incompatible"
        reason = f"unsupported loader ({interp})"
    elif noexec:
        verdict = "warn"
        reason = "ARM64 bionic/static binary, but shared storage is mounted noexec (copy to $HOME or $PREFIX/bin)"
    elif not has_exec:
        verdict = "warn"
        reason = "compatible ARM64 binary, but missing +x permission (chmod +x)"
    else:
        verdict = "ok"
        reason = "compatible ARM64 binary ready to run"
elif head.startswith(b"#!"):
    first = head.splitlines()[0][2:].decode("utf-8", "replace").strip()
    kind = "script"
    arch = "text/script"
    loader = first or "-"
    interp_bin = first.split()[0] if first else ""
    if interp_bin and not os.path.exists(interp_bin):
        verdict = "warn"
        reason = f"shebang interpreter not found ({interp_bin}); run via bash/python or agy-fix-paths"
    elif noexec:
        verdict = "warn"
        reason = "script on noexec storage; invoke explicitly via bash/python"
    else:
        verdict = "ok"
        reason = "script with valid interpreter"
elif head.startswith(b"MZ"):
    kind = "Windows PE"
    arch = "Windows"
    verdict = "incompatible"
    reason = "Windows executable cannot run natively on Android"
elif head.startswith(b"PK\x03\x04"):
    kind = "ZIP/APK archive"
    arch = "archive"
    verdict = "warn"
    reason = "archive file, not a direct native binary"
elif head.startswith(b"dex\n"):
    kind = "Android DEX"
    arch = "Dalvik/ART"
    verdict = "warn"
    reason = "DEX bytecode, not a native executable"

print(f"@@bin-path {real}")
print(f"@@bin-kind {kind}")
print(f"@@bin-arch {arch}")
print(f"@@bin-loader {loader}")
print(f"@@bin-noexec {'yes' if noexec else 'no'}")
print(f"@@bin-exec {'yes' if has_exec else 'no'}")
print(f"@@bin-verdict {verdict} {reason}")
print("@@done")
PYBIN
}

op_fileread() {
    # Read-only file loader for the built-in quick editor (files <= 256 KiB).
    local path="${ARG:-}"
    [ -n "$path" ] || fail "missing file path"
    [ -f "$path" ] || fail "file not found: $path"
    export PATH="$RB:$PREFIX/bin:/system/bin"
    python3 - "$path" <<'PYREAD'
import base64, os, sys
p = os.path.realpath(sys.argv[1])
sz = os.path.getsize(p)
if sz > 262144:
    print(f"@@error file too large for quick editor ({sz} bytes, max 256 KiB)")
    sys.exit(1)
with open(p, "rb") as f:
    raw = f.read()
if b"\x00" in raw[:4096]:
    print("@@error binary file cannot be opened in text editor")
    sys.exit(1)
b64 = base64.b64encode(raw).decode("ascii")
print(f"@@file-resolved {p}")
for i in range(0, len(b64), 4000):
    print("@@file-b64 " + b64[i:i+4000])
print("@@done")
PYREAD
}

op_filesave() {
    # Atomic save for the built-in quick editor: ARG="<path>|<base64>"
    local raw="${ARG:-}" path b64
    path="${raw%%|*}"
    b64="${raw#*|}"
    [ -n "$path" ] && [ "$path" != "$raw" ] || fail "invalid save payload"
    export PATH="$RB:$PREFIX/bin:/system/bin"
    python3 - "$path" "$b64" <<'PYSAVE'
import base64, os, sys, tempfile
p = os.path.realpath(sys.argv[1])
data = base64.b64decode(sys.argv[2])
d = os.path.dirname(p)
fd, tmp = tempfile.mkstemp(prefix=".agy-edit-", dir=d)
try:
    with os.fdopen(fd, "wb") as f:
        f.write(data)
    os.replace(tmp, p)
except Exception:
    try:
        os.unlink(tmp)
    except OSError:
        pass
    raise
print(f"@@file-saved {p} {len(data)}")
print("@@done")
PYSAVE
}

op_cleanws() {
    # Safe workspace cache scanner & cleaner: ARG="scan" (default, read-only) or "run" (clean).
    # Never touches installed packages ($PREFIX/bin, $PREFIX/lib), SDK/NDK, Gradle/AGP caches,
    # user projects, or app settings.
    local mode="${ARG:-scan}"
    case "$mode" in
        scan|run) ;;
        *) mode="scan" ;;
    esac
    export PATH="$RB:$PREFIX/bin:/system/bin"
    python3 - "$mode" "${AGY_CLEANWS_HOME:-$HOME}" "${AGY_CLEANWS_PREFIX:-$PREFIX}" "${JOB_DIR:-}" <<'PYCLEAN'
import os, shutil, sys, time

mode, home, prefix, cur_job = sys.argv[1], sys.argv[2], sys.argv[3], sys.argv[4]
cur_job_real = os.path.realpath(cur_job) if cur_job else ""

def safe_stat_size(path):
    try:
        st = os.lstat(path)
        return st.st_size if not os.path.isdir(path) else 0
    except OSError:
        return 0

def dir_stats(path):
    total = 0
    count = 0
    if not os.path.exists(path):
        return 0, 0
    if os.path.isfile(path) or os.path.islink(path):
        return safe_stat_size(path), 1
    for root, dirs, files in os.walk(path, followlinks=False):
        for fn in files:
            fp = os.path.join(root, fn)
            total += safe_stat_size(fp)
            count += 1
    return total, count

def clear_dir_contents(path):
    if not os.path.isdir(path):
        return
    for name in os.listdir(path):
        fp = os.path.join(path, name)
        try:
            if os.path.islink(fp) or os.path.isfile(fp):
                os.unlink(fp)
            elif os.path.isdir(fp):
                shutil.rmtree(fp, ignore_errors=True)
        except OSError:
            pass

def list_old_jobs():
    base = os.path.join(home, "agy-tools")
    out = []
    if not os.path.isdir(base):
        return out
    now = time.time()
    for name in os.listdir(base):
        if not name.startswith("job-"):
            continue
        fp = os.path.join(base, name)
        if not os.path.isdir(fp):
            continue
        if cur_job_real and os.path.realpath(fp) == cur_job_real:
            continue
        # Skip jobs modified in the last 10 seconds (likely currently running)
        try:
            if (now - os.path.getmtime(fp)) < 10:
                continue
        except OSError:
            continue
        out.append(fp)
    return out

def list_pkg_archives():
    out = []
    for base in (os.path.join(prefix, "var", "cache", "apt", "archives"),
                 os.path.join(prefix, "var", "cache", "pkg")):
        if not os.path.isdir(base):
            continue
        for name in os.listdir(base):
            if name.endswith(".deb") or name.endswith(".tmp"):
                fp = os.path.join(base, name)
                if os.path.isfile(fp):
                    out.append(fp)
    return out

def measure():
    cats = []
    # 1. npm cache
    b, c = 0, 0
    for p in (os.path.join(home, ".npm", "_cacache"),
              os.path.join(home, ".npm", "_logs"),
              os.path.join(home, ".npm", "_npx")):
        sb, sc = dir_stats(p); b += sb; c += sc
    cats.append(("npm", b, c))

    # 2. pip & jadx cache
    b, c = 0, 0
    for p in (os.path.join(home, ".cache", "pip"),
              os.path.join(home, ".cache", "jadx")):
        sb, sc = dir_stats(p); b += sb; c += sc
    cats.append(("pip", b, c))

    # 3. temp dirs
    b, c = 0, 0
    for p in (os.path.join(home, "tmp"),
              os.path.join(home, "cache"),
              os.path.join(home, ".gemini", "tmp"),
              os.path.join(home, ".gemini", "antigravity-app", "brain", "tempmediaStorage"),
              os.path.join(prefix, "tmp")):
        sb, sc = dir_stats(p); b += sb; c += sc
    cats.append(("tmp", b, c))

    # 4. old tool job logs
    b, c = 0, 0
    jobs = list_old_jobs()
    for p in jobs:
        sb, sc = dir_stats(p); b += sb; c += 1
    cats.append(("jobs", b, c))

    # 5. downloaded .deb archives
    b, c = 0, 0
    debs = list_pkg_archives()
    for p in debs:
        b += safe_stat_size(p); c += 1
    cats.append(("pkg", b, c))

    return cats

before = measure()
before_total = sum(x[1] for x in before)

if mode == "run":
    for p in (os.path.join(home, ".npm", "_cacache"),
              os.path.join(home, ".npm", "_logs"),
              os.path.join(home, ".npm", "_npx"),
              os.path.join(home, ".cache", "pip"),
              os.path.join(home, ".cache", "jadx"),
              os.path.join(home, "tmp"),
              os.path.join(home, "cache"),
              os.path.join(home, ".gemini", "tmp"),
              os.path.join(home, ".gemini", "antigravity-app", "brain", "tempmediaStorage"),
              os.path.join(prefix, "tmp")):
        clear_dir_contents(p)
    for p in list_old_jobs():
        shutil.rmtree(p, ignore_errors=True)
    for p in list_pkg_archives():
        try:
            os.unlink(p)
        except OSError:
            pass
    after = measure()
    after_total = sum(x[1] for x in after)
    freed = max(0, before_total - after_total)
    print(f"@@cleanws-freed {freed}")
    for cid, b, c in after:
        print(f"@@cleanws-item {cid} {b} {c}")
    print(f"@@cleanws-total {after_total}")
else:
    for cid, b, c in before:
        print(f"@@cleanws-item {cid} {b} {c}")
    print(f"@@cleanws-total {before_total}")
print("@@done")
PYCLEAN
}

op_apkresolve() {
    # Resolve an APK filename or relative/absolute path to an existing file on disk.
    # ARG="<project_hint>|<raw_path>"
    local raw="${ARG:-}" proj target
    proj="${raw%%|*}"
    target="${raw#*|}"
    if [ "$proj" = "$raw" ]; then
        proj=""
        target="$raw"
    fi
    [ -n "$target" ] || fail "missing apk path"
    export PATH="$RB:$PREFIX/bin:/system/bin"
    python3 - "$proj" "$target" <<'PYAPK'
import os, sys

proj, raw = sys.argv[1].strip(), sys.argv[2].strip()
raw = raw.replace("file://", "")
if raw.startswith("/sdcard"):
    raw = "/storage/emulated/0" + raw[7:]

def hit(p):
    if p and os.path.isfile(p):
        rp = os.path.realpath(p)
        print(f"@@apk-resolved {rp}")
        print("@@done")
        sys.exit(0)

hit(raw)

rel = raw.lstrip("./")
base = os.path.basename(raw)
roots = []
if proj and os.path.isdir(proj):
    roots.append(proj)
    roots.append(os.path.dirname(proj))
roots.extend([
    "/storage/emulated/0/Leostryx Projects",
    "/storage/emulated/0/Leostryx Projects/Leostryx-repo/dist/signed",
    "/storage/emulated/0/Leostryx Projects/Leostryx-repo",
    "/storage/emulated/0/Download",
    "/storage/emulated/0/Documents",
    "/storage/emulated/0"
])

seen = set()
for r in roots:
    if not r or r in seen or not os.path.isdir(r):
        continue
    seen.add(r)
    hit(os.path.join(r, rel))
    hit(os.path.join(r, base))
    hit(os.path.join(r, "dist", "signed", base))

# Shallow search (max depth 3) inside primary roots by basename
for r in [p for p in roots[:5] if p and os.path.isdir(p)]:
    base_depth = r.rstrip("/").count("/")
    for cur, dirs, files in os.walk(r):
        if cur.rstrip("/").count("/") - base_depth >= 3:
            dirs[:] = []
        dirs[:] = [d for d in dirs if not d.startswith(".") and d not in ("node_modules", "build", ".gradle")]
        if base in files:
            hit(os.path.join(cur, base))

print(f"@@error APK not found: {raw}")
sys.exit(1)
PYAPK
}

op_fileresolve() {
    # Resolve a picked large file (>= 20 MB) by exact basename + size across common Android folders.
    # ARG="<project_hint>|<filename>|<size_bytes>"
    local raw="${ARG:-}"
    export PATH="$RB:$PREFIX/bin:/system/bin"
    python3 - "$raw" "$HOME" <<'PYFR'
import os, sys

raw, home = sys.argv[1], sys.argv[2]
parts = raw.split("|")
proj = parts[0].strip() if len(parts) > 0 else ""
fname = os.path.basename(parts[1].strip()) if len(parts) > 1 else ""
want_size = int(parts[2]) if len(parts) > 2 and parts[2].strip().isdigit() else -1
if not fname:
    print("@@error missing filename")
    sys.exit(1)

roots = []
if proj and os.path.isdir(proj):
    roots.append(proj)
roots.extend([
    "/storage/emulated/0/Download",
    "/storage/emulated/0/Documents",
    "/storage/emulated/0/Leostryx Projects",
    "/storage/emulated/0/DCIM",
    "/storage/emulated/0/Pictures",
    "/storage/emulated/0/Movies",
    "/storage/emulated/0/Telegram",
    "/storage/emulated/0",
    home,
])

seen = set()
fallback = ""
for r in roots:
    if not r or not os.path.isdir(r):
        continue
    rp = os.path.realpath(r)
    if rp in seen:
        continue
    seen.add(rp)
    base_depth = rp.rstrip("/").count("/")
    max_depth = 2 if rp == "/storage/emulated/0" else 4
    for cur, dirs, files in os.walk(rp, followlinks=False):
        depth = cur.rstrip("/").count("/") - base_depth
        if depth >= max_depth:
            dirs[:] = []
        dirs[:] = [d for d in dirs if not d.startswith(".") and d not in ("Android", "node_modules", ".gradle", "build")]
        if fname in files:
            cand = os.path.join(cur, fname)
            try:
                sz = os.path.getsize(cand)
            except OSError:
                continue
            if want_size < 0 or sz == want_size:
                print(f"@@file-resolved {os.path.realpath(cand)}")
                print("@@done")
                sys.exit(0)
            if not fallback:
                fallback = os.path.realpath(cand)

if fallback:
    print(f"@@file-resolved {fallback}")
    print("@@done")
    sys.exit(0)
print(f"@@error not found: {fname}")
sys.exit(1)
PYFR
}

op_openfile() {
    # Open a file in a matching Android app via ACTION_VIEW + MIME type (not its parent folder).
    # ARG="<project_hint>|<path>"
    local raw="${ARG:-}"
    export PATH="$RB:$PREFIX/bin:/system/bin"
    python3 - "$raw" "$HOME" <<'PYOF'
import mimetypes, os, shlex, shutil, subprocess, sys, urllib.parse

raw, home = sys.argv[1], sys.argv[2]
parts = raw.split("|", 1)
proj = parts[0].strip() if len(parts) > 1 else ""
target = (parts[1] if len(parts) > 1 else parts[0]).strip()
if not target:
    print("@@error empty path")
    sys.exit(1)

if target.startswith("/sdcard/"):
    target = "/storage/emulated/0/" + target[8:]
elif target == "/sdcard":
    target = "/storage/emulated/0"

p = target
if not os.path.exists(p):
    rel_try = target.lstrip("/")
    search_roots = []
    if proj and os.path.isdir(proj):
        search_roots.append(proj)
    search_roots.extend([
        "/storage/emulated/0/Leostryx Projects/Leostryx-repo",
        "/storage/emulated/0/Documents",
        "/storage/emulated/0/Download",
        "/storage/emulated/0",
        home,
    ])
    for root in search_roots:
        cand = os.path.join(root, rel_try)
        if os.path.exists(cand):
            p = cand
            break

if not os.path.exists(p):
    print(f"@@error not found: {target}")
    sys.exit(1)

p = os.path.realpath(p)
if p.startswith("/storage/emulated/0/"):
    rel = p[20:]
elif p == "/storage/emulated/0":
    rel = ""
else:
    print("@@error sandbox file: open in built-in editor")
    sys.exit(2)

EXT_MIME = {
    ".apk": "application/vnd.android.package-archive",
    ".pdf": "application/pdf",
    ".zip": "application/zip",
    ".7z": "application/x-7z-compressed",
    ".tar": "application/x-tar",
    ".gz": "application/gzip",
    ".tgz": "application/gzip",
    ".rar": "application/vnd.rar",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".webp": "image/webp",
    ".gif": "image/gif",
    ".svg": "image/svg+xml",
    ".mp4": "video/mp4",
    ".mkv": "video/x-matroska",
    ".webm": "video/webm",
    ".mov": "video/quicktime",
    ".mp3": "audio/mpeg",
    ".wav": "audio/wav",
    ".ogg": "audio/ogg",
    ".m4a": "audio/mp4",
    ".flac": "audio/flac",
    ".doc": "application/msword",
    ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    ".xls": "application/vnd.ms-excel",
    ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    ".ppt": "application/vnd.ms-powerpoint",
    ".pptx": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    ".epub": "application/epub+zip",
    ".fb2": "application/x-fictionbook+xml",
    ".md": "text/plain",
    ".txt": "text/plain",
    ".log": "text/plain",
    ".json": "text/plain",
    ".xml": "text/plain",
    ".html": "text/html",
    ".htm": "text/html",
    ".css": "text/plain",
    ".js": "text/plain",
    ".mjs": "text/plain",
    ".ts": "text/plain",
    ".tsx": "text/plain",
    ".py": "text/plain",
    ".sh": "text/plain",
    ".kt": "text/plain",
    ".kts": "text/plain",
    ".java": "text/plain",
    ".gradle": "text/plain",
    ".yaml": "text/plain",
    ".yml": "text/plain",
    ".toml": "text/plain",
    ".ini": "text/plain",
    ".csv": "text/csv",
    ".sql": "text/plain",
    ".c": "text/plain",
    ".cpp": "text/plain",
    ".h": "text/plain",
    ".rs": "text/plain",
    ".go": "text/plain",
    ".smali": "text/plain",
}

if os.path.isdir(p):
    mt = "vnd.android.document/directory"
    flags = "0x10000000"
else:
    ext = os.path.splitext(p)[1].lower()
    mt = EXT_MIME.get(ext) or mimetypes.guess_type(p)[0] or "*/*"
    flags = "0x10000001"

doc_id = "primary:" + rel if rel else "primary:"
uri = "content://com.android.externalstorage.documents/document/" + urllib.parse.quote(doc_id, safe="")
am_cmd = (
    "am start -a android.intent.action.VIEW "
    + "-d " + shlex.quote(uri) + " "
    + "-t " + shlex.quote(mt) + " "
    + "-f " + flags
)

rish_bin = shutil.which("rish")
if not rish_bin:
    print("@@error rish not found")
    sys.exit(1)

try:
    res = subprocess.run([rish_bin, "-c", am_cmd], capture_output=True, text=True, timeout=8)
    out = ((res.stdout or "") + "\n" + (res.stderr or "")).strip()
    if res.returncode != 0 or "Error:" in out or "not running" in out.lower():
        print("@@error " + (out.splitlines()[0] if out else f"exit {res.returncode}"))
        sys.exit(1)
    print(f"@@file-opened {p} ({mt})")
    print("@@done")
    sys.exit(0)
except Exception as e:
    print(f"@@error {e}")
    sys.exit(1)
PYOF
}

op_filelist() {
    # List directory entries for the built-in code editor file picker.
    # ARG="<dir_path>" (optional; defaults to /storage/emulated/0/Leostryx Projects or /storage/emulated/0)
    local dir="${ARG:-}"
    export PATH="$RB:$PREFIX/bin:/system/bin"
    python3 - "$dir" "$HOME" <<'PYFL'
import os, sys

raw, home = sys.argv[1].strip(), sys.argv[2]
candidates = [
    raw,
    "/storage/emulated/0/Leostryx Projects",
    "/storage/emulated/0/Documents",
    "/storage/emulated/0",
    home
]
target = ""
for c in candidates:
    if c and os.path.isdir(c):
        target = os.path.realpath(c)
        break
if not target:
    print("@@error Directory not found")
    sys.exit(1)

print(f"@@fl-dir {target}")
parent = os.path.dirname(target)
if parent and parent != target and (parent.startswith("/storage/emulated/0") or parent.startswith(home)):
    print(f"@@fl-parent {parent}")

dirs, files = [], []
try:
    for name in os.listdir(target):
        if name in (".git", "node_modules", ".gradle", "__pycache__"):
            continue
        fp = os.path.join(target, name)
        try:
            if os.path.isdir(fp):
                dirs.append(name)
            elif os.path.isfile(fp):
                files.append((name, os.path.getsize(fp)))
        except OSError:
            pass
except OSError as e:
    print(f"@@error {e}")
    sys.exit(1)

for d in sorted(dirs, key=lambda x: x.lower()):
    print(f"@@fl-entry d 0 {d}")
for fn, sz in sorted(files, key=lambda x: x[0].lower()):
    print(f"@@fl-entry f {sz} {fn}")
print("@@done")
PYFL
}

case "$OP" in
    filelist)       op_filelist ;;
    apkresolve)     op_apkresolve ;;
    fileresolve)    op_fileresolve ;;
    openfile)       op_openfile ;;
    cleanws)        op_cleanws ;;
    project)        op_project ;;
    fileline)       op_fileline ;;
    fileread)       op_fileread ;;
    filesave)       op_filesave ;;
    bincheck)       op_bincheck ;;
    jobprobe)       op_jobprobe ;;
    power)          op_power ;;      # AGY-POWER
    termopen)       op_termopen ;;
    terminput)      op_terminput ;;
    termkill)       op_termkill ;;  # AGY-P2-15
    termrun)        op_termrun ;;   # AGY-P2-20
    histread)       op_histread ;;
    histclear)      op_histclear ;;  # AGY-P2-20
    brand)          op_brand ;;      # AGY-BRAND
    backup)         op_backup ;;    # AGY-BACKUP
    restore)        op_restore ;;   # AGY-BACKUP
    bklist)         op_bklist ;;    # AGY-BACKUP
    bkdelete)       op_bkdelete ;;  # AGY-BACKUP
    updatecheck)    op_updatecheck ;; # AGY-UPDATE
    updatedownload) op_updatedownload ;; # AGY-UPDATE
    updprogress)    op_updprogress ;;    # AGY-UPDATE
    changelog)      op_changelog ;;      # AGY-CHANGELOG
    setlang)        op_setlang ;;        # 后台操作的界面语言
    pdfin)          op_pdfin ;;  # AGY-P2-19
    pdf)            op_pdf ;;    # AGY-P2-19
    status)         op_status ;;
    index)          op_index ;;
    install)        op_install ;;
    remove)         op_remove ;;
    upgrade)        op_upgrade ;;
    pkgstats)       op_pkgstats ;;
    npm)            op_npm ;;
    pip)            op_pip ;;        # PyPI extras (kind: pip)
    pipremove)      op_pipremove ;;
    sdk)            op_sdk ;;
    sdkremove)      op_sdkremove ;;
    ndk)            op_ndk ;;
    ndkremove)      op_ndkremove ;;
    flutter)        op_flutter ;;
    flutterremove)  op_flutterremove ;;
    policy)         op_policy ;;
    verify)         op_verify ;;
    shizuku)        op_shizuku ;;
    repairbt)       op_repairbt ;;
    gradle)         op_gradle ;;
    gradleremove)   op_gradleremove ;;
    agp)            op_agp ;;
    selfheal)       op_selfheal ;;
    mcp)            op_mcp ;;
    customizations) op_customizations ;;
    *)              fail "unknown op: $OP" ;;
esac
AGY_OP_RC=$?

# 如果累积了超过 40 个目录，则自动清理旧作业日志 (job-*)：
# 我们保留最近的 20 个以及过去一小时内更改的所有内容，我们不触及当前的 AGY_JOB_DIR。
if [ "$OP" != "cleanws" ] && [ "$OP" != "jobcheck" ] && [ -d "$HOME/agy-tools" ]; then
    (
        set -- "$HOME/agy-tools"/job-*
        [ $# -gt 40 ] || exit 0
        cur="${AGY_JOB_DIR:-}"
        export PATH="$RB:$PREFIX/bin:/system/bin"
        python3 - "$HOME/agy-tools" "$cur" <<'PYPRUNE' 2>/dev/null || true
import os, shutil, sys, time
base, cur = sys.argv[1], sys.argv[2]
cur_real = os.path.realpath(cur) if cur else ""
now = time.time()
jobs = []
for name in os.listdir(base):
    if not name.startswith("job-"):
        continue
    fp = os.path.join(base, name)
    if not os.path.isdir(fp):
        continue
    if cur_real and os.path.realpath(fp) == cur_real:
        continue
    try:
        mt = os.path.getmtime(fp)
    except OSError:
        continue
    jobs.append((mt, fp))
jobs.sort(key=lambda x: x[0], reverse=True)
for mt, fp in jobs[20:]:
    if (now - mt) >= 3600:
        shutil.rmtree(fp, ignore_errors=True)
PYPRUNE
    ) >/dev/null 2>&1 || true
fi
exit "${AGY_OP_RC:-0}"
