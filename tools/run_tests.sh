#!/usr/bin/env bash
# run_tests.sh — run the portable audit test suite locally (Python + Node.js).
#
# Python: every tools/test_*.py present (manifest, pkg, ELF, dex, daemon, build…).
# Node:   portable unit tests only (localization, path tools, tools audit,
#         CI baseline r1/r4). Host-binary-dependent test_binary_compat runs
#         only when `git` exists, matching its prerequisite.
#
# Node.js is a test prerequisite (node:test). When `node` is missing and the
# Termux `pkg` command exists, this script installs nodejs-lts (recommended)
# or falls back to nodejs, then re-checks. Without pkg it exits with the
# manual command: pkg install -y nodejs-lts  (or: pkg install -y nodejs).
set -u

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)" || exit 1
cd "$ROOT" || exit 1

fail=0
py_ran=0
node_ran=0

if ! command -v python3 >/dev/null 2>&1; then
  echo "error: python3 not found; install Python 3 (pkg install -y python) and re-run." >&2
  exit 1
fi
echo "python3: $(python3 --version 2>&1)"

# ---------------------------------------------------------------- Node.js ----
find_node() {
  if command -v node >/dev/null 2>&1; then
    command -v node
    return 0
  fi
  local d
  for d in "${PREFIX:-}/bin" "$HOME/usr/bin" "$HOME/files/usr/bin" \
           "/data/data/com.termux/files/usr/bin"; do
    if [ -n "$d" ] && [ -x "$d/node" ]; then
      echo "$d/node"
      return 0
    fi
  done
  return 1
}

NODE_BIN="$(find_node || true)"
if [ -z "${NODE_BIN}" ]; then
  echo "node: not found — Node.js is required for tests/unit/*.mjs (node:test)."
  if command -v pkg >/dev/null 2>&1; then
    installed="$(pkg list-installed 2>/dev/null || true)"
    candidates="nodejs-lts nodejs"
    if printf '%s\n' "$installed" | grep -q '^nodejs-lts/'; then
      candidates="nodejs-lts"
    elif printf '%s\n' "$installed" | grep -q '^nodejs/'; then
      candidates="nodejs"
    fi
    for pkgname in $candidates; do
      echo "node: installing $pkgname via pkg (one Node flavour only, they conflict)…"
      if pkg install -y "$pkgname"; then
        NODE_BIN="$(find_node || true)"
        [ -n "${NODE_BIN}" ] && break
      fi
      echo "node: '$pkgname' install did not provide node; trying next option…"
    done
  else
    echo "node: pkg command not found; cannot auto-install Node.js."
  fi
  if [ -z "${NODE_BIN}" ]; then
    echo "error: Node.js is still missing; install it manually and re-run:" >&2
    echo "  pkg install -y nodejs-lts    # recommended; or: pkg install -y nodejs" >&2
    echo "  bash tools/run_tests.sh" >&2
    exit 1
  fi
fi
PATH="$(dirname "$NODE_BIN"):$PATH"
export PATH
echo "node: $NODE_BIN ($("$NODE_BIN" --version 2>&1))"

# ------------------------------------------------------------ Python tests ---
echo
echo "== Python audit tests =="
shopt -s nullglob
py_tests=(
  tools/test_manifest_audit.py
  tools/test_pkg_audit.py
  tools/test_elf_prefix_fix.py
  tools/test_dex_audit.py
  tools/test_daemon_audit.py
)
# Future tools/test_*.py are picked up automatically (deduplicated).
for candidate in tools/test_*.py; do
  case " ${py_tests[*]} " in
    *" $candidate "*) ;;
    *) py_tests+=("$candidate") ;;
  esac
done
for t in "${py_tests[@]}"; do
  [ -f "$t" ] || continue
  echo "--- python3 $t"
  if python3 "$t"; then
    echo "PASS $t"
  else
    echo "FAIL $t"
    fail=$((fail + 1))
  fi
  py_ran=$((py_ran + 1))
done

# -------------------------------------------------------------- Node tests ---
echo
echo "== Node portable unit tests =="
node_tests=()
add_node_tests() {
  local f
  for f in "$@"; do
    [ -f "$f" ] && node_tests+=("$f")
  done
}
add_node_tests \
  tests/unit/test_zh_cn_localization.test.mjs \
  tests/unit/test_path_tools.test.mjs
add_node_tests tests/unit/test_tools_audit*.test.mjs
# CI baseline (portable, passing upstream baseline).
add_node_tests \
  tests/unit/test_r1_adversarial_challenger.test.mjs \
  tests/unit/test_r1_challenger_m1_it2_2.test.mjs \
  tests/unit/test_r1_multimodal_adversarial.test.mjs \
  tests/unit/test_r4_challenger_2.test.mjs \
  tests/unit/test_r4_export.test.mjs
# test_binary_compat depends on a bionic git inside the app prefix; include it
# only when that real fixture exists (plain host git is not enough).
compat_git="${PREFIX:-/data/user/0/com.agyru.t2/files/usr}/bin/git"
if [ -x "$compat_git" ]; then
  add_node_tests tests/unit/test_binary_compat.test.mjs
fi

if [ "${#node_tests[@]}" -eq 0 ]; then
  echo "no matching node tests found under tests/unit"
else
  for t in "${node_tests[@]}"; do
    echo "--- node --test $t"
    if "$NODE_BIN" --test "$t"; then
      echo "PASS $t"
    else
      echo "FAIL $t"
      fail=$((fail + 1))
    fi
    node_ran=$((node_ran + 1))
  done
fi

# ----------------------------------------------------------------- Summary ---
echo
echo "== Summary =="
echo "python test files run: $py_ran"
echo "node test files run:   $node_ran"
if [ "$fail" -ne 0 ]; then
  echo "FAILED: $fail test file(s) failed" >&2
  exit 1
fi
echo "All selected Python and Node test files passed."
exit 0
