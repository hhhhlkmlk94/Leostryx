/* Antigravity RU — Dictation Engine & Settings Module
 *
 * Implements:
 * 1. 7-state Dictation FSM (idle -> preparing -> recording -> processing -> ready / cancelled / error)
 * 2. Session ID & Chat ID isolation with late callback filtering
 * 3. Distinct Stop (commit) vs Cancel (purge) semantics
 * 4. Continuous dictation re-priming loop on silence tag "X" with 60ms debounce
 * 5. Lifecycle listeners (visibilitychange, pagehide, beforeunload, chat switch, destroy)
 * 6. Preserved Settings UI tab (__agyDictationMount, __agyDictationCfg)
 */

(function (root, factory) {
  var exp = factory();
  if (typeof module === "object" && typeof module.exports === "object") {
    module.exports = exp;
  }
  if (typeof root !== "undefined") {
    root.AgyDictation = exp.AgyDictation;
    root.DictationFSM = exp.DictationFSM;
    root.__agyDictationCfg = exp.__agyDictationCfg;
    root.__agyDictationMount = exp.__agyDictationMount;
  }
  if (typeof window !== "undefined") {
    window.AgyDictation = exp.AgyDictation;
    window.DictationFSM = exp.DictationFSM;
    window.__agyDictationCfg = exp.__agyDictationCfg;
    window.__agyDictationMount = exp.__agyDictationMount;
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  var KEY = "agy_dictation";

  // ---- Settings & LocalStorage Logic (Preserved) ----
  function T(ru, en) {
    var l;
    try { l = (document.documentElement.getAttribute("data-agy-language") || "zh").toLowerCase(); } catch (e) { l = "zh"; }
    return l.indexOf("en") === 0 ? en : ru;
  }

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) {
      return ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c];
    });
  }

  function defaults() {
    return { enabled: true, engine: "auto", lang: "auto" };
  }

  function loadCfg() {
    try {
      var o = typeof localStorage !== "undefined" ? JSON.parse(localStorage.getItem(KEY) || "{}") : {};
      var d = defaults();
      if (typeof window !== "undefined" && o.engine == null && window.AgyProviders && window.AgyProviders.load) {
        try {
          var old = JSON.parse(window.AgyProviders.load() || "{}");
          if (old.sttEngine === "system") d.engine = old.sttEngine;
        } catch (ignore) {}
      }
      for (var k in d) if (o[k] == null) o[k] = d[k];
      if (o.engine === "whisper") o.engine = "auto";
      if (!["auto", "parakeet", "gigaam", "system"].includes(o.engine)) o.engine = "auto";
      if (!["auto", "zh", "ru", "en"].includes(o.lang)) o.lang = "auto";
      return o;
    } catch (e) {
      return defaults();
    }
  }

  function saveCfg(cfg) {
    try {
      if (typeof localStorage !== "undefined") {
        localStorage.setItem(KEY, JSON.stringify(cfg));
      }
    } catch (e) {}
  }

  function modelStatus(key) {
    try {
      var v = window.AgyLocalStt?.modelStatus(key);
      if (v === true) return "ready";
      v = String(v || "unavailable").toLowerCase();
      /* Нативный мост может отдавать "installed"/"downloaded"/"ready:…":
       * раньше строгое === "ready" уводило auto в системный распознаватель,
       * который без явного языка давал латиницу («miau», «Gav gav»). */
      if (/^(ready|installed|downloaded|ok)(:|$)/.test(v)) return "ready";
      return v;
    } catch (_) { return "unavailable"; }
  }

  function formatDictatedText(text, prevText) {
    if (!text || typeof text !== "string") return "";
    var s = text.trim();
    if (!s) return "";

    var B = "(?<=^|[^\\p{L}\\p{N}_])";
    var E = "(?=$|[^\\p{L}\\p{N}_])";

    // 1. Spoken case commands (Russian & English)
    s = s.replace(new RegExp(B + "(?:首\s*字母大写|大写开头|大写字母)\s+([\p{L}\p{N}_-]+)" + E, "giu"), function (_, w) {
      return w.charAt(0).toUpperCase() + w.slice(1);
    });
    s = s.replace(new RegExp(B + "(?:小\s*写|小写字母|小写开头)\s+([\p{L}\p{N}_-]+)" + E, "giu"), function (_, w) {
      return w.toLowerCase();
    });
    s = s.replace(new RegExp(B + "(?:全\s*大写|全部大写|大写)\s+([\p{L}\p{N}_-]+)" + E, "giu"), function (_, w) {
      return w.toUpperCase();
    });
    s = s.replace(new RegExp(B + "(?:capital|capitalize)\\s+([\\p{L}\\p{N}_-]+)" + E, "giu"), function (_, w) {
      return w.charAt(0).toUpperCase() + w.slice(1);
    });
    s = s.replace(new RegExp(B + "lowercase\\s+([\\p{L}\\p{N}_-]+)" + E, "giu"), function (_, w) {
      return w.toLowerCase();
    });
    s = s.replace(new RegExp(B + "(?:all\\s+caps|uppercase)\\s+([\\p{L}\\p{N}_-]+)" + E, "giu"), function (_, w) {
      return w.toUpperCase();
    });

    // 2. Multi-word spoken punctuation
    s = s.replace(new RegExp(B + "(?:分号)" + E, "giu"), ";");
    s = s.replace(new RegExp(B + "(?:问号)" + E, "giu"), "?");
    s = s.replace(new RegExp(B + "(?:感叹号)" + E, "giu"), "!");
    s = s.replace(new RegExp(B + "(?:省略号|三点)" + E, "giu"), "...");
    s = s.replace(new RegExp(B + "(?:冒号)" + E, "giu"), ":");
    s = s.replace(new RegExp(B + "(?:换\s*行|新\s*行|新\s*段落|另起一行)" + E, "giu"), "\n");
    s = s.replace(new RegExp(B + "(?:左括号|打开括号|开启括号)" + E, "giu"), " (");
    s = s.replace(new RegExp(B + "(?:右括号|闭合括号|关闭括号)" + E, "giu"), ") ");
    s = s.replace(new RegExp(B + "(?:左引号|打开引号|开启引号)" + E, "giu"), " «");
    s = s.replace(new RegExp(B + "(?:左引号|打开引号|开启引号)" + E, "giu"), "» ");
    s = s.replace(new RegExp(B + "(?:破折号|连字符)" + E, "giu"), " — ");

    // Single-word Russian punctuation
    s = s.replace(new RegExp(B + "(?:句号)" + E, "giu"), ".");
    s = s.replace(new RegExp(B + "(?:逗号)" + E, "giu"), ",");

    // English punctuation
    s = s.replace(new RegExp(B + "semicolon" + E, "giu"), ";");
    s = s.replace(new RegExp(B + "colon" + E, "giu"), ":");
    s = s.replace(new RegExp(B + "question\\s+mark" + E, "giu"), "?");
    s = s.replace(new RegExp(B + "(?:exclamation\\s+mark|exclamation\\s+point)" + E, "giu"), "!");
    s = s.replace(new RegExp(B + "(?:ellipsis|dot\\s+dot\\s+dot)" + E, "giu"), "...");
    s = s.replace(new RegExp(B + "(?:new\\s+line|newline|new\\s+paragraph)" + E, "giu"), "\n");
    s = s.replace(new RegExp(B + "(?:open\\s+parenthesis|open\\s+paren)" + E, "giu"), " (");
    s = s.replace(new RegExp(B + "(?:close\\s+parenthesis|close\\s+paren)" + E, "giu"), ") ");
    s = s.replace(new RegExp(B + "(?:open\\s+quote|quote\\s+open)" + E, "giu"), ' "');
    s = s.replace(new RegExp(B + "(?:close\\s+quote|quote\\s+close)" + E, "giu"), '" ');
    s = s.replace(new RegExp(B + "(?:dash|hyphen)" + E, "giu"), " — ");
    s = s.replace(new RegExp(B + "(?:period|full\\s+stop)" + E, "giu"), ".");
    s = s.replace(new RegExp(B + "comma" + E, "giu"), ",");

    // Spacing normalization around punctuation
    s = s.replace(/\s+([.,!?:;»)])/g, "$1");
    s = s.replace(/([«(])\s+/g, "$1");
    s = s.replace(/([.,!?:;])([^\s0-9.,!?:;»)"'\n])/g, "$1 $2");
    s = s.replace(/\s*—\s*/g, " — ");
    s = s.replace(/[,;:]+([.!?])/g, "$1");
    s = s.replace(/\.{4,}/g, "...");
    s = s.replace(/[ \t]+/g, " ");
    s = s.replace(/[ \t]*\n[ \t]*/g, "\n");

    // Capitalization (большая буква)
    var needCapitalFirst = true;
    if (prevText && typeof prevText === "string") {
      var trimmedPrev = prevText.trim();
      if (trimmedPrev.length > 0) {
        var lastChar = trimmedPrev.slice(-1);
        if (lastChar !== "." && lastChar !== "!" && lastChar !== "?" && lastChar !== "\n") {
          needCapitalFirst = false;
        }
      }
    }
    if (needCapitalFirst && s.length > 0) {
      s = s.charAt(0).toUpperCase() + s.slice(1);
    }

    s = s.replace(/([.!?\n]\s*)([\p{L}])/gu, function (_, sep, ch) {
      return sep + ch.toUpperCase();
    });

    return s.trim();
  }

  function finishLocalSentence(text, lang) {
    const clean = text.trim();
    if (!clean || /[.!?…][»”"')\]]*$/.test(clean)) return clean;
    if (/(?:^|\s)(?:точк[ау]|запятая|запятую|вопросительный(?: знак)?|восклицательный(?: знак)?|многоточие|двоеточие|точка с запятой|тире|дефис|новая строка|новый абзац|period|full stop|comma|question mark|exclamation (?:mark|point)|ellipsis|semicolon|colon|dash|hyphen|new line|new paragraph)$/iu.test(clean)) return clean;

    const tail = clean.match(/[»”"')\]]+$/u)?.[0] || "";
    let body = clean.slice(0, clean.length - tail.length).replace(/[,;:]+$/u, "").trimEnd();
    if (!/[\p{L}\p{N}]/u.test(body)) return clean;

    const turn = lang?.startsWith("en")
      ? /^(?:who|what|when|where|why|how|which|are you|do you|can you|could you)(?:\s|$)/iu
      : /^(?:кто|что|когда|где|куда|откуда|почему|зачем|сколько|како[йея]|как (?:дела|ты|вы|настроить|это)|можно ли)(?:\s|$)/iu;
    if (!lang?.startsWith("en")) {
      body = body.replace(/((?:^|[.!?]\s+)(?:привет|здравствуйте|добрый день)(?:,\s*(?:привет|здравствуйте))?),\s+(?=как дела(?:\s|$))/iu, "$1. ");
    }
    const lastClause = body.split(/(?<=[.!?…])\s+/u).at(-1);
    const isQuestion = turn.test(lastClause.replace(/^[«“"'(]+/u, ""));
    const closingQuote = /^[»”"']/.test(tail);
    return closingQuote ? body + tail + (isQuestion ? "?" : ".") :
      body + (isQuestion ? "?" : ".") + tail;
  }

  // ---- 7-State Dictation FSM Class ----
  class DictationFSM {
    static STATES = ['idle', 'preparing', 'recording', 'processing', 'ready', 'cancelled', 'error'];
    static VALID_TRANSITIONS = {
      idle: ['preparing', 'error'],
      preparing: ['recording', 'cancelled', 'error'],
      recording: ['processing', 'cancelled', 'error'],
      processing: ['ready', 'cancelled', 'error'],
      ready: ['idle'],
      cancelled: ['idle'],
      error: ['idle']
    };

    constructor(options = {}) {
      this.options = options;
      this.sessionId = null;
      this.chatId = null;
      this.state = 'idle';
      this.startTime = 0;
      this.buffer = '';
      this.partialText = '';
      this.continuous = options.continuous !== false;
      this.engine = options.engine || 'system';
      this.lang = options.lang || null;
      this.history = [];
      this.onStateChange = options.onStateChange || null;
      this.onPartial = options.onPartial || null;
      this.onFinal = options.onFinal || null;
      this.onError = options.onError || null;
      this.pollTimer = null;
      this.reprimeTimer = null;
      this.curEng = null;
      this.sawEvent = false;
      this.destroyed = false;
      this._subscribers = [];
    }

    isRecording() {
      return this.state === 'recording' || this.state === 'preparing' || this.state === 'processing';
    }

    getStatus() {
      return this.getSession();
    }

    subscribe(listener) {
      if (typeof listener !== 'function') return function () {};
      if (!this._subscribers) this._subscribers = [];
      this._subscribers.push(listener);
      var self = this;
      return function () {
        if (!self._subscribers) return;
        var idx = self._subscribers.indexOf(listener);
        if (idx !== -1) self._subscribers.splice(idx, 1);
      };
    }

    transitionTo(nextState, detail = {}) {
      const allowed = DictationFSM.VALID_TRANSITIONS[this.state];
      if (!allowed || !allowed.includes(nextState)) {
        throw new Error(`Invalid state transition from ${this.state} to ${nextState}`);
      }

      const prevState = this.state;
      this.state = nextState;
      this.history.push({ from: prevState, to: nextState, timestamp: Date.now(), ...detail });

      if (this.onStateChange) {
        try { this.onStateChange(this.state, prevState, this.getSession()); } catch (e) {}
      }
      if (this._subscribers && this._subscribers.length) {
        var sess = this.getSession();
        var subs = this._subscribers.slice();
        for (var i = 0; i < subs.length; i++) {
          try { subs[i](this.state, prevState, sess); } catch (e) {}
        }
      }
    }

    startDictation({ chatId, continuous = true, onPartial, onFinal, onError, onStateChange, onReady, onLevel, engine, lang } = {}) {
      if (this.destroyed) throw new Error('Dictation manager is destroyed');
      if (this.state !== 'idle') {
        this.cancelDictation(this.sessionId);
      }

      this.sessionId = `session_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      this.chatId = chatId || 'default_chat';
      this.continuous = continuous;
      this.buffer = '';
      this.partialText = '';
      this.startTime = Date.now();
      this.sawEvent = false;

      this.onPartial = onPartial || null;
      this.onFinal = onFinal || null;
      this.onError = onError || null;
      this.onStateChange = onStateChange || null;

      this.onReady = onReady || null;
      this.onLevel = onLevel || null;
      this.startError = null;
      this.transitionTo('preparing');

      this.engine = engine || this._pickEngine();
      this.lang = lang || null;
      this.lang = this._getLang();

      const started = this._startHardware();
      if (!started) {
        this._cancelHardware();
        const err = new Error(this.startError || 'Failed to initialize speech recognition hardware');
        this.transitionTo('error', { error: err.message });
        if (this.onError) { try { this.onError(err, this.sessionId); } catch (e) {} }
        this.transitionTo('idle');
        return this.sessionId;
      }

      this.transitionTo('recording');
      this._startPolling();

      return this.sessionId;
    }

    stopDictation(sessionId) {
      if (this.destroyed) return Promise.reject(new Error('Destroyed'));
      if (this.sessionId && sessionId && this.sessionId !== sessionId) {
        return Promise.reject(new Error(`Session mismatch: active is ${this.sessionId}`));
      }
      if (this.state === 'idle') {
        return Promise.resolve('');
      }
      if (this.state === 'cancelled') {
        return Promise.reject(new Error('Session was cancelled'));
      }
      if (this.pendingStop) return this.pendingStop.promise;
      if (this.state === 'ready') return Promise.resolve(this.buffer || '');

      if (this.reprimeTimer) { clearTimeout(this.reprimeTimer); this.reprimeTimer = null; }
      if (this.state === 'preparing') this.transitionTo('recording');
      this.transitionTo('processing');

      const pending = { timer: null, resolve: null };
      pending.promise = new Promise(resolve => { pending.resolve = resolve; });
      this.pendingStop = pending;

      // Android SpeechRecognizer delivers its final result asynchronously after stop().
      pending.timer = setTimeout(() => {
        this._drainBridgeEvents();
        this._finishStop();
      }, this.curEng?.local ? 45000 : 3000);
      try {
        if (this.curEng?.stop) this.curEng.stop();
        else this._finishStop();
      } catch (_) {
        this._finishStop();
      }
      return pending.promise;
    }

    _finishStop() {
      const pending = this.pendingStop;
      if (!pending) return;
      this.pendingStop = null;
      clearTimeout(pending.timer);
      const local = !!this.curEng?.local;
      this._stopPolling();
      this._cancelHardware();

      const text = (this.buffer + ' ' + this.partialText).trim();
      const finalText = local ? finishLocalSentence(text, this.lang) : text;
      this.buffer = finalText;
      this.partialText = '';
      this.transitionTo('ready');
      if (this.onFinal) {
        try { this.onFinal(finalText, this.sessionId); } catch (_) {}
      }
      this.transitionTo('idle');
      pending.resolve(finalText);
    }

    cancelDictation(sessionId) {
      if (this.destroyed) return;
      if (this.sessionId && sessionId && this.sessionId !== sessionId) {
        return; // Ignore stale cancellation
      }
      if (this.state === 'idle') return;

      this._stopPolling();
      if (this.reprimeTimer) { clearTimeout(this.reprimeTimer); this.reprimeTimer = null; }
      this._cancelHardware();
      if (this.pendingStop) {
        const pending = this.pendingStop;
        this.pendingStop = null;
        clearTimeout(pending.timer);
        pending.resolve('');
      }

      this.buffer = '';
      this.partialText = '';

      if (this.state === 'preparing' || this.state === 'recording' || this.state === 'processing') {
        this.transitionTo('cancelled');
      }

      this.transitionTo('idle');
    }

    dispatchBridgeEvent(targetSessionId, targetChatId, eventTag, text = '') {
      if (this.destroyed) return;

      // Session ID & Chat ID Isolation Guards
      if (!targetSessionId || targetSessionId !== this.sessionId) {
        return; // Dropped: mismatch or stale session
      }
      if (!targetChatId || targetChatId !== this.chatId) {
        return; // Dropped: cross-chat isolation
      }

      if (eventTag === 'L') {
        if (this.state === 'recording' && this.onLevel) this.onLevel(Number(text), !!this.curEng?.local);
        return;
      }
      this.sawEvent = true;

      if (this.state === 'processing' && (eventTag === 'E' || eventTag === 'X')) {
        this._finishStop();
        return;
      }

      if (eventTag === 'E') {
        if (this.state === 'preparing' || this.state === 'recording' || this.state === 'processing') {
          this._stopPolling();
          if (this.reprimeTimer) { clearTimeout(this.reprimeTimer); this.reprimeTimer = null; }
          this._stopHardware();
          this.transitionTo('error', { error: text });
          if (this.onError) { try { this.onError(new Error(text), this.sessionId); } catch (e) {} }
          this.transitionTo('idle');
        }
        return;
      }

      if (this.state !== 'recording' && this.state !== 'processing') {
        return; // Guard against events in invalid states
      }

      if (eventTag === 'P') {
        this.partialText = text || '';
        if (this.onPartial) {
          try { this.onPartial(this.partialText, this.sessionId); } catch (e) {}
        }
      } else if (eventTag === 'F' || eventTag === 'S') {
        if (text && text.trim()) {
          const combined = (this.buffer ? this.buffer + ' ' : '') + text.trim();
          this.buffer = eventTag === 'S' ? finishLocalSentence(combined, this.lang) : combined;
        }
        this.partialText = '';
        if (this.onPartial) {
          try { this.onPartial('', this.sessionId); } catch (e) {}
        }
      } else if (eventTag === 'R' || eventTag === 'B') {
        this.partialText = '';
        if (this.state === 'recording' && this.onReady) this.onReady();
      } else if (eventTag === 'X') {
        if (this.continuous && !this.curEng?.local) {
          // Continuous Speech Auto-Repriming Loop
          if (this.partialText && this.partialText.trim()) {
            this.buffer = (this.buffer ? this.buffer + ' ' : '') + this.partialText.trim();
            this.partialText = '';
            if (this.onPartial) {
              try { this.onPartial('', this.sessionId); } catch (e) {}
            }
          }
          // Debounced re-prime (60ms) to prevent Android ERROR_RECOGNIZER_BUSY
          if (this.reprimeTimer) { clearTimeout(this.reprimeTimer); }
          const self = this;
          this.reprimeTimer = setTimeout(function () {
            if (self.state === 'recording') {
              self._reprimeHardware();
            }
          }, 60);
        } else {
          this.stopDictation(this.sessionId);
        }
      }
    }

    cleanupOnVisibilityChange(hidden) {
      var isHidden = typeof hidden === 'boolean'
        ? hidden
        : (typeof document !== 'undefined' ? document.visibilityState !== 'visible' : true);
      if (isHidden && (this.state === 'recording' || this.state === 'preparing' || this.state === 'processing')) {
        this.cancelDictation(this.sessionId);
      }
    }

    cleanupOnChatSwitch(newChatId) {
      if (this.chatId && newChatId !== this.chatId && this.state !== 'idle') {
        this.cancelDictation(this.sessionId);
      }
    }

    destroy() {
      this.cancelDictation(this.sessionId);
      this.destroyed = true;
      this.state = 'idle';
      this._subscribers = [];
    }

    getSession() {
      return {
        sessionId: this.sessionId,
        chatId: this.chatId,
        state: this.state,
        startTime: this.startTime,
        buffer: this.buffer,
        partialText: this.partialText,
        continuous: this.continuous,
        engine: this.engine
      };
    }

    // ---- Hardware & Engine Integration Internals ----
    _pickEngine() {
      if (this.options && this.options.engine) return this.options.engine;
      try {
        var cfg = loadCfg();
        if (cfg.engine === 'system') return 'system';
        if (cfg.engine === 'parakeet' || cfg.engine === 'gigaam') return cfg.engine;
      } catch (e) {}
      return 'auto';
    }

    _getLang() {
      try {
        var cfg = loadCfg();
        if (cfg.lang === 'zh') return 'zh-CN';
        if (cfg.lang === 'ru') return 'ru-RU';
        if (cfg.lang === 'en') return 'en-US';
        /* auto: язык интерфейса — тот же источник истины, что у перевода.
         * Явный lang от вызывающего НЕ перебивает настройку: ядро могло
         * передать en-US, и русская речь уходила в английскую модель. */
        var ui = '';
        try { ui = (window.__agyI18n && window.__agyI18n.getLanguage()) || ''; } catch (e) {}
        if (!ui && typeof document !== 'undefined') {
          ui = document.documentElement.getAttribute('data-agy-language') || '';
        }
        if (!ui) ui = (window.__APP_CONFIG__ && window.__APP_CONFIG__.locale) || '';
        if (!ui && typeof navigator !== 'undefined') ui = navigator.language || '';
        return /^en(?:-|$)/i.test(String(ui)) ? 'en-US' : 'zh-CN';
      } catch (e) {
        return 'zh-CN';
      }
    }

    _startHardware() {
      if (this.options && this.options.simulateFailure) return false;
      if (typeof window === 'undefined') return true;

      const bridge = window.AgyLocalStt;
      const preferred = this.lang?.startsWith("zh") ? "system" : (this.lang?.startsWith("en") ? "parakeet" : "system");
      /* Язык важнее явного выбора движка: Parakeet — только английский,
       * GigaAM — только русский. Если в настройках остался parakeet, а
       * язык русский, русская речь НЕ идёт в английскую модель (это и
       * давало «miau»/«Gav gav»): берём gigaam, если скачан, иначе
       * системный распознаватель с явным ru-RU. Симметрично для en. */
      let selected;
      if (this.engine === "auto" || this.engine === preferred) {
        selected = modelStatus(preferred) === "ready" ? preferred : "system";
        if (this.engine === preferred && selected === "system") {
          this.startError = "ERR_MODEL_MISSING";
          return false;
        }
      } else if (this.engine === "system") {
        selected = "system";
      } else {
        selected = modelStatus(preferred) === "ready" ? preferred : "system";
      }
      try {
        window.__agyDictationLastRoute = {
          lang: this.lang, engineSetting: this.engine, preferred: preferred,
          selected: selected,
          gigaam: modelStatus("gigaam"), parakeet: modelStatus("parakeet")
        };
      } catch (e) {}
      let eng = window.AgySTT;
      if (selected !== "system") {
        if (modelStatus(selected) !== "ready") {
          this.startError = "ERR_MODEL_MISSING";
          return false;
        }
        eng = {
          local: true,
          start: () => bridge.start(selected, this.lang?.startsWith("zh") ? "zh-CN" : (selected === "parakeet" ? "en-US" : "ru-RU")),
          stop: () => bridge.stop(),
          cancel: () => bridge.cancel(),
          pollStt: () => bridge.pollStt(),
          level: () => bridge.level()
        };
      }
      if (!eng) {
        this.startError = "ERR_STT_UNAVAILABLE";
        return false;
      }

      this.curEng = eng;
      try {
        var r = eng.start(this.lang || this._getLang());
        if (typeof r === 'string' && r.indexOf('ERR') === 0) {
          this.startError = r;
          return false;
        }
        return true;
      } catch (e) {
        return false;
      }
    }

    _reprimeHardware() {
      if (typeof window === 'undefined' || !this.curEng) return;
      try {
        if (this.curEng.ensurePermission) this.curEng.ensurePermission();
        if (this.curEng.start) {
          var result = this.curEng.start(this.lang || this._getLang());
          if (typeof result === "string" && result.indexOf("ERR") === 0) this.dispatchBridgeEvent(this.sessionId, this.chatId, "E", result);
        }
      } catch (e) {}
    }

    _stopHardware() {
      if (this.curEng) {
        try {
          if (this.curEng.pollStt) {
            var e = this.curEng.pollStt();
            if (e) {
              var tag = e.charAt(0);
              var t = e.length > 2 ? e.slice(2) : '';
              if (tag === 'F' && t) {
                this.buffer = (this.buffer ? this.buffer + ' ' : '') + t.trim();
              } else if (tag === 'P' && t) {
                this.partialText = t;
              }
            }
          }
        } catch (err) {}
        this._cancelHardware();
      }
    }

    _cancelHardware() {
      if (this.curEng) {
        try {
          if (this.curEng.cancel) this.curEng.cancel();
          else if (this.curEng.stop) this.curEng.stop();
        } catch (e) {}
        this.curEng = null;
      }
    }

    _drainBridgeEvents() {
      const engine = this.curEng;
      const session = this.sessionId;
      for (let i = 0; engine && this.curEng === engine && this.sessionId === session && i < 32; i++) {
        let event;
        try { event = engine.pollStt(); } catch (_) { break; }
        if (!event) break;
        this.dispatchBridgeEvent(session, this.chatId, event.charAt(0), event.length > 2 ? event.slice(2) : '');
      }
    }

    _startPolling() {
      if (this.pollTimer || typeof window === 'undefined' || !this.curEng) return;
      this.pollTimer = setInterval(() => {
        if (this.state === 'recording' || this.state === 'processing') {
          if (this.state === 'recording' && this.curEng?.local && this.onLevel) {
            this.onLevel(this.curEng.level(), true);
          }
          this._drainBridgeEvents();
        }
      }, 100);
    }

    _stopPolling() {
      if (this.pollTimer) {
        clearInterval(this.pollTimer);
        this.pollTimer = null;
      }
    }

  }

  // Global Singleton Instance
  var agyDictationInstance = new DictationFSM();

  // Attach Lifecycle Listeners in browser environment
  if (typeof document !== 'undefined' && typeof window !== 'undefined') {
    document.addEventListener('visibilitychange', function () {
      agyDictationInstance.cleanupOnVisibilityChange(document.visibilityState !== 'visible');
    });
    window.addEventListener('pagehide', function () {
      agyDictationInstance.cleanupOnVisibilityChange(true);
    });
    window.addEventListener('beforeunload', function () {
      agyDictationInstance.cleanupOnVisibilityChange(true);
    });
  }

  // ---- Settings Tab Mount (Preserved) ----
  function radioRow(name, value, cur, label, hint) {
    return '<label class="agy-dc-opt' + (cur === value ? " on" : "") + '">' +
      '<input type="radio" name="' + name + '" data-set="' + name + '" value="' + value + '"' + (cur === value ? " checked" : "") + ">" +
      '<span class="agy-dc-optmain"><b>' + esc(label) + "</b>" + (hint ? '<span class="agy-dc-opthint">' + esc(hint) + "</span>" : "") + "</span></label>";
  }

  function downloadRow(key, label) {
    return '<div class="agy-dc-opt"><span class="agy-dc-optmain"><b>' + esc(label) +
      '</b><span class="agy-dc-opthint" data-model-status="' + key + '"></span></span>' +
      '<button type="button" class="agy-dc-download" data-download-model="' + key + '"></button></div>';
  }

  function refreshDownloads(host) {
    let downloading = false;
    for (const key of ["parakeet", "gigaam"]) {
      const action = host.querySelector('[data-download-model="' + key + '"]');
      const status = host.querySelector('[data-model-status="' + key + '"]');
      if (!action || !status) continue;
      const value = modelStatus(key);
      const progress = /^downloading:(\d+)$/.exec(value);
      downloading ||= !!progress;
      action.disabled = !!progress || value === "ready" || value === "unavailable";
      action.textContent = value === "ready" ? T("已下载", "Installed") :
        progress ? progress[1] + "%" : value === "error" ? T("再试一次", "Retry") : T("下载", "Download");
      status.textContent = value === "ready" ? T("准备离线工作", "Ready to use offline") :
        progress ? T("加载中", "Downloading") :
        value === "error" ? T("上传失败", "Download failed") :
        value === "unavailable" ? T("模块不可用", "Engine unavailable") : "";
    }
    if (downloading && host.isConnected && !host.agyDownloadTimer) {
      host.agyDownloadTimer = setTimeout(() => {
        host.agyDownloadTimer = null;
        refreshDownloads(host);
      }, 500);
    }
  }

  function render(host) {
    var c = loadCfg();
    var h = '<div class="agy-dictation">' +
      '<div class="agy-dc-title">' + esc(T("语音识别", "Speech recognition")) + "</div>" +
      '<div class="agy-dc-sub">' + esc(T(
        "聊天中的语音输入。对于服务商模型，它可以在设备上进行本地识别，无需密钥。",
        "In-chat voice input. For provider models it recognises locally on-device, no API key.")) + "</div>";

    // Enable
    h += '<label class="agy-dc-master"><span>' + esc(T("启用语音输入", "Enable voice input")) + "</span>" +
      '<input type="checkbox" data-set="enabled"' + (c.enabled ? " checked" : "") + "></label>";

    // Engine
    h += '<div class="agy-dc-group"><div class="agy-dc-gtitle">' + esc(T("识别引擎", "Recognition engine")) + "</div>";
    h += radioRow("engine", "auto", c.engine, T("自动", "Auto"),
      T("现成的离线模型或Android语音", "Installed offline model or Android Speech"));
    h += radioRow("engine", "parakeet", c.engine, "Parakeet 110M INT8",
      T("带标点的英语，离线", "English with punctuation, offline"));
    h += radioRow("engine", "gigaam", c.engine, "GigaAM v3 E2E INT8",
      T("带标点符号的俄语，离线", "Russian with punctuation, offline"));
    h += radioRow("engine", "system", c.engine, "Android Speech",
      T("系统解析器", "System recognizer"));
    h += "</div>";

    h += '<div class="agy-dc-group"><div class="agy-dc-gtitle">' + esc(T("下载模型", "Download models")) + '</div>';
    h += downloadRow("parakeet", "Parakeet · 104 MB");
    h += downloadRow("gigaam", "GigaAM · 320 MB");
    h += '<div class="agy-dc-note">' + esc(T("仅在下载时需要互联网。不需要 API 密钥。",
      "Internet is only required for the download. No API keys needed.")) + '</div></div>';

    // Language
    h += '<div class="agy-dc-group"><div class="agy-dc-gtitle">' + esc(T("语言", "Language")) + "</div>";
    h += radioRow("lang", "auto", c.lang, T("跟随界面语言", "Follow interface language"), "");
    h += radioRow("lang", "zh", c.lang, T("中文", "Chinese"), "");
    h += radioRow("lang", "ru", c.lang, T("俄语", "Russian"), "");
    h += radioRow("lang", "en", c.lang, T("英语", "English"), "");
    h += "</div>";

    h += '<div class="agy-dc-note">' + esc(T(
      "在标准模式（非服务商）下，听写通过内核，不受这些设置的约束。",
      "In standard mode (non-provider) dictation goes through the core and ignores these settings.")) + "</div>";
    h += "</div>";
    host.innerHTML = h;
    refreshDownloads(host);
  }

  function onChange(host, e) {
    var el = e.target;
    if (!el || !el.getAttribute) return;
    var k = el.getAttribute("data-set");
    if (!k) return;
    var c = loadCfg();
    if (k === "enabled") c.enabled = el.checked;
    else c[k] = el.value;
    saveCfg(c);
    render(host);
    try {
      if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent("agy-dictation-changed", { detail: c }));
      }
    } catch (e2) {}
  }

  var agyDictationMount = function (host) {
    if (!host) return;
    if (host.__agyMounted) { render(host); return; }
    host.__agyMounted = true;
    render(host);
    host.addEventListener("change", function (e) { onChange(host, e); });
    host.addEventListener("click", function (e) {
      const button = e.target.closest?.("[data-download-model]");
      if (!button || button.disabled) return;
      window.AgyLocalStt?.downloadModel(button.getAttribute("data-download-model"));
      refreshDownloads(host);
    });
  };

  DictationFSM.formatText = formatDictatedText;
  DictationFSM.prototype.formatText = formatDictatedText;
  agyDictationInstance.formatText = formatDictatedText;
  if (typeof window !== "undefined") {
    window.__agyFormatDictation = formatDictatedText;
  }

  return {
    DictationFSM: DictationFSM,
    AgyDictation: agyDictationInstance,
    formatDictatedText: formatDictatedText,
    __agyDictationCfg: loadCfg,
    __agyDictationMount: agyDictationMount,
    default: {
      DictationFSM: DictationFSM,
      AgyDictation: agyDictationInstance,
      formatDictatedText: formatDictatedText,
      __agyDictationCfg: loadCfg,
      __agyDictationMount: agyDictationMount
    }
  };
});
