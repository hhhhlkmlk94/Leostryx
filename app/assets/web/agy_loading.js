/* Leostryx - 内核重启屏幕（而不是 toast）。
 *
 * 切换服务商时显示：点击 → 屏幕 → 停止并
 * 内核启动→（WebView重新启动）→屏幕返回新屏幕
 * 页面，直到呈现聊天。
 *
 * 样式取自应用程序主题，而不是取自固定调色板：
 * 应用程序在 documentElement 上持有令牌（--background、--foreground、
 * --primary、--card、--border、--muted-foreground、--font-family）并更改它们
 * 更改浅色/深色/自定义主题时。因此屏幕背景是
 * var(--background) - 与本机启动画面完全相同（SplashLoadingHtml 也是如此）
 * 以主题颜色绘制），这就是为什么它和屏幕之间不允许过渡
 * “黑色闪光”
 *
 * API:
 *   window.__agyLoading.show({ target: "Google Gemini", mode: "switch" })
 *   window.__agyLoading.hide()
 *   window.__agyLoading.isActive()
 */
(function () {
  "use strict";
  if (window.__agyLoading && window.__agyLoading.__installed) return;

  var T = function (ru, en) {
    try {
      if (window.__agyI18n && typeof window.__agyI18n.getLanguage === "function") {
        return window.__agyI18n.getLanguage() === "zh" ? ru : en;
      }
    } catch (e) {}
    return ru;
  };

  var CSS = [
    ":is(html[style*='color-scheme: light'], html.theme-light, body.theme-light) .agy-load__sweep,html[style*='color-scheme: light'] .agy-load__fill:after,html.theme-light .agy-load__fill:after,body.theme-light .agy-load__fill:after{display:none!important;animation:none!important}",
    ".agy-load{position:fixed;inset:0;z-index:2147483000;display:flex;align-items:center;justify-content:center;",
    "--agy-bg:var(--bg-main,var(--background,#0b0e17));",
    "--agy-fg:var(--text-primary,var(--foreground,#f1f5f9));",
    "--agy-card:var(--bg-card,var(--card,#121726));",
    "--agy-border:var(--card-border,var(--border,#1e2640));",
    "--agy-accent:var(--primary,#007acc);",
    "--agy-accent-fg:var(--primary-foreground,#ffffff);",
    "--agy-muted:var(--muted,#151b2d);",
    "--agy-muted-fg:var(--text-secondary,var(--muted-foreground,#94a3b8));",
    /* 背景必须是不透明的：主题可以给--background/--card
     * 带有alpha（玻璃主题），然后它通过加载屏幕显示
     * 已经绘制的聊天 - 在该区域有一个裁剪的矩形图块
     * 徽标（“聊天的一部分而不是徽标的工件”）。阿尔法切断
     * applyTheme() 中的 opaqueColor() ，这里是保险以防万一
     * 令牌晚于显示到达。 */
    "background-color:#0b0e17;background-color:var(--agy-bg);",
    "font-family:var(--font-family,'JetBrains Mono','SFMono-Regular',ui-monospace,Menlo,Consolas,monospace);",
    "color:var(--agy-fg);opacity:0;transition:opacity .2s ease;overflow:hidden;isolation:isolate;contain:paint}",
    ".agy-load.in{opacity:1}.agy-load.out{opacity:0}",
    /* 扫描线：与主题强调相同的阴影，但几乎透明 */
    ".agy-load__scan{position:absolute;inset:-10% 0;pointer-events:none;opacity:.1;",
    "background:repeating-linear-gradient(180deg,color-mix(in srgb,var(--agy-accent) 45%,transparent) 0 1px,transparent 1px 4px);",
    "animation:agyScan 6s linear infinite}",
    "@keyframes agyScan{from{transform:translateY(0)}to{transform:translateY(4px)}}",
    ".agy-load__glow{position:absolute;width:52vmax;height:52vmax;border-radius:50%;pointer-events:none;",
    "background:radial-gradient(circle,color-mix(in srgb,var(--agy-accent) 16%,transparent),transparent 64%);filter:blur(8px)}",
    ".agy-load__frame{position:relative;width:min(680px,calc(100vw - 12px));height:min(840px,calc(100vh - 16px));height:min(840px,calc(100dvh - 16px));min-height:480px;box-sizing:border-box;display:flex;flex-direction:column;justify-content:space-between;padding:22px 18px 18px;",
    "border:1px solid color-mix(in srgb,var(--agy-border) 82%,transparent);background-color:#121726;background-color:var(--agy-card);",
    "border-radius:18px;box-shadow:0 24px 80px rgba(0,0,0,.45),inset 0 0 60px color-mix(in srgb,var(--agy-accent) 7%,transparent);overflow:hidden}",
    ".agy-load__frame:before,.agy-load__frame:after{content:'';position:absolute;width:14px;height:14px;",
    "border:1px solid color-mix(in srgb,var(--agy-accent) 70%,transparent)}",
    ".agy-load__frame:before{top:-1px;left:-1px;border-right:0;border-bottom:0;border-top-left-radius:16px}",
    ".agy-load__frame:after{bottom:-1px;right:-1px;border-left:0;border-top:0;border-bottom-right-radius:16px}",
    ".agy-load__top{display:flex;justify-content:space-between;align-items:baseline;font-size:11px;",
    "letter-spacing:.16em;text-transform:uppercase;color:var(--agy-muted-fg)}",
    ".agy-load__brand{color:var(--agy-fg);font-weight:600}",
    ".agy-load__meta{color:var(--agy-muted-fg)}",
    ".agy-load__stage{position:relative;display:flex;align-items:center;justify-content:center;height:156px;margin:4px 0 2px;overflow:hidden;contain:paint}",
    ".agy-load__logo-wrap{position:relative;width:120px;height:120px;z-index:2;display:flex;align-items:center;justify-content:center;overflow:hidden;contain:paint}",
    ".agy-load__logo-wrap > svg{display:block;width:100%;height:100%;overflow:hidden}",
    ".agy-load__logo{fill:currentColor;color:var(--agy-accent, var(--agy-fg));",
    "filter:drop-shadow(0 0 14px color-mix(in srgb,var(--agy-accent) 26%,transparent))}",
    "[data-no-brand-accent] .agy-load__halo{display:none !important}",
    "[data-no-brand-accent] .agy-load__logo{filter:none !important;color:inherit !important}",
    "[data-no-brand-accent][data-variant='glow'] .agy-load__logo{filter:drop-shadow(0 0 10px color-mix(in srgb,var(--agy-fg) 18%,transparent)) !important}",
    ".agy-load__halo{position:absolute;width:190px;height:190px;border-radius:50%;pointer-events:none;",
    "background:radial-gradient(circle,color-mix(in srgb,var(--agy-accent) 20%,transparent),transparent 68%);",
    "filter:blur(7px);opacity:.7}",
    ".agy-load__ring-o{position:absolute;width:152px;height:152px;border-radius:50%;pointer-events:none;",
    "border:1px dashed color-mix(in srgb,var(--agy-accent) 45%,transparent);opacity:0}",
    ".agy-load__ring-o--2{width:182px;height:182px}",
    ".agy-load__sweep{position:absolute;inset:-24% -30%;pointer-events:none;opacity:0;",
    "background:linear-gradient(100deg,transparent 42%,color-mix(in srgb,var(--agy-accent) 28%,transparent) 50%,transparent 58%)}",
    /* 六边形回退，直到徽标加载 */
    ".agy-load__hex{fill:none;stroke:color-mix(in srgb,var(--agy-accent) 78%,transparent);stroke-width:12;",
    "transform-origin:60px 60px;animation:agyPulse 2.4s ease-in-out infinite}",
    ".agy-load__hex2{fill:none;stroke:color-mix(in srgb,var(--agy-accent) 45%,transparent);stroke-width:8}",
    "@keyframes agyPulse{0%,100%{opacity:.5;transform:scale(.97)}50%{opacity:1;transform:scale(1.03)}}",
    /* ---- 标志动画选项 ---- */
    "[data-variant='pulse'] .agy-load__logo{animation:agyLogoPulse 2.4s ease-in-out infinite}",
    "@keyframes agyLogoPulse{0%,100%{transform:scale(.97);opacity:.9}50%{transform:scale(1.03);opacity:1}}",
    "[data-variant='pulse'] .agy-load__halo{animation:agyHalo 2.4s ease-in-out infinite}",
    "@keyframes agyHalo{0%,100%{opacity:.4;transform:scale(.94)}50%{opacity:.9;transform:scale(1.06)}}",
    "[data-variant='orbit'] .agy-load__logo{animation:agyLogoBreathe 3.2s ease-in-out infinite}",
    "[data-variant='orbit'] .agy-load__ring-o{opacity:.55;animation:agySpin 7s linear infinite}",
    "[data-variant='orbit'] .agy-load__ring-o--2{opacity:.5;border-style:solid;",
    "border-color:color-mix(in srgb,var(--agy-accent) 40%,transparent);border-left-color:transparent;",
    "border-right-color:transparent;animation:agySpinR 4.5s linear infinite}",
    "@keyframes agyLogoBreathe{0%,100%{opacity:.82}50%{opacity:1}}",
    "@keyframes agySpin{to{transform:rotate(360deg)}}@keyframes agySpinR{to{transform:rotate(-360deg)}}",
    "[data-variant='rise'] .agy-load__logo{animation:agyLogoRise .95s cubic-bezier(.16,1,.3,1) both}",
    "@keyframes agyLogoRise{from{opacity:0;transform:translateY(16px) scale(.9)}to{opacity:1;transform:none}}",
    "[data-variant='scan'] .agy-load__sweep{opacity:1;animation:agySweep 2.8s cubic-bezier(.4,0,.2,1) infinite}",
    "@keyframes agySweep{0%{transform:translateX(-70%)}65%,100%{transform:translateX(70%)}}",
    "[data-variant='scan'] .agy-load__logo{animation:agyFlicker 4s steps(1) infinite}",
    "@keyframes agyFlicker{0%,97%,100%{opacity:1}98%{opacity:.7}99%{opacity:.92}}",
    "[data-variant='rings'] .agy-load__halo{animation:agyHalo 2.8s ease-in-out infinite}",
    "[data-variant='rings'] .agy-load__ring-o{opacity:0;animation:agyRingOut 2.8s ease-out infinite}",
    "[data-variant='rings'] .agy-load__ring-o--2{animation-delay:1.4s}",
    "@keyframes agyRingOut{0%{opacity:.65;transform:scale(.55)}70%,100%{opacity:0;transform:scale(1.18)}}",
    "[data-variant='glow'] .agy-load__logo{animation:agyLogoGlow 2.2s ease-in-out infinite}",
    "@keyframes agyLogoGlow{0%,100%{opacity:.9;filter:drop-shadow(0 0 6px color-mix(in srgb,var(--agy-accent) 32%,transparent))}",
    "50%{opacity:1;filter:drop-shadow(0 0 24px color-mix(in srgb,var(--agy-accent) 72%,transparent))}}",
    ".agy-load__status{height:24px;line-height:24px;font-size:12px;font-family:ui-sans-serif,system-ui,-apple-system,BlinkMacSystemFont,sans-serif;font-weight:600;letter-spacing:.06em;text-transform:uppercase;",
    "color:var(--agy-fg);text-align:center;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}",
    ".agy-load__cursor{display:inline-block;width:8px;margin-left:2px;color:var(--agy-accent);",
    "animation:agyBlink 1s steps(1) infinite}",
    "@keyframes agyBlink{50%{opacity:0}}",
    ".agy-load__bar{position:relative;height:10px;margin:12px 0 8px;border-radius:6px;overflow:hidden;",
    "border:1px solid color-mix(in srgb,var(--agy-border) 90%,transparent);background:var(--agy-muted)}",
    ".agy-load__fill{position:absolute;inset:0 auto 0 0;width:0%;border-radius:6px;",
    "background:var(--agy-accent);transition:width .25s ease}",
    ".agy-load__fill:after{content:'';position:absolute;inset:0;opacity:.28;",
    "background:repeating-linear-gradient(45deg,var(--agy-accent-fg) 0 6px,transparent 6px 12px);",
    "animation:agyStripes 1.1s linear infinite}",
    "@keyframes agyStripes{to{background-position:24px 0}}",
    ".agy-load__row{display:flex;justify-content:flex-start;align-items:baseline;min-height:26px;gap:10px;font-size:11px;letter-spacing:.12em;",
    "color:var(--agy-muted-fg);text-transform:uppercase}",
    ".agy-load__pct{color:var(--agy-accent);font-weight:600;flex:0 0 auto}",
    ".agy-load__target{text-align:left;text-transform:none;letter-spacing:0;font-size:12px;color:var(--agy-fg);opacity:.85;flex:1 1 auto;min-width:0;word-break:break-word;line-height:1.35}",
    ".agy-load__tip{margin-top:10px;padding:10px 14px;border-radius:10px;box-sizing:border-box;",
    "border-left:2px solid var(--agy-accent);background:color-mix(in srgb,var(--agy-accent) 7%,transparent);",
    "font-size:12px;line-height:1.45;color:var(--agy-muted-fg);min-height:68px;height:auto;max-height:130px;overflow-y:auto;display:flex;",
    "flex-direction:column;justify-content:center}",
    ".agy-load__tip b{display:block;margin-bottom:3px;font-size:10px;letter-spacing:.18em;color:var(--agy-accent);font-weight:600}",
    ".agy-load__tip span{display:block;opacity:.6;transition:opacity .2s ease;word-break:break-word;line-height:1.4}.agy-load__tip.show span{opacity:1}",
    ".agy-load__foot{display:flex;justify-content:space-between;margin-top:12px;font-size:10px;letter-spacing:.18em;",
    "text-transform:uppercase;color:var(--agy-muted-fg);opacity:.75}",
    "@media (max-width:480px){",
    ".agy-load__frame{width:calc(100vw - 8px);height:calc(100vh - 12px);height:calc(100dvh - 12px);min-height:0;max-height:none;padding:18px 14px 14px;border-radius:16px}",
    ".agy-load__stage{flex:1 1 auto;min-height:150px;max-height:280px;height:auto;margin:6px 0}",
    ".agy-load__logo-wrap{width:130px;height:130px}",
    ".agy-load__tip{min-height:86px;max-height:180px;padding:12px 14px;font-size:12.5px;line-height:1.5}",
    "}",
    "@media (prefers-reduced-motion:reduce){.agy-load__scan,.agy-load__ring,.agy-load__ring--rev,",
    ".agy-load__pulse,.agy-load__fill:after,.agy-load__cursor{animation:none}}"
  ].join("");

  var TIPS = [
    T("自有服务商：通过 OpenAI、Claude 或 Gemini 兼容 API 的任何模型 - 在“设置 › 服务商”中。",
      "Custom providers: any model via OpenAI-, Claude- or Gemini-compatible APIs — in Settings › Providers."),
    T("自定义模型的推理级别直接在模型选择器中配置。",
      "The reasoning level for custom models is set right in the model selector."),
    T("切换核心不会丢失草稿和附件——它们会回到输入框。",
      "Switching the core keeps your draft and attachments — they come back in the composer."),
    T("具有 1M+ 令牌窗口的模型可以在单个请求中解析整个项目代码库。",
      "Models with a 1M+ token window can read your whole project codebase in one request."),
    T("“/plan”命令将智能体置于计划模式：首先计划，然后编辑。",
      "The “/plan” command switches the agent to planning mode: a plan first, then edits."),
    T("输入字段中的“@”将特定文件、文件夹或配置附加到请求。",
      "“@” in the composer attaches a specific file, folder or config to the request."),
    T("“/”调用斜杠命令：终端、搜索、浏览器或计划模式。",
      "“/” opens slash commands: terminal, search, browser or planning mode."),
    T("响应中文件的路径是可单击的 - 点击打开文件夹或开始 APK 安装。",
      "File paths in answers are clickable — a tap opens the folder or starts an APK install."),
    T("语音输入可以理解编程语言名称和技术术语。",
      "Voice input understands programming language names and technical terms."),
    T("导出对话：在三点菜单中，会话与 Markdown 中的代码一起保存。",
      "Export: from the three-dot menu the whole session is saved with code as Markdown."),
    T("机器人按钮调用子智能体 - 测试员、审阅员、文档员和调试员。",
      "The robot button invokes subagents — tester, reviewer, docs writer and debugger."),
    T("子智能体在隔离的后台线程中工作，不会阻塞主聊天。",
      "Subagents work in isolated background streams and keep the main chat clean."),
    T("输入字段中的屏蔽配置网络访问、沙箱和危险命令的限制。",
      "The shield in the composer configures network access, sandbox and dangerous-command limits."),
    T("即使屏幕锁定，生成脚本和后台脚本也会继续运行。",
      "Generation and background scripts keep running even when the screen is locked."),
    T("agy-daemon 监视长时间运行的任务并在空闲时节省电量。",
      "The agy-daemon watches long-running tasks and saves battery while idle."),
    T("使用 Shizuku，智能体本身会收集 logcat、安装 APK 并检查权限 - 无需 PC。",
      "With Shizuku the agent collects logcat, installs APKs and checks permissions — no PC needed."),
    T("Pkg 在终端中可用：直接在 Android 沙箱中安装 python、git、nodejs。",
      "The terminal has pkg: install python, git, nodejs right inside the Android sandbox."),
    T("徽标（山猫、猫头鹰、狼、熊）和强调色在“设置 › 外观”中选择。",
      "Logo (Lynx, Owl, Wolf, Bear) and accent colour are chosen in Settings › Appearance."),
    T("如果会话崩溃，自我修复功能将使您返回到上一个项目。",
      "Self-recovery brings you back to the last project if a session crashes."),
    T("长按代码块会完全复制它或将其发送到缓冲区。",
      "Long-press a code block to copy it whole or send it to the clipboard.")
  ];

  /* ---- 品牌包装中的标志------------------------------------------------
   * asset/web/brand 中有四组（01_owl、02_lynx、03_lsx、
   * 04_angular_x），每个都有一个单色版本 - 一种颜色，所以徽标
   * 用主题标记（currentColor / --primary）绘制并拾取任何
   * 选择的口音。我们从brand/config.json 中获取活动集。
   * 在徽标加载之前，显示占位符标志符号，以便屏幕不会闪烁
   * 空虚。 */
  /* 包的轮廓放在 ./brand/loading_<pack>.json 中（以免解析
   * 308 KB SVG 同步在 <head>)。活动包缓存在 localStorage 中
   * （“agyBrandSvgCache”），因此从第二次启动开始，徽标将绘制在第一次启动中
   * 同步帧，无需网络，不闪烁。 */
  /* v2：v1 缓存可以存储破碎的轮廓（嵌套在 owl/lynx 中的 <ns0:svg>，
   * 当在深层路线上重新加载时 - 通常是 HTML SPA 而不是 SVG，
   * 请参阅 loadBrand），并且徽标未绘制在加载屏幕上。旧钥匙
   * 我们只是停止阅读。 */
  var BRAND_SVG_CACHE_KEY = "agyBrandSvgCacheV2";
  function validLogoInner(v) {
    return typeof v === "string" && v.indexOf("<path") !== -1 &&
      v.indexOf("<svg") === -1 && v.indexOf("ns0:") === -1 &&
      v.indexOf("<div") === -1 && v.indexOf("<html") === -1;
  }
  function readCachedBrandSvg(pack) {
    try {
      var raw = localStorage.getItem(BRAND_SVG_CACHE_KEY);
      if (!raw) return null;
      var c = JSON.parse(raw);
      if (c && c.pack === pack && (validLogoInner(c.inner) || validLogoInner(c.colorInner))) return c;
    } catch (e) {}
    return null;
  }
  function writeCachedBrandSvg(pack, data) {
    try {
      if (!data || (!validLogoInner(data.inner) && !validLogoInner(data.colorInner))) return;
      localStorage.setItem(BRAND_SVG_CACHE_KEY, JSON.stringify({
        pack: pack,
        viewBox: data.viewBox || "0 0 760 765",
        inner: data.inner || "",
        colorInner: data.colorInner || ""
      }));
    } catch (e) {}
  }

  var BRAND = { pack: "03_lsx", color: "#a3e635", inner: "", colorInner: "", viewBox: "", recolorLogo: false, ready: false, tried: false };

  function readBrandConfig() {
    try {
      var raw = localStorage.getItem("agyBrandConfig");
      if (!raw) return null;
      var c = JSON.parse(raw);
      return (c && typeof c === "object") ? c : null;
    } catch (e) { return null; }
  }

  function initBrandSync() {
    var local = readBrandConfig();
    if (local && local.pack) BRAND.pack = String(local.pack);
    if (local && local.color) BRAND.color = String(local.color);
    if (local && local.recolorLogo !== undefined) BRAND.recolorLogo = (local.recolorLogo !== false);
    var cached = readCachedBrandSvg(BRAND.pack);
    if (cached && (cached.inner || cached.colorInner)) {
      BRAND.inner = validLogoInner(cached.inner) ? cached.inner : "";
      BRAND.colorInner = validLogoInner(cached.colorInner) ? cached.colorInner : "";
      BRAND.viewBox = cached.viewBox || "0 0 760 765";
      BRAND.ready = true;
    }
  }
  initBrandSync();

  function svgViewBox(text) {
    var m = /viewBox\s*=\s*["']([^"']+)["']/i.exec(text || "");
    return m ? m[1].trim() : "";
  }

  function normalizeSvg(text) {
    if (!text) return "";
    /* 内核将代码为 200 的 index.html 发送到未知路径。如果
     * HTML 将被误认为 SVG，并且页面标记将包含在徽标中。真实的
     * mono-SVG 以 <?xml 或 <svg 开头，并包含 <path。 */
    var head = text.replace(/^\s+/, "");
    if (!/^(<\?xml|<([\w-]+:)?svg[\s>])/i.test(head) || !/<([\w-]+:)?path[\s>]/.test(text)) return "";
    var body = text.replace(/<\?xml[\s\S]*?\?>/i, "");
    body = body.replace(/^[\s\S]*?<(?:[\w-]+:)?svg[^>]*>/i, "")
               .replace(/<\/(?:[\w-]+:)?svg>[\s\S]*$/i, "");
    body = body.replace(/<metadata[\s\S]*?<\/metadata>/gi, "");
    body = body.replace(/(?:ns\d+|svg|inkscape|sodipodi):/g, "");
    return body.trim();
  }

  function loadBrand(done) {
    if (BRAND.ready || BRAND.tried) { if (done) done(); return; }
    BRAND.tried = true;
    var finish = function () { BRAND.ready = !!BRAND.inner; if (done) done(); };
    // 首先，用户选择（来自“设置>品牌”的包+重音），
    // 并且仅当它不存在时 - 服务器品牌/config.json。
    var local = readBrandConfig();
    if (local && local.pack) BRAND.pack = String(local.pack);
    if (local && local.color) BRAND.color = String(local.color);
    BRAND.recolorLogo = (local && local.recolorLogo !== undefined) ? (local.recolorLogo !== false) : true;
    // 首先，活动包的本地缓存（0 毫秒，无网络）。
    var cached = readCachedBrandSvg(BRAND.pack);
    if (cached && (cached.inner || cached.colorInner)) {
      BRAND.inner = validLogoInner(cached.inner) ? cached.inner : "";
      BRAND.colorInner = validLogoInner(cached.colorInner) ? cached.colorInner : "";
      BRAND.viewBox = cached.viewBox || "0 0 760 765";
      BRAND.ready = true;
      if (done) done();
      return;
    }
    try {
      var cfgP = (local && local.pack)
        ? Promise.resolve(null)
        : fetch("/brand/config.json", { cache: "no-cache" }).then(function (r) { return r.ok ? r.json() : null; });
      cfgP
        .then(function (cfg) {
          if (cfg && cfg.pack && !(local && local.pack)) BRAND.pack = String(cfg.pack);
          var hit = readCachedBrandSvg(BRAND.pack);
          if (hit) return { json: hit };
          return fetch("/brand/loading_" + BRAND.pack + ".json?v=2", { cache: "no-cache" })
            .then(function (r) { return r.ok ? r.json().then(function (j) { return { json: j }; }) : null; })
            .catch(function () { return null; })
            .then(function (res) {
              if (res && res.json) return res;
              return fetch("/brand/" + BRAND.pack + "-mono.svg", { cache: "no-cache" })
                .then(function (r) { return r.ok ? r.text() : ""; })
                .then(function (svgTxt) { return { svg: svgTxt }; });
            });
        })
        .then(function (res) {
          if (res && res.json) {
            BRAND.inner = validLogoInner(res.json.inner) ? res.json.inner : "";
            BRAND.colorInner = validLogoInner(res.json.colorInner) ? res.json.colorInner : "";
            BRAND.viewBox = res.json.viewBox || "0 0 760 765";
            writeCachedBrandSvg(BRAND.pack, res.json);
          } else if (res && res.svg) {
            var mono = normalizeSvg(res.svg);
            BRAND.inner = validLogoInner(mono) ? mono : "";
            BRAND.viewBox = svgViewBox(res.svg) || "0 0 760 765";
            if (BRAND.inner) writeCachedBrandSvg(BRAND.pack, { viewBox: BRAND.viewBox, inner: BRAND.inner, colorInner: "" });
          }
          finish();
        })
        .catch(function () { finish(); });
    } catch (e) { finish(); }
  }

  function applyAccent() {
    if (!el) return;
    var color = BRAND.color;
    var savedTheme = readTheme() || {};
    var themeAccent = savedTheme.accent || "";
    var effectiveAccent = (BRAND.recolorLogo && color) ? color : (themeAccent || "");
    try {
      if (effectiveAccent) {
        el.style.setProperty("--agy-accent", effectiveAccent);
      } else {
        el.style.removeProperty("--agy-accent");
      }
    } catch (e) {}
    try {
      if (BRAND.recolorLogo && color) {
        el.removeAttribute("data-no-brand-accent");
      } else {
        el.setAttribute("data-no-brand-accent", "true");
      }
    } catch (_) {}
  }

  function brandLogoMarkup() {
    var isRecolor = BRAND.recolorLogo && BRAND.color;
    var content = isRecolor ? BRAND.inner : (BRAND.colorInner || BRAND.inner);
    if (!validLogoInner(content)) return "";
    return '<svg class="agy-load__logo" viewBox="' + (BRAND.viewBox || "0 0 760 765") +
      '" preserveAspectRatio="xMidYMid meet" aria-hidden="true">' + content + '</svg>';
  }

  /* ---- 动画选项------------------------------------------------
   * 只有一个徽标（活动包），但有许多“加载屏幕”：每个
   * 重新启动内核会循环执行下一个选项，因此动画不会
   * 变得无聊。所有选项都存在于主题标记上，所以浅色、深色
   * 任何口音的自定义主题看起来都是一致的。 */
  var VARIANTS = ["pulse", "orbit", "rise", "scan", "rings", "glow"];
  var LAST_VARIANT_KEY = "__agyLoaderLastVariant";
  function nextVariant() {
    var key = "__agyLoaderVariant";
    var i = 0, v;
    try {
      i = parseInt(localStorage.getItem(key) || "0", 10);
      if (!isFinite(i) || i < 0) i = 0;
      v = VARIANTS[i % VARIANTS.length];
      localStorage.setItem(key, String((i + 1) % VARIANTS.length));
      localStorage.setItem(LAST_VARIANT_KEY, v);
    } catch (e) { v = VARIANTS[0]; }
    return v;
  }
  function lastVariant() {
    try { return localStorage.getItem(LAST_VARIANT_KEY) || VARIANTS[0]; } catch (e) { return VARIANTS[0]; }
  }

  var STEPS_SWITCH = [
    T("停止内核", "Stopping the core"),
    T("读取配置", "Reading configuration"),
    T("启动服务", "Starting the service"),
    T("连接到内核", "Connecting to the core"),
    T("聊天准备", "Preparing the chat")
  ];
  var STEPS_RETURN = [
    T("返回聊天", "Restoring the chat"),
    T("连接到内核", "Connecting to the core"),
    T("准备输入字段", "Preparing the composer")
  ];

  var THEME_KEY = "__agyLoadTheme";

  function readTheme() {
    try { return JSON.parse(localStorage.getItem(THEME_KEY) || "null"); } catch (e) { return null; }
  }

  function captureTheme() {
    var out = {};
    try {
      var cs = getComputedStyle(document.documentElement);
      var get = function (n) { return (cs.getPropertyValue(n) || "").toString().trim(); };
      // 首先是真正的应用程序令牌，然后是后备名称和后备。
      out.bg = get("--background") || get("--bg-main") || "#101010";
      out.fg = get("--foreground") || get("--text-primary") || "#cccccc";
      out.card = get("--card") || get("--bg-card") || "#191919";
      out.border = get("--card-border") || get("--border") || "#222222";
      out.muted = get("--muted") || "#151515";
      out.mutedFg = get("--muted-foreground") || get("--text-secondary") || "#6e6e6e";
      // 强调：用户的选择（品牌）比之前保存的更重要（仅带有recolorLogo）。
      var prim = get("--primary") || get("--accent") || "";
      if (BRAND && BRAND.color && BRAND.recolorLogo) out.accent = BRAND.color;
      else {
        var prevTheme = readTheme();
        out.accent = prim || (prevTheme && prevTheme.accent) || "";
      }
      try { localStorage.setItem(THEME_KEY, JSON.stringify(out)); } catch (e) {}
    } catch (e) { out = {}; }
    return out;
  }

  // 我们在显示时严格固定颜色：否则在重新加载 WebView 后
  // 屏幕从后备开始，当主题标记到达时 - 卡片和背景
  // 对比度突然变化（视觉上亮度“跳跃”）。
  /* 玻璃主题使用 alpha 渲染背景/卡片 (rgba(...,.75),
   * #RRGGBBAA）。对于全屏加载屏幕，不允许使用 alpha：
   * 下面的聊天内容显示出来。我们剪掉 Alpha 并保存颜色。 */
  function opaqueColor(v) {
    if (!v || typeof v !== "string") return v;
    var m = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:[\s,/]+[\d.%]+)?\s*\)$/i.exec(v.trim());
    if (m) return "rgb(" + m[1] + "," + m[2] + "," + m[3] + ")";
    m = /^#([0-9a-f]{6})[0-9a-f]{2}$/i.exec(v.trim());
    if (m) return "#" + m[1];
    if (/^transparent$/i.test(v.trim())) return "";
    return v;
  }

  function applyTheme(theme) {
    if (!el || !theme) return;
    var set = function (k, v) { if (v) { try { el.style.setProperty(k, v); } catch (e) {} } };
    set("--agy-bg", opaqueColor(theme.bg));
    set("--agy-fg", theme.fg);
    set("--agy-card", opaqueColor(theme.card));
    set("--agy-border", theme.border);
    set("--agy-muted", theme.muted);
    set("--agy-muted-fg", theme.mutedFg);
    set("--agy-accent", theme.accent);
  }

  var el = null, fillEl = null, pctEl = null, statusEl = null, tipEl = null, targetEl = null;
  var timers = { tick: 0, type: 0, tip: 0, steps: 0, guard: 0 };
  var pct = 0, tipIndex = 0;

  function styleOnce() {
    if (document.getElementById("agy-load-style")) return;
    var st = document.createElement("style");
    st.id = "agy-load-style";
    st.textContent = CSS;
    (document.head || document.documentElement).appendChild(st);
  }

  function fallbackGlyph() {
    return '<svg class="agy-load__logo" viewBox="0 0 120 120" aria-hidden="true">' +
      '<polygon class="agy-load__hex" points="60,14 100,37 100,83 60,106 20,83 20,37"/>' +
      '<polygon class="agy-load__hex2" points="60,28 88,44 88,76 60,92 32,76 32,44"/>' +
      '</svg>';
  }

  function stageMarkup() {
    return '<div class="agy-load__stage">' +
      '<span class="agy-load__halo"></span>' +
      '<span class="agy-load__ring-o"></span>' +
      '<span class="agy-load__ring-o agy-load__ring-o--2"></span>' +
      '<div class="agy-load__logo-wrap">' + (brandLogoMarkup() || fallbackGlyph()) + '</div>' +
      '<span class="agy-load__sweep"></span>' +
      '</div>';
  }

  function installedVersion() {
    try { return window.Android.installedVersionName() || ""; }
    catch (_) { return ""; }
  }

  function build() {
    styleOnce();
    var box = document.createElement("div");
    box.className = "agy-load";
    box.setAttribute("role", "status");
    box.setAttribute("aria-live", "polite");
    box.innerHTML =
      '<div class="agy-load__scan"></div><div class="agy-load__glow"></div>' +
      '<div class="agy-load__frame">' +
        '<div class="agy-load__top"><span class="agy-load__brand">LEOSTRYX</span>' +
        '<span class="agy-load__meta">CORE // 127.0.0.1:48155</span></div>' +
        stageMarkup() +
        '<div class="agy-load__status"><span class="agy-load__text"></span>' +
        '<span class="agy-load__cursor">\u258c</span></div>' +
        '<div class="agy-load__bar"><div class="agy-load__fill"></div></div>' +
        '<div class="agy-load__row"><span class="agy-load__pct">0%</span>' +
        '<span class="agy-load__target"></span></div>' +
        '<div class="agy-load__tip"><b>' + T("建议", "Tip") + '</b><span></span></div>' +
        '<div class="agy-load__foot"><span>' + T("重新启动内核", "Core restart") + '</span>' +
        '<span class="agy-load__version"></span></div>' +
      '</div>';
    var version = installedVersion();
    if (version) box.querySelector(".agy-load__version").textContent = T("版本", "Version") + " " + version;
    return box;
  }

  function setStatusNow(text) {
    if (!statusEl) return;
    clearInterval(timers.type);
    statusEl.textContent = text;
  }

  function setStatus(text) {
    if (!statusEl) return;
    clearInterval(timers.type);
    statusEl.textContent = text;
  }

  var TIP_PTR = "__agyTipIndex", TIP_ORDER = "__agyTipOrder";

  function shuffleTipOrder() {
    var arr = [], i, j, k, tmp;
    for (i = 0; i < TIPS.length; i++) arr.push(i);
    for (j = arr.length - 1; j > 0; j--) {
      k = Math.floor(Math.random() * (j + 1));
      tmp = arr[j]; arr[j] = arr[k]; arr[k] = tmp;
    }
    try {
      localStorage.setItem(TIP_ORDER, JSON.stringify(arr));
      localStorage.setItem(TIP_PTR, "0");
    } catch (e) {}
    return arr;
  }

  function tipOrder() {
    var arr = null;
    try { arr = JSON.parse(localStorage.getItem(TIP_ORDER) || "null"); } catch (e) {}
    if (!arr || !arr.length || arr.length !== TIPS.length) return shuffleTipOrder();
    return arr;
  }

  function tipPointer() {
    try {
      var v = parseInt(localStorage.getItem(TIP_PTR) || "0", 10);
      return isFinite(v) && v >= 0 ? v : 0;
    } catch (e) { return 0; }
  }

  // 关于全局指针的下一个提示：在循环内部顺序是混合的，
  // 因此，直到每个人都通过后，才会重复建议，并且他们不会连续进行。
  function takeTip() {
    var order = tipOrder();
    var p = tipPointer();
    if (p >= order.length) { order = shuffleTipOrder(); p = 0; }
    var idx = order[p] % TIPS.length;
    try { localStorage.setItem(TIP_PTR, String(p + 1)); } catch (e) {}
    return { idx: idx, text: TIPS[idx] };
  }

  function renderTip(text) {
    if (!tipEl) return;
    var span = tipEl.querySelector("span");
    if (!span) return;
    tipEl.classList.remove("show");
    span.textContent = text;
    void tipEl.offsetWidth;
    tipEl.classList.add("show");
  }

  function nextTip() {
    renderTip(takeTip().text);
  }

  function cycleSteps(steps, instantFirst) {
    var index = 0;
    if (instantFirst) setStatusNow(steps[0]);
    else setStatus(steps[0]);
    clearInterval(timers.steps);
    timers.steps = setInterval(function () {
      if (index >= steps.length - 1) {
        // 我们打印最后一步并停止：在该行之前
        // 被转载了一圈，如果此时主线程正忙
        // React 水合后，打印冻结在第一个字母（“G”）上。
        clearInterval(timers.steps);
        setStatusNow(steps[steps.length - 1]);
        return;
      }
      index += 1;
      setStatus(steps[index]);
    }, 1400);
  }

  /* 仅当重启标志仍然存在时（有 ts），我们才将字段添加到重启标志中。
   * 此前，读取-修改-写入进度标记复活了记录 {pct:98}
   * 在startup_ready删除UI就绪标志后没有ts：
   * 下次启动时认为它是垃圾，restartCtx 为 null，并且为空
   * 屏幕永远保持不变，无需重新启动，也没有错误屏幕。 */
  function updateRestartFlag(mutate) {
    try {
      var raw = localStorage.getItem("__agyCoreRestart");
      if (!raw) return;
      var rec = JSON.parse(raw);
      if (!rec || !rec.ts) return;
      mutate(rec);
      localStorage.setItem("__agyCoreRestart", JSON.stringify(rec));
    } catch (e) {}
  }

  function startProgress(base, cap) {
    pct = (typeof base === "number" && base > 0) ? base : 0;
    var limit = (typeof cap === "number" && cap > 0) ? cap : 92;
    clearInterval(timers.tick);
    timers.tick = setInterval(function () {
      if (pct < limit) {
        pct += pct < limit * 0.7 ? 1.1 : 0.4;
        if (pct > limit) pct = limit;
      }
      if (fillEl) fillEl.style.width = pct.toFixed(1) + "%";
      if (pctEl) pctEl.textContent = Math.round(pct) + "%";
      updateRestartFlag(function (rec) { rec.pct = Math.round(pct); });
    }, 90);
  }

  function show(opts) {
    opts = opts || {};
    var target = opts.target || "";
    if (!el) {
      el = build();
      fillEl = el.querySelector(".agy-load__fill");
      pctEl = el.querySelector(".agy-load__pct");
      statusEl = el.querySelector(".agy-load__text");
      tipEl = el.querySelector(".agy-load__tip");
      targetEl = el.querySelector(".agy-load__target");
      (document.body || document.documentElement).appendChild(el);
    }
    el.classList.remove("out");
    void el.offsetWidth;
    el.classList.add("in");

    // 每次重新启动都是下一个动画选项（脉冲→轨道→上升→
    // 扫描 → 环 → 发光），徽标取自活动品牌包。
    // 重新启动WebView后，采用与之前相同的选项，否则
    // 设计在重启过程中突然改变。
    var variant = opts.variant;
    if (!variant) {
      variant = opts.mode === "return" ? lastVariant() : nextVariant();
      if (opts.mode === "switch") {
        updateRestartFlag(function (rec) { rec.variant = variant; });
      }
    }
    try { el.setAttribute("data-variant", variant); } catch (e) {}
    // 第一阶段从生活主题中去除颜色并记住它们，第二阶段采取
    // 完全相同的值，因此相位之间没有对比度跳跃。
    applyTheme(opts.mode === "return" ? (readTheme() || captureTheme()) : captureTheme());
    applyAccent();
    if (!BRAND.ready) {
      loadBrand(function () {
        if (!el) return;
        var wrap = el.querySelector(".agy-load__logo-wrap");
        if (wrap && BRAND.inner) wrap.innerHTML = brandLogoMarkup();
        applyAccent();
      });
    }

    // 重新启动期间主题可能已更改：--font-family 并且颜色可读
    // 从显示时的 documentElement 开始，不需要重新计算任何内容。
    if (targetEl) {
      targetEl.textContent = target
        ? (T("我切换到", "Switching to ") + target)
        : (opts.label || T("恢复会话", "Restoring the session"));
    }
    cycleSteps(opts.mode === "return" ? STEPS_RETURN : STEPS_SWITCH, opts.mode === "return");
    // 一次重新启动的两个阶段，该条严格单调地仅向前进行：
    // 重新启动之前 - 高达 60%（100% 时没有错误完成），
    // 重新启动后，我们拾取保存的百分比（从 60%）并平滑地将其增加到 98%，
    // 当 UI 实际渲染时， hide()/complete() 会使其达到 100%。
    if (opts.mode === "return") {
      var saved = 60;
      try {
        var recP = JSON.parse(localStorage.getItem("__agyCoreRestart") || "{}") || {};
        if (typeof recP.pct === "number" && recP.pct >= 60 && recP.pct < 98) saved = recP.pct;
      } catch (e) {}
      startProgress(saved, 98);
    } else {
      startProgress(0, 60);
    }
    // 提示：重启后返回时，显示与之前相同的内容
    // （这样它在重启过程中就不会改变），否则我们就采取循环中的下一个。
    var firstTip = null;
    if (opts.mode === "return" && typeof opts.tip === "number" && TIPS[opts.tip]) {
      firstTip = { idx: opts.tip, text: TIPS[opts.tip] };
    } else {
      firstTip = takeTip();
    }
    renderTip(firstTip.text);
    if (opts.mode === "switch") {
      updateRestartFlag(function (rec) { rec.tip = firstTip.idx; });
    }
    clearInterval(timers.tip);
    timers.tip = setInterval(nextTip, 3400);
    clearTimeout(timers.guard);
    timers.guard = setTimeout(hide, opts.guardMs || 25000);
  }

  // 将进度条调至 100% 并调用回调（在重新加载之前使用）
  function complete(cb) {
    clearInterval(timers.tick);
    if (fillEl) fillEl.style.width = "100%";
    if (pctEl) pctEl.textContent = "100%";
    // 不要留下打字机上的单词（“G”）的一部分
    setStatusNow(T("完成", "Done"));
    setTimeout(function () { if (cb) cb(); }, 420);
  }

  function hide() {
    if (!el) return;
    clearInterval(timers.tick);
    clearInterval(timers.type);
    clearInterval(timers.tip);
    clearInterval(timers.steps);
    clearTimeout(timers.guard);
    if (fillEl) fillEl.style.width = "100%";
    if (pctEl) pctEl.textContent = "100%";
    setStatusNow(T("完成", "Done"));
    var node = el;
    el = null;
    // 让条带到达末端，然后才溶解屏幕
    setTimeout(function () {
      node.classList.remove("in");
      node.classList.add("out");
      setTimeout(function () {
        if (node && node.parentNode) node.parentNode.removeChild(node);
      }, 260);
    }, 300);
  }

  function isActive() { return !!el; }

  function maybeRestore() {
    var raw = null;
    try { raw = localStorage.getItem("__agyCoreRestart"); } catch (e) { return; }
    if (!raw) return;
    var d = null;
    try { d = JSON.parse(raw); } catch (e) { return; }
    if (!d || !d.ts || (Date.now() - d.ts) > 300000) {
      try { localStorage.removeItem("__agyCoreRestart"); } catch (e) {}
      return;
    }
    show({ mode: "return", target: d.label || "", variant: d.variant || null, tip: (typeof d.tip === "number" ? d.tip : null), guardMs: 95000 });

    // 仅当应用程序实际呈现 UI 时我们才离开（startup_ready.js
    // 发送“agy-ui-ready”），加上短暂的停顿和两帧 - 否则在
    // 移除屏幕并首次绘制聊天内容后，空白背景会闪烁。
    var finished = false;
    function finish(delay) {
      if (finished) return;
      finished = true;
      setTimeout(function () {
        try {
          requestAnimationFrame(function () {
            requestAnimationFrame(hide);
          });
        } catch (e) { hide(); }
      }, delay || 0);
    }

    if (window.__agyUiReady) {
      finish(360);
    } else {
      document.addEventListener("agy-ui-ready", function () { finish(380); }, { once: true });
    }

    /* 在自定义模式下，核心需要更长的时间来加热（网关+
     * discovery），并且启动 RPC React 可能需要比以前明显更长的时间
     * 15秒。此前，截止时间过后，屏幕无条件消失
     * （finish(0) -> hide() 强制“100% 完成”）并留下空白的黑暗
     * 屏幕上，startup_ready 重新加载了页面一圈，不允许
     * 将会结束。现在屏幕会保持打开状态，直到 UI 真正准备好为止
     * 长达 90 秒；如果 UI 仍未升起，则每次重新启动一到两次
     * 已保存带有更新标志的聊天路线（屏幕将出现
     * 再次），然后我们离开，将场景交给错误屏幕
     * startup_ready. */
    var deadline = Date.now() + 90000;
    var poll = setInterval(function () {
      var ready = window.__agyUiReady ||
                  document.querySelector("[data-testid='agent-input-box']") ||
                  document.querySelector(".entrance-auth-panel") ||
                  document.querySelector("[data-testid='projects-home']");
      if (ready) {
        clearInterval(poll);
        finish(360);
      } else if (Date.now() > deadline) {
        clearInterval(poll);
        var attempts = (typeof d.reloads === "number" ? d.reloads : 0);
        if (attempts < 2) {
          var dest = d.path || "/";
          try {
            var nav = JSON.parse(localStorage.getItem("__agyNavRestore") || "null");
            if (nav && nav.path) dest = nav.path;
          } catch (e) {}
          updateRestartFlag(function (rec) {
            rec.ts = Date.now();
            rec.reloads = attempts + 1;
            rec.pct = 60;
          });
          try { location.replace(dest); return; } catch (e) {}
        }
        finish(0);
      }
    }, 200);
  }

  window.__agyLoading = {
    __installed: true,
    show: show,
    hide: hide,
    complete: complete,
    isActive: isActive,
    tips: TIPS
  };

  try {
    // 该脚本位于最开始<head>，因此我们立即启动它：
    // 你等不及 DOMContentLoaded - 它被巨大的 defer-bundle 延迟了
    // main.js 和屏幕晚了几秒钟出现，留下空白
    // WebView 重新加载后（黑色）间隙。
    maybeRestore();
    document.addEventListener("DOMContentLoaded", function () {
      try {
        if (el && el.parentNode === document.documentElement && document.body) {
          document.body.appendChild(el);
        }
      } catch (e) {}
    }, { once: true });
  } catch (e) {}
})();
