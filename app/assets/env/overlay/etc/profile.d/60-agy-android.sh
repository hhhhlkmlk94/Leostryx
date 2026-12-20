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
