# Leostryx 环境审计整改记录

基线：`238522b`，依据用户提供的 `Leostryx-3.1.12-整改书.md`、10 份补丁和 ELF helper 原型。此次只修改本地源码并执行离线回归，不提交、不推送、不发布，也未覆盖安装手机上的应用。

## 修复范围

- 包管理器：分离 Depends / Pre-Depends；解析版本约束与版本化 Provides；已安装满足优先，避免降级；统一 env/web 两份 resolver。
- 包数据库与索引：按完整 dpkg stanza 解析、精确 ownership 查询、全局操作锁、完整代际数据发布，避免读到半写索引和不配套的 metadata/files。
- 下载链：移除 Tools 中覆写 fetch.sh 的重复实现，归并 404 回退、传输错误重试、哈希校验及失败传播。
- 路径兼容：补入 ELF helper，使用等长应用内别名，检查长度、不覆盖既有别名、原子替换、报告错误；在新包安装和环境自修复中调用。
- Shell/Tools：保留 PATH bridges 与既有 LD_PRELOAD、动态应用包名、保留 env -S 参数、统一 selfheal 管理模板和运行副本、统计全部仓库。
- 元数据与发布门禁：只读检查模式、排除不打包的 Python 缓存，标准 core 下载校验后再检查 runtime manifest；新增审计回归测试。

## 验证范围

本地离线回归全部通过：

- `python3 tools/test_pkg_audit.py`：PASS（依赖/预依赖、版本化 Provides、升级依赖顺序与防降级、owner 精确匹配、dpkg stanza、404 回退、网络重试、幂等重写、索引代际保留、失败传播）。
- `python3 tools/test_elf_prefix_fix.py`：7 项通过。
- `python3 tools/test_manifest_audit.py`：8 项通过。
- `node --test`：本地化、路径工具、二进制兼容及既有便携基线合计 227 项通过（含 `tests/unit/test_path_tools.test.mjs` 7 项）。
- `python3 tools/gen_env_overlay_sha.py --check` 与 `python3 tools/gen_runtime_manifest.py standard --check` 均通过；overlay/pkg 令牌已随源码刷新。
- 全部修改涉及的 shell 脚本 `bash -n` 通过，`git diff --check` 无告警。

所有新增测试使用临时目录/离线夹具，不把测试结果等同于手机上新 APK 的完整安装验收。

## 已确认的边界

1. standard core 沿用已经修复的上游标准 APK 提取与 SHA-256 核验流程。本次不修改 core 的二进制内容。
2. bypass 的 core 是 Git 忽略的独立构建输入（不得用 standard core 替代）。后续已加入 `tools/fetch_core.py --variant bypass`、`rebuild.py` 入口预检和 `gen_runtime_manifest.py --check --require-core` 严格门禁；普通 `--check` 在未见 core 时会明确跳过并校验已跟踪文件。相关后续整改见 `docs/audit-3.2.6-fixes-zh-cn.md`。
3. 原有 `test_environment_health.test.mjs` 中 staged JVM truststore 探针，在当前宿主环境报告 `cannot compile AgyTruststore probe`。对 `HEAD` 原始工具脚本复测得到相同输出，属于现有环境依赖项，未计为通过。
4. 设备的 `python-pillow.status=pending-retry` 属于运行态记录。本次未直接改写应用私有运行数据；应在新包设备验收时重跑 seed 并核对状态。
5. smali/baksmali 不是仓库缺失：仓库已经带本地 smali 2.5.2 deb 和 repo.90 索引，文档明确需 `pkg install smali`，依赖 JDK。当前源码存在不代表设备已经安装该可选包。

## 后续设备验收

在正式构建/安装后验证：干净安装与已有安装升级、`pkg selftest`、`pkg install cmake`、`pkg install perl python-pillow`、`perl -MJSON::PP`、PIL import、Tools verify/selfheal、两份工具副本同步，以及连续两次 selfheal 的幂等性。测试重点还包括 ARMv8.0 的 LSE 兼容、真实 ELF 修补与包安装失败后的重试。
