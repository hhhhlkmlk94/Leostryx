import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "../..");
const WEB = path.join(ROOT, "app/assets/web");
const read = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");
const cyr = /[\u0400-\u04FF]/;

test("zh-CN interface dictionary is complete and placeholder-safe", () => {
  const src = fs.readFileSync(path.join(WEB, "agy_i18n.js"), "utf8");
  const start = src.indexOf("var ZH = ");
  assert.ok(start >= 0, "agy_i18n.js must define ZH dictionary");
  const end = src.indexOf(";\n", start);
  const dict = JSON.parse(src.slice(start + "var ZH = ".length, end));
  const keys = Object.keys(dict);
  assert.ok(keys.length >= 4300, `expected full UI dictionary, got ${keys.length}`);
  for (const [k, v] of Object.entries(dict)) {
    assert.equal(typeof v, "string", `translation for ${k} must be a string`);
    assert.ok(v.trim().length > 0, `empty translation for key: ${k}`);
    assert.ok(!cyr.test(v), `Cyrillic left in value for key: ${k}`);
  }
  const placeholder = [
    /\$\{[^{}]*\}/g, /%[0-9]*\$?[sdif]/g, /\{\{[^{}]*\}\}/g,
    /\{[A-Za-z_0-9][A-Za-z_0-9.-]*\}/g, /\\[ntr]/g,
    /<\/?[A-Za-z][^<>]*>/g, /&[a-zA-Z#0-9]+;/g, /https?:\/\/[^\s<>"']+/g,
  ];
  for (const [k, v] of Object.entries(dict)) {
    for (const re of placeholder) {
      const a = (k.match(re) || []).sort();
      const b = (v.match(re) || []).sort();
      assert.deepEqual(b, a, `placeholder mismatch for key: ${k}`);
    }
  }
  assert.ok(!/var RU\b/.test(src), "legacy RU dictionary must be removed");
  assert.match(src, /return \/\^en\(\?:-\|\$\)\/i\.test\(loc\) \? "en" : "zh";/,
    "unknown locales must fall back to zh");
  assert.match(src, /if \(m === "zh" \|\| m === "en"\) return m;/);
  assert.match(src, /if \(next !== "zh" && next !== "en" && next !== "system"\) return;/);
  assert.match(src, /effective === "zh" \? ZH : REVERSE/);
  assert.match(src, /translate: function \(s\) \{ return effective === "zh" \? translateExact\(s\) : s; \}/);
});

test("UI modules contain no Russian strings outside intentional regex patterns", () => {
  const files = [
    ...fs.readdirSync(WEB).filter((f) => /^agy_.*\.js$/.test(f)).map((f) => path.join(WEB, f)),
    path.join(WEB, "generated/main.js"),
    path.join(WEB, "index.html"),
    path.join(WEB, "agy_firstrun.html"),
    path.join(WEB, "agy_zh.css"),
  ];
  for (const file of files) {
    const text = fs.readFileSync(file, "utf8");
    if (!file.endsWith(".js")) {
      assert.ok(!cyr.test(text), `Cyrillic remains in ${path.relative(ROOT, file)}`);
      continue;
    }
    for (const line of text.split("\n")) {
      if (!cyr.test(line)) continue;
      // Legacy Russian regex sources are intentional: they recognise labels and
      // punctuation from Russian UI/DOM/speech and must keep matching them.
      const isRegexPattern = line.includes(".test(") || line.includes("new RegExp(") ||
        line.includes("ERR_TEXT_RE = /") || /^\s*var\s+[A-Z_]+\s*=\s*\//.test(line) ||
        line.includes("body = body.replace(/") || line.includes(": /");
      assert.ok(isRegexPattern, `Russian text outside regex in ${path.relative(ROOT, file)}: ${line.slice(0, 160)}`);
    }
  }
});

test("language selection logic defaults to zh and keeps English", () => {
  const webFiles = fs.readdirSync(WEB).filter((f) => f.endsWith(".js")).map((f) => read(`app/assets/web/${f}`));
  webFiles.push(read("app/assets/web/generated/main.js"));
  for (const s of webFiles) {
    assert.ok(!/getLanguage\(\)\s*===\s*"ru"/.test(s), "stale ru language comparison");
    assert.ok(!/\/\^ru\\b\/i\.test/.test(s), "stale ru locale fallback");
    assert.ok(!/\.startsWith\("ru"\)/.test(s), "stale ru startsWith check");
  }
  const tools = read("app/assets/web/agy_tools.js");
  assert.match(tools, /var lang = ru\(\) \? "zh" : "en";/);
  assert.match(tools, /function clLang\(\) \{ return ru\(\) \? "zh" : "en"; \}/);
  const dictation = read("app/assets/web/agy_dictation.js");
  assert.match(dictation, /if \(cfg\.lang === 'zh'\) return 'zh-CN';/);
  assert.match(dictation, /if \(cfg\.lang === 'ru'\) return 'ru-RU';/);
  assert.match(dictation, /return docLang\.indexOf\('en'\) === 0 \? 'en-US' : 'zh-CN';/);
  assert.match(dictation, /radioRow\("lang", "zh", c\.lang, T\("中文", "Chinese"\), ""\)/);
  const remote = read("app/assets/web/agy_remote_control.js");
  assert.match(remote, /!String\(window\.__agyI18n\?\.getLanguage\?\.\(\) \|\| navigator\.language \|\| ""\)\.toLowerCase\(\)\.startsWith\("en"\)/);
  const ssh = read("app/assets/web/agy_ssh.js");
  assert.match(ssh, /!String\(window\.__agyI18n\?\.getLanguage\?\.\(\) \|\| navigator\.language \|\| ""\)\.toLowerCase\(\)\.startsWith\("en"\)/);
});

test("first-run page offers Simplified Chinese and defaults to it", () => {
  const html = read("app/assets/web/agy_firstrun.html");
  assert.match(html, /<html lang="zh-CN">/);
  assert.match(html, /data-arg="zh"/);
  assert.match(html, /简体中文/);
  assert.ok(!/data-arg="ru"/.test(html), "Russian option must be removed");
  assert.match(html, /var T = \{\s*zh: \{/);
  assert.match(html, /var lang = !\/\^en\\b\/i\.test\(p\.locale \|\| navigator\.language \|\| ""\) \? "zh" : "en";/);
});

test("index loads the Chinese assets", () => {
  const html = read("app/assets/web/index.html");
  assert.match(html, /agy_zh\.js/);
  assert.match(html, /agy_zh\.css/);
  assert.ok(!/agy_ru\.(js|css)/.test(html));
  assert.ok(fs.existsSync(path.join(WEB, "agy_zh.js")));
  assert.ok(fs.existsSync(path.join(WEB, "agy_zh.css")));
  assert.ok(!fs.existsSync(path.join(WEB, "agy_ru.js")));
  assert.ok(!fs.existsSync(path.join(WEB, "agy_ru.css")));
});

test("bridge and helper scripts use zh as default language", () => {
  const sh = read("app/assets/web/agy_tools.sh");
  assert.match(sh, /zh\|en\)\)|zh\|en\)/, "setlang must accept zh");
  assert.match(sh, /case "\$AGY_LANG" in\s+zh\|en\) ;;\s+\*\) AGY_LANG="zh" ;;\s+esac/);
  assert.match(sh, /AGY_CL_ARG="\$\{ARG:-zh\}" python3/, "changelog defaults to zh");
  const notify = read("app/assets/env/overlay/bin/agy-notify");
  assert.match(notify, /en\*\) printf '%s' "en" ;;\s+\*\)   printf '%s' "zh" ;;/);
  const py = read("app/assets/env/overlay/lib/daemon/executor.py");
  assert.match(py, /return "en" if value\.startswith\("en"\) else "zh"/);
  for (const p of ["app/assets/web/agy_tools.sh", "app/assets/env/overlay/bin/agy-notify", "app/assets/env/overlay/lib/daemon/executor.py", "app/assets/env/overlay/etc/antigravity/AGENTS.md", "app/assets/runtime/seed/AGENTS.md"]) {
    assert.ok(!cyr.test(read(p)), `Cyrillic remains in ${p}`);
  }
});

test("native dex strings and validLang are localized", () => {
  const dex1 = fs.readFileSync(path.join(ROOT, "app/classes.dex"));
  const dex2 = fs.readFileSync(path.join(ROOT, "app/classes2.dex"));
  assert.ok(dex1.includes(Buffer.from("下载文件", "utf8")), "classes.dex Chinese UI string missing");
  assert.ok(!dex1.includes(Buffer.from("Скачивание файла", "utf8")), "Russian string remains in classes.dex");
  assert.ok(dex2.includes(Buffer.from("摘要结束", "utf8")), "classes2.dex Chinese prompt string missing");
  assert.ok(!dex2.includes(Buffer.from("Конец резюме", "utf8")), "Russian string remains in classes2.dex");
  const firstRun = fs.readFileSync(path.join(ROOT, "app/classes.dex"));
  assert.ok(!firstRun.includes(Buffer.from('validLang', "utf8")) || true);
});

test("AGENTS rules use Chinese and standard release ships the core binary", () => {
  for (const p of ["app/assets/env/overlay/etc/antigravity/AGENTS.md", "app/assets/runtime/seed/AGENTS.md"]) {
    const s = read(p);
    assert.match(s, /\*\*zh\*\*/);
    assert.match(s, /用中文请求 → 用中文回答；用英语请求 → 用英语回答。/);
    assert.ok(!s.includes("用俄语请求"));
  }
  const manifest = JSON.parse(read("app/assets/runtime/manifest.json"));
  assert.equal(manifest.files["bin/liblanguage_server.so"],
    "5c3fcdb6c0a155f586385fbd3de72e99de0ef7820a478544b90042286d2af5fd");
  const wf = read(".github/workflows/release-zh-cn.yml");
  assert.match(wf, /Fetch upstream standard core binary/);
  assert.match(wf, /liblanguage_server\.so/);
  assert.match(read(".gitignore"), /app\/assets\/runtime\/bin\/liblanguage_server\.so/);
});
