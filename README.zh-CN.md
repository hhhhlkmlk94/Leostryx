<p align="center"><img src="assets/leostryx-banner.jpg" alt="Android 版 Leostryx" width="600"></p>

**简体中文** · [Русский](README.md) · English (planned)

# Android 版 Leostryx（简体中文）

在手机上打开项目，在对话框里描述任务即可。Leostryx 基于 Antigravity：智能体可以修改代码、在终端运行命令，并直接在 Android 上构建应用。可选择 Gemini，也可接入自己的 AI 服务商。

**简体中文汉化版 · 基于 3.3.3（构建 3303）**<br>
要求 Android 8.0 及以上 · ARM64

- 发布页与下载：[简体中文版 Release](https://github.com/hhhhlkmlk94/Leostryx/releases/tag/v3.3.3-zh-cn.1)
- 本仓库为 [Leostrange/Leostryx](https://github.com/Leostrange/Leostryx) 的简体中文 Fork。

## 汉化说明

- 首次启动默认使用简体中文；非英语系统语言同样回退为简体中文。
- 保留英文选项，可在「设置 → 通用 → 应用语言」随时切换（简体中文 / English / 跟随系统）。
- 界面词典（约 3100 条）、首次引导页、工具/通知/后台任务提示、原生通知与压缩提示词均已汉化。
- 原有俄语识别正则保留，用于兼容系统或历史文本中的俄语输入，不影响中文界面。
- 应用本体仍沿用原包名 `com.agyru.t2`；本 Fork 使用独立签名证书，安装前请核对签名指纹。

## 界面

左侧是项目与对话，右侧是模型选择。

<a href="assets/screenshots/home.jpg"><img src="assets/screenshots/home.jpg" width="47%" alt="首页：项目与对话"></a>
<a href="assets/screenshots/models.jpg"><img src="assets/screenshots/models.jpg" width="47%" alt="模型与思考级别选择"></a>

<details>
<summary>权限盾牌、语音输入与主题</summary>

**智能体权限与语音输入**

<a href="assets/screenshots/shield.jpg"><img src="assets/screenshots/shield.jpg" width="47%" alt="盾牌与权限"></a>
<a href="assets/screenshots/dictation.jpg"><img src="assets/screenshots/dictation.jpg" width="47%" alt="语音输入设置"></a>

**深色与浅色主题**

<a href="assets/screenshots/dark-theme.jpg"><img src="assets/screenshots/dark-theme.jpg" width="47%" alt="深色主题设置"></a>
<a href="assets/screenshots/light-theme.jpg"><img src="assets/screenshots/light-theme.jpg" width="47%" alt="浅色主题设置"></a>

</details>

## 3.3.3 主要更新

- **内置离线项目记忆 `leostryx-memory`。** 基于 `node:sqlite` + FTS5 的本地 MCP 服务器，支持笔记与决策记录、双向同义词与精确标签匹配；带启发式密钥过滤，数据存放于 `$HOME/leostryx-data/memory/<project>.sqlite`（0700/0600，上限 64 MiB），在「设置 → MCP → 本地记忆（SQLite FTS5）」一键启用（默认只读，可开启智能体写入）。
- **本地文档 `leostryx-docs`（anymd 8.6.0 WASM）。** 离线把 PDF、DOCX、PPTX、XLSX、HTML、CSV、TSV、MD、TXT 转成 Markdown 并附页码引用，支持 `anymd_import_local` 直接从允许的目录导入本地文档；引擎可在「设置 → 工具 → 数据与格式」一键下载/校验/删除。
- **Web 客户端内核升级到 2.41.2。** 新增多语言目录（`i18n/*`）、新的弹窗与设置分组、语言选择（通用 → 语言）、听写语言与引擎选择等。
- **新增 Android 端测试**（`tests/leostryx_memory/`）与若干修复。

## 安装与更新

1. 在 Release 页面下载 `Leostryx-zh-cn-3.3.3-arm64-v8a.apk`。
2. 在手机上打开 APK 并确认安装；若系统提示，请为打开 APK 的应用授予安装权限。
3. 本包签名与上游官方包不同，无法覆盖安装原版；如需共存请先备份数据。

## 功能

- **模型与对话。** 支持 Gemini、自定义 API、附件、对话分支与上下文压缩；图像、音频、视频与工具调用能力取决于模型和服务商。
- **智能体与工具。** 可通过 `@` 和操作菜单调用子智能体；插件与 MCP 服务器可扩展能力。内置终端、代码编辑器、logcat、Gradle 工具与 Flutter SDK 安装。
- **权限。** 「盾牌」菜单可设置安全方案、文件与网络访问、终端启动规则及浏览器 JavaScript 执行。
- **外观。** 浅色、深色与自定义主题，界面缩放、字体与配色；应用图标可选狼、熊、猞猁、猫头鹰。
- **Android 集成。** Sherpa-ONNX 离线语音输入、任务通知、在文件管理器中打开项目文件、播放本地视频。

<details>
<summary><strong>源码与构建</strong></summary>

本 Fork 使用 GitHub Actions 自动构建、签名并生成 Release；本地构建依赖 Python 3、OpenJDK 17、Android build-tools（`apksigner`/`zipalign`）。在仓库根目录执行：

```sh
python3 tools/fetch_core.py --variant standard   # 按哈希提取 Git 忽略的 core
python3 rebuild.py standard
```

`variants/bypass` 需要自己的独立 core：`python3 tools/fetch_core.py --variant bypass`；构建脚本会在打包前检查选中的 core 与签名密钥，缺失时给出可读指引。

测试使用 Python 3 与 Node.js（`node:test`）：设备环境可先执行 `pkg install -y nodejs-lts`，或直接运行 `bash tools/run_tests.sh`（缺 Node.js 时会尝试通过 `pkg` 安装）。测试会覆盖清单、包管理器、ELF 路径、dex 标记、daemon 与可移植单元测试；`test_environment_health` 与宿主二进制的 JVM/兼容性探针不在强制集合中。

发布产物仅包含 `arm64-v8a` 原生库。构建脚本见 [rebuild.py](rebuild.py)，工作流见 `.github/workflows/release-zh-cn.yml`。

</details>

## 项目与许可

Leostryx 基于 [Antigravity for Android](https://github.com/werdio325-png/antigravity-android)，由 [Leostrange](https://github.com/Leostrange) 维护上游版本；简体中文汉化版由 hhhhlkmlk94 维护。项目采用 [Apache License 2.0](LICENSE)，第三方组件遵循各自许可。

[standard]: https://github.com/hhhhlkmlk94/Leostryx/releases/tag/v3.3.3-zh-cn.1
[bypass]: https://github.com/Leostrange/Leostryx/releases/tag/v3.3.3
[release]: https://github.com/Leostrange/Leostryx/releases/tag/v3.3.3
[sums]: https://github.com/Leostrange/Leostryx/releases/tag/v3.3.3
[source]: https://github.com/Leostrange/Leostryx/releases/tag/v3.3.3
[telegram]: https://t.me/+qji9jQ68cWRmZDky
