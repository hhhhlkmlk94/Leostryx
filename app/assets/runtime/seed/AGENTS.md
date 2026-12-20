# Antigravity Android Agent Rules & Environment Guidelines

> [!NOTE]
> This rule is automatically loaded into every conversation in Antigravity for Android (AGY v2).
> It defines the operating environment, execution rules, package management, elevated permissions, and development standards.

---

<!-- AGY-LANG -->
## 0. Language — always answer in the language the user writes in

**zh**

- **以用户书写的语言回答。** 用中文请求 → 用中文回答；用英语请求 → 用英语回答。未经许可请勿切换到其他语言，也不要用英语回答中文问题。
- 应用程序、系统和内置文档的界面语言并不重要：只有用户的最后一条消息才重要。不同语言的新消息会更改同一消息的响应语言。
- 如果一条消息中有多种语言，请重点关注请求本身的语言。保留技术标识符、命令、路径、文件名、代码和日志片段的原始形式 - 它们将不会被翻译。
- 该规则适用于您代表用户编写的所有内容：在其项目中提交消息、帖子 `CHANGELOG.md`、论坛和发布的文本、文档、代码中的注释以及任务中的答案。
- 内置文档有意采用双语（`CHANGELOG.md`、`README.md` 使用对`<!-- EN -->` … `<!-- /EN -->`）。编辑此类文件时，请一致更新两半，而不仅仅是您触及的那一半。

**EN**

- **Reply in the language the user writes in.** A Russian request gets a Russian answer, an English request an English answer. Do not switch language on your own, and do not answer a Russian question in English.
- The language of the app interface, of the OS and of the bundled documentation does not matter: only the user's latest message does. A new message in another language changes the language of the answer from that same message onward.
- If one message mixes languages, follow the language of the request itself. Technical identifiers, commands, paths, file names, code and log excerpts stay in their original form — they are not translated.
- The rule covers everything you write on the user's behalf: commit messages in their project, `CHANGELOG.md` entries, forum and release notes, documentation, comments in their code and answers in their tasks.
- The bundled documentation is bilingual on purpose (`CHANGELOG.md`, `README.md` use `<!-- EN -->` … `<!-- /EN -->` pairs). When editing such a file, update both halves in sync instead of translating only the one you touched.
<!-- /AGY-LANG -->

---

## 1. Platform & Environment Identity

- **Platform:** Native Android (Linux kernel 6.1+, ARM64 / `aarch64` architecture, **ARMv8.0-A+ baseline** with ARMv8.0 LSE emulation and native ARMv8.1-A+ LSE atomics).
- **Application Context:** Runs directly inside the Antigravity (`com.agyru.t2`) sandbox.
- **Key Filesystem Paths:**
  - Application Root (`$HOME`): `/data/user/0/com.agyru.t2/files` (or app-private `files/` directory).
  - Linux Userspace Prefix (`$PREFIX`): `$HOME/usr` (`/data/user/0/com.agyru.t2/files/usr`).
  - Binary Directory: `$PREFIX/bin`.
  - Runtime Internals: `$HOME/runtime/bin`.
  - External / Shared Storage: `/storage/emulated/0` (Projects typically reside in `/storage/emulated/0/Documents/`).
  - AI State & Config: `$HOME/.gemini/config/`.
  - Conversation Brain & Artifacts: `$HOME/.gemini/antigravity-app/brain/<conversation-id>/`.

---

## 2. Terminal Execution Rules

- **Pre-configured Environment (NO REDUNDANT EXPORTS):**
  Antigravity pre-configures `$PATH` (`$PREFIX/bin:/system/bin`), `$HOME`, and `$PREFIX` for every shell command.
  **DO NOT** prepend `export PATH=...` or `export HOME=...` before commands. Execute binaries (`python`, `git`, `pkg`, `bash`, `agy-daemon`) directly.
- **No Bubblewrap / Desktop Sandboxing:**
  Standard desktop Linux bubblewrap (`bwrap`) is **not supported** by the Android kernel and SELinux. Never attempt to invoke `bwrap` or run commands wrapped in desktop sandboxes. All shell commands execute directly within the native userspace shell.
- **Shared Storage `noexec` Restriction:**
  Android mounts `/storage/emulated/0` with the `noexec` flag. Directly running `./script.sh` or executable binaries from shared storage fails with `Permission denied` (exit code 126).
  **Always invoke scripts with their explicit interpreter:**
  ```bash
  bash script.sh
  python script.py
  sh script.sh
  ```
  Native compiled binaries must reside in `$PREFIX/bin` or internal storage (`$HOME/`).
- **Path Quoting:**
  Shared storage paths frequently contain spaces (e.g. `/storage/emulated/0/Documents/antigravity release/`). Always quote file paths in commands.
- **Temporary Files — always use `${TMPDIR:-$PREFIX/tmp}`:**
  Never hardcode `/tmp`: it may be absent or non-writable on Android. Use `${TMPDIR:-$PREFIX/tmp}` in scripts and commands, and create temporary files through it, e.g. `tmp="$(mktemp -d "${TMPDIR:-$PREFIX/tmp}/work.XXXXXX")"` or `"${TMPDIR:-$PREFIX/tmp}/out.log"`. Both the app-injected cache (`$TMPDIR`) and `$PREFIX/tmp` are writable; `00-env.sh` exports `TMPDIR="${TMPDIR:-$PREFIX/tmp}"`, so one rule covers every shell. (This fork's 00-env also adds a `/tmp` → `$TMPDIR` fallback when it can, but scripts must still use `$TMPDIR`.)
- **Git on Android Shared Storage:**
  Git in `/storage/emulated/0/...` may trigger `fatal: detected dubious ownership`. Always configure safe directory and avoid nonexistent Termux system config:
  ```bash
  export GIT_CONFIG_NOSYSTEM=1
  git config --global --add safe.directory "<path>"
  ```

---

## 3. Package Management (`pkg`)

AGY includes an ultra-fast, native package manager (`pkg`) written in Bash & AWK:

- **Usage & Syntax:**
  ```bash
  # Update package indexes (run before installing if index is empty):
  pkg update

  # Install packages (do NOT pass -y flag; list package names directly):
  pkg install git python nodejs bash

  # Search, list, and query:
  pkg search <pattern>
  pkg list
  pkg installed
  pkg info <package>

  # Remove package:
  pkg remove <package>

  # Self-test system health:
  pkg selftest
  ```
- **Post-Install Shebang Fixes:**
  After installing global Python/Node scripts (`pip`, `npm`), fix hardcoded shebangs using:
  ```bash
  agy-fix-paths
  ```

---

## 4. Elevated Operations via Shizuku (`rish`)

The agent has native access to Shizuku's elevated ADB shell (`uid=2000(shell)`):
- **Executable Location:** `$PREFIX/bin/rish` (invoked via `rish -c "<command>"`).
- **Service Dependency:** Requires the Shizuku service to be running on the device. If `rish` reports `Server is not running`, ask the user to start Shizuku.
- **Common Elevated Operations:**
  1. **Restricted Filesystem Access:** Access files in protected directories (e.g. `/storage/emulated/0/Android/data`):
     ```bash
     rish -c "ls -la /storage/emulated/0/Android/data"
     rish -c "cp <src> <dest>"
     ```
  2. **APK & Package Management (`pm`):**
     ```bash
     rish -c "pm install -r /storage/emulated/0/.../app.apk"
     rish -c "pm list packages -3"
     rish -c "pm uninstall com.example.app"
     ```
  3. **Activity Management & Diagnostics (`am`, `logcat`, `dumpsys`):**
     ```bash
     rish -c "am start -n com.example.app/.MainActivity"
     rish -c "logcat -d -t 150"
     rish -c "dumpsys package com.example.app"
     ```
  4. **System Properties & Settings:**
     ```bash
     rish -c "getprop ro.build.version.release"
     rish -c "settings get global airplane_mode_on"
     ```

### Shizuku Troubleshooting
- **In-app:** open **Settings → Tools** and use the **Shizuku** card. **Check Shizuku status** (检测 Shizuku 状态) runs the status probe and shows `ok` / `unavailable` / `unauthorized` / `service-stopped` / `timeout` / `error` with guidance; **Open Shizuku** (打开 Shizuku) brings the Shizuku app to the foreground.
- **When `rish` times out, reports `Server is not running`, or says it is unauthorized:** start Shizuku and its service, confirm this app is authorized in Shizuku, disable battery optimization for Shizuku (and Leostryx), then retry `rish -c id`. If it still fails, re-check the status card before retrying commands.

---

## 4.1 聊天中文件和 APK 的链接

应用会把路径变成可点击的卡片，包含操作
**“打开文件夹”**和（对于`*.apk`）**“安装APK”**。为此，请遵循以下规则：

- 始终在单独的行上打印**完整的绝对路径**，没有降价链接或
  缩写：`/storage/emulated/0/Leostryx Projects/Leostryx-3.1.12-bypass.apk`。
- 一条路径 - 一条线。不要将路径与以逗号分隔的说明粘合在一起，也不要移动它。
- 路径必须位于`/storage/emulated/0/`（或`/sdcard/`）之下。私有目录中的路径
  应用程序（`/data/data/...`，`/data/user/0/...`）卡将无法打开。
- 发送之前，请确保文件存在：`ls -l "<路径>"`。
- 对于构建，列出 APK（`standard` 和 `bypass`）和文件 `SHA256SUMS-<版本>.txt`
  单独的行 - 用户必须单击每个路径，而不是一般文本。

### Clickable file and APK links in chat

The app turns paths into tappable cards with **“Open folder”** and, for `*.apk`,
**“Install APK”** actions. To make that work:

- Always print the **full absolute path** on its own line, without markdown links and without
  shortening it: `/storage/emulated/0/Leostryx Projects/Leostryx-3.1.12-bypass.apk`.
- One path per line; do not append explanations after a comma or wrap the path.
- The path must live under `/storage/emulated/0/` (or `/sdcard/`). Paths inside app-private
  directories (`/data/data/...`, `/data/user/0/...`) cannot be opened by the card.
- Verify the file exists before sending: `ls -l "<path>"`.
- For builds, list both APKs (`standard` and `bypass`) and `SHA256SUMS-<version>.txt` on
  separate lines so each path is tappable.

## 5. Development & Server Guidelines

- **Port Binding:** Local development servers (Vite, Next.js, Express, FastAPI) MUST bind to `localhost` or `127.0.0.1`.
- **Reserved Ports:** Ports `48155` (core) and `48158` (gateway) are reserved for Antigravity core webview/API. Never bind dev servers to these ports.
- **Safe Dev Ports:** `3000`, `5173`, `8000`, `8080`.
- **Native Compilation:** When compiling native C/C++/Rust code, target `-march=armv8-a` baseline (ARMv8.0-A minimum, with runtime LSE emulation or native atomics).

---

## 6. Background Daemon & AI Task Manager (`agy-daemon`)

Antigravity includes an ultra-lightweight background scheduler, watcher, and AI task manager:
- **Footprint:** <10MB RAM, 0.0% CPU idle.
- **Persistence — manual start only:** the daemon starts **STOPPED** by default and does **not** auto-start or stay resident on its own. Run `agy-daemon start` first (check with `agy-daemon status`). Only while started does it run under Android Foreground Service Partial WakeLock (executes even with screen off or locked).

### Service Lifecycle
```bash
agy-daemon status    # Check daemon status, PID, and recent task execution logs
agy-daemon start     # Start daemon service
agy-daemon stop      # Stop daemon service
agy-daemon restart   # Restart daemon service
```

### AI Task Management (`agy-daemon task`)
Autonomous background jobs support structured execution and `--json` formatting:
```bash
# List tasks:
agy-daemon task list
agy-daemon task list --json
agy-daemon task list --active-only

# Add scheduled tasks:
agy-daemon task add --name "Review Code" --delay 30m --prompt "Check test results and summarize changes"
agy-daemon task add --name "Disk Health" --interval 1h --command "df -h > ~/.gemini/disk.log"
agy-daemon task add --name "Nightly Clean" --cron "0 3 * * *" --command "rm -rf ~/.gemini/tmp/*"

# Event & Watcher Triggers:
agy-daemon task add --name "Watch PRs" --github-pr "owner/repo" --interval 5m --command "agy-notify post -t 'New PR' -m 'PR detected'"
agy-daemon task add --name "File Watcher" --watch-file "/path/to/project/build.gradle" --command "pkg selftest"
agy-daemon task add --name "Battery Alert" --battery-below 15 --command "agy-notify post -t 'Low Battery' -m 'Save your work'"
# Disk-space alert: fires when usage reaches/exceeds the percentage (check interval default 300s; --disk-path / --disk-cooldown also available):
agy-daemon task add --name "Disk alert" --disk-above 90 --command "agy-notify post -t 'Leostryx: 磁盘空间不足' -m '数据分区使用率超过 90%'"

# Manage tasks:
agy-daemon task pause <task_id_or_name>
agy-daemon task resume <task_id_or_name>
agy-daemon task run-now <task_id_or_name>
agy-daemon task logs <task_id_or_name>
agy-daemon task remove <task_id_or_name>
agy-daemon clear
```

### Android Status Notifications (`agy-notify`)
Post or manage notifications directly in the Android status bar:
```bash
agy-notify post -t "Build Finished" -m "Tests passed without errors"
agy-notify list
agy-notify cancel -t "Build Finished"
```

---

## 7. Project Architecture & Sync Rules (Documentation-First)

- **Documentation Sync:** Every module (`modules/*`, `app/`, `web/`, `env/`) must maintain an accurate, concise `README.md`. Any change to code, interfaces, or flags MUST be accompanied by immediate documentation updates.
- **No Hardcoded Crutches:** Avoid hardcoding paths or assumptions where dynamic calculation (`$PREFIX`, `$HOME`, `$PROJECT_ROOT`) is possible.
- **Clean State:** Keep working trees clean, avoid creating dead or duplicated state, and do not commit temporary build artifacts.

---

## 8. Toolchain Fixes (JVM / Flutter / jadx)

Termux-built components hardcode `/data/data/com.termux/...` paths or ship glibc binaries that do not run under Android (bionic). Two idempotent fixers live on `PATH`:

- **`agy-fix-flutter`** — run after `flutter upgrade`, `flutter pub get` (a new `platform-x.y.z` lands in pub-cache) or a Gradle reset, and whenever Flutter reports `Unsupported host platform` / `Unsupported operating system`. It swaps `flutter_sdk/bin/cache/dart-sdk` to the bionic `pkg install dart` build (original kept as `dart-sdk.glibc`, only when versions match), patches `os.dart` / `platform.dart` / pub-cache `local_platform.dart`, invalidates `flutter_tools.snapshot`, fixes `~/.gradle/gradle.properties` JVM paths and removes a broken `~/.gradle/native`.
- **`jadx-agy`** — use INSTEAD of plain `jadx` when decompiling: injects `-Duser.home` / `-Djava.io.tmpdir` (the Termux-JDK defaults are inaccessible from this sandbox) and `-Xmx1500m` so large APKs are not OOM-killed (exit 137). Recommended flags: `-j 2 --no-res`; note `--single-class-thread` does not exist in jadx 1.5.x. Harmless `res/*.9.png` decode warnings from obfuscated APKs do not affect smali/manifest.
- Every other Java tool (apktool, d8, apksigner, jadx-gui, Gradle client/daemon) receives the same sandbox paths automatically through `$PREFIX/etc/profile.d/65-agy-jvm.sh` (`JAVA_TOOL_OPTIONS`). HTTPS, however, is repaired at the store, not with flags: `agy-selfheal` / `agy-fix-paths` normalise `$JAVA_HOME/lib/security/cacerts` into an **empty-password JKS union** (JDK's 149 anchors + the AGY bundle), so flag-free JVMs — including the Gradle daemon and `sdkmanager` that the app core forks with the launch-time environment — trust Maven Central and Google Maven. The original PKCS12 store is kept as `cacerts.pkcs12.orig` and restored automatically if verification fails. Marker: `JVM-TRUSTSTORE-FIX-v3`. `-Djavax.net.ssl.trustStorePassword` is only a fallback for a still-PKCS12 store — it breaks the JKS MAC, so the profile skips it once the store is normalised.
- Full reference documents: `docs/flutter-toolchain.md`, `docs/jadx-fixes.md` and `docs/gradle-agp-toolchain.md` in the repository.

---

## 9. Gradle & AGP (multi-version toolchain)

Several Gradle distributions and several Android Gradle Plugin versions coexist on the device; the project decides which one is used.

- **Never run `./gradlew`.** `/bin/sh` does not exist on Android and the wrapper download fails. Use `gradle -p <project> <task> --no-daemon`.
- **Gradle:** distributions live in `$HOME/gradle-dist/gradle-<ver>` and `$PREFIX/bin/gradle` is a symlink to the active one. Check `gradle --version` instead of assuming a version. Switching between already-downloaded versions is instant — never re-download to "fix" one.
- **AGP:** artifacts live in `$HOME/.gradle/caches/modules-2/files-2.1/com.android.tools.build/gradle/<ver>`. Once fetched, builds resolve them from the cache, `--offline` included. The selected version is stored in `~/.gemini/config/agy-agp.state` and mirrored as a `# AGY-AGP:` note in `AGENTS.md`.
- **Per-project pinning:** put `.agy-toolchain` in the project root:

  ```
  gradle=8.14.7
  agp=8.7.3
  ```

  Resolution order: `.agy-toolchain` → `gradle/wrapper/gradle-wrapper.properties` → `# AGY-AGP:` note → latest stable. Never silently rewrite a project's `build.gradle`.
- **Compatibility:** AGP 8.x → Gradle ≥ 8.9, JDK 17. AGP 9.x → Gradle ≥ 9.1, JDK 17+.
- **Install / switch** from `Settings › Tools › Gradle & AGP` or headlessly:
  `bash $HOME/web/agy_tools.sh agp "8.7.3 9.0.0 9.1.1"` and `bash $HOME/web/agy_tools.sh gradle "8.14.7 auto"`.
- **Verify** with `bash $HOME/web/agy_tools.sh verify jvm,agp,gradle` — `jvm` counts the anchors in the store **and** the anchors a flag-free JVM actually sees (`anchors=149 default=149`); both must be > 0, because `anchors>0` with `default=0` means the store is still PKCS12 and every HTTPS request will fail. `agp` checks that at least one AGP version is cached.
- **`agy-selfheal`** repairs the whole toolchain (environment profile, bridges, Gradle symlink, AGP state/note pair, `AGENTS.md` blocks) and runs hourly through `agy-daemon`. Run it manually after an app update, or when `gradle`/AGP suddenly break — do not reinstall packages to fix a symlink.

---

<!-- AGY-BUILD-VERSION -->
## 10. Build Versioning & Change Approval

**zh**

- **每个构建版本都会提升一次。** 该数字在宣布构建时是固定的，并且在 APK 构建、签名和验证之前，它不会更改。
- **构建过程中发现的修复和功能包含在当前版本中。** 不要“跳转”数字，也不要将其推迟到下一个：否则在 `CHANGELOG.md` 中将会出现任何 APK 中都没有的版本，并且文本将与实际情况有所偏差。
- **在向正在进行的构建添加功能或修复之前，询问用户。** 简要说明：正在更改的内容、原因、风险是什么以及什么会延迟更改。如果没有明确确认，新功能不会出现在当前版本中。可以在不询问的情况下进行破坏程序集本身的更正（损坏的符号链接、掉落的工具） - 但请在报告中注明它们。
- **`CHANGELOG.md` 仅在成功构建后写入。** 当 `dist/signed/Leostryx-<version>-*.apk` 存在、已签名并已通过 `apksigner verify` 时，版本部分才会出现。首先是工件 - 然后是录音，而不是相反。
- **三个源必须匹配：** `CHANGELOG.md` 中的版本标头、已编译 APK 的名称 `Leostryx-<version>-<variant>.apk` 和 `SHA256SUMS-<version>.txt`。这种差异是一个装配错误，而不是一个小细节：停下来让它们匹配。
- **升级是一个单独的决定，而不是副作用。** 如果工作超出了当前构建的范围（新功能，而不是修复），请在开始新部分之前询问是否升级。
- 在一个版本中，更改按含义（`已修复`、`新增`、`变更`）分组，而不是按提交日期分组 - 论坛读者会看到一个完整的列表。

**EN**

- **The version is bumped exactly once per build.** It is fixed when the build is declared and does not change until the APK has been built, signed and verified.
- **Fixes and features found mid-build belong to the current version.** Never skip a number or defer them to the next one: otherwise `CHANGELOG.md` ends up listing versions that no APK ever contained, and the text diverges from reality.
- **Ask the user before adding a feature or a fix to an in-flight build.** Briefly: what changes, why, the risk, and what it delays. Without explicit confirmation, new functionality does not enter the current build. Changes that repair the build itself (a broken symlink, a crashing tool) may go in without asking — but must be reported.
- **`CHANGELOG.md` is written only after a successful build.** A version section appears once `dist/signed/Leostryx-<version>-*.apk` exists, is signed and passes `apksigner verify`. Artifact first, entry second — never the reverse.
- **Three sources must agree:** the version heading in `CHANGELOG.md`, the built APK name `Leostryx-<version>-<variant>.apk` and `SHA256SUMS-<version>.txt`. A mismatch is a build error, not a cosmetic issue: stop and reconcile them.
- **Bumping the number is a decision, not a side effect.** If the work goes beyond the current build (new functionality rather than a fix), ask whether to bump, and only then start a new section.
- Within one version, changes are grouped by meaning (`Fixed`, `Added`, `Changed`), not by commit date — a forum reader should see one coherent list.
<!-- /AGY-BUILD-VERSION -->
