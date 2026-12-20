import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { execFileSync as run } from 'node:child_process';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const root = fileURLToPath(new URL('../..', import.meta.url));
const read = path => readFileSync(`${root}/${path}`, 'utf8');
const fixer = read('app/assets/env/overlay/bin/agy-fix-paths');
const wrapper = read('app/assets/env/overlay/bin/bash');
const profile = read('app/assets/env/overlay/etc/profile.d/00-env.sh');
const jvm = read('app/assets/env/overlay/etc/profile.d/65-agy-jvm.sh');
const android = read('app/assets/env/overlay/etc/profile.d/60-agy-android.sh');
const tools = read('app/assets/web/agy_tools.sh');

function block(source, begin, end) {
  const start = source.indexOf(begin);
  const stop = source.indexOf(end, start + begin.length);
  assert.ok(start >= 0 && stop > start, `missing managed block ${begin}`);
  return source.slice(start + begin.length, stop).trimEnd();
}

test('agy-fix-paths embeds the authoritative profile and bash wrappers', () => {
  assert.equal(block(fixer, "<<'ENVPROFILE' || failed=1\n", '\nENVPROFILE'), profile.trimEnd());
  assert.equal(block(fixer, "<<'JVMPROFILE' || failed=1\n", '\nJVMPROFILE'), jvm.trimEnd());
  assert.equal(block(fixer, "<<'ANDROIDPROFILE' || failed=1\n", '\nANDROIDPROFILE'), android.trimEnd());
  assert.equal(block(fixer, "<<'BASHWRAPPER' || failed=1\n", '\nBASHWRAPPER'), wrapper.trimEnd());
});

test('path repair delegates ELF work and retains errors and env -S shebang arguments', () => {
  assert.ok(fixer.includes('python3" "$fixer" -- "${targets[@]}"'));
  assert.doesNotMatch(fixer, /elf-prefix-fix\.py[^\n]*\|\|\s*echo/);
  assert.match(fixer, /usr\/bin\/env\(\[\[:blank:\]\]\|\$\)/);
  assert.match(fixer, /files\/usr\(\[\^a-zA-Z0-9_\.-\]\|\$\)/);
  assert.match(wrapper, /\$HOME\/runtime\/bin/);
  assert.match(wrapper, /LD_PRELOAD/);
  assert.match(profile, /\$HOME\/runtime\/bin/);
  assert.match(profile, /liblse_compat\.so/);
});

test('tools script has one fetch source and merges package stats from every repo', () => {
  const retry = tools.slice(tools.indexOf('pkg_retry() {'), tools.indexOf('\nindex_fresh()'));
  assert.doesNotMatch(retry, /AGY_PKG_FETCH_EOF|fetch_dst/);
  assert.match(tools, /repo\.\*\.tsv/);
  assert.ok(tools.includes('deb_cmp(candidate[0], current[0]) > 0'));
  assert.match(tools, /op_selfheal\(\)[\s\S]*agy-fix-paths/);
});

test('path repair preserves env -S arguments and maps files/usr separately from files root', () => {
  const temp = mkdtempSync(join(tmpdir(), 'agy-path-tools-'));
  try {
    const prefix = join(temp, 'data/user/0/com.example.fixture/files/usr');
    const bin = join(prefix, 'bin');
    const helper = join(prefix, 'libexec/agy');
    const home = join(temp, 'data/user/0/com.example.fixture/files/home');
    mkdirSync(bin, { recursive: true });
    mkdirSync(helper, { recursive: true });
    mkdirSync(home, { recursive: true });
    writeFileSync(join(bin, 'python3'), '#!/bin/sh\nprintf \'0\\n\'\n', { mode: 0o755 });
    writeFileSync(join(helper, 'elf-prefix-fix.py'), '# test stub\\n');
    const target = join(temp, 'sample-script');
    writeFileSync(target, '#!/usr/bin/env -S python3 -I\n# /data/data/com.termux/files/usr/lib/pkg\n# /data/data/com.termux/files/etc/config\n');
    const output = execFileSync('bash', ['app/assets/env/overlay/bin/agy-fix-paths', target], {
      cwd: root, encoding: 'utf8', env: { ...process.env, PREFIX: prefix, HOME: home },
    });
    const fixed = readFileSync(target, 'utf8');
    assert.ok(fixed.startsWith(`#!${prefix}/bin/env -S python3 -I\n`));
    assert.ok(fixed.includes(`${prefix}/lib/pkg`));
    assert.ok(fixed.includes(`${home}/etc/config`));
    assert.match(output, /agy-fix-paths: rewrote [1-9][0-9]* file\(s\)/);
    const second = execFileSync('bash', ['app/assets/env/overlay/bin/agy-fix-paths', target], {
      cwd: root, encoding: 'utf8', env: { ...process.env, PREFIX: prefix, HOME: home },
    });
    assert.match(second, /agy-fix-paths: rewrote 0 file\(s\)/);
    assert.equal(readFileSync(target, 'utf8'), fixed);
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
});

test('staged Tools file hands off to the authoritative web copy', () => {
  const temp = mkdtempSync(join(tmpdir(), 'agy-tools-handoff-'));
  try {
    const home = join(temp, 'home');
    const stagedDir = join(home, 'agy-tools');
    const webDir = join(home, 'web');
    mkdirSync(stagedDir, { recursive: true });
    mkdirSync(webDir, { recursive: true });
    writeFileSync(join(webDir, 'agy_tools.sh'), '#!/bin/bash\nprintf \'WEB_SOURCE:%s\\n\' "$1"\n', { mode: 0o755 });
    writeFileSync(join(stagedDir, 'agy-tools.sh'), tools, { mode: 0o755 });
    const result = execFileSync('bash', [join(stagedDir, 'agy-tools.sh'), 'handoff-fixture'], {
      encoding: 'utf8', env: { ...process.env, HOME: home, PREFIX: join(temp, 'unused-prefix') },
    });
    assert.equal(result.trim(), 'WEB_SOURCE:handoff-fixture');
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
});

test('op_pkgstats selects highest Debian repository version', () => {
  const temp = mkdtempSync(join(tmpdir(), 'agy-pkgstats-'));
  try {
    const home = join(temp, 'home');
    const prefix = join(temp, 'prefix');
    const installed = join(prefix, 'var/lib/pkg/installed');
    const index = join(prefix, 'var/lib/pkg/index');
    mkdirSync(installed, { recursive: true });
    mkdirSync(index, { recursive: true });
    writeFileSync(join(installed, 'demo.meta'), 'name=demo\nversion=1.9.0\n');
    writeFileSync(join(installed, 'newer.meta'), 'name=newer\nversion=3.0.0\n');
    const row = (name, version, size) => [name, version, '', '', '', '', '', '', '', size, ''].join('\t') + '\n';
    writeFileSync(join(index, 'repo.1.tsv'), row('demo', '1.10.0', 111) + row('newer', '2.9.0', 222));
    writeFileSync(join(index, 'repo.90.tsv'), row('demo', '1.11.0', 333) + row('newer', '2.99.0', 444));
    const output = execFileSync('bash', [fileURLToPath(new URL('../../app/assets/web/agy_tools.sh', import.meta.url)), 'pkgstats'], {
      cwd: root, encoding: 'utf8', env: { ...process.env, HOME: home, PREFIX: prefix },
    });
    const report = JSON.parse(output.trim().split('\n').at(-1));
    assert.equal(report.rc, '0');
    assert.equal(report.count, 1);
    assert.equal(report.bytes, 333);
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
});

test('all updated shell entry points pass bash -n individually', () => {
  for (const path of [
    'app/assets/env/overlay/bin/agy-fix-paths',
    'app/assets/env/overlay/bin/bash',
    'app/assets/env/overlay/etc/profile.d/00-env.sh',
    'app/assets/env/overlay/etc/profile.d/60-agy-android.sh',
    'app/assets/env/overlay/etc/profile.d/65-agy-jvm.sh',
    'app/assets/env/overlay/bin/agy-clean-shizuku',
    'app/assets/env/overlay/bin/cs',
    'app/assets/web/agy_tools.sh',
  ]) execFileSync('bash', ['-n', path], { cwd: root });
});
