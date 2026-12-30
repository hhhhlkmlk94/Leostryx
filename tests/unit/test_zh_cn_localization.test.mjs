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

const LITERAL = /"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|`(?:[^`\\]|\\.)*`/g;

test("zh-CN interface dictionary is complete and placeholder-safe", () => {
  const src = fs.readFileSync(path.join(WEB, "agy_i18n.js"), "utf8");
  const start = src.indexOf("var ZH = ");
  assert.ok(start >= 0, "agy_i18n.js must define ZH dictionary");
  const end = src.indexOf(";\n", start);
  const dict = JSON.parse(src.slice(start + "var ZH = ".length, end));
  const keys = Object.keys(dict);
  assert.ok(keys.length >= 3000, `expected full UI dictionary, got ${keys.length}`);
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

test("localized UI modules keep no Russian in string literals", () => {
  const files = [
    ...fs.readdirSync(WEB).filter((f) => /^agy_.*\.js$/.test(f)).map((f) => path.join(WEB, f)),
    path.join(WEB, "index.html"),
    path.join(WEB, "agy_firstrun.html"),
    path.join(WEB, "agy_zh.css"),
  ];
  for (const file of files) {
    const rel = path.relative(ROOT, file);
    // agy_plugins_ru.js is the upstream Russian marketplace catalog; it is
    // intentionally disabled for zh-CN (isRu() returns false) and kept as-is.
    if (rel.endsWith("agy_plugins_ru.js")) continue;
    const text = fs.readFileSync(file, "utf8");
    const hits = [];
    let m;
    LITERAL.lastIndex = 0;
    while ((m = LITERAL.exec(text))) {
      if (cyr.test(m[0])) hits.push(m[0]);
    }
    for (const lit of hits) {
      // Legacy Russian regex/selector sources are intentional: they recognise
      // labels and punctuation from Russian UI/DOM and must keep matching them.
      const ok = /\\u|\[aria-label|\[data-testid|test\(|RegExp|^\s*\/|\\s/.test(lit);
      assert.ok(ok, `Russian string literal in ${rel}: ${lit.slice(0, 160)}`);
    }
  }
});

test("language selection logic defaults to zh and keeps English", () => {
  const webFiles = fs.readdirSync(WEB).filter((f) => f.endsWith(".js")).map((f) => read(`app/assets/web/${f}`));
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
  assert.match(dictation, /return \/\^en\(\?:-\|\$\)\/i\.test\(String\(ui\)\) \? 'en-US' : 'zh-CN';/);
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
  assert.match(sh, /case "\$AGY_LANG" in\s+zh\|en\) ;;\s+\*\) AGY_LANG="zh" ;;\s+esac/);
  assert.match(sh, /AGY_CL_ARG="\$\{ARG:-zh\}" python3/, "changelog defaults to zh");
});

test("zh dictionary values are not wrapped in literal quotes", () => {
  const src = fs.readFileSync(path.join(WEB, "agy_i18n.js"), "utf8");
  const start = src.indexOf("var ZH = ");
  const end = src.indexOf(";\n", start);
  const dict = JSON.parse(src.slice(start + "var ZH = ".length, end));
  for (const [k, v] of Object.entries(dict)) {
    assert.ok(!/^".*"$/s.test(v), `value wrapped in literal quotes for key: ${k}`);
  }
});

test("zh-CN catalog gap patch fills natural-language messages", () => {
  const en = JSON.parse(read("app/assets/web/i18n/en.json"));
  const zh = JSON.parse(read("app/assets/web/i18n/zh-CN.json"));
  const cjk = /[\u4e00-\u9fff]/;
  const byMsg = new Map();
  for (const [k, v] of Object.entries(en)) {
    const m = v && v.message ? v.message : "";
    if (m) byMsg.set(m, zh[k] && zh[k].message ? zh[k].message : "");
  }
  for (const m of ["Skill", "Copy Link", "Expand table", "Disabled by your organization"]) {
    assert.ok(cjk.test(byMsg.get(m) || ""), `catalog message must be Chinese: ${m}`);
  }
  let left = 0;
  for (const [k, v] of Object.entries(en)) {
    const m = v && v.message ? v.message : "";
    if (!m) continue;
    const z = zh[k] && zh[k].message ? zh[k].message : "";
    if (!cjk.test(z)) left++;
  }
  assert.ok(left <= 100, `untranslated catalog messages: ${left}`);
  assert.ok(fs.existsSync(path.join(ROOT, "tools/zh_catalog_patch.json")));
  assert.ok(fs.existsSync(path.join(ROOT, "tools/zh_catalog_patch.py")));
});

test("notice card carries a zh block and reads the fork notice first", () => {
  const notice = JSON.parse(read("notice.json"));
  assert.ok(notice.zh && notice.zh.title && notice.zh.body, "notice.json must have zh title/body");
  const js = read("app/assets/web/agy_notice.js");
  assert.match(js, /hhhhlkmlk94\/Leostryx/);
  assert.match(js, /UPSTREAM_RAW_URL/);
});
