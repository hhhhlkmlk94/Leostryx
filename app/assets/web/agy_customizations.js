/* Antigravity RU — Settings › Customizations (Настройки пользователя).
 * Complete customization management:
 * 1. Skills tab: browse builtin/plugin/user skills, preview SKILL.md, copy to user skills, edit and add custom skills.
 * 2. Instructions tab: view, preset, and edit global system rules (AGENTS.md).
 * 3. Plugins tab: installed plugins management, 1-click install marketplace catalog, custom plugin creation.
 * 4. Custom providers integration: forward tools, skills and instructions to OpenAI/Claude/DeepSeek.
 */
(function () {
  "use strict";
  if (window.__agyCustomizationsReady) return;
  window.__agyCustomizationsReady = true;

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
  function toB64(str) {
    try {
      return btoa(unescape(encodeURIComponent(str)));
    } catch (e) {
      return "";
    }
  }
  function fromB64(str) {
    try {
      return decodeURIComponent(escape(atob(str)));
    } catch (e) {
      try { return atob(str); } catch (e2) { return str || ""; }
    }
  }

  function localizeDesc(idOrName, rawDesc) {
    if (!rawDesc && !idOrName) return T("无描述", "No description");
    var key = (idOrName || "").toLowerCase().trim();
    var desc = (rawDesc || "").trim();

    // Плагины (Plugins)
    if (key === "android-cli-plugin" || key === "android-cli" || /official android cli/i.test(desc)) {
      return T("Google 的官方 Android CLI 套件：APK 构建、测试、日志记录和模拟器。", desc);
    }
    if (key === "modern-web-guidance" || /latest web best practices/i.test(desc)) {
      return T("现代 Web 开发（HTML、CSS、JS、Chrome 扩展）的标准和最佳实践的参考书。", desc);
    }
    if (key === "google-workspace" || /google workspace/i.test(desc)) {
      return T("用于使用 Google 文档、表格、幻灯片、云端硬盘和云 API 的工具。", desc);
    }
    if (key === "python-data-science" || /data science/i.test(desc)) {
      return T("一套数据分析、机器学习、Pandas、NumPy 和可视化技能。", desc);
    }
    if (key === "database-tools" || /sqlite/i.test(desc)) {
      return T("SQLite（Android 原生数据库）的架构设计和查询优化。", desc);
    }
    if (key === "security-audit" || /owasp/i.test(desc)) {
      return T("根据 OWASP Top 10 标准、依赖性审计和令牌/密钥泄漏扫描程序搜索漏洞。", desc);
    }
    if (key === "git-advanced" || /conventional commits/i.test(desc)) {
      return T("语义提交、常规提交和拉取请求清单准备的标准。", desc);
    }
    if (key === "antigravity-sdk" || /antigravity sdk/i.test(desc)) {
      return T("使用 Antigravity Python SDK 构建 AI 智能体", desc);
    }
    if (key === "science" || /scientific/i.test(desc)) {
      return T("科学任务的智能体技能选择：方法、统计、研究设计。", desc);
    }
    if (key === "firebase" || /firebase/i.test(desc)) {
      return T("设计、创建和启动 Firebase 项目：Auth、Firestore、Functions。", desc);
    }

    // Навыки (Skills)
    if (key === "chrome-extensions" || /chrome extension/i.test(desc)) {
      return T("根据 Manifest V3 标准开发和发布 Google Chrome 扩展。", desc);
    }
    if (key === "agy-customizations" || /customization system/i.test(desc)) {
      return T("定制系统指南：技能、规则、插件和MCP服务器。", desc);
    }
    if (key === "antigravity_guide" || key === "antigravity-guide" || /sitemap for google antigravity/i.test(desc)) {
      return T("Google Antigravity / Leostryx 参考：热键、CLI、命令和 SDK。", desc);
    }
    if (key === "generative_ui" || /interactive html widgets/i.test(desc)) {
      return T("直接在聊天中呈现交互式 HTML 小组件、图表和 UI 元素。", desc);
    }
    if (key === "automation" || /scheduled background automation/i.test(desc)) {
      return T("创建计划后台任务和自动化的交互式指南。", desc);
    }
    if (key === "migrate-workflows" || /migrate legacy workflows/i.test(desc)) {
      return T("过时的工作流程自动迁移到现代技能。", desc);
    }
    if (key === "permissioned-github" || /interacting with github/i.test(desc)) {
      return T("有关与 GitHub 安全交互和管理访问权限的说明。", desc);
    }
    if (key === "plugin" || /manage and create plugins/i.test(desc)) {
      return T("创建和管理Antigravity插件的指南。", desc);
    }
    if (key === "ui-plugin-navigation" || /discover ui plugin panels/i.test(desc)) {
      return T("导航和搜索与当前任务相关的 UI 插件面板。", desc);
    }

    // Субагенты (Subagents)
    if (key === "android-debugger" || /jadx-agy/i.test(desc)) {
      return T("Android 崩溃诊断、logcat/stacktrace 分析、清单检查、Gradle、JNI 和通过 jadx-agy/apktool 进行反编译。", desc);
    }
    if (key === "code-reviewer" || /код-ревью/i.test(desc)) {
      return T("对更改进行深入的代码审查，搜索错误、数据争用、内存泄漏和架构违规，而无需修改文件。", desc);
    }
    if (key === "docs-architect" || /mermaid/i.test(desc)) {
      return T("生成和更新 README.md、CHANGELOG.md、架构美人鱼图和 API 文档。", desc);
    }
    if (key === "security-auditor" || /owasp top 10/i.test(desc)) {
      return T("OWASP Top 10 安全审计，搜索注入、XSS/CSRF、不安全的 Android 权限和泄露的 API 密钥/秘密。", desc);
    }
    if (key === "test-engineer" || /junit/i.test(desc)) {
      return T("编写和运行单元测试和集成测试（pytest、vitest、jest、JUnit、go test）并检查覆盖率。", desc);
    }
    if (key === "image-generator" || /генерация картинок/i.test(desc)) {
      return T("根据文本描述创建和编辑图像并将其保存到项目中。", desc);
    }
    if (key === "research" || /исследователь/i.test(desc)) {
      return T("搜索代码库、研究文档并在 Internet 上搜索信息。", desc);
    }
    if (key === "self") {
      return T("继承当前智能体的完整配置、提示和工具的子智能体。", desc);
    }

    return desc;
  }

  var host = null, root = null;
  var activeTab = "skills"; // "skills" | "subagents" | "instructions" | "plugins"
  var skillFilter = "all";  // "all" | "user" | "plugin" | "builtin"
  var searchQuery = "";

  // Modals state
  var skillModal = { open: false, mode: "create", name: "", desc: "", body: "" };
  var viewModal = { open: false, skill: null, loading: false };
  var addPluginModal = { open: false, name: "", desc: "" };
  var agentModal = { open: false, mode: "create", name: "", title: "", desc: "", model: "inherit", write: true, mcp: true, sub: false, body: "" };
  var viewAgentModal = { open: false, agent: null, loading: false };

  var skills = [];
  var plugins = [];
  var agents = [];
  var instructionsText = "";
  var instructionsLoaded = false;
  var instructionsDirty = false;
  var instructionsBusy = false;
  var pendingInstrDoc = null;

  var activeJobs = 0;       // number of running bridge ops (busy indicator)
  var pollTimers = {};      // jobId -> setTimeout handle (per-job polling)
  var logText = "";

  /* Теги каталога агентов/плагинов заданы по-русски; для английского
     интерфейса переводим их на лету, латинские теги не трогаем. */
  var TAG_EN = {
    "审查": "Review",
    "安全": "Security",
    "测试": "Tests",
    "自动化": "Automation",
    "文档": "Documentation",
    "云": "Cloud",
    "文档": "Documents",
    "数据": "Data",
    "数据库": "DB",
    "秘密": "Secrets",
    "工作流": "Workflow",
    "智能体": "Agents",
    "科学": "Science",
    "研究": "Research",
    "统计数据": "Statistics",
    "后端": "Backend"
  };
  function tagText(t) { return ru() ? t : (TAG_EN[t] || t); }

  var CATALOG_AGENTS = [
    {
      id: "code-reviewer",
      title: T("代码审查员", "Code Reviewer"),
      model: "pro",
      desc: T("对更改进行深入的代码审查，搜索错误、数据争用、内存泄漏和架构违规，而无需修改文件。", "Deep code review for bugs, data races, memory leaks and architecture issues (read-only)."),
      tags: ["审查", "Read-only", "Pro"]
    },
    {
      id: "android-debugger",
      title: T("Android 调试器（Logcat 和 APK）", "Android Debugger (Logcat & APK)"),
      model: "inherit",
      desc: T("Android 崩溃诊断、logcat/stacktrace 分析、清单检查、Gradle、JNI 和通过 jadx-agy/apktool 进行反编译。", "Android crash diagnostics, logcat/stacktrace analysis, Gradle, JNI and jadx-agy/apktool."),
      tags: ["Android", "Logcat", "APK"]
    },
    {
      id: "security-auditor",
      title: T("安全审核员", "Security Auditor"),
      model: "pro",
      desc: T("OWASP Top 10 安全审计，搜索注入、XSS/CSRF、不安全的 Android 权限和泄露的 API 密钥/秘密。", "OWASP Top 10 security audit, injection checks, Android permissions and secret leak detection."),
      tags: ["OWASP", "安全", "Read-only"]
    },
    {
      id: "test-engineer",
      title: T("测试工程师（质量保证和测试）", "Test Engineer (QA & Tests)"),
      model: "inherit",
      desc: T("编写和运行单元测试和集成测试（pytest、vitest、jest、JUnit、go test）并检查覆盖率。", "Writing and running unit/integration tests (pytest, vitest, jest, JUnit, go test)."),
      tags: ["测试", "QA", "自动化"]
    },
    {
      id: "docs-architect",
      title: T("文档架构师（文档和自述文件）", "Docs Architect"),
      model: "flash",
      desc: T("生成和更新 README.md、CHANGELOG.md、架构美人鱼图和 API 文档。", "Generating and updating README.md, CHANGELOG.md, Mermaid architecture diagrams and API docs."),
      tags: ["文档", "Mermaid", "Flash"]
    }
  ];

  // Curated Android-compatible plugin catalog (1-click install).
  // Only packs that fully work on Android without Docker/Postgres/etc.
  var CATALOG_PLUGINS = [
    {
      id: "chat-illustrations",
      name: T("聊天插图", "Chat Illustrations"),
      desc: T("帖子中的本地图像和 HTML 幻灯片技巧。支持子智能体生成和 Pillow。", "Shows local images and HTML slides inline. Supports the image subagent and Pillow."),
      skills: ["chat-illustrations"],
      tags: ["Media", "HTML", "Pillow"]
    },
    {
      id: "android-cli-plugin",
      name: "Android CLI",
      desc: T("Android CLI 的官方 Google 说明。需要兼容的 Android CLI 才能工作。", "Official Android CLI guidance. A compatible Android CLI is required."),
      skills: ["android-cli"],
      tags: ["Android", "Google", "CLI"]
    },
    {
      id: "modern-web-guidance",
      name: "Modern Web Guidance",
      desc: T("用于现代 Web 开发的官方 Google Chrome 套件。", "Official Google Chrome modern web development guidance."),
      skills: ["modern-web-guidance", "chrome-extensions"],
      tags: ["Web", "Google", "CSS"]
    },
    {
      id: "google-workspace",
      name: "Google Workspace & Cloud",
      desc: T("用于使用 Google 文档、表格、幻灯片、云端硬盘和云 API 的工具。", "Integration with Google Workspace: Docs, Sheets, Slides, Drive and Cloud API."),
      skills: ["gdocs-editor", "gsheets-analyzer", "gdrive-manager"],
      tags: ["Google", "云", "文档"]
    },
    {
      id: "python-data-science",
      name: "Python Data Science & ML",
      desc: T("一套数据分析、机器学习、Pandas、NumPy 和可视化技能。", "Data science & machine learning pack with Pandas, NumPy and data visualization skills."),
      skills: ["python-eda", "data-visualization"],
      tags: ["Python", "数据", "ML"]
    },
    {
      id: "database-tools",
      name: "SQLite & Mobile Databases",
      desc: T("SQLite（Android 原生数据库）的架构设计和查询优化。", "Schema design and query tuning for SQLite — the native Android database."),
      skills: ["sqlite-optimizer", "schema-design"],
      tags: ["SQLite", "SQL", "数据库"]
    },
    {
      id: "security-audit",
      name: "Security Audit & Hardening",
      desc: T("根据 OWASP Top 10 标准、依赖性审计和令牌/密钥泄漏扫描程序搜索漏洞。", "OWASP Top 10 vulnerability checks, dependency security scanning and secret leak detection."),
      skills: ["security-review", "secret-scanner"],
      tags: ["安全", "OWASP", "秘密"]
    },
    {
      id: "git-advanced",
      name: "Git Automation & Conventional Flow",
      desc: T("语义提交、常规提交和拉取请求清单准备的标准。", "Semantic conventional commits automation and structured pull request reviews."),
      skills: ["git-conventional-commits", "git-pr-review"],
      tags: ["Git", "PR", "工作流"]
    },
    {
      id: "antigravity-sdk",
      name: "Google Antigravity SDK",
      desc: T("使用 Antigravity Python SDK 构建 AI 智能体", "Building AI agents with the Python SDK for Antigravity."),
      skills: ["antigravity-sdk-guide"],
      tags: ["Python", "SDK", "智能体"]
    },
    {
      id: "science",
      name: "Science",
      desc: T("科学任务的智能体技能选择：方法、统计、研究设计。", "Agent skill pack for scientific work: methods, statistics and research formatting."),
      skills: ["scientific-research"],
      tags: ["科学", "研究", "统计数据"]
    },
    {
      id: "firebase",
      name: "Firebase",
      desc: T("设计、创建和启动 Firebase 项目：Auth、Firestore、Functions。", "Designing, building and shipping Firebase projects: Auth, Firestore, Functions."),
      skills: ["firebase-architect", "firebase-deploy"],
      tags: ["Firebase", "Google", "后端"]
    }
  ];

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

  function syncProviders() {
    toggleProviderTools(true);
    var doneMsg = function () {
      window.__agyAlert(T("工具、技能、子智能体和说明与所有定制服务商同步！",
              "Tools, skills, subagents and instructions synchronized with all custom providers!"), undefined, undefined, true);
    };
    if (instructionsDirty) {
      saveInstructionsToDisk(function (err) {
        if (err) {
          alert(T("无法保存 AGENTS.md:", "Failed to save AGENTS.md: ") + err);
        } else {
          doneMsg();
        }
      });
    } else {
      doneMsg();
    }
  }

  /* ------------------------------------------------------------ Native bridge */
  function runOp(cmd, arg, done) {
    var b = window.AgyTools;
    if (!b || typeof b.start !== "function") {
      logText += "\n[Error] Native AgyTools bridge not available.";
      if (done) done(null);
      return;
    }
    var fullArg = arg ? (cmd + " " + arg) : cmd;
    var id;
    try {
      id = b.start("customizations", fullArg);
    } catch (e) {
      logText += "\n[Error] Failed to start customizations op: " + e;
      if (done) done(null);
      return;
    }
    if (!id || /^ERR/.test(String(id))) {
      logText += "\n[Error] Bridge error: " + id;
      if (done) done(null);
      return;
    }
    activeJobs++;
    render();

    // Per-job polling: concurrent ops (status + read-instructions on mount)
    // must NOT cancel each other's timers — each job owns its own timer and log.
    var deadline = Date.now() + 90000;
    var localJobLog = "";
    (function poll() {
      var r = {};
      try { r = JSON.parse(b.read(id) || "{}"); } catch (e) {}
      if (r.log) localJobLog = r.log;
      if (r.rc !== undefined && r.rc !== "") {
        delete pollTimers[id];
        activeJobs = Math.max(0, activeJobs - 1);
        if (localJobLog) logText = localJobLog;
        if (String(r.rc).trim() === "0") parseLog(localJobLog, cmd);
        if (done) done(r);
        render();
        return;
      }
      if (Date.now() > deadline) {
        delete pollTimers[id];
        activeJobs = Math.max(0, activeJobs - 1);
        logText += "\n[Error] Operation timed out: " + cmd;
        if (done) done({ rc: "124", log: localJobLog });
        render();
        return;
      }
      pollTimers[id] = setTimeout(poll, 400);
    })();
  }

  function parseLog(txt, cmd) {
    if (!txt) return;

    if (cmd === "read-instructions") {
      var sIdx = txt.indexOf("@@cust_instr_start");
      var eIdx = txt.indexOf("@@cust_instr_end");
      if (sIdx >= 0 && eIdx > sIdx) {
        var body = txt.slice(sIdx + "@@cust_instr_start".length, eIdx).trim();
        instructionsText = body;
        instructionsLoaded = true;
      }
      return;
    }

    if (cmd === "read-skill") {
      var mData = /^@@cust_skill_data (.*)$/m.exec(txt);
      if (mData) {
        var dParts = mData[1].split("|");
        var dName = dParts[0];
        var dDesc = fromB64(dParts[1] || "");
        var dBody = fromB64(dParts[2] || "");
        if (viewModal.open && viewModal.skill) {
          viewModal.skill.desc = dDesc || viewModal.skill.desc;
          viewModal.skill.body = dBody;
          viewModal.loading = false;
        }
        if (skillModal.open) {
          skillModal.desc = dDesc || skillModal.desc;
          skillModal.body = dBody;
        }
      }
      return;
    }

    if (cmd === "read-agent") {
      var mAg = /^@@cust_agent_data (.*)$/m.exec(txt);
      if (mAg) {
        var aParts = mAg[1].split("|");
        var aName = aParts[0];
        var aTitle = fromB64(aParts[1] || "");
        var aDesc = fromB64(aParts[2] || "");
        var aModel = aParts[3] || "inherit";
        var aWrite = aParts[4] === "1";
        var aMcp = aParts[5] === "1";
        var aSub = aParts[6] === "1";
        var aBody = fromB64(aParts[7] || "");
        if (viewAgentModal.open && viewAgentModal.agent) {
          viewAgentModal.agent.title = aTitle || viewAgentModal.agent.title;
          viewAgentModal.agent.desc = aDesc || viewAgentModal.agent.desc;
          viewAgentModal.agent.model = aModel;
          viewAgentModal.agent.write = aWrite;
          viewAgentModal.agent.mcp = aMcp;
          viewAgentModal.agent.sub = aSub;
          viewAgentModal.agent.body = aBody;
          viewAgentModal.loading = false;
        }
        if (agentModal.open) {
          agentModal.title = aTitle || agentModal.title;
          agentModal.desc = aDesc || agentModal.desc;
          agentModal.model = aModel;
          agentModal.write = aWrite;
          agentModal.mcp = aMcp;
          agentModal.sub = aSub;
          agentModal.body = aBody;
        }
      }
      return;
    }

    var newSkills = [];
    var newPlugins = [];
    var newAgents = [];

    txt.split("\n").forEach(function (line) {
      var m;
      if ((m = /^@@cust_skill (.*)$/.exec(line))) {
        var parts = m[1].split("|");
        if (parts.length >= 6) {
          newSkills.push({
            type: parts[0],
            name: parts[1],
            plugin: parts[2],
            enabled: parts[3] === "1",
            path: parts[4],
            desc: parts[5]
          });
        }
      } else if ((m = /^@@cust_plugin (.*)$/.exec(line))) {
        var parts = m[1].split("|");
        if (parts.length >= 7) {
          newPlugins.push({
            name: parts[0],
            title: parts[1] || parts[0],
            enabled: parts[2] === "1",
            skillsCount: parseInt(parts[3], 10) || 0,
            hasRules: parts[4] === "1",
            hasMcp: parts[5] === "1",
            desc: parts[6]
          });
        }
      } else if ((m = /^@@cust_agent (.*)$/.exec(line))) {
        var parts = m[1].split("|");
        if (parts.length >= 10) {
          newAgents.push({
            type: parts[0],
            name: parts[1],
            title: parts[2] || parts[1],
            model: parts[3] || "inherit",
            write: parts[4] === "1",
            mcp: parts[5] === "1",
            sub: parts[6] === "1",
            enabled: parts[7] === "1",
            path: parts[8],
            desc: parts[9]
          });
        }
      }
    });

    if (cmd === "status" || cmd === "list" || cmd === "refresh") {
      skills = newSkills;
      plugins = newPlugins;
      agents = newAgents;
    } else {
      if (newSkills.length > 0) skills = newSkills;
      if (newPlugins.length > 0) plugins = newPlugins;
      if (newAgents.length > 0) agents = newAgents;
    }
  }

  function refreshStatus(done) {
    runOp("status", "", done);
  }

  function loadInstructions(done) {
    if (window.__agyAgentsStore && typeof window.__agyAgentsStore.load === "function") {
      instructionsBusy = true;
      render();
      window.__agyAgentsStore.load(function (err, text) {
        instructionsBusy = false;
        if (!err && typeof text === "string") {
          instructionsText = text;
          instructionsLoaded = true;
          instructionsDirty = false;
        }
        render();
        if (done) done(err || null, instructionsText);
      });
      return;
    }
    runOp("read-instructions", "", done);
  }

  function saveInstructionsToDisk(done) {
    var txtEl = root ? root.querySelector("#agy-cust-instr-textarea") : null;
    if (txtEl) instructionsText = txtEl.value;
    if (window.__agyAgentsStore && typeof window.__agyAgentsStore.save === "function") {
      instructionsBusy = true;
      render();
      window.__agyAgentsStore.save(instructionsText, function (err) {
        instructionsBusy = false;
        if (!err) {
          instructionsLoaded = true;
          instructionsDirty = false;
        }
        render();
        if (done) done(err || null);
      });
      return;
    }
    var b64 = toB64(instructionsText);
    runOp("save-instructions", b64, function (res) {
      var ok = !!(res && String(res.rc).trim() === "0");
      if (ok) instructionsDirty = false;
      if (done) done(ok ? null : (res ? ("rc=" + res.rc) : "bridge error"));
    });
  }

  function resetInstructionsToDisk(done) {
    if (window.__agyAgentsStore && typeof window.__agyAgentsStore.reset === "function") {
      instructionsBusy = true;
      render();
      window.__agyAgentsStore.reset(function (err, text) {
        instructionsBusy = false;
        if (!err && typeof text === "string") {
          instructionsText = text;
          instructionsLoaded = true;
          instructionsDirty = false;
        }
        render();
        if (done) done(err || null);
      });
      return;
    }
    runOp("reset-instructions", "", function () {
      loadInstructions(done);
    });
  }

  function dismissSettingsSheet() {
    try {
      var closeBtn = document.querySelector("[data-testid='sheet-close']，按钮[aria-label='关闭']，按钮[aria-label='返回']，按钮[aria-label='关闭']");
      if (closeBtn) closeBtn.click();
    } catch (e) {}
    try {
      if (typeof window.__agyShieldClose === "function") window.__agyShieldClose();
    } catch (e) {}
    try {
      var back = document.querySelector("[data-testid='bottom-sheet-backdrop']");
      if (back) back.click();
    } catch (e) {}
  }

  function providerModels() {
    var specs = [];
    try { specs = window.__agyProviderSpecs ? window.__agyProviderSpecs() : []; } catch (e) { specs = []; }
    var seen = {};
    var models = [];
    (specs || []).forEach(function (spec) {
      var id = spec && (spec.modelName || spec.rawModelId);
      if (!id || seen[id]) return;
      seen[id] = true;
      var provider = spec.providerName || spec.provider || "";
      models.push({ id: id, label: (provider ? provider + " · " : "") + (spec.label || id) });
    });
    return models;
  }

  function modelChoices(current) {
    var choices = [
      ["inherit", T("继承 — 当前聊天模型", "inherit — current chat model")],
      ["pro", T("亲强内核模型", "pro — strong built-in model")],
      ["flash", T("flash - 快速内核模型", "flash — fast built-in model")],
      ["flash_lite", T("flash_lite - 轻量级内核模型", "flash_lite — light built-in model")]
    ];
    providerModels().forEach(function (model) { choices.push([model.id, model.label]); });
    if (current && !choices.some(function (item) { return item[0] === current; })) choices.push([current, current]);
    return choices;
  }

  function invokeSubagentInChat(ag) {
    if (!ag) return;
    dismissSettingsSheet();
    var promptText = "@" + ag.name + " ";
    if (ag.model && ag.model !== "inherit") promptText += "(model: " + ag.model + ") ";
    setTimeout(function () {
      if (typeof window.__agyInsertIntoChat === "function") {
        window.__agyInsertIntoChat(promptText, false);
        return;
      }
      try {
        navigator.clipboard.writeText(promptText);
      } catch (e) {}
    }, 150);
  }

  /* ------------------------------------------------------------ Filtering */
  function getFilteredSkills() {
    var q = searchQuery.toLowerCase().trim();
    return skills.filter(function (s) {
      if (skillFilter === "user" && s.type !== "user") return false;
      if (skillFilter === "plugin" && s.type !== "plugin") return false;
      if (skillFilter === "builtin" && s.type !== "builtin") return false;

      if (q) {
        var match = s.name.toLowerCase().indexOf(q) >= 0 ||
                    s.desc.toLowerCase().indexOf(q) >= 0 ||
                    s.plugin.toLowerCase().indexOf(q) >= 0;
        if (!match) return false;
      }
      return true;
    });
  }

  /* ------------------------------------------------------------ Render */
  function render() {
    if (!root) return;
    var provTools = isProviderToolsEnabled();
    var isBusy = activeJobs > 0;

    var html = '';

    // Header
    html += '<div class="agy-cust-header">';
    html += '  <div class="agy-cust-title">' + esc(T("用户设置和定制", "User Customizations & Skills")) + '</div>';
    html += '  <div class="agy-cust-sub">' + esc(T("管理程序技能（Skills）、子智能体（Subagents）、全局指令（AGENTS.md）和插件。", "Manage procedural skills, subagents, global agent rules (AGENTS.md) and plugins.")) + '</div>';
    html += '</div>';

    // Provider Integration Banner
    html += '<div class="agy-cust-banner">';
    html += '  <div class="agy-cust-banner-info">';
    html += '    <div class="agy-cust-banner-title">' + esc(T("定制服务商的端到端支持", "Custom Providers Integration")) + '</div>';
    html += '    <div class="agy-cust-banner-desc">' + esc(T("将技能、子智能体、指令和工具转移到第三方神经网络（OpenAI、Claude、DeepSeek）。", "Forward active skills, subagents, rules and tools to third-party LLMs (OpenAI, Claude, DeepSeek).")) + '</div>';
    html += '  </div>';
    html += '  <div style="display: flex; align-items: center; gap: 8px;">';
    html += '    <button class="agy-cust-btn sm secondary" data-act="sync-providers">' + esc(T("同步", "Sync All")) + '</button>';
    html += '    <label class="agy-mcp-switch">';
    html += '      <input type="checkbox" data-act="toggle-prov" ' + (provTools ? 'checked' : '') + '>';
    html += '      <span class="agy-mcp-slider"></span>';
    html += '    </label>';
    html += '  </div>';
    html += '</div>';

    // Segmented Navigation Tabs
    html += '<div class="agy-cust-tabs">';
    html += '  <button class="agy-cust-tab ' + (activeTab === "skills" ? "active" : "") + '" data-tab="skills">';
    html += '    ' + '<span>' + esc(T("技能", "Skills")) + '</span><span class="agy-cust-tab-count">(' + skills.length + ')</span>';
    html += '  </button>';
    html += '  <button class="agy-cust-tab ' + (activeTab === "subagents" ? "active" : "") + '" data-tab="subagents">';
    html += '    ' + '<span>' + esc(T("子智能体", "Subagents")) + '</span><span class="agy-cust-tab-count">(' + agents.length + ')</span>';
    html += '  </button>';
    html += '  <button class="agy-cust-tab ' + (activeTab === "instructions" ? "active" : "") + '" data-tab="instructions">';
    html += '    ' + '<span>' + esc(T("指令", "Instructions")) + '</span><span class="agy-cust-tab-count">(AGENTS.md)</span>';
    html += '  </button>';
    html += '  <button class="agy-cust-tab ' + (activeTab === "plugins" ? "active" : "") + '" data-tab="plugins">';
    html += '    ' + '<span>' + esc(T("插件", "Plugins")) + '</span><span class="agy-cust-tab-count">(' + plugins.length + ')</span>';
    html += '  </button>';
    html += '</div>';

    // ------------------------------------------------------------ TAB 1: Skills
    if (activeTab === "skills") {
      html += '<div class="agy-cust-section">';

      // Toolbar
      html += '<div class="agy-cust-toolbar">';
      html += '  <div class="agy-cust-search-wrap">';
      html += '    <span class="agy-cust-search-icon"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.35-4.35"/></svg></span>';
      html += '    <input type="text" class="agy-cust-search-input" data-act="search-skills" value="' + esc(searchQuery) + '" placeholder="' + esc(T("按名称或描述搜索技能...", "Search skills by name or description...")) + '">';
      html += '  </div>';

      var userCount = skills.filter(function (s) { return s.type === "user"; }).length;
      var pluginCount = skills.filter(function (s) { return s.type === "plugin"; }).length;
      var builtinCount = skills.filter(function (s) { return s.type === "builtin"; }).length;

      html += '  <div class="agy-cust-filter-bar">';
      html += '    <button class="agy-cust-filter-pill ' + (skillFilter === "all" ? "active" : "") + '" data-filter="all">' + esc(T("全部 （" + skills.length + ")", "All (" + skills.length + ")")) + '</button>';
      html += '    <button class="agy-cust-filter-pill ' + (skillFilter === "user" ? "active" : "") + '" data-filter="user">' + esc(T("风俗 （" + userCount + ")", "My Skills (" + userCount + ")")) + '</button>';
      html += '    <button class="agy-cust-filter-pill ' + (skillFilter === "plugin" ? "active" : "") + '" data-filter="plugin">' + esc(T("来自插件（" + pluginCount + ")", "From Plugins (" + pluginCount + ")")) + '</button>';
      html += '    <button class="agy-cust-filter-pill ' + (skillFilter === "builtin" ? "active" : "") + '" data-filter="builtin">' + esc(T("内置 （" + builtinCount + ")", "Built-in (" + builtinCount + ")")) + '</button>';
      html += '  </div>';
      html += '</div>';

      // Add Skill Card Button
      html += '<div class="agy-cust-add-card" data-act="open-add-skill">';
      html += '  <div>';
      html += '    <div class="agy-cust-add-title">+ ' + esc(T("创造你的技能", "Create Custom Skill")) + '</div>';
      html += '    <div class="agy-cust-add-desc">' + esc(T("针对您的代码库的特定法规、构建说明、测试或规则对智能体进行培训。", "Teach the agent custom runbooks, build steps, tests or project guidelines.")) + '</div>';
      html += '  </div>';
      html += '</div>';

      // Skills List — grouped by type (user / plugin / builtin)
      var filtered = getFilteredSkills();
      if (filtered.length === 0) {
        html += '<div style="text-align:center; padding: 24px 12px; color: var(--muted-foreground, #888); font-size: 12px;">';
        html += esc(T("没有找到技能。尝试更改过滤器或查询。", "No skills found matching query."));
        html += '<div style="display:flex;gap:8px;justify-content:center;margin-top:10px;">';
        if (searchQuery || skillFilter !== "all") html += '<button type="button" data-act="reset-skills-filter" style="min-height:32px;padding:0 12px;border-radius:8px;border:1px solid rgba(148,163,184,.35);background:transparent;color:inherit;font-size:12px;font-weight:600;cursor:pointer;">' + esc(T("清除筛选", "Reset filter")) + '</button>';
        html += '<button type="button" data-act="refresh-cust" style="min-height:32px;padding:0 12px;border-radius:8px;border:none;background:#0b84ff;color:#fff;font-size:12px;font-weight:600;cursor:pointer;">' + esc(T("更新", "Refresh")) + '</button>';
        html += '</div></div>';
      } else {
        var skillGroups = [
          { type: "user", label: T("风俗", "My Skills") },
          { type: "plugin", label: T("来自插件", "From Plugins") },
          { type: "builtin", label: T("内置", "Built-in") }
        ];
        var firstGroup = true;
        skillGroups.forEach(function (grp) {
          var items = filtered.filter(function (s) { return s.type === grp.type; });
          if (items.length === 0) return;

          html += '<div class="agy-cust-group-label"' + (firstGroup ? ' style="margin-top:0;"' : '') + '>';
          html += '  <span>' + esc(grp.label) + '</span>';
          html += '  <span class="agy-cust-group-count">' + items.length + '</span>';
          html += '</div>';
          firstGroup = false;

          html += '<div class="agy-cust-group">';
          items.forEach(function (s) {
            html += '<div class="agy-cust-row">';
            html += '  <div class="agy-cust-card-main">';
            html += '    <div class="agy-cust-card-title">';
            html += '      <span>' + esc(s.name) + '</span>';
            if (grp.type === "plugin") {
              html += '    <span class="agy-cust-badge plugin">' + esc(s.plugin) + '</span>';
            }
            html += '      <span class="agy-cust-badge ' + (s.enabled ? "on" : "off") + '">' + (s.enabled ? esc(T("积极的", "Active")) : esc(T("残疾人", "Disabled"))) + '</span>';
            html += '    </div>';
            html += '    <div class="agy-cust-card-desc">' + esc(localizeDesc(s.name, s.desc)) + '</div>';
            html += '    <div class="agy-cust-card-meta">';
            html += '      <span style="font-family:monospace; opacity:.8;">' + esc(s.path.split("/.gemini/")[1] || s.path) + '</span>';
            html += '    </div>';

            // Contextual actions
            html += '    <div class="agy-cust-card-footer" style="margin-top:8px; justify-content:flex-end;">';
            html += '      <div class="agy-cust-action-group">';
            html += '        <button class="agy-cust-btn sm secondary" data-act="view-skill" data-skill-name="' + esc(s.name) + '" data-skill-path="' + esc(s.path) + '" data-skill-type="' + esc(s.type) + '">';
            html += '          ' + esc(T("看法", "View"));
            html += '        </button>';

            if (grp.type === "builtin" || grp.type === "plugin") {
              html += '      <button class="agy-cust-btn sm secondary" data-act="copy-skill" data-skill-name="' + esc(s.name) + '" data-skill-path="' + esc(s.path) + '" title="' + esc(T("复制到~/.gemini/config/skills/进行编辑", "Copy to user skills for editing")) + '">';
              html += '        ' + esc(T("复制", "Copy"));
              html += '      </button>';
            } else if (grp.type === "user") {
              html += '      <button class="agy-cust-btn sm secondary" data-act="edit-skill" data-skill-name="' + esc(s.name) + '" data-skill-path="' + esc(s.path) + '">';
              html += '        ' + esc(T("编辑", "Edit"));
              html += '      </button>';
              html += '      <button class="agy-cust-btn sm danger" data-act="delete-skill" data-skill="' + esc(s.name) + '">';
              html += '        ' + esc(T("卸载", "Delete"));
              html += '      </button>';
            }
            html += '      </div>';
            html += '    </div>';

            html += '  </div>';
            html += '  <label class="agy-mcp-switch">';
            html += '    <input type="checkbox" data-act="toggle-skill" data-skill="' + esc(s.name) + '" ' + (s.enabled ? "checked" : "") + ' ' + (isBusy ? "disabled" : "") + '>';
            html += '    <span class="agy-mcp-slider"></span>';
            html += '  </label>';
            html += '</div>';
          });
          html += '</div>';
        });
      }

      html += '</div>';
    }

    // ------------------------------------------------------------ TAB 2: Subagents (Субагенты)
    if (activeTab === "subagents") {
      html += '<div class="agy-cust-section">';

      html += '<div style="margin-bottom: 10px;">';
      html += '  <div style="font-weight:600; font-size:13px; color:var(--foreground);">' + esc(T("自治子智能体", "Autonomous Subagents")) + '</div>';
      html += '  <div style="font-size:11.5px; color:var(--muted-foreground,#888); margin-top:2px; line-height:1.4;">' + esc(T("子智能体在自己的上下文中与主智能体并行运行。主智能体可以从 ~/.gemini/config/agents/. 调用内置子智能体（自身、研究、图像生成器）和您的专用子智能体", "Subagents run in isolated contexts in parallel with the main agent. Supports both built-in subagents and custom roles stored in ~/.gemini/config/agents/.")) + '</div>';
      html += '</div>';

      // Create Custom Subagent Card Button
      html += '<div class="agy-cust-add-card" data-act="open-add-agent">';
      html += '  <div>';
      html += '    <div class="agy-cust-add-title">+ ' + esc(T("创建您自己的子智能体", "Create Custom Subagent")) + '</div>';
      html += '    <div class="agy-cust-add-desc">' + esc(T("每个子智能体都有自己的模型：评论、测试和文档的角色不共享相同的调用。", "Each subagent keeps its own model, so review, tests and docs are not the same call.")) + '</div>';
      html += '  </div>';
      html += '</div>';

      html += '<div class="agy-cust-add-card" data-act="assign-models">';
      html += '  <div>';
      html += '    <div class="agy-cust-add-title">' + esc(T("将模型划分为角色", "Split models across roles")) + '</div>';
      html += '    <div class="agy-cust-add-desc">' + esc(T("将不同的提供者模型分配给已创建的子智能体。至少需要两个模型。", "Assign different provider models to existing subagents. At least two models are required.")) + '</div>';
      html += '  </div>';
      html += '</div>';

      var agentGroups = [
        { type: "user", label: T("用户子智能体", "Custom Subagents") },
        { type: "builtin", label: T("内置系统子智能体", "Built-in System Subagents") }
      ];
      var firstAgGroup = true;
      agentGroups.forEach(function (grp) {
        var items = agents.filter(function (a) { return a.type === grp.type; });
        if (items.length === 0) return;

        html += '<div class="agy-cust-group-label"' + (firstAgGroup ? ' style="margin-top:0;"' : '') + '>';
        html += '  <span>' + esc(grp.label) + '</span>';
        html += '  <span class="agy-cust-group-count">' + items.length + '</span>';
        html += '</div>';
        firstAgGroup = false;

        html += '<div class="agy-cust-group">';
        items.forEach(function (ag) {
          var isBuiltin = ag.type === "builtin";
          html += '<div class="agy-cust-row">';
          html += '  <div class="agy-cust-card-main">';
          html += '    <div class="agy-cust-card-title">';
          html += '      <span>' + esc(ag.title || ag.name) + '</span>';
          html += '      <span class="agy-cust-badge ' + (isBuiltin ? "builtin" : "user") + '" style="font-family:monospace;">' + esc(ag.name) + '</span>';
          html += '      <span class="agy-cust-badge ' + (ag.enabled ? "on" : "off") + '">' + (ag.enabled ? esc(T("积极的", "Active")) : esc(T("残疾人", "Disabled"))) + '</span>';
          html += '    </div>';
          html += '    <div class="agy-cust-card-desc">' + esc(localizeDesc(ag.name, ag.desc)) + '</div>';
          html += '    <div class="agy-cust-card-meta" style="display:flex; flex-wrap:wrap; gap:5px; margin-top:5px;">';
          html += '      <span class="agy-cust-badge plugin">' + esc(T("模型：", "Model: ") + ag.model) + '</span>';
          html += '      <span class="agy-cust-badge ' + (ag.write ? "on" : "builtin") + '">' + esc(ag.write ? T("录音及终端", "Write & Terminal") : T("只读", "Read-only")) + '</span>';
          if (ag.mcp) {
            html += '    <span class="agy-cust-badge user">MCP</span>';
          }
          if (ag.sub) {
            html += '    <span class="agy-cust-badge plugin">' + esc(T("嵌套子智能体", "Nested Subagents")) + '</span>';
          }
          html += '    </div>';

          html += '    <div class="agy-cust-card-footer" style="margin-top:8px; justify-content:flex-end;">';
          html += '      <div class="agy-cust-action-group">';
          html += '        <button class="agy-cust-btn sm primary" data-act="invoke-agent" data-agent-name="' + esc(ag.name) + '">';
          html += '          ' + esc(T("在聊天中打电话", "Invoke in Chat"));
          html += '        </button>';
          html += '        <button class="agy-cust-btn sm secondary" data-act="view-agent" data-agent-name="' + esc(ag.name) + '" data-agent-path="' + esc(ag.path) + '">';
          html += '          ' + esc(T("看法", "View"));
          html += '        </button>';
          if (!isBuiltin) {
            html += '      <button class="agy-cust-btn sm secondary" data-act="edit-agent" data-agent-name="' + esc(ag.name) + '" data-agent-path="' + esc(ag.path) + '">';
            html += '        ' + esc(T("编辑", "Edit"));
            html += '      </button>';
            html += '      <button class="agy-cust-btn sm danger" data-act="delete-agent" data-agent-name="' + esc(ag.name) + '">';
            html += '        ' + esc(T("卸载", "Delete"));
            html += '      </button>';
          }
          html += '      </div>';
          html += '    </div>';
          html += '  </div>';

          if (!isBuiltin) {
            html += '  <label class="agy-mcp-switch">';
            html += '    <input type="checkbox" data-act="toggle-agent" data-agent="' + esc(ag.name) + '" ' + (ag.enabled ? "checked" : "") + ' ' + (isBusy ? "disabled" : "") + '>';
            html += '    <span class="agy-mcp-slider"></span>';
            html += '  </label>';
          }
          html += '</div>';
        });
        html += '</div>';
      });

      // 1-Click Subagent Preset Catalog
      html += '<div style="margin-top: 22px; margin-bottom: 8px;">';
      html += '  <div style="font-weight:600; font-size:13px; color:var(--foreground);">' + esc(T("现成的子智能体目录（一键安装）", "Subagent Role Catalog (1-Click Install)")) + '</div>';
      html += '  <div style="font-size:11.5px; color:var(--muted-foreground,#888); margin-top:2px; line-height:1.4;">' + esc(T("用于代码审查、Android 调试、安全审计、测试和文档的现成专用子智能体。", "Pre-configured specialized subagents for code review, Android debugging, security auditing, testing and documentation.")) + '</div>';
      html += '</div>';

      html += '<div class="agy-cust-preset-grid">';
      CATALOG_AGENTS.forEach(function (pa) {
        var isInstalled = agents.some(function (a) { return a.name === pa.id; });
        html += '<div class="agy-cust-preset-card">';
        html += '  <div>';
        html += '    <div class="agy-cust-preset-header">';
        html += '      <div class="agy-cust-preset-title">' + esc(pa.title) + '</div>';
        if (isInstalled) {
          html += '    <span class="agy-cust-badge on">' + esc(T("已安装", "Installed")) + '</span>';
        }
        html += '    </div>';
        html += '    <div class="agy-cust-preset-desc">' + esc(pa.desc) + '</div>';
        html += '    <div class="agy-cust-preset-tags">';
        pa.tags.forEach(function (t) {
          html += '    <span class="agy-cust-preset-tag">' + esc(tagText(t)) + '</span>';
        });
        html += '    </div>';
        html += '  </div>';
        html += '  <div class="agy-cust-preset-footer">';
        html += '    <span style="font-size:11px; font-family:monospace; color:var(--muted-foreground,#888);">' + esc(pa.id) + '</span>';
        html += '    <button class="agy-cust-btn sm ' + (isInstalled ? "secondary" : "primary") + '" data-act="install-preset-agent" data-agent-id="' + esc(pa.id) + '" ' + (isBusy ? "disabled" : "") + '>';
        html += '      ' + esc(isInstalled ? T("重新安装", "Reinstall") : T("安装", "Install"));
        html += '    </button>';
        html += '  </div>';
        html += '</div>';
      });
      html += '</div>';

      html += '</div>';
    }

    // ------------------------------------------------------------ TAB 3: Instructions (AGENTS.md)
    if (activeTab === "instructions") {
      var instrDisabled = isBusy || instructionsBusy;
      html += '<div class="agy-cust-section">';

      html += '<div style="margin-bottom: 10px;">';
      html += '  <div style="font-weight:600; font-size:13px; color:var(--foreground); display:flex; align-items:center; gap:6px;">';
      if (instructionsDirty) {
        html += '    <span style="width:8px;height:8px;border-radius:999px;background:#f59e0b;display:inline-block;flex:none;" title="' + esc(T("有未保存的更改", "Unsaved changes")) + '"></span>';
      }
      html += '    <span>' + esc(T("全局用户说明 (AGENTS.md)", "Global User Instructions (AGENTS.md)")) + '</span>';
      html += '  </div>';
      html += '  <div style="font-size:11.5px; color:var(--muted-foreground,#888); margin-top:2px; line-height:1.4;">' + esc(T("这些说明在每个对话框中智能体系统提示符的开头加载，并且对标准模型和所有自定义模型均有效。", "These instructions are injected into the agent system prompt for every conversation, applying to standard and custom models.")) + '</div>';
      html += '</div>';

      // Presets
      html += '<div class="agy-cust-presets">';
      html += '  <span style="font-size:11px; color:var(--muted-foreground,#888); align-self:center;">' + esc(T("快速规则：", "Quick rules:")) + '</span>';
      html += '  <button class="agy-cust-preset-pill" data-preset="concise">+ ' + esc(T("简短而简洁的答案", "Concise answers")) + '</button>';
      html += '  <button class="agy-cust-preset-pill" data-preset="strict">+ ' + esc(T("强类型和测试", "Strict types & tests")) + '</button>';
      html += '  <button class="agy-cust-preset-pill" data-preset="russian">+ ' + esc(T("俄语和评论", "Russian language only")) + '</button>';
      html += '</div>';

      // Pending document import bar (Replace / Append / Cancel)
      if (pendingInstrDoc) {
        var fmtSz = (window.__agyAgentsStore && window.__agyAgentsStore.formatBytes)
          ? window.__agyAgentsStore.formatBytes(pendingInstrDoc.size || 0)
          : String(pendingInstrDoc.size || 0) + " B";
        html += '<div style="display:flex; flex-wrap:wrap; align-items:center; gap:8px; padding:10px 12px; margin-bottom:10px; border-radius:10px; background:color-mix(in srgb, var(--primary, #0b84ff) 14%, transparent); border:1px solid color-mix(in srgb, var(--primary, #0b84ff) 38%, transparent); font-size:12px;">';
        html += '  <span style="flex:1; min-width:140px;">' + esc(T("文档「" + pendingInstrDoc.name + "» (" + fmtSz + "):", "Document \"" + pendingInstrDoc.name + "\" (" + fmtSz + "):")) + '</span>';
        html += '  <button class="agy-cust-btn sm primary" data-act="instr-imp-replace">' + esc(T("代替", "Replace")) + '</button>';
        html += '  <button class="agy-cust-btn sm secondary" data-act="instr-imp-append">' + esc(T("到最后", "Append")) + '</button>';
        html += '  <button class="agy-cust-btn sm secondary" data-act="instr-imp-cancel">' + esc(T("正在取消", "Cancel")) + '</button>';
        html += '</div>';
      }

      // Textarea Editor
      var len = instructionsText.length;
      var lines = instructionsText ? instructionsText.split("\n").length : 0;

      html += '<div class="agy-cust-editor-wrap">';
      html += '  <textarea class="agy-cust-editor" id="agy-cust-instr-textarea" placeholder="' + esc(T("加载说明...", "Loading instructions...")) + '">' + esc(instructionsText) + '</textarea>';
      html += '  <div style="display:flex; justify-content:space-between; align-items:center; font-size:11px; color:var(--muted-foreground,#888);">';
      html += '    <span>' + esc(T("人物：" + len + "|线：" + lines, "Chars: " + len + " | Lines: " + lines)) + (instructionsDirty ? " · " + esc(T("未保存", "unsaved")) : "") + '</span>';
      html += '    <span style="font-family:monospace;">~/.gemini/config/AGENTS.md</span>';
      html += '  </div>';
      html += '</div>';

      // Actions
      html += '<div style="display:flex; gap:8px; margin-top:14px; flex-wrap:wrap;">';
      html += '  <button class="agy-cust-btn primary" data-act="save-instructions" ' + (instrDisabled ? "disabled" : "") + '>';
      html += '    ' + esc(T("保存说明", "Save Instructions"));
      html += '  </button>';
      html += '  <button class="agy-cust-btn secondary" data-act="import-instructions" ' + (instrDisabled ? "disabled" : "") + '>';
      html += '    ' + esc(T("上传文件", "Load Document"));
      html += '  </button>';
      html += '  <button class="agy-cust-btn secondary" data-act="reset-instructions" ' + (instrDisabled ? "disabled" : "") + '>';
      html += '    ' + esc(T("恢复默认的Android规则", "Restore Default Android Rules"));
      html += '  </button>';
      html += '  <button class="agy-cust-btn secondary" data-act="reload-instructions" ' + (instrDisabled ? "disabled" : "") + '>';
      html += '    ' + esc(T("从文件更新", "Reload from Disk"));
      html += '  </button>';
      html += '</div>';

      html += '</div>';
    }

    // ------------------------------------------------------------ TAB 4: Plugins
    if (activeTab === "plugins") {
      html += '<div class="agy-cust-section">';

      html += '<div style="margin-bottom: 12px;">';
      html += '  <div style="font-weight:600; font-size:13px; color:var(--foreground);">' + esc(T("已安装的插件", "Installed Plugins")) + '</div>';
      html += '  <div style="font-size:11.5px; color:var(--muted-foreground,#888); margin-top:2px; line-height:1.4;">' + esc(T("这些插件结合了 MCP 主题技能、规则和工具。它们可以即时打开和关闭。", "Plugins bundle procedural skills, rules and MCP servers. You can toggle them on or off.")) + '</div>';
      html += '</div>';

      // Installed Plugins list
      if (plugins.length === 0) {
        html += '<div style="text-align:center; padding: 18px; color: var(--muted-foreground, #888); font-size:12px; background:color-mix(in srgb, var(--foreground, #888) 3%, transparent); border-radius:10px;">';
        html += esc(T("~/.gemini/config/plugins 未找到插件", "No plugins found in ~/.gemini/config/plugins"));
        html += '<div style="margin-top:10px;"><button type="button" data-act="refresh-cust" style="min-height:32px;padding:0 12px;border-radius:8px;border:none;background:#0b84ff;color:#fff;font-size:12px;font-weight:600;cursor:pointer;">' + esc(T("更新", "Refresh")) + '</button></div></div>';
      } else {
        html += '<div class="agy-cust-group">';
        plugins.forEach(function (p) {
          var isSystem = (p.name === "android-cli-plugin" || p.name === "flutter" || p.name === "modern-web-guidance-plugin");

          html += '<div class="agy-cust-row">';
          html += '  <div class="agy-cust-card-main">';
          html += '    <div class="agy-cust-card-title">';
          html += '      <span>' + esc(p.title || p.name) + '</span>';
          html += '      <span class="agy-cust-badge ' + (p.enabled ? "on" : "off") + '">' + (p.enabled ? esc(T("启用", "Active")) : esc(T("残疾人", "Disabled"))) + '</span>';
          if (isSystem) {
            html += '    <span class="agy-cust-badge builtin">' + esc(T("系统", "System")) + '</span>';
          }
          html += '    </div>';
          html += '    <div class="agy-cust-card-desc">' + esc(localizeDesc(p.name, p.desc)) + '</div>';
          html += '    <div class="agy-cust-card-meta">';
          html += '      <span class="agy-cust-badge plugin">' + esc(T(p.skillsCount + "技能", p.skillsCount + " skills")) + '</span>';
          if (p.hasRules) html += '      <span class="agy-cust-badge user">' + esc(T("AGENTS 规则.md", "AGENTS.md rules")) + '</span>';
          if (p.hasMcp) html += '      <span class="agy-cust-badge builtin">' + esc(T("MCP 服务器", "MCP Servers")) + '</span>';
          html += '    </div>';

          if (!isSystem) {
            html += '  <div style="margin-top:8px;">';
            html += '    <button class="agy-cust-btn sm danger" data-act="uninstall-plugin" data-plugin="' + esc(p.name) + '">';
            html += '      ' + esc(T("删除插件", "Uninstall Plugin"));
            html += '    </button>';
            html += '  </div>';
          }

          html += '  </div>';
          html += '  <label class="agy-mcp-switch">';
          html += '    <input type="checkbox" data-act="toggle-plugin" data-plugin="' + esc(p.name) + '" ' + (p.enabled ? "checked" : "") + ' ' + (isBusy ? "disabled" : "") + '>';
          html += '    <span class="agy-mcp-slider"></span>';
          html += '  </label>';
          html += '</div>';
        });
        html += '</div>';
      }

      // Add custom plugin button
      html += '<div style="margin-top:12px;">';
      html += '  <button class="agy-cust-btn sm secondary" data-act="open-add-plugin">';
      html += '    + ' + esc(T("创建您自己的插件...", "Create custom plugin..."));
      html += '  </button>';
      html += '</div>';

      // -------------------------------------------------------- Marketplace Catalog
      html += '<div style="margin-top: 24px; margin-bottom: 8px;">';
      html += '  <div style="font-weight:600; font-size:13px; color:var(--foreground);">' + esc(T("现成插件目录（一键安装）", "Plugin Catalog (1-Click Install)")) + '</div>';
      html += '  <div style="font-size:11.5px; color:var(--muted-foreground,#888); margin-top:2px; line-height:1.4;">' + esc(T("用于解决应用问题的技能、说明和配置集。", "Curated packs of skills, instructions and workflows ready to install with one click.")) + '</div>';
      html += '</div>';

      html += '<div class="agy-cust-preset-grid">';
      CATALOG_PLUGINS.forEach(function (preset) {
        var isInstalled = plugins.some(function (p) { return p.name === preset.id; });

        html += '<div class="agy-cust-preset-card">';
        html += '  <div>';
        html += '    <div class="agy-cust-preset-header">';
        html += '      <div class="agy-cust-preset-title">' + esc(preset.name) + '</div>';
        if (isInstalled) {
          html += '    <span class="agy-cust-badge on">' + esc(T("已安装", "Installed")) + '</span>';
        }
        html += '    </div>';
        html += '    <div class="agy-cust-preset-desc">' + esc(preset.desc) + '</div>';
        html += '    <div class="agy-cust-preset-tags">';
        preset.tags.forEach(function (t) {
          html += '    <span class="agy-cust-preset-tag">' + esc(tagText(t)) + '</span>';
        });
        html += '    </div>';
        html += '  </div>';

        html += '  <div class="agy-cust-preset-footer">';
        html += '    <span style="font-size:11px; color:var(--muted-foreground,#888);">' + esc(T(preset.skills.length + "技能", preset.skills.length + " skills")) + '</span>';
        if (isInstalled) {
          html += '  <button class="agy-cust-btn sm secondary" data-act="install-preset" data-plugin="' + esc(preset.id) + '" ' + (isBusy ? "disabled" : "") + '>';
          html += '    ' + esc(T("重新安装", "Reinstall"));
          html += '  </button>';
        } else {
          html += '  <button class="agy-cust-btn sm primary" data-act="install-preset" data-plugin="' + esc(preset.id) + '" ' + (isBusy ? "disabled" : "") + '>';
          html += '    ' + esc(T("安装", "Install"));
          html += '  </button>';
        }
        html += '  </div>';
        html += '</div>';
      });
      html += '</div>';

      html += '<div style="margin-top:20px;">';
      html += '  <button class="agy-cust-btn secondary" data-act="restart-core">';
      html += '    ' + esc(T("重启内核以应用插件", "Restart Core to Apply Plugins"));
      html += '  </button>';
      html += '</div>';

      html += '</div>';
    }

    // ------------------------------------------------------------ MODAL: View Skill Preview
    if (viewModal.open && viewModal.skill) {
      var vSkill = viewModal.skill;
      var typeTitle = vSkill.type === "user" ? T("定制技能", "User Skill") :
                     (vSkill.type === "plugin" ? T("来自插件的技能", "Plugin Skill") : T("内置技能", "Built-in Skill"));

      html += '<div class="agy-cust-modal-overlay">';
      html += '  <div class="agy-cust-modal agy-settings-form agy-cust-preview-modal">';
      html += '    <div class="agy-cust-modal-title" style="display:flex; align-items:center; justify-content:space-between; gap:8px;">';
      html += '      <span>' + esc(vSkill.name) + '</span>';
      html += '      <span class="agy-cust-badge ' + (vSkill.type === "user" ? "user" : (vSkill.type === "plugin" ? "plugin" : "builtin")) + '">' + esc(typeTitle) + '</span>';
      html += '    </div>';
      html += '    <div class="agy-cust-modal-desc" style="font-family:monospace; font-size:11px; opacity:.85;">' + esc(vSkill.path) + '</div>';

      if (vSkill.desc) {
        html += '  <div style="font-size:12px; color:var(--foreground); background:color-mix(in srgb, var(--foreground,#888) 4%, transparent); padding:8px 10px; border-radius:7px; border:1px solid var(--border,rgba(127,127,127,.2));">';
        html += '    <strong>' + esc(T("扳机：", "Trigger:")) + '</strong> ' + esc(vSkill.desc);
        html += '  </div>';
      }

      html += '    <div style="display:flex; flex-direction:column; gap:5px; margin-top:4px;">';
      html += '      <div style="font-size:11px; font-weight:600; color:var(--muted-foreground,#888);">' + esc(T("Markdown 说明（SKILL.md）：", "Markdown Instructions (SKILL.md):")) + '</div>';
      if (viewModal.loading) {
        html += '    <div class="agy-cust-code-preview" style="text-align:center; color:var(--muted-foreground,#888); padding:32px;">' + esc(T("正在加载技能内容...", "Loading skill content...")) + '</div>';
      } else {
        html += '    <div class="agy-cust-code-preview">' + esc(vSkill.body || T("（空白指令文件）", "(Empty instructions)")) + '</div>';
      }
      html += '    </div>';

      html += '    <div class="agy-cust-modal-actions" style="margin-top:10px;">';
      if (vSkill.type === "builtin" || vSkill.type === "plugin") {
        html += '    <button class="agy-cust-btn primary" data-act="copy-from-view" data-skill-path="' + esc(vSkill.path) + '" data-skill-name="' + esc(vSkill.name) + '">';
        html += '      ' + esc(T("复制到我的技能进行编辑", "Copy to My Skills to Edit"));
        html += '    </button>';
      } else if (vSkill.type === "user") {
        html += '    <button class="agy-cust-btn primary" data-act="edit-from-view" data-skill-path="' + esc(vSkill.path) + '" data-skill-name="' + esc(vSkill.name) + '">';
        html += '      ' + esc(T("编辑", "Edit"));
        html += '    </button>';
      }
      html += '      <button class="agy-cust-btn secondary" data-act="close-view-skill">' + esc(T("忽略", "Close")) + '</button>';
      html += '    </div>';
      html += '  </div>';
      html += '</div>';
    }

    // ------------------------------------------------------------ MODAL: Add / Edit Skill
    if (skillModal.open) {
      var isEdit = skillModal.mode === "edit";

      html += '<div class="agy-cust-modal-overlay">';
      html += '  <div class="agy-cust-modal agy-settings-form agy-cust-preview-modal">';
      html += '    <div class="agy-cust-modal-title">' + (isEdit ? esc(T("编辑技能", "Edit Skill")) : esc(T("添加你的技能（技能）", "Create Custom Skill"))) + '</div>';
      html += '    <div class="agy-cust-modal-desc">' + esc(T("技能存储在 ~/.gemini/config/skills/<name>/SKILL.md 中并在项目中发现。", "Skill is stored in ~/.gemini/config/skills/<name>/SKILL.md and discovered across projects.")) + '</div>';
      html += '    <div class="agy-cust-modal-form">';
      html += '      <div class="agy-cust-field">';
      html += '        <label>' + esc(T("技能 ID（拉丁语，连字符，例如：my-git-flow）", "Skill ID (lowercase, hyphens, e.g. my-git-flow)")) + '</label>';
      html += '        <input type="text" id="cust-skill-name" value="' + esc(skillModal.name) + '" placeholder="my-custom-skill" ' + (isEdit ? "readonly style='opacity:.75;'" : "") + '>';
      html += '      </div>';
      html += '      <div class="agy-cust-field">';
      html += '        <label>' + esc(T("何时使用技能（智能体触发）", "When to use (Agent trigger description)")) + '</label>';
      html += '        <input type="text" id="cust-skill-desc" value="' + esc(skillModal.desc) + '" placeholder="' + esc(T("当用户询问时使用此技能...", "Use this skill when the user asks to...")) + '">';
      html += '      </div>';
      html += '      <div class="agy-cust-field">';
      html += '        <label>' + esc(T("Markdown说明（步骤、命令、规定）", "Markdown Instructions (steps, commands, runbook)")) + '</label>';
      html += '        <textarea id="cust-skill-body" style="min-height:220px;" placeholder="# ' + esc(T("技能名称\n\n##执行步骤：\n1。检查...\n2。运行命令...", "Skill Title\n\n## Steps:\n1. Check...\n2. Run command...")) + '">' + esc(skillModal.body) + '</textarea>';
      html += '      </div>';
      html += '    </div>';
      html += '    <div class="agy-cust-modal-actions">';
      html += '      <button class="agy-cust-btn secondary" data-act="close-skill-modal">' + esc(T("正在取消", "Cancel")) + '</button>';
      html += '      <button class="agy-cust-btn primary" data-act="submit-skill-modal">' + (isEdit ? esc(T("保存更改", "Save Changes")) : esc(T("创建技能", "Create Skill"))) + '</button>';
      html += '    </div>';
      html += '  </div>';
      html += '</div>';
    }

    // ------------------------------------------------------------ MODAL: View Subagent
    if (viewAgentModal.open && viewAgentModal.agent) {
      var vAg = viewAgentModal.agent;
      html += '<div class="agy-cust-modal-overlay">';
      html += '  <div class="agy-cust-modal agy-settings-form agy-cust-preview-modal">';
      html += '    <div class="agy-cust-modal-title" style="display:flex; align-items:center; justify-content:space-between; gap:8px;">';
      html += '      <span>' + esc(vAg.title || vAg.name) + '</span>';
      html += '      <span class="agy-cust-badge ' + (vAg.type === "builtin" ? "builtin" : "user") + '" style="font-family:monospace;">' + esc(vAg.name) + '</span>';
      html += '    </div>';
      html += '    <div class="agy-cust-modal-desc" style="font-family:monospace; font-size:11px; opacity:.85;">' + esc(vAg.path) + '</div>';
      if (vAg.desc) {
        html += '  <div style="font-size:12px; color:var(--foreground); background:color-mix(in srgb, var(--foreground,#888) 4%, transparent); padding:8px 10px; border-radius:7px; border:1px solid var(--border,rgba(127,127,127,.2));">';
        html += '    <strong>' + esc(T("目的：", "Role:")) + '</strong> ' + esc(vAg.desc);
        html += '  </div>';
      }
      html += '    <div style="display:flex; flex-direction:column; gap:5px; margin-top:4px;">';
      html += '      <div style="font-size:11px; font-weight:600; color:var(--muted-foreground,#888);">' + esc(T("子智能体系统提示：", "Subagent System Prompt:")) + '</div>';
      if (viewAgentModal.loading) {
        html += '    <div class="agy-cust-code-preview" style="text-align:center; color:var(--muted-foreground,#888); padding:32px;">' + esc(T("正在加载子智能体配置...", "Loading subagent configuration...")) + '</div>';
      } else {
        html += '    <div class="agy-cust-code-preview">' + esc(vAg.body || T("（空提示）", "(Empty prompt)")) + '</div>';
      }
      html += '    </div>';
      html += '    <div class="agy-cust-modal-actions" style="margin-top:10px;">';
      html += '      <button class="agy-cust-btn primary" data-act="invoke-agent" data-agent-name="' + esc(vAg.name) + '">' + esc(T("在聊天中打电话", "Invoke in Chat")) + '</button>';
      if (vAg.type !== "builtin") {
        html += '    <button class="agy-cust-btn secondary" data-act="edit-from-view-agent" data-agent-name="' + esc(vAg.name) + '" data-agent-path="' + esc(vAg.path) + '">' + esc(T("编辑", "Edit")) + '</button>';
      }
      html += '      <button class="agy-cust-btn secondary" data-act="close-view-agent">' + esc(T("忽略", "Close")) + '</button>';
      html += '    </div>';
      html += '  </div>';
      html += '</div>';
    }

    // ------------------------------------------------------------ MODAL: Add / Edit Subagent
    if (agentModal.open) {
      var isAgEdit = agentModal.mode === "edit";
      html += '<div class="agy-cust-modal-overlay">';
      html += '  <div class="agy-cust-modal agy-settings-form agy-cust-preview-modal">';
      html += '    <div class="agy-cust-modal-title">' + (isAgEdit ? esc(T("编辑子智能体", "Edit Subagent")) : esc(T("创建您自己的子智能体", "Create Custom Subagent"))) + '</div>';
      html += '    <div class="agy-cust-modal-desc">' + esc(T("子智能体保存在~/.gemini/config/agents/<id>.md中，并自动与智能体规则同步。", "Subagent is saved in ~/.gemini/config/agents/<id>.md and synced with agent rules.")) + '</div>';
      html += '    <div class="agy-cust-modal-form">';
      html += '      <div class="agy-cust-field">';
      html += '        <label>' + esc(T("子智能体 ID（拉丁语、连字符，例如：code-reviewer）", "Subagent ID (lowercase, hyphens, e.g. code-reviewer)")) + '</label>';
      html += '        <input type="text" id="cust-agent-name" value="' + esc(agentModal.name) + '" placeholder="my-subagent" ' + (isAgEdit ? "readonly style='opacity:.75;'" : "") + '>';
      html += '      </div>';
      html += '      <div class="agy-cust-field">';
      html += '        <label>' + esc(T("显示名称（角色）", "Display Title (Role)")) + '</label>';
      html += '        <input type="text" id="cust-agent-title" value="' + esc(agentModal.title) + '" placeholder="' + esc(T("数据库架构师/代码审查员", "DB Architect / Code Reviewer")) + '">';
      html += '      </div>';
      html += '      <div class="agy-cust-field">';
      html += '        <label>' + esc(T("简要说明（何时致电该子智能体）", "Description (when to delegate to this subagent)")) + '</label>';
      html += '        <input type="text" id="cust-agent-desc" value="' + esc(agentModal.desc) + '" placeholder="' + esc(T("打电话检查代码，编写测试......", "Delegate to this subagent when...")) + '">';
      html += '      </div>';
      html += '      <div class="agy-cust-field">';
      html += '        <label>' + esc(T("子智能体模式", "Subagent Model")) + '</label>';
      html += '        <select id="cust-agent-model" style="padding:7px 10px; border-radius:7px; border:1px solid var(--border,rgba(127,127,127,.25)); background:var(--background,#1e1e1e); color:var(--foreground,#fff); font-size:12px;">';
      modelChoices(agentModal.model).forEach(function (opt) {
        html += '          <option value="' + esc(opt[0]) + '"' + (agentModal.model === opt[0] ? " selected" : "") + '>' + esc(opt[1]) + '</option>';
      });
      html += '        </select>';
      html += '      </div>';
      html += '      <div class="agy-cust-field" style="display:flex; flex-direction:column; gap:6px;">';
      html += '        <label>' + esc(T("允许的工具组", "Allowed Tool Groups")) + '</label>';
      html += '        <label style="display:flex; align-items:center; gap:8px; font-size:12px; font-weight:normal;"><input type="checkbox" id="cust-agent-write" ' + (agentModal.write ? "checked" : "") + '> ' + esc(T("允许写入文件和执行终端命令（enable_write_tools）", "Allow file edits & terminal commands (enable_write_tools)")) + '</label>';
      html += '        <label style="display:flex; align-items:center; gap:8px; font-size:12px; font-weight:normal;"><input type="checkbox" id="cust-agent-mcp" ' + (agentModal.mcp ? "checked" : "") + '> ' + esc(T("启用 MCP 服务器的使用 (enable_mcp_tools)", "Allow MCP server tools (enable_mcp_tools)")) + '</label>';
      html += '        <label style="display:flex; align-items:center; gap:8px; font-size:12px; font-weight:normal;"><input type="checkbox" id="cust-agent-sub" ' + (agentModal.sub ? "checked" : "") + '> ' + esc(T("允许生成嵌套子智能体 (enable_subagent_tools)", "Allow spawning nested subagents (enable_subagent_tools)")) + '</label>';
      html += '      </div>';
      html += '      <div class="agy-cust-field">';
      html += '        <label>' + esc(T("子智能体系统提示符（Markdown）", "Subagent System Prompt (Markdown)")) + '</label>';
      html += '        <textarea id="cust-agent-body" style="min-height:190px;" placeholder="# ' + esc(T("子智能体的作用\n\n您是一名专门的子智能体...\n\n## 操作规则：\n1。 ...", "Subagent Role\n\nYou are a specialized subagent...")) + '">' + esc(agentModal.body) + '</textarea>';
      html += '      </div>';
      html += '    </div>';
      html += '    <div class="agy-cust-modal-actions">';
      html += '      <button class="agy-cust-btn secondary" data-act="close-agent-modal">' + esc(T("正在取消", "Cancel")) + '</button>';
      html += '      <button class="agy-cust-btn primary" data-act="submit-agent-modal">' + (isAgEdit ? esc(T("保存子智能体", "Save Subagent")) : esc(T("创建子智能体", "Create Subagent"))) + '</button>';
      html += '    </div>';
      html += '  </div>';
      html += '</div>';
    }

    // ------------------------------------------------------------ MODAL: Add Custom Plugin
    if (addPluginModal.open) {
      html += '<div class="agy-cust-modal-overlay">';
      html += '  <div class="agy-cust-modal agy-settings-form">';
      html += '    <div class="agy-cust-modal-title">' + esc(T("创建您自己的插件", "Create Custom Plugin")) + '</div>';
      html += '    <div class="agy-cust-modal-desc">' + esc(T("插件将在 ~/.gemini/config/plugins/<id> 中与 plugin.json 和 Skills/ 文件夹一起搭建。", "Plugin will be scaffolded in ~/.gemini/config/plugins/<id> with plugin.json and skills/ folder.")) + '</div>';
      html += '    <div class="agy-cust-modal-form">';
      html += '      <div class="agy-cust-field">';
      html += '        <label>' + esc(T("插件 ID（拉丁语，例如：my-tools-plugin）", "Plugin ID (lowercase, hyphens, e.g. my-tools-plugin)")) + '</label>';
      html += '        <input type="text" id="cust-plugin-name" placeholder="my-tools-plugin">';
      html += '      </div>';
      html += '      <div class="agy-cust-field">';
      html += '        <label>' + esc(T("插件说明", "Plugin Description")) + '</label>';
      html += '        <input type="text" id="cust-plugin-desc" placeholder="' + esc(T("一套工具和规则...", "Bundle of tools and runbooks for...")) + '">';
      html += '      </div>';
      html += '    </div>';
      html += '    <div class="agy-cust-modal-actions">';
      html += '      <button class="agy-cust-btn secondary" data-act="close-add-plugin">' + esc(T("正在取消", "Cancel")) + '</button>';
      html += '      <button class="agy-cust-btn primary" data-act="submit-add-plugin">' + esc(T("创建插件", "Create Plugin")) + '</button>';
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
      if (activeTab === "instructions" && !instructionsDirty) {
        loadInstructions();
      }
      render();
      return;
    }

    var fp = e.target.closest("[data-filter]");
    if (fp) {
      skillFilter = fp.getAttribute("data-filter");
      render();
      return;
    }

    var btn = e.target.closest("[data-act]");
    if (!btn) {
      // Check preset click
      var pr = e.target.closest("[data-preset]");
      if (pr) {
        var pType = pr.getAttribute("data-preset");
        var appendStr = "";
        if (pType === "concise") {
          appendStr = T(
            "\n\n## 简洁规则\n- 回答极其简洁、结构化且直击问题要点。\n- 不要重复问题的措辞并避免模板介绍性短语。\n",
            "\n\n## Brevity rule\n- Answer as concisely as possible, well structured and straight to the point.\n- Do not restate the question and avoid boilerplate lead-in phrases.\n"
          );
        } else if (pType === "strict") {
          appendStr = T(
            "\n\n## 强大的开发\n - 始终使用强类型、错误检查并编写可用于生产的代码。\n - 维护文档和现有注释的完整性。\n",
            "\n\n## Strict engineering\n- Always use strict typing, error handling and ship production-ready code.\n- Preserve documentation integrity and all existing comments.\n"
          );
        } else if (pType === "russian") {
          appendStr = T(
            "\n\n## 沟通语言\n - 始终用俄语沟通、解释和评论代码，标准系统标识符除外。\n",
            "\n\n## Communication language\n- Always communicate, explain and comment code in English, except for standard system identifiers.\n"
          );
        }
        var txtArea = root.querySelector("#agy-cust-instr-textarea");
        if (txtArea) {
          instructionsText = (txtArea.value || "") + appendStr;
          instructionsDirty = true;
          render();
        }
        return;
      }
      return;
    }

    var act = btn.getAttribute("data-act");

    if (act === "reset-skills-filter") { searchQuery = ""; skillFilter = "all"; render(); return; }
    if (act === "refresh-cust") { refreshStatus(); return; }
    if (act === "sync-providers") {
      syncProviders();
      return;
    }

    // Subagent actions
    if (act === "assign-models") {
      var chosen = providerModels();
      if (chosen.length < 2) {
        alert(T("您至少需要两个提供者模型，否则没有什么可以区分角色。", "At least two provider models are required."));
        return;
      }
      runOp("assign-models", chosen.map(function (model) { return model.id; }).join("|"), function () {
        refreshStatus(function () {
          alert(T("子智能体被分配不同的模型。", "Subagents now use different models."));
        });
      });
      return;
    }

    if (act === "open-add-agent") {
      agentModal = { open: true, mode: "create", name: "", title: "", desc: "", model: "inherit", write: true, mcp: true, sub: false, body: "" };
      render();
      return;
    }

    if (act === "close-agent-modal") {
      agentModal.open = false;
      render();
      return;
    }

    if (act === "view-agent") {
      var aPath = btn.getAttribute("data-agent-path");
      var aName = btn.getAttribute("data-agent-name");
      var aFound = agents.find(function (a) { return a.name === aName; });
      viewAgentModal = {
        open: true,
        loading: true,
        agent: aFound ? Object.assign({}, aFound, { body: "" }) : { name: aName, title: aName, path: aPath, type: "user", desc: "", body: "" }
      };
      render();
      runOp("read-agent", aPath, function () {
        render();
      });
      return;
    }

    if (act === "close-view-agent") {
      viewAgentModal.open = false;
      viewAgentModal.agent = null;
      render();
      return;
    }

    if (act === "edit-agent" || act === "edit-from-view-agent") {
      var eaPath = btn.getAttribute("data-agent-path");
      var eaName = btn.getAttribute("data-agent-name");
      viewAgentModal.open = false;
      var eaFound = agents.find(function (a) { return a.name === eaName; });
      agentModal = {
        open: true,
        mode: "edit",
        name: eaName,
        title: eaFound ? eaFound.title : eaName,
        desc: eaFound ? eaFound.desc : "",
        model: eaFound ? eaFound.model : "inherit",
        write: eaFound ? eaFound.write : true,
        mcp: eaFound ? eaFound.mcp : true,
        sub: eaFound ? eaFound.sub : false,
        body: ""
      };
      render();
      runOp("read-agent", eaPath, function () {
        render();
      });
      return;
    }

    if (act === "submit-agent-modal") {
      var anInp = root.querySelector("#cust-agent-name");
      var atInp = root.querySelector("#cust-agent-title");
      var adInp = root.querySelector("#cust-agent-desc");
      var amInp = root.querySelector("#cust-agent-model");
      var awInp = root.querySelector("#cust-agent-write");
      var acInp = root.querySelector("#cust-agent-mcp");
      var asInp = root.querySelector("#cust-agent-sub");
      var abInp = root.querySelector("#cust-agent-body");

      var agName = anInp ? anInp.value.trim().toLowerCase().replace(/[^a-z0-9_-]/g, "-") : "";
      var agTitle = atInp ? atInp.value.trim() : agName;
      var agDesc = adInp ? adInp.value.trim() : "";
      var agModel = amInp ? amInp.value : "inherit";
      var agWrite = (awInp && awInp.checked) ? "1" : "0";
      var agMcp = (acInp && acInp.checked) ? "1" : "0";
      var agSub = (asInp && asInp.checked) ? "1" : "0";
      var agBody = abInp ? abInp.value.trim() : "";

      if (!agName || !agDesc) {
        alert(T("指定子智能体 ID 及其描述！", "Please enter subagent ID and description!"));
        return;
      }
      agentModal.open = false;
      var agRaw = [
        agName,
        toB64(agTitle || agName),
        toB64(agDesc),
        agModel,
        agWrite,
        agMcp,
        agSub,
        toB64(agBody || ("# " + (agTitle || agName) + "\n\n" + agDesc))
      ].join("|");
      runOp("add-agent", agRaw, function () {
        refreshStatus(function () {
          alert(T("子智能体" + agName + "保存并添加到智能体的注册表中！", "Subagent " + agName + " saved!"));
        });
      });
      return;
    }

    if (act === "delete-agent") {
      var delAg = btn.getAttribute("data-agent-name");
      if (delAg) {
        window.__agyConfirm(T("删除子智能体" + delAg + "?", "Delete subagent " + delAg + "?"), function () {
          runOp("delete-agent", delAg, function () {
            refreshStatus();
          });
        });
      }
      return;
    }

    if (act === "install-preset-agent") {
      var paId = btn.getAttribute("data-agent-id");
      if (!paId) return;
      runOp("install-agent", paId, function () {
        refreshStatus(function () {
          alert(T("子智能体" + paId + "安装完毕并准备好迎接挑战！", "Subagent " + paId + " installed and ready!"));
        });
      });
      return;
    }

    if (act === "invoke-agent") {
      var invName = btn.getAttribute("data-agent-name");
      var invAg = agents.find(function (a) { return a.name === invName; });
      viewAgentModal.open = false;
      invokeSubagentInChat(invAg || { name: invName, title: invName, type: "user", model: "inherit", path: "~/.gemini/config/agents/" + invName + ".md" });
      return;
    }

    // Skills actions
    if (act === "open-add-skill") {
      skillModal = { open: true, mode: "create", name: "", desc: "", body: "" };
      render();
      return;
    }

    if (act === "close-skill-modal") {
      skillModal.open = false;
      render();
      return;
    }

    if (act === "view-skill") {
      var vPath = btn.getAttribute("data-skill-path");
      var vName = btn.getAttribute("data-skill-name");
      var vType = btn.getAttribute("data-skill-type");
      var sFound = skills.find(function (s) { return s.name === vName && s.path === vPath; });
      viewModal = {
        open: true,
        loading: true,
        skill: {
          name: vName,
          path: vPath,
          type: vType,
          desc: sFound ? sFound.desc : "",
          body: ""
        }
      };
      render();
      runOp("read-skill", vPath, function () {
        render();
      });
      return;
    }

    if (act === "close-view-skill") {
      viewModal.open = false;
      viewModal.skill = null;
      render();
      return;
    }

    if (act === "copy-skill") {
      var cPath = btn.getAttribute("data-skill-path");
      var cName = btn.getAttribute("data-skill-name");
      var askName = prompt(T("~/.gemini/config/skills/中技能副本的名称：", "Name for copied skill in ~/.gemini/config/skills/:"), cName + "-custom");
      if (!askName) return;
      var cleanName = askName.trim().toLowerCase().replace(/[^a-z0-9_-]/g, "-");
      runOp("copy-skill", cPath + "|" + cleanName, function () {
        refreshStatus(function () {
          alert(T("该技能已成功复制到自定义技能：" + cleanName, "Skill successfully copied to user skills: " + cleanName));
        });
      });
      return;
    }

    if (act === "copy-from-view") {
      var cvPath = btn.getAttribute("data-skill-path");
      var cvName = btn.getAttribute("data-skill-name");
      viewModal.open = false;
      var askName2 = prompt(T("~/.gemini/config/skills/中技能副本的名称：", "Name for copied skill in ~/.gemini/config/skills/:"), cvName + "-custom");
      if (!askName2) return;
      var cleanName2 = askName2.trim().toLowerCase().replace(/[^a-z0-9_-]/g, "-");
      runOp("copy-skill", cvPath + "|" + cleanName2, function () {
        refreshStatus(function () {
          alert(T("该技能已成功复制到自定义技能：" + cleanName2, "Skill successfully copied to user skills: " + cleanName2));
        });
      });
      return;
    }

    if (act === "edit-skill") {
      var ePath = btn.getAttribute("data-skill-path");
      var eName = btn.getAttribute("data-skill-name");
      var ef = skills.find(function (s) { return s.name === eName; });
      skillModal = {
        open: true,
        mode: "edit",
        name: eName,
        desc: ef ? ef.desc : "",
        body: ""
      };
      render();
      runOp("read-skill", ePath, function () {
        render();
      });
      return;
    }

    if (act === "edit-from-view") {
      var evPath = btn.getAttribute("data-skill-path");
      var evName = btn.getAttribute("data-skill-name");
      viewModal.open = false;
      var evFound = skills.find(function (s) { return s.name === evName; });
      skillModal = {
        open: true,
        mode: "edit",
        name: evName,
        desc: evFound ? evFound.desc : "",
        body: ""
      };
      render();
      runOp("read-skill", evPath, function () {
        render();
      });
      return;
    }

    if (act === "submit-skill-modal") {
      var nInp = root.querySelector("#cust-skill-name");
      var dInp = root.querySelector("#cust-skill-desc");
      var bInp = root.querySelector("#cust-skill-body");
      var sName = nInp ? nInp.value.trim().toLowerCase().replace(/[^a-z0-9_-]/g, "-") : "";
      var sDesc = dInp ? dInp.value.trim() : "";
      var sBody = bInp ? bInp.value.trim() : "";

      if (!sName || !sDesc) {
        alert(T("请提供技能触发ID和描述！", "Please enter skill ID and trigger description!"));
        return;
      }
      skillModal.open = false;
      var raw = sName + "|" + toB64(sDesc) + "|" + toB64(sBody || "# " + sName);
      runOp("add-skill", raw, function () {
        refreshStatus(function () {
          alert(T("技能已成功保存！", "Skill successfully saved!"));
        });
      });
      return;
    }

    if (act === "delete-skill") {
      var delName = btn.getAttribute("data-skill");
      if (delName) {
        window.__agyConfirm(T("删除技能" + delName + "?", "Delete skill " + delName + "?"), function () {
          runOp("delete-skill", delName, function () {
            refreshStatus();
          });
        });
      }
      return;
    }

    // Instructions actions
    if (act === "save-instructions") {
      saveInstructionsToDisk(function (err) {
        if (err) {
          alert(T("保存 AGENTS.md 时出错：", "Failed to save AGENTS.md: ") + err);
        } else {
          alert(T("AGENTS.md指令成功保存！", "Instructions AGENTS.md saved successfully!"));
        }
      });
      return;
    }

    if (act === "import-instructions") {
      if (!window.__agyAgentsStore || typeof window.__agyAgentsStore.pickDocument !== "function") {
        alert(T("文档上传模块不可用。", "Document loader is unavailable."));
        return;
      }
      var curTa = root.querySelector("#agy-cust-instr-textarea");
      if (curTa) instructionsText = curTa.value;
      window.__agyAgentsStore.pickDocument(function (err, doc) {
        if (err) {
          alert(err);
          return;
        }
        if (!doc) return;
        if (!instructionsText || !instructionsText.trim()) {
          instructionsText = doc.text;
          instructionsDirty = true;
          pendingInstrDoc = null;
          render();
        } else {
          pendingInstrDoc = doc;
          render();
        }
      });
      return;
    }

    if (act === "instr-imp-replace" && pendingInstrDoc) {
      instructionsText = pendingInstrDoc.text;
      pendingInstrDoc = null;
      instructionsDirty = true;
      render();
      return;
    }

    if (act === "instr-imp-append" && pendingInstrDoc) {
      var sep = instructionsText && !instructionsText.endsWith("\n") ? "\n\n" : "\n";
      instructionsText = instructionsText + sep + pendingInstrDoc.text;
      pendingInstrDoc = null;
      instructionsDirty = true;
      render();
      return;
    }

    if (act === "instr-imp-cancel") {
      pendingInstrDoc = null;
      render();
      return;
    }

    if (act === "reset-instructions") {
      window.__agyConfirm(T("将 AGENTS.md 恢复为标准 Android Antigravity规则？", "Restore AGENTS.md to default Android rules?"), function () {
        resetInstructionsToDisk(function (err) {
          if (err) alert(T("重置 AGENTS.md 时出错：", "Failed to reset AGENTS.md: ") + err);
        });
      });
      return;
    }

    if (act === "reload-instructions") {
      pendingInstrDoc = null;
      loadInstructions(function (err) {
        if (err) alert(T("读取 AGENTS.md 时出错：", "Failed to read AGENTS.md: ") + err);
      });
      return;
    }

    // Plugins actions
    if (act === "install-preset") {
      var pId = btn.getAttribute("data-plugin");
      if (!pId) return;
      runOp("install-plugin", pId, function () {
        refreshStatus(function () {
          window.__agyAlert(T("插件" + pId + "成功安装并激活！", "Plugin " + pId + " installed and activated!"), null, null, true);
        });
      });
      return;
    }

    if (act === "uninstall-plugin") {
      var uId = btn.getAttribute("data-plugin");
      if (uId) {
        window.__agyConfirm(T("删除插件" + uId + "从 ~/.gemini/config/plugins/?", "Uninstall plugin " + uId + "?"), function () {
          runOp("uninstall-plugin", uId, function () {
            refreshStatus();
          });
        });
      }
      return;
    }

    if (act === "open-add-plugin") {
      addPluginModal = { open: true, name: "", desc: "" };
      render();
      return;
    }

    if (act === "close-add-plugin") {
      addPluginModal.open = false;
      render();
      return;
    }

    if (act === "submit-add-plugin") {
      var pnInp = root.querySelector("#cust-plugin-name");
      var pdInp = root.querySelector("#cust-plugin-desc");
      var pName = pnInp ? pnInp.value.trim().toLowerCase().replace(/[^a-z0-9_-]/g, "-") : "";
      var pDesc = pdInp ? pdInp.value.trim() : "";

      if (!pName) {
        alert(T("请提供插件ID！", "Please enter plugin ID!"));
        return;
      }
      addPluginModal.open = false;
      runOp("install-plugin", pName, function () {
        refreshStatus(function () {
          alert(T("插件" + pName + "创建于 ~/.gemini/config/plugins/" + pName, "Plugin " + pName + " created!"));
        });
      });
      return;
    }

    if (act === "restart-core") {
      if (window.AgyProviders && typeof window.AgyProviders.restartCore === "function") {
        window.AgyProviders.restartCore();
        alert(T("内核已重新启动。插件更改已应用。", "Core restarted. Plugin changes applied."));
      } else {
        alert(T("重新启动应用程序以应用设置。", "Restart application to apply settings."));
      }
      return;
    }
  }

  function onInput(e) {
    if (e.target.matches("[data-act='search-skills']")) {
      searchQuery = e.target.value;
      var pos = e.target.selectionStart;
      render();
      var reInp = root.querySelector("[data-act='search-skills']");
      if (reInp) {
        reInp.focus();
        reInp.setSelectionRange(pos, pos);
      }
      return;
    }
    if (e.target.id === "agy-cust-instr-textarea") {
      instructionsText = e.target.value;
      instructionsDirty = true;
    }
  }

  function onChange(e) {
    if (e.target.matches("[data-act='toggle-prov']")) {
      toggleProviderTools(e.target.checked);
      return;
    }

    if (e.target.matches("[data-act='toggle-skill']")) {
      var sName = e.target.getAttribute("data-skill");
      var en = e.target.checked ? "1" : "0";
      runOp("toggle-skill", sName + " " + en, function () {
        refreshStatus();
      });
      return;
    }

    if (e.target.matches("[data-act='toggle-agent']")) {
      var aName = e.target.getAttribute("data-agent");
      var aEn = e.target.checked ? "1" : "0";
      runOp("toggle-agent", aName + " " + aEn, function () {
        refreshStatus();
      });
      return;
    }

    if (e.target.matches("[data-act='toggle-plugin']")) {
      var pName = e.target.getAttribute("data-plugin");
      var en = e.target.checked ? "1" : "0";
      runOp("toggle-plugin", pName + " " + en, function () {
        refreshStatus();
      });
      return;
    }
  }

  window.addEventListener("agy:agents-updated", function (ev) {
    var text = ev && ev.detail && typeof ev.detail.text === "string"
      ? ev.detail.text
      : (window.__agyAgentsStore ? window.__agyAgentsStore.getCached() : "");
    if (!instructionsDirty) {
      instructionsText = text;
      instructionsLoaded = true;
      if (root && activeTab === "instructions") render();
    }
  });

  /* ------------------------------------------------------------ Mount */
  window.__agyCustomizationsMount = function (el) {
    if (!el) return;
    if (root && root.parentElement === el && el.children.length === 1) {
      if (activeTab === "instructions" && !instructionsDirty) loadInstructions();
      render();
      return;
    }
    el.innerHTML = "";
    host = el;
    root = document.createElement("div");
    root.className = "agy-cust";
    root.setAttribute("data-agy-no-translate", "");
    root.addEventListener("click", onClick);
    root.addEventListener("input", onInput);
    root.addEventListener("change", onChange);
    host.appendChild(root);

    refreshStatus();
    if (activeTab === "instructions" && !instructionsDirty) {
      loadInstructions();
    }
    render();
  };
})();
