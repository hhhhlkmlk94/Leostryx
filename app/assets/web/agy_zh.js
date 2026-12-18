/* Antigravity RU — small runtime fixes on top of the original 2.4.1 bundle.
 * Never moves or edits React-owned nodes; only adds its own fixed elements. */
(function () {
  "use strict";
  if (window.__agyRuFixes) return;
  window.__agyRuFixes = true;

  /* ---- 统一的 DOM 突变管理器（取代 12 个子树-MutationObserver）--- */
  var domBus = window.__agyDomBus || (function () {
    var childFrameCbs = [];
    var childMutCbs = [];
    var anyMutCbs = [];
    var frameScheduled = false;
    var dirtyWhileHidden = false;
    var started = false;

    function runChildFrames() {
      frameScheduled = false;
      if (document.hidden) { dirtyWhileHidden = true; return; }
      for (var i = 0; i < childFrameCbs.length; i++) {
        try { childFrameCbs[i](); } catch (_) {}
      }
    }
    function scheduleChildFrame() {
      if (frameScheduled) return;
      if (document.hidden) { dirtyWhileHidden = true; return; }
      frameScheduled = true;
      requestAnimationFrame(runChildFrames);
    }
    function ensureStarted() {
      if (started || typeof MutationObserver === "undefined") return;
      var target = document.documentElement;
      if (!target) return;
      started = true;
      try {
        new MutationObserver(function (records) {
          var childRecs = null;
          for (var i = 0; i < records.length; i++) {
            if (records[i].type === "childList") {
              if (!childRecs) childRecs = [];
              childRecs.push(records[i]);
            }
          }
          if (anyMutCbs.length) {
            for (var a = 0; a < anyMutCbs.length; a++) {
              try { anyMutCbs[a](records); } catch (_) {}
            }
          }
          if (childRecs) {
            for (var c = 0; c < childMutCbs.length; c++) {
              try { childMutCbs[c](childRecs); } catch (_) {}
            }
            if (childFrameCbs.length) scheduleChildFrame();
          }
        }).observe(target, { childList: true, characterData: true, subtree: true });
      } catch (_) {}
      document.addEventListener("visibilitychange", function () {
        if (!document.hidden && dirtyWhileHidden) {
          dirtyWhileHidden = false;
          scheduleChildFrame();
        }
      });
    }
    return {
      onChildFrame: function (fn) {
        if (typeof fn !== "function") return;
        childFrameCbs.push(fn);
        ensureStarted();
      },
      onChildMutations: function (fn) {
        if (typeof fn !== "function") return;
        childMutCbs.push(fn);
        ensureStarted();
      },
      onAnyMutations: function (fn) {
        if (typeof fn !== "function") return;
        anyMutCbs.push(fn);
        ensureStarted();
      },
      scheduleChildFrame: scheduleChildFrame
    };
  })();
  window.__agyDomBus = domBus;

  /* ---- Bug 1：重启内核后恢复路由----------------
   * restartCore() 完全重新加载 WebView → React 安装在“/”（项目）上。
   * 在安装 React 之前读取保存的 href（执行延迟脚本）
   * 按照加载顺序同步，React 也延迟 - 在我们之前运行，
   * 但这里的history.replaceState会在渲染路由器之前更改URL）。 */
  try {
    var __agyNavRestore = localStorage.getItem("__agyNavRestore");
    if (__agyNavRestore) {
      var __agyNavData = JSON.parse(__agyNavRestore);
      if (__agyNavData && __agyNavData.ts && (Date.now() - __agyNavData.ts) < 300000 && __agyNavData.path) {
        // 相对页面 URL 必须从内核根解析：之后
        // 将State替换为深度路由（/c/<uuid>/section/…），不带<base>
        // ./ generated/… 转到/c/ generated/…，内核发送 HTML 和脚本
        // 因“意外标记 '<'”而崩溃。 index.html 将 <base> 放在我们前面，
        // 这是重做/单独构建的保险。
        try {
          if (!document.querySelector("base")) {
            var __agyBase = document.createElement("base");
            __agyBase.setAttribute("href", "/");
            (document.head || document.documentElement).appendChild(__agyBase);
          }
        } catch (_) {}
        // 路由器渲染之前的replaceState - React Router在安装时读取位置
        if (window.history && window.history.replaceState) {
          window.history.replaceState(null, "", __agyNavData.path);
        }
        // 我们留下一条注释：加载失败（内核发送了 HTML
        // script) 通过重新加载进行处理，并且路径应该在其后继续存在。
        // 只有当实际绘制了所需的路线时，我们才将其删除。
        (function () {
          var tries = 0;
          var t = setInterval(function () {
            var cur = location.pathname + location.search + location.hash;
            var box = document.querySelector("[data-testid='agent-input-box']");
            if ((cur === __agyNavData.path && box) || ++tries > 60) {
              clearInterval(t);
              if (cur === __agyNavData.path && box) {
                try { localStorage.removeItem("__agyNavRestore"); } catch (_) {}
              }
            }
          }, 250);
        })();
      } else {
        localStorage.removeItem("__agyNavRestore");
      }
    }
  } catch (_) {}


  /* 本地化：该层在包的顶部添加界面元素，
     因此，您需要自己选择 RU/EN 字符串。我们同样依靠
     与其他模块 (window.__agyI18n) 一样的事实来源，具有回滚功能
     关于 AgyLang 和系统语言。 */
  function ruLang() {
    try {
      if (window.__agyI18n && typeof window.__agyI18n.getLanguage === "function") {
        return window.__agyI18n.getLanguage() === "zh";
      }
    } catch (e) {}
    try {
      var l = window.AgyLang && window.AgyLang.getLang && window.AgyLang.getLang();
      if (l === "zh") return true;
      if (l === "en") return false;
    } catch (e) {}
    return !/^en\b/i.test(navigator.language || "");
  }
  function T(r, e) { return ruLang() ? r : e; }
  window.__agyT = T;

  /* The two Gemini announcement cards are supplied by the core in English. */
  var announcementTranslations = {
    "Gemini 4 Carbon now available!": "Gemini 4 Carbon 现已上市！",
    "Both Carbon and Argon are now included as part of the entire Gemini entitlement, so you can use them for much longer.": "碳和氩现在包含在双子座总体限制中，因此它们可以使用更长时间。",
    "Introducing Gemini 4 Neon": "Gemini 4 Neon 简介",
    "Our best balance of intelligence, cost, and latency. Get building today with Neon.": "能力、成本和响应速度的最佳平衡。今天开始使用 Neon。",
    "Notification Preferences": "通知设置",
    "Choose whether to be notified when the agent needs your attention or completes a task.": "选择是否在客服人员需要您的关注或完成任务时接收通知。",
    "Allow Gemini to notify you when the agent needs your attention or completes a task.": "当客服人员需要您的关注或完成任务时允许通知。"
  };
  function translateAnnouncements(root) {
    if (!ruLang() || !root || !root.isConnected) return;
    if (root.nodeType === Node.TEXT_NODE) {
      var replacement = announcementTranslations[root.nodeValue.trim()];
      if (replacement) root.nodeValue = replacement;
      return;
    }
    var walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      var node = walker.currentNode;
      var translated = announcementTranslations[node.nodeValue.trim()];
      if (translated) node.nodeValue = translated;
    }
  }
  var annPending = new Set();
  var annRaf = 0;
  function flushAnnouncements() {
    annRaf = 0;
    if (!ruLang()) { annPending.clear(); return; }
    annPending.forEach(function (node) {
      if (node && node.isConnected) translateAnnouncements(node);
    });
    annPending.clear();
  }
  function queueAnnouncement(node) {
    if (!ruLang() || !node) return;
    annPending.add(node);
    if (!annRaf) annRaf = requestAnimationFrame(flushAnnouncements);
  }
  domBus.onAnyMutations(function (changes) {
    if (!ruLang()) return;
    for (var i = 0; i < changes.length; i++) {
      var change = changes[i];
      if (change.type === "characterData") {
        queueAnnouncement(change.target);
      } else if (change.addedNodes && change.addedNodes.length) {
        for (var j = 0; j < change.addedNodes.length; j++) {
          var node = change.addedNodes[j];
          if (node.nodeType === Node.ELEMENT_NODE || node.nodeType === Node.TEXT_NODE) {
            queueAnnouncement(node);
          }
        }
      }
    }
  });
  translateAnnouncements(document.documentElement);

  // Apply the form surface directly to the card so sheet styles cannot override it.
  window.__agyPaintSettingsDialog = function (root) {
    var card = root.querySelector(".agy-settings-form");
    if (!card) return;
    var base = getComputedStyle(card).getPropertyValue("--background").trim();
    var light = document.documentElement.matches(".light,.theme-light") ||
      document.body.matches(".light,.theme-light");
    var rgb = parseColorToRgb(base, light ? { r: 235, g: 236, b: 241 } : { r: 36, g: 39, b: 58 });
    card.style.setProperty("background-color", "rgba(" + rgb.r + "," + rgb.g + "," + rgb.b + ",0.96)", "important");
  };

  /* ---- Themed In-App Dialogs (__agyAlert & __agyConfirm) -----------------
   * Replaces native Chromium alert() and confirm() dialogs with elegant
   * themed cards styled to match the active light/dark theme. */
  function createThemedDialog() {
    var old = document.getElementById("agy-themed-dialog");
    if (old) old.remove();
    var dlg = document.createElement("div");
    dlg.id = "agy-themed-dialog";
    dlg.style.cssText = "position:fixed;inset:0;z-index:2147483640;background:transparent!important;backdrop-filter:none!important;-webkit-backdrop-filter:none!important;display:flex;align-items:center;justify-content:center;padding:20px;box-sizing:border-box;";
    return dlg;
  }

  function agyAlert(msg, title, onClose) {
    try {
      var dlg = createThemedDialog();
      var safeTitle = title ? String(title) : "";
      var safeMsg = String(msg || "");
      dlg.innerHTML =
        '<div class="agy-themed-dialog-card" style="box-sizing:border-box;background:var(--card, #1c1c1e);color:var(--foreground, #eee);border:1px solid var(--agy-glass-border, var(--border, rgba(127,127,127,.3)));border-radius:18px;padding:20px;width:min(100%,420px);box-shadow:var(--agy-glass-shadow, 0 16px 40px rgba(0,0,0,.5));display:flex;flex-direction:column;gap:14px;">' +
          (safeTitle ? '<div style="font-weight:600;font-size:15px;color:var(--foreground,#eee);">' + safeTitle + '</div>' : '') +
          '<div style="font-size:13.5px;line-height:1.45;color:var(--foreground,#ddd);white-space:pre-wrap;word-break:break-word;">' + safeMsg + '</div>' +
          '<div style="display:flex;justify-content:flex-end;gap:10px;margin-top:4px;">' +
            '<button type="button" class="agy-dialog-ok" style="background:var(--primary, #0b84ff);color:#fff;border:none;border-radius:10px;padding:8px 18px;font-size:13px;font-weight:600;cursor:pointer;">OK</button>' +
          '</div>' +
        '</div>';
      document.body.appendChild(dlg);
      var btnOk = dlg.querySelector(".agy-dialog-ok");
      if (btnOk) btnOk.focus();
      var close = function () {
        try { dlg.remove(); } catch (_) {}
        if (typeof onClose === "function") onClose();
      };
      if (btnOk) btnOk.onclick = close;
      dlg.onclick = function (e) { if (e.target === dlg) close(); };
    } catch (_) {
      try { nativeAlert(msg); } catch (__) {}
    }
  }

  function agyConfirm(msg, onOk, title, onCancel) {
    try {
      var dlg = createThemedDialog();
      var safeTitle = title ? String(title) : "";
      var safeMsg = String(msg || "");
      dlg.innerHTML =
        '<div class="agy-themed-dialog-card" style="box-sizing:border-box;background:var(--card, #1c1c1e);color:var(--foreground, #eee);border:1px solid var(--agy-glass-border, var(--border, rgba(127,127,127,.3)));border-radius:18px;padding:20px;width:min(100%,420px);box-shadow:var(--agy-glass-shadow, 0 16px 40px rgba(0,0,0,.5));display:flex;flex-direction:column;gap:14px;">' +
          (safeTitle ? '<div style="font-weight:600;font-size:15px;color:var(--foreground,#eee);">' + safeTitle + '</div>' : '') +
          '<div style="font-size:13.5px;line-height:1.45;color:var(--foreground,#ddd);white-space:pre-wrap;word-break:break-word;">' + safeMsg + '</div>' +
          '<div style="display:flex;justify-content:flex-end;gap:10px;margin-top:4px;">' +
            '<button type="button" class="agy-dialog-cancel" style="background:var(--muted, #2a2a2e);color:var(--foreground, #eee);border:1px solid var(--border, rgba(127,127,127,.3));border-radius:10px;padding:8px 16px;font-size:13px;font-weight:500;cursor:pointer;">' + T("取消", "Cancel") + '</button>' +
            '<button type="button" class="agy-dialog-ok" style="background:var(--primary, #0b84ff);color:#fff;border:none;border-radius:10px;padding:8px 18px;font-size:13px;font-weight:600;cursor:pointer;">' + T("确认", "Confirm") + '</button>' +
          '</div>' +
        '</div>';
      document.body.appendChild(dlg);
      var btnCancel = dlg.querySelector(".agy-dialog-cancel");
      var btnOk = dlg.querySelector(".agy-dialog-ok");
      if (btnOk) btnOk.focus();
      var close = function (confirmed) {
        try { dlg.remove(); } catch (_) {}
        if (confirmed) {
          if (typeof onOk === "function") onOk();
        } else {
          if (typeof onCancel === "function") onCancel();
        }
      };
      if (btnCancel) btnCancel.onclick = function () { close(false); };
      if (btnOk) btnOk.onclick = function () { close(true); };
      dlg.onclick = function (e) { if (e.target === dlg) close(false); };
    } catch (_) {
      try { if (nativeConfirm(msg) && typeof onOk === "function") onOk(); } catch (__) {}
    }
  }

  var nativeAlert = window.alert ? window.alert.bind(window) : function () {};
  var nativeConfirm = window.confirm ? window.confirm.bind(window) : function () { return true; };
  window.__agyAlert = agyAlert;
  window.__agyConfirm = agyConfirm;
  window.alert = function (msg) { agyAlert(msg); };

  /* ---- Dynamic Theme-Adaptive Glass Variables ----------------------------
   * Reads the active theme tokens (--background, --foreground) directly from
   * document.documentElement (which main.js updates on theme switch) and sets
   * precise RGBA glass tokens for all menus, dropdowns, and popups.
   * Supports Default Dark, Default Light, and ALL theme presets (Dracula,
   * Catppuccin, One Dark, Monokai, Tokyo Night, Gruvbox, etc.). */
  function parseColorToRgb(str, fallback) {
    if (!str || typeof str !== "string") return fallback;
    str = str.trim();
    if (str.startsWith("#")) {
      var raw = str.slice(1);
      if (raw.length === 3) raw = raw[0] + raw[0] + raw[1] + raw[1] + raw[2] + raw[2];
      if (raw.length === 6) {
        var num = parseInt(raw, 16);
        if (!isNaN(num)) return { r: (num >> 16) & 255, g: (num >> 8) & 255, b: num & 255 };
      }
      return fallback;
    }
    var m = str.match(/rgba?\((\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i);
    if (m) {
      return { r: parseInt(m[1], 10), g: parseInt(m[2], 10), b: parseInt(m[3], 10) };
    }
    var spaceM = str.match(/^(\d+)\s+(\d+)\s+(\d+)$/);
    if (spaceM) {
      return { r: parseInt(spaceM[1], 10), g: parseInt(spaceM[2], 10), b: parseInt(spaceM[3], 10) };
    }
    return fallback;
  }

  var lastGlassBg = "";
  var lastGlassFg = "";
  var lastGlassDark = null;
  var lastGlassPrimary = "";

  function updateGlassTheme() {
    var doc = document.documentElement;
    var body = document.body;
    if (!doc) return;
    var bg = (doc.style && doc.style.getPropertyValue("--background")) || "";
    var fg = (doc.style && doc.style.getPropertyValue("--foreground")) || "";
    var primary = (doc.style && doc.style.getPropertyValue("--primary")) || "";
    if (!bg) {
      try { bg = getComputedStyle(doc).getPropertyValue("--background") || ""; } catch (e) {}
    }
    if (!fg) {
      try { fg = getComputedStyle(doc).getPropertyValue("--foreground") || ""; } catch (e) {}
    }
    if (!primary) {
      try { primary = getComputedStyle(doc).getPropertyValue("--primary") || ""; } catch (e) {}
    }

    /* agyBrandConfig 不会覆盖 --primary：仅品牌强调色
       徽标/图标/启动画面 (agy_brand.js applyColor()) 和 --primary
       直接取自选定的主题预设（Dracula、Monokai 等） */

    bg = bg.trim();
    fg = fg.trim();

    // 可靠的深色/浅色主题检测：
    // 1. 检查 document.body 类（main.js 将 theme-light / theme-dark 专门切换到 body）
    // 2.计算背景亮度（lum < 128）
    var isLight = !!(body && (body.classList.contains("theme-light") || body.classList.contains("light")));
    var isDarkExplicit = !!(body && (body.classList.contains("dark") || body.classList.contains("theme-dark") || body.classList.contains("dark-theme")));
    var tempBgRgb = parseColorToRgb(bg, { r: 24, g: 24, b: 28 });
    var lum = (tempBgRgb.r * 299 + tempBgRgb.g * 587 + tempBgRgb.b * 114) / 1000;
    var isDark = isLight ? false : (isDarkExplicit ? true : lum < 128);

    // 将 documentElement.classList 与主题值同步，以便 html.light 和 html.dark CSS 选择器完美工作
    doc.classList.toggle("dark", isDark);
    doc.classList.toggle("light", !isDark);

    primary = primary.trim() || (isDark ? "#a3e635" : "#0b84ff");

    if (bg === lastGlassBg && fg === lastGlassFg && isDark === lastGlassDark && primary === lastGlassPrimary) return;
    lastGlassBg = bg;
    lastGlassFg = fg;
    lastGlassDark = isDark;
    lastGlassPrimary = primary;

    var bgRgb = parseColorToRgb(bg, isDark ? { r: 24, g: 24, b: 28 } : { r: 255, g: 255, b: 255 });
    var fgRgb = parseColorToRgb(fg, isDark ? { r: 220, g: 220, b: 220 } : { r: 20, g: 20, b: 20 });

    // 纯透明度：深色 0.88 - 恰好 - 背景，不强调填充。
    // Light 0.82：主题背景 + ~6% --primary。调暗至黑色给出
    // 任何浅色主题上的相同灰色胶片。
    var sR = bgRgb.r;
    var sG = bgRgb.g;
    var sB = bgRgb.b;
    var alpha = 0.88;
    if (!isDark) {
      var accent = parseColorToRgb(primary, { r: 11, g: 132, b: 255 });
      var wash = 0.06;
      sR = sR * (1 - wash) + accent.r * wash;
      sG = sG * (1 - wash) + accent.g * wash;
      sB = sB * (1 - wash) + accent.b * wash;
      alpha = 0.82;
    }
    var surface = "rgba(" + Math.round(sR) + ", " + Math.round(sG) + ", " +
      Math.round(sB) + ", " + alpha + ")";
    /* 下拉列表、子菜单和上下文菜单的 100% 不透明表面 (alpha 1.0)：
       OLED - #000000，深色主题 - rgb(...)，浅色主题 - #ffffff */
    var surfaceDense = isDark
      ? ((doc.classList.contains("theme-oled") || (body && body.classList.contains("theme-oled")))
          ? "#000000"
          : "rgb(" + Math.min(255, Math.round(sR * 1.08 + 8)) + ", " +
                     Math.min(255, Math.round(sG * 1.08 + 8)) + ", " +
                     Math.min(255, Math.round(sB * 1.08 + 8)) + ")")
      : "#ffffff";
    var surfaceOpaque = surfaceDense;

    var border = "color-mix(in srgb, " + primary + " " + (isDark ? "26%" : "25%") + ", " + (isDark ? "rgba(255, 255, 255, 0.14)" : "rgba(0, 0, 0, 0.14)") + ")";
    var hover = "color-mix(in srgb, " + primary + " " + (isDark ? "15%" : "14%") + ", transparent)";
    var active = "color-mix(in srgb, " + primary + " " + (isDark ? "26%" : "24%") + ", transparent)";
    var shadow = isDark
      ? "0 18px 46px -6px rgba(0, 0, 0, 0.55), 0 0 0 1px color-mix(in srgb, " + primary + " 18%, transparent)"
      : "0 14px 38px -4px rgba(0, 0, 0, 0.14), 0 0 0 1px color-mix(in srgb, " + primary + " 14%, transparent)";

    [doc, body].forEach(function (el) {
      if (!el || !el.style) return;
      el.style.setProperty("--agy-glass-surface", surface, "important");
      el.style.setProperty("--agy-glass-surface-dense", surfaceDense, "important");
      el.style.setProperty("--agy-glass-surface-opaque", surfaceOpaque, "important");
      el.style.setProperty("--agy-menu-bg", surface, "important");
      el.style.setProperty("--agy-glass-border", border, "important");
      el.style.setProperty("--agy-glass-item-hover", hover, "important");
      el.style.setProperty("--agy-glass-item-active", active, "important");
      el.style.setProperty("--agy-glass-shadow", shadow, "important");
      el.style.setProperty("--popover", surface, "important");
    });
  }
  window.__agyUpdateGlassTheme = updateGlassTheme;
  updateGlassTheme();
  if (typeof MutationObserver !== "undefined") {
    try {
      var themeObs = new MutationObserver(updateGlassTheme);
      if (document.documentElement) {
        themeObs.observe(document.documentElement, {
          attributes: true,
          attributeFilter: ["style", "class"]
        });
      }
      if (document.body) {
        themeObs.observe(document.body, {
          attributes: true,
          attributeFilter: ["style", "class"]
        });
      }
    } catch (_) {}
  }


  /* ---- Usage: "Refreshing…" without changing the panel height ----------
   * 2.4.1 inserts a status row (+ separator) above the quota list while it
   * refreshes, so the sheet grows and then shrinks. agy_zh.css hides that row;
   * here we mirror its presence as a small spinner pinned to the right end of
   * the sheet header (the row with "‹ Usage"). */
  var ROW_SEL = '[data-testid="model-quota-refreshing"]';
  var badge = null;
  var raf = 0;

  function inlineRow() {
    // Only the inline variant (the empty-state one is a tall flex-col block
    // that IS the content and stays as it is).
    var rows = document.querySelectorAll(ROW_SEL);
    for (var i = 0; i < rows.length; i++) {
      if (!rows[i].classList.contains("flex-col") && rows[i].getClientRects().length === 0) return rows[i];
    }
    return null;
  }

  function headerFor(row) {
    // The scroll list is the row's parent; the header is the nearest preceding
    // block above it that starts higher on screen inside the same sheet.
    var list = row.parentElement;
    if (!list) return null;
    var listTop = list.getBoundingClientRect().top;
    var node = list;
    for (var depth = 0; node && depth < 6; depth++) {
      var prev = node.previousElementSibling;
      while (prev) {
        var r = prev.getBoundingClientRect();
        if (r.height > 16 && r.bottom <= listTop + 2 && r.width > 120) return prev;
        prev = prev.previousElementSibling;
      }
      node = node.parentElement;
    }
    return null;
  }

  function label() {
    var lang = "";
    try { lang = (window.AgyLang && window.AgyLang.getLang()) || ""; } catch (e) {}
    if (lang === "system" || !lang) lang = !/^en\b/i.test(navigator.language || "") ? "zh" : "en";
    return lang === "zh" ? "更新中…" : "Refreshing…";
  }

  function place() {
    raf = 0;
    var row = inlineRow();
    var header = row && headerFor(row);
    if (!header) {
      if (badge) badge.style.display = "none";
      return;
    }
    if (!badge) {
      badge = document.createElement("div");
      badge.className = "agy-usage-refreshing";
      badge.setAttribute("role", "status");
      badge.setAttribute("aria-live", "polite");
      badge.innerHTML = '<span class="agy-usage-spin" aria-hidden="true"></span><span class="agy-usage-text"></span>';
      document.body.appendChild(badge);
    }
    badge.querySelector(".agy-usage-text").textContent = label();
    var r = header.getBoundingClientRect();
    badge.style.display = "flex";
    badge.style.top = Math.round(r.top) + "px";
    badge.style.height = Math.round(r.height) + "px";
    badge.style.right = Math.max(12, Math.round(window.innerWidth - r.right + 16)) + "px";
  }

  function schedule() { if (!raf) raf = requestAnimationFrame(place); }

  function start() {
    domBus.onChildFrame(place);
    window.addEventListener("resize", schedule, { passive: true });
    document.addEventListener("scroll", schedule, { passive: true, capture: true });
  }
  if (document.body) start(); else document.addEventListener("DOMContentLoaded", start, { once: true });

  /* ---- Composer focus stability --------------------------------------------
   * Tapping toolbar controls (+, model selector, shield, mic, subagent) must NOT
   * steal focus or cause unwanted keyboard opening when closed, but user focus
   * on the editor must NEVER be blocked, rejected or blurred. */
  var BOX = "[data-testid='agent-input-box']";
  var CONTROL_BUTTONS = "[data-testid^='模型选择器'],[aria-label='添加上下文'],[aria-label='添加上下文']," +
                        "#agy-subagent-btn,.agy-shield-btn,[data-testid='model-selector-trigger']";

  function isEditor(el) {
    return !!(el && el.nodeType === 1 && el.closest && el.closest(BOX) &&
      (el.isContentEditable || el.tagName === "TEXTAREA" || el.getAttribute("contenteditable") === "true"));
  }

  var toolbarSuppressFocusUntil = 0;
  function suppressComposerAutofocus(ms) {
    toolbarSuppressFocusUntil = Date.now() + (ms || 600);
    var ed = document.querySelector("[data-testid='agent-input-box'] [contenteditable='true']");
    if (ed && document.activeElement === ed) {
      try { ed.blur(); } catch (_) {}
    }
    var ae = document.activeElement;
    if (ae && isEditor(ae)) {
      try { ae.blur(); } catch (_) {}
    }
  }

  // 当您单击控制面板按钮（模型、添加上下文、屏蔽、子智能体）时，如果打开菜单，
  // 从编辑器中移除焦点并阻止寄生自动对焦，以便在不打开键盘的情况下显示菜单。
  document.addEventListener("pointerdown", function (e) {
    var t = e.target && e.target.nodeType === 1 ? e.target : (e.target && e.target.parentElement);
    if (!t || !t.closest) return;
    var btn = t.closest(CONTROL_BUTTONS) || t.closest("[data-testid^='model-selector'],[aria-label*='context'],[aria-label*='context'],[data-testid='model-selector-trigger'],.agy-add-context-menu,[role='menu'],[data-select-popup]");
    if (btn) {
      suppressComposerAutofocus(700);
    }
  }, true);

  /* 在菜单中打开和选择时防止键盘寄生自动对焦 */
  document.addEventListener("focusin", function (e) {
    if (Date.now() < toolbarSuppressFocusUntil) {
      var t = e.target;
      if (t && isEditor(t)) {
        try { t.blur(); } catch (_) {}
        if (e.stopImmediatePropagation) e.stopImmediatePropagation();
        e.preventDefault();
      }
    }
  }, true);

  /* 问题 6：单击模型选择器不应设置焦点。
     mousedown 上的 PreventDefault 会阻止按钮捕获焦点，但不会阻止
     单击（而不是指针向下），因此模型菜单将继续打开。 */
  document.addEventListener("mousedown", function (e) {
    var t = e.target && e.target.nodeType === 1 ? e.target : null;
    if (!t || !t.closest) return;
    if (t.closest("[data-testid^='model-selector'],[data-testid='model-selector-trigger'],[aria-label*='context'],[aria-label*='context']")) {
      suppressComposerAutofocus(700);
      try { e.preventDefault(); } catch (_) {}
    }
  }, true);

  // 单击编辑器区域可转移焦点；单击按钮/工具栏不会调出键盘
  document.addEventListener("click", function (e) {
    var t = e.target && e.target.nodeType === 1 ? e.target : null;
    if (!t || !t.closest) return;
    var box = t.closest(BOX);
    if (!box) return;
    if (t.closest("button,[role='button'],input,select,textarea,.agy-shield-btn,.agy-ctx-circle-btn,.agy-input-expand-btn,[data-testid='input-expand-toggle'],#agy-subagent-btn,[data-testid='input-attachment']")) {
      suppressComposerAutofocus(600);
      return;
    }
    var ed = box.querySelector("[contenteditable='true']");
    if (ed && (t === ed || ed.contains(t))) {
      toolbarSuppressFocusUntil = 0;
      if (document.activeElement !== ed) {
        try { ed.focus({ preventScroll: true }); } catch (_) { try { ed.focus(); } catch (__) {} }
      }
    }
  }, true);

  /* ---- Focus allowed again once an attachment is really added --- */
  domBus.onChildMutations(function (list) {
    for (var i = 0; i < list.length; i++) {
      var added = list[i].addedNodes;
      for (var j = 0; j < added.length; j++) {
        var n = added[j];
        if (n.nodeType === 1 && (n.matches("[data-testid='input-attachment']") || n.querySelector("[data-testid='input-attachment']"))) {
          setTimeout(focusEditor, 120);
          return;
        }
      }
    }
  });

  /* ---- Focus the chat input (after an action / after an attachment) ------ */
  function focusEditor() {
    var box = document.querySelector(BOX);
    if (!box) return;
    var el = box.querySelector("[contenteditable='true']");
    if (!el || box.contains(document.activeElement)) return;
    try { el.focus({ preventScroll: true }); } catch (e) { try { el.focus(); } catch (_) {} }
  }

  /* ---- Attach: Media must be as fast as Folder ---------------------------
   * `Folder` creates a *bare* <input type=file> (no accept) and Chromium hands
   * it to DocumentsUI at once. `Media` reuses the composer input; if that input
   * carries a long accept list (~80 MIME entries) the WebView resolves every
   * entry before the chooser is created — that is the visible delay.
   * The fix lives in the bundle (`generated/main.js`: PYb is the wildcard MIME),
   * so normally nothing is intercepted here. This listener is only a safety net
   * for a bundle update that brings the heavy list back: collapse `accept` to the
   * wildcard MIME and let the native path run unchanged.
   *
   * IMPORTANT: never preventDefault / stopPropagation on this click. React's
   * onClick is what calls input.click(); cancelling it (the old fast-picker
   * workaround did exactly that) leaves the dialog closed when the synthetic
   * picker fails, which is worse than the delay it tried to remove.
   * MainActivity.onShowFileChooser ignores `accept` entirely (always
   * ACTION_OPEN_DOCUMENT + ALLOW_MULTIPLE), so both entries behave identically. */
  function composerFileInput() {
    var box = document.querySelector(BOX) || document;
    var list;
    try { list = box.querySelectorAll("input[type='file']"); } catch (e) { return null; }
    for (var i = 0; i < list.length; i++) {
      if (!list[i].hasAttribute("webkitdirectory")) return list[i];
    }
    return null;
  }

  var MEDIA_LABEL = /^(Media|Медиа)$/;
  var ACTION_LABEL = /^(Mentions|Actions|Browser|Упоминания|Действия|Браузер)$/;

  function menuItemOf(el) {
    if (!el || !el.closest) return null;
    return el.closest("[role='menuitem'],[role='option']") ||
      el.closest("[role='menu'] button,[data-testid='bottom-sheet'] button");
  }

  document.addEventListener("click", function (e) {
    var item = menuItemOf(e.target);
    if (!item) return;
    var label = (item.textContent || "").trim();
    if (MEDIA_LABEL.test(label)) {
      var target = composerFileInput();
      var accept = target ? (target.getAttribute("accept") || "").trim() : "";
      if (accept.length > 40 && accept !== "*/*") {
        /* Heavy MIME list came back (bundle update): drop it. The native
           chooser ignores accept, so this only removes the pre-dialog stall. */
        target.setAttribute("accept", "*/*");
      }
      return;
    }
    /* Mentions / Actions / Browser insert a chip — the user types next, so the
       keyboard must come back without an extra tap. */
    if (ACTION_LABEL.test(label)) setTimeout(focusEditor, 140);
  }, true);

  /* ---- Chat input repaint nudge (No scroll jiggle) ------------------------ */
  /* `conversation-view` must never scroll: it is the flex column that holds the
   * message list AND the composer as siblings, so Chromium uses it to reveal the
   * caret when the keyboard opens, dragging the whole chat up ("detached" bug).
   * The only real scroller is `autoscroll-viewport` (the message list), which
   * does not contain the caret, so it is never auto-scrolled by the IME.
   * agy_zh.css already forces `overflow:hidden` here; this pins the offset in
   * case something else nudged it (and neutralises a stale pan on keyboard
   * open/close). Safe to run always — it is a no-op once the offset is 0. */
  var CONVO = "[data-testid='conversation-view']";
  function pinConvoScroll() {
    var list;
    try { list = document.querySelectorAll(CONVO); } catch (e) { return; }
    for (var i = 0; i < list.length; i++) {
      var el = list[i];
      if (el.scrollTop) el.scrollTop = 0;
      if (el.scrollLeft) el.scrollLeft = 0;
    }
  }
  document.addEventListener("scroll", function (e) {
    var t = e.target;
    if (t && t.matches && t.matches(CONVO)) pinConvoScroll();
  }, { capture: true, passive: true });

  function nudge() {
    pinConvoScroll();
    var box = document.querySelector(BOX);
    if (!box || !box.contains(document.activeElement)) return;
    compositingAncestors(document.activeElement || box).forEach(repaint);
  }
  function nudgeSeries() { [120, 350, 700].forEach(function (ms) { setTimeout(nudge, ms); }); }

  /* Whole-page repaint after returning from a system window */
  var OVERLAY_SEL = '[role="menu"],[role="listbox"],[role="dialog"],[data-select-popup],' +
    '[data-radix-popper-content-wrapper],.typeahead-popover,#typeahead-menu,' +
    '[data-testid="bottom-sheet"],[class*="animate-slideIn"],[class*="animate-in"],.z-\\[6000\\]';
  function repaintOverlays() {
    var nodes;
    try { nodes = document.querySelectorAll(OVERLAY_SEL); } catch (e) { return; }
    for (var i = 0; i < nodes.length; i++) repaint(nodes[i]);
  }
  function nudgePage() {
    repaintOverlays();
    var ae = document.activeElement;
    if (ae && ae !== document.body) compositingAncestors(ae).forEach(repaint);
  }
  var pageTimers = [];
  function nudgePageSeries() {
    pageTimers.forEach(clearTimeout);
    pageTimers = [0, 150, 400, 800].map(function (ms) { return setTimeout(nudgePage, ms); });
  }

  /* Settings / Providers inputs live inside the settings panel, which is a
   * transformed (animated) subtree with its own scroll container and compositing
   * layer. Toggling body opacity does not force that layer to repaint, so the
   * keyboard can leave a black overlay over the fields. Repaint the field's own
   * scroll ancestor directly (a 1px scroll jiggle + an opacity/transform no-op). */
  function scrollAncestor(el) {
    for (var p = el && el.parentElement; p; p = p.parentElement) {
      var cs;
      try { cs = getComputedStyle(p); } catch (e) { continue; }
      if (/(auto|scroll)/.test(cs.overflowY) && p.scrollHeight > p.clientHeight + 2) return p;
    }
    return document.scrollingElement || document.documentElement;
  }
  // Ancestors that sit on their own compositing layer (transform/filter/opacity/
  // fixed) — on this WebView the keyboard can leave that layer's texture black,
  // and only repainting THAT layer clears it.
  function compositingAncestors(el) {
    var out = [];
    for (var p = el && el.parentElement; p && p !== document.body; p = p.parentElement) {
      var cs; try { cs = getComputedStyle(p); } catch (e) { continue; }
      if ((cs.transform && cs.transform !== "none") || (cs.filter && cs.filter !== "none") ||
          (cs.backdropFilter && cs.backdropFilter !== "none") || /transform|opacity/.test(cs.willChange || "") ||
          (cs.opacity && cs.opacity !== "1") || cs.position === "fixed" || cs.position === "sticky") out.push(p);
    }
    return out;
  }
  /* Clear the black GPU texture on an ALREADY-compositing element by forcing it
   * to re-rasterize. A brief opacity delta does this; 0.999 for two frames is
   * imperceptible. CRITICAL: only call this on an element that is ALREADY its own
   * compositing layer (transform/filter/opacity/fixed). Never on <body> or a big
   * content scroller — toggling opacity there restructures child layers and makes
   * 它们闪烁黑色（“黑点”）。这就是为什么早期的广泛版本是
   * wrong: here we repaint ONLY the specific layer that blacked out. */
  // Do not mutate compositing transforms on live app layers. Concurrent
  // repaint timers can overwrite an animation or change stacking order.
  function repaint(n) { if (n) void n.offsetWidth; }
  function revealProviderField(el) {
    if (!el || !el.isConnected || document.activeElement !== el) return;
    var rect = el.getBoundingClientRect();
    var vv = window.visualViewport;
    var bottom = vv ? vv.offsetTop + vv.height : window.innerHeight;
    var top = vv ? vv.offsetTop : 0;
    if (rect.bottom > bottom - 12 || rect.top < top + 12) {
      try { el.scrollIntoView({block: "center", behavior: "auto"}); } catch (e) {}
    }
  }
  function revealProviderSeries(el) {
    fieldTimers.forEach(clearTimeout);
    fieldTimers = [0, 120, 300, 600].map(function (ms) { return setTimeout(function () { revealProviderField(el); }, ms); });
  }
  function nudgeField(el) {
    if (!el || !el.isConnected) return;
    try { el.scrollIntoView({ block: "center", behavior: "auto" }); } catch (e) {}
    // Compositing-safe: jiggle the scroll container by 1px (keeps the field above
    // the keyboard, re-rasterizes without layer changes).
    var sc = scrollAncestor(el);
    try { var top = sc.scrollTop; sc.scrollTop = top + 1; sc.scrollTop = top; } catch (e) {}
    // Clear the black texture ONLY on the containers that are already their own
    // compositing layer (the settings panel / popover). NOT body, NOT the scroll
    // container — repainting those causes the flashing black spots.
    compositingAncestors(el).forEach(repaint);
  }
  var fieldTimers = [];
  function nudgeFieldSeries(el) {
    fieldTimers.forEach(clearTimeout);
    fieldTimers = [0, 120, 300, 600, 1100, 1800].map(function (ms) { return setTimeout(function () { nudgeField(el); }, ms); });
  }
  document.addEventListener("visibilitychange", function () {
    if (document.visibilityState === "visible") {
      nudgePageSeries();
    }
  });

  /* Slash / mention list: show every item without an inner scroll (Out27),
   * compact rows, kept right above the input box. */
  // One viewport budget for the chat, the editable draft and the actions list.
  // The native WebView already excludes Android's navigation bar.
  function fitComposerViewport() {
    var views = document.querySelectorAll('[data-testid="conversation-view"]');
    var viewport = window.visualViewport;
    var visibleBottom = viewport
      ? Math.min(document.documentElement.clientHeight, viewport.offsetTop + viewport.height)
      : document.documentElement.clientHeight;
    for (var i = 0; i < views.length; i++) {
      var bounds = views[i].getBoundingClientRect();
      if (!bounds.width) continue;
      var limit = Math.max(0, Math.floor(visibleBottom - bounds.top)) + "px";
      if (views[i].style.getPropertyValue("--agy-chat-visible-height") !== limit) {
        views[i].style.setProperty("--agy-chat-visible-height", limit);
      }
    }
  }

  function fitTypeahead() {
    var menu = document.getElementById("typeahead-menu");
    var box = document.querySelector(BOX);
    if (!menu || !box || !box.closest('[data-testid="conversation-view"]')) return;
    menu.classList.add("agy-typeahead");
    var anchor = box.querySelector('[data-testid="input-attachment"]') || box;
    var chat = box.closest('[data-testid="conversation-view"]');
    var viewport = window.visualViewport;
    var top = Math.max(chat.getBoundingClientRect().top, viewport ? viewport.offsetTop : 0) + 4;
    var edge = anchor.getBoundingClientRect().top - 6;
    var available = Math.max(0, Math.floor(edge - top));
    menu.style.setProperty("max-height", "min(42vh, 260px, " + available + "px)", "important");
    var list = menu.querySelector("ul,[role=listbox]");
    if (list && list !== menu) {
      list.style.setProperty("max-height", "min(42vh, 250px, " + Math.max(0, available - 10) + "px)", "important");
      list.style.setProperty("overflow-y", "auto", "important");
    }
    menu.style.setProperty("top", Math.round(Math.max(top, edge - menu.getBoundingClientRect().height) + window.pageYOffset) + "px", "important");
  }
  /* Popovers / menus (projects "+", filter, …): narrow vertical cards like
   * Out27 — width by content, and the current value shown next to a row with
   * a submenu ("Group by  Project >") is hidden: it is visible in the submenu. */
  function fitPopups() {
    var ps = document.querySelectorAll("[class*='animate-slideIn']");
    for (var i = 0; i < ps.length; i++) {
      var p = ps[i];
      if (p.closest("[data-testid^='model-selector']") || p.querySelector("[data-testid^='model-selector'],[data-testid='model-quota-refreshing']")) continue;
      if (p.matches("[data-select-popup],[role='listbox'],[role='menu']")) continue;   // menus keep their own width   // selects keep trigger width
      if (p.querySelector("input,textarea,[contenteditable='true']")) continue;
      p.style.setProperty("width", "max-content", "important");
      p.style.setProperty("min-width", "0", "important");
      p.style.setProperty("max-width", "min(240px, calc(100vw - 16px))", "important");
      var rows = p.querySelectorAll("button,[role='menuitem'],.main-row-trigger");
      for (var r = 0; r < rows.length; r++) {
        var row = rows[r];
        var texts = [];
        for (var c = 0; c < row.children.length; c++) {
          var ch = row.children[c];
          if (ch.tagName !== "svg" && (ch.textContent || "").trim()) texts.push(ch);
        }
        if (texts.length < 2 || !row.querySelector("svg")) continue;
        for (var t = 1; t < texts.length; t++) {
          if (/text-(muted|secondary)-foreground/.test(texts[t].className || "") || texts[t].querySelector("[class*='text-muted'],[class*='text-secondary']") || t === texts.length - 1) {
            texts[t].style.setProperty("display", "none", "important");
          }
        }
      }
    }
  }
  /* 03_popup_positioning_engine.js 存档中的定位弹出窗口和列表：
   * 防止从屏幕的左右边缘飞出，而不会破坏基本 UI 的宽度和几何形状。 */
  function compactPoppers() {
    var popups = document.querySelectorAll(
      "[role='menu'], [class*='animate-slideIn']:not([data-select-popup])"
    );
    var viewW = (window.visualViewport && window.visualViewport.width) || window.innerWidth;
    for (var i = 0; i < popups.length; i++) {
      var popup = popups[i];
      if (popup.closest("[data-testid*='model-selector']") || popup.matches("[data-select-popup]") || popup.closest("[data-select-popup]") || popup.closest("[data-radix-popper-content-wrapper]") || popup.closest(".z-\\[6000\\]")) continue;
      var rect = popup.getBoundingClientRect();
      if (rect.width < 2 && rect.height < 2) continue;
      if (rect.right > viewW - 6) {
        var overflow = rect.right - (viewW - 6);
        var currentLeft = parseFloat(popup.style.left) || rect.left;
        popup.style.left = Math.max(6, Math.round(currentLeft - overflow)) + "px";
      }
      if (rect.left < 6) {
        popup.style.left = "6px";
      }
    }
  }

  /* Selects (Base UI select popup):
   * 包含项目描述的列表（在“设置”中：“安全配置文件”、“浏览器”）
   * 精确调整到卡片/列的宽度并与其左边缘对齐，
   * 不超越界限。 */
  var selTrigger = null, selLoop = 0;
  function selTick() {
    selLoop = 0;
    if (!document.querySelector("[data-select-popup]")) return;
    fitSelects();
    selLoop = requestAnimationFrame(selTick);
  }
  document.addEventListener("pointerdown", function (e) {
    var t = e.target && e.target.closest ? e.target.closest("[role='combobox'],[aria-haspopup],button") : null;
    if (t && !t.closest("[data-select-popup]")) selTrigger = t;
    if (!selLoop) requestAnimationFrame(selTick);
  }, true);
  document.addEventListener("click", function () {
    if (!selLoop) requestAnimationFrame(selTick);
  }, true);
  /* “安全配置文件”/“安全预设”和“执行策略”
     浏览器中的 JavaScript”/“浏览器 JavaScript 执行策略” - 仅这些
     这两个列表得到密集的玻璃（CSS：[data-select-popup][data-agy-dense]）。
     触发器显示当前值（“Turbo 模式”、“不要询问”），但其本身
     选择用 aria-labelledby="dropdown-label-... dropdown-value-..." 标记自己，
     其中第一个 id 是 <span> 以及设置行的标题。读标题
     从那里：它不依赖于语言、主题和布局。 */
  var DENSE_LABEL = /(Профиль безопасности|Security Preset|Политика выполнения|Execution Polic)/i;
  function denseLabelledBy(tr) {
    var ids = ((tr.getAttribute && tr.getAttribute("aria-labelledby")) || "").split(/\s+/), txt = "";
    for (var i = 0; i < ids.length; i++) {
      var el = ids[i] && document.getElementById(ids[i]);
      if (el) txt += " " + (el.textContent || "");
    }
    return DENSE_LABEL.test(txt);
  }
  /* 如果 aria-labelledby 缺失，则保留：向上设置行，直到
     它只包含一个选择 - 我们不会超出它的限制，否则我们将受到限制
     匹配将包括页面上的所有列表。 */
  function isDenseSelect(tr, p) {
    if (!tr) return false;
    if (denseLabelledBy(tr)) return true;
    var n = tr, depth = 0;
    while (n && n !== document.body && depth < 5) {
      var tx = n.innerText || "";
      if (tx.length < 400 && DENSE_LABEL.test(tx)) return true;
      if (depth && n.querySelectorAll("[role='combobox'],button[aria-haspopup],button[aria-expanded]").length > 1) break;
      n = n.parentElement;
      depth++;
    }
    /* 备份候选者（触发器可以由 aria-controls 或
       aria-expanded）我们仅通过标题进行检查 - 不向上。 */
    var cands = [p.id && document.querySelector('[aria-controls="' + p.id + '"]'),
                 document.querySelector('[role="combobox"][aria-expanded="true"], button[aria-expanded="true"]')];
    for (var c = 0; c < cands.length; c++) {
      if (cands[c] && cands[c] !== tr && denseLabelledBy(cands[c])) return true;
    }
    return false;
  }

  function fitSelects() {
    var ps = document.querySelectorAll("[data-select-popup]");
    for (var i = 0; i < ps.length; i++) {
      var p = ps[i];
      var opts = p.querySelectorAll("[role='option']");
      var described = false;
      for (var o = 0; o < opts.length; o++) {
        var opt = opts[o];
        if (opt.querySelector(".text-muted-foreground, .text-xs, [class*='text-muted']") ||
            (opt.innerText || "").split("\n").filter(function (x) { return x.trim(); }).length > 1) {
          described = true;
          break;
        }
      }
      p.dataset.agyDense = "1";
      p.style.setProperty("isolation", "isolate", "important");
      if (p.hasAttribute("data-leostryx-preset")) {
        p.style.setProperty("width", "var(--anchor-width)", "important");
        p.style.setProperty("min-width", "0", "important");
        p.style.setProperty("max-width", "var(--anchor-width)", "important");
        p.style.removeProperty("translate");
        delete p.dataset.agyDx;
        continue;
      }
      if (!described) {
        /* 通过触发按钮宽度（min-width: var(--trigger-width) from CSS）：
           无需对容器进行调整。每个集装箱宽度只有两个
           包含描述的列表（denseLabeledBy：“全局权限”、“浏览器”）。 */
        p.style.removeProperty("translate");
        delete p.dataset.agyDx;
        continue;
      }

      /* 厚的不透明背景 - 用于带有项目描述的列表。 */
      if (described && !p.hasAttribute("data-leostryx-settings-menu")) {
        var denseSurface = getComputedStyle(document.documentElement)
          .getPropertyValue("--agy-menu-bg").trim() ||
          getComputedStyle(document.documentElement)
          .getPropertyValue("--agy-glass-surface-opaque").trim() ||
          getComputedStyle(document.documentElement)
          .getPropertyValue("--agy-glass-surface-dense").trim();
        if (denseSurface) {
          p.style.setProperty("background", denseSurface, "important");
          p.style.setProperty("background-color", denseSurface, "important");
        }
        p.style.setProperty("isolation", "isolate", "important");
      }

      var tr = (selTrigger && selTrigger.isConnected ? selTrigger : null) ||
               (p.id ? document.querySelector('[aria-controls="' + p.id + '"]') : null) ||
               (p.querySelector("[role='listbox']") && p.querySelector("[role='listbox']").id ?
                document.querySelector('[aria-controls="' + p.querySelector("[role='listbox']").id + '"]') : null) ||
               document.querySelector('[role="combobox"][aria-expanded="true"], button[aria-expanded="true"]');

      var card = (tr && tr.closest && (tr.closest(".rounded-xl, .divide-y, [class*='rounded-xl']") || tr.closest(".space-y-2"))) ||
                 (tr && tr.parentElement) ||
                 document.querySelector(".space-y-2, [class*='rounded-xl']"),
          vw = window.innerWidth;

      while (card && card !== document.body) {
        var cs = getComputedStyle(card), r = card.getBoundingClientRect();
        if (r.width >= vw * 0.7 && parseFloat(cs.borderTopWidth) > 0 && parseFloat(cs.borderTopLeftRadius) > 0) break;
        card = card.parentElement;
      }
      var cr = card && card !== document.body ? card.getBoundingClientRect() : { left: 16, width: vw - 32 };
      var targetW = Math.round(cr.width);
      p.style.setProperty("width", targetW + "px", "important");
      p.style.setProperty("min-width", "0", "important");
      p.style.setProperty("max-width", targetW + "px", "important");
      var cur = parseFloat(p.dataset.agyDx || "0") || 0;
      var base = p.getBoundingClientRect().left - cur;      // 初始位置浮动ui
      var dx = Math.round(cr.left - base);
      if (dx !== cur) {
        p.dataset.agyDx = String(dx);
        p.style.setProperty("translate", dx + "px 0", "important");
      }
    }
  }

  domBus.onChildFrame(function () { fitPopups(); compactPoppers(); if (!selLoop) selTick(); });
  window.addEventListener("scroll", function () { if (!selLoop && document.querySelector("[data-select-popup]")) selTick(); }, true);
  window.addEventListener("resize", function () { if (!selLoop && document.querySelector("[data-select-popup]")) selTick(); }, true);

  var taRaf = 0;
  function queueComposerLayout() {
    if (taRaf) return;
    taRaf = requestAnimationFrame(function () {
      taRaf = 0;
      fitComposerViewport();
      fitTypeahead();
    });
  }
  domBus.onChildFrame(function () { fitComposerViewport(); fitTypeahead(); });
  window.addEventListener("resize", queueComposerLayout, {passive: true});
  if (window.visualViewport) {
    window.visualViewport.addEventListener("resize", queueComposerLayout, {passive: true});
    window.visualViewport.addEventListener("scroll", queueComposerLayout, {passive: true});
  }
  queueComposerLayout();
  window.addEventListener("focus", nudgePageSeries);
  window.addEventListener("pageshow", nudgePageSeries);
  document.addEventListener("load", function (e) {
    if (e.target && e.target.tagName === "IMG" && e.target.closest && e.target.closest("[data-testid='input-attachment']")) nudgePageSeries();
  }, true);
  domBus.onChildMutations(function (list) {
    for (var i = 0; i < list.length; i++) {
      var rm = list[i].removedNodes, ad = list[i].addedNodes, all = [];
      for (var a = 0; a < ad.length; a++) all.push(ad[a]);
      for (var r = 0; r < rm.length; r++) all.push(rm[r]);
      for (var j = 0; j < all.length; j++) {
        var n = all[j];
        if (n.nodeType === 1 && (n.matches("[data-testid='input-attachment']") || n.querySelector("[data-testid='input-attachment']"))) { nudgePageSeries(); return; }
      }
    }
  });

  /* A context menu / select popover / bottom sheet opens on its own compositing
   * layer; on this WebView that layer can appear fully black. Repaint it the
   * moment it is added (and once more after its slide-in settles). */
  var ovTimers = [];
  function repaintOverlaysSeries() {
    ovTimers.forEach(clearTimeout);
    ovTimers = [0, 60, 180, 360].map(function (ms) { return setTimeout(repaintOverlays, ms); });
  }
  domBus.onChildMutations(function (list) {
    for (var i = 0; i < list.length; i++) {
      var ad = list[i].addedNodes;
      for (var j = 0; j < ad.length; j++) {
        var n = ad[j];
        if (n.nodeType !== 1) continue;
        try {
          if ((n.matches && n.matches(OVERLAY_SEL)) || (n.querySelector && n.querySelector(OVERLAY_SEL))) { repaintOverlaysSeries(); return; }
        } catch (e) {}
      }
    }
  });

  /* 推理（Thinking）块是一个 maxHeight 可折叠的
   * its own scroll/transform panel; on this WebView that panel renders fully
   * black while it streams or when expanded. Repaint its compositing layers as it
   * updates. */
  var THINK = "[data-testid='thinking-collapsible-trigger']";
  function repaintThinking() {
    var trigs;
    try { trigs = document.querySelectorAll(THINK); } catch (e) { return; }
    for (var i = 0; i < trigs.length; i++) {
      var blk = trigs[i].parentElement; if (!blk) continue;
      compositingAncestors(trigs[i]).forEach(repaint);
      var kids = blk.querySelectorAll("*");
      for (var j = 0; j < kids.length && j < 80; j++) {
        var cs; try { cs = getComputedStyle(kids[j]); } catch (e) { continue; }
        if ((cs.transform && cs.transform !== "none") || /(auto|scroll)/.test(cs.overflowY) ||
            /transform|opacity/.test(cs.willChange || "") || (cs.opacity && cs.opacity !== "1") ||
            cs.position === "sticky") repaint(kids[j]);
      }
    }
  }
  var thTimer = 0;
  function repaintThinkingSoon() {
    if (thTimer) return;                         // throttle to ~8/sec while streaming
    thTimer = setTimeout(function () { thTimer = 0; repaintThinking(); }, 120);
  }
  domBus.onAnyMutations(function () {
    // About/changelog updates are unrelated to the background chat. Scanning
    // and forcing layout on its thinking blocks can disturb the transparent UI.
    try {
      if (document.querySelector('.agy-about-host [data-about-section], [data-changelog-modal]')) return;
      if (document.querySelector(THINK)) repaintThinkingSoon();
    } catch (e) {}
  });
  // Expand / collapse: repaint through the animation.
  document.addEventListener("click", function (e) {
    var t = e.target;
    if (t && t.closest && t.closest(THINK)) { [0, 80, 220, 420].forEach(function (ms) { setTimeout(repaintThinking, ms); }); }
  }, true);

  document.addEventListener("focusin", function (e) {
    var t = e.target;
    if (!t || !t.closest) return;
    if (t.closest(BOX)) { nudgeSeries(); return; }
    if (t.closest('.agy-providers')) {
      pageTimers.forEach(clearTimeout); revealProviderSeries(t);
      return;
    }
    // Any other editable field (settings inputs, Providers, Tools): opening the
    // keyboard can leave black areas on this WebView — repaint the whole page and
    // the field's own (transformed) scroll container.
    if (t.matches && t.matches("input:not([type='checkbox']):not([type='radio']),textarea,select,[contenteditable='true']")) { nudgePageSeries(); nudgeFieldSeries(t); }
  }, true);
  if (window.visualViewport) {
    var vvTimer = 0;
    window.visualViewport.addEventListener("resize", function () {
      clearTimeout(vvTimer);
      var ae = document.activeElement;
      var isInput = (ae && ae !== document.body && ae.matches && ae.matches("input:not([type='checkbox']):not([type='radio']),textarea,[contenteditable='true']"));
      if (!isInput) {
        // Keyboard is closing/closed: don't delay or jiggle scroll, let chat drop down smoothly
        return;
      }
      vvTimer = setTimeout(function () {
        var active = document.activeElement;
        if (active && active.closest && active.closest('.agy-providers')) { revealProviderSeries(active); return; }
        nudgeSeries();
        var e = document.activeElement;
        if (e && e.matches && e.matches("input:not([type='checkbox']):not([type='radio']),textarea,select,[contenteditable='true']") && !e.closest(BOX)) nudgeFieldSeries(e);
      }, 50);
    }, { passive: true });
  }

  /* ---- Compact menus & Glass Popovers (Release 3.0.7) --------------------- */
  var lastTrigger = null;
  var sheetTriggers = new WeakMap();
  document.addEventListener("pointerdown", function (e) {
    var t = e.target && e.target.closest ? e.target.closest("button,[role='button']") : null;
    if (t) {
      var sh = t.closest("[data-testid='bottom-sheet']");
      if (!sh || sh.querySelector("[data-testid='bottom-sheet-grabber']")) lastTrigger = t;
    }
  }, true);

  var ITEM = "[role='menuitem'],[role='menuitemradio'],[role='menuitemcheckbox'],[role='option']";
  function sheetKind(sheet, trigger) {
    if (!sheet) return null;
    // Bottom sheet grabber indicates a modal full-sheet (Settings, Drawers), never a compact popover
    if (sheet.querySelector("[data-testid='bottom-sheet-grabber']")) return null;
    if (sheet.querySelector("[data-testid^='settings-nav-item'],[data-testid^='settings-']")) return null;
    if (sheet.querySelector(".agy-tools, .agy-tools-host, .agy-providers, .agy-providers-host, .agy-cust, .agy-customizations-host, .agy-mcp, .agy-mcp-host, .agy-backup, .agy-backup-host, .agy-about, .agy-about-host, .agy-feedback-host, .agy-dictation-host")) return null;
    if (trigger && trigger.closest && (trigger.closest("[data-testid^='settings-nav-item']") || trigger.closest("[data-testid='model-selector-trigger']"))) return null;

    // Model selector: keep native bottom sheet as in builds prior to 3.0.6
    if (sheet.querySelector("[data-testid^='model-selector'],[data-testid='model-selector-panel'],[data-testid='model-quota-refreshing']")) return null;

    // Tabs / complex sheets (Settings, Workspace Drawer, Terminal, Files, History, Artifacts)
    if (sheet.querySelector("[role='tablist'], [role='tab']")) return null;

    // Any sheet that contains form inputs
    if (sheet.querySelector("input:not([type='checkbox']):not([type='radio']),textarea,[contenteditable='true']")) return null;

    var txt = (sheet.textContent || "").trim();
    if (txt.length > 220) return null;
    if (/^(Настройки|Settings|Оформление|Appearance|Провайдер|Поставщик|Provider|Пользователь|Customiz|MCP|Инструмент|Tools|Резерв|Backup|О приложении|About|Субагенты|Subagents|Файлы|Files|Терминал|Terminal|История|History|Артефакты|Artifacts|Изменённые|Modified)/i.test(txt)) return null;

    var btns = sheet.querySelectorAll("button, [role='menuitem'], [role='option']");
    if (btns.length === 0 || btns.length > 8) return null;

    if (sheet.querySelector("[role='option'],[role='menuitemradio']")) return "select";
    if (sheet.querySelector(ITEM)) return "menu";
    if (!sheet.style.height && btns.length <= 8 && txt.length < 220) return "menu";
    return null;
  }

  function lines(el) {
    /* textContent 而不是innerText：innerText 强制重新计算
       布局（回流）并导致打开媒体菜单时速度变慢。 */
    return (el.textContent || "").split("\n").map(function (x) { return x.trim(); }).filter(Boolean);
  }

  function layoutCompact() {
    /* 提前退出：如果底部工作表不在 DOM 中，则不执行任何操作 -
       我们为每个突变避免不必要的 querySelectorAll/getCompulatedStyle。 */
    if (!document.querySelector("[data-testid='bottom-sheet']")) {
      if (sheetTriggers.size) sheetTriggers.clear();
      return;
    }
    var sheets = document.querySelectorAll("[data-testid='bottom-sheet']");
    var backs = document.querySelectorAll("[data-testid='bottom-sheet-backdrop']");
    var compactBacks = new Set();
    for (var i = 0; i < sheets.length; i++) {
      var sh = sheets[i];
      var kind = sheetKind(sh, sheetTriggers.get(sh) || lastTrigger);
      if (!kind) {
        sheetTriggers.delete(sh);
        if (sh.classList.contains("agy-compact-sheet")) {
          sh.classList.remove("agy-compact-sheet", "agy-tight-menu", "agy-model-menu");
          ["left", "top", "bottom", "width", "max-height", "transform"].forEach(function (k) { sh.style.removeProperty(k); });
        }
        if (sh.querySelector("[data-testid^='model-selector'],[data-testid='model-selector-panel'],[data-testid='model-quota-refreshing']")) {
          var mLayer = sh.parentElement;
          var mz = mLayer ? parseInt(getComputedStyle(mLayer).zIndex, 10) : NaN;
          for (var mk = 0; mk < backs.length; mk++) {
            if (backs.length === 1 || parseInt(getComputedStyle(backs[mk]).zIndex, 10) === mz - 1) compactBacks.add(backs[mk]);
          }
        }
        continue;
      }
      if (!sheetTriggers.has(sh) && lastTrigger && lastTrigger.isConnected) sheetTriggers.set(sh, lastTrigger);
      sh.classList.add("agy-compact-sheet");
      sh.classList.toggle("agy-model-menu", kind === "model-menu");
      var layer = sh.parentElement;
      var z = layer ? parseInt(getComputedStyle(layer).zIndex, 10) : NaN;
      for (var k = 0; k < backs.length; k++) {
        if (parseInt(getComputedStyle(backs[k]).zIndex, 10) === z - 1) compactBacks.add(backs[k]);
      }
      var viewport = window.visualViewport;
      var vw = window.innerWidth, vh = viewport ? viewport.offsetTop + viewport.height : window.innerHeight;
      var trigger = sheetTriggers.get(sh);
      var r = trigger && trigger.isConnected ? trigger.getBoundingClientRect() : null;
      var tw = r ? r.width : 0;
      var ls = lines(sh);
      var short = ls.length > 0 && ls.every(function (x) { return x.length <= 26; });
      var w;
      if (kind === "model-menu") w = Math.round(Math.min(340, vw - 20));
      else if (kind === "select" && tw >= 60) w = tw;
      else if (short) w = Math.round(Math.min(188, Math.max(tw, 124)));
      else w = 0;
      sh.classList.toggle("agy-tight-menu", short);
      if (w) sh.style.setProperty("width", Math.min(w, vw - 16) + "px", "important");
      else sh.style.removeProperty("width");
      var rect = sh.getBoundingClientRect();
      var ww = rect.width, h = rect.height;
      var left, placeAbove = false, top = 0, bottom = 0;
      if (r) {
        if (kind === "select") left = r.left;
        else left = (r.left + r.width / 2 > vw / 2) ? r.right - ww : r.left;
        var spaceBelow = vh - r.bottom - 8, spaceAbove = r.top - 8;
        placeAbove = spaceBelow < Math.min(h, 260) && spaceAbove > spaceBelow;
        if (placeAbove) bottom = Math.round(window.innerHeight - r.top + 6);
        else top = Math.round(r.bottom + 6);
      } else {
        left = (vw - ww) / 2; placeAbove = true; bottom = 16;
      }
      left = Math.max(8, Math.min(left, vw - ww - 8));
      sh.style.setProperty("left", Math.round(left) + "px", "important");
      if (placeAbove) {
        sh.style.setProperty("bottom", bottom + "px", "important");
        sh.style.setProperty("top", "auto", "important");
        sh.style.setProperty("max-height", Math.max(120, (r ? r.top : vh) - 14) + "px", "important");
      } else {
        sh.style.setProperty("top", top + "px", "important");
        sh.style.setProperty("bottom", "auto", "important");
        sh.style.setProperty("max-height", Math.max(120, vh - top - 8) + "px", "important");
      }
    }
    for (var b = 0; b < backs.length; b++) backs[b].classList.toggle("agy-compact-backdrop", compactBacks.has(backs[b]));
  }
  var compactRaf = 0;
  function scheduleCompact() { if (!compactRaf) compactRaf = requestAnimationFrame(function () { compactRaf = 0; layoutCompact(); }); }
  domBus.onChildFrame(layoutCompact);
  window.addEventListener("resize", scheduleCompact, { passive: true });
  window.addEventListener("scroll", scheduleCompact, { passive: true });
  document.addEventListener("scroll", scheduleCompact, { passive: true, capture: true });
  if (window.visualViewport) {
    window.visualViewport.addEventListener("resize", scheduleCompact, { passive: true });
    window.visualViewport.addEventListener("scroll", scheduleCompact, { passive: true });
  }
  if (window.ResizeObserver) {
    var composerObserver = new ResizeObserver(scheduleCompact);
    function watchComposer() {
      var box = document.querySelector(BOX);
      if (box && !box.__agyCompactObserved) { box.__agyCompactObserved = true; composerObserver.observe(box); }
    }
    domBus.onChildFrame(watchComposer);
    watchComposer();
  }

})();

/* Dismiss expired November 2026 third-party model notice (Claude 4.6 -> 5.5) */
(function () {
  var scheduled = false, seen = new WeakSet();
  function dismissNotice() {
    scheduled = false;
    if (!document.body) return;

    // Check only small standalone notice dialogs/alerts/cards, never bottom-sheets, loading screen or settings pages
    var candidates = document.querySelectorAll(
      '[role="dialog"], [role="alertdialog"], [role="alert"], [data-radix-portal], .fixed, [class*="z-50"]'
    );
    for (var k = 0; k < candidates.length; k++) {
      var node = candidates[k];
      if (
        node.id === 'agy-loading' ||
        node.getAttribute('data-testid') === 'bottom-sheet' ||
        node.closest('#agy-loading, .agy-load, [data-testid="bottom-sheet"], [data-testid="agent-input-box"], .agy-providers, .agy-cust, .agy-mcp, .agy-tools, .agy-backup, .agy-about, [data-testid^="settings-"]') ||
        node.querySelector('#agy-loading, .agy-load, [data-testid="bottom-sheet"], [data-testid^="settings-"], .agy-providers, .agy-cust, .agy-mcp, .agy-tools, .agy-backup, .agy-about')
      ) {
        continue;
      }
      var text = (node.textContent || '').toLowerCase();
      if (text.length > 450 || text.length < 20) continue;
      var hasModelNotice =
        (text.indexOf('opus 5.5') >= 0 || text.indexOf('sonnet 5.5') >= 0) &&
        (text.indexOf('11 月 2 日') >= 0 || text.indexOf('november 2') >= 0);
      var hasNotifNotice =
        (text.indexOf('通知设置') >= 0 || text.indexOf('notification preferences') >= 0) &&
        (text.indexOf('是否接收通知') >= 0 || text.indexOf('choose whether to be notified') >= 0 || text.indexOf('允许通知') >= 0);
      if (!hasModelNotice && !hasNotifNotice) continue;

      var container = node;

      // Click close / ok / dismiss button
      var btns = container.querySelectorAll('button');
      var clicked = false;
      for (var i = 0; i < btns.length; i++) {
        var b = btns[i];
        if (seen.has(b)) continue;
        var lbl = (b.textContent || b.getAttribute('aria-label') || b.getAttribute('title') || '').trim().toLowerCase();
        if (/^(понятно|ok|ок|закрыть|close|dismiss|got it|хорошо|продолжить|continue)$/i.test(lbl)) {
          seen.add(b);
          try { b.click(); } catch (e) {}
          clicked = true;
          break;
        }
      }
      if (!clicked && btns.length === 1 && !seen.has(btns[0])) {
        seen.add(btns[0]);
        try { btns[0].click(); } catch (e) {}
      }

      // Hide container immediately to prevent flashing
      container.style.display = 'none';
      container.setAttribute('aria-hidden', 'true');
    }
  }

  function schedule() {
    if (!scheduled) {
      scheduled = true;
      requestAnimationFrame(dismissNotice);
    }
  }

  function start() {
    if (window.__agyDomBus) {
      window.__agyDomBus.onChildFrame(dismissNotice);
    } else {
      new MutationObserver(function () { schedule(); }).observe(
        document.body,
        { childList: true, subtree: true }
      );
    }
    schedule();
    // Re-check a few times after initial login
    setTimeout(schedule, 500);
    setTimeout(schedule, 1500);
    setTimeout(schedule, 3000);
  }

  if (document.body) start();
  else document.addEventListener('DOMContentLoaded', start, { once: true });
})();

/* -------------------------------------------------------------------------- */
/* Agent Shade Reply & Chat Insertion Bridge (Release 3.0.6)                  */
/* -------------------------------------------------------------------------- */
(function() {
  var BOX = "[data-testid='agent-input-box']";

  /* 这个 IIFE 有它自己的作用域：第一个块中的 T() 在这里不可见。
     以前，这些行是用俄语硬编码的，但在 3.1.9 中它们被翻译为 T() -
     因此，该块在初始化期间崩溃并出现 ReferenceError 以及以下所有内容
     （子智能体按钮、保持活动、草稿恢复），未启动。
     我们从 window.__agyT 获取通用定位器，否则我们仍使用俄语。 */
  var T = window.__agyT || function (r, e) { return r; };

  function getEditor() {
    var box = document.querySelector(BOX);
    if (!box) return document.querySelector("[contenteditable='true']");
    return box.querySelector("[contenteditable='true']") || box.querySelector("textarea") || box;
  }

  function placeCaretAtEnd(ed) {
    try {
      var sel = window.getSelection();
      if (!sel) return;
      if (!sel.rangeCount || !ed.contains(sel.anchorNode)) {
        var r = document.createRange();
        r.selectNodeContents(ed);
        r.collapse(false);
        sel.removeAllRanges();
        sel.addRange(r);
      }
    } catch (e) {}
  }

  window.__agyInsertIntoChat = function(text, send) {
    if (!text) return false;
    var ed = getEditor();
    if (!ed) return false;

    var ok = false;
    // 1. Direct native Lexical injection
    try {
      if (typeof window.__agyInsertIntoLexical === "function") {
        ok = window.__agyInsertIntoLexical(text);
      }
    } catch (_) {}

    // 2. DataTransfer paste (native Lexical PASTE_COMMAND)
    if (!ok) {
      try {
        if (ed.__lexicalEditor && typeof ed.__lexicalEditor.focus === "function") {
          ed.__lexicalEditor.focus();
        }
      } catch (_) {}
      try { ed.focus(); } catch (e) {}
      placeCaretAtEnd(ed);
      try {
        if (typeof ClipboardEvent === "function" && typeof DataTransfer === "function") {
          var dt = new DataTransfer();
          dt.setData("text/plain", text);
          var pasteEv = new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true });
          ed.dispatchEvent(pasteEv);
          if (pasteEv.defaultPrevented) ok = true;
        }
      } catch (ePaste) {}
    }

    // 3. Fallback to execCommand
    if (!ok) {
      try {
        ok = document.execCommand("insertText", false, text);
      } catch (e) {}
    }

    // 4. Fallback to InputEvent
    if (!ok) {
      try {
        ed.dispatchEvent(new InputEvent("beforeinput", { inputType: "insertText", data: text, bubbles: true, cancelable: true }));
        ed.dispatchEvent(new InputEvent("input", { inputType: "insertText", data: text, bubbles: true }));
        ok = true;
      } catch (e2) {}
    }

    if (send) {
      setTimeout(function() {
        var box = document.querySelector(BOX);
        var sendBtn = box ? (box.querySelector("button[data-testid='send-button']") || box.querySelector("button[aria-label*='Send']")) : null;
        if (!sendBtn) sendBtn = document.querySelector("button[data-testid='send-button']") || document.querySelector("button[aria-label*='Send']");
        if (sendBtn && !sendBtn.disabled) {
          sendBtn.click();
        }
      }, 100);
    }
    return ok;
  };

  /* ---- Bug 3: 重启内核后恢复草稿文本 --------
   * agy_providers.js 在 restartCore() 之前将文本保存到 __agyDraftRestore。
   * localStorage 在重新加载后仍然存在（同源）。我们正在等待编辑的出现。
   * 插入可能发生在应用程序仍在发起会话并且
   * 覆盖输入窗口的内容，因此我们检查结果并重复。 */
  (function restoreDraftAfterRestart() {
    try {
      var raw = localStorage.getItem("__agyDraftRestore");
      if (!raw) return;
      var d = JSON.parse(raw);
      /* 草稿是通过innerText保存的，所以里面的筹码就变成了
         垃圾文字“@contextScopeItemMention” - 在插入之前剪切它们。 */
      if (d && typeof d.text === "string") {
        d.text = d.text.replace(/@(?:contextScopeItemMention|scopeItemMention)(?![A-Za-z0-9_])|(?<![A-Za-z0-9_])(?:contextScopeItemMention|scopeItemMention)(?![A-Za-z0-9_])/g, "");
      }
      if (!d || !d.text || (Date.now() - d.ts) > 300000) {
        localStorage.removeItem("__agyDraftRestore"); return;
      }

      var navTarget = null;
      try {
        var nav = JSON.parse(localStorage.getItem("__agyNavRestore") || "null");
        if (nav && nav.path) navTarget = nav.path;
      } catch (_) {}

      // 该草案属于具体对话。如果第一次启动之后
      // 内核重启失败（内核发送了 HTML 而不是脚本），应用程序
      // 在“项目”中打开 - 将文本粘贴到主屏幕编辑器中
      // 不可能，他必须回到原来的聊天状态。
      function convId(p) {
        var m = /^\/c\/([0-9a-f-]{8,})/i.exec(p || "");
        return m ? m[1] : null;
      }

      // 重启后的路由可能在哈希/查询方面有所不同（应用程序
      // 规范化地址），这就是为什么严格比较不起作用并且文本
      // 该草案已被删除。我们还通过对话 ID 进行比较。
      function onTargetRoute() {
        var cur = location.pathname + location.search + location.hash;
        if (navTarget && cur === navTarget) return true;
        var a = convId(location.pathname), b = convId(navTarget);
        if (a && b) return a === b;
        if (navTarget) return false;
        return location.pathname !== "/";
      }

      function insertDraft(left) {
        var BOX_SEL = "[data-testid='agent-input-box']";
        var ed = document.querySelector(BOX_SEL + " [contenteditable='true']");
        if (!ed) {
          if (left > 0) setTimeout(function () { insertDraft(left - 1); }, 400);
          return;
        }
        var cur = ((ed.innerText !== undefined ? ed.innerText : ed.textContent) || "").trim();
        var targetText = (d.text || "").trim();
        // 复制保护：如果文本已经存在于编辑器中（React 已恢复状态本身），我们不会复制它！
        if (cur && (cur === targetText || cur.indexOf(targetText) >= 0 || targetText.indexOf(cur) >= 0)) {
          try { localStorage.removeItem("__agyDraftRestore"); } catch (_) {}
          return;
        }
        window.__agyInsertIntoChat(d.text, false);
        try { console.info("[AGY draft] restored " + targetText.length + " chars into " + location.pathname); } catch (_) {}
        // React 可以重画作曲家并删除插入 - 我们检查并
        // 重复一次，但只有在成功插入后才删除该条目。
        setTimeout(function () {
          try {
            var ed2 = document.querySelector(BOX_SEL + " [contenteditable='true']");
            var now = ed2 ? ((ed2.innerText !== undefined ? ed2.innerText : ed2.textContent) || "").trim() : "";
            if (now && now.indexOf(targetText) >= 0) {
              localStorage.removeItem("__agyDraftRestore");
            } else {
              try { console.warn("[AGY draft] text vanished after insert, retrying"); } catch (_) {}
              window.__agyInsertIntoChat(d.text, false);
              setTimeout(function () { try { localStorage.removeItem("__agyDraftRestore"); } catch (_) {} }, 600);
            }
          } catch (_) {}
        }, 1200);
      }

      var attempts = 0;
      var t = setInterval(function () {
        var BOX_SEL = "[data-testid='agent-input-box']";
        var ed = document.querySelector(BOX_SEL + " [contenteditable='true']");
        if (ed && onTargetRoute()) {
          clearInterval(t);
          setTimeout(function () { insertDraft(3); }, 500);
          return;
        }
        if (++attempts > 100) {
          clearInterval(t);
          // 路线再也没有回来 - 我们不会在别人的聊天中留下草稿
          try { console.warn("[AGY draft] route did not return (" + navTarget + " vs " + location.pathname + "), draft dropped"); } catch (_) {}
          try { localStorage.removeItem("__agyDraftRestore"); } catch (_) {}
        }
      }, 300);
    } catch (_) {}
  })();

  var lastShadeTime = 0;
  window.__agyOnShadeReply = function(payload) {
    if (!payload) return;
    if (payload.time && payload.time === lastShadeTime) return;
    if (payload.time) lastShadeTime = payload.time;
    var text = payload.text || "";
    var isApprove = (payload.type === "approve" || text === "__AGY_APPROVE__");

    if (isApprove) {
      var btns = Array.from(document.querySelectorAll("button"));
      var approveBtn = btns.find(function(b) {
        if (!b.offsetParent) return false;
        var tid = b.getAttribute("data-testid") || "";
        if (tid === "run-button" || tid === "accept-action-button" || tid === "approve-button") return true;
        var t = (b.textContent || "").trim().toLowerCase();
        return /^(разрешить|разрешить один раз|разрешить всегда|выполнить|продолжить|run|allow|allow once|always allow|accept)$/i.test(t);
      });
      if (approveBtn) {
        approveBtn.click();
      }
      return;
    }

    if (text && text !== "__AGY_APPROVE__") {
      window.__agyInsertIntoChat(text, true);
    }
  };

  /* Poll notifications replies from Android shade */
  setInterval(function () {
    try {
      if (window.AgyShade && typeof window.AgyShade.pollReplies === "function") {
        var res = window.AgyShade.pollReplies();
        if (res && res !== "[]") {
          var arr = JSON.parse(res);
          for (var i = 0; i < arr.length; i++) {
            window.__agyOnShadeReply(arr[i]);
          }
        }
      }
    } catch (e) {}
  }, 1200);

  /* Watch for approval prompts and agent responses to post Android notifications */
  var lastNotifiedApproval = 0;
  var lastApprovalSnippet = "";
  var lastNotifiedMessage = "";
  var lastProgressNotify = 0;
  var progressNotifiedThisRun = false;
  var progressRunningLast = false;
  // 屏蔽“不要询问”（自动）模式 = 终端自动执行 EAGER (3)
  // in the agyShieldOv mirror. In that mode no approval notification should
  // ever be sent — at most a passive progress message.
  function shieldAutoMode() {
    try {
      var o = JSON.parse(window.localStorage.getItem("agyShieldOv") || "{}");
      return !!o && o.term === 3;
    } catch (e) { return false; }
  }
  function checkAgentActivity() {
    try {
      if (!window.AgyShade || typeof window.AgyShade.notify !== "function") return;
      if (!document.hidden && window.AgyShade.cancel) {
        try { window.AgyShade.cancel("agent_progress"); window.AgyShade.cancel("agent_approval"); } catch (e) {}
      }

      // 1. Approval requests: buttons exist only when the Shield requires confirmation.
      //    Notify (with action) ONLY when the app is minimized; in foreground the user sees it.
      var btns = document.hidden ? Array.from(document.querySelectorAll("button")) : [];
      var approveBtn = null;
      if (!shieldAutoMode()) {
        approveBtn = btns.find(function (b) {
          if (b.disabled) return false;
          if (b.closest("[data-testid='bottom-sheet'],.agy-providers,.agy-cust,.agy-mcp,.agy-tools")) return false;
          var t = (b.textContent || "").trim().toLowerCase();
          return /^(разрешить|разрешить один раз|разрешить всегда|allow|allow once|always allow)$/i.test(t) ||
            b.getAttribute("data-testid") === "run-button" || b.getAttribute("data-testid") === "accept-action-button";
        });
      }

      if (approveBtn) {
        var now = Date.now();
        var container = approveBtn.closest("[class*='step'],[class*='card'],[role='dialog']") || approveBtn.parentElement;
        var textSnippet = container ? (container.textContent || "").replace(/\s+/g, " ").trim().slice(0, 160) : T("需要智能体确认", "The agent requires your confirmation");
        // Deduplicate by snippet: the same pending approval notifies ONCE.
        // Re-allow the same snippet only after 5 minutes (user dismissed it).
        if (textSnippet !== lastApprovalSnippet || (now - lastNotifiedApproval > 300000)) {
          lastApprovalSnippet = textSnippet;
          lastNotifiedApproval = now;
          window.AgyShade.notify("agent_approval", T("Leostryx - 需要确认", "Leostryx — Confirmation required"), textSnippet, true);
        }
      } else if (document.hidden) {
        // Approval resolved (or none pending): drop stale approval / progress notifications.
        if (lastApprovalSnippet) {
          lastApprovalSnippet = "";
          try { if (window.AgyShade.cancel) window.AgyShade.cancel("agent_approval"); } catch (e) {}
        }
        try { if (window.AgyShade.cancel) window.AgyShade.cancel("agent_progress"); } catch (e) {}
      }

      // 2. Detect Agent Response completion (when user is in background)
      if (document.hidden) {
        var responses = document.querySelectorAll("[data-testid='agent-turn'],[class*='agent-message'],[data-testid='cascade-step']");
        if (responses.length > 0) {
          var lastResp = responses[responses.length - 1];
          var respText = (lastResp.textContent || "").replace(/\s+/g, " ").trim();
          if (respText && respText !== lastNotifiedMessage && respText.length > 10) {
            var isStreaming = !!lastResp.querySelector("[class*='animate-spin'],.spinner,[data-testid='spinner']");
            if (!isStreaming) {
              lastNotifiedMessage = respText;
              var snippet = respText.slice(0, 150) + (respText.length > 150 ? "..." : "");
              window.AgyShade.notify("agent_reply", T("Leostryx - 智能体响应", "Leostryx — Agent reply"), snippet, false);
            }
          }
        }
      }
    } catch (e) {}
  }
  setInterval(checkAgentActivity, 2000);
  var SVG_ICONS = {
    bot: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 8V4H8"/><rect width="16" height="12" x="4" y="8" rx="2"/><path d="M2 14h2"/><path d="M20 14h2"/><path d="M15 13v2"/><path d="M9 13v2"/></svg>',
    search: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/></svg>',
    bug: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="m8 2 1.88 1.88"/><path d="M14.12 3.88 16 2"/><path d="M9 7.13v-1a3.003 3.003 0 1 1 6 0v1"/><path d="M12 20c-3.3 0-6-2.7-6-6v-3a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4v3c0 3.3-2.7 6-6 6"/><path d="M12 20v-9"/><path d="M6.53 9C4.6 8.8 3 7.1 3 5"/><path d="M6 13H2"/><path d="M3 21c0-2.1 1.7-3.9 3.8-4"/><path d="M20.97 5c0 2.1-1.6 3.8-3.5 4"/><path d="M22 13h-4"/><path d="M17.2 17c2.1.1 3.8 1.9 3.8 4"/></svg>',
    code: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><polyline points="16 18 22 12 16 6"/><polyline points="8 6 2 12 8 18"/></svg>',
    doc: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M14.5 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7.5L14.5 2z"/><polyline points="14 2 14 8 20 8"/><line x1="16" x2="8" y1="13" y2="13"/><line x1="16" x2="8" y1="17" y2="17"/><line x1="10" x2="8" y1="9" y2="9"/></svg>',
    shield: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10"/><path d="m9 12 2 2 4-4"/></svg>',
    test: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M10 2v7.527a2 2 0 0 1-.211.896L4.72 20.55a1 1 0 0 0 .9 1.45h12.76a1 1 0 0 0 .9-1.45l-5.069-10.127A2 2 0 0 1 14 9.527V2"/><path d="M8.5 2h7"/><path d="M7 16h10"/></svg>',
    image: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect width="18" height="18" x="3" y="3" rx="2" ry="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21"/></svg>',
    cpu: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect width="16" height="16" x="4" y="4" rx="2"/><rect width="6" height="6" x="9" y="9" rx="1"/><path d="M15 2v2"/><path d="M15 20v2"/><path d="M2 15h2"/><path d="M2 9h2"/><path d="M20 15h2"/><path d="M20 9h2"/><path d="M9 2v2"/><path d="M9 20v2"/></svg>'
  };

  var CHAT_SUBAGENTS = [
    { id: "self", name: "self", title: T("当前智能体", "Current agent"), desc: T("上下文和工具的副本", "Copy of context and tools"), svg: SVG_ICONS.bot },
    { id: "research", name: "research", title: T("研究员", "Researcher"), desc: T("搜索代码库和网络", "Codebase and web search"), svg: SVG_ICONS.search },
    { id: "android-debugger", name: "android-debugger", title: T("安卓调试器", "Android debugger"), desc: T("崩溃、logcat、JNI、jadx-agy", "Crashes, logcat, JNI, jadx-agy"), svg: SVG_ICONS.bug },
    { id: "code-reviewer", name: "code-reviewer", title: T("代码审查", "Code review"), desc: T("查找错误和内存泄漏", "Bug and memory-leak hunting"), svg: SVG_ICONS.code },
    { id: "docs-architect", name: "docs-architect", title: T("码头建筑师", "Docs architect"), desc: T("README, CHANGELOG, Mermaid", "README, CHANGELOG, Mermaid"), svg: SVG_ICONS.doc },
    { id: "security-auditor", name: "security-auditor", title: T("安全审核员", "Security auditor"), desc: T("OWASP Top 10，漏洞", "OWASP Top 10, vulnerabilities"), svg: SVG_ICONS.shield },
    { id: "test-engineer", name: "test-engineer", title: T("测试工程师", "Test engineer"), desc: T("单元和集成测试", "Unit and integration tests"), svg: SVG_ICONS.test },
    { id: "image-generator", name: "image-generator", title: T("图像生成器", "Image generator"), desc: T("图像创建与编辑", "Image creation and editing"), svg: SVG_ICONS.image }
  ];

  function getSubagentsCatalog() {
    var list = CHAT_SUBAGENTS.slice();
    try {
      var raw = localStorage.getItem("agyCustomSubagents");
      if (raw) {
        var extra = JSON.parse(raw);
        if (Array.isArray(extra)) {
          extra.forEach(function (x) {
            if (x && x.name && !list.some(function (i) { return i.name === x.name; })) {
              list.push({ id: x.name, name: x.name, title: x.title || x.name, desc: x.desc || T("定制子智能体", "Custom subagent"), svg: SVG_ICONS.cpu });
            }
          });
        }
      }
    } catch (e) {}
    return list;
  }

  const subagentPanels = window.__agyComposerPopovers;
  let stopWatchingAgents = null;

  function closeSubagentsMenu() {
    stopWatchingAgents?.();
    stopWatchingAgents = null;
    var old = document.getElementById("agy-subagents-popover");
    if (!old) return false;
    old.remove();
    return true;
  }
  window.__agySubagentsClose = closeSubagentsMenu;

  function toggleSubagentsMenu(button) {
    if (closeSubagentsMenu()) return;
    subagentPanels.request(button,"#agy-subagent-btn",openSubagentsMenu);
  }

  function openSubagentsMenu(button,box) {
    var pop = document.createElement("div");
    pop.id = "agy-subagents-popover";
    pop.setAttribute("data-agy-no-translate", "");
    pop.style.cssText = "position:fixed;z-index:9000;" +
      "background:var(--agy-glass-surface);border:1px solid var(--agy-glass-border);" +
      "border-radius:16px;box-shadow:var(--agy-glass-shadow);" +
      "padding:10px;display:flex;flex-direction:column;gap:4px;overflow-y:auto;box-sizing:border-box";

    var hdr = document.createElement("div");
    hdr.style.cssText = "display:flex;align-items:center;justify-content:space-between;padding:4px 6px 8px;" +
      "border-bottom:1px solid rgba(127,127,127,.18);margin-bottom:4px;font-size:13px;font-weight:600;color:var(--foreground,#eee)";
    hdr.innerHTML = "<span style='display:inline-flex;align-items:center;gap:6px'>" + SVG_ICONS.bot +
      "<span>" + T("子智能体", "Subagents") + "</span></span>" +
      "<span style='font-size:11px;font-weight:400;color:#888'>" + T("按通话", "tap to invoke") + "</span>";
    pop.appendChild(hdr);

    var list = getSubagentsCatalog();
    list.forEach(function (ag) {
      var item = document.createElement("button");
      item.type = "button";
      item.style.cssText = "display:flex;align-items:center;gap:10px;width:100%;padding:8px 10px;" +
        "border:0;border-radius:10px;background:transparent;cursor:pointer;text-align:left;font:inherit;" +
        "color:var(--foreground,#eee);transition:background .12s";
      item.onmouseenter = function () { item.style.background = "var(--agy-glass-item-hover, rgba(255,255,255,.08))"; };
      item.onmouseleave = function () { item.style.background = "transparent"; };

      var ic = document.createElement("span");
      ic.style.cssText = "display:inline-flex;align-items:center;justify-content:center;width:20px;height:20px;color:var(--primary,#0b84ff);flex-shrink:0";
      ic.innerHTML = ag.svg || SVG_ICONS.bot;
      item.appendChild(ic);

      var txtWrap = document.createElement("div");
      txtWrap.style.cssText = "display:flex;flex-direction:column;gap:1px;min-width:0;flex:1";

      var tTitle = document.createElement("div");
      tTitle.style.cssText = "font-size:13px;font-weight:600;line-height:1.2;color:var(--foreground,#eee);display:flex;align-items:center;gap:6px";
      tTitle.textContent = ag.title;
      var tBadge = document.createElement("span");
      tBadge.style.cssText = "font-size:10.5px;font-weight:400;color:var(--primary,#0b84ff);font-family:ui-monospace,monospace";
      tBadge.textContent = "@" + ag.name;
      tTitle.appendChild(tBadge);
      txtWrap.appendChild(tTitle);

      var tDesc = document.createElement("div");
      tDesc.style.cssText = "font-size:11px;color:#999;white-space:nowrap;overflow:hidden;text-overflow:ellipsis";
      tDesc.textContent = ag.desc;
      txtWrap.appendChild(tDesc);

      item.appendChild(txtWrap);

      item.onclick = function (ev) {
        ev.stopPropagation();
        closeSubagentsMenu();
        var prompt = "@" + ag.name + " ";
        window.__agyInsertIntoChat(prompt, false);
      };
      pop.appendChild(item);
    });

    if (!subagentPanels.place(pop,box)) return;
    document.body.appendChild(pop);
    stopWatchingAgents = subagentPanels.watch(box,() => {
      if (!subagentPanels.place(pop,box)) closeSubagentsMenu();
    });
  }

  document.addEventListener("pointerdown", function (e) {
    var p = document.getElementById("agy-subagents-popover");
    if (!p) return;
    if (!p.contains(e.target) && !e.target.closest("#agy-subagent-btn")) {
      closeSubagentsMenu();
    }
  }, true);

  /* React 拥有输入窗口的页脚，而我们的按钮是其列表中的外部节点
   * 孩子们。 React 在每次状态改变时重画这条线
   * 作曲家（第一个字符、“发送”的外观、附件芯片）；插入
   * 此时节点强制React重建字符串，contenteditable
   * 被重新创建，焦点丢失，Android 关闭键盘 - 它
   * 每次点击该字段时都会开始打开/关闭。因此页脚
   * 仅当编辑器未处于焦点时才更正；失去焦点按钮后
   * 立即返回（焦点离开）或在下一个 400 毫秒滴答处返回。 */
  function composerEditorFocused() {
    var ae = document.activeElement;
    if (!ae || ae === document.body || !ae.closest) return false;
    if (!ae.closest(BOX)) return false;
    return !!(ae.isContentEditable || ae.tagName === "TEXTAREA" ||
      ae.getAttribute("contenteditable") === "true");
  }

  function attachSubagentButton() {
    var box = document.querySelector(BOX);
    if (!box) { closeSubagentsMenu(); return; }
    if (composerEditorFocused()) return;     // 打字时不要触碰 DOM

    var plus = box.querySelector("按钮[aria-label='添加上下文'], 按钮[aria-label='添加上下文'], [data-testid='attach-button']");
    var footer = plus ? plus.closest("[class*='input-footer']") : box.querySelector("[class*='input-footer']");
    if (!footer) return;
    var group = footer.lastElementChild;
    if (!group || (plus && group.contains(plus))) return;
    if (group.querySelector("#agy-subagent-btn")) return;

    var stale = document.getElementById("agy-subagent-btn");
    if (stale) { try { stale.remove(); } catch (_) {} }

    var btn = document.createElement("button");
    btn.type = "button";
    btn.id = "agy-subagent-btn";
    btn.title = T("子智能体（聊天呼叫）", "Subagents (invoke in chat)");
    btn.setAttribute("aria-label", T("子智能体", "Subagents"));
    btn.className = "agy-subagent-btn p-1.5 rounded-full text-secondary-foreground hover:bg-secondary cursor-pointer";
    btn.style.cssText = "display:inline-flex;align-items:center;justify-content:center;width:28px;height:28px;" +
      "padding:0;border:0;border-radius:9999px;background:transparent;cursor:pointer;line-height:1;" +
      "color:var(--secondary-foreground, currentColor);flex-shrink:0;transition:background-color .15s, color .15s";
    btn.innerHTML = SVG_ICONS.bot;
    btn.addEventListener("pointerdown", function (e) {
      e.preventDefault();       // 否则，点击按钮会夺走焦点并猛烈敲击键盘
      e.stopPropagation();
    });
    btn.addEventListener("click", function (e) {
      e.preventDefault();
      e.stopPropagation();
      toggleSubagentsMenu(btn);
    });

    var shield = group.querySelector(".agy-shield-btn");
    if (shield) {
      group.insertBefore(btn, shield);
    } else {
      group.insertBefore(btn, group.firstChild);
    }
  }

  // Attach via unified rAF-throttled DOM bus (fallback timer only if unavailable)
  try {
    if (window.__agyDomBus) {
      window.__agyDomBus.onChildFrame(attachSubagentButton);
      if (document.body) attachSubagentButton();
      else document.addEventListener("DOMContentLoaded", attachSubagentButton, { once: true });
    } else {
      setInterval(attachSubagentButton, 1500);
    }
    document.addEventListener("visibilitychange", function () {
      if (!document.hidden) attachSubagentButton();
    });
  } catch (_) {
    setInterval(attachSubagentButton, 1500);
  }

  // 当编辑器处于焦点时，我们保持沉默 - 模糊后立即返回按钮。
  document.addEventListener("focusout", function (e) {
    var t = e.target;
    if (t && t.closest && t.closest(BOX)) setTimeout(attachSubagentButton, 0);
  }, true);

  /* ---- Background Keep-Alive for Uninterrupted Chat & Agent Execution ------
   * When the user minimizes the app, Chromium WebView on Android throttles
   * DOM timers to >=1min and suspends streaming fetch/SSE connections unless
   * a background thread (Web Worker) and active media playback are present.
   * We combine:
   * 1. Dedicated background Web Worker with high-frequency tick.
   * 2. Silent PCM HTML5 Audio loop with MediaSession metadata (immune to Doze/freezing).
   * 3. Network keep-alive ping on return from background. */
  var bgAudio = null;
  var bgWorker = null;
  var isKeepAliveActive = false;
  var lastUserActivity = 0;
  var PROTECT_WINDOW_MS = 30 * 60 * 1000;

  function generateSilentPcmWav() {
    try {
      var sampleRate = 8000;
      var numSamples = sampleRate; // 1 second mono
      var buffer = new Uint8Array(44 + numSamples);
      buffer.set([0x52, 0x49, 0x46, 0x46]); // "RIFF"
      var fileSize = 36 + numSamples;
      buffer[4] = fileSize & 0xff; buffer[5] = (fileSize >> 8) & 0xff;
      buffer[6] = (fileSize >> 16) & 0xff; buffer[7] = (fileSize >> 24) & 0xff;
      buffer.set([0x57, 0x41, 0x56, 0x45], 8); // "WAVE"
      buffer.set([0x66, 0x6d, 0x74, 0x20], 12); // "fmt "
      buffer.set([16, 0, 0, 0], 16); buffer.set([1, 0], 20); buffer.set([1, 0], 22);
      buffer[24] = sampleRate & 0xff; buffer[25] = (sampleRate >> 8) & 0xff;
      buffer[28] = sampleRate & 0xff; buffer[29] = (sampleRate >> 8) & 0xff;
      buffer.set([1, 0], 32); buffer.set([8, 0], 34);
      buffer.set([0x64, 0x61, 0x74, 0x61], 36); // "data"
      buffer[40] = numSamples & 0xff; buffer[41] = (numSamples >> 8) & 0xff;
      for (var i = 0; i < numSamples; i++) buffer[44 + i] = 128; // PCM 8-bit center/silence
      var binary = "";
      for (var j = 0; j < buffer.length; j++) binary += String.fromCharCode(buffer[j]);
      return "data:audio/wav;base64," + btoa(binary);
    } catch (_) {
      return "data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA";
    }
  }

  function initWorker() {
    if (bgWorker) return;
    try {
      var code = "var t=null;self.onmessage=function(e){if(e.data==='start'){if(!t)t=setInterval(function(){self.postMessage('tick');},1000);}else if(e.data==='stop'){if(t){clearInterval(t);t=null;}}};";
      var blob = new Blob([code], { type: "application/javascript" });
      bgWorker = new Worker(URL.createObjectURL(blob));
      bgWorker.onmessage = function (ev) {
        if (ev.data === "tick" && document.hidden) {
          // Keep internal timing alive in background
          if (shouldProtect() && !isKeepAliveActive) startKeepAlive();
        }
      };
    } catch (_) {}
  }

  function markUserActivity() {
    lastUserActivity = Date.now();
  }

  function isChatRunning() {
    try {
      if (document.querySelector(
        "[data-tooltip-id='input-send-button-cancel-tooltip']," +
        "[data-tooltip-id='input-send-button-cancel']," +
        "[data-testid='send-button-pending']," +
        "[aria-label='停止'],[aria-label='停止']," +
        "[aria-label='取消'],[aria-label='取消']," +
        "[data-state='streaming'],[data-streaming='true']," +
        ".agy-streaming-indicator")) {
        return true;
      }
    } catch (e) {}
    return false;
  }

  function shouldProtect() {
    if (isChatRunning()) return true;
    if (!lastUserActivity) return false;
    return (Date.now() - lastUserActivity) < PROTECT_WINDOW_MS;
  }

  function startKeepAlive() {
    if (isKeepAliveActive) return;
    try {
      initWorker();
      if (bgWorker) bgWorker.postMessage("start");
      if (!bgAudio) {
        bgAudio = new Audio(generateSilentPcmWav());
        bgAudio.loop = true;
        bgAudio.volume = 0.05;
      }
      isKeepAliveActive = true;
      var p = bgAudio.play();
      if (p && p.catch) p.catch(function () { isKeepAliveActive = false; });
      if ("mediaSession" in navigator) {
        try {
          navigator.mediaSession.metadata = new MediaMetadata({
            title: "Leostryx Background Worker",
            artist: "Leostryx"
          });
          navigator.mediaSession.playbackState = "playing";
        } catch (_) {}
      }
    } catch (e) {
      isKeepAliveActive = false;
    }
  }

  function stopKeepAlive() {
    if (!isKeepAliveActive) return;
    try {
      if (bgWorker) bgWorker.postMessage("stop");
      if (bgAudio) bgAudio.pause();
      if ("mediaSession" in navigator) {
        try { navigator.mediaSession.playbackState = "paused"; } catch (_) {}
      }
    } catch (e) {}
    isKeepAliveActive = false;
  }

  function checkBackgroundState() {
    if (document.hidden) {
      markUserActivity();
      startKeepAlive();
    } else if (isChatRunning()) {
      startKeepAlive();
    } else if (isKeepAliveActive) {
      stopKeepAlive();
    }
  }

  document.addEventListener("visibilitychange", checkBackgroundState);
  document.addEventListener("pointerdown", markUserActivity, true);
  document.addEventListener("keydown", markUserActivity, true);
  document.addEventListener("input", markUserActivity, true);

  markUserActivity();
  setInterval(function () {
    if (isKeepAliveActive) return;
    if (document.hidden && shouldProtect()) startKeepAlive();
  }, 1500);

  function recoverAfterBackground() {
    markUserActivity();
    if (document.hidden || shouldProtect()) startKeepAlive();

  }
  window.addEventListener("agy:host-resume", recoverAfterBackground);
  document.addEventListener("resume", recoverAfterBackground);
  window.addEventListener("focus", recoverAfterBackground);
  window.addEventListener("pageshow", recoverAfterBackground);

  /* ---- Battery optimisation (Doze) bootstrap ------------------------------
   * With an active screen-off Doze the OS blocks the app's network, the
   * core↔gateway stream stalls and the running session is dropped. The native
   * `power` op whitelists the app through Shizuku when it is available, and
   * always reports the state to the log so the cause is diagnosable. Runs at
   * most once every 6 hours, silently. */
  (function ensurePowerExemption() {
    var KEY = "agyPowerExemptCheck", SIX_H = 6 * 60 * 60 * 1000;
    try {
      if (Date.now() - parseInt(localStorage.getItem(KEY) || "0", 10) < SIX_H) return;
    } catch (e) { return; }
    var bridge = window.AgyTools;
    if (!bridge || typeof bridge.start !== "function" || typeof bridge.read !== "function") return;
    var job = "";
    try { job = bridge.start("power", ""); } catch (e) { return; }
    if (!job || /^ERR/.test(job)) return;
    try { localStorage.setItem(KEY, String(Date.now())); } catch (e) {}
    var tries = 0;
    var timer = setInterval(function () {
      tries++;
      var res = {};
      try { res = JSON.parse(bridge.read(job) || "{}"); } catch (e) {}
      var done = res && res.rc !== undefined && res.rc !== "";
      if (!done && tries < 20) return;
      clearInterval(timer);
      var log = (res && res.log) || "";
      var m = /whitelisted=([A-Za-z-]+)/.exec(log);
      var st = m ? m[1] : "";
      if (st === "no") {
        console.warn("[AGY power] Battery optimisation is ON for the app: " +
          "background sessions may drop when the screen turns off.");
      } else if (st && st !== "yes") {
        console.warn("[AGY power] Battery optimisation state unavailable (" + st + ").");
      }
    }, 700);
  })();

  try { sessionStorage.removeItem("agy_composer_draft"); } catch (e) {}
})();

/* ---- 错误 3：输入窗口中的附件在内核切换后仍然存在 ------------
 * 切换核心意味着停止核心。 UI 通过 HTTPS 从同一网络加载
 * 核心本身（https://127.0.0.1:48155/),所以restartCore（）=页面
 * 死掉并再次加载：反应输入窗口状态（文本和文件）
 * 消失。文本由 __agyDraftRestore 恢复，但附件不能通过这种方式完成 -
 * 文件对象仅存在于选项卡的内存中。
 *
 * 因此，我们立即将选定的文件添加到IndexedDB中（起源是一样的——
 * https://127.0.0.1:48155) 返回内核后我们将它们恢复为标准内核
 * <input type=file> 输入窗口：应用程序将自行加载它们并向您展示如何
 * 常规附件，无需 React 状态遍历。
 *
 * 当附件从输入窗口消失（发送或删除）时，我们删除副本，
 * 这样下次切换时，就不会恢复已发送的文件。 */
(function () {
  var DB_NAME = "agyComposerRestore", STORE = "pending", KEY = "attachments";
  var TS_KEY = "__agyAttachTs";
  var TTL = 180000;          // 文件选择标记持续多长时间？
  var injecting = false;     // 防止重复拦截您自己的更改
  var lastPickAt = 0;

  function openDB() {
    return new Promise(function (resolve, reject) {
      var req;
      try { req = indexedDB.open(DB_NAME, 1); } catch (e) { reject(e); return; }
      req.onupgradeneeded = function () {
        try { req.result.createObjectStore(STORE); } catch (e) {}
      };
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { reject(req.error); };
    });
  }
  function tx(mode, fn) {
    return openDB().then(function (db) {
      return new Promise(function (resolve) {
        try {
          var t = db.transaction(STORE, mode), st = t.objectStore(STORE), out;
          out = fn(st);
          t.oncomplete = function () { resolve(out && out.result !== undefined ? out.result : true); };
          t.onerror = function () { resolve(false); };
          t.onabort = function () { resolve(false); };
        } catch (e) { resolve(false); }
      });
    }).catch(function () { return false; });
  }
  function store(files) { return tx("readwrite", function (st) { return st.put(files, KEY); }); }
  function drop() { return tx("readwrite", function (st) { return st.delete(KEY); }); }
  function peek() {
    return tx("readonly", function (st) {
      var out = { result: null };
      var req = st.get(KEY);
      req.onsuccess = function () { out.result = req.result || null; };
      return out;
    });
  }
  function appendFiles(newFiles) {
    return peek().then(function (existing) {
      var list = (existing && Array.isArray(existing)) ? existing.slice() : [];
      for (var i = 0; i < newFiles.length; i++) {
        var f = newFiles[i];
        var dup = false;
        for (var j = 0; j < list.length; j++) {
          if (list[j].name === f.name && list[j].size === f.size && list[j].lastModified === f.lastModified) {
            dup = true;
            break;
          }
        }
        if (!dup) list.push(f);
      }
      return store(list);
    });
  }
  window.__agyAppendFiles = appendFiles;

  function take() {
    return tx("readwrite", function (st) {
      var out = { result: null };
      var req = st.get(KEY);
      req.onsuccess = function () { out.result = req.result || null; };
      st.delete(KEY);
      return out;
    });
  }

  function fileInputs() {
    var all = Array.prototype.slice.call(document.querySelectorAll("input[type='file']"));
    return all.filter(function (el) {
      // 加载项目文件有自己的数据testid，对话框有自己的输入：
      // 我们只触摸输入窗口的附件选择字段。
      if (el.getAttribute("data-testid")) return false;
      if (el.closest("[role='dialog'],[aria-modal='true']")) return false;
      return true;
    });
  }
  function composerInput() {
    var list = fileInputs();
    if (list.length <= 1) return list[0] || null;
    var near = list.filter(function (el) {
      return !!(el.closest("[data-testid='agent-input-box']") || el.closest("footer"));
    });
    return near[near.length - 1] || list[list.length - 1];
  }

  /* 1. 我们记住输入窗口中的每个文件选择（累积，而不是覆盖）。 */
  document.addEventListener("change", function (e) {
    if (injecting) return;
    var el = e.target;
    if (!el || el.tagName !== "INPUT" || el.type !== "file") return;
    if (el.getAttribute("data-testid")) return;
    if (el.closest("[role='dialog'],[aria-modal='true']")) return;
    var files = el.files;
    if (!files || !files.length) return;
    lastPickAt = Date.now();
    var arr = Array.prototype.slice.call(files);
    appendFiles(arr).then(function (ok) {
      try { localStorage.setItem(TS_KEY, String(Date.now())); } catch (e) {}
      if (!ok) console.warn("[AGY draft] attachments were not stored for restore");
    });
  }, true);

  /* 2. 附件仅在发送消息或用户明确删除后才会删除。 */
  (function watchConsumed() {
    var prev = -1;
    setInterval(function () {
      // 保护：在更改内核或显示加载屏幕时，请勿重置附件！
      try {
        if (localStorage.getItem("__agyCoreRestart") || (window.__agyLoading && typeof window.__agyLoading.isActive === "function" && window.__agyLoading.isActive())) {
          return;
        }
      } catch (_) {}

      var chips = document.querySelectorAll("[data-testid='input-attachment']");
      var n = chips.length;
      if (prev > 0 && n === 0 && Date.now() - lastPickAt > 4000) {
        drop();
      } else if (prev > n && n > 0) {
        peek().then(function (existing) {
          if (!existing || !existing.length) return;
          var labels = Array.prototype.map.call(chips, function (c) {
            var open = c.querySelector("[data-testid='input-attachment-open']");
            return ((open && open.getAttribute("aria-label")) || c.getAttribute("aria-label") || c.textContent || "").toLowerCase();
          });
          var filtered = existing.filter(function (f) {
            var fn = (f.name || "").toLowerCase();
            return labels.some(function (l) { return l.indexOf(fn) >= 0; });
          });
          if (filtered.length !== existing.length) store(filtered);
        });
      }
      prev = n;
    }, 900);
  })();

  /* 3. 返回内核后，我们将文件发送回输入窗口。 */
  (function restoreAfterRestart() {
    var ts = 0;
    try { ts = parseInt(localStorage.getItem(TS_KEY) || "0", 10); } catch (e) { return; }
    if (!ts || (Date.now() - ts) > TTL) return;
    var navTarget = null;
    try {
      var nav = JSON.parse(localStorage.getItem("__agyNavRestore") || "null");
      if (nav && nav.path) navTarget = nav.path;
    } catch (_) {}
    function onTargetRoute() {
      var cur = location.pathname + location.search + location.hash;
      if (navTarget) return cur === navTarget;
      return location.pathname !== "/";
    }
    var attempts = 0;
    var timer = setInterval(function () {
      var input = composerInput();
      var editor = document.querySelector("[data-testid='agent-input-box'] [contenteditable='true']");
      if ((input && editor && onTargetRoute()) || ++attempts > 60) {
        clearInterval(timer);
        if (!input || !editor || !onTargetRoute()) {
          drop(); try { localStorage.removeItem(TS_KEY); } catch (e) {}
          return;
        }
        setTimeout(function () {
          take().then(function (files) {
            if (!files || !files.length) { try { localStorage.removeItem(TS_KEY); } catch (e) {} return; }
            try { localStorage.removeItem(TS_KEY); } catch (e) {}
            try {
              var dt = new DataTransfer();
              for (var i = 0; i < files.length; i++) {
                var f = files[i];
                if (f instanceof File) {
                  dt.items.add(f);
                } else if (f instanceof Blob) {
                  dt.items.add(new File([f], f.name || ("attachment-" + i), { type: f.type || "application/octet-stream" }));
                }
              }
              injecting = true;
              input.files = dt.files;
              input.dispatchEvent(new Event("change", { bubbles: true }));
              input.dispatchEvent(new Event("input", { bubbles: true }));
              setTimeout(function () { injecting = false; }, 4000);
            } catch (err) {
              injecting = false;
              console.warn("[AGY draft] attachment restore failed: " + err);
            }
          });
        }, 1200);
      }
    }, 500);
  })();
  // Ensure mobile extra-keys bar loads even if WebView served a cached index.html.
  if (!window.__agyTermKeysReady && !document.querySelector('script[src*="agy_term_keys.js"]')) {
    var tk = document.createElement("script");
    var isHttpTk = location && (location.protocol === "http:" || location.protocol === "https:");
    tk.src = (isHttpTk ? "/agy_term_keys.js" : "./agy_term_keys.js") + "?v=leostryx-3.2.2n";
    (document.head || document.documentElement).appendChild(tk);
  }
})();
