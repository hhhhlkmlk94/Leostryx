(() => {
  "use strict";

  const storageKey = "leostryx.remoteControl.profiles.v1";
  const profileLimit = 20;
  const ru = () => !String(window.__agyI18n?.getLanguage?.() || navigator.language || "").toLowerCase().startsWith("en");
  const t = (russian, english) => ru() ? russian : english;
  let activeMount;

  const strings = {
    unset: () => t("未选择服务器", "No server selected"),
    newServer: () => t("添加服务器", "Add server"),
    choose: () => t("选择服务器", "Choose server"),
    disconnected: () => t("未连接", "Disconnected"),
    offline: () => t("在此版本中尚无法连接到服务器。", "Server connections are unavailable in this build."),
    selectAfter: () => t("连接后可用", "Available after connecting")
  };

  function node(tag, text, className) {
    const element = document.createElement(tag);
    if (text !== undefined) element.textContent = text;
    if (className) element.className = className;
    return element;
  }

  function button(text, action, variant = "") {
    const element = node("button", text, `agy-rc-button ${variant}`);
    element.type = "button";
    element.addEventListener("click", action);
    return element;
  }

  function sshHost(input) {
    if (/^[\p{L}\p{N}.-]+$/u.test(input)) return new URL(`http://${input}`).hostname;
    if (/^\[?[a-f\d:.]+\]?$/i.test(input) && input.includes(":")) {
      return new URL(`http://[${input.replace(/^\[|\]$/g, "")}]`).hostname.slice(1, -1);
    }
    throw new Error();
  }

  function profileFrom(raw) {
    const name = (raw.name || "").trim();
    if (!name || name.length > 60) throw new Error(t("输入服务器名称。", "Enter a server name."));
    if (raw.transport === "t3") {
      const input = (raw.endpoint || "").trim();
      try {
        const url = new URL(input);
        if (input.length > 512 || url.protocol !== "https:" || url.username || url.password ||
            input.includes("?") || input.includes("#") || /[\s\\]/.test(input) || url.pathname !== "/") throw new Error();
        return {name, transport: "t3", endpoint: url.origin};
      } catch {
        throw new Error(t("指定 HTTPS 服务器地址，不带路径、配对链接和登录信息。", "Enter the server HTTPS address without a path, pairing link or sign-in details."));
      }
    }
    const port = Number(raw.port);
    const user = (raw.user || "").trim();
    if (!/^[a-zA-Z0-9_.-]{1,64}$/.test(user) || user.startsWith("-")) {
      throw new Error(t("提供您的 SSH 用户名。", "Enter the SSH username."));
    }
    if (!/^\d{1,5}$/.test(String(raw.port)) || !Number.isInteger(port) || port < 1 || port > 65535) {
      throw new Error(t("SSH 端口必须介于 1 和 65535 之间。", "SSH port must be between 1 and 65535."));
    }
    try {
      const host = (raw.host || "").trim();
      if (host.length > 253) throw new Error();
      return {name, transport: "ssh", host: sshHost(host), port, user};
    } catch {
      throw new Error(t("指定服务器的域或 IP 地址，不带路径。", "Enter the server hostname or IP address without a path."));
    }
  }

  function load() {
    const saved = JSON.parse(localStorage.getItem(storageKey) || "{}");
    const profiles = [];
    for (const item of Array.isArray(saved.profiles) ? saved.profiles.slice(0, profileLimit) : []) {
      if (!item || typeof item.id !== "string" || profiles.some(profile => profile.id === item.id)) continue;
      try { profiles.push({id: item.id, ...profileFrom(item)}); } catch {}
    }
    return {profiles, selected: profiles.find(profile => profile.id === saved.selected)?.id || profiles[0]?.id || ""};
  }

  function subtitle(profile) {
    if (profile.transport === "t3") return `T3 Code · ${profile.endpoint}`;
    const host = profile.host.includes(":") ? `[${profile.host}]` : profile.host;
    return `SSH · ${profile.user}@${host}:${profile.port}`;
  }

  function mount(host) {
    if (host.firstElementChild?.classList.contains("agy-rc")) return;
    const root = node("section", undefined, "agy-rc");
    root.dataset.agyNoTranslate = "";
    root.dataset.testid = "leostryx-remote-control";
    host.append(root);

    let state;
    try { state = load(); }
    catch {
      root.append(node("p", t("无法打开保存的配置文件。", "Saved profiles could not be opened."), "agy-rc-error"));
      return;
    }

    let page = "chat";
    let draft = "";
    let active = null;
    let focusAfterRender;
    const lifecycle = {goBack, root};
    activeMount = lifecycle;

    function goBack() {
      if (page === "chat") {
        if (!demo.open) return false;
        demo.open = false;
        render();
        return true;
      }
      page = (page === "form" || page === "delete") && state.profiles.length ? "servers" : "chat";
      focusAfterRender = page === "servers" ? "add" : "manage";
      render();
      return true;
    }

    function save(next) {
      localStorage.setItem(storageKey, JSON.stringify(next));
      state = next;
    }

    function errorBox() {
      const box = node("p", undefined, "agy-rc-error");
      box.setAttribute("role", "alert");
      box.hidden = true;
      return box;
    }

    function showError(box, error) {
      box.hidden = false;
      box.textContent = error;
    }

    function open(next) {
      page = next;
      focusAfterRender = next === "form" ? "name" : "title";
      render();
    }

    function heading(title) {
      const element = node("h1", title, "agy-rc-title");
      element.tabIndex = -1;
      element.dataset.rcFocus = "title";
      return element;
    }

    const demo = {open: false, connected: true, project: "", agent: "", session: null,
      view: null, service: null, timer: 0, drafts: new Map(), problem: ""};

    function demoError(problem) {
      const messages = {
        DEMO_STORAGE_LIMIT: t("演示聊天内存已满。", "The demo chat storage is full."),
        DEMO_SESSION_LIMIT: t("已达到演示会话限制。", "Demo session limit reached."),
        DEMO_TURN_LIMIT: t("这个演示充满了历史。打开一个新会话。", "This demo session is full. Start a new session."),
        SESSION_BUSY: t("智能体已经在执行任务。", "The agent is already working."),
        APPROVAL_EXPIRED: t("确认不再可用。", "This approval is no longer available."),
        HISTORY_GAP: t("无法恢复演示会话的历史记录。", "The demo session could not be restored.")
      };
      return Object.hasOwn(messages, problem.message) ? messages[problem.message]
        : t("无法保存演示会话更改。", "Demo session changes could not be saved.");
    }

    function enterDemo() {
      try {
        const contract = window.__agyRemoteSession;
        demo.service ||= contract.createDemo();
        if (!demo.project) {
          const last = demo.service.lastSession();
          const saved = last && demo.service.summary(last);
          demo.project = saved?.projectId || demo.service.projects[0].id;
          demo.agent = saved?.agentId || demo.service.agents[0].id;
          demo.session = saved?.id || null;
        }
        demo.open = true;
        demo.connected = true;
        demo.problem = "";
        demo.view = demo.session ? contract.view(demo.session) : null;
        open("chat");
      } catch (problem) {
        demo.open = false;
        demo.problem = demoError(problem);
        render();
      }
    }

    function demoChoice(project, agent, session) {
      demo.project = project;
      demo.agent = agent;
      demo.session = session;
      demo.view = session ? window.__agyRemoteSession.view(session) : null;
      demo.problem = "";
      try { demo.service.select(session); }
      catch (problem) { demo.problem = demoError(problem); }
      render();
    }

    function safeMessage(text, target) {
      // Agent output is rendered as text. Only a small Markdown subset gets styling.
      const lines = text.split("\n");
      let code = null;
      let list = null;
      for (const line of lines) {
        if (line.startsWith("```")) {
          if (code !== null) { target.append(node("pre", code.join("\n"))); code = null; }
          else { code = []; list = null; }
          continue;
        }
        if (code !== null) { code.push(line); continue; }
        if (!line.trim()) { list = null; continue; }
        const bullet = /^(?:- |\* )(.+)$/.exec(line);
        const title = /^#{1,4} (.+)$/.exec(line);
        if (bullet && !list) { list = node("ul"); target.append(list); }
        if (!bullet) list = null;
        const row = node(bullet ? "li" : title ? "h3" : "p");
        for (const part of (bullet?.[1] || title?.[1] || line).split(/(\*\*[^*]+\*\*|`[^`]+`)/)) {
          if (part.startsWith("**") && part.endsWith("**") && part.length > 4) row.append(node("strong", part.slice(2,-2)));
          else if (part.startsWith("`") && part.endsWith("`") && part.length > 2) row.append(node("code", part.slice(1,-1)));
          else if (part) row.append(node("span", part));
        }
        (list || target).append(row);
      }
      if (code !== null) target.append(node("pre", code.join("\n")));
    }

    function clock(ms) {
      const seconds = Math.max(0, Math.floor(ms / 1000));
      return `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
    }

    function demoChat() {
      const {service} = demo;
      const draftKey = demo.session || `new:${demo.project}:${demo.agent}`;
      const provider = service.agents.find(agent => agent.id === demo.agent);
      const labels = {
        inspect: t("项目分析", "Project analysis"),
        logs: t("读一本杂志", "Reading logs"),
        tests: t("运行测试", "Running tests")
      };
      const header = node("header", undefined, "agy-rc-header");
      header.append(heading(t("遥控", "Remote Control")), button(t("退出演示", "Exit demo"), () => {
        demo.open = false;
        open("chat");
      }));
      const session = node("section", undefined, "agy-rc-card agy-rc-session");
      const server = node("div", undefined, "agy-rc-server");
      const identity = node("div", undefined, "agy-rc-server-name");
      identity.append(node("strong", t("演示服务器", "Demo server")),
        node("small", t("本地示例 · 无 VPS", "Local demo · no VPS")));
      const badge = node("span", demo.connected ? t("演示", "Demo") : strings.disconnected(), "agy-rc-status");
      server.append(identity, badge);
      const fields = node("div", undefined, "agy-rc-fields");
      function picker(label, options, selected, onChange) {
        const wrapper = node("label", label, "agy-rc-label");
        const control = node("select");
        for (const item of options) {
          const option = node("option", item.name);
          option.value = item.id;
          control.append(option);
        }
        control.value = selected || "";
        control.disabled = !demo.connected;
        control.addEventListener("change", () => onChange(control.value));
        wrapper.append(control);
        window.__agyThemeSelect(control, label);
        fields.append(wrapper);
        return control;
      }
      picker(t("项目", "Project"), service.projects, demo.project, project => demoChoice(project, demo.agent, null));
      picker(t("智能体", "Agent"), service.agents.map(agent => ({id: agent.id, name: agent.name + " · " + agent.model})),
        demo.agent, agent => demoChoice(demo.project, agent, null));
      function sessions() {
        return [{id: "", name: t("新会话", "New session")}, ...service.list(demo.project, demo.agent)
          .map(item => ({id: item.id, name: item.title || t("没有标题的会话", "Untitled session")}))];
      }
      picker(t("会议", "Session"), sessions(), demo.session,
        id => demoChoice(demo.project, demo.agent, id || null));
      session.append(server, fields);

      const info = node("div", undefined, "agy-rc-demo-info");
      info.append(node("span", demo.connected
        ? t("演示中的操作和响应是模拟的。", "Actions and replies are simulated.")
        : t("连接已中断。返回演示以获取丢失的事件。", "Disconnected. Reconnect to replay missed events.")),
        button(demo.connected ? t("模拟休息", "Simulate disconnect") : t("重新连接", "Reconnect"), () => {
          demo.connected = !demo.connected;
          render();
        }));
      const conversation = node("section", undefined, "agy-rc-demo-conversation");
      conversation.setAttribute("aria-label", t("消息记录", "Message history"));
      const status = node("p", undefined, "agy-rc-muted agy-rc-demo-status");
      status.setAttribute("role","status");
      const error = errorBox();
      const composer = node("form", undefined, "agy-rc-composer");
      const input = node("textarea");
      input.rows = 2;
      input.maxLength = 10000;
      input.placeholder = t("给智能体留言...", "Message the agent…");
      input.setAttribute("aria-label", input.placeholder);
      input.value = demo.drafts.get(draftKey) || "";
      const send = node("button", t("发送", "Send"), "agy-rc-button agy-rc-primary");
      send.type = "submit";
      send.disabled = true;
      const stop = button(t("停止", "Stop"), () => run(() => service.stop(demo.session, demo.view.active.id)));
      stop.hidden = true;
      composer.append(input, send, stop);

      function controls() {
        const active = demo.view?.active;
        send.disabled = !demo.connected || !!active || !input.value.trim();
        stop.hidden = !active;
        stop.disabled = !demo.connected;
        input.readOnly = !demo.connected;
        const terminal = {completed: t("任务完成演示", "Task completed · demo"),
          interrupted: t("任务停止·演示", "Task stopped · demo"), failed: t("任务失败并出现错误演示", "Task failed · demo")};
        const nextStatus = !demo.connected ? t("演示会话已禁用", "Demo connection offline") : active
          ? (active.status === "waiting_for_approval" ? t("等待确认", "Waiting for approval") :
             t("智能体运行演示", "Agent working · demo")) + " · " + clock(Date.now() - active.startedAt)
          : terminal[demo.view?.last?.status] || t("演示准备就绪", "Demo ready");
        if (status.textContent !== nextStatus) status.textContent = nextStatus;
      }

      function availableText(entry) {
        if (entry.status === "completed") return t("完成", "Completed");
        if (entry.status === "running") return t("进行中", "Running");
        if (entry.status === "approved") return t("允许", "Approved");
        if (entry.status === "denied") return t("被拒绝", "Denied");
        if (entry.status === "expired") return t("请求已过期", "Request expired");
        if (entry.status === "failed") return t("错误", "Failed");
        return t("已停止", "Stopped");
      }

      const rendered = new Map();
      function addEntry(entry){
        const article = node("article", undefined, "agy-rc-entry agy-rc-entry-" + entry.kind);
        let update;
        if (entry.kind === "message") {
          article.classList.add(entry.role === "user" ? "agy-rc-message-user" : "agy-rc-message-agent");
          if (entry.role !== "user") article.append(node("strong", provider.name));
          const body = node("div", undefined, "agy-rc-message-body");
          article.append(body);
          let previousText = null;
          update = value => {
            if (value.text === previousText) return;
            previousText = value.text;
            body.replaceChildren();
            if (entry.role === "user") body.append(node("p", value.text));
            else safeMessage(value.text, body);
          };
        } else if (entry.kind === "tool") {
          const name = node("strong", labels[entry.label] || entry.label || t("工具", "Tool"));
          const result = node("small");
          article.append(name, result);
          update = value => {
            result.textContent = availableText(value);
            article.dataset.status = value.status;
          };
        } else {
          article.append(node("strong", t("动作确认", "Action approval")),
            node("p", t("允许命令模仿", "Allow the simulated command ") + "npm test?"));
          const actions = node("div", undefined, "agy-rc-actions");
          const deny = button(t("拒绝", "Deny"), () => run(() => service.respond(demo.session, entry.id, false)));
          const approve = button(t("允许", "Allow"), () => run(() => service.respond(demo.session, entry.id, true)), "agy-rc-primary");
          actions.append(deny, approve);
          const result = node("small");
          article.append(actions, result);
          update = value => {
            actions.hidden = value.status !== "pending";
            approve.disabled = deny.disabled = !demo.connected;
            result.textContent = value.status === "pending" && value.deadline
              ? t("有效期至", "Expires at ") + new Date(value.deadline).toLocaleTimeString()
              : availableText(value);
          };
        }
        conversation.append(article);
        rendered.set(entry.id, update);
        return update;
      }

      const empty = node("p", t("写一条消息来查看智能体的工作进度。", "Send a message to see how the agent works."), "agy-rc-demo-empty");
      conversation.append(empty);
      function timeline() {
        const bottom = conversation.scrollHeight - conversation.scrollTop - conversation.clientHeight < 60;
        const entries = demo.view?.timeline || [];
        empty.hidden = entries.length !== 0;
        for (const entry of entries) (rendered.get(entry.id) || addEntry(entry))(entry);
        if (bottom) conversation.scrollTop = conversation.scrollHeight;
      }

      function sync(force = false) {
        let changed = false;
        if (demo.session && demo.connected) {
          const contract = window.__agyRemoteSession;
          demo.view ||= contract.view(demo.session);
          try {
            for (const event of service.replay(demo.session, demo.view.seq)) {
              changed = contract.apply(demo.view, event) || changed;
            }
          } catch (problem) { showError(error, demoError(problem)); }
        }
        if (changed || force) timeline();
        controls();
      }

      function run(action) {
        if (!demo.connected) return;
        try { action(); error.hidden = true; demo.problem = ""; }
        catch (problem) { showError(error, demoError(problem)); }
        sync();
      }
      input.addEventListener("input", () => { demo.drafts.set(draftKey, input.value); controls(); });
      composer.addEventListener("submit", event => {
        event.preventDefault();
        if (send.disabled) return;
        const text = input.value;
        run(() => {
          const isNew = !demo.session;
          if (isNew) {
            demo.session = service.create(demo.project, demo.agent);
            demo.view = window.__agyRemoteSession.view(demo.session);
          }
          service.start(demo.session, text, window.__agyRemoteSession.identifier(), ru());
          demo.drafts.delete(draftKey);
          input.value = "";
          if (isNew) render();
        });
      });

      root.append(header, session, info, conversation, status, error, composer);
      root.classList.add("agy-rc-demo");
      if (demo.problem) showError(error, demo.problem);
      sync(true);
      demo.timer = setInterval(() => {
        if (!root.isConnected) { clearInterval(demo.timer); return; }
        sync();
      }, 350);
    }

    function chat() {
      if (demo.open) { demoChat(); return; }
      const navigation = node("section", undefined, "agy-rc-card agy-rc-remote-navigation");
      navigation.append(heading(t("遥控", "Remote Control")),
        node("p", t("SSH 服务器和连接的 VPS。", "SSH servers and connected VPS."), "agy-rc-muted"));
      navigation.append(button(t("打开服务器设置", "Open server settings"), () => window.__agyOpenSsh?.("ssh")));
      root.append(navigation);
    }

    function servers() {
      const header = node("header", undefined, "agy-rc-header");
      const back = button(t("去聊天", "Back to chat"), goBack);
      const identity = node("div", undefined, "agy-rc-identity");
      identity.append(heading(t("服务器", "Servers")));
      header.append(identity, back);
      const list = node("ul", undefined, "agy-rc-list");
      const error = errorBox();
      for (const profile of state.profiles) {
        const row = node("li", undefined, "agy-rc-card agy-rc-profile");
        const details = node("div", undefined, "agy-rc-server-name");
        details.append(node("strong", profile.name), node("small", subtitle(profile)));
        const buttons = node("div", undefined, "agy-rc-actions");
        const chosen = state.selected === profile.id;
        const select = button(chosen ? t("当前的", "Selected") : t("选择", "Select"), () => {
          try { save({...state, selected: profile.id}); open("chat"); }
          catch { showError(error, t("无法保存选择。", "Could not save selection.")); }
        }, chosen ? "" : "agy-rc-primary");
        select.disabled = chosen;
        buttons.append(select, button(t("更改", "Edit"), () => { active = profile; open("form"); }));
        row.append(details, buttons);
        list.append(row);
      }
      const add = button(strings.newServer(), () => { active = null; open("form"); }, "agy-rc-primary");
      add.disabled = state.profiles.length >= profileLimit;
      add.dataset.rcFocus = "add";
      root.append(header, error, list, add);
    }

    function form() {
      const header = node("header", undefined, "agy-rc-header");
      header.append(heading(active ? t("服务器设置", "Server settings") : strings.newServer()));
      const panel = node("form", undefined, "agy-rc-card agy-rc-form");
      const error = errorBox();
      const typeLabel = node("label", t("连接类型", "Connection type"), "agy-rc-label");
      const transport = node("select");
      for (const [id, name] of [["ssh", "SSH"], ["t3", "T3 Code (HTTPS)"]]) {
        const option = node("option", name);
        option.value = id;
        transport.append(option);
      }
      transport.value = active?.transport || "ssh";
      typeLabel.append(transport);
      window.__agyThemeSelect(transport, typeLabel.firstChild.textContent);

      function field(key, label, placeholder, length, value) {
        const wrap = node("label", label, "agy-rc-label");
        const input = node("input");
        input.name = key;
        input.maxLength = length;
        input.autocomplete = "off";
        input.spellcheck = false;
        input.placeholder = placeholder;
        input.value = value || "";
        if (key === "port") input.inputMode = "numeric";
        if (key === "name") input.dataset.rcFocus = "name";
        wrap.append(input);
        return {wrap, input};
      }

      const name = field("name", t("姓名", "Name"), t("我的虚拟专用服务器", "My VPS"), 60, active?.name);
      const ssh = node("div", undefined, "agy-rc-form-fields");
      const host = field("host", t("服务器地址", "Server address"), "vps.example.org", 253, active?.host);
      const port = field("port", t("SSH端口", "SSH port"), "22", 5, active?.port || 22);
      const user = field("user", t("SSH用户", "SSH username"), "leostryx", 64, active?.user);
      ssh.append(host.wrap, port.wrap, user.wrap);

      const endpoint = field("endpoint", t("T3代码服务器地址", "T3 Code server address"), "https://t3.example.org", 512, active?.endpoint);
      const hint = node("p", undefined, "agy-rc-muted");
      function showTransport() {
        const t3 = transport.value === "t3";
        ssh.hidden = t3;
        endpoint.wrap.hidden = !t3;
        hint.textContent = t3
          ? t("输入您的 T3 代码服务器的地址。连接后会出现配对。", "Enter your T3 Code server address. Pairing will be available with server connections.")
          : t("配置文件存储地址和用户。 SSH 密钥和主机验证将在连接后可用。", "The profile saves the address and username. SSH keys and host verification will be available with server connections.");
        error.hidden = true;
      }
      transport.addEventListener("change", showTransport);
      showTransport();

      const actions = node("div", undefined, "agy-rc-actions");
      if (active) actions.append(button(t("删除个人资料", "Remove profile"), () => open("delete"), "agy-rc-danger"));
      actions.append(button(t("取消", "Cancel"), () => open(state.profiles.length ? "servers" : "chat")));
      const submit = node("button", t("节省", "Save"), "agy-rc-button agy-rc-primary");
      submit.type = "submit";
      actions.append(submit);
      panel.addEventListener("submit", event => {
        event.preventDefault();
        let profile;
        try {
          profile = profileFrom({name: name.input.value, transport: transport.value, host: host.input.value,
            port: port.input.value, user: user.input.value, endpoint: endpoint.input.value});
        } catch (problem) { showError(error, problem.message); return; }
        if (!active && state.profiles.length >= profileLimit) return;
        try {
          const id = active?.id || Array.from(crypto.getRandomValues(new Uint8Array(16)),
            byte => byte.toString(16).padStart(2, "0")).join("");
          const profiles = active ? state.profiles.map(item => item.id === id ? {...profile, id} : item)
            : [...state.profiles, {...profile, id}];
          save({profiles, selected: id});
        } catch { showError(error, t("保存个人资料失败。", "Could not save the profile.")); return; }
        open("chat");
      });
      panel.append(name.wrap, typeLabel, ssh, endpoint.wrap, hint, error, actions);
      root.append(header, panel);
    }

    function deleteProfile() {
      const panel = node("section", undefined, "agy-rc-card agy-rc-form");
      const error = errorBox();
      const actions = node("div", undefined, "agy-rc-actions");
      actions.append(button(t("取消", "Cancel"), () => open("form")),
        button(t("删除", "Remove"), () => {
          const profiles = state.profiles.filter(item => item.id !== active.id);
          try { save({profiles, selected: state.selected === active.id ? profiles[0]?.id || "" : state.selected}); }
          catch { showError(error, t("删除个人资料失败。", "Could not remove the profile.")); return; }
          active = null;
          open(profiles.length ? "servers" : "chat");
        }, "agy-rc-danger"));
      panel.append(heading(t("删除个人资料？", "Remove the profile?")), node("p", active.name), error, actions);
      root.append(panel);
    }

    function render() {
      clearInterval(demo.timer);
      root.classList.remove("agy-rc-demo");
      root.replaceChildren();
      if (page === "form") form();
      else if (page === "servers") servers();
      else if (page === "delete") deleteProfile();
      else chat();
      root.querySelector(`[data-rc-focus="${focusAfterRender || "none"}"]`)?.focus();
      focusAfterRender = undefined;
    }

    render();
  }

  window.__agyRemoteControlMount = mount;
  window.__agyRemoteControlBack = () => activeMount?.root.isConnected && activeMount.goBack();
  window.__agyRemoteControlTitle = () => t("遥控", "Remote Control");
})();
