# Leostryx 3.2.6 新意见书整改记录（2026-12-20）

对象：`Leostryx-3.2.6-整改书.md`、`环境体检报告-2026-12-20.md`（基于 `v3.2.6-zh-cn.3` / `687c274`）。整改变更随 `v3.2.6-zh-cn.4` 发布，未更改设备上的运行环境。

## P0

### 1. git HTTPS / `GIT_SSL_CAINFO`
- `app/assets/web/agy_tools.sh` 的 `make_bridge()` 导出 `GIT_SSL_CAINFO`、`GIT_TEMPLATE_DIR`、`GIT_EXEC_PATH`、`GIT_CONFIG_NOSYSTEM`、`GIT_ATTR_NOSYSTEM`、`CURL_CA_BUNDLE`、`SSL_CERT_FILE`、`OPENSSL_CONF`，并将 `git` 加入 `BRIDGED`，让已有 git 桥接到 selfheal/verify 刷新；保留并去重既有 `LD_PRELOAD`（`liblse_compat` 优先，随后 `libtermux-exec`）。
- `app/classes.dex` 的 `CoreEnvironment.apply` 在启动 core 时同时注入 `GIT_SSL_CAINFO` 和 `CURL_CA_BUNDLE`（指向相同的 cert 文件），agent shell 不再依赖 profile 是否被 source。
- `pkg install` 生成的 runtime bridge 也导出同一组 TLS/Git 环境变量，并保留已有 `LD_PRELOAD`。
- `pkg selftest` 加入真实 `git ls-remote`（固定到本 Fork 仓库、20 秒 timeout）TLS 探针；TLS/证书/trust anchor 错误明确 FAIL，纯网络不可达给出 WARN/SKIP 而不误报 TLS；同时检查 `$PREFIX/etc/resolv.conf` 并做 DNS 解析探针。
- 测试：`tools/test_daemon_selftest_audit.py`、`tests/unit/test_tools_audit_shell_env.test.mjs`（mock git/rish 与真实 bridge 执行）。

### 2. 种子包 `python-pillow` 失败 / 重试挂死
- 根因修复：`app/assets/env/overlay/libexec/agy/elf-prefix-fix.py` 的等价路径判断改用 `os.path.samefile`（异常时回退 `normpath`），正确处理 `/data/data/<pkg>` 与 `/data/user/0/<pkg>` 的 bind mount；等长别名候选扩展为确定性的多槽回退，仍然不覆盖无关路径；保留原子替换与长度校验。
- `app/classes.dex` 的 `SeedPackageInstaller` 状态机改为：成功写 `<seed>.status=success`；失败写 `failed: package-not-ready; see env-seed-install.log`；`pkg update` 提前失败也写 `failed: pkg-update-failed; see env-seed-install.log` 并持久化；已安装分支也写回状态文件。保留 `.lastAttempt` 6 小时退避、`pending-network`、`installing`。
- `agy_tools.sh` selfheal 增加 Seed 阶段：扫描 `$HOME/.agy-env-seeds.properties` 中所有非 `success` 状态，执行带 `timeout` 的 `pkg update`（按需）与 `pkg install -y <seed>`，结果原子写回 `status=success` 或 `failed: <reason>`（同时移除 lastAttempt），并追加 `$HOME/env-seed-install.log`；失败输出 `@@warn seed ...` 并 best-effort 调用 `agy-notify post`。`python-pillow` 通过真实 `from PIL import Image` 检查。
- `op_status` 输出 `@@seed <name> <status>`；`agy_tools.js` Tools 页解析并显示失败/待处理原因与“修复环境”按钮，缓存版本升级，成功后显示就绪，不把缺失状态文件当错误。
- 锁修复：`app/assets/env/pkg/lib/util.sh` 的 `pkg_locked` 优先使用 bootstrap 自带的 `flock` 文件锁（进程被 kill 时内核自动释放）；对旧版空 `.lock` 目录安全 `rmdir`，非空未知目录绝不删除；无 flock 时使用带 PID + 进程启动时间的目录锁并只在持有者死亡（非僵尸、PID 复用校验）后回收；等待有界（`PKG_LOCK_TIMEOUT` 默认 30s）并输出可读 `package database busy` 错误。嵌套调用沿用 `PKG_LOCK_HELD`。
- 测试：`tools/test_elf_prefix_fix.py`（13 项）、`tools/test_lock_audit.py`（6 项）、`tools/test_dex_audit.py`、shell 审计测试中的 seed/selfheal/status 路径。

### 3. 发布证书指纹自相矛盾
- 当前 Fork 发布证书唯一值为 `f30cd65449fa6a6ce038e75664fef864516741e7ea910229f114a6f3e8a29391`（已对 `v3.2.6-zh-cn.3` APK 实测 `apksigner verify --print-certs`）。
- `rebuild.py` 头注更新为当前证书，并说明 `d72235a5…` 是历史上游归档证书而非本 Fork 当前发布证书；`docs/archive` 中两处旧指纹同步注明历史归属并写入当前值，消除矛盾。
- `rebuild.py` 在入口预检签名密钥：支持 `AGY_KEYSTORE`/`AGY_KEY_ALIAS`/`AGY_KEYSTORE_PASS`/`AGY_KEY_PASS`；缺失时在耗时构建前给出可操作指引；存在 `dist/antigravity-debug.keystore` 只提示，绝不自动降级到 debug 签名。
- Release 页 `v3.2.6-zh-cn.3` 已含完整 64 位证书指纹与 SHA-256，无需替换资产。

## P1

### 4. `gen_runtime_manifest.py standard --check` 在无 core 源码树报错
- 说明：标准版 APK 确实必须包含 `liblanguage_server.so`（上游 standard APK 提供），不是 bypass 专属；CI 仍在提取并校验后严格检查。
- `gen_runtime_manifest.py` 默认 `--check` 在 variant core 未下载（Git 忽略输入）时明确提示并只校验已跟踪文件；新增 `--require-core` 严格模式（缺失即失败），`--source-only` 保持只读且与 `--require-core` 冲突时报错；写入 manifest 始终要求真实 core。bypass 依然绝不会回落使用 standard core。
- 新增 `tools/fetch_core.py`：从上游 `v3.2.6` standard/bypass APK 提取 core 并校验 SHA-256（standard 固定哈希，bypass 取 bypass manifest 期望哈希），支持 `--apk` 离线文件与 `--force`。
- 测试：`tools/test_manifest_audit.py`（15 项）覆盖变体隔离、缺失 core 行为、严格模式与冲突选项；`tools/test_build_audit.py` 覆盖 fetch_core 与重建预检。

### 5. bypass 变体缺少独立 core / `rebuild.py bypass` 报路径异常
- `rebuild.py` 在打包前对选中的每个变体预检 core 与签名密钥；缺 bypass core 时给出可读错误并指向 `python3 tools/fetch_core.py bypass`，明确绝不回落 standard core；缺 standard core 同理。
- bypass manifest 的已跟踪文件哈希已刷新；core 条目保留其独立期望哈希，`--check bypass` 在未拉取 core 时明确显示跳过 core 并校验其余条目。
- 测试：`tools/test_build_audit.py` 验证预检、fetch_core 解析/哈希拒绝/原子替换（使用本地 ZIP/APK 夹具，不下载 300MB 文件）。

### 6. cache-bust 版本号漂移
- 新增 `tools/refresh_cache_bust.py`（`--check` 只读、`--write` 唯一写入口，确定性 sha256[:8]），覆盖 `index.html`、`agy_lazy.js` 中全部相对 `./*.js|css` 引用。
- `rebuild.py` 的 `refresh_index_cache_bust()` 改为验证：不修改源码，发现过期即退出并提示运行工具；`tools/build_beta.py` 同步改为检查，不再偷偷改工作树。
- CI 加入 `python3 tools/refresh_cache_bust.py --check`；已刷新并提交源码哈希。
- 测试：`tools/test_build_audit.py`。

### 7. JVM/AGP/Gradle 缺失时 verify 报错体验
- `op_verify` 的 `chk` 在调用前检查命令存在，缺失时给出可操作提示；`gradle` 缺失显示 `gradle not installed; run agy_tools.sh gradle auto`；无 JDK/truststore/AGP 缓存均给出对应安装/修复命令。保留 120s timeout 防止真正卡死。
- 修正分发尾部返回码（`AGY_OP_RC`），`verify` 失败正确返回非零，UI 能判定完成状态。
- 测试：`tests/unit/test_tools_audit_shell_env.test.mjs`。

### 8. `agy-daemon` 默认 STOPPED 与“常驻”描述
- `agy-daemon status` 在停止时明确输出 `Hint: Daemon does not auto-start. Run: agy-daemon start`；不改变默认不自动启动、省电的行为。
- `app/assets/env/overlay/etc/antigravity/AGENTS.md`、`app/assets/runtime/seed/AGENTS.md`、`docs/gradle-agp-toolchain.md` 同步说明手动启动要求，并更新 runtime/环境清单哈希。

### 9. Shizuku `rish` 超时缺少应用内引导
- `agy_tools.sh` 新增 `op_shizuku`（`status`/`open`）：`status` 用 timeout 运行 `rish -c id`，分类 `ok|unavailable|unauthorized|service-stopped|timeout|error` 并输出中英文排障提示；`open` 尝试启动 Shizuku 启动器。
- `agy_tools.js` 在 Settings → Tools 顶部加入 Shizuku 卡片：检测状态按钮显示结果与指导；打开按钮调用 `window.AgyTools.openShizuku()`，失败/未安装给出说明且不阻塞页面。
- `app/classes.dex` 的 `AgyTools` 新增 `@JavascriptInterface public boolean openShizuku()`，通过 `getLaunchIntentForPackage("moe.shizuku.privileged.api")` 启动应用（异常/未安装返回 false）。
- 两份 AGENTS 增补 Shizuku 排障小节；测试覆盖所有状态分类、mock rish/am 与 UI 点击。

### 10. CHANGELOG fork 增量
- `CHANGELOG.md` 顶部新增 `v3.2.6-zh-cn.4`、`v3.2.6-zh-cn.3`、`v3.2.6-zh-cn.1` 独立双语条目，与 Release 页和构建提交对应。

## P2

### 11. `/tmp` 不可写、TMPDIR 双轨
- 00-env、bash wrapper、bridges、JVM flags 统一使用可写 `TMPDIR`（优先合法可写的调用值，否则 `$PREFIX/tmp`），00-env 在 `/tmp` 缺失或为断链时安全尝试 symlink 到 TMPDIR（无权限时静默忽略）；文档明确永远使用 `${TMPDIR:-$PREFIX/tmp}`。
- 测试：`tests/unit/test_tools_audit_shell_env.test.mjs`（坏 TMPDIR 回退、坏 /tmp 不破坏流程）。

### 12. HOME 与 passwd home 不一致
- `agy-fix-paths` 新增 `sync_current_passwd`：当 `$PREFIX/etc/passwd` 存在时，只把当前 uid/用户名的 home 字段改为 `$HOME`，原子替换并保留其他条目；不存在时不强行创建；幂等且只在变化时计数。
- 测试：`tests/unit/test_tools_audit_shell_env.test.mjs` 真实 fixture。

### 13. `60-agy-android.sh` 不在单一来源
- 新增 overlay 模板 `app/assets/env/overlay/etc/profile.d/60-agy-android.sh`（全部由 `$HOME`/`$PREFIX` 运行时推导，含 ANDROID_HOME/SDK、NDK、JAVA_HOME、Flutter、GRADLE_USER_HOME、TESSDATA_PREFIX）。
- `agy-fix-paths` 以嵌入模板 `install_managed` 恢复；`write_env` 使用同名模板不再另写漂移内容；测试逐字校验 overlay 与嵌入模板同步。

### 14. motd 品牌化
- `app/assets/env/overlay/etc/motd` 改为 `Leostryx 3.2.6 (build 106) · 简体中文环境` 欢迎页，列常用命令并提示 `$TMPDIR` 和 daemon 手动启动。

### 15. resolv.conf 硬编码公共 DNS
- `NetworkConfigWriter.write` 现在会同时把系统网络采集到的 DNS 写入 `filesDir/etc/resolv.conf` 与 `filesDir/usr/etc/resolv.conf`（只在 usr/etc 存在时，异常捕获不崩溃）。
- `agy-fix-paths` 与 00-env 增加轻量同步：当 `$HOME/etc/resolv.conf` 有有效 nameserver 时原子同步到 `$PREFIX/etc/resolv.conf`，源无效时保留 overlay 回退值；`pkg selftest` 校验 nameserver 行并做 DNS 解析探针。
- 测试：dex 标记测试、shell 路径同步测试、pkg selftest DNS/tls 测试。

### 16. 测试依赖 Node.js 无说明/入口
- 新增 `tools/run_tests.sh`：检测 Python/Node，缺 Node 且存在 `pkg` 时尝试安装 `nodejs-lts`（冲突时回退 `nodejs`），否则给出手动命令；运行全部 `tools/test_*.py`、便携 Node 单元测试（按需包含二进制兼容测试）。
- README/CHANGELOG 记录 Node.js 前置与运行方式；CI 新增全部新测试与 cache-bust 检查。

### 17. README 语言导航
- `README.md` 顶部加入 `Русский · [简体中文](README.zh-CN.md) · English (planned)`；`README.zh-CN.md` 顶部加入反向链接和 English 占位；中文 README 的 Release 链接更新到当前最新 `.3`，并补充测试/构建说明。

### 18. 磁盘水位监控
- `agy-daemon` 新增 `--disk-above <percent>`（配合 `--disk-path`、`--disk-cooldown`，默认 300s 检查、6h 冷却），`task add`/直接 `add` 均支持；`daemon/triggers.py` 实现基于 `os.statvfs` 的使用率检查，低于阈值重置冷却、超过阈值冷却内不重复提醒；`scheduler.py` 支持 `disk` trigger。两份 AGENTS 与 docs 示例给出配合 `agy-notify post` 的命令。
- 测试：`tools/test_daemon_selftest_audit.py`（阈值/冷却/重置、CLI 校验、停止提示）。

## 后记：陈旧锁补充
- 已在 `pkg_locked` 中按上文用 flock/PID 校验方案根治异常退出后的锁残留；bootstrap 自带 `bin/flock`，旧空目录可自动清理；测试含 SIGKILL 后自动释放和遗留空目录恢复。

## 验证范围与设备层说明
- `bash tools/run_tests.sh`：7 个 Python 测试文件全部通过（63 个 unittest 用例通过 + `test_pkg_audit.py` PASS），9 个 Node 测试文件共 246 项全部通过（含 19 项新增 shell/UI 审计测试、13 项 ELF 测试、20 项构建/元数据测试、5 项 daemon/selftest 测试、6 项锁测试）。
- `bash -n` 全部相关 shell 脚本通过；`node --check` 改动的 JS 通过；`python3 -m py_compile` 构建/daemon/elf/tools 全部通过；`git diff --check` 无告警。
- `python3 tools/refresh_cache_bust.py --check`、`python3 tools/gen_env_overlay_sha.py --check`、`python3 tools/gen_runtime_manifest.py --check --require-core standard` 均通过；`--check bypass` 在未下载忽略的 bypass core 时校验已跟踪条目通过并明确标注 core 未验证。
- `tools/patch_audit_dex.py` 可对原始 `app/classes.dex` 重建出仅改动 `CoreEnvironment`、`SeedPackageInstaller`、`AgyTools`、`NetworkConfigWriter` 四个类的 dex；头校验/adler32/SHA1 与二次反汇编验证通过。
- 全部为离线/临时夹具与静态检查；真实设备上的网络 TLS、Shizuku 授权页跳转、系统 DNS 更新、passwd/UID 映射与 APK 覆盖安装需安装新构建的 APK 后复验（本次不声称真机运行通过）。
- `test_environment_health` 的 JVM truststore 探针依赖设备 `$HOME/web/AgyTruststore.java`，在无设备 web 文件的宿主上属于已知基线环境限制；不在 CI 强制集合中。
- 构建前若修改 web 后执行 `python3 tools/refresh_cache_bust.py --write` 并提交；修改 env overlay/pkg 后执行 `python3 tools/gen_env_overlay_sha.py --write`；runtime seed 文件改动后运行 `python3 tools/gen_runtime_manifest.py standard`。本次已全部刷新并验证。
