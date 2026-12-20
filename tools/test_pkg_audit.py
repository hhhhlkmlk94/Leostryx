#!/usr/bin/env python3
"""Offline regression tests for the source-owned package manager."""
from pathlib import Path
import os, subprocess, tempfile, textwrap

ROOT = Path(__file__).resolve().parents[1]
PKG = ROOT / "app/assets/env/pkg"
LIB = PKG / "lib"

def run(script, env, argv0=None):
    argv = ["bash", "-c", script]
    if argv0:
        argv.append(argv0)
    p = subprocess.run(argv, env=env, text=True,
                       stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    if p.returncode:
        raise AssertionError(f"exit {p.returncode}: {p.stderr}\n{p.stdout}")
    return p.stdout.strip().splitlines()

def fixture():
    td = tempfile.TemporaryDirectory(prefix="pkg-audit-")
    root = Path(td.name)
    prefix = root / "prefix"
    (prefix / "libexec/agy").mkdir(parents=True)
    (prefix / "bin").mkdir()
    # The helper is owned by the paths agent; this fixture only verifies the
    # invocation contract and keeps rewrite_prefix testable offline.
    helper = prefix / "libexec/agy/elf-prefix-fix.py"
    helper.write_text("#!/usr/bin/env python3\nimport sys\nraise SystemExit(0)\n")
    helper.chmod(0o755)
    env = os.environ.copy()
    env.update(PREFIX=str(prefix), HOME=str(root / "home"),
               PKG_ROOT=str(root / "db"), PKG_LIB=str(LIB),
               PATH=f"{os.environ.get('PATH','')}")
    return td, root, prefix, env

def main():
    assert (LIB / "resolver.sh").read_bytes() == (ROOT / "app/assets/web/agy_resolver.sh").read_bytes(), \
        "resolver sources drifted"
    td, root, prefix, env = fixture()
    try:
        db = root / "db"; idx = db / "index"; idx.mkdir(parents=True)
        # Package index columns: name, version, arch, essential, depends,
        # pre-depends, provides, conflicts, filename, size, sha256.
        rows = [
            "app\t1\taarch64\t\tdep\tpre (>= 2)\t\t\tapp.deb\t1\t",
            "dep\t1\taarch64\t\t\t\t\t\tdep.deb\t1\t",
            "pre\t2\taarch64\t\t\t\t\t\tpre.deb\t1\t",
            "provider\t3\taarch64\t\t\t\tvirt (= 2)\t\tprovider.deb\t1\t",
            "needvirt\t1\taarch64\t\tvirt (= 2)\t\t\t\tneedvirt.deb\t1\t",
            "badvirt\t4\taarch64\t\t\t\tother\t\tbadvirt.deb\t1\t",
            "needbad\t1\taarch64\t\tother (>= 1)\t\t\t\tneedbad.deb\t1\t",
            "high\t2\taarch64\t\t\t\t\t\thigh.deb\t1\t",
        ]
        (idx / "repo.1.tsv").write_text("\n".join(rows) + "\n")
        script = textwrap.dedent(f"""
            set -eu
            . '{LIB}/util.sh'; . '{LIB}/version.sh'; . '{LIB}/index.sh'; . '{LIB}/db.sh'; . '{LIB}/resolver.sh'
            mkdir -p "$PKG_DB" "$PKG_INDEX" "$PKG_ROOT/tmp"
            resolve app
            printf '%s\n' ---
            db_put pre 1 aarch64 '' </dev/null
            resolve app
            printf '%s\n' ---
            resolve needvirt
            printf '%s\n' ---
            if resolve needbad; then exit 21; fi
            db_put high 9 aarch64 '' </dev/null
            if [ -n "$(resolve high)" ]; then exit 22; fi
            printf '%s\n' ---
            db_owner "$PREFIX/bin/sh" >/dev/null 2>&1 || :
        """)
        # db_put with empty files records is enough for version/Provides tests;
        # owner matching is checked in a separate direct fixture below.
        out = run(script, env)
        # resolve app, then app with pre upgrade, then provider, then marker
        assert out[:3] == ["pre", "dep", "app"], out
        assert out[4:7] == ["pre", "dep", "app"], out
        assert "provider" in out and "needvirt" in out

        owner_script = textwrap.dedent(f"""
            set -eu
            . '{LIB}/util.sh'; . '{LIB}/db.sh'
            mkdir -p "$PKG_DB"
            printf 'bin/sh\nbin/sha256sum\n' | db_put exact 1 aarch64 ''
            test "$(db_owner "$PREFIX/bin/sh")" = exact
            test -z "$(db_owner bin/s)"
        """)
        run(owner_script, env)

        status = prefix / "var/lib/dpkg"; status.mkdir(parents=True)
        (status / "status").write_text(
            "Package: absent\nStatus: deinstall ok not-installed\nVersion: 9\nArchitecture: aarch64\n\n"
            "Package: present\nStatus: install ok installed\nArchitecture: aarch64\nVersion: 1\n\n")
        sync_script = textwrap.dedent(f"""
            set -eu
            . '{LIB}/util.sh'; . '{LIB}/db.sh'; db_sync_dpkg
            test ! -e "$PKG_DB/absent.meta"
            test "$(db_get present version)" = 1
        """)
        run(sync_script, env)

        # HTTP 404 is returned once as the dedicated code, with no .part left;
        # transient network errors still use bounded retries.
        mockbin = root / "mockbin"; mockbin.mkdir()
        curl = mockbin / "curl"
        curl.write_text('''#!/bin/sh
echo call >> "$CURL_CALL_LOG"
printf 404
exit 22
''')
        curl.chmod(0o755)
        call_log = root / "curl.log"
        fetch_env = env.copy(); fetch_env.update(PATH=f"{mockbin}:{env['PATH']}", CURL_CALL_LOG=str(call_log))
        fetch_404 = textwrap.dedent(f"""
            . '{LIB}/util.sh'; . '{LIB}/fetch.sh'
            out="$PKG_CACHE/missing.deb"
            if fetch https://example.invalid/pkg.deb abc "$out"; then exit 31; else rc=$?; fi
            test "$rc" = 44
            test ! -e "$out.part"
        """)
        run(fetch_404, fetch_env)
        assert call_log.read_text().splitlines() == ["call"], call_log.read_text()

        call_log.write_text("")
        curl.write_text('''#!/bin/sh
echo call >> "$CURL_CALL_LOG"
printf 000
exit 7
''')
        curl.chmod(0o755)
        sleep = mockbin / "sleep"; sleep.write_text("#!/bin/sh\\nexit 0\\n"); sleep.chmod(0o755)
        retry_env = fetch_env.copy(); retry_env["PKG_FETCH_RETRIES"] = "3"
        network_retry = textwrap.dedent(f"""
            . '{LIB}/util.sh'; . '{LIB}/fetch.sh'
            if _fetch_url https://example.invalid/pkg.deb "$PKG_CACHE/retry.part"; then exit 32; fi
            test "$FETCH_RC" = 7
        """)
        run(network_retry, retry_env)
        assert len(call_log.read_text().splitlines()) == 3, call_log.read_text()

        # Rewriting is a single pass and remains stable when HOME and PREFIX
        # have different parents; own HOME and template tokens stay untouched.
        rewrite_file = root / "rewrite.txt"
        own_home = "/data/user/0/ai.antigem/files/home"
        rewrite_file.write_text(
            "/data/data/com.termux/files/usr/bin/tool\\n"
            "/data/data/com.termux/files/etc/config\\n"
            f"{own_home}/user-placeholder\\n"
            "/data/user/0/[APP_ID]/files/usr/bin/template\\n")
        rewrite_env = env.copy(); rewrite_env["HOME"] = own_home
        rewrite_script = textwrap.dedent(f"""
            . '{LIB}/util.sh'
            rewrite_prefix '{rewrite_file}'
            cp '{rewrite_file}' '{rewrite_file}.once'
            rewrite_prefix '{rewrite_file}'
            cmp '{rewrite_file}' '{rewrite_file}.once'
        """)
        run(rewrite_script, rewrite_env)
        rewritten = rewrite_file.read_text()
        assert f"{prefix}/bin/tool" in rewritten, rewritten
        assert f"{own_home}/etc/config" in rewritten, rewritten
        assert f"{own_home}/user-placeholder" in rewritten, rewritten
        assert "/data/user/0/[APP_ID]/files/usr/bin/template" in rewritten, rewritten

        # Index generation retention is scoped per repo slot (repo.90 survives).
        idx_script = textwrap.dedent(f"""
            set -eu
            . '{LIB}/util.sh'; . '{LIB}/version.sh'; . '{LIB}/index.sh'
            packages="$PKG_ROOT/pkg.Packages"
            printf 'Package: alpha\\nVersion: 1\\nArchitecture: aarch64\\n\\n' > "$packages"
            index_publish repo.90 "$packages" file:///repo90
            index_publish repo.1 "$packages" file:///one
            printf 'Package: alpha\\nVersion: 2\\nArchitecture: aarch64\\n\\n' > "$packages"
            index_publish repo.1 "$packages" file:///two
            printf 'Package: alpha\\nVersion: 3\\nArchitecture: aarch64\\n\\n' > "$packages"
            index_publish repo.1 "$packages" file:///three
            test "$(readlink "$PKG_INDEX/repo.90.current")" != ""
            test "$(cat "$PKG_INDEX/repo.90.url")" = file:///repo90
            count=0; before=''
            for d in "$PKG_INDEX"/.repo.1.*; do
                [ -d "$d" ] || continue
                count=$((count + 1)); before="$before|${{d##*/}}"
            done
            test "$count" -le 2
            if index_publish repo.1 "$PKG_ROOT/missing.Packages" file:///fail; then exit 41; fi
            after=''
            for d in "$PKG_INDEX"/.repo.1.*; do [ -d "$d" ] && after="$after|${{d##*/}}"; done
            test "$before" = "$after"
            test -f "$PKG_INDEX/repo.90.tsv"
        """)
        run(idx_script, env)

        # cmd_upgrade resolves new dependencies before the upgraded package;
        # the newer-than-repo installed record remains untouched.
        upgrade_tmp, upgrade_root, upgrade_prefix, upgrade_env = fixture()
        try:
            (upgrade_root / "db/index").mkdir(parents=True)
            (upgrade_root / "db/index/repo.1.tsv").write_text(
                "up\t2\taarch64\t\tnewdep\t\t\t\tup.deb\t1\t\n"
                "newdep\t1\taarch64\t\t\t\t\t\tnewdep.deb\t1\t\n"
                "ahead\t2\taarch64\t\t\t\t\t\tahead.deb\t1\t\n")
            log_file = upgrade_root / "installed.log"
            upgrade_env["INSTALL_LOG"] = str(log_file)
            upgrade_script = textwrap.dedent(f"""
                . '{PKG}/pkg'
                printf '' | db_put up 1 aarch64 ''
                printf '' | db_put ahead 9 aarch64 ''
                install_one() {{
                    printf '%s\\n' "$1" >> "$INSTALL_LOG"
                    local e l v p
                    e="$(index_lookup "$1")"; l="${{e#*$'\\t'}}"; v="$(printf '%s' "$l" | cut -f2)"; p="$(printf '%s' "$l" | cut -f7)"
                    printf '' | db_put "$1" "$v" aarch64 "$p"
                }}
                pkg_locked cmd_upgrade
            """)
            upgrade_out = run(upgrade_script, upgrade_env, argv0=str(PKG / "pkg"))
            assert log_file.exists(), upgrade_out
            assert log_file.read_text().splitlines() == ["newdep", "up"], log_file.read_text()
            assert "version=9" in (upgrade_root / "db/installed/ahead.meta").read_text()
        finally:
            upgrade_tmp.cleanup()
    finally:
        td.cleanup()

if __name__ == "__main__":
    main(); print("pkg audit tests: PASS")
