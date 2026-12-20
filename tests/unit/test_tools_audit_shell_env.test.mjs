import test from 'node:test';
import assert from 'node:assert/strict';
import {
  mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync, existsSync,
  symlinkSync, chmodSync, statSync,
} from 'node:fs';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const readRel = p => readFileSync(join(ROOT, p), 'utf8');
const TOOLS = join(ROOT, 'app/assets/web/agy_tools.sh');
const TOOLS_JS = readRel('app/assets/web/agy_tools.js');
const FIXER = join(ROOT, 'app/assets/env/overlay/bin/agy-fix-paths');
const PROFILE = join(ROOT, 'app/assets/env/overlay/etc/profile.d/00-env.sh');
const WRAPPER = join(ROOT, 'app/assets/env/overlay/bin/bash');
const ANDROID_PROFILE_PATH = 'app/assets/env/overlay/etc/profile.d/60-agy-android.sh';
const ANDROID = readRel(ANDROID_PROFILE_PATH);
const BASH = execFileSync('bash', ['-c', 'command -v bash'], { encoding: 'utf8' }).trim();
const SH = execFileSync('bash', ['-c', 'command -v sh'], { encoding: 'utf8' }).trim();
const SYS_SH = existsSync('/system/bin/sh') ? '/system/bin/sh' : SH;

function cleanEnv(extra = {}) {
  const env = { ...process.env, ...extra };
  for (const k of ['LD_PRELOAD', 'LD_LIBRARY_PATH', 'JAVA_HOME', 'JAVA_TOOL_OPTIONS',
    'ANDROID_HOME', 'ANDROID_SDK_ROOT', 'ANDROID_NDK_HOME', 'ANDROID_NDK_ROOT',
    'FLUTTER_ROOT', 'GRADLE_USER_HOME', 'TESSDATA_PREFIX']) {
    if (!(k in extra)) delete env[k];
  }
  return env;
}

function makeTree() {
  const tmp = mkdtempSync(join(tmpdir(), 'agy-audit-'));
  const files = join(tmp, 'app/files');
  const prefix = join(files, 'usr');
  const home = join(files, 'home');
  const rb = join(files, 'runtime/bin');
  const fakeBin = join(tmp, 'fakebin');
  const emptyBin = join(tmp, 'emptybin');
  const posixBin = join(tmp, 'posixbin');
  const tmpDir = join(tmp, 'tmpdir');
  for (const d of [
    join(prefix, 'bin'), join(prefix, 'lib'), join(prefix, 'etc/profile.d'),
    join(prefix, 'libexec/agy'), join(prefix, 'var/lib/pkg/installed'),
    home, rb, fakeBin, emptyBin, posixBin, tmpDir,
  ]) mkdirSync(d, { recursive: true });
  return { tmp, files, prefix, home, rb, fakeBin, emptyBin, posixBin, tmpDir };
}

function writeExec(path, content) {
  writeFileSync(path, content);
  chmodSync(path, 0o755);
}

const HOST_COMMANDS = [
  'awk', 'basename', 'cat', 'chmod', 'cmp', 'cp', 'cut', 'date', 'dirname',
  'find', 'grep', 'head', 'id', 'ln', 'ls', 'mkdir', 'mktemp', 'mv', 'od',
  'readlink', 'rm', 'sed', 'sleep', 'sort', 'stat', 'tail', 'timeout', 'touch',
  'tr', 'wc',
];
function linkHostCommands(dir, names = HOST_COMMANDS) {
  for (const name of names) {
    let target = '';
    try {
      target = execFileSync('bash', ['-c', `command -v -- ${name}`], { encoding: 'utf8' }).trim();
    } catch (_) { continue; }
    if (!target.startsWith('/')) continue;
    const dst = join(dir, name);
    if (!existsSync(dst)) symlinkSync(target, dst);
  }
}

function runTool(args, env) {
  return spawnSync(BASH, [TOOLS, ...args], {
    encoding: 'utf8', env, timeout: 40000,
  });
}

/* ------------------------------------------------------------------ */
/* Single-source Android profile                                       */
/* ------------------------------------------------------------------ */

test('60-agy-android.sh is one synchronized runtime profile in overlay, fixer and write_env', () => {
  const tools = readRel('app/assets/web/agy_tools.sh');
  const fixer = readRel('app/assets/env/overlay/bin/agy-fix-paths');
  assert.ok(fixer.includes(`<<'ANDROIDPROFILE' || failed=1\n${ANDROID}ANDROIDPROFILE\n`));
  assert.ok(tools.includes(`<<'AGY_ANDROID_PROFILE'\n${ANDROID}AGY_ANDROID_PROFILE\n`));
  assert.doesNotMatch(tools.slice(tools.indexOf('write_env() {'), tools.indexOf('# ------------------------------------------------------------ agent bridges')),
    /cat > "\$env_tmp" <<EOF/);
  assert.doesNotMatch(ANDROID, /\/data\//);
  assert.match(ANDROID, /export ANDROID_HOME=/);
  assert.match(ANDROID, /export ANDROID_SDK_ROOT=/);
  assert.match(ANDROID, /ANDROID_NDK_HOME/);
  assert.match(ANDROID, /JAVA_HOME/);
  assert.match(ANDROID, /FLUTTER_ROOT/);
  assert.match(ANDROID, /GRADLE_USER_HOME/);
  assert.match(ANDROID, /TESSDATA_PREFIX/);
});

test('write_env installs the exact template and the installed profile resolves toolchain variables', () => {
  const t = makeTree();
  try {
    mkdirSync(join(t.prefix, 'lib/jvm/java-21-openjdk/bin'), { recursive: true });
    writeExec(join(t.prefix, 'lib/jvm/java-21-openjdk/bin/java'), '#!/bin/sh\nexit 0\n');
    mkdirSync(join(t.home, 'android-sdk/ndk/27.0.1'), { recursive: true });
    mkdirSync(join(t.home, 'android-sdk/cmdline-tools/latest/bin'), { recursive: true });
    mkdirSync(join(t.home, 'flutter_sdk/bin'), { recursive: true });
    mkdirSync(join(t.prefix, 'share/tessdata'), { recursive: true });

    // verify gradle uses write_env before checking the missing tool.
    const r = runTool(['verify', 'gradle'], cleanEnv({
      PREFIX: t.prefix, HOME: t.home, AGY_LANG: 'en', TMPDIR: t.tmpDir,
    }));
    assert.equal(r.status, 1, r.stderr);
    const installed = readFileSync(join(t.prefix, 'etc/profile.d/60-agy-android.sh'), 'utf8');
    assert.equal(installed, ANDROID);

    const probe = execFileSync(BASH, ['-c',
      `. "$1"; printf '%s\\n' "$ANDROID_HOME" "$ANDROID_SDK_ROOT" "$ANDROID_NDK_HOME" "$JAVA_HOME" "$FLUTTER_ROOT" "$GRADLE_USER_HOME" "$TESSDATA_PREFIX" "$PATH"`,
      '_', join(t.prefix, 'etc/profile.d/60-agy-android.sh')], {
      encoding: 'utf8',
      env: cleanEnv({ PREFIX: t.prefix, HOME: t.home, PATH: `${t.posixBin}:/usr/bin:/bin` }),
    }).split('\n');
    assert.equal(probe[0], join(t.home, 'android-sdk'));
    assert.equal(probe[1], join(t.home, 'android-sdk'));
    assert.equal(probe[2], join(t.home, 'android-sdk/ndk/27.0.1'));
    assert.equal(probe[3], join(t.prefix, 'lib/jvm/java-21-openjdk'));
    assert.equal(probe[4], join(t.home, 'flutter_sdk'));
    assert.equal(probe[5], join(t.home, '.gradle'));
    assert.equal(probe[6], join(t.prefix, 'share/tessdata'));
    assert.match(probe[7], new RegExp(join(t.home, 'flutter_sdk/bin')));
    assert.match(probe[7], new RegExp(join(t.prefix, 'lib/jvm/java-21-openjdk/bin')));
  } finally {
    rmSync(t.tmp, { recursive: true, force: true });
  }
});

/* ------------------------------------------------------------------ */
/* Passwd / resolv.conf / profile restore in agy-fix-paths             */
/* ------------------------------------------------------------------ */

function fixerFixture() {
  const t = makeTree();
  linkHostCommands(t.posixBin);
  // $PREFIX/bin/sh lets the fixer rewrite stub shebangs and still execute them.
  symlinkSync(SH, join(t.prefix, 'bin/sh'));
  writeExec(join(t.prefix, 'bin/python3'), '#!/bin/sh\nprintf \'0\\n\'\n');
  writeFileSync(join(t.prefix, 'libexec/agy/elf-prefix-fix.py'), '# test stub\n');
  return t;
}

function runFixer(t, extra = {}) {
  return spawnSync(BASH, [FIXER], {
    encoding: 'utf8',
    env: cleanEnv({ PREFIX: t.prefix, HOME: t.home, PATH: `${t.posixBin}`, ...extra }),
  });
}

test('agy-fix-paths restores 60-agy-android.sh and syncs passwd/resolv atomically and idempotently', () => {
  const t = fixerFixture();
  try {
    const uid = process.getuid();
    const user = execFileSync('id', ['-un'], { encoding: 'utf8' }).trim();
    const passwd = join(t.prefix, 'etc/passwd');
    const passwdOther = `other:x:4242:4242:o:/srv/other:/system/bin/sh`;
    writeFileSync(passwd, `root:x:0:0:root:/root:/system/bin/sh\n${user}:x:${uid}:${uid}:app:/srv/old-home:/system/bin/sh\n${passwdOther}\n`);
    const resolv = join(t.prefix, 'etc/resolv.conf');
    writeFileSync(resolv, 'nameserver 1.1.1.1\nnameserver 8.8.8.8\n');
    mkdirSync(join(t.home, 'etc'), { recursive: true });
    const systemResolv = join(t.home, 'etc/resolv.conf');
    writeFileSync(systemResolv, 'nameserver 9.9.9.9\n');

    const first = runFixer(t);
    assert.equal(first.status, 0, first.stderr + first.stdout);
    assert.equal(readFileSync(passwd, 'utf8').split('\n')[1], `${user}:x:${uid}:${uid}:app:${t.home}:/system/bin/sh`);
    assert.ok(readFileSync(passwd, 'utf8').includes(passwdOther));
    assert.equal(readFileSync(resolv, 'utf8'), 'nameserver 9.9.9.9\n');
    assert.equal(readFileSync(join(t.prefix, 'etc/profile.d/60-agy-android.sh'), 'utf8'), ANDROID);

    const passwdStat = statSync(passwd, { bigint: true }).mtimeNs;
    const resolvStat = statSync(resolv, { bigint: true }).mtimeNs;
    const second = runFixer(t);
    assert.equal(second.status, 0, second.stderr + second.stdout);
    assert.match(second.stdout, /agy-fix-paths: rewrote 0 file\(s\)/);
    assert.equal(statSync(passwd, { bigint: true }).mtimeNs, passwdStat);
    assert.equal(statSync(resolv, { bigint: true }).mtimeNs, resolvStat);

    // Passwd-only change counts exactly one file, then settles at zero again.
    writeFileSync(passwd, `root:x:0:0:root:/root:/system/bin/sh\n${user}:x:${uid}:${uid}:app:/srv/again:/system/bin/sh\n${passwdOther}\n`);
    const passwdOnly = runFixer(t);
    assert.match(passwdOnly.stdout, /agy-fix-paths: rewrote 1 file\(s\)/);
    assert.ok(readFileSync(passwd, 'utf8').includes(`app:${t.home}:/system/bin/sh`));
    assert.match(runFixer(t).stdout, /agy-fix-paths: rewrote 0 file\(s\)/);

    // A new system DNS value syncs once; invalid/missing sources keep the target.
    writeFileSync(systemResolv, 'nameserver 10.0.0.1\n');
    const dnsChange = runFixer(t);
    assert.match(dnsChange.stdout, /agy-fix-paths: rewrote 1 file\(s\)/);
    assert.equal(readFileSync(resolv, 'utf8'), 'nameserver 10.0.0.1\n');
    writeFileSync(systemResolv, '# no nameserver here\n');
    const invalid = runFixer(t);
    assert.match(invalid.stdout, /agy-fix-paths: rewrote 0 file\(s\)/);
    assert.equal(readFileSync(resolv, 'utf8'), 'nameserver 10.0.0.1\n');
    rmSync(systemResolv);
    assert.match(runFixer(t).stdout, /agy-fix-paths: rewrote 0 file\(s\)/);
    assert.equal(readFileSync(resolv, 'utf8'), 'nameserver 10.0.0.1\n');

    // Deleted profile is restored byte-for-byte (delete-and-rebuild case).
    rmSync(join(t.prefix, 'etc/profile.d/60-agy-android.sh'));
    const restored = runFixer(t);
    assert.equal(restored.status, 0, restored.stderr + restored.stdout);
    assert.equal(readFileSync(join(t.prefix, 'etc/profile.d/60-agy-android.sh'), 'utf8'), ANDROID);
  } finally {
    rmSync(t.tmp, { recursive: true, force: true });
  }
});

test('agy-fix-paths does not create a missing passwd or overwrite resolv without a source', () => {
  const t = fixerFixture();
  try {
    const resolv = join(t.prefix, 'etc/resolv.conf');
    writeFileSync(resolv, 'nameserver 1.1.1.1\n');
    const r = runFixer(t);
    assert.equal(r.status, 0, r.stderr + r.stdout);
    assert.equal(existsSync(join(t.prefix, 'etc/passwd')), false);
    assert.equal(readFileSync(resolv, 'utf8'), 'nameserver 1.1.1.1\n');
  } finally {
    rmSync(t.tmp, { recursive: true, force: true });
  }
});

/* ------------------------------------------------------------------ */
/* TMPDIR                                                              */
/* ------------------------------------------------------------------ */

function block(source, begin, end) {
  const start = source.indexOf(begin);
  const stop = source.indexOf(end, start + begin.length);
  assert.ok(start >= 0 && stop > start);
  return source.slice(start + begin.length, stop).trimEnd();
}

test('00-env and the bash wrapper keep a writable TMPDIR and fall back clearly otherwise', () => {
  const t = makeTree();
  try {
    const envBlock = block(readRel('app/assets/env/overlay/etc/profile.d/00-env.sh'),
      '# AGY-CORE-ENV-BEGIN', '# AGY-CORE-ENV-END');
    const wrapperBlock = block(readRel('app/assets/env/overlay/bin/bash'),
      '# AGY-CORE-ENV-BEGIN', '# AGY-CORE-ENV-END');
    assert.equal(envBlock, wrapperBlock);
    assert.match(envBlock, /AGY-TMPDIR/);

    const notDir = join(t.tmp, 'not-a-directory');
    writeFileSync(notDir, 'x');

    const probeEnv = (tmpdirValue) => spawnSync(BASH, ['-c', `. "$1"; printf '%s' "$TMPDIR"`, '_', PROFILE], {
      encoding: 'utf8',
      env: cleanEnv({ PREFIX: t.prefix, HOME: t.home, TMPDIR: tmpdirValue, PATH: `${t.posixBin}:/system/bin:/usr/bin:/bin` }),
    }).stdout;
    assert.equal(probeEnv(t.tmpDir), t.tmpDir);
    assert.equal(probeEnv(notDir), join(t.prefix, 'tmp'));

    // The wrapper execs $PREFIX/bin/bash.bin; print what TMPDIR it exported.
    writeExec(join(t.prefix, 'bin/bash.bin'), '#!/bin/sh\nprintf \'%s\' "$TMPDIR"\n');
    const wrapperTmp = (tmpdirValue) => spawnSync(SH, [WRAPPER], {
      encoding: 'utf8',
      env: cleanEnv({ PREFIX: t.prefix, HOME: t.home, TMPDIR: tmpdirValue, PATH: `${t.posixBin}:/system/bin:/usr/bin:/bin` }),
    }).stdout;
    assert.equal(wrapperTmp(t.tmpDir), t.tmpDir);
    assert.equal(wrapperTmp(notDir), join(t.prefix, 'tmp'));
  } finally {
    rmSync(t.tmp, { recursive: true, force: true });
  }
});

/* ------------------------------------------------------------------ */
/* git bridge: TLS + preload chain + TMPDIR                            */
/* ------------------------------------------------------------------ */

const hasClang = spawnSync('clang', ['--version']).status === 0;

test('git bridge exports the full GIT/CA environment, keeps the preload chain and honors TMPDIR', { skip: !hasClang }, () => {
  const t = makeTree();
  try {
    linkHostCommands(t.prefix + '/bin');
    // Two tiny valid preload objects; empty files break the Android linker.
    const src = join(t.tmp, 'probe.c');
    const lib = join(t.tmp, 'libprobe.so');
    writeFileSync(src, 'int agy_probe(void){return 7;}\n');
    execFileSync('clang', ['-shared', '-fPIC', '-nostdlib', '-o', lib, src], { encoding: 'utf8' });
    writeFileSync(join(t.prefix, 'lib/liblse_compat.so'), readFileSync(lib));
    writeFileSync(join(t.prefix, 'lib/libtermux-exec.so'), readFileSync(lib));
    symlinkSync(BASH, join(t.prefix, 'bin/bash'));

    writeExec(join(t.prefix, 'bin/git'), `#!${SYS_SH}
echo "git version 2.0"
printf 'ENV GIT_SSL_CAINFO=%s\\n' "$GIT_SSL_CAINFO"
printf 'ENV GIT_CONFIG_NOSYSTEM=%s\\n' "$GIT_CONFIG_NOSYSTEM"
printf 'ENV GIT_ATTR_NOSYSTEM=%s\\n' "$GIT_ATTR_NOSYSTEM"
printf 'ENV GIT_TEMPLATE_DIR=%s\\n' "$GIT_TEMPLATE_DIR"
printf 'ENV GIT_EXEC_PATH=%s\\n' "$GIT_EXEC_PATH"
printf 'ENV LD_PRELOAD=%s\\n' "$LD_PRELOAD"
printf 'ENV TMPDIR=%s\\n' "$TMPDIR"
`);
    const baseEnv = {
      PREFIX: t.prefix, HOME: t.home, AGY_LANG: 'en', TMPDIR: t.tmpDir,
      LD_PRELOAD: '/system/lib64/libm.so',
    };
    const r = runTool(['verify', 'git'], cleanEnv(baseEnv));
    assert.equal(r.status, 0, r.stderr + r.stdout);
    assert.match(r.stdout, /@@ok git git version 2\.0/);
    const bridge = readFileSync(join(t.rb, 'git'), 'utf8');
    assert.match(bridge, /GIT_SSL_CAINFO/);
    assert.match(bridge, /GIT_CONFIG_NOSYSTEM/);
    assert.match(bridge, /GIT_ATTR_NOSYSTEM/);
    assert.match(bridge, /GIT_TEMPLATE_DIR/);
    assert.match(bridge, /GIT_EXEC_PATH/);
    assert.match(bridge, /liblse_compat\.so/);

    const runBridge = (extra) => spawnSync(SH, [join(t.rb, 'git')], {
      encoding: 'utf8',
      env: cleanEnv({ ...baseEnv, ...extra }),
    });
    const out = runBridge({}).stdout;
    assert.match(out, new RegExp(`ENV GIT_SSL_CAINFO=${t.prefix}/etc/tls/cert\\.pem`));
    assert.match(out, /ENV GIT_CONFIG_NOSYSTEM=1/);
    assert.match(out, /ENV GIT_ATTR_NOSYSTEM=1/);
    assert.match(out, new RegExp(`ENV GIT_TEMPLATE_DIR=${t.prefix}/share/git-core/templates`));
    assert.match(out, new RegExp(`ENV GIT_EXEC_PATH=${t.prefix}/libexec/git-core`));
    assert.match(out, new RegExp(`ENV TMPDIR=${t.tmpDir}`));
    const preload = out.split('\n').find(l => l.startsWith('ENV LD_PRELOAD=')).slice('ENV LD_PRELOAD='.length);
    const entries = preload.split(':');
    assert.equal(entries[0], join(t.prefix, 'lib/liblse_compat.so'));
    assert.equal(entries.filter(e => e === join(t.prefix, 'lib/libtermux-exec.so')).length, 1);
    assert.ok(entries.includes('/system/lib64/libm.so'));

    // A duplicate inherited termux-exec stays unique; bad TMPDIR falls back.
    const notDir = join(t.tmp, 'not-a-directory');
    writeFileSync(notDir, 'x');
    const dedup = runBridge({ LD_PRELOAD: `/system/lib64/libm.so:${t.prefix}/lib/libtermux-exec.so` }).stdout;
    const preload2 = dedup.split('\n').find(l => l.startsWith('ENV LD_PRELOAD=')).slice('ENV LD_PRELOAD='.length);
    assert.equal(preload2.split(':').filter(e => e === join(t.prefix, 'lib/libtermux-exec.so')).length, 1);
    const badTmp = runBridge({ TMPDIR: notDir }).stdout;
    assert.match(badTmp, new RegExp(`ENV TMPDIR=${t.prefix}/tmp`));
  } finally {
    rmSync(t.tmp, { recursive: true, force: true });
  }
});

test('BRIDGED includes git so verify/install/selfheal refresh its bridge', () => {
  const tools = readRel('app/assets/web/agy_tools.sh');
  const m = /^BRIDGED="([^"]+)"/m.exec(tools);
  assert.ok(m);
  assert.ok(m[1].split(/\s+/).includes('git'));
  assert.match(tools, /export GIT_SSL_CAINFO="\\\$PREFIX\/etc\/tls\/cert\.pem"/);
});

/* ------------------------------------------------------------------ */
/* verify messages for missing tools                                   */
/* ------------------------------------------------------------------ */

test('verify reports actionable commands for missing gradle, JDK and AGP cache', () => {
  const t = makeTree();
  try {
    linkHostCommands(t.prefix + '/bin');
    const env = cleanEnv({ PREFIX: t.prefix, HOME: t.home, AGY_LANG: 'en', TMPDIR: t.tmpDir });
    const gradle = runTool(['verify', 'gradle'], env);
    assert.equal(gradle.status, 1);
    assert.match(gradle.stdout, /@@fail gradle gradle not installed; run agy_tools\.sh gradle auto/);
    assert.doesNotMatch(gradle.stdout + gradle.stderr, /timed out|failed to run command/);

    const jvm = runTool(['verify', 'jvm'], env);
    assert.equal(jvm.status, 1);
    assert.match(jvm.stdout, /@@fail jvm no usable JDK found; install one: agy_tools\.sh install openjdk-21/);

    const agp = runTool(['verify', 'agp'], env);
    assert.equal(agp.status, 1);
    assert.match(agp.stdout, /@@fail agp no AGP artifacts in the Gradle cache; install one: agy_tools\.sh agp auto/);

    // verify created the shared Android profile as a side effect.
    assert.equal(readFileSync(join(t.prefix, 'etc/profile.d/60-agy-android.sh'), 'utf8'), ANDROID);
  } finally {
    rmSync(t.tmp, { recursive: true, force: true });
  }
});

/* ------------------------------------------------------------------ */
/* Seed package self-heal + status                                     */
/* ------------------------------------------------------------------ */

function seedFixture() {
  const t = makeTree();
  writeExec(join(t.prefix, 'bin/agy-fix-paths'), '#!/bin/sh\necho "agy-fix-paths: rewrote 0 file(s)"\n');
  writeExec(join(t.prefix, 'bin/agy-notify'), '#!/bin/sh\nprintf \'%s\\n\' "$*" >> "$NOTIFY_LOG"\n');
  writeExec(join(t.fakeBin, 'pkg'), `#!/bin/sh
printf '%s\\n' "$*" >> "$PKG_LOG"
if [ "$1" = update ]; then echo "All packages up to date"; exit 0; fi
if [ "$PKG_MODE" = fail ]; then echo "pkg: error: brotli: prefix/ELF rewrite failed" >&2; exit 1; fi
if [ "$PKG_MODE" = sleep ]; then sleep 5; exit 0; fi
last=""
for a in "$@"; do last="$a"; done
mkdir -p "$AGY_TEST_PREFIX/var/lib/pkg/installed"
printf 'name=%s\\nversion=1\\n' "$last" > "$AGY_TEST_PREFIX/var/lib/pkg/installed/$last.meta"
echo "Setting up $last ..."
`);
  writeExec(join(t.fakeBin, 'python'), `#!/bin/sh
if [ "$1" = -c ] && [ "$PIL_OK" = 1 ]; then exit 0; fi
echo "ModuleNotFoundError: No module named PIL" >&2
exit 1
`);
  return {
    ...t,
    notifyLog: join(t.tmp, 'notify.log'),
    pkgLog: join(t.tmp, 'pkg.log'),
    seedState: join(t.home, '.agy-env-seeds.properties'),
    seedLog: join(t.home, 'env-seed-install.log'),
  };
}
function seedEnv(f, extra = {}) {
  return cleanEnv({
    PREFIX: f.prefix, HOME: f.home, AGY_LANG: 'en',
    PATH: `${f.fakeBin}:${process.env.PATH}`,
    PKG_LOG: f.pkgLog, NOTIFY_LOG: f.notifyLog, AGY_TEST_PREFIX: f.prefix,
    PKG_MODE: 'ok', PIL_OK: '0', ...extra,
  });
}

test('selfheal retries a pending python-pillow seed, verifies it, records success and skips it next time', () => {
  const f = seedFixture();
  try {
    writeFileSync(f.seedState, 'python-pillow.status=pending-retry\npython-pillow.lastAttempt=1700000000\n');
    const first = runTool(['selfheal', ''], seedEnv(f));
    assert.equal(first.status, 0, first.stderr + first.stdout);
    assert.match(first.stdout, /@@seed python-pillow success/);
    const state = readFileSync(f.seedState, 'utf8');
    assert.match(state, /^python-pillow\.status=success$/m);
    assert.doesNotMatch(state, /lastAttempt/);
    assert.match(readFileSync(f.pkgLog, 'utf8'), /install -y python-pillow/);
    assert.match(readFileSync(f.seedLog, 'utf8'), /selfheal retry seed=python-pillow/);
    assert.match(readFileSync(f.seedLog, 'utf8'), /Setting up python-pillow/);
    assert.match(readFileSync(f.notifyLog, 'utf8'), /post .*python-pillow/);

    rmSync(f.pkgLog);
    const second = runTool(['selfheal', ''], seedEnv(f));
    assert.equal(second.status, 0, second.stderr + second.stdout);
    assert.match(second.stdout, /@@selfheal seeds 0/);
    assert.equal(existsSync(f.pkgLog), false);
    assert.match(readFileSync(f.seedState, 'utf8'), /^python-pillow\.status=success$/m);
  } finally {
    rmSync(f.tmp, { recursive: true, force: true });
  }
});

test('selfheal records a readable failure, warns, notifies and later retries it to success', () => {
  const f = seedFixture();
  try {
    writeFileSync(f.seedState, 'python-pillow.status=installing\npython-pillow.lastAttempt=old\n');
    const failed = runTool(['selfheal', ''], seedEnv(f, { PKG_MODE: 'fail' }));
    assert.equal(failed.status, 0, failed.stderr + failed.stdout);
    assert.match(failed.stdout, /@@warn seed python-pillow failed: .*prefix\/ELF rewrite failed/);
    const state = readFileSync(f.seedState, 'utf8');
    assert.match(state, /^python-pillow\.status=failed: .*prefix\/ELF rewrite failed/m);
    assert.doesNotMatch(state, /lastAttempt/);
    assert.match(readFileSync(f.notifyLog, 'utf8'), /failed/);
    assert.match(readFileSync(f.seedLog, 'utf8'), /brotli: prefix\/ELF rewrite failed/);

    rmSync(f.pkgLog);
    const retried = runTool(['selfheal', ''], seedEnv(f));
    assert.equal(retried.status, 0, retried.stderr + retried.stdout);
    assert.match(retried.stdout, /@@seed python-pillow success/);
    assert.match(readFileSync(f.pkgLog, 'utf8'), /install -y python-pillow/);
    assert.match(readFileSync(f.seedState, 'utf8'), /^python-pillow\.status=success$/m);
  } finally {
    rmSync(f.tmp, { recursive: true, force: true });
  }
});

test('selfheal bounds a hanging pkg install with timeout and reports it', () => {
  const f = seedFixture();
  try {
    writeFileSync(f.seedState, 'python-pillow.status=pending-network\n');
    const started = Date.now();
    const r = runTool(['selfheal', ''], seedEnv(f, { PKG_MODE: 'sleep', AGY_SEED_INSTALL_TIMEOUT: '1', AGY_SEED_UPDATE_TIMEOUT: '1' }));
    const elapsed = Date.now() - started;
    assert.equal(r.status, 0, r.stderr + r.stdout);
    assert.ok(elapsed < 15000, `timeout took ${elapsed}ms`);
    assert.match(r.stdout, /@@warn seed python-pillow failed: timed out after 1s/);
    assert.match(readFileSync(f.seedState, 'utf8'), /^python-pillow\.status=failed: timed out after 1s$/m);
  } finally {
    rmSync(f.tmp, { recursive: true, force: true });
  }
});

test('selfheal treats a missing seed state file as no-op and recognises an already working seed', () => {
  const f = seedFixture();
  try {
    const missing = runTool(['selfheal', ''], seedEnv(f));
    assert.equal(missing.status, 0, missing.stderr + missing.stdout);
    assert.match(missing.stdout, /@@selfheal seeds 0/);
    assert.equal(existsSync(f.seedState), false);
    assert.equal(existsSync(f.pkgLog), false);
    assert.doesNotMatch(missing.stdout, /@@warn seed/);

    writeFileSync(f.seedState, 'python-pillow.status=legacy-state\n');
    const already = runTool(['selfheal', ''], seedEnv(f, { PIL_OK: '1' }));
    assert.equal(already.status, 0, already.stderr + already.stdout);
    assert.match(already.stdout, /@@seed python-pillow success/);
    assert.equal(existsSync(f.pkgLog), false);
    assert.match(readFileSync(f.seedState, 'utf8'), /^python-pillow\.status=success$/m);
  } finally {
    rmSync(f.tmp, { recursive: true, force: true });
  }
});

test('op_status prints @@seed with spaced values and a missing file is harmless', () => {
  const t = makeTree();
  try {
    const env = cleanEnv({ PREFIX: t.prefix, HOME: t.home, AGY_LANG: 'en', PATH: `${t.posixBin}:/system/bin:/usr/bin:/bin` });
    writeFileSync(join(t.home, '.agy-env-seeds.properties'),
      'python-pillow.status=failed: prefix/ELF rewrite failed\npython-pillow.lastAttempt=1\nfoo.status=pending-retry\n');
    const r = runTool(['status', ''], env);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /^@@seed python-pillow failed: prefix\/ELF rewrite failed$/m);
    assert.match(r.stdout, /^@@seed foo pending-retry$/m);
    assert.match(r.stdout, /@@done/);

    rmSync(join(t.home, '.agy-env-seeds.properties'));
    const empty = runTool(['status', ''], env);
    assert.equal(empty.status, 0, empty.stderr);
    assert.doesNotMatch(empty.stdout, /@@seed /);
  } finally {
    rmSync(t.tmp, { recursive: true, force: true });
  }
});

/* ------------------------------------------------------------------ */
/* Shizuku op                                                          */
/* ------------------------------------------------------------------ */

function shizukuFixture() {
  const t = makeTree();
  linkHostCommands(t.posixBin);
  writeExec(join(t.fakeBin, 'rish'), `#!/bin/sh
case "\${RISH_MODE:-ok}" in
  ok) echo "uid=2000(shell) gid=2000(shell) groups=2000(shell)"; exit 0 ;;
  denied) echo "Shizuku permission not granted" >&2; exit 1 ;;
  stopped) echo "Shizuku service not running" >&2; exit 1 ;;
  timeout) sleep 5; exit 0 ;;
  weird) echo "something else" >&2; exit 3 ;;
esac
`);
  writeExec(join(t.fakeBin, 'am'), `#!/bin/sh
printf '%s\\n' "$*" >> "$AM_LOG"
if [ "\${AM_MODE:-ok}" = fail ]; then echo "Error: Activity not started"; exit 0; fi
echo "Starting: Intent { act=android.intent.action.MAIN pkg=moe.shizuku.privileged.api }"
exit 0
`);
  return { ...t, amLog: join(t.tmp, 'am.log') };
}
function shizukuEnv(f, extra = {}) {
  return cleanEnv({
    PREFIX: f.prefix, HOME: f.home, AGY_LANG: 'en',
    PATH: `${f.fakeBin}:${f.posixBin}:/system/bin`, AM_LOG: f.amLog, AGY_SHIZUKU_TIMEOUT: '1',
    ...extra,
  });
}

test('op_shizuku classifies ok, unauthorized, service-stopped, timeout, error and missing rish', () => {
  const f = shizukuFixture();
  try {
    const cases = [
      ['ok', '@@shizuku state=ok reason=connected'],
      ['denied', '@@shizuku state=unauthorized reason=permission-not-granted'],
      ['stopped', '@@shizuku state=service-stopped reason=shizuku-service-not-running'],
      ['timeout', '@@shizuku state=timeout reason=rish-command-timed-out-after-1s'],
      ['weird', '@@shizuku state=error reason=rish-exit-3'],
    ];
    for (const [mode, line] of cases) {
      const r = runTool(['shizuku', 'status'], shizukuEnv(f, { RISH_MODE: mode }));
      assert.equal(r.status, 0, r.stderr + r.stdout);
      assert.ok(r.stdout.includes(line), `mode ${mode}: ${r.stdout}`);
      assert.match(r.stdout, /Troubleshooting: /);
    }
    const missing = runTool(['shizuku', 'status'], shizukuEnv(f, {
      PATH: `${f.emptyBin}:${f.posixBin}:/system/bin`,
    }));
    assert.equal(missing.status, 0, missing.stderr + missing.stdout);
    assert.match(missing.stdout, /^@@shizuku state=unavailable reason=rish-missing$/m);
  } finally {
    rmSync(f.tmp, { recursive: true, force: true });
  }
});

test('op_shizuku open launches the Shizuku package via am and reports failure readably', () => {
  const f = shizukuFixture();
  try {
    const ok = runTool(['shizuku', 'open'], shizukuEnv(f));
    assert.match(ok.stdout, /@@shizuku_open ok/);
    assert.equal(readFileSync(f.amLog, 'utf8').trim(),
      'start -a android.intent.action.MAIN -c android.intent.category.LAUNCHER -p moe.shizuku.privileged.api');

    const failed = runTool(['shizuku', 'open'], shizukuEnv(f, { AM_MODE: 'fail' }));
    assert.equal(failed.status, 0, failed.stderr + failed.stdout);
    assert.match(failed.stdout, /@@shizuku_open failed/);
    assert.match(failed.stdout, /moe\.shizuku\.privileged\.api/);
  } finally {
    rmSync(f.tmp, { recursive: true, force: true });
  }
});

test('shizuku dispatch and bridge content are present in the script', () => {
  const tools = readRel('app/assets/web/agy_tools.sh');
  assert.match(tools, /^\s*shizuku\)\s+op_shizuku ;;/m);
  assert.match(tools, /^op_shizuku\(\)/m);
  assert.match(tools, /timeout "\$tmo" "\$rish_bin" -c id/);
});

/* ------------------------------------------------------------------ */
/* Tools UI (JS executed in a minimal DOM harness)                     */
/* ------------------------------------------------------------------ */

function mountToolsUi(responder, opts = {}) {
  const calls = [];
  const jobs = [];
  let alerts = 0;
  const storeMap = new Map(Object.entries(opts.storage || {}));
  const root = {
    isConnected: true,
    innerHTML: '',
    addEventListener(_, handler) { this.click = handler; },
    setAttribute() {},
    querySelector() { return null; },
    querySelectorAll() { return []; },
  };
  let created = 0;
  const window = {
    addEventListener() {},
    __agyI18n: { getLanguage: () => 'en' },
    AgyTools: {
      start(op, arg) {
        const id = calls.length + 1;
        calls.push([op, arg]);
        jobs.push(responder(op, arg).slice());
        return String(id);
      },
      read(id) {
        const list = jobs[Number(id) - 1] || [];
        const r = list.length ? list.shift() : { rc: '0' };
        return JSON.stringify(r);
      },
      openShizuku: opts.openShizuku || (() => false),
    },
  };
  const element = () => ({
    style: {}, setAttribute() {}, appendChild() {}, addEventListener() {},
    querySelector() { return null; }, querySelectorAll() { return []; },
    remove() {}, focus() {}, select() {},
  });
  const document = {
    addEventListener() {},
    querySelector: () => null,
    createElement: () => { created += 1; return created === 1 ? root : element(); },
    body: { appendChild() {} },
    scrollingElement: { scrollTop: 0, addEventListener() {}, removeEventListener() {} },
    documentElement: { scrollTop: 0, addEventListener() {}, removeEventListener() {} },
    execCommand: () => false,
  };
  runInNewContext(TOOLS_JS, {
    window, document,
    localStorage: {
      getItem: k => (storeMap.has(k) ? storeMap.get(k) : null),
      setItem: (k, v) => storeMap.set(k, String(v)),
      removeItem: k => storeMap.delete(k),
    },
    navigator: {},
    alert: () => { alerts += 1; },
    setTimeout: () => 0,
    clearTimeout() {},
    console,
  });
  const host = { innerHTML: '', appendChild() {} };
  window.__agyToolsMount(host);
  const click = (act) => {
    const btn = {
      disabled: false,
      matches: () => false,
      getAttribute: name => (name === 'data-act' ? act : null),
      closest: sel => (sel === 'button,input' ? btn : null),
    };
    root.click({ target: { closest: sel => (sel === 'button,input' ? btn : null) } });
  };
  return { root, calls, click, alerts: () => alerts, storage: storeMap };
}

test('Tools UI warns about failed seeds, repairs on demand and shows the new status', () => {
  const cache = {
    agyToolsCache: JSON.stringify({
      v: 3, t: Date.now(), status: {},
      special: { cmdline: false, platforms: {}, buildtools: {}, ndk: [], flutter: false, sdkhome: null, stubs: [], gradle: '', agp: '', gradlecached: [], agpcached: [] },
      checks: {}, seeds: { 'python-pillow': 'failed: prefix/ELF rewrite failed' }, hasIndex: true,
    }),
  };
  const ui = mountToolsUi((op) => {
    if (op === 'selfheal') return [{ rc: '0', log: '@@selfheal seeds 1\n@@done\n' }];
    if (op === 'status') return [{ rc: '0', log: '@@seed python-pillow success\n@@done\n' }];
    if (op === 'verify') return [{ rc: '0', log: '@@ok pillow ok\n@@verified 1 0\n@@done\n' }];
    return [{ rc: '0', log: '@@done\n' }];
  }, { storage: cache });
  assert.match(ui.root.innerHTML, /Seed packages are not ready/);
  assert.match(ui.root.innerHTML, /prefix\/ELF rewrite failed/);
  assert.match(ui.root.innerHTML, /data-act="selfheal"/);
  ui.click('selfheal');
  assert.ok(ui.calls.some(c => c[0] === 'selfheal'));
  assert.ok(ui.calls.some(c => c[0] === 'status'));
  assert.match(ui.root.innerHTML, /Seed packages are ready/);
  assert.match(ui.root.innerHTML, /python-pillow/);
  const saved = JSON.parse(ui.storage.get('agyToolsCache'));
  assert.equal(saved.v, 3);
  assert.equal(saved.seeds['python-pillow'], 'success');
});

test('Tools UI has visible Shizuku controls, parses status and never uses alert', () => {
  const ui = mountToolsUi((op) => {
    if (op === 'shizuku') {
      return [{ rc: '0', log: '@@shizuku state=unauthorized reason=permission-not-granted\n@@done\n' }];
    }
    if (op === 'status') return [{ rc: '0', log: '@@done\n' }];
    return [{ rc: '0', log: '@@done\n' }];
  });
  assert.match(ui.root.innerHTML, /Shizuku/);
  assert.match(ui.root.innerHTML, /Check Shizuku status/);
  assert.match(ui.root.innerHTML, /Open Shizuku/);
  assert.match(ui.root.innerHTML, /data-act="shizuku-status"/);
  assert.match(ui.root.innerHTML, /data-act="shizuku-open"/);

  ui.click('shizuku-status');
  assert.deepEqual(ui.calls.find(c => c[0] === 'shizuku'), ['shizuku', 'status']);
  assert.match(ui.root.innerHTML, /Not authorized/);
  assert.match(ui.root.innerHTML, /Shizuku has not authorized this app/);

  ui.click('shizuku-open');
  assert.match(ui.root.innerHTML, /openShizuku\(\) interface is unavailable/);
  assert.equal(ui.alerts(), 0);
});

test('Tools UI calls native openShizuku() and shows the manual follow-up guidance', () => {
  let opened = 0;
  const ui = mountToolsUi(() => [{ rc: '0', log: '@@done\n' }], {
    openShizuku: () => { opened += 1; return true; },
  });
  ui.click('shizuku-open');
  assert.equal(opened, 1);
  assert.match(ui.root.innerHTML, /Requested to open the Shizuku app/);
  assert.equal(ui.alerts(), 0);
  assert.match(TOOLS_JS, /CACHE_VER = 3/);
  assert.match(TOOLS_JS, /\^@@seed /);
});
