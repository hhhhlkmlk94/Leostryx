/* Antigravity RU — Settings › MCP Servers.
 * Complete MCP management: full server catalog, marketplace categories,
 * search filter, custom server modal, components installer, and integration
 * with custom providers (OpenAI / Claude / DeepSeek).
 */
(function () {
  "use strict";
  if (window.__agyMcpReady) return;
  window.__agyMcpReady = true;

  function ru() {
    try { return window.__agyI18n ? window.__agyI18n.getLanguage() === "zh" : true; }
    catch (e) { return true; }
  }
  function T(r, e) { return ru() ? r : e; }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c];
    });
  }

  var host = null, root = null;
  var activeTab = "servers"; // "servers" | "utcp" | "components"
  var activeCategory = "all";

  /* Теги каталога MCP пишутся по-русски; для английского интерфейса
     переводим их на лету. Ключ не найден — тег остаётся как есть
     (латинские теги reasoning/local/memory/... уже английские). */
  var TAG_EN = {
    "思维": "thinking",
    "规划": "planning",
    "逻辑": "logic",
    "记忆": "memory",
    "知识图谱": "knowledge graph",
    "语境": "context",
    "文件": "files",
    "贮存": "storage",
    "磁盘": "disk",
    "测试": "testing",
    "提示": "prompts",
    "工具": "tools",
    "搜索": "search",
    "网络": "web",
    "神经搜索": "neural search",
    "文档": "documentation",
    "图书馆": "libraries",
    "框架": "frameworks",
    "存储库": "repositories",
    "提交": "commits",
    "云": "cloud",
    "中文": "russian",
    "文档": "documents"
  };
  function tagText(t) { return ru() ? t : (TAG_EN[t] || t); }
  var searchQuery = "";
  var showAddModal = false;
  var showAddUtcpModal = false;
  var job = null;
  var logText = "";
  var pollTimer = 0;

  // UTCP State
  var utcpManuals = {};
  var utcpTestResults = {};

  // Components status
  var comps = {
    leostryx_memory: { label: "Leostryx Memory (SQLite FTS5)", desc: T("内置离线记忆服务器，带俄语词干分析（Node SQLite）", "Built-in offline project memory with Russian stemming (Node SQLite)"), ok: false, val: "" },
    leostryx_docs: { label: "Local Docs Engine (anymd WASM)", desc: T("离线 PDF/DOCX/PPTX/XLSX/HTML 引擎（~3.4 MB，SHA-256 校验）", "Offline PDF/DOCX/PPTX/XLSX/HTML engine (~3.4 MB, SHA-256 verified)"), ok: false, val: "" },
    sequential: { label: "Sequential Thinking", desc: "@modelcontextprotocol/server-sequential-thinking", ok: false, val: "" },
    memory: { label: "Memory Graph", desc: "@modelcontextprotocol/server-memory", ok: false, val: "" },
    filesystem: { label: "Filesystem Access", desc: "@modelcontextprotocol/server-filesystem", ok: false, val: "" },
    everything: { label: "Everything Reference", desc: "@modelcontextprotocol/server-everything", ok: false, val: "" },
    exa: { label: "Exa AI Search", desc: "exa-mcp-server", ok: false, val: "" },
    context7: { label: "Context7 Docs", desc: "@upstash/context7-mcp", ok: false, val: "" },
    brave: { label: "Brave Search", desc: "@modelcontextprotocol/server-brave-search", ok: false, val: "" },
    remote: { label: "MCP Remote Proxy (Stitch)", desc: T("mcp-remote（用于 HTTP/SSE 服务器）", "mcp-remote (for HTTP/SSE servers)"), ok: false, val: "" },
    github: { label: "GitHub MCP Server", desc: "@modelcontextprotocol/server-github", ok: false, val: "" },
    utcp_bridge: { label: "UTCP-MCP Bridge", desc: T("@utcp/mcp-bridge（UTCP 到 MCP 转换桥）", "@utcp/mcp-bridge (UTCP to MCP translation bridge)"), ok: false, val: "" },
    utcp_sdk: { label: "UTCP Core SDK", desc: "@utcp/sdk (Universal Tool Calling Protocol)", ok: false, val: "" },
    utcp_http: { label: "UTCP HTTP & OpenAPI", desc: T("@utcp/http（HTTP 客户端和 OpenAPI 3.0 解析器）", "@utcp/http (HTTP client and OpenAPI 3.0 parser)"), ok: false, val: "" },
    utcp_file: { label: "UTCP Local Files", desc: T("@utcp/file（本地 JSON/YAML 手册的驱动程序）", "@utcp/file (driver for local JSON/YAML manuals)"), ok: false, val: "" },
  };

  // Ready-to-use UTCP Presets
  var utcpPresets = [
    {
      name: "open-meteo",
      title: "Open-Meteo Weather API",
      desc: T("无需 API 密钥即可通过世界各地的坐标获得准确的天气预报和当前温度。",
              "Accurate weather forecast and current temperature by coordinates worldwide without API key."),
      source: "/data/user/0/com.agyru.t2/files/.gemini/config/utcp_manuals/open-meteo.json",
      tools: ["get_weather"]
    },
    {
      name: "ip-lookup",
      title: "IP Geolocation API",
      desc: T("通过任何 IP 地址确定国家、城市、坐标和互联网服务商。",
              "Detect country, city, coordinates and ISP for any IP address."),
      source: "/data/user/0/com.agyru.t2/files/.gemini/config/utcp_manuals/ip-lookup.json",
      tools: ["lookup_ip"]
    },
    {
      name: "rest-countries",
      title: "REST Countries Global API",
      desc: T("世界各国的百科全书数据（首都、货币、人口、边界、语言）。",
              "Comprehensive data on world countries (capitals, currencies, population, languages)."),
      source: "/data/user/0/com.agyru.t2/files/.gemini/config/utcp_manuals/rest-countries.json",
      tools: ["get_country"]
    },
    {
      name: "coingecko",
      title: "CoinGecko Crypto API",
      desc: T("以美元、欧元、卢布表示的当前加密货币汇率（BTC、ETH、TON、SOL）以及 24 小时动态。",
              "Live cryptocurrency prices (BTC, ETH, TON, SOL) in USD/EUR/RUB and 24h change."),
      source: "/data/user/0/com.agyru.t2/files/.gemini/config/utcp_manuals/coingecko.json",
      tools: ["get_crypto_price"]
    }
  ];

  // Helper links for obtaining API keys & tokens
  var KEY_LINKS = {
    "EXA_API_KEY": { url: "https://dashboard.exa.ai/api-keys", label: "dashboard.exa.ai" },
    "GITHUB_PERSONAL_ACCESS_TOKEN": { url: "https://github.com/settings/tokens", label: "github.com/settings/tokens" },
    "X-Goog-Api-Key": { url: "https://stitch.withgoogle.com/", label: "stitch.withgoogle.com" },
    "BRAVE_API_KEY": { url: "https://api.search.brave.com/app/keys", label: "api.search.brave.com" },
    "OPENAI_API_KEY": { url: "https://platform.openai.com/api-keys", label: "platform.openai.com" },
    "ANTHROPIC_API_KEY": { url: "https://console.anthropic.com/settings/keys", label: "console.anthropic.com" },
    "DEEPSEEK_API_KEY": { url: "https://platform.deepseek.com/api_keys", label: "platform.deepseek.com" },
    "GROQ_API_KEY": { url: "https://console.groq.com/keys", label: "console.groq.com" }
  };

  // Full Catalog of MCP Servers
  var catalog = [
    {
      name: "leostryx-memory",
      title: T("本地记忆（SQLite FTS5）", "Local Memory (SQLite FTS5)"),
      category: "reasoning",
      tags: ["记忆", "sqlite", "fts5", "中文", "local", "offline"],
      desc: T("带俄语搜索（Snowball）、决策历史与同义词的离线项目记忆。完全本地运行，无需云端和 API 密钥。",
              "Offline project memory with Russian stemming (Snowball), decision history and synonyms. Runs locally with no cloud or API keys."),
      isBuiltin: true,
      comp: "leostryx_memory",
      keys: { MEMORY_PROJECT: "default", MEMORY_WRITES: "0" }
    },
    {
      name: "leostryx-docs",
      title: T("本地文档（anymd WASM）", "Local Docs (anymd WASM)"),
      category: "files",
      tags: ["文档", "pdf", "docx", "xlsx", "anymd", "offline"],
      desc: T("通过 anymd WASM 沙箱离线读取 PDF、DOCX、PPTX、XLSX、HTML 和 CSV 并转为 Markdown，带页码引用（#page=N）。",
              "Offline reader for PDF, DOCX, PPTX, XLSX, HTML and CSV to Markdown with page citations (#page=N) in anymd WASM sandbox."),
      isBuiltin: true,
      comp: "leostryx_docs",
      keys: {}
    },
    {
      name: "sequential-thinking",
      title: "Sequential Thinking",
      category: "reasoning",
      tags: ["思维", "规划", "逻辑", "reasoning", "local"],
      desc: T("本地服务器用于对复杂问题进行深入的逐步逻辑推理、分解和规划。",
              "Deep sequential reasoning, decomposition and planning server."),
      isBuiltin: true,
      comp: "sequential",
      keys: {}
    },
    {
      name: "memory",
      title: "Memory Graph",
      category: "reasoning",
      tags: ["记忆", "知识图谱", "语境", "memory", "graph"],
      desc: T("用于长期存储事实、实体和会话之间的连接的知识图。",
              "Knowledge graph for long-term memory, entities and relations across sessions."),
      isBuiltin: true,
      comp: "memory",
      keys: {}
    },
    {
      name: "filesystem",
      title: "Filesystem Access",
      category: "files",
      tags: ["文件", "贮存", "磁盘", "filesystem", "storage"],
      desc: T("安全访问读取、分析和修改设备上的文件 (/storage/emulated/0)。",
              "Safe filesystem access to read, inspect and modify files in storage (/storage/emulated/0)."),
      isBuiltin: true,
      comp: "filesystem",
      keys: {}
    },
    {
      name: "everything",
      title: "Everything Reference",
      category: "dev",
      tags: ["测试", "提示", "工具", "everything", "tools"],
      desc: T("参考测试 MCP 服务器以及所有类型的资源、提示和协议工具。",
              "Reference MCP server showcasing tools, prompts, resources and roots."),
      isBuiltin: true,
      comp: "everything",
      keys: {}
    },
    {
      name: "exa",
      title: "Exa AI Search",
      category: "search",
      tags: ["搜索", "网络", "ai", "神经搜索", "search"],
      desc: T("智能网页搜索，实时从互联网上收集相关信息。",
              "Neural web search and real-time information gathering from the web."),
      isBuiltin: true,
      comp: "exa",
      keys: { EXA_API_KEY: "" }
    },
    {
      name: "brave-search",
      title: "Brave Search",
      category: "search",
      tags: ["brave", "搜索", "网络", "search"],
      desc: T("通过官方 Brave Search API 进行全球网络搜索和本地查询。",
              "Global web search and local queries via the official Brave Search API."),
      isBuiltin: true,
      comp: "brave",
      keys: { BRAVE_API_KEY: "" }
    },
    {
      name: "context7",
      title: "Context7 Docs",
      category: "dev",
      tags: ["文档", "图书馆", "框架", "docs", "upstash"],
      desc: T("即时搜索库、框架和API的最新官方文档。",
              "Instant lookup of up-to-date documentation for libraries, frameworks and APIs."),
      isBuiltin: true,
      comp: "context7",
      keys: {}
    },
    {
      name: "microsoft-learn",
      title: "Microsoft Learn MCP",
      category: "dev",
      tags: ["microsoft", "learn", "documentation", "文档"],
      desc: T("搜索微软官方文档。", "Search official Microsoft documentation."),
      isBuiltin: true,
      comp: "remote",
      keys: {}
    },
    {
      name: "github-mcp-server",
      title: "GitHub MCP",
      category: "dev",
      tags: ["github", "git", "存储库", "pr", "提交"],
      desc: T("与 GitHub 完全集成：代码搜索、存储库管理、PR、分支和问题。",
              "Full GitHub integration: code search, repo management, PRs, branches and issues."),
      isBuiltin: true,
      comp: "github",
      keys: { GITHUB_PERSONAL_ACCESS_TOKEN: "" }
    },
    {
      name: "StitchMCP",
      title: "Google Stitch MCP",
      category: "cloud",
      tags: ["google", "stitch", "cloud", "云"],
      desc: T("通过 Google Cloud Proxy 远程访问 Stitch API 云工具。",
              "Remote access to Stitch API tools via Google Cloud Proxy."),
      isBuiltin: true,
      comp: "remote",
      keys: { "X-Goog-Api-Key": "" }
    },
  ];

  catalog.push({
    name: "instabox", title: "InstaBox", category: "cloud",
    tags: ["android", "cloud", "云", "机器"],
    desc: T("InstaBox 远程机器的官方 MCP。需要 API 密钥；命令在所选机器上执行。", "Official MCP for remote InstaBox machines. Requires an API key."),
    isBuiltin: true, comp: "remote", keys: { INSTABOX_API_KEY: "" }
  });

  // Active state dictionary populated from config
  var activeServers = {};

  // Initialize activeServers with catalog defaults
  catalog.forEach(function (c) {
    activeServers[c.name] = {
      name: c.name,
      title: c.title,
      category: c.category,
      tags: c.tags,
      desc: c.desc,
      comp: c.comp,
      isBuiltin: c.isBuiltin,
      enabled: false,
      keys: Object.assign({}, c.keys)
    };
  });

  // Provider tools integration
  function isProviderToolsEnabled() {
    try {
      var raw = window.AgyProviders && typeof window.AgyProviders.load === "function"
        ? window.AgyProviders.load() : window.localStorage.getItem("agyProviders");
      if (!raw) return true;
      var data = JSON.parse(raw);
      var conns = data.connections || [];
      for (var i = 0; i < conns.length; i++) {
        var meta = conns[i].modelMeta || {};
        for (var m in meta) {
          if (meta[m] && meta[m].tools === false) return false;
        }
      }
      return true;
    } catch (e) {
      return true;
    }
  }

  function toggleProviderTools(enable) {
    try {
      var raw = window.AgyProviders && typeof window.AgyProviders.load === "function"
        ? window.AgyProviders.load() : window.localStorage.getItem("agyProviders");
      if (!raw) return;
      var data = JSON.parse(raw);
      var conns = data.connections || [];
      conns.forEach(function (c) {
        c.modelMeta = c.modelMeta || {};
        (c.selected || []).forEach(function (m) {
          c.modelMeta[m] = c.modelMeta[m] || {};
          c.modelMeta[m].tools = enable;
        });
      });
      var s = JSON.stringify(data);
      window.localStorage.setItem("agyProviders", s);
      if (window.AgyProviders && typeof window.AgyProviders.save === "function") {
        window.AgyProviders.save(s);
      }
    } catch (e) {}
  }

  function syncAllProviderTools() {
    toggleProviderTools(true);
    var message = T("MCP 工具已成功为所有自定义服务商模型启用！",
                    "MCP tools enabled for all custom provider models!");
    if (window.__agyAlert) window.__agyAlert(message, null, null, true);
    else alert(message);
  }

  function onServerAdded(result) {
    refreshStatus();
    if (result && String(result.rc) === "0") {
      window.__agyAlert(T("服务器已添加。", "Server added."));
    }
  }

  /* ------------------------------------------------------------ Native bridge */
  function runOp(cmd, arg, done) {
    var b = window.AgyTools;
    if (!b || typeof b.start !== "function") {
      logText += "\n[Error] Native AgyTools bridge not available.";
      renderLog();
      if (done) done(null);
      return;
    }
    var fullArg = arg ? (cmd + " " + arg) : cmd;
    var id;
    try {
      id = b.start("mcp", fullArg);
    } catch (e) {
      logText += "\n[Error] Failed to start job: " + e;
      renderLog();
      if (done) done(null);
      return;
    }
    if (!id || /^ERR/.test(String(id))) {
      logText += "\n[Error] Bridge error: " + id;
      renderLog();
      if (done) done(null);
      return;
    }
    job = { id: id, cmd: cmd, arg: arg };
    render();

    clearTimeout(pollTimer);
    (function poll() {
      var r = {};
      try { r = JSON.parse(b.read(id) || "{}"); } catch (e) {}
      if (r.log && cmd !== "status") {
        logText = r.log;
        renderLog();
      }
      if (r.rc !== undefined && r.rc !== "") {
        job = null;
        parseLog(r.log || "");
        if (done) done(r);
        render();
        return;
      }
      pollTimer = setTimeout(poll, 500);
    })();
  }

  function parseLog(txt) {
    if (!txt) return;
    txt.split("\n").forEach(function (line) {
      var m;
      if ((m = /^@@mcp_comp (\S+) (ok|-) ?(.*)$/.exec(line))) {
        if (comps[m[1]]) {
          comps[m[1]].ok = (m[2] === "ok");
          comps[m[1]].val = m[3] || "";
        }
      } else if ((m = /^@@mcp_srv (\S+) (0|1) ?(.*)$/.exec(line))) {
        var sName = m[1];
        if (!activeServers[sName]) {
          activeServers[sName] = {
            name: sName,
            title: sName,
            category: "dev",
            tags: ["custom", "mcp"],
            desc: T("自定义 MCP 服务器", "Custom MCP Server"),
            isBuiltin: false,
            enabled: false,
            keys: {}
          };
        }
        activeServers[sName].enabled = (m[2] !== "1"); // 1 = disabled
        if (m[3]) {
          m[3].split(",").forEach(function (pair) {
            var eq = pair.indexOf("=");
            if (eq > 0) {
              var k = pair.slice(0, eq), v = pair.slice(eq + 1);
              activeServers[sName].keys[k] = v;
            }
          });
        }
      } else if ((m = /^@@utcp_srv (\S+) (\S+) (\S+) (0|1) ?(.*)$/.exec(line))) {
        var uName = m[1];
        utcpManuals[uName] = {
          name: uName,
          type: m[2],
          source: m[3],
          disabled: (m[4] === "1"),
          tools: m[5] || ""
        };
      } else if ((m = /^@@utcp_test_ok (\S+) (.*)$/.exec(line))) {
        utcpTestResults[m[1]] = { ok: true, text: m[2] };
      } else if ((m = /^@@utcp_test_fail (\S+) (.*)$/.exec(line))) {
        utcpTestResults[m[1]] = { ok: false, text: m[2] };
      }
    });
  }

  function refreshStatus(done) {
    runOp("status", "", done);
  }

  /* ------------------------------------------------------------ Render */
  function renderLog() {
    if (!root) return;
    var el = root.querySelector(".agy-mcp-log");
    if (el) {
      el.textContent = logText || T("执行日志为空。", "Execution log is empty.");
      el.scrollTop = el.scrollHeight;
    }
  }

  function getFilteredServers() {
    var list = [];
    var q = searchQuery.toLowerCase().trim();

    for (var sName in activeServers) {
      var s = activeServers[sName];
      if (activeCategory !== "all" && s.category !== activeCategory) {
        continue;
      }
      if (q) {
        var match = s.title.toLowerCase().indexOf(q) >= 0 ||
                    s.name.toLowerCase().indexOf(q) >= 0 ||
                    s.desc.toLowerCase().indexOf(q) >= 0;
        if (!match && s.tags) {
          match = s.tags.some(function (t) {
            return t.toLowerCase().indexOf(q) >= 0 || tagText(t).toLowerCase().indexOf(q) >= 0;
          });
        }
        if (!match) continue;
      }
      list.push(s);
    }
    return list;
  }

  function render() {
    if (!root) return;
    var provTools = isProviderToolsEnabled();
    var isBusy = !!job;

    var html = '';

    // Header
    html += '<div class="agy-mcp-header">';
    html += '  <div class="agy-mcp-title">' + esc(T("MCP 目录和服务器", "MCP Catalog & Servers")) + '</div>';
    html += '  <div class="agy-mcp-sub">' + esc(T("模型上下文协议生态系统管理：服务器目录、环境安装以及工具到自定义服务商的端到端传输。", "Model Context Protocol marketplace: server catalog, runtime components installer, and seamless tool forwarding to custom providers.")) + '</div>';
    html += '</div>';

    // Provider integration callout
    html += '<div class="agy-mcp-banner">';
    html += '  <div class="agy-mcp-banner-info">';
    html += '    <div class="agy-mcp-banner-title">' + esc(T("与定制服务商集成", "Custom Providers Integration")) + '</div>';
    html += '    <div class="agy-mcp-banner-desc">' + esc(T("将所有活动的 MCP 工具转移到第三方神经网络（OpenAI、Claude、DeepSeek）。", "Forward active MCP tools to external LLM providers (OpenAI, Claude, DeepSeek).")) + '</div>';
    html += '  </div>';
    html += '  <div style="display: flex; align-items: center; gap: 8px;">';
    html += '    <button class="agy-mcp-btn sm secondary" data-act="sync-prov-tools" title="' + esc(T("在所有模型中启用工具", "Enable tools in all models")) + '">' + esc(T("同步", "Sync All")) + '</button>';
    html += '    <label class="agy-mcp-switch">';
    html += '      <input type="checkbox" data-act="toggle-prov" ' + (provTools ? 'checked' : '') + '>';
    html += '      <span class="agy-mcp-slider"></span>';
    html += '    </label>';
    html += '  </div>';
    html += '</div>';

    // Segmented Navigation Tabs
    html += '<div class="agy-mcp-tabs">';
    html += '  <button class="agy-mcp-tab ' + (activeTab === "servers" ? "active" : "") + '" data-tab="servers">';
    html += '    ' + esc(T("MCP服务器", "MCP Servers"));
    html += '  </button>';
    html += '  <button class="agy-mcp-tab ' + (activeTab === "utcp" ? "active" : "") + '" data-tab="utcp">';
    html += '    ' + esc(T("UTCP 和 OpenAPI", "UTCP & OpenAPI"));
    html += '  </button>';
    html += '  <button class="agy-mcp-tab ' + (activeTab === "components" ? "active" : "") + '" data-tab="components">';
    html += '    ' + esc(T("成分", "Components"));
    html += '  </button>';
    html += '</div>';

    // TAB 1: Servers Catalog
    if (activeTab === "servers") {
      html += '<div class="agy-mcp-section">';

      // Toolbar: Search + Category Pills
      html += '<div class="agy-mcp-toolbar">';
      html += '  <div class="agy-mcp-search-wrap">';
      html += '    <span class="agy-mcp-search-icon"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.35-4.35"/></svg></span>';
      html += '    <input type="text" class="agy-mcp-search-input" data-act="search-input" value="' + esc(searchQuery) + '" placeholder="' + esc(T("搜索 MCP 服务器（名称、标签、描述）...", "Search MCP servers (name, tags, description)...")) + '">';
      html += '  </div>';

      // Categories
      var cats = [
        { id: "all", label: T("全部", "All") },
        { id: "reasoning", label: T("推理", "Reasoning") },
        { id: "search", label: T("搜索和网络", "Search & Web") },
        { id: "dev", label: T("发展", "Dev & Code") },
        { id: "files", label: T("文件", "Files") },
        { id: "cloud", label: T("云", "Cloud") }
      ];

      html += '  <div class="agy-mcp-filter-bar">';
      cats.forEach(function (c) {
        var isAct = (activeCategory === c.id);
        html += '<button class="agy-mcp-filter-pill ' + (isAct ? "active" : "") + '" data-cat="' + esc(c.id) + '">' + esc(c.label) + '</button>';
      });
      html += '  </div>';
      html += '</div>';

      // Button to add custom MCP
      html += '<div class="agy-mcp-add-card" data-act="open-add-modal">';
      html += '  <div>';
      html += '    <div class="agy-mcp-add-title">+ ' + esc(T("添加您的 MCP 服务器", "Add Custom MCP Server")) + '</div>';
      html += '    <div class="agy-mcp-add-desc">' + esc(T("连接任何本地脚本 (Node.js/Python/Go) 或远程 SSE 服务器。", "Connect any local script (Node.js / Python / Go) or remote SSE server.")) + '</div>';
      html += '  </div>';
      html += '</div>';

      // Terminal of MCP operations / installation (located right under Add Custom MCP Server button)
      if (logText || isBusy) {
        html += '<div class="agy-mcp-log-wrap" style="margin: 10px 0 14px 0;">';
        html += '  <div class="agy-mcp-log-title" style="display:flex;justify-content:space-between;align-items:center;">';
        html += '    <span>' + esc(T("安装终端", "Installation Terminal")) + '</span>';
        html += '    <button type="button" data-act="clear-log" style="background:transparent;border:none;color:var(--muted-foreground,#888);font-size:11.5px;cursor:pointer;padding:2px 6px;">' + esc(T("清除", "Clear")) + '</button>';
        html += '  </div>';
        html += '  <pre class="agy-mcp-log">' + esc(logText || T("等待命令...", "Waiting for commands...")) + '</pre>';
        html += '</div>';
      }

      // Server rows in Antigravity Group
      var filtered = getFilteredServers();
      if (filtered.length === 0) {
        html += '<div style="text-align:center; padding: 24px 12px; color: var(--muted-foreground, #888); font-size: 12px;">';
        html += esc(T("未找到服务器。尝试更改您的搜索查询。", "No servers found matching query."));
        html += '<div style="display:flex;gap:8px;justify-content:center;margin-top:10px;">';
        if (searchQuery) html += '<button type="button" data-act="clear-search" style="min-height:32px;padding:0 12px;border-radius:8px;border:1px solid rgba(148,163,184,.35);background:transparent;color:inherit;font-size:12px;font-weight:600;cursor:pointer;">' + esc(T("重置搜索", "Clear search")) + '</button>';
        html += '<button type="button" data-act="refresh-mcp" style="min-height:32px;padding:0 12px;border-radius:8px;border:none;background:#0b84ff;color:#fff;font-size:12px;font-weight:600;cursor:pointer;">' + esc(T("更新", "Refresh")) + '</button>';
        html += '</div></div>';
      } else {
        html += '<div class="agy-mcp-group">';
        filtered.forEach(function (s) {
          html += '<div class="agy-mcp-row">';
          html += '  <div class="agy-mcp-card-main">';
          html += '    <div class="agy-mcp-card-title">';
          html += '      <span>' + esc(s.title || s.name) + '</span>';
          html += '      <span class="agy-mcp-badge ' + (s.enabled ? "on" : "off") + '">' + (s.enabled ? esc(T("启用", "Active")) : esc(T("残疾人", "Disabled"))) + '</span>';
          if (!s.isBuiltin) {
            html += '    <span class="agy-mcp-tag">' + esc(T("风俗", "Custom")) + '</span>';
          }
          html += '    </div>';
          html += '    <div class="agy-mcp-card-desc">' + esc(s.desc || "") + '</div>';

          // Tags
          if (s.tags && s.tags.length > 0) {
            html += '  <div class="agy-mcp-tags">';
            s.tags.forEach(function (t) {
              html += '  <span class="agy-mcp-tag-pill">' + esc(tagText(t)) + '</span>';
            });
            html += '  </div>';
          }

          // Keys inputs if needed
          var kList = Object.keys(s.keys || {});
          if (s.name === "leostryx-memory") {
            var memProj = (s.keys && s.keys.MEMORY_PROJECT) || "default";
            var memWrites = (s.keys && s.keys.MEMORY_WRITES) === "1";
            html += '<div class="agy-mcp-card-fields">';
            html += '  <div class="agy-mcp-field">';
            html += '    <label style="margin:0 0 3px 0;">' + esc(T("记忆项目 ID（拉丁字母、数字、- _）", "Memory project ID (a-z, 0-9, - _)")) + '</label>';
            html += '    <div class="agy-mcp-input-wrap">';
            html += '      <input type="text" data-srv="leostryx-memory" data-key="MEMORY_PROJECT" value="' + esc(memProj) + '" placeholder="default">';
            html += '      <button class="agy-mcp-btn-save" data-act="save-key" data-srv="leostryx-memory" data-key="MEMORY_PROJECT" ' + (isBusy ? "disabled" : "") + '>' + esc(T("保存", "Save")) + '</button>';
            html += '    </div>';
            html += '  </div>';
            html += '  <label style="display:flex;align-items:center;gap:8px;font-size:12px;color:var(--foreground);cursor:pointer;margin-top:6px;">';
            html += '    <input type="checkbox" data-act="toggle-mem-writes" ' + (memWrites ? "checked" : "") + ' ' + (isBusy ? "disabled" : "") + '>';
            html += '    <span>' + esc(T("允许智能体写入（--enable-writes）", "Allow agent writes (--enable-writes)")) + '</span>';
            html += '  </label>';
            html += '</div>';
          } else if (kList.length > 0) {
            html += '<div class="agy-mcp-card-fields">';
            kList.forEach(function (k) {
              var val = s.keys[k] || "";
              var isSec = /key|token|secret|auth|password/i.test(k);
              var linkInfo = KEY_LINKS[k] || null;
              if (s.name === "instabox") linkInfo = { url: "https://dashboard.instabox.sh/", label: "InstaBox API keys" };
              else if (s.name === "StitchMCP") linkInfo = { url: "https://stitch.withgoogle.com/", label: "stitch.withgoogle.com" };
              else if (!linkInfo && s.name === "exa") linkInfo = KEY_LINKS["EXA_API_KEY"];
              else if (!linkInfo && s.name === "github-mcp-server") linkInfo = KEY_LINKS["GITHUB_PERSONAL_ACCESS_TOKEN"];
              else if (!linkInfo && s.name === "brave-search") linkInfo = KEY_LINKS["BRAVE_API_KEY"];

              html += '<div class="agy-mcp-field">';
              html += '  <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:3px;">';
              html += '    <label style="margin:0;">' + esc(k) + '</label>';
              if (linkInfo) {
                html += '    <a href="' + esc(linkInfo.url) + '" target="_blank" rel="noopener noreferrer" class="agy-mcp-key-link" data-open-url="' + esc(linkInfo.url) + '" style="font-size:11px; color:var(--primary, #0b84ff); text-decoration:none; display:inline-flex; align-items:center; gap:3px; opacity:.9;">';
                html += '      <span>' + esc(linkInfo.label) + '</span>';
                html += '      <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></svg>';
                html += '    </a>';
              }
              html += '  </div>';
              html += '  <div class="agy-mcp-input-wrap">';
              html += '    <input type="' + (isSec ? "password" : "text") + '" data-srv="' + esc(s.name) + '" data-key="' + esc(k) + '" value="' + esc(val) + '" placeholder="' + esc(T("输入值...", "Enter value...")) + '">';
              html += '    <button class="agy-mcp-btn-save" data-act="save-key" data-srv="' + esc(s.name) + '" data-key="' + esc(k) + '">' + esc(T("保存", "Save")) + '</button>';
              html += '  </div>';
              html += '</div>';
            });
            html += '</div>';
          }

          if (s.name === "instabox") {
            html += '<button class="agy-mcp-btn secondary" data-act="test-instabox" ' + (isBusy ? "disabled" : "") + '>' + esc(T("检查连接", "Test connection")) + '</button>';
          }
          if (s.name === "leostryx-docs") {
            var docsReady = comps.leostryx_docs && comps.leostryx_docs.ok;
            html += '<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-top:6px;">';
            html += '  <span class="agy-mcp-badge ' + (docsReady ? "on" : "off") + '">' + esc(docsReady ? T("anymd 8.6.0 引擎已就绪", "anymd 8.6.0 ready") : T("anymd 引擎未安装（~3.4 MB）", "anymd engine not installed (~3.4 MB)")) + '</span>';
            html += '  <button class="agy-mcp-btn sm ' + (docsReady ? "secondary" : "primary") + '" data-act="install-one" data-comp="leostryx_docs" ' + (isBusy ? "disabled" : "") + '>' + esc(docsReady ? T("检查 / 更新引擎", "Verify / reinstall engine") : T("安装引擎", "Install engine")) + '</button>';
            html += '</div>';
          }
          // Footer for custom servers
          if (!s.isBuiltin) {
            html += '<div class="agy-mcp-card-footer">';
            html += '  <span style="font-size:11px; color:var(--muted-foreground,#888); font-family:monospace;">' + esc(s.name) + '</span>';
            html += '  <button class="agy-mcp-btn-del" data-act="delete-srv" data-srv="' + esc(s.name) + '">' + esc(T("删除服务器", "Delete Server")) + '</button>';
            html += '</div>';
          }

          html += '  </div>';

          html += '  <label class="agy-mcp-switch">';
          html += '    <input type="checkbox" data-srv-toggle="' + esc(s.name) + '" ' + (s.enabled ? "checked" : "") + ' ' + (isBusy ? "disabled" : "") + '>';
          html += '    <span class="agy-mcp-slider"></span>';
          html += '  </label>';
          html += '</div>';
        });
        html += '</div>';
      }

      // Action buttons
      html += '<div class="agy-mcp-actions-bar">';
      html += '  <button class="agy-mcp-btn primary" data-act="restart-core" ' + (isBusy ? "disabled" : "") + '>';
      html += '    ' + esc(T("应用并重启内核", "Apply and Restart Core"));
      html += '  </button>';
      html += '  <button class="agy-mcp-btn secondary" data-act="reset-cfg" ' + (isBusy ? "disabled" : "") + '>';
      html += '    ' + esc(T("恢复参考配置", "Restore Clean Config"));
      html += '  </button>';
      html += '</div>';

      html += '</div>';
    }

    // TAB 2: UTCP & OpenAPI
    if (activeTab === "utcp") {
      html += '<div class="agy-mcp-section">';

      // Hero Callout
      var isUtcpActive = activeServers["utcp"] && activeServers["utcp"].enabled;
      html += '<div class="agy-mcp-utcp-hero">';
      html += '  <div class="agy-mcp-utcp-hero-title">';
      html += '    <span>' + esc(T("Universal Tool Calling Protocol (UTCP)", "Universal Tool Calling Protocol (UTCP)")) + '</span>';
      html += '    <span class="agy-mcp-badge on">v1.0 Standard</span>';
      html += '  </div>';
      html += '  <div class="agy-mcp-utcp-hero-desc">' + esc(T(
        "一种通用协议，用于直接调用 API 和外部服务，无需创建中间服务器。支持OpenAPI/Swagger 3.0规范和原生JSON手册。 @utcp/mcp-bridge 将所有可用功能转换为 Leostryx 和自定义模型（OpenAI、Claude、DeepSeek）的 MCP 工具。",
        "Universal protocol for direct tool and API calling without intermediate proxy servers. Connects OpenAPI/Swagger 3.0 specs and native JSON manuals. The @utcp/mcp-bridge exports tools to Leostryx and custom models (OpenAI, Claude, DeepSeek)."
      )) + '</div>';
      html += '  <div class="agy-mcp-utcp-hero-meta">';
      html += '    <span class="agy-mcp-utcp-meta-item">' + esc(T("UTCP ↔ MCP 桥：", "UTCP ↔ MCP Bridge: ")) + (isUtcpActive && comps.utcp_bridge.ok ? '<b style="color:#10b981;">' + esc(T("启用", "Enabled")) + '</b>' : '<b style="color:#f59e0b;">' + esc(comps.utcp_bridge.ok ? T("已安装", "Installed") : T("未安装", "Not installed")) + '</b>') + '</span>';
      html += '    <span class="agy-mcp-utcp-meta-item">' + esc(T("配置：", "Config: ")) + '~/.gemini/config/utcp_config.json</span>';
      html += '    <span class="agy-mcp-utcp-meta-item">' + esc(T("手册：", "Manuals: ")) + Object.keys(utcpManuals).length + '</span>';
      html += '  </div>';
      html += '</div>';

      // Action buttons
      html += '<div style="display:flex; flex-wrap:wrap; gap:8px; margin-bottom:14px;">';
      html += '  <button class="agy-mcp-btn primary" data-act="open-add-utcp-modal">+ ' + esc(T("添加UTC手册/OpenAPI", "Add UTCP Manual / OpenAPI")) + '</button>';
      html += '  <button class="agy-mcp-btn secondary" data-act="refresh-status" ' + (isBusy ? "disabled" : "") + '>' + esc(T("更新状态", "Refresh Status")) + '</button>';
      html += '  <button class="agy-mcp-btn secondary" data-act="install-utcp-all" ' + (isBusy ? "disabled" : "") + '>' + esc(T("安装 UTCP 堆栈", "Install UTCP Stack")) + '</button>';
      html += '</div>';

      // Active UTCP Manuals
      html += '<div style="font-weight:600; font-size:13px; margin-bottom:8px; color:var(--foreground);">' + esc(T("连接的 UTCP 手册", "Connected UTCP Manuals")) + '</div>';
      var uKeys = Object.keys(utcpManuals);
      if (uKeys.length === 0) {
        html += '<div style="text-align:center; padding:20px; border:1px dashed var(--border, rgba(127,127,127,.25)); border-radius:12px; color:var(--muted-foreground,#888); font-size:12px; margin-bottom:16px;">';
        html += esc(T("没有添加 UTCP 手册。连接下面现成的预设之一或添加您自己的 OpenAPI URL。", "No UTCP manuals configured. Connect a preset below or add your own OpenAPI URL."));
        html += '</div>';
      } else {
        html += '<div class="agy-mcp-group">';
        uKeys.forEach(function (uName) {
          var u = utcpManuals[uName];
          html += '<div class="agy-mcp-row">';
          html += '  <div class="agy-mcp-card-main">';
          html += '    <div class="agy-mcp-card-title">';
          html += '      <span>' + esc(u.name) + '</span>';
          html += '      <span class="agy-mcp-badge ' + (u.disabled ? "off" : "on") + '">' + (u.disabled ? esc(T("残疾人", "Disabled")) : esc(T("积极的", "Active"))) + '</span>';
          html += '      <span class="agy-mcp-tag">' + esc(u.type ? u.type.toUpperCase() : "UTCP") + '</span>';
          html += '    </div>';
          html += '    <div class="agy-mcp-card-desc" style="font-family:monospace; word-break:break-all; font-size:11px; margin-top:3px;">' + esc(u.source) + '</div>';
          if (u.tools) {
            html += '  <div class="agy-mcp-tags" style="margin-top:6px;">';
            html += '    <span class="agy-mcp-tag-pill">' + esc(u.tools) + '</span>';
            html += '  </div>';
          }

          // Test Result Output
          if (utcpTestResults[u.name]) {
            var tr = utcpTestResults[u.name];
            html += '<div class="agy-mcp-utcp-test-res ' + (tr.ok ? "ok" : "fail") + '">' + esc(tr.text) + '</div>';
          }

          html += '    <div class="agy-mcp-card-footer">';
          html += '      <button class="agy-mcp-btn sm secondary" data-act="test-utcp" data-uname="' + esc(u.name) + '" ' + (isBusy ? "disabled" : "") + '>' + esc(T("检查工具", "Test Tools")) + '</button>';
          html += '      <button class="agy-mcp-btn-del" data-act="delete-utcp" data-uname="' + esc(u.name) + '" ' + (isBusy ? "disabled" : "") + '>' + esc(T("卸载", "Delete")) + '</button>';
          html += '    </div>';
          html += '  </div>';

          html += '  <label class="agy-mcp-switch">';
          html += '    <input type="checkbox" data-utcp-toggle="' + esc(u.name) + '" ' + (u.disabled ? "" : "checked") + ' ' + (isBusy ? "disabled" : "") + '>';
          html += '    <span class="agy-mcp-slider"></span>';
          html += '  </label>';
          html += '</div>';
        });
        html += '</div>';
      }

      // Presets Marketplace
      html += '<div style="margin-top:20px; margin-bottom:8px;">';
      html += '  <div style="font-weight:600; font-size:13px; color:var(--foreground);">' + esc(T("现成的 UTCP API 目录（一键式）", "Ready-to-use UTCP API Catalog")) + '</div>';
      html += '  <div style="font-size:11.5px; color:var(--muted-foreground,#888); margin-top:2px;">' + esc(T("流行的免费 API，无需授权密钥，针对与智能体的合作进行了优化。", "Popular free APIs without authentication keys, optimized for AI agents.")) + '</div>';
      html += '</div>';

      html += '<div class="agy-mcp-utcp-preset-grid">';
      utcpPresets.forEach(function (p) {
        var isConn = !!utcpManuals[p.name];
        html += '<div class="agy-mcp-utcp-preset-card">';
        html += '  <div>';
        html += '    <div class="agy-mcp-utcp-preset-title">' + esc(p.title) + '</div>';
        html += '    <div class="agy-mcp-utcp-preset-desc">' + esc(p.desc) + '</div>';
        html += '    <div class="agy-mcp-tags" style="margin-top:6px;">';
        p.tools.forEach(function (t) {
          html += '    <span class="agy-mcp-tag-pill">' + esc(t) + '</span>';
        });
        html += '    </div>';
        html += '  </div>';
        html += '  <div style="margin-top:4px;">';
        if (isConn) {
          html += '    <button class="agy-mcp-btn sm secondary full" disabled>' + esc(T("已连接", "Connected")) + '</button>';
        } else {
          html += '    <button class="agy-mcp-btn sm primary full" data-act="add-preset-utcp" data-pname="' + esc(p.name) + '" ' + (isBusy ? "disabled" : "") + '>+ ' + esc(T("连接", "Connect")) + '</button>';
        }
        html += '  </div>';
        html += '</div>';
      });
      html += '</div>';

      // Action buttons
      html += '<div class="agy-mcp-actions-bar" style="margin-top:16px;">';
      html += '  <button class="agy-mcp-btn primary" data-act="restart-core" ' + (isBusy ? "disabled" : "") + '>';
      html += '    ' + esc(T("应用并重启内核", "Apply and Restart Core"));
      html += '  </button>';
      html += '</div>';

      html += '</div>';
    }

    // TAB 3: Components
    if (activeTab === "components") {
      html += '<div class="agy-mcp-section">';

      html += '<div class="agy-mcp-comp-top">';
      html += '  <button class="agy-mcp-btn primary full" data-act="install-all" ' + (isBusy ? "disabled" : "") + '>';
      html += '    ' + esc(T("一键安装整个 MCP 堆栈", "Install Complete MCP Stack (1-Click)"));
      html += '  </button>';
      html += '  <button class="agy-mcp-btn secondary" data-act="refresh-status" ' + (isBusy ? "disabled" : "") + '>';
      html += '    ' + esc(T("更新状态", "Refresh Status"));
      html += '  </button>';
      html += '</div>';

      // Log section at the top of components tab
      if (logText || isBusy) {
        html += '<div class="agy-mcp-log-wrap" style="margin: 10px 0 14px 0;">';
        html += '  <div class="agy-mcp-log-title" style="display:flex;justify-content:space-between;align-items:center;">';
        html += '    <span>' + esc(T("安装终端", "Installation Terminal")) + '</span>';
        html += '    <button type="button" data-act="clear-log" style="background:transparent;border:none;color:var(--muted-foreground,#888);font-size:11.5px;cursor:pointer;padding:2px 6px;">' + esc(T("清除", "Clear")) + '</button>';
        html += '  </div>';
        html += '  <pre class="agy-mcp-log">' + esc(logText || T("单击“安装”开始安装。", "Click Install to run setup.")) + '</pre>';
        html += '</div>';
      }

      html += '<div class="agy-mcp-group">';
      for (var cId in comps) {
        var c = comps[cId];
        html += '<div class="agy-mcp-comp-item">';
        html += '  <div class="agy-mcp-comp-main">';
        html += '    <div class="agy-mcp-comp-title">' + esc(c.label);
        html += '      <span class="agy-mcp-badge ' + (c.ok ? "on" : "off") + '">' + (c.ok ? esc(T("已安装", "Installed")) : esc(T("缺席的", "Missing"))) + '</span>';
        html += '    </div>';
        html += '    <div class="agy-mcp-comp-desc">' + esc(c.desc) + (c.val ? ' <span class="agy-mcp-tag">' + esc(c.val) + '</span>' : '') + '</div>';
        html += '  </div>';
        html += '  <button class="agy-mcp-btn sm ' + (c.ok ? "secondary" : "primary") + '" data-act="install-one" data-comp="' + esc(cId) + '" ' + (isBusy ? "disabled" : "") + '>';
        html += '    ' + (c.ok ? esc(T("重新安装", "Reinstall")) : esc(T("安装", "Install")));
        html += '  </button>';
        html += '</div>';
      }
      html += '</div>';

      html += '</div>';
    }

    // Modal dialog for custom MCP
    if (showAddModal) {
      html += '<div class="agy-mcp-modal-overlay">';
      html += '  <div class="agy-mcp-modal agy-settings-form">';
      html += '    <div class="agy-mcp-modal-title">' + esc(T("添加自定义 MCP 服务器", "Add Custom MCP Server")) + '</div>';
      html += '    <div class="agy-mcp-modal-desc">' + esc(T("指定服务器 ID、可执行文件或命令、参数和环境变量。", "Specify server identifier, executable command, arguments and environment variables.")) + '</div>';
      html += '    <div class="agy-mcp-modal-form">';
      html += '      <div class="agy-mcp-field"><label>' + esc(T("服务器名称/ID（无空格）", "Server ID")) + '</label><input type="text" id="mcp-modal-name" placeholder="my-custom-mcp"></div>';
      html += '      <div class="agy-mcp-field"><label>' + esc(T("命令（节点、python3 或路径）", "Command")) + '</label><input type="text" id="mcp-modal-cmd" placeholder="/data/user/0/com.agyru.t2/files/runtime/bin/node"></div>';
      html += '      <div class="agy-mcp-field"><label>' + esc(T("参数（用逗号分隔）", "Arguments (comma-separated)")) + '</label><input type="text" id="mcp-modal-args" placeholder="/path/to/server.js,arg1"></div>';
      html += '      <div class="agy-mcp-field"><label>' + esc(T("环境变量（KEY1=VAL1，KEY2=VAL2）", "Env Variables (comma-separated)")) + '</label><input type="text" id="mcp-modal-env" placeholder="API_KEY=xyz,DEBUG=1"></div>';
      html += '    </div>';
      html += '    <div class="agy-mcp-modal-actions">';
      html += '      <button class="agy-mcp-btn secondary" data-act="close-add-modal">' + esc(T("正在取消", "Cancel")) + '</button>';
      html += '      <button class="agy-mcp-btn primary" data-act="submit-add-modal">' + esc(T("添加服务器", "Add Server")) + '</button>';
      html += '    </div>';
      html += '  </div>';
      html += '</div>';
    }

    // Modal dialog for UTCP / OpenAPI
    if (showAddUtcpModal) {
      html += '<div class="agy-mcp-modal-overlay">';
      html += '  <div class="agy-mcp-modal agy-settings-form">';
      html += '    <div class="agy-mcp-modal-title">' + esc(T("新的UTC手册/OpenAPI服务", "New UTCP Manual / OpenAPI Service")) + '</div>';
      html += '    <div class="agy-mcp-modal-desc">' + esc(T("连接任何 OpenAPI 3.0 规范 (URL) 或本地 UTCP JSON 手册。这些工具将可供 Leostryx 核心和所有第三方神经网络使用。", "Connect any OpenAPI 3.0 specification (URL) or local JSON UTCP manual. Tools become immediately available to Leostryx core and all LLMs.")) + '</div>';
      html += '    <div class="agy-mcp-modal-form">';
      html += '      <div class="agy-mcp-field"><label>' + esc(T("手册/服务名称（ID）", "Manual / Service ID")) + '</label><input type="text" id="utcp-modal-name" placeholder="weather-service"></div>';
      html += '      <div class="agy-mcp-field"><label>' + esc(T("来源类型", "Source Type")) + '</label>';
      html += '        <select id="utcp-modal-type">';
      html += '          <option value="openapi">' + esc(T("HTTP OpenAPI 3.0 / Swagger JSON (URL)", "HTTP OpenAPI 3.0 / Swagger JSON (URL)")) + '</option>';
      html += '          <option value="http">' + esc(T("HTTP REST Endpoint (URL)", "HTTP REST Endpoint (URL)")) + '</option>';
      html += '          <option value="file">' + esc(T("本地 UTC JSON 手册（.json 路径）", "Local UTCP JSON Manual (.json path)")) + '</option>';
      html += '        </select>';
      html += '      </div>';
      html += '      <div class="agy-mcp-field"><label>' + esc(T("规范 URL 或文件路径", "Specification URL or file path")) + '</label><input type="text" id="utcp-modal-src" placeholder="https://api.example.com/openapi.json"></div>';
      html += '      <div class="agy-mcp-field"><label>' + esc(T("授权标头（可选）", "Authorization Header (optional)")) + '</label><input type="text" id="utcp-modal-auth" placeholder="Bearer eyJhbGciOi..."></div>';
      html += '    </div>';
      html += '    <div class="agy-mcp-modal-actions">';
      html += '      <button class="agy-mcp-btn secondary" data-act="close-add-utcp-modal">' + esc(T("正在取消", "Cancel")) + '</button>';
      html += '      <button class="agy-mcp-btn primary" data-act="submit-add-utcp-modal">' + esc(T("保存并激活", "Save & Activate")) + '</button>';
      html += '    </div>';
      html += '  </div>';
      html += '</div>';
    }

    root.innerHTML = html;
    if (window.__agyPaintSettingsDialog) window.__agyPaintSettingsDialog(root);
  }

  /* ------------------------------------------------------------ Events */
  function onClick(e) {
    var tb = e.target.closest("[data-tab]");
    if (tb) {
      activeTab = tb.getAttribute("data-tab");
      render();
      return;
    }

    var cp = e.target.closest("[data-cat]");
    if (cp) {
      activeCategory = cp.getAttribute("data-cat");
      render();
      return;
    }

    var link = e.target.closest(".agy-mcp-key-link, [data-open-url]");
    if (link) {
      var extUrl = link.getAttribute("data-open-url") || link.getAttribute("href");
      if (extUrl && /^https?:\/\//.test(extUrl)) {
        try {
          window.open(extUrl, "_blank");
        } catch (err) {
          window.location.href = extUrl;
        }
      }
      return;
    }

    var btn = e.target.closest("[data-act]");
    if (!btn) return;
    var act = btn.getAttribute("data-act");

    if (act === "toggle-prov") {
      toggleProviderTools(btn.checked);
      return;
    }

    if (act === "sync-prov-tools") {
      syncAllProviderTools();
      return;
    }

    if (act === "open-add-modal") {
      showAddModal = true;
      render();
      return;
    }

    if (act === "close-add-modal") {
      showAddModal = false;
      render();
      return;
    }

    if (act === "submit-add-modal") {
      var nInp = root.querySelector("#mcp-modal-name");
      var cInp = root.querySelector("#mcp-modal-cmd");
      var aInp = root.querySelector("#mcp-modal-args");
      var eInp = root.querySelector("#mcp-modal-env");
      var sName = nInp ? nInp.value.trim() : "";
      var sCmd = cInp ? cInp.value.trim() : "";
      var sArgs = aInp ? aInp.value.trim() : "";
      var sEnv = eInp ? eInp.value.trim() : "";

      if (!sName || !sCmd) {
        alert(T("指定服务器名称和命令！", "Please enter server name and command!"));
        return;
      }
      showAddModal = false;
      runOp("add-custom", sName + " " + sCmd + "|" + sArgs + "|" + sEnv, onServerAdded);
      return;
    }

    if (act === "open-add-utcp-modal") {
      showAddUtcpModal = true;
      render();
      return;
    }

    if (act === "close-add-utcp-modal") {
      showAddUtcpModal = false;
      render();
      return;
    }

    if (act === "submit-add-utcp-modal") {
      var unInp = root.querySelector("#utcp-modal-name");
      var utInp = root.querySelector("#utcp-modal-type");
      var usInp = root.querySelector("#utcp-modal-src");
      var uaInp = root.querySelector("#utcp-modal-auth");
      var unVal = unInp ? unInp.value.trim() : "";
      var utVal = utInp ? utInp.value.trim() : "openapi";
      var usVal = usInp ? usInp.value.trim() : "";
      var uaVal = uaInp ? uaInp.value.trim() : "";

      if (!unVal || !usVal) {
        alert(T("指定 UTCP 服务的名称和来源！", "Please enter manual ID and source URL/path!"));
        return;
      }
      showAddUtcpModal = false;
      runOp("add-utcp", unVal + "|" + utVal + "|" + usVal + "|" + uaVal, onServerAdded);
      return;
    }

    if (act === "add-preset-utcp") {
      var pName = btn.getAttribute("data-pname");
      var pObj = utcpPresets.find(function (p) { return p.name === pName; });
      if (pObj) {
        runOp("add-utcp", pObj.name + "|file|" + pObj.source + "|", onServerAdded);
      }
      return;
    }

    if (act === "clear-search") { searchQuery = ""; render(); return; }
    if (act === "refresh-mcp") { refreshStatus(); return; }
    if (act === "clear-log") {
      logText = "";
      render();
      return;
    }

    if (act === "delete-utcp") {
      var uDel = btn.getAttribute("data-uname");
      if (uDel) {
        window.__agyConfirm(T("删除UTC手册" + uDel + "?", "Delete UTCP manual " + uDel + "?"), function () {
          runOp("delete-utcp", uDel, function () {
            delete utcpManuals[uDel];
            delete utcpTestResults[uDel];
            render();
          });
        });
      }
      return;
    }

    if (act === "test-utcp") {
      var uTest = btn.getAttribute("data-uname");
      if (uTest) {
        utcpTestResults[uTest] = { ok: true, text: T("通过 Node.js 运行工具测试...", "Running tools discovery via Node.js...") };
        render();
        runOp("test-utcp", uTest, function () {
          render();
        });
      }
      return;
    }

    if (act === "install-utcp-all") {
      logText = T("安装完整的 UTCP 堆栈（@utcp/mcp-bridge、@utcp/sdk、@utcp/http、@utcp/file、@utcp/cli）...\n", "Installing full UTCP stack...\n");
      renderLog();
      runOp("install", "utcp-all", function () {
        refreshStatus();
      });
      return;
    }

    if (act === "delete-srv") {
      var sDel = btn.getAttribute("data-srv");
      if (sDel) {
        window.__agyConfirm(T("删除服务器" + sDel + "?", "Delete server " + sDel + "?"), function () {
          runOp("delete", sDel, function () {
            delete activeServers[sDel];
            refreshStatus();
          });
        });
      }
      return;
    }

    if (act === "install-all") {
      logText = T("运行所有 MCP 软件包的完整安装...\n", "Starting full installation of MCP packages...\n");
      renderLog();
      runOp("install-all", "", function () {
        refreshStatus();
      });
      return;
    }

    if (act === "refresh-status") {
      refreshStatus();
      return;
    }

    if (act === "install-one") {
      var cId = btn.getAttribute("data-comp");
      if (cId) {
        logText = T("组件安装：", "Installing component: ") + cId + "\n";
        renderLog();
        runOp("install", cId, function () {
          refreshStatus();
        });
      }
      return;
    }

    if (act === "test-instabox") {
      logText = T("正在检查 InstaBox 连接...", "Checking InstaBox connection...") + "\n";
      renderLog();
      runOp("test-instabox", "", function () { render(); });
      return;
    }

    if (act === "save-key") {
      var srv = btn.getAttribute("data-srv");
      var key = btn.getAttribute("data-key");
      var inp = root.querySelector('input[data-srv="' + srv + '"][data-key="' + key + '"]');
      if (inp) {
        var val = inp.value.trim();
        if (val === "***") return;
        runOp("set-key", srv + " " + key + "=" + val, function () {
          if (activeServers[srv]) {
            var isSecKey = /key|token|secret|auth|password/i.test(key);
            activeServers[srv].keys[key] = isSecKey ? (val ? "***" : "") : val;
          }
          render();
        });
      }
      return;
    }

    if (act === "reset-cfg") {
      window.__agyConfirm(T("在没有 npx/docker 的情况下恢复参考 mcp_config.json 文件？", "Restore clean mcp_config.json without npx/docker?"), function () {
        runOp("reset-config", "", function () {
          refreshStatus();
        });
      });
      return;
    }

    if (act === "restart-core") {
      if (window.AgyProviders && typeof window.AgyProviders.restartCore === "function") {
        window.AgyProviders.restartCore();
        alert(T("内核已重新启动。 MCP 更改已应用。", "Core restarted. MCP changes applied."));
      } else {
        alert(T("重新启动应用程序以应用设置。", "Restart application to apply settings."));
      }
      return;
    }
  }

  function onInput(e) {
    if (e.target.matches("[data-act='search-input']")) {
      searchQuery = e.target.value;
      // Re-render only cards without destroying search focus if needed
      var section = root.querySelector(".agy-mcp-section");
      if (section) {
        // Keep focus
        var pos = e.target.selectionStart;
        render();
        var reInp = root.querySelector("[data-act='search-input']");
        if (reInp) {
          reInp.focus();
          reInp.setSelectionRange(pos, pos);
        }
      }
    }
  }

  function onChange(e) {
    if (e.target.matches("[data-act='toggle-prov']")) {
      toggleProviderTools(e.target.checked);
      return;
    }

    if (e.target.matches("[data-act='toggle-mem-writes']")) {
      var mwOn = e.target.checked ? "1" : "0";
      runOp("set-key", "leostryx-memory MEMORY_WRITES=" + mwOn, function () {
        if (activeServers["leostryx-memory"]) activeServers["leostryx-memory"].keys.MEMORY_WRITES = mwOn;
        render();
      });
      return;
    }

    var st = e.target.closest("[data-srv-toggle]");
    if (st) {
      var sName = st.getAttribute("data-srv-toggle");
      var enabled = st.checked;
      if (sName === "leostryx-docs" && enabled && comps.leostryx_docs && !comps.leostryx_docs.ok) {
        logText = T("启用 Local Docs 前正在安装 anymd WASM 引擎（~3.4 MB）...\n", "Installing anymd WASM engine (~3.4 MB) before enabling Local Docs...\n");
        renderLog();
        runOp("install", "leostryx_docs", function (res) {
          if (res && String(res.rc) === "0") {
            runOp("toggle", "leostryx-docs 1", function () {
              if (activeServers["leostryx-docs"]) activeServers["leostryx-docs"].enabled = true;
              refreshStatus();
            });
          } else {
            refreshStatus();
          }
        });
        return;
      }
      runOp("toggle", sName + " " + (enabled ? "1" : "0"), function () {
        if (activeServers[sName]) activeServers[sName].enabled = enabled;
        render();
      });
      return;
    }

    var ut = e.target.closest("[data-utcp-toggle]");
    if (ut) {
      var uName = ut.getAttribute("data-utcp-toggle");
      var uEnabled = ut.checked;
      runOp("toggle-utcp", uName + " " + (uEnabled ? "1" : "0"), function () {
        if (utcpManuals[uName]) utcpManuals[uName].disabled = !uEnabled;
        render();
      });
      return;
    }
  }

  /* ------------------------------------------------------------ Mount */
  window.__agyMcpMount = function (el) {
    if (!el) return;
    if (root && root.parentElement === el && el.children.length === 1) {
      render();
      return;
    }
    el.innerHTML = "";
    host = el;
    root = document.createElement("div");
    root.className = "agy-mcp";
    root.setAttribute("data-agy-no-translate", "");
    root.addEventListener("click", onClick);
    root.addEventListener("input", onInput);
    root.addEventListener("change", onChange);
    host.appendChild(root);

    refreshStatus();
    render();
  };
})();
