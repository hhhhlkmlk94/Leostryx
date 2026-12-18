/* Leostryx — fun completion overlay.
 *
 * 当智能体完成任务时，我们会显示一个 GIF 并播放声音：
 *   - 应用在屏幕上，同样的聊天->gif直接对应；
 *   - 屏幕上的应用程序，另一个聊天 -> 覆盖（我们不干涉其他人的通信）；
 *   - 在后台应用 -> 记住完成情况（15 分钟）
 *                                          并在返回应用程序时给出。
 * 此前后台和其他对话的完成事件会被直接丢弃，
 * 并且没有系统通知移动结束 - 长装配或
 * 装置在一片寂静中结束。
 *
 * 如何确定终止（参见下面的触发块）：
 *   1. 仅通过实际发送消息（发送按钮，
 *      输入空字段，RPC SendUserCascadeMessage）；
 *   2. 那么智能体必须实际工作（Composer Stop 按钮/
 *      智能体加载/GetTurnDiff）并在 SETTLE_MS 上保持沉默；
 *   3. gif仅在级联（data-cascade-id）中显示，其中
 *      已发送 - 打开旧信件不会导致这种情况。
 * Android 后台中的计时器会冻结，因此当您返回应用程序时
 * 如果忙碌指示器已经消失，则排通过 GRACE_MS“完成”。
 *
 * 声音：WebView需要用户手势（setMediaPlaybackRequiresUserGesture），
 * 因此第一个没有手势的 `play()` 会因 NotAllowedError 被拒绝。一般的
 * 第一次触摸时无声滑动即可解锁音频元素，并且
 * 被阻止的播放将排队并在下一个播放时重复
 * 手势 - 而不是迷失在空的 .catch() 中。
 *
 * 设置（在应用程序的“外观”中或直接）：
 *   localStorage.setItem('agy.funDoneGif', 'https://.../funny.gif') - 你自己的 GIF/图片
 *   localStorage.setItem('agy.funDoneEnabled', '1' | '0') - 开/关
 *   localStorage.setItem('agy.funDonePreset', 'michael'|'nice'|...)
 *   localStorage.setItem('agy.funDoneInChat', '0') - 覆盖而不是聊天
 * 禁用显示：agy.funDoneEnabled = '0'
 *
 * WebView 控制台中的诊断：
 *   __agyFunDiag() - 状态（已启用、inChat、gif、声音、audioUnlocked、
 *                     soundQueued, visible, armed, seenBusy, pending, log);
 *   __agyFunFire() - 强制显示 GIF 并播放声音。
 */
(function () {
  "use strict";
  function get(k, d) { try { return localStorage.getItem(k) ?? d; } catch (e) { return d; } }

  /* 该模块将其元素绘制在包的顶部，因此需要一个本地元素
     根据通用语言源选择 RU/EN 字符串。 */
  function ruT() {
    try {
      if (window.__agyI18n && typeof window.__agyI18n.getLanguage === "function") {
        return window.__agyI18n.getLanguage() === "zh";
      }
    } catch (e) {}
    return !/^en\b/i.test(navigator.language || "");
  }
  function T(r, e) { return ruT() ? r : e; }
  /* --- 紧急死亡开关 ---
     如果在 localStorage agyFunSafeMode=1 中，则脚本完全禁用：
     没有 fetch/Audio/WebSocket 挂钩，没有 DOM 守护进程。
     启用返回：localStorage.setItem('agyFunSafeMode','0') */
  var SAFE = false;
  try { SAFE = localStorage.getItem("agyFunSafeMode") === "1"; } catch (e) {}
  // 我们还检查深层链接 leostryx://disable-fun - 您可以将其关闭而无需进入应用程序
  try {
    var q = (location.search || "").toLowerCase();
    if (q.indexOf("agysafe=1") !== -1) { SAFE = true; try { localStorage.setItem("agyFunSafeMode", "1"); } catch (e) {} }
  } catch (e) {}
  function notificationsEnabled() {
    return !SAFE && get("agy.funDoneEnabled", "1") !== "0";
  }

  /* ---“卡住”关闭的迁移------------------------------------------------
     在这个版本之前，设置块只写了`agy.funDoneEnabled`，所以
     可以区分有意识的“关闭”和随机/重置值
     这是不可能的，并且该模块可以在选定的预设和声音下保持静音多年。
     现在用第二个键标记关闭。如果没有标记，但有标志
     等于“0” - 这是旧版本的遗留问题，我们返回启用显示。 */
  (function migrateDisabledFlag() {
    try {
      if (get("agy.funDoneEnabled", "1") !== "1" &&
          get("agy.funDoneDisabledByUser", "0") !== "1") {
        localStorage.setItem("agy.funDoneEnabled", "1");
        dbg("migrate:flag-reenabled");
      }
    } catch (e) {}
  })();

  /* 设置块中的状态栏不应仅通过以下方式更新
     用户操作，也包括扳机本身翘起时。保留一个清单
     主动更新程序：已安装的块注册自己的块。 */
  var statusUpdaters = [];
  function refreshAllStatus() {
    for (var i = 0; i < statusUpdaters.length; i++) {
      try { statusUpdaters[i](); } catch (e) {}
    }
  }

  var PRESETS = {
    michael:  "/gifs/fun_michael.gif",   // Michael Rosen "Nice"
    nice:     "/gifs/fun_nice.gif",      // DiCaprio clap "NICE"
    bateman:  "/gifs/fun_bateman.gif",   // Patrick Bateman "NICE"
    deadpool: "/gifs/fun_deadpool.gif",  // Deadpool "VERY NICE!!"
    jeremiah: "/gifs/fun_jeremiah.gif"   // Jeremiah Johnson nod
  };

  var DURATION_MS = 4000;

  /* 短声音预设。 app-done - 标准应用程序声音，
     chime/pop - 自己的 mp3 直接位于 asset/web 中（以前它们是
     使用CDN jsDelivr：没有网络，声音无声，请求本身传到外面）。
     铃声/流行键保持不变，以便它们已保存在 localStorage 中
     用户选择继续发挥作用；仅签名和文件发生了变化。 */
  var SOUNDS = {
    "app-done": "/antigravityCascadeDone.mp3", // 内置应用程序声音
    chime:      "/leostryx_portal.mp3",        // 传送门——“传送门”哼
    pop:        "/leostryx_bell.mp3",          // 铃铛-短铃
    excellent:  "/leostryx_excellent.mp3"      // Excellent!
  };

  var ERR_PRESETS = {
    facepalm: "/gifs/fail_facepalm.gif",
    gosling:  "/gifs/fail_gosling.gif",
    misha:    "/gifs/fail_misha.gif",
    dunk:     "/gifs/fail_dunk.gif"
  };

  var ERR_SOUNDS = {
    terminated: "/leostryx_fail_terminated.mp3",
    winxp:      "/leostryx_fail_winxp.mp3",
    mgs:        "/leostryx_fail_mgs.mp3",
    spongebob:  "/leostryx_fail_spongebob.mp3"
  };

  var customGifDataUrl = "";
  var customSoundDataUrl = "";
  var customErrGifDataUrl = "";
  var customErrSoundDataUrl = "";

  function openMediaDb(cb) {
    try {
      if (typeof indexedDB === "undefined") { cb(null); return; }
      var req = indexedDB.open("agyFunMedia", 1);
      req.onupgradeneeded = function () {
        try { req.result.createObjectStore("files"); } catch (_) {}
      };
      req.onsuccess = function () { cb(req.result); };
      req.onerror = function () { cb(null); };
    } catch (_) { cb(null); }
  }
  function mediaSave(key, val, cb) {
    openMediaDb(function (db) {
      if (!db) { if (cb) cb(false); return; }
      try {
        var tx = db.transaction("files", "readwrite");
        tx.objectStore("files").put(val, key);
        tx.oncomplete = function () { if (cb) cb(true); };
        tx.onerror = function () { if (cb) cb(false); };
      } catch (_) { if (cb) cb(false); }
    });
  }
  function mediaLoad(key, cb) {
    openMediaDb(function (db) {
      if (!db) { cb(null); return; }
      try {
        var tx = db.transaction("files", "readonly");
        var req = tx.objectStore("files").get(key);
        req.onsuccess = function () { cb(req.result || null); };
        req.onerror = function () { cb(null); };
      } catch (_) { cb(null); }
    });
  }
  function mediaDelete(key, cb) {
    openMediaDb(function (db) {
      if (!db) { if (cb) cb(); return; }
      try {
        var tx = db.transaction("files", "readwrite");
        tx.objectStore("files").delete(key);
        tx.oncomplete = function () { if (cb) cb(); };
        tx.onerror = function () { if (cb) cb(); };
      } catch (_) { if (cb) cb(); }
    });
  }

  // Warm up saved custom media from IndexedDB on load
  mediaLoad("gif", function (rec) { if (rec && rec.dataUrl) { customGifDataUrl = rec.dataUrl; refreshAllStatus(); } });
  mediaLoad("sound", function (rec) { if (rec && rec.dataUrl) { customSoundDataUrl = rec.dataUrl; refreshAllStatus(); } });
  mediaLoad("err_gif", function (rec) { if (rec && rec.dataUrl) { customErrGifDataUrl = rec.dataUrl; refreshAllStatus(); } });
  mediaLoad("err_sound", function (rec) { if (rec && rec.dataUrl) { customErrSoundDataUrl = rec.dataUrl; refreshAllStatus(); } });

  function soundSrc(isErr) {
    if (isErr) {
      var ep = get("agy.funErrSound", "terminated");
      if (ep === "custom" && customErrSoundDataUrl) return customErrSoundDataUrl;
      if (ERR_SOUNDS[ep]) return ERR_SOUNDS[ep];
      var eu = get("agy.funErrSoundUrl", "");
      if (eu && /^(https?:|data:audio|blob:)/.test(eu)) return eu;
      return ERR_SOUNDS.terminated;
    }
    var p = get("agy.funDoneSound", "app-done");
    if (p === "custom" && customSoundDataUrl) return customSoundDataUrl;
    if (SOUNDS[p]) return SOUNDS[p];
    var u = get("agy.funDoneSoundUrl", "");
    if (u && /^(https?:|data:audio|blob:)/.test(u)) return u;
    return SOUNDS["app-done"];
  }

  function gifSrc(isErr) {
    if (isErr) {
      var ep = get("agy.funErrPreset", "facepalm");
      if (ep === "custom" && customErrGifDataUrl) return customErrGifDataUrl;
      if (ep && ERR_PRESETS[ep]) return ERR_PRESETS[ep];
      var eu = get("agy.funErrGif", "");
      if (eu && /^(https?:|data:image|blob:|\.?\/)/.test(eu)) return eu;
      return ERR_PRESETS.facepalm;
    }
    var preset = get("agy.funDonePreset", "");
    if (preset === "custom" && customGifDataUrl) return customGifDataUrl;
    if (preset && PRESETS[preset]) return PRESETS[preset];
    var u = get("agy.funDoneGif", "");
    if (u && /^(https?:|data:image|blob:|\.?\/)/.test(u)) return u;
    return PRESETS.michael;
  }

  /* 通过 fetch → FileReader → data URI 加载 GIF
     data：URL 可在任何 WebView 中使用，不受 SSL/CORS 限制 */
  var GIF_CACHE = {};
  function loadGifDataUrl(src, callback) {
    if (src && /^(data:|blob:)/.test(src)) { callback(src); return; }
    if (GIF_CACHE[src]) { callback(GIF_CACHE[src]); return; }
    var origin = "";
    try { origin = window.location.origin; } catch(e) {}
    var absSrc = src;
    if (src && src[0] === "/" && origin) absSrc = origin + src;
    else if (src && src[0] === "." && origin) absSrc = origin + "/" + src.replace(/^\.\//,"");
    dbg("gifLoad:src=" + absSrc.slice(0,70));
    try {
      fetch(absSrc).then(function(r) {
        dbg("gifLoad:status=" + r.status);
        if (!r.ok) throw new Error("HTTP " + r.status);
        return r.blob();
      }).then(function(b) {
        var reader = new FileReader();
        reader.onloadend = function() {
          var dataUrl = reader.result;
          GIF_CACHE[src] = dataUrl;
          dbg("gifLoad:ok len=" + (dataUrl ? dataUrl.length : 0));
          callback(dataUrl);
        };
        reader.onerror = function() {
          dbg("gifLoad:reader-err");
          callback(absSrc);
        };
        reader.readAsDataURL(b);
      }).catch(function(e) {
        dbg("gifLoad:fetch-err=" + String(e).slice(0,50));
        callback(absSrc);
      });
    } catch(e) {
      dbg("gifLoad:ex=" + String(e).slice(0,50));
      callback(src);
    }
  }
  var loadGifBlob = loadGifDataUrl;

  // 启动后立即将活动 gif（成功和错误）预加载到内存中
  setTimeout(function() {
    try { loadGifDataUrl(gifSrc(false), function() { dbg("preload:ok-ready"); }); } catch(e) {}
    try { loadGifDataUrl(gifSrc(true), function() { dbg("preload:err-ready"); }); } catch(e) {}
  }, 1000);

  var overlay = null, hideTimer = null;

  function buildOverlay(blobSrc, isErr) {
    var el = document.createElement("div");
    el.id = "agy-fun-done";
    el.setAttribute("style",
      "position:fixed;inset:0;z-index:2147483647;display:flex;align-items:center;justify-content:center;flex-direction:column;" +
      "background:rgba(0,0,0,.6);opacity:0;transition:opacity .25s ease;backdrop-filter:blur(2px);");
    var img = document.createElement("img");
    img.src = blobSrc || gifSrc(isErr);
    img.alt = isErr ? T("运行时错误！", "Task failed!") : T("任务完成！", "Task done!");
    img.setAttribute("style",
      "max-width:76vw;max-height:60vh;border-radius:18px;box-shadow:0 12px 48px rgba(0,0,0,.8);" +
      "transform:scale(.85);transition:transform .25s cubic-bezier(.2,1.4,.4,1);background:#1a1a1a;");
    var label = document.createElement("div");
    label.textContent = isErr ? T("运行时错误❌", "Task failed ❌") : T("任务完成！ 🎉", "Task complete! 🎉");
    label.setAttribute("style",
      "margin-top:20px;color:#fff;" +
      "font:600 20px/1.3 system-ui,sans-serif;text-shadow:0 2px 8px rgba(0,0,0,.8);pointer-events:none;");
    el.appendChild(img); el.appendChild(label);
    el.addEventListener("click", hide);
    return el;
  }

  function show(isErr) {
    if (overlay) {
      clearTimeout(hideTimer);
      try { overlay.remove(); } catch (_) {}
      overlay = null;
    }
    loadGifDataUrl(gifSrc(isErr), function (dataSrc) {
      overlay = buildOverlay(dataSrc, isErr);
      (document.body || document.documentElement).appendChild(overlay);
      void overlay.offsetWidth;
      overlay.style.opacity = "1";
      var img = overlay.querySelector("img");
      if (img) img.style.transform = "scale(1)";
      hideTimer = setTimeout(hide, DURATION_MS);
    });
  }

  function hide() {
    if (!overlay) return;
    clearTimeout(hideTimer);
    var el = overlay; overlay = null;
    el.style.opacity = "0";
    setTimeout(function () { try { el.remove(); } catch(e) {} }, 300);
  }

  /* --- 聊天模式：直接在信件中插入 GIF --- */

  var CONVO_SEL = '[data-testid="conversation-view"]';
  var VIEWPORT_SEL = '[data-testid="autoscroll-viewport"]';

  function convoEl() {
    try { return document.querySelector(CONVO_SEL); } catch (e) { return null; }
  }
  /* 级联在屏幕上打开。正是这个 id 将 GIF 链接到聊天：
     其他聊天中的任务（以及刚刚打开的历史记录）不会显示它。 */
  function convoId() {
    var el = convoEl();
    try { return (el && el.getAttribute("data-cascade-id")) || ""; } catch (e) { return ""; }
  }

  /* 返回{主机，滚动条}：
     主机 — 在哪里插入 GIF（在智能体的最后一步内），
     scroller - 要滚动的内容（仅滚动内容，而不是页面）。 */
  function findChatContainer() {
    var vp = null;
    try { vp = document.querySelector(VIEWPORT_SEL); } catch (e) {}
    if (vp) return { host: vp.firstElementChild || vp, scroller: vp };

    var convo = convoEl();
    if (convo) return { host: convo, scroller: convo };

    var alt = document.querySelector('[class*="conversation-view"], [class*="conversation"], main [role="log"]');
    if (alt) return { host: alt, scroller: alt };
    return null;
  }

  /* 智能体的最后一步被拉伸到磁带的整个高度：在束中，外部
     移动容器获得`min-height: calc(100cqh - 50px)`（在视口
     `container-type: size`）。因此，在列表之后插入的所有内容
     消息出现在屏幕的最底部 - gif“脱落”自
     文字显示在半个屏幕上。内部`[data-turn-content]` - 正常
     flex 列根据内容的高度，因此 gif 彼此靠近
     在最后一个答案下。 */
  var TURN_SEL = "[data-turn-content]";
  function lastTurnContent() {
    var list;
    try { list = document.querySelectorAll(TURN_SEL); } catch (e) { return null; }
    if (!list || !list.length) return null;
    for (var i = list.length - 1; i >= 0; i--) {
      if (list[i].getAttribute("data-turn-content") === "latest") return list[i];
    }
    return list[list.length - 1];
  }

  function insertGifToElement(chat, dataUrl, isErr) {
    if (!chat || !chat.host) return false;
    var host = chat.host, scroller = chat.scroller || host;
    // 删除之前的 gif（无论它在哪里）
    var stale;
    try { stale = document.querySelectorAll(".agy-fun-chat"); } catch (e) { stale = []; }
    for (var s = 0; s < stale.length; s++) {
      try { if (stale[s]._agyKeep) clearInterval(stale[s]._agyKeep); } catch (e) {}
      try { stale[s].remove(); } catch (e) {}
    }

    var wrap = document.createElement("div");
    wrap.className = "agy-fun-chat";
    wrap.setAttribute("style",
      "display:flex;flex-direction:column;align-items:center;margin:8px auto 4px;padding:8px 12px 10px;" +
      "background:rgba(255,255,255,0.05);border:1px solid rgba(255,255,255,0.1);border-radius:16px;" +
      "box-shadow:0 4px 20px rgba(0,0,0,0.35);max-width:280px;box-sizing:border-box;pointer-events:auto;");

    var img = document.createElement("img");
    img.src = dataUrl;
    img.alt = isErr ? T("运行时错误！", "Task failed!") : T("任务完成！", "Task done!");
    img.setAttribute("style",
      "max-width:260px;max-height:190px;border-radius:12px;object-fit:cover;display:block;background:#18181b;");

    var caption = document.createElement("div");
    caption.textContent = isErr ? T("运行时错误❌", "Task failed ❌") : T("任务完成🎉", "Task done 🎉");
    caption.setAttribute("style",
      "margin-top:6px;font:500 12px/1.3 system-ui,sans-serif;color:var(--text-secondary,#94a3b8);text-align:center;");

    wrap.appendChild(img);
    wrap.appendChild(caption);

    /* 插入智能体的最后一步。该节点位于它拥有的树中
       React：它的任何重新渲染（移动的完成、状态的到达
       工具）扔掉我们的元素，GIF 通过
       立即的。因此，同一节点将返回其位置，直到
       其 35 秒期限将到期。 */
    function place() {
      var turn = lastTurnContent();
      if (turn) {
        turn.appendChild(wrap);
        return true;
      }
      var inputRow = null;
      try {
        inputRow = host.querySelector('[class*="px-4 pb-2"], [class*="composer"], form, textarea')?.closest('div[class*="items-center"]');
      } catch (e) {}
      if (inputRow && inputRow.parentElement === host) {
        host.insertBefore(wrap, inputRow);
        return true;
      }
      if (host) { host.appendChild(wrap); return true; }
      return false;
    }

    if (!place()) return false;

    dbg("chatInsert:inserted ok");
    // 仅即时滚动消息列表。期间平滑滚动
    // WebView 将键盘动画应用到整个页面 - 聊天“结束了”
    // 从容器中。我们根本不碰该页面。
    try { scroller.scrollTop = scroller.scrollHeight; } catch (e) {}

    // 35秒后自动删除；在此之前 - 保存树中的节点。
    // 一个节点只能返回到同一个级联：否则，当移动到
    // 在另一封信中，该动图“粘在”了别人的最后一步。
    var born = Date.now(), replaced = 0, atId = convoId();
    wrap._agyKeep = setInterval(function () {
      try {
        if (Date.now() - born > 35000) {
          clearInterval(wrap._agyKeep); wrap._agyKeep = null;
          try { wrap.remove(); } catch (e) {}
          return;
        }
        if (atId && convoId() && convoId() !== atId) {
          clearInterval(wrap._agyKeep); wrap._agyKeep = null;
          try { wrap.remove(); } catch (e) {}
          dbg("chatInsert:left-chat -> drop");
          return;
        }
        var inDoc = false;
        try { inDoc = document.contains(wrap); } catch (e) { inDoc = !!wrap.parentNode; }
        if (inDoc) return;
        if (replaced >= 10) { clearInterval(wrap._agyKeep); wrap._agyKeep = null; return; }
        replaced++;
        place();
        dbg("chatInsert:restored " + replaced);
      } catch (e) {}
    }, 800);
    return true;
  }

  /* 始终调用 done(placed)：true - 聊天中的 GIF，false - 放置
     无处可去（没有聊天或其他级联打开）。然后funShow会显示
     定期覆盖而不是沉默。 */
  function chatInsert(expectedCascadeId, done, isErr) {
    done = done || function () {};
    var chat = findChatContainer();
    if (!chat) {
      dbg("chatInsert:not-on-chat-screen -> overlay");
      done(false);
      return;
    }
    var cur = convoId();
    if (expectedCascadeId && cur && cur !== expectedCascadeId) {
      dbg("chatInsert:other-chat -> overlay");
      done(false);
      return;
    }
    loadGifDataUrl(gifSrc(isErr), function (dataUrl) {
      done(!!insertGifToElement(chat, dataUrl, isErr));
    });
  }

  var lastShow = 0;
  var scriptStart = Date.now();
  try { dbg("init:origin=" + window.location.origin); } catch(e) {}
  function dbg(s) {
    try { window.__agyFunDebug = (window.__agyFunDebug || []).concat([s]).slice(-40); } catch (e) {}
  }
  function funShow(expectedCascadeId, opts) {
    opts = opts || {};
    var isErr = !!opts.isErr;
    var now = Date.now();
    if (!opts.force) {
      if (now - scriptStart < 8000) { dbg("skip:warmup"); return; }
      if (now - lastShow < 2000) { dbg("skip:dup"); return; }
    }
    lastShow = now;
    var inChat = get("agy.funDoneInChat", "1") !== "0";
    dbg("fire:inChat=" + inChat + " err=" + isErr + (opts.force ? " force" : ""));
    var triggerSound = !opts.noSound;
    if (!inChat || opts.overlay) {
      show(isErr);
      if (triggerSound) playSound(isErr);
      return;
    }
    chatInsert(expectedCascadeId, function (placed) {
      if (!placed) { dbg("fallback:skip-overlay-in-chat"); }
      if (triggerSound) playSound(isErr);
    }, isErr);
  }

  var AUDIO = null, audioUnlocked = false, soundQueued = false, soundQueuedErr = false;

  function audioEl() {
    if (AUDIO) return AUDIO;
    try {
      AUDIO = new Audio();
      try { AUDIO.preload = "auto"; } catch (e) {}
    } catch (e) { AUDIO = null; }
    return AUDIO;
  }

  function unlockAudio() {
    if (audioUnlocked) return;
    var a = audioEl();
    if (!a) return;
    try {
      a.muted = true;
      if (a.getAttribute("src") !== soundSrc(false)) a.setAttribute("src", soundSrc(false));
      var p = a.play();
      if (p && typeof p.then === "function") {
        p.then(function () {
          try { a.pause(); a.currentTime = 0; } catch (e) {}
          try { a.muted = false; } catch (e) {}
          audioUnlocked = true;
          dbg("audio:unlocked");
          refreshAllStatus();
          if (soundQueued) { var qErr = soundQueuedErr; soundQueued = false; soundQueuedErr = false; playSound(qErr); }
        }).catch(function (e) {
          try { a.muted = false; } catch (e2) {}
          dbg("audio:unlock-err=" + ((e && e.name) || "err"));
        });
      }
    } catch (e) { dbg("audio:unlock-ex"); }
  }

  function onGesture() {
    if (!notificationsEnabled()) return;
    if (audioUnlocked) {
      if (soundQueued) { var qErr = soundQueuedErr; soundQueued = false; soundQueuedErr = false; playSound(qErr); }
      return;
    }
    unlockAudio();
  }

  ["pointerdown", "touchstart", "keydown"].forEach(function (ev) {
    try { document.addEventListener(ev, onGesture, { capture: true, passive: true }); }
    catch (e) { try { document.addEventListener(ev, onGesture, true); } catch (e2) {} }
  });

  function playSound(isErr) {
    var a = audioEl();
    if (!a) { dbg("audio:none"); return; }
    try {
      var src = soundSrc(isErr);
      if (a.getAttribute("src") !== src) a.setAttribute("src", src);
      try { a.currentTime = 0; } catch (e) {}
      a.muted = false;
      try { a.volume = 1; } catch (e) {}
      var p = a.play();
      if (p && typeof p.then === "function") {
        p.then(function () { audioUnlocked = true; dbg("audio:ok err=" + !!isErr); })
         .catch(function (e) {
           var n = (e && e.name) || "err";
           if (n === "NotAllowedError") { soundQueued = true; soundQueuedErr = !!isErr; dbg("audio:blocked -> queued"); }
           else dbg("audio:err=" + n);
         });
      }
    } catch (e) { dbg("audio:ex"); }
  }

  function isForeground() {
    try { return document.visibilityState === "visible"; }
    catch (e) { return true; }
  }

  /* ═══════════════════════════════════════════════════════════════
     TRIGGER：用户提交的任务完成
     ───────────────────────────────────────────────────────────────
     它仅通过实际发送消息来触发：
       • 单击输入块内的发送按钮（发送按钮），
       • 在输入字段中输入 - 仅当该字段确实为空时，
       • RPC SendUserCascadeMessage（如果 fetch 看到它）。
     然后我们等到智能体实际工作（Composer Stop 按钮/
     智能体加载/GetTurnDiff）并在 SETTLE_MS 上保持沉默。
     GIF仅在同一个级联（data-cascade-id）中显示，
     因此，仅仅打开旧信件并不会导致这种情况。
     ═══════════════════════════════════════════════════════════════ */
  var SETTLE_MS = 4200;                 // 这么多的沉默=任务完成
  var ARM_TTL_MS = 4 * 3600 * 1000;     // 针对“永恒”排的保险
  var arm = null;                       // { at, cascadeId, seenBusy, lastActivity }
  var armTicker = null;

  /* 智能体在工作吗？ Composer 在工作时显示取消按钮
     （data-tooltip-id =“input-send-button-cancel-tooltip”），对应 -
     智能体加载指示器。当以下情况时，两者都不出现：
     历史的发现。 */
  function isAgentBusy() {
    try {
      return !!document.querySelector(
        '[data-tooltip-id="input-send-button-cancel-tooltip"],' +
        '[data-testid="send-button-pending"],' +
        '[data-testid="agent-loading"]');
    } catch (e) { return false; }
  }

  function readComposer(el) {
    try {
      var v = (el.value !== undefined ? el.value : el.textContent) || "";
      return v.replace(/\s+/g, " ").trim();
    } catch (e) { return ""; }
  }

  function armTrigger(source) {
    if (!notificationsEnabled()) return;
    var now = Date.now();
    var id = convoId();
    arm = {
      at: now,
      cascadeId: (id && id !== "conversation") ? id : "",
      seenBusy: false,
      failed: false,
      lastActivity: now
    };
    dbg("arm:" + source + " id=" + (arm.cascadeId || "?"));
    if (!armTicker) armTicker = setInterval(armTick, 700);
    refreshAllStatus();
  }

  function disarm(reason) {
    if (!arm) return;
    arm = null;
    if (armTicker) { clearInterval(armTicker); armTicker = null; }
    dbg("disarm:" + reason);
    refreshAllStatus();
  }

  var PROSE_OR_CODE = '[data-markdown-root], .prose, pre, code, [data-testid="user-message"], .agy-fun-chat, textarea, input';
  var ERR_NODE_SEL = '[data-testid*="error" i], [role="alert"], [class*="error-banner" i], [class*="ErrorBanner"]';
  var ERR_TEXT_RE = /(?:Agent terminated due to error|Error:\s*request failed|Request failed\s*\(code|Rate limit|Quota exceeded|Resource exhausted|Failed to fetch|NetworkError|Network error|Connection (?:lost|failed|refused|reset)|Service unavailable|Timed out|Internal server error|HTTP\s*(?:400|401|403|404|408|429|500|502|503|504)|loop detected|request_loop_detected|Превышен лимит|Исчерпан лимит|Ошибка запроса|Ошибка сети|Нет соединения|Потеряно соединение|Сервер недоступен|Агент остановлен из-за ошибки)/i;

  function nonProseText(root) {
    if (!root) return "";
    var out = "";
    try {
      var w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      var n;
      while ((n = w.nextNode())) {
        var el = n.parentElement;
        if (!el || (el.closest && el.closest(PROSE_OR_CODE))) continue;
        var s = (n.nodeValue || "").trim();
        if (s) out += " " + s;
      }
    } catch (_) {}
    return out.slice(-1500);
  }

  function detectTurnError() {
    try {
      // 我们只看最后一步（否则聊天历史中的旧横幅
      // 将在每个后续成功响应时触发）。
      var latest = document.querySelector('[data-turn-content="latest"]') || lastTurnContent();
      if (!latest) return false;

      var errNodes = latest.querySelectorAll(ERR_NODE_SEL);
      for (var i = 0; i < errNodes.length; i++) {
        var en = errNodes[i];
        if (en.closest && en.closest(PROSE_OR_CODE)) continue;
        if ((en.textContent || "").trim()) return true;
      }

      // 我们仅在移动的 UI 绑定中检查文本（在 Markdown 响应和代码之外），
      // 在智能体的正常响应中提及“HTTP 400”或“loop_Detected”
      // 没有导致错误gif。
      var uiTxt = nonProseText(latest);
      if (uiTxt && ERR_TEXT_RE.test(uiTxt)) {
        return true;
      }
    } catch (_) {}
    return false;
  }

  var PENDING_TTL_MS = 15 * 60 * 1000;
  var pendingDone = null;

  function announce(cascadeId, opts) {
    if (!notificationsEnabled()) return;
    opts = opts || {};
    var isErr = !!opts.isErr;
    if (!isForeground()) {
      pendingDone = { at: Date.now(), cascadeId: cascadeId || "", soundPlayed: true, isErr: isErr };
      dbg("announce:background err=" + isErr + " -> playSound & pending");
      if (!opts.silent) playSound(isErr);
      return;
    }
    var cur = convoId();
    if (cascadeId && cur !== cascadeId) {
      var inChat = get("agy.funDoneInChat", "1") !== "0";
      if (inChat) {
        dbg("announce:other-screen -> sound only (in-chat mode)");
        if (!opts.silent) playSound(isErr);
        return;
      }
      dbg("announce:other-chat -> overlay");
      funShow("", { force: true, overlay: true, noSound: opts.silent, isErr: isErr });
      return;
    }
    funShow(cascadeId, { force: opts.force, noSound: opts.silent, isErr: isErr });
  }

  function flushPending() {
    if (!pendingDone) return;
    var p = pendingDone;
    pendingDone = null;
    if (Date.now() - p.at > PENDING_TTL_MS) { dbg("pending:expired"); return; }
    dbg("pending:deliver");
    announce(p.cascadeId, { silent: !!p.soundPlayed, isErr: !!p.isErr });
  }

  function armTick() {
    if (!notificationsEnabled()) { disarm("disabled"); return; }
    if (!arm) { disarm("idle"); return; }
    var now = Date.now();
    if (now - arm.at > ARM_TTL_MS) { disarm("ttl"); return; }

    if (!arm.cascadeId) {
      var id = convoId();
      if (id && id !== "conversation") arm.cascadeId = id;
    }
    /* 该错误可能会在 RPC 响应（或一般的 RPC）之前出现在 DOM 中
       没有经过 fetch - WebSocket）。因此，我们总是在寻找错误，而不是
       只有在智能体“工作”之后。 */
    if (!arm.failed && detectTurnError()) {
      arm.failed = true;
      arm.lastActivity = now;
      dbg("tick:error-detected");
    }
    if (isAgentBusy()) {
      arm.seenBusy = true;
      if (!arm.failed) arm.lastActivity = now;
      if (arm.failed && now - arm.at > 30000) {
        /* 错误已经可见，但忙碌指示灯没有熄灭：show
           GIF，无需等待它自行消失。 */
        dbg("trigger:err-override-busy");
        var doneE = arm;
        disarm("completed");
        announce(doneE.cascadeId, { isErr: true });
        return;
      }
      return;
    }
    if (!arm.seenBusy) return;
    if (!arm.failed && now - arm.lastActivity < SETTLE_MS) return;
    /* 如果出现错误，不要指望完全沉默 SETTLE_MS：可能会出现横幅
       立即（400），忙灯不灭。 */
    if (arm.failed && now - arm.lastActivity < 1200) return;

    var done = arm;
    disarm("completed");
    var isErr = !!(done.failed || detectTurnError());
    dbg("trigger:task-completed err=" + isErr);
    announce(done.cascadeId, { isErr: isErr });
  }

  function markActivity() {
    if (!arm) return;
    arm.lastActivity = Date.now();
    arm.seenBusy = true;
  }

  var GRACE_MS = 1500;
  try {
    document.addEventListener("visibilitychange", function () {
      if (!isForeground()) return;
      dbg("visible");
      onGesture();
      if (arm && !arm.seenBusy && !isAgentBusy()) {
        setTimeout(function () {
          if (arm && !arm.seenBusy && !isAgentBusy()) {
            dbg("visible:settle-armed");
            arm.seenBusy = true;
            arm.lastActivity = Date.now();
          }
        }, GRACE_MS);
      }
      setTimeout(flushPending, 600);
    }, false);
  } catch (e) {}

  try {
    var origFetch = window.fetch;
    if (typeof origFetch === "function") {
      window.fetch = function (input) {
        var low = "";
        try {
          var url = typeof input === "string" ? input : (input && input.url) || "";
          if (url) {
            low = url.toLowerCase();
            if (low.indexOf("sendusercascademessage") !== -1) armTrigger("rpc");
            else if (low.indexOf("getturndiff") !== -1) markActivity();
          }
        } catch (e) {}
        var resP = origFetch.apply(this, arguments);
        if (low && (low.indexOf("sendusercascademessage") !== -1 || low.indexOf("streamagentstateupdates") !== -1) && resP && typeof resP.then === "function") {
          resP.then(function (resp) {
            if (resp && resp.status >= 400 && arm) {
              arm.failed = true;
              arm.seenBusy = true;
              arm.lastActivity = Date.now();
              dbg("rpc:http-err=" + resp.status);
            }
          }, function () {
            if (arm) {
              arm.failed = true;
              arm.seenBusy = true;
              arm.lastActivity = Date.now();
              dbg("rpc:net-err");
            }
          });
        }
        return resP;
      };
    }
  } catch (e) {}

  /* 发送按钮是手机上最可靠的信号。 */
  document.addEventListener("click", function (e) {
    try {
      var b = e.target && e.target.closest && e.target.closest('[data-testid="send-button"]');
      if (!b || b.disabled) return;
      if (!b.closest('[data-testid="agent-input-box"]')) return;
      armTrigger("send-button");
    } catch (err) {}
  }, true);

  /* 输入作曲家：只有当消息实际上消失时我们才会触发（字段
     空的）。以前，在任何字段中输入（搜索、重命名）都会触发
     触发并没有删除它 - 因此，打开时会弹出 gif
     旧信件。 */
  document.addEventListener("keydown", function (e) {
    try {
      if (e.key !== "Enter" || e.shiftKey || e.isComposing) return;
      var tg = e.target;
      if (!tg || !tg.closest || !tg.closest('[data-testid="agent-input-box"]')) return;
      if (!(tg.tagName === "TEXTAREA" || tg.isContentEditable || tg.getAttribute("role") === "textbox")) return;
      if (!readComposer(tg)) return;      // 空 Enter - 不发送
      setTimeout(function () {
        try { if (!tg.isConnected) return; } catch (err) {}
        if (readComposer(tg) === "") armTrigger("enter");
        else { try { dbg("skip:enter-not-sent"); } catch (err2) {} }
      }, 450);
    } catch (err) {}
  }, true);

  /* --- “外观”中的设置块 ---
     使用插入到外观屏幕中的安装主机 div.agy-fun-done-host
     （如品牌/定制），加上标题上的投票后备。 */
  function buildSettingsBox() {
    var box = document.createElement("div");
    box.id = "agy-fun-done-settings";
    box.setAttribute("style",
      "margin:16px 0;padding:16px;border:1px solid var(--border,#333);border-radius:12px;" +
      "background:var(--background,transparent);color:var(--foreground,#eee);font:14px system-ui,sans-serif;");

    var okGifLabels = { michael: "😐 Nice", nice: "👏 DiCaprio", bateman: "😏 Bateman", deadpool: "🗡 Deadpool", jeremiah: "🤠 Jeremiah" };
    var okSndLabels = { "app-done": "🔔 " + T("标准", "Default"), chime: "🌀 Portal", pop: "🛎 Bell", excellent: "🏆 Excellent" };
    var errGifLabels = { facepalm: "🤦 Facepalm", gosling: "❄️ Gosling", misha: "😐 " + T("米沙", "Misha"), dunk: "🏀 Dunk" };
    var errSndLabels = { terminated: "🤖 Terminated", winxp: "🪟 WinXP", mgs: "❗ MGS", spongebob: "🎺 SpongeBob" };

    function gifGrid(map, labels, attr) {
      return '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:10px">' +
        Object.keys(map).map(function (k) {
          return '<button type="button" ' + attr + '="' + k + '" style="padding:4px;display:flex;flex-direction:column;align-items:center;gap:4px;border-radius:8px;border:1px solid var(--border,#444);background:var(--secondary,#222);color:inherit;cursor:pointer;font-size:12px">' +
            '<img src="' + map[k] + '" style="width:80px;height:50px;object-fit:cover;border-radius:6px">' +
            (labels[k] || k) + '</button>';
        }).join("") + '</div>';
    }
    function soundGrid(map, labels, attr) {
      return '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:10px">' +
        Object.keys(map).map(function (k) {
          return '<button type="button" ' + attr + '="' + k + '" style="padding:6px 12px;border-radius:8px;border:1px solid var(--border,#444);background:var(--secondary,#222);color:inherit;cursor:pointer;font-size:13px">' +
            (labels[k] || k) + '</button>';
        }).join("") + '</div>';
    }
    function pickerRow(idPrefix, accept, labelText) {
      return '<div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-bottom:8px">' +
        '<label for="' + idPrefix + '-file" id="' + idPrefix + '-pick" style="display:inline-flex;align-items:center;gap:6px;padding:7px 12px;border-radius:8px;border:1px solid var(--border,#444);background:var(--secondary,#222);color:inherit;cursor:pointer;font-size:13px">📂 ' + labelText + '</label>' +
        '<input id="' + idPrefix + '-file" type="file" accept="' + accept + '" style="position:absolute;width:1px;height:1px;opacity:0;pointer-events:none">' +
        '<span id="' + idPrefix + '-badge" style="display:none;align-items:center;gap:6px;padding:4px 9px;border-radius:999px;font-size:12px;background:rgba(79,124,255,.15);border:1px solid var(--primary,#4f7cff)">' +
          '<span id="' + idPrefix + '-name" style="max-width:160px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap"></span>' +
          '<button type="button" id="' + idPrefix + '-clear" style="background:none;border:none;color:inherit;cursor:pointer;padding:0 2px;font-size:13px" title="' + T("删除", "Remove") + '">✕</button>' +
        '</span></div>';
    }

    box.innerHTML =
      '<div style="font-weight:600;margin-bottom:8px">🎉 ' + T("完成任务时的 GIF 和声音", "GIF & sound on task completion") + '</div>' +
      '<label style="display:flex;align-items:center;gap:8px;margin-bottom:10px">' +
      '<input type="checkbox" id="agy-fd-on"> ' + T("当应用程序在屏幕上时显示 GIF", "Show the GIF while the app is on screen") + '</label>' +
      '<label style="display:flex;align-items:center;gap:8px;margin-bottom:12px">' +
      '<input type="checkbox" id="agy-fd-chat"> ' + T("在聊天中显示 GIF（通信方式，非全屏）", "Show the GIF inline in the chat (instead of full screen)") + '</label>' +
      '<div style="display:flex;gap:6px;margin-bottom:12px;padding:3px;border-radius:10px;background:var(--secondary,#222);border:1px solid var(--border,#444)">' +
        '<button type="button" data-fun-tab="ok" style="flex:1;padding:7px 10px;border-radius:8px;border:none;cursor:pointer;font-size:13px;font-weight:600">✅ ' + T("如果成功", "On success") + '</button>' +
        '<button type="button" data-fun-tab="err" style="flex:1;padding:7px 10px;border-radius:8px;border:none;cursor:pointer;font-size:13px;font-weight:600">❌ ' + T("如果有错误", "On error") + '</button>' +
      '</div>' +
      '<div data-fun-pane="ok">' +
        gifGrid(PRESETS, okGifLabels, "data-preset") +
        pickerRow("agy-fd-gif", "image/gif,image/webp,image/png,image/jpeg", T("从您的设备中选择一个 GIF", "Choose GIF from device")) +
        '<div style="display:flex;gap:8px;align-items:center;margin-bottom:8px">' +
        '<input id="agy-fd-url" placeholder="' + T("链接到您的 GIF (https://...)", "Link to your own GIF (https://...)") + '" style="flex:1;padding:8px;border-radius:8px;border:1px solid var(--border,#444);background:var(--secondary,#1a1a1a);color:inherit">' +
        '<button type="button" id="agy-fd-apply" style="padding:8px 14px;border-radius:8px;border:none;background:var(--primary,#4f7cff);color:#fff;cursor:pointer">' + T("好的", "OK") + '</button></div>' +
        '<div style="font-weight:600;margin:10px 0 8px">🔊 ' + T("成功的声音", "Success sound") + '</div>' +
        soundGrid(SOUNDS, okSndLabels, "data-sound") +
        pickerRow("agy-fd-sound", "audio/*,.mp3,.wav,.ogg,.m4a", T("从设备中选择声音", "Choose sound from device")) +
        '<div style="display:flex;gap:8px;align-items:center;margin-bottom:8px">' +
        '<input id="agy-fd-sound-url" placeholder="' + T("链接到您的声音 (https://...mp3)", "Link to your own sound (https://...mp3)") + '" style="flex:1;padding:8px;border-radius:8px;border:1px solid var(--border,#444);background:var(--secondary,#1a1a1a);color:inherit">' +
        '<button type="button" id="agy-fd-sound-apply" style="padding:8px 14px;border-radius:8px;border:none;background:var(--primary,#4f7cff);color:#fff;cursor:pointer">' + T("好的", "OK") + '</button></div>' +
        '<button type="button" id="agy-fd-test" style="padding:6px 12px;border-radius:8px;border:1px solid var(--border,#444);background:transparent;color:inherit;cursor:pointer">▶ ' + T("树立榜样（成功）", "Preview (success)") + '</button>' +
      '</div>' +
      '<div data-fun-pane="err" style="display:none">' +
        gifGrid(ERR_PRESETS, errGifLabels, "data-err-preset") +
        pickerRow("agy-fe-gif", "image/gif,image/webp,image/png,image/jpeg", T("从设备中选择错误 gif", "Choose error GIF from device")) +
        '<div style="display:flex;gap:8px;align-items:center;margin-bottom:8px">' +
        '<input id="agy-fe-url" placeholder="' + T("错误动图的链接 (https://...)", "Link to error GIF (https://...)") + '" style="flex:1;padding:8px;border-radius:8px;border:1px solid var(--border,#444);background:var(--secondary,#1a1a1a);color:inherit">' +
        '<button type="button" id="agy-fe-apply" style="padding:8px 14px;border-radius:8px;border:none;background:var(--primary,#4f7cff);color:#fff;cursor:pointer">' + T("好的", "OK") + '</button></div>' +
        '<div style="font-weight:600;margin:10px 0 8px">🔊 ' + T("错误声音", "Error sound") + '</div>' +
        soundGrid(ERR_SOUNDS, errSndLabels, "data-err-sound") +
        pickerRow("agy-fe-sound", "audio/*,.mp3,.wav,.ogg,.m4a", T("从设备中选择错误声音", "Choose error sound from device")) +
        '<div style="display:flex;gap:8px;align-items:center;margin-bottom:8px">' +
        '<input id="agy-fe-sound-url" placeholder="' + T("错误声音链接 (https://...mp3)", "Link to error sound (https://...mp3)") + '" style="flex:1;padding:8px;border-radius:8px;border:1px solid var(--border,#444);background:var(--secondary,#1a1a1a);color:inherit">' +
        '<button type="button" id="agy-fe-sound-apply" style="padding:8px 14px;border-radius:8px;border:none;background:var(--primary,#4f7cff);color:#fff;cursor:pointer">' + T("好的", "OK") + '</button></div>' +
        '<button type="button" id="agy-fe-test" style="padding:6px 12px;border-radius:8px;border:1px solid var(--border,#444);background:transparent;color:inherit;cursor:pointer">▶ ' + T("显示示例（错误）", "Preview (error)") + '</button>' +
      '</div>' +
      '<div id="agy-fd-status" style="margin-top:10px;font-size:12px;color:var(--muted-foreground,#888)"></div>';

    var activeTab = "ok";
    function switchTab(t) {
      activeTab = t === "err" ? "err" : "ok";
      box.querySelectorAll("[data-fun-pane]").forEach(function (p) {
        p.style.display = p.getAttribute("data-fun-pane") === activeTab ? "" : "none";
      });
      box.querySelectorAll("[data-fun-tab]").forEach(function (b) {
        var on = b.getAttribute("data-fun-tab") === activeTab;
        b.style.background = on ? "var(--primary,#4f7cff)" : "transparent";
        b.style.color = on ? "#fff" : "inherit";
        b.style.opacity = on ? "1" : "0.75";
      });
    }
    box.querySelectorAll("[data-fun-tab]").forEach(function (b) {
      b.addEventListener("click", function () { switchTab(b.getAttribute("data-fun-tab")); });
    });
    switchTab("ok");

    var on = box.querySelector("#agy-fd-on");
    on.checked = get("agy.funDoneEnabled", "1") !== "0";
    on.addEventListener("change", function () {
      try {
        localStorage.setItem("agy.funDoneEnabled", on.checked ? "1" : "0");
        localStorage.setItem("agy.funDoneDisabledByUser", on.checked ? "0" : "1");
      } catch (e) {}
      refreshStatus();
    });
    function refreshStatus() {
      var el = box.querySelector("#agy-fd-status");
      if (!el) return;
      var enabled = notificationsEnabled();
      var unlocked = audioUnlocked;
      var parts = [];
      parts.push(enabled ? T("显示屏已打开", "enabled") : T("显示已关闭", "disabled"));
      parts.push(unlocked ? T("声音解锁", "sound unlocked")
                          : T("声音等待触摸", "sound waits for a tap"));
      if (arm) parts.push(T("扳机已翘起", "trigger armed"));
      el.textContent = parts.join(" · ");
      el.style.color = enabled ? "var(--muted-foreground,#888)" : "var(--primary,#4f7cff)";
    }
    if (statusUpdaters.indexOf(refreshStatus) < 0) statusUpdaters.push(refreshStatus);
    refreshStatus();

    var chat = box.querySelector("#agy-fd-chat");
    chat.checked = get("agy.funDoneInChat", "1") !== "0";
    chat.addEventListener("change", function () {
      try { localStorage.setItem("agy.funDoneInChat", chat.checked ? "1" : "0"); } catch (e) {}
    });

    function wireFilePicker(prefix, dbKey, lsKey, lsNameKey, lsUrlKey, fallbackVal, setter) {
      var inp = box.querySelector("#" + prefix + "-file");
      inp.addEventListener("change", function () {
        var f = inp.files && inp.files[0];
        if (!f) return;
        var fr = new FileReader();
        fr.onload = function () {
          var dataUrl = String(fr.result || "");
          if (!dataUrl) return;
          setter(dataUrl);
          mediaSave(dbKey, { name: f.name, dataUrl: dataUrl });
          try {
            localStorage.setItem(lsKey, "custom");
            localStorage.setItem(lsNameKey, f.name);
            if (lsUrlKey) localStorage.removeItem(lsUrlKey);
          } catch (e) {}
          refreshSelection(box, false);
        };
        fr.readAsDataURL(f);
      });
      box.querySelector("#" + prefix + "-clear").addEventListener("click", function () {
        setter("");
        mediaDelete(dbKey);
        try {
          localStorage.removeItem(lsNameKey);
          if (get(lsKey, "") === "custom") localStorage.setItem(lsKey, fallbackVal);
        } catch (e) {}
        inp.value = "";
        refreshSelection(box, false);
      });
    }

    // Success controls
    box.querySelectorAll("[data-preset]").forEach(function (b) {
      b.addEventListener("click", function () {
        try { localStorage.setItem("agy.funDonePreset", b.getAttribute("data-preset")); localStorage.removeItem("agy.funDoneGif"); } catch (e) {}
        refreshSelection(box);
      });
    });
    wireFilePicker("agy-fd-gif", "gif", "agy.funDonePreset", "agy.funDoneGifName", "agy.funDoneGif", "michael", function (v) { customGifDataUrl = v; });
    var url = box.querySelector("#agy-fd-url");
    url.value = get("agy.funDoneGif", "");
    box.querySelector("#agy-fd-apply").addEventListener("click", function () {
      try { localStorage.setItem("agy.funDoneGif", url.value.trim()); localStorage.removeItem("agy.funDonePreset"); } catch (e) {}
      refreshSelection(box);
    });
    box.querySelectorAll("[data-sound]").forEach(function (b) {
      b.addEventListener("click", function () {
        try { localStorage.setItem("agy.funDoneSound", b.getAttribute("data-sound")); } catch (e) {}
        refreshSelection(box, false);
      });
    });
    wireFilePicker("agy-fd-sound", "sound", "agy.funDoneSound", "agy.funDoneSoundName", null, "app-done", function (v) { customSoundDataUrl = v; });
    var surl = box.querySelector("#agy-fd-sound-url");
    surl.value = get("agy.funDoneSoundUrl", "");
    box.querySelector("#agy-fd-sound-apply").addEventListener("click", function () {
      var v = surl.value.trim();
      try { localStorage.setItem("agy.funDoneSoundUrl", v); if (v) localStorage.setItem("agy.funDoneSound", "url"); } catch (e) {}
      refreshSelection(box, false);
    });
    box.querySelector("#agy-fd-test").addEventListener("click", function () {
      if (SAFE) return;
      lastShow = 0;
      show(false);
      playSound(false);
    });

    // Error controls
    box.querySelectorAll("[data-err-preset]").forEach(function (b) {
      b.addEventListener("click", function () {
        try { localStorage.setItem("agy.funErrPreset", b.getAttribute("data-err-preset")); localStorage.removeItem("agy.funErrGif"); } catch (e) {}
        refreshSelection(box);
      });
    });
    wireFilePicker("agy-fe-gif", "err_gif", "agy.funErrPreset", "agy.funErrGifName", "agy.funErrGif", "facepalm", function (v) { customErrGifDataUrl = v; });
    var eurl = box.querySelector("#agy-fe-url");
    eurl.value = get("agy.funErrGif", "");
    box.querySelector("#agy-fe-apply").addEventListener("click", function () {
      try { localStorage.setItem("agy.funErrGif", eurl.value.trim()); localStorage.removeItem("agy.funErrPreset"); } catch (e) {}
      refreshSelection(box);
    });
    box.querySelectorAll("[data-err-sound]").forEach(function (b) {
      b.addEventListener("click", function () {
        try { localStorage.setItem("agy.funErrSound", b.getAttribute("data-err-sound")); } catch (e) {}
        refreshSelection(box, false);
      });
    });
    wireFilePicker("agy-fe-sound", "err_sound", "agy.funErrSound", "agy.funErrSoundName", null, "terminated", function (v) { customErrSoundDataUrl = v; });
    var esurl = box.querySelector("#agy-fe-sound-url");
    esurl.value = get("agy.funErrSoundUrl", "");
    box.querySelector("#agy-fe-sound-apply").addEventListener("click", function () {
      var v = esurl.value.trim();
      try { localStorage.setItem("agy.funErrSoundUrl", v); if (v) localStorage.setItem("agy.funErrSound", "url"); } catch (e) {}
      refreshSelection(box, false);
    });
    box.querySelector("#agy-fe-test").addEventListener("click", function () {
      if (SAFE) return;
      lastShow = 0;
      show(true);
      playSound(true);
    });
    return box;
  }

  function refreshSelection(box, preload) {
    if (preload !== false) {
      try { loadGifDataUrl(gifSrc(false), function(){}); } catch(e) {}
      try { loadGifDataUrl(gifSrc(true), function(){}); } catch(e) {}
    }
    function syncGroup(selAttr, curVal, blocked) {
      box.querySelectorAll("[" + selAttr + "]").forEach(function (b) {
        var sel = !blocked && b.getAttribute(selAttr) === curVal;
        b.style.borderColor = sel ? "var(--primary,#4f7cff)" : "var(--border,#444)";
        b.style.boxShadow = sel ? "0 0 0 2px var(--primary,#4f7cff)" : "none";
      });
    }
    function syncBadge(prefix, isCustom, name) {
      var badge = box.querySelector("#" + prefix + "-badge");
      var pick = box.querySelector("#" + prefix + "-pick");
      if (!badge || !pick) return;
      badge.style.display = (isCustom && !!name) ? "inline-flex" : "none";
      var nm = box.querySelector("#" + prefix + "-name");
      if (nm) nm.textContent = name || "";
      pick.style.borderColor = (isCustom && !!name) ? "var(--primary,#4f7cff)" : "var(--border,#444)";
    }

    var curP = get("agy.funDonePreset", ""), curU = get("agy.funDoneGif", "");
    var curS = get("agy.funDoneSound", "app-done");
    syncGroup("data-preset", curP, !!curU);
    syncBadge("agy-fd-gif", curP === "custom", get("agy.funDoneGifName", ""));
    syncGroup("data-sound", curS, false);
    syncBadge("agy-fd-sound", curS === "custom", get("agy.funDoneSoundName", ""));

    var errP = get("agy.funErrPreset", "facepalm"), errU = get("agy.funErrGif", "");
    var errS = get("agy.funErrSound", "terminated");
    syncGroup("data-err-preset", errP, !!errU);
    syncBadge("agy-fe-gif", errP === "custom", get("agy.funErrGifName", ""));
    syncGroup("data-err-sound", errS, false);
    syncBadge("agy-fe-sound", errS === "custom", get("agy.funErrSoundName", ""));
  }

  window.__agyFunDoneMount = function (el) {
    if (!el) return;
    var existing = el.querySelector("#agy-fun-done-settings");
    if (existing) return;      // React 重新安装了同一主机 - 该块已经在里面
    el.style.cssText = "padding:4px 4px 24px;max-width:620px;box-sizing:border-box";
    var box = buildSettingsBox();
    refreshSelection(box, false);
    el.appendChild(box);
  };

  /* 检查设备的诊断：
       __agyFunDiag() - 当前状态和最后 20 个步骤；
       __agyFunFire() - 强制显示（如完成任务时）。 */
  try {
    window.__agyFunDiag = function () {
      return {
        enabled: get("agy.funDoneEnabled", "1") !== "0",
        inChat: get("agy.funDoneInChat", "1") !== "0",
        gif: gifSrc(),
        sound: soundSrc(),
        audioUnlocked: audioUnlocked,
        soundQueued: soundQueued,
        visible: isForeground(),
        armed: !!arm,
        seenBusy: arm ? !!arm.seenBusy : false,
        pending: pendingDone ? { ageMs: Date.now() - pendingDone.at } : null,
        log: (window.__agyFunDebug || []).slice(-20)
      };
    };
    window.__agyFunFire = function (opts) {
      lastShow = 0;
      scriptStart = 0;
      announce(convoId(), Object.assign({ force: true }, opts));
      return true;
    };
  } catch (e) {}

  // React's ref may run before this deferred script has loaded.
  // Mount on the dedicated Appearance host once it becomes available.
  function mountAppearanceSettings() {
    var host = document.querySelector(".agy-fun-done-host");
    if (!host) {
      var appearance = document.querySelector(".agy-brand-host");
      if (!appearance) return;
      host = document.createElement("div");
      host.className = "agy-fun-done-host";
      appearance.insertAdjacentElement("afterend", host);
    }
    window.__agyFunDoneMount(host);
  }

  mountAppearanceSettings();
  if (window.__agyDomBus) {
    window.__agyDomBus.onChildFrame(mountAppearanceSettings);
  } else {
    new MutationObserver(mountAppearanceSettings).observe(document.documentElement, {
      childList: true, subtree: true
    });
  }
})();
