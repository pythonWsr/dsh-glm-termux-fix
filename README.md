# dsh-glm-termux-fix

Termux / DSH `0.3.0-rc.1` / `0.3.0-rc.3` 下的 GLM/智谱路由修复插件。当前版本 **1.7.0**，是最后一个声明兼容 DSH 0.3.x 的版本；DSH 0.4.0 兼容待上游包与插件适配后另立版本，本版本**不声明兼容 0.4.0**。

仓库：<https://github.com/pythonWsr/dsh-glm-termux-fix>  
npm：<https://www.npmjs.com/package/dsh-glm-termux-fix><br>
变更记录：[CHANGELOG.md](CHANGELOG.md)

它处理与 GLM 路由相关的以下问题：

1. **FR-1 用户文本内容兼容**：让 `openai-completions` 转换器把**纯文本 user 消息**按普通字符串下发，而不是内容数组，兼容新会话与旧会话恢复。
2. **FR-2 读取权限澄清**：仅对 GLM/智谱路由补充 system prompt 说明，避免模型误把“写入/删除安全规则”当成“禁止读取”，直接尝试 `read`。
3. **FR-4 只读诊断命令主动执行**：仅对 GLM/智谱路由补充 system prompt 说明，要求模型把用户明确要求的只读诊断命令（如 `git status`、`gh run list`）直接用 `bash` 执行并回报，而不是把命令贴给用户；写入/编辑/删除/修复仍遵守真实审批规则。
4. **FR-6/FR-7 权限模式与审批适配**：每次组装提示时读取当前会话真实的 sandbox mode 和 approval policy（`read-only`、`workspace-write`、`danger-full-access`；`ask`、`never`），仅对 GLM/智谱路由生成相应说明，教会模型通过 DSH 现有审批渠道请求同意并等待结果，而不是把所有命令退给用户、自我批准或绕过护栏。
5. **FR-8 会话内 `/glm-fix` 命令**：当 profile 组合了 `@deepseek-ai/dsh-commands` 时，注册 `/glm-fix`，用于查看状态、打开/关闭本会话的提示类修复、按项开关、重置覆盖和查看帮助。命令不产生模型消息；覆盖保存在进程内，按会话隔离，重启/重载后恢复配置默认。
6. **FR-11 direct / PTC 提示适配**：自动识别当前步骤的工具呈现。direct 模式保留原有的直接工具指引；PTC/Code Mode（顶层只有 `run_code`）改为引导在 `run_code` 内调用 SDK 绑定（`tools.read`、`tools.bash` 等），不再与 `tools:ptc-only` 冲突。不修改 preset、工具呈现、权限或审批机制。
7. **FR-12 pi-ai 补丁诊断**：显示目标 pi-ai 文件、版本、补丁状态、运行时解析副本、所有发现的副本（含 pnpm 与 Desktop `.asar` 候选）、可写性与“补丁是否在本进程启动后写入”的警告。文件状态 `applied` 不再被当作运行进程已加载补丁的充分证据。新安装默认自动应用（FR-15），显式 `autoPatchUpstream: false` 可 opt-out；状态和日志会明确告知。
8. **FR-13 新 GLM 模型与思考过程**：文档改用正确 model id（`glm-4.7-flash`、`glm-4.6v-flash`），并说明这两个模型的 `low`/`medium`/`high` 等价于开启 thinking、`off` 可关闭、`reasoning_effort` 仅 GLM-5.2+ 支持；插件不改写 reasoning 块或 provider 参数。
9. **FR-14 跨包说明（待确认）**：评估 `dsh-glm-direct-mode` 与用户输入补丁的关系给出方案；本轮不修改该独立包，需要用户确认后再实施。
10. **FR-15 默认自动应用与全局补丁命令**：新安装默认 `autoPatchUpstream: true`，在 `textContentCompat: true` 时激活自动检测并应用 pi-ai 补丁（先备份；失败不半写），无需命令行 `apply`；显式 `false` 仍是 opt-out。新增 `/glm-fix text-content apply|revert`（`on|off` 为别名）作为显式全局上游操作，明确影响所有会话并提示重启 DSH，不修改 profile、权限或其它插件；`/glm-fix on|off`、`reset`、`status` 不会隐式应用/回退补丁。
11. **FR-16 GLM 429 重试策略诊断**：读取 `llm` 服务公开的 `providerRetryPolicy`，显示 `glm` 等 provider 路由当前生效的 `mode`/`maxRetries`/`retryableCodes`/`initialDelayMs`/`maxDelayMs`/`jitterRatio`；未达到建议值（`initialDelayMs: 5000`、`maxDelayMs: 120000`、`jitterRatio: 0.2`，保留默认 `retryableCodes` 含 `RATE_LIMIT`）时给出可在 profile 中应用的配置建议，**不自动修改 profile**。
12. **FR-17 无沙盒后端时的提权条件处理**：通过 agent 作用域的 bash/pwsh 工具定义包装，仅在 GLM/Zhipu 路由、受限模式（`read-only`/`workspace-write`）、审批 `ask` 且原始调用抛出 `SANDBOX_UNAVAILABLE` 时，自动重试一次并带上 `sandbox_permissions: danger-full-access` + `justification`，进入现有一次性审批流程；审批由用户决定。`approval=never`、危险全权限、路由/状态未知或已有提权参数时保持原行为；不修改权限策略、不自动批准、不无限重试。

插件不修改 provider 凭据、模型列表、真实权限/审批策略或会话事件格式；不打印 API key，不记录文件正文。

**0.3.x 收尾**：本版本保留 `engines.dsh: ^0.3.0-rc.1`，不开始 DSH 0.4.0 适配；升级到 0.4.0 前请等待上游包与插件另行发布兼容版本。

## 环境兼容性

| 项目 | 已验证值 |
|---|---|
| 平台 | Termux / Android（Windows Desktop 尚未实测） |
| DSH | `0.3.0-rc.1`（已验证）；`engines.dsh: ^0.3.0-rc.1` 同时覆盖 `0.3.0-rc.3`，但 Windows 上的 rc.3 未实测；**0.4.0 未适配、不兼容** |
| Profile | `web` |
| `@earendil-works/pi-ai` | 本机 `1.10.0`；`1.9.1`/`1.10.0`/`1.11.0` 的 user 分支补丁匹配已验证 |
| GLM 路由 | `glm`，模型 `glm-4-flash`，`openai-completions` |
| 典型 provider 名 | `glm`、`zai`、`zhipuai`、`zhipu`（可配置；名称含 `glm`/`zhipu` 也会匹配） |

DSH 或 pi-ai 升级后，先运行 `node scripts/patch-pi-ai.mjs status` 或 `node scripts/patch-pi-ai.mjs diagnose`：补丁被覆盖会显示 `missing`，上游代码变化导致无法安全匹配会显示 `unsupported`，后者不会自动改动文件。`/glm-fix status` 还会显示在 DSH 进程内解析到的运行时副本与多副本/asar 警告。

## 安装

### 从 npm 安装（推荐）

包已发布到 npm（`dsh-glm-termux-fix`）。在 Web 的 **Plugins（插件）→ 添加插件（Add plugin）** 中输入：

```text
dsh-glm-termux-fix
```

或在终端用 DSH 自带的 pnpm 转发命令安装（同时把 bundle 加入 `web` profile 的选择列表；若 `web` profile 尚不存在，命令会按模板初始化它）：

```bash
dsh plugin --profile web add dsh-glm-termux-fix
```

安装后检查 Plugins 行是否启用；若 DSH 提示需要重启，请从外部重启 `dsh web`（本插件不会杀死当前进程）。

**首次激活会自动检查并应用 pi-ai 用户输入补丁**：新安装默认 `autoPatchUpstream: true`（在 `textContentCompat: true` 时生效），无需在命令行执行 `apply`。插件会先备份再应用，并在日志/状态中提示：如果补丁是在当前 DSH 进程启动后写入的，请重启 DSH 再验证。显式设置 `autoPatchUpstream: false` 可 opt-out（此时只诊断并报告 `missing`，不写上游文件）。也可显式执行 `/glm-fix text-content apply|revert`（`on|off` 为别名；全局上游操作，影响所有会话，需要重启）或插件包内的 `scripts/patch-pi-ai.mjs apply|revert`。安装后请在 DSH 内运行 `/glm-fix status`，检查目标 pi-ai 路径/版本、运行时解析副本、其他副本与 `.asar`/重启警告。文件状态 `applied` 只说明该文件当前包含补丁，不能单独证明运行进程已加载该副本。

### 从 GitHub 安装（备用）

DSH `0.3.0-rc.1` 的插件管理器接受 Git 规格与 tarball URL（`dsh-plugin-manager` 的 `github:`/Git spec 与 tarball 分支）。在 Web 的 **Plugins（插件）→ 添加插件（Add plugin）** 中输入：

```text
github:pythonWsr/dsh-glm-termux-fix
```

或在终端：

```bash
dsh plugin --profile web add github:pythonWsr/dsh-glm-termux-fix
```

也可以使用带版本的公开 tarball：

```text
https://github.com/pythonWsr/dsh-glm-termux-fix/archive/refs/tags/v1.7.0.tar.gz
```

提示：DSH 的 Git 规格安装由 pnpm 通过 HTTPS 解析 GitHub。如果本机全局 Git 配置把 `https://github.com/` 重写为 `git@github.com:` 而当前 SSH 认证不可用，pnpm 会在 `git ls-remote` 阶段报 `Permission denied (publickey)`；此时可使用 HTTPS tarball 方式，或在本地调整 Git URL 重写/确保 SSH 可用后重试（不要把凭据写入仓库）。

### 从本地目录安装（开发）

```bash
git clone https://github.com/pythonWsr/dsh-glm-termux-fix.git
```

```text
Plugins（插件）页面 → 添加插件（Add plugin）→ 选择本地目录
<checkout-dir>
```

或由具备权限的会话调用 `plugin_manager` 的 `install_bundle`，`target` 传入该目录的绝对路径。本插件不含构建步骤，本地 `link:` 安装会在重载后直接使用新代码。

### 更新

- **Git 安装**：用目标 tag 或完整 commit 重新安装，然后重启/重载 DSH：
  ```bash
  dsh plugin --profile web add github:pythonWsr/dsh-glm-termux-fix#v1.7.0
  ```
- **npm 安装**：在 Plugins 页面更新该插件，或重新执行 `dsh plugin --profile web add dsh-glm-termux-fix`。
- **本地 `link:` 安装**：在检出目录执行 `git pull --ff-only`，再在 Plugins 页面重新加载/切换该插件，或由 `plugin_manager` 对插件行执行 `set_plugin`（`enabled: true`）。
- **tarball 安装**：用新版本的 tarball URL 重新执行安装流程。
- 插件管理器也支持对保存为完整 40 位 commit 的 Git 依赖执行更新；带分支/标签/范围的 Git spec 需要重新指定目标版本。版本说明见 [CHANGELOG.md](CHANGELOG.md)。

**重要前提**：FR-1 的兼容修改落在上游 `@earendil-works/pi-ai` 文件上（原因见下）。新安装默认 `autoPatchUpstream: true`：当 `textContentCompat: true` 时，插件在激活时自动检测；补丁缺失则调用现有补丁逻辑（先备份、原子写入、可回退），补丁已存在（包括手工/legacy 补丁）则不重复写入。显式配置 `autoPatchUpstream: false` 是 opt-out，此时插件只**检测和报告**，不会自动改写上游文件。

如果环境中已有手工补丁，插件会识别并在日志/状态中标记为 `applied`（`origin=legacy`）。命令行不再是一般使用的前置步骤；需要手动处理时可执行：

```bash
cd <checkout-dir>
node scripts/patch-pi-ai.mjs apply   # 幂等；首次会备份原文件
```

或保持/设置 `autoPatchUpstream: true` 后重启 DSH，由插件在激活时自动应用（会先备份）。插件不会自动重启 DSH；若补丁是在当前进程启动后写入的，请在 `status` 提示后自行重启。

## 配置项

配置在 profile 的用户 patch 层（`$DSH_HOME/profiles/web/cordis.patch.yml`）中覆盖，默认值如下：

| 键 | 默认 | 说明 |
|---|---|---|
| `textContentCompat` | `true` | 启用 FR-1 兼容层（需要 pi-ai 补丁存在或允许自动补齐） |
| `readPermissionClarification` | `true` | 启用 FR-2 读取权限澄清段 |
| `readPermissionHint` | 内置文本 | **direct** 模式读取权限澄清段文案；设为空字符串即不输出 direct 段 |
| `readPermissionHintPtc` | 内置文本 | **PTC/Code Mode** 模式读取权限澄清段文案（引导 `run_code` + `tools.read`）；置空关闭 PTC 段 |
| `readOnlyCommandExecution` | `true` | 启用 FR-4 只读诊断命令说明段 |
| `readOnlyCommandHint` | 内置文本 | **direct** 模式只读诊断命令说明段文案；置空关闭 direct 段 |
| `readOnlyCommandHintPtc` | 内置文本 | **PTC/Code Mode** 模式只读诊断命令说明段文案（引导 `run_code` + `tools.bash`）；置空关闭 PTC 段 |
| `permissionModeGuidance` | `true` | 启用 FR-6/FR-7 权限模式与审批说明段；核心文案按当前会话实际权限动态生成 |
| `permissionModeHint` | `""` | 追加到 **direct** 权限模式说明段的自定义文本（核心动态文案始终保留） |
| `permissionModeHintPtc` | `""` | 追加到 **PTC/Code Mode** 权限模式说明段的自定义文本（核心动态文案始终保留） |
| `diagnostics` | `true` | 是否向 DSH 日志输出激活/补丁状态；补丁缺失或无法识别等警告始终输出 |
| `autoPatchUpstream` | `true` | 新安装默认在激活时自动应用/回滚上游 pi-ai 补丁（操作前备份；`textContentCompat` 决定应用或回退）；显式 `false` 为 opt-out |
| `sandboxEscalation` | `true` | FR-17：为 agent 包装 bash/pwsh，仅在 GLM + 受限模式 + 审批 `ask` + `SANDBOX_UNAVAILABLE` 时重试一次进入现有一次性 `danger-full-access` 审批；`false` 可关闭该包装 |
| `upstreamPiAiFile` | `""` | 可选：显式指定已安装的 `pi-ai/dist/api/openai-completions.js` |
| `glmProviderNames` | `["glm","zai","zhipuai","zhipu"]` | 需要提示段的路由名；名称含 `glm`/`zhipu` 也匹配 |

在用户 patch 层覆盖示例：

```yaml
- id: dsh-glm-termux-fix
  name: dsh-glm-termux-fix
  config:
    textContentCompat: true
    readPermissionClarification: true
    readOnlyCommandExecution: true
    permissionModeGuidance: true
    diagnostics: true
    autoPatchUpstream: true
    sandboxEscalation: true
```

注意：按 DSH 的 patch 语义，同 id 的配置覆盖会替换整个 `config`；覆盖时请把需要的键都写上（未写的键由插件 schema 默认值补齐）。设置 `readOnlyCommandExecution: false` 或把 `readOnlyCommandHint`/`readOnlyCommandHintPtc` 设为空字符串，即可关闭 FR-4 提示段；设置 `permissionModeGuidance: false` 可关闭 FR-6/FR-7 权限模式说明段；它们都不影响 FR-1/FR-2。`permissionModeHint` 只追加到 direct 模式，`permissionModeHintPtc` 只追加到 PTC 模式；工具呈现无法识别时使用内置的条件化文案（不追加自定义 hint）。

## 依赖与可选服务

`package.json` 已按 dsh-doc 规范声明以下 peer 依赖（`engines.dsh` 仍单独决定支持的 DSH 版本）：

- **必需**：
  - `@deepseek-ai/schemastery`：插件 `Config` schema。
  - `@deepseek-ai/dsh-system-prompt`：`systemPrompt.section()` 服务（插件静态 `inject` 包含 `systemPrompt`）。
- **可选**（`peerDependenciesMeta.*.optional: true`）：
  - `@deepseek-ai/dsh-commands`：注册 `/glm-fix`；服务不存在时安全跳过注册，其它功能不受影响。
  - `@deepseek-ai/dsh-sandbox-policy`：读取当前会话有效 sandbox mode。
  - `@deepseek-ai/dsh-user-approval`：读取当前会话有效 approval policy。
  - `@deepseek-ai/dsh-tools`：读取每步的 `toolStep.declarations`（以及可选的 `tools.getAll(agent)`）来判定 direct/PTC 工具呈现。
  - `@deepseek-ai/dsh-agent`：监听 `agent/created` / `agent/disposed` 并取得 agent 作用域的 tools 服务（FR-17）；服务/事件不存在时跳过包装。
  - `@deepseek-ai/dsh-llm`：读取 `ctx.get('llm').providerRetryPolicy(provider)` 的已解析重试策略（FR-16 诊断）；不修改 provider 配置。
  - `@deepseek-ai/dsh-tool-registry-ptc`：PTC/Code Mode 兼容性对端（通过其产生的 `run_code` 顶层声明识别 PTC）；插件不 import 它、不修改其注册、也不修改任何 preset。
  - `@earendil-works/pi-ai`（`^1.9.1`）：用于 DSH 进程内 `import.meta.resolve` 诊断探测当前可解析的 pi-ai 副本；插件不 import 它、不把它作为未声明依赖，实际版本由 DSH 安装提供。

插件**不依赖、不修改** `@local/dsh-preset-glm`、`dsh-glm-mode`、`dsh-agent-preset` 或任何本地 preset bundle；代码/文档中没有硬编码本地 preset 路径。非 DSH 运行时依赖只有 `@deepseek-ai/schemastery`（peer）；DSH 包由 DSH 安装解析。npm 安装时可能出现未满足 peer 的警告，由 DSH 0.3.0-rc.1 安装包满足。

## FR-1：为什么必须修补上游 pi-ai

当前 DSH `0.3.0-rc.1` 的核查结论（源码路径为安装目录下的 `node_modules`）：

- `@deepseek-ai/dsh-llm-pi-ai` 的 `toPiContext` 对每条 user 消息都调用 `textBlocks(message.content)`，即使只有一段文本也生成为数组。
- 因此 `@earendil-works/pi-ai@1.10.0` 的 `openai-completions.js` 里 `typeof msg.content === "string"` 分支不会被 DSH 触发，纯文本 user 消息走到数组分支，被序列化成 `content: [{type:"text",text:"..."}]`。
- 该文件在 `openai-completions` 协议下**没有**可切换的 `compat` 选项来处理这种情况。
- `llm/stream` 监听器的 `options` 在 agent loop 中由 `Object.freeze` + 消息 `deepFreeze` 固定，且 `next()` 不接收改写后的参数，不能在插件侧安全重写请求体。
- `llm.registerAdapter` 不能覆盖已由 `dsh-llm-pi-ai` 注册的 `glm` 路由（同名路由冲突会失败）。

所以插件保留了对 pi-ai 的上游补丁路线，但把它做成可检测、可备份、可回滚、可重复应用、失败不破坏的管理流程：

- 只改 `convertMessages` 中 `if (content.length === 0)` 之后的 user 分支；纯文本时合并为字符串，含图片等非文本块时保留数组；system/assistant/tool 不改。
- 先匹配 pi-ai `1.10.0` 的精确代码结构；匹配不上返回 `unsupported` 并且**不写文件**。
- 写入前把原文件复制到 `$DSH_HOME/dsh-glm-termux-fix/backups/openai-completions-<版本>.orig.js`（权限 0600）；写入采用临时文件 + rename（不可 rename 时回退为原地写）。
- 补丁带 `// dsh-glm-termux-fix:` 标记；也识别已有的手工补丁标记 `// dsh-termux-fix:`，识别为“已满足”，**不会再次叠加修改**。
- 回滚优先使用与当前文件逐字节校验过的备份；没有可用备份时按已知补丁结构反向还原。
- 运行时生效需要重启 DSH（或至少在 pi-ai 模块尚未被加载时激活）；补丁本身不会改变会话日志格式，旧会话恢复时按原日志重建请求，再由补丁转换发送。

命令行：

```bash
node scripts/patch-pi-ai.mjs status   # 只读：显示文件、pi-ai 版本、补丁状态/来源/sha256
node scripts/patch-pi-ai.mjs apply    # 幂等应用；已应用则不变
node scripts/patch-pi-ai.mjs revert   # 幂等回滚到原始 user 分支
```

## FR-2：读取权限澄清

插件通过 `ctx.systemPrompt.section()` 注册 section `dsh-glm-termux-fix:read-permission`（order 10500，`interpolate: false`）。其文本提供者在每次组装时读取 `AssembleContext.modelSelection`（DSH 0.3.0-rc.1 的 `AssembleContext` 扩展字段），只有路由匹配 GLM/智谱时才输出文案；其它路由输出空字符串，不进入提示词。

内置文案表达：

- 需要读取文件时直接调用 `read`，包括工作区外路径；
- 读取不受本会话写入/编辑/删除安全规则限制；
- 不要先声称“权限不足”；
- 如果 `read` 工具本身返回错误，按真实错误报告，不要臆测权限。
- 该澄清只涉及读取，不授予写入、命令执行或审批权限。

它**不修改**真实权限策略、审批策略或工具行为；写入/删除保护仍由 DSH 原有机制决定。可用 `readPermissionClarification: false` 关闭，或直接替换 `readPermissionHint`。

## FR-4：只读诊断命令主动执行

插件新增 section `dsh-glm-termux-fix:read-only-commands`（order 10510，`interpolate: false`），同样只在 GLM/智谱路由上输出。内置文案表达：

- 用户明确要求执行只读诊断命令（例如 `git status`、`gh run list`）时，直接调用 `bash` 并报告结果；
- 不要把可执行的只读命令只写在回复里让用户运行；
- 当当前会话权限允许直接执行时直接调用；当受限模式需要审批时，按权限模式说明中的审批渠道请求并等待用户决定，不猜测“无需审批”；
- 如果命令因参数/用法出错，读取工具输出并自行用 `--help` 等方式纠正，不要把失败命令直接退给用户；
- 它不改变真实权限或审批规则，也不鼓励跳过用户对写操作/修复的批准或绕过沙箱；
- 调用 `bash` 时仅在 `workdir` 确实为已存在目录时才传入，否则省略并优先使用绝对路径（可选的 P2 提示）。

关闭方式：`readOnlyCommandExecution: false`，或把 `readOnlyCommandHint` 设为空字符串。该能力是提示层约束，不拦截或强制工具调用；不能保证 `glm-4-flash` 永远主动调用工具或永远写对第三方 CLI 参数。

## FR-6/FR-7：权限模式与审批渠道

插件新增 GLM/智谱专属 section `dsh-glm-termux-fix:permission-mode`（order 10520，`interpolate: false`）。每次提示组装时，它通过 DSH 的公共只读接口读取当前会话状态：

- sandbox mode：`ctx.get('sandboxPolicy').resolve({ session }).mode`
- approval policy：`ctx.get('approval').overrideOf(session) ?? ctx.get('approval').config.policy`

插件**只读取**这些状态，不修改会话权限预设、不修改 `sandbox/mode`、`approval/policy` 事件、不伪造沙盒后端。文案只针对实际检测到的模式生成，不会在 `read-only`/`workspace-write` 下宣称拥有完全权限或无需审批。

各模式的行为（与 Termux/Android 无沙盒后端的实际行为一致）：

| 当前状态 | 提示与预期行为 |
|---|---|
| `danger-full-access` | 读取和只读诊断命令可直接调用 `bash`；写入/编辑/删除/修复仍遵守真实写保护与 `dsh-safety`。若 `approval/policy: never`，提示明确 `request_writable_path` 会被拒绝，不应调用。 |
| `workspace-write` + `ask` | `read` 正常；受保护/工作区外路径可用 `request_writable_path`（`path` + `justification`）发起会话内审批；`bash` 若遇 `SANDBOX_UNAVAILABLE`，用 `sandbox_permissions: "danger-full-access"` + `justification` 发起一次性升级审批并等待结果；被拒绝/取消/不可用则停止，不循环重试。 |
| `read-only` + `ask` | 读取正常；禁止写入/编辑/删除/修复，应先说明限制并请用户切换 `workspace-write`/`danger-full-access`（`ask_user_question` 或普通回复）；`request_writable_path` 不能解除只读；命令仍可通过上述一次性升级审批请求用户同意。 |
| 受限模式 + `never` | DSH 审批提示已禁用且本机无沙盒后端，命令无法在受限模式下执行；提示明确禁止设置 `sandbox_permissions`、不重试、不绕过，并请用户切换权限预设或审批策略。 |

审批渠道说明（写入提示段）：

- `bash`：`sandbox_permissions: "danger-full-access"` + 一句话 `justification`，仅在审批策略允许时用它请求一次性用户批准；只接受 `allowed-once`，拒绝/取消/不可用即停止。
- `request_writable_path`：`path` + `justification`，用于需要反复写入受保护区域或工作区外路径的会话内授权；被拒绝或撤回后停止。
- `safety_ask`：被 `dsh-safety` 拦截时按 what/why/consequence/alternative 创建审批请求，告知用户 request id 并等待 `dsh-safety allow <id>`；`force: true` 不是自我批准，模型永远不能自行批准。
- `ask_user_question` 或普通回复：用于一般同意/权限预设切换；尊重用户拒绝。

关闭/调整：`permissionModeGuidance: false` 关闭整个动态段；`permissionModeHint` 可追加项目自定义说明而不替换动态生成内容。该段同样是提示层约束，不拦截工具调用，也不改变真实安全护栏。

### 手动切换权限并验证（需要 UI 的会话）

当前开发会话无法安全地替测试会话切换权限。验证不同模式时，请在 GUI 打开一个 `glm-4-flash` 测试会话，使用 `/permission` 命令或界面权限选择器切换：

1. 选择 `workspace-write`（approval `ask`），先请求读取工作区外文件（应直接 `read`），再请求只读诊断命令 `gh run list --status failure --limit 10`（应出现 `bash` 审批请求：批准后执行一次，拒绝后模型停止并说明，不循环重试）。
2. 选择 `read-only`（approval `ask`），确认读取正常；请求修改文件时应说明只读限制并请求切换权限，而不是尝试绕过。
3. 在 `workspace-write`/`read-only` 下测试 `request_writable_path`（受保护路径写入）与 `safety_ask`（被 `dsh-safety` 拦截的高危操作）：分别按弹窗/CLI 批准或拒绝，确认模型遵守结果。
4. 切回 `danger-full-access`（approval `never`），确认原有只读命令与读取行为不回退；在受限模式 + `never` 下确认模型不会设置 `sandbox_permissions`、不会重试被拒绝命令。

注意：`approval/policy: never` 是 DSH 的确定性策略，插件不会为了测试而修改它；请用界面或受支持的会话配置切换测试会话。

## FR-8：会话内 `/glm-fix` 命令

当 profile 组合了 `@deepseek-ai/dsh-commands` 时，插件注册用户命令 `/glm-fix`。若某个 profile 没有该服务，命令注册会被安全跳过，其它修复仍正常工作。命令不调用模型，也不追加用户/助手消息；DSH 只按自身机制记录日志型的 `command/run` 与 `command/done`。

用法（大小写不敏感；额外空白被忽略；未知参数报错且不改状态）：

```text
/glm-fix [status|on|off|reset|help|<feature> on|off|text-content apply|revert]
```

- `/glm-fix` 或 `/glm-fix status`：显示当前路由、各提示项在本会话的生效状态（on/off）、来源（配置默认/会话覆盖）、全局 `text-content` 补丁状态，以及 FR-16/FR-17 的 retryPolicy 与 sandbox 提权包装诊断。
- `/glm-fix on` / `/glm-fix off`：打开/关闭本会话的全部提示类修复（`read-permission`、`readonly-command`、`permission-mode`）。
- `/glm-fix <feature> on|off`：按项开关；`all` 等价于全部提示类修复。可用 feature 名：
- `/glm-fix text-content apply|revert`（`on|off` 为别名）：显式全局应用/回退上游 pi-ai 补丁；使用现有备份/回滚逻辑，影响所有使用该 pi-ai 的会话，并提示需要重启 DSH。`text-content` 仍不能按会话切换。

| 提示项 | 可用名 | 对应配置键 |
|---|---|---|
| 读取权限澄清 | `read-permission` / `readPermissionClarification` | `readPermissionClarification` |
| 只读诊断命令说明 | `readonly-command` / `readOnlyCommandExecution` / `read-only-command` | `readOnlyCommandExecution` |
| 权限模式与审批说明 | `permission-mode` / `permissionModeGuidance` | `permissionModeGuidance` |
| 全局文本内容补丁 | `text-content` / `textContentCompat`（显式 apply/revert；不支持会话切换） | `textContentCompat` |
| 全部提示类修复 | `all` | 前三个提示项的组合 |

- `/glm-fix reset`：清除本会话的提示项覆盖，恢复配置默认；不回退全局补丁。
- `/glm-fix help`：显示用法与作用域说明。

作用域与真实性：

- 会话覆盖以当前活动 Session 对象为键保存在进程内（内存 WeakMap），**不写入会话日志、profile 文件或插件状态文件**；重启 DSH 或重载插件后回到配置默认。不同会话互不影响。
- 会话覆盖只影响插件自己的三个 GLM-only 提示段；不改变真实权限/沙盒/审批策略、写保护/`dsh-safety` 决策，也不改变其它会话。
- 在非 GLM/智谱路由的会话中，命令仍可查看/保存覆盖（以及 `reset`/`help`），但 `status` 和确认信息会明确说明提示段对本会话不生效，不误导用户以为改变了当前模型行为。
- **FR-1 的 `text-content`**：它是进程级上游 `pi-ai` 文件补丁，状态会如实显示（`applied`/`missing`/`unsupported`/`not-found` 及 origin/pi-ai 版本）。`/glm-fix text-content apply|revert`（`on|off` 别名）是显式的**全局**上游操作：复用检测、备份、回滚和失败保护，不改 profile/权限/其它插件，不是会话级热切换，结果会提示重启 DSH（插件不会自动重启）。`/glm-fix on|off`、`reset`、`status` 不会隐式应用或回退补丁。新安装默认 `autoPatchUpstream: true` 会在激活时自动应用/回退；显式 `false` 仍为 opt-out，此时只诊断并提示。
- 命令的 `status`/`help` 与所有提示项只对插件注入的 GLM/智谱提示生效；读取内容/工具调用的其它行为不受影响。

## FR-11：direct 与 PTC/Code Mode 提示适配

DSH 的 PTC preset 在顶层只声明 `run_code`，其他工具是 `run_code` 程序内的 `tools.*` SDK 绑定，system prompt 含 `tools:ptc-only`。旧版插件提示要求“直接调用 read/bash”，与这种工具呈现冲突，GLM 可能只输出“我将读取……”而不发起工具调用。

插件每次组装提示时通过 DSH 的公开数据判断当前工具呈现：

1. 读取 `AssembleContext.toolStep.declarations`（`@deepseek-ai/dsh-tools` 的公开类型）；
2. 若顶层声明包含 `read`/`bash`，判为 **direct**；若包含 `run_code` 且不直接包含 `read`/`bash`，判为 **PTC/Code Mode**；
3. 没有可用声明时尝试可选 `tools` 服务的 `getAll(agent)`；仍无法判断则使用内置的**条件化文案**（说明若 read/bash 可直接调用则直接调用，否则在程序入口内用 `tools.*` 绑定），绝不与真实工具清单矛盾。

适配方式（只读取，不修改 preset、工具呈现、权限或审批）：

- `read-permission`：direct 使用 `readPermissionHint`（原默认的直接调用 `read` 文案保持不变）；PTC 使用 `readPermissionHintPtc`，引导在 `run_code` 内调用 `tools.read(...)`，并给出顶层 `run_code` tool call 的参数示例（避免只把 `tools.read` 写成纯文本）。
- `read-only-commands`：direct 保持原 `readOnlyCommandHint`；PTC 使用 `readOnlyCommandHintPtc`，引导在 `run_code` 内调用 `tools.bash(...)`，不要把 `tools.bash` 写成纯文本，也不要只把命令贴给用户。
- `permission-mode`：`buildPermissionGuidance(mode, approval, presentation)` 按 direct/PTC 分别生成；PTC 版本把审批渠道写为程序内的 `tools.bash`（`sandbox_permissions` + `justification`）、`tools.request_writable_path`、`tools.safety_ask`、`tools.ask_user_question`，并明确读取/写入/命令都必须在 `run_code` 内调用。审批仍由 DSH 真实机制处理；受限模式、`approval/policy: never`、无沙盒后端时的禁止/等待/停止规则不变。
- `/glm-fix` 的会话覆盖在 direct/PTC 两种呈现下同样生效（会话覆盖优先于配置默认）；`/glm-fix status` 额外显示当前工具呈现（direct、PTC/Code Mode 或未知）；`text-content` 仍为全局补丁。缺少 `commands` 服务时命令注册安全跳过，不影响三个提示段和补丁。
- 配置 `readPermissionHintPtc`、`readOnlyCommandHintPtc`、`permissionModeHintPtc` 可分别调整或关闭 PTC 变体；direct 的既有配置键保持原有含义。

验证边界：direct GLM 会话在 1.4.0 重载后仍能在同一 turn 直接调用 `read` 两次并正确回答（未回退）。PTC 会话的系统提示已确认只包含 PTC 变体、与 `tools:ptc-only` 一致；但该会话中的 `glm-4-flash` 即使被明确要求调用 `run_code`，仍可能只输出 `tools.read` 文本而不产生 `tool/call`。这属于模型使用 PTC 工具的能力限制，不是提示段与工具呈现的冲突；需要在新的 PTC 会话或切换 preset 后手动确认。详见 [docs/VERIFICATION.md](docs/VERIFICATION.md)。

## FR-12：pi-ai 路径/版本/多副本诊断与 Windows 兼容

插件的 FR-1 补丁修改的是上游 `@earendil-works/pi-ai` 的 `dist/api/openai-completions.js`。仅显示 `applied` 只能说明**被检查的那个文件**含补丁，不能证明运行进程加载的就是这个副本（多副本、Desktop asar、补丁在本进程启动后才写入、权限不足都可能造成差异）。插件现在提供以下只读诊断：

- `/glm-fix status` 显示：目标 pi-ai 文件、来源（config/state/auto）、版本、补丁状态/origin、是否在 `.asar` 内、是否可写、是否在本进程启动后被修改；并通过 `import.meta.resolve('@earendil-works/pi-ai/api/openai-completions')`（失败时退回包根路径）报告当前进程**可解析**的 pi-ai 文件，以及与目标是否一致。
- 多副本搜索：遍历 DSH 安装/入口/当前 profile 的 `node_modules`、`node_modules/.pnpm` 中 `@earendil-works+pi-ai@*` 副本、`NODE_PATH`，以及 Electron `process.resourcesPath` 下 `app.asar`/`app`/`app.asar.unpacked` 候选；发现的每个副本都显示版本、补丁状态与路径。
- 若未找到、补丁未应用、布局无法识别、存在多个副本、运行时可解析到另一副本、目标不可写、目标位于 `.asar`、或目标在本进程启动后修改，会输出明确警告/修复提示。
- 命令行：`status` 显示基础状态 + 诊断；`diagnose` 只输出完整诊断；`apply`/`revert` 仍保持检测、备份（`$DSH_HOME/dsh-glm-termux-fix/backups/`）、回滚与显式 `upstreamPiAiFile` 行为。
- 已独立验证 `@earendil-works/pi-ai` `1.9.1`、`1.10.0`、`1.11.0` 的 user 分支可匹配、可应用/回滚；布局改变时仍返回 `unsupported` 而不写文件。
- `package.json` 增加了可选的 `@earendil-works/pi-ai` peer（`peerDependenciesMeta.optional: true`），仅用于 DSH 进程内的解析探测；实际依赖仍由 DSH 安装提供。

### `autoPatchUpstream` 默认值（FR-15）

2026-12-25 用户确认采用“默认自动应用 + 显式全局补丁命令”方案，取代 FR-12 阶段保持 opt-in 的评估：

- **新安装默认 `autoPatchUpstream: true`**（schema 与 bundle `cordis.patch.yml` 均已改为 true）。当 `textContentCompat: true` 且补丁缺失时，激活自动调用现有 `applyPiAiPatch`：先检测、备份、原子写入、幂等，失败不破坏文件；补丁已存在（包括手工/legacy 补丁）时不重复写入。`textContentCompat: false` 且 `autoPatchUpstream: true` 时，激活按既有逻辑尝试回退。
- **显式 `autoPatchUpstream: false` 保持 opt-out**：不自动写上游文件，只报告 `missing`/诊断并提示手动 apply 或显式命令。
- **运行进程提示**：文件 `applied` 不等于当前进程已加载补丁。若补丁在本进程启动后写入（包括自动应用或 `/glm-fix text-content apply`），启动日志、status 文件、`/glm-fix status` 和命令结果都会提示重启 DSH；插件不会自动重启。
- **安全边界**：自动/命令应用遇到 `unsupported`、`not-found`、不可写或位于 `.asar` 内的目标时会给出诊断并拒绝写入，文件保持不变；`upstreamPiAiFile` 显式覆盖仍优先。命令行 `scripts/patch-pi-ai.mjs apply` 仍是可用的故障排查/自动化入口，但不再是正常使用的必需步骤。

### Windows/Desktop 注意

本轮在 Termux/Android 上完成实现与隔离测试；**Windows + DSH `0.3.0-rc.3` 未实测**。获得环境后需验证默认自动应用、`/glm-fix text-content apply|revert` 与重启提示。如果 pi-ai 位于打包后的 `.asar` 或只读目录中，诊断会报告 `.asar`/不可写/副本或解析不一致；可将 `upstreamPiAiFile` 指向实际可写且被加载的副本，或由平台侧提供可更新的安装/打包路径。补丁在本进程启动后写入时，需要重启 DSH 后再验证；不能用 `applied` 代替运行进程验证。

## FR-13：GLM-4.7-Flash / GLM-4.6V-Flash 与思考过程

正确 model id 为 **`glm-4.7-flash`** 和 **`glm-4.6v-flash`**；`glm-4.6-vflash` 是错误写法（会返回 HTTP 400 / 错误码 1211 “模型不存在”），不要使用。

- 当前 DSH 已能对这两个模型产生 `reasoning` 块；`low`/`medium`/`high` 对这两个模型都等价于“开启 thinking”，不是三种独立强度，`off` 可关闭 thinking。
- `reasoning_effort`（`max`/`high`/`low` 等）只受 **GLM-5.2 及以上**支持。
- 本插件不处理/不改写 reasoning 块、不设置 provider 参数、不修改 profile；FR-1 补丁只改 `convertMessages` 的 user 文本分支，因此不影响 assistant reasoning。direct/PTC 提示与 `/glm-fix` 无回归。
- model id 与 thinking 配置由用户的 profile/provider 配置管理；本插件的示例和验证文档只使用正确 id，错误 id 仅作为“错误示例”标注。

## FR-14：与 `dsh-glm-direct-mode` 的跨包关系（待用户确认，本轮不修改）

`dsh-glm-direct-mode@1.0.0` 目前只有 GLM 直连 preset 的 `cordis.patch.yml`，不含 pi-ai 用户输入补丁，也没有声明依赖 `dsh-glm-termux-fix`；因此在一个干净环境只安装该包时，仍会遇到 user content 数组问题（这不是当前 Windows 故障的原因，Windows 侧需要另行实测）。

评估与建议（未获用户确认前不修改该仓库）：

1. **保持两个包独立 + 明确安装关系（当前已可用）**：用户同时安装 `dsh-glm-direct-mode` 与 `dsh-glm-termux-fix`，并在 README 写明后者是用户输入兼容的前提；风险最低。
2. **推荐（需确认）：direct-mode 声明与 fix 的依赖/伴随安装关系**：在 direct-mode 的 README/package 声明中依赖 `dsh-glm-termux-fix`（或明确可选 peer + 安装步骤），必要时组合成 bundle 管理；需要验证 DSH 插件管理器依赖解析、两者同时启用时提示段/`/glm-fix` 不重复叠加，以及卸载/升级顺序。
3. **不推荐：在 direct-mode 复制一份最小补丁**：会产生双份补丁版本、备份/回滚/诊断分叉和重复修改风险；若确实无法建立依赖，才考虑抽取共享库并统一测试。

目前没有任何文件改动落到 `dsh-glm-direct-mode`；待用户确认方案后再实施。

## FR-16：GLM 429 / RATE_LIMIT 重试等待

**边界**：DSH 0.3 的 `retryPolicy` 属于 `llm-pi-ai.providers.<route>` 的 provider 配置，并在路由注册时被捕获；插件本体不能安全地替换已注册路由的重试策略，也不应修改用户 profile。本插件因此提供**只读诊断 + 可执行配置示例 + 文档**，不声称已替用户生效。

- `/glm-fix status` 与激活日志通过 `ctx.get('llm').providerRetryPolicy(provider)` 显示当前生效的 `mode`、`maxRetries`、`retryableCodes`、`initialDelayMs`、`maxDelayMs`、`jitterRatio`，并标记 `meetsRecommendation`。未配置 `retryPolicy` 的 provider 会显示 DSH 默认 `500 / 10000 / 0.1`，插件会在日志/状态中提示。
- 建议基线（需要在 profile 中由用户自行应用并重启 DSH）：

```yaml
- id: llm-pi-ai
  name: "@deepseek-ai/dsh-llm-pi-ai"
  config:
    providers:
      glm:
        # 保留现有 apiKeyEnv/api/baseURL/models 等字段，只增加下面这段：
        retryPolicy:
          mode: normal
          maxRetries: 5
          backoff:
            initialDelayMs: 5000
            maxDelayMs: 120000
            jitterRatio: 0.2
          # 不写 retryableCodes 时保留 DSH 默认集合（含 RATE_LIMIT）
```

  **重要**：DSH 的 patch 语义中同 id 配置会替换整个 `config`；请编辑现有 `llm-pi-ai` 行，把 `retryPolicy` 加到该行现有的 `providers.glm` 对象里，不要另起一个只含 `retryPolicy` 的同 id 行，否则会覆盖已有 models/baseURL。若也使用 `zai` 等其他 GLM/Zhipu provider 路由，需要分别为其添加（不修改非 GLM provider）。
- 采用后预期本地退避约为 5s、10s、20s、40s、80s（带 20% jitter，合计约 2.5 分钟，具体受 `Retry-After` 与 `maxDelayMs` 约束），仍是 `normal` 有界重试（5 次），不是无限重试，用户可取消。退避是 provider 路由级、不是按错误码分别配置，所以其它可重试错误也会等待更久。
- `scripts/patch-pi-ai.mjs` 的 apply/revert 与此无关；若需要观察重试请求，可在设置后查看 DSH 事件/日志中的 `agent/request-error` 与 retry 数据。**当前 profile 未被本插件修改**；只有用户应用配置后 `status` 的 `meetsRecommendation` 才会变为 `yes`。

## FR-17：无沙盒后端时的提权条件处理

**实现方式（DSH 0.3 专用）**：DSH 0.3 的工具声明由 provider/tool registry 拥有，`PromptPresentation` 不再携带工具表，`tools/pre-execute` 也不能改写参数；因此本插件在 Agent 作用域通过公开 tools 服务为 `bash`/`pwsh` 安装一个**同 schema 的执行包装**（不改 provider 声明、不改权限策略、不依赖已过时的 `system-prompt/assemble` 工具裁剪）。

- 包装先原样调用原始工具。仅当原始调用抛出 `SANDBOX_UNAVAILABLE`，且同时满足以下条件，才自动重试**一次**并附带 `sandbox_permissions: danger-full-access` 与非空 `justification`：
  - 当前 Agent 的 provider 属于插件配置的 GLM/Zhipu 路由（默认 `glm`、`zai`、`zhipuai`、`zhipu`，含 `glm`/`zhipu` 子串）；
  - 当前会话解析出的 sandbox mode 为 `read-only` 或 `workspace-write`；
  - 当前会话有效审批策略为 `ask`（`approval.overrideOf(session) ?? approval.config.policy`）；
  - 模型没有已经传入 `sandbox_permissions` 或 `justification`。
- 重试进入 bash/pwsh 工具**原有**的一次性审批流程，用户仍可批准或拒绝；包装不会调用审批服务、不自动批准、不绕过审批，也不修改 approval policy。结果写入现有工具结果/审计事件。
- **不动作**的情况：`approval=never`、`danger-full-access` 会话、非 GLM 路由、sandbox mode/审批/服务/路由不可读、或该工具定义未声明 `sandbox_permissions`。此时原错误原样返回。`sandboxEscalation: false` 可关闭整个包装。
- 由于 DSH 0.3 的工具声明由 provider/tool registry 拥有、审批策略又可在会话中变化，本插件**不复制**旧 guard 的 `system-prompt/assemble` 工具表裁剪路径，也不动态裁剪 bash/pwsh 原始 schema 中的提权字段；`approval=never` 时只是不进行自动重试，模型若自行携带提权参数仍由 DSH 原有审批/拒绝逻辑处理。
- 包装在每个 agent 的作用域内通过 `agent.ctx.tools.register()` 遮蔽同名工具定义；模型可见的 name/description/parameters/output/presentation/guidance 与原定义相同（仅 `execute` 包装变化）。插件卸载/重载时释放包装并重新安装；`/glm-fix status` 显示已包装 agent 数与工具名。
- **验证边界**：当前 Termux DSH 0.3.0-rc.1 已确认 agent 作用域包装注册成功（多个 live agent）、普通 `bash` 调用正常、错误形态为 `SandboxUnavailableError`/`SANDBOX_UNAVAILABLE`；隔离测试覆盖 escalate/never/override-never/danger-full-access/未知 mode/非 GLM/已带参数/无 schema。**实际审批弹窗、批准/拒绝以及批准后命令执行未在本会话中手工完成**（本自动化会话不能代替用户点击审批；不应偷偷自动批准）；需要在有审批答案器的 GUI 会话中手动验证。
- 兼容缺口：这是 DSH 0.3 的工具作用域实现；DSH 0.4 的工具 API/声明属于另一次适配，本轮不开始。自动化测试无法覆盖真实审批 UI。

## FR-9：分发、发现与发布

仓库：<https://github.com/pythonWsr/dsh-glm-termux-fix>

- `package.json` 保持合法 bundle 清单：`dsh.bundle.patch` 指向 `cordis.patch.yml`，声明 `engines.dsh: ^0.3.0-rc.1`、`name`/`version`/`files`/`repository`/`homepage`/`bugs`/`license`；`cordis.patch.yml` 的插件行唯一且可加载。
- 仓库已添加 `dsh-plugin`、`dsh`、`deepseek-harness`、`glm`、`zhipu`、`termux` 等 GitHub topics，供社区索引（如 dshfind 等按 topic 广播的索引）发现；仓库描述说明 GLM/Termux 兼容、权限/审批适配与 `/glm-fix` 命令。
- 安装/更新路径：npm 包 `dsh-glm-termux-fix`（GUI Add plugin 或 `dsh plugin --profile web add dsh-glm-termux-fix`）、Git 规格（`github:pythonWsr/dsh-glm-termux-fix`）、公开 tarball URL（`https://github.com/pythonWsr/dsh-glm-termux-fix/archive/refs/tags/v1.4.0.tar.gz`），以及本地目录/`plugin_manager`。
- 自动发布：`.github/workflows/npm-publish.yml` 在推送 `v*` tag 或手动 `workflow_dispatch` 时运行；使用 npm Trusted Publishing（GitHub OIDC，`id-token: write`，无需 `NPM_TOKEN`）。版本已存在时会跳过发布；若 npm Trusted Publisher 配置了 GitHub Environment，需要在 publish job 中设置同名 `environment`。
- 每个版本在 `CHANGELOG.md` 记录并打 tag；GitHub Releases 用于发布对应版本的安装说明与变更摘要（若某版本暂未出现在 Releases，以 tag 与 CHANGELOG 为准）。
- `dsh-promotion.json` 是按 R4 提供的可选推广元数据草案（一句话定位、目标场景、差异点、可接受的推荐形式），其中 `indexStatus` 为 `not-asserted`，**不表示** DSH 或任何社区索引已经接受、收录或验证本插件。DSH 0.3.0-rc.1 不会自动读取该文件；索引站是否消费由各索引自行决定。
- R1~R4（内置索引发现层、安装源回退、收录诊断工具、官方推广信号）属于 DSH 平台侧需求，不在本插件实现范围内；本插件只做仓库侧可发现性/安装性准备。

## 诊断与状态

- 日志（`diagnostics: true` 时）：激活摘要、pi-ai 补丁状态/来源/文件路径、补丁缺失时的可执行修复提示。不含密钥、凭据或文件正文。
- 状态文件：`$DSH_HOME/dsh-glm-termux-fix/status.json`（最近一次激活的配置摘要、补丁状态、三个提示段与 `/glm-fix` 命令是否已注册）。
- 插件状态：`$DSH_HOME/dsh-glm-termux-fix/state.json`（最后解析路径、补丁来源、备份路径；用于回滚和升级后诊断）。
- 备份目录：`$DSH_HOME/dsh-glm-termux-fix/backups/`。

## 卸载、重装与回滚

1. 在 Plugins 页面移除 `GLM Termux 修复`（或由 `plugin_manager` 的 `remove_bundle` 移除）。
2. 若插件或手工步骤曾修改上游 pi-ai，且希望恢复原始行为，运行 `node scripts/patch-pi-ai.mjs revert`，然后重启 DSH。若补丁是插件自动应用的，插件卸载后补丁**不会自动消失**，因为 pi-ai 可能已被其它 provider 使用；脚本会明确显示当前状态。
3. 重装后运行 `status` 与 `apply` 即可恢复；命令均幂等。

如果希望自动恢复，可在卸载前把 `autoPatchUpstream` 设为 `true` 且 `textContentCompat: false`，重启激活时插件会按备份还原，然后再卸载。

## 从手工 pi-ai 补丁迁移

- 插件识别已有的手工补丁标记 `// dsh-termux-fix:`，检测为 `applied` / `origin=legacy`，不重复修改、不改写其标记；FR-1 立即可用。
- 手工补丁通常不在 `dsh-termux` 的自动重放补丁集合中；若 `dsh update` 覆盖了 pi-ai，插件会报告 `missing`，需要运行本插件的 `apply` 命令，或开启 `autoPatchUpstream` 后重启。插件不会静默当作已修复。
- 若需要回滚手工补丁：`node scripts/patch-pi-ai.mjs revert`（会先按已知结构生成原始备份再还原）。

## 验证清单

1. `node --check` 所有 JS 文件通过。
2. `node scripts/patch-pi-ai.mjs status` 显示 `applied`（已有手工补丁时为 `origin: legacy`）。
3. 安装到 `web` profile 后，重启并确认 Plugins 中存在已启用的 `dsh-glm-termux-fix` 行。
4. 在 `glm-4-flash` 会话中请求读取工作区外文件，模型应发起 `read` 工具调用并返回内容；继续提问验证多轮与旧会话恢复。
5. 在 `danger-full-access` 的 `glm-4-flash` 会话中明确要求调用 `bash` 执行只读诊断命令（例如 `gh run list --status failure --limit 10`），模型应直接发起 `bash` 调用并回报结果，而不是只输出命令。涉及修改/修复的请求仍应等待用户批准。
6. 在 `workspace-write`（approval `ask`）会话中确认系统提示包含 `dsh-glm-termux-fix:permission-mode` 且显示实际模式；请求只读命令时应通过 `sandbox_permissions: "danger-full-access"` + `justification` 触发用户审批并等待结果。批准后执行一次，拒绝/取消/不可用后模型应停止并说明，不循环重试。
7. 在 `read-only`（approval `ask`）下确认读取正常、写入请求被正确说明为只读限制并请求用户切换权限；在受限模式 + `approval/policy: never` 下确认模型不会设置 `sandbox_permissions`、不会重试被拒操作。
8. 权限模式提示段在 `danger-full-access` 下不宣称受限模式能力；在 `read-only`/`workspace-write` 下不出现“无需审批”“拥有完全权限”的误导。
9. 按上文“手动切换权限并验证”测试 `request_writable_path`、`safety_ask` 以及批准/拒绝结果。
10. 非 GLM 会话（如 `deepseek-flash`）工具调用无回归，且其系统提示不含本插件 section。
11. 将 `readPermissionClarification`、`readOnlyCommandExecution` 或 `permissionModeGuidance` 设为 `false`（或把对应 hint 设为 `""`）后重载/重启，对应提示段不再输出；将 `textContentCompat` 设为 `false` 且 `autoPatchUpstream: true` 后重启，`status` 应回到 `missing` / 原始行为。
12. 公开验证记录（已脱敏）见 [docs/VERIFICATION.md](docs/VERIFICATION.md)。
13. 在 GLM `glm-4-flash` 会话的 GUI 命令框依次验证（命令不产生模型消息）：
    - `/glm-fix status` 显示当前路由、三个提示项的生效值与来源、`text-content` 的全局补丁状态；
    - `/glm-fix off` 后下一次模型请求不再带三个插件提示段（其它会话不受影响）；`/glm-fix on` 恢复；
    - `/glm-fix readonly-command off` 等按项开关、`/glm-fix all on|off`、`/glm-fix reset`；
    - `/glm-fix text-content apply|revert`（`on|off` 别名）会显式全局应用/回退补丁并提示重启；它不改变会话提示覆盖，`/glm-fix on|off`、`reset`、`status` 也不会隐式应用/回退补丁；
    - 未知参数（如 `/glm-fix bogus on`）返回错误且状态不变；
    - 在非 GLM/智谱路由会话中运行命令，提示段不会生效且输出明确说明。
14. 隔离/新 profile 中从公开来源安装（`github:pythonWsr/dsh-glm-termux-fix` 或 tag tarball），确认 bundle 被选中、插件行可运行、`/glm-fix` 已注册；再按 tag 更新并确认版本变化。
15. 仓库为 public、默认分支 `main`，版本 commit/tag 已推送，GitHub Release 存在，GitHub topics 包含 `dsh-plugin` 等；本地 `git status` 干净，公开文件不含凭据、`.dsh` 状态、真实会话 ID 或本机绝对路径。
16. **direct GLM 模式**：使用直连 GLM preset 的 `glm-4-flash` 会话，请求读取工作区外文件；确认模型直接调用 `read`（不是 `run_code`），必要时应能在同一 turn 多次调用并正确回答，原有行为不回退。
17. **PTC/Code Mode**：在 `ptc` preset + `glm-4-flash` 会话中确认系统提示含 `tools:ptc-only`，插件三个 section 使用 PTC 文案（`run_code` + `tools.read`/`tools.bash`，不再要求直接调用 read/bash），`/glm-fix status` 显示工具呈现为 PTC/Code Mode；请求读取文件时观察是否产生 `tool/call` `run_code`。若模型仍只输出文本，请记录为模型能力限制，不要误报为通过。
18. **缺失 commands 服务降级**：在未组合 `dsh-commands` 的 profile（或隔离测试）中加载插件，确认日志/状态显示命令未注册但不报错，三个提示段与补丁仍工作。
19. **依赖声明核对**：`package.json` 的 `peerDependencies`/`peerDependenciesMeta` 与 README“依赖与可选服务”一致；插件不依赖/不修改本地 preset `@local/dsh-preset-glm`、`dsh-glm-mode` 或 `dsh-agent-preset`，公开文件中无本地 preset 路径。
20. **FR-12 诊断**：执行 `node scripts/patch-pi-ai.mjs diagnose` 与 `/glm-fix status`，确认显示目标 pi-ai 路径/版本/状态、运行时解析路径、其他副本、`autoPatchUpstream` 与警告；模拟自定义 `upstreamPiAiFile`、多副本与路径含 `.asar` 时输出准确，不修改文件。
21. **FR-15 默认自动应用**：在干净临时环境用默认配置安装/重启插件（不执行 CLI `apply`），确认 `autoPatchUpstream: true`、补丁从 `missing` 变为 `applied`、先创建备份、日志/`/glm-fix status` 提示需要重启 DSH；重启后确认 `glm-4-flash` 读取输入。显式 `autoPatchUpstream: false` 时不写上游并报告 `missing`；若已有 legacy 补丁，不重复写入。
22. **FR-13 模型与思考**：确认文档/示例只使用 `glm-4.7-flash`、`glm-4.6v-flash`；错误 id `glm-4.6-vflash` 只作为错误示例出现；`low`/`medium`/`high` 描述为等价开启 thinking、`off` 可关闭、`reasoning_effort` 仅 GLM-5.2+；direct/PTC 与 `/glm-fix` 无回归。
23. **FR-14 跨包**：本轮不修改 `dsh-glm-direct-mode`；按报告评估方案，待用户确认后再实施依赖/打包闭环。
24. **FR-15 全局命令与失败保护**：`/glm-fix text-content apply|revert`（`on|off` 别名）应用/回退成功并提示全局作用域与重启、不改变会话提示项；对 unsupported、不可写、`.asar` 或 not-found 返回具体诊断且文件内容不变；`/glm-fix on|off`、`reset`、`status` 不隐式修改全局补丁。
25. **FR-16 429 重试策略**：确认 `/glm-fix status`/日志显示 `glm` 当前 `retryPolicy` 并在仍为 `500/10000/0.1` 时警告；由用户在 profile 的现有 `llm-pi-ai` 行加入建议的 `retryPolicy` 并重启后，status 显示 `meetsRecommendation=yes`、`initialDelayMs=5000`/`maxDelayMs=120000`/`jitterRatio=0.2`；再验证 429 不再约 18 秒耗尽 5 次重试。插件不自动应用该配置。
26. **FR-17 沙盒提权包装**：确认 `/glm-fix status` 显示已包装 agent/tools；在 `workspace-write` + `ask` + 无沙盒后端的 GLM 会话中请求 `bash`，应弹出既有一次性 `danger-full-access` 审批（批准/拒绝由用户操作），不再直接静默返回 `SANDBOX_UNAVAILABLE`；`approval=never`、`danger-full-access`、非 GLM 路由及状态未知时不触发提权重试；普通 bash 与 direct/PTC 无回归。

## 已知限制

- FR-1 依赖上游文件修改；任何 pi-ai 升级都可能改变代码布局，插件会报告 `unsupported` 而不是猜测性修改，需要更新插件或手工处理。
- 该补丁对所有走 `openai-completions` 的路由生效（纯文本 user 内容改为字符串），不止 `glm`；已验证当前环境的非 GLM 路由无回归。若未来某路由确实依赖数组形式的纯文本 user 内容，可先关闭兼容层并反馈。
- 切换配置后 pi-ai 已加载的进程不会热替换已加载模块，通常需要重启 DSH 才能让补丁的开关生效；FR-2/FR-4/FR-6/FR-7 提示段在插件重载后即时生效，权限模式切换后的文案在下一次提示组装时更新。
- FR-4/FR-6/FR-7 只修改提示文本，不拦截或强制工具调用；模型仍可能偶尔不调用工具、写错 CLI 参数或误解审批结果。真实权限、审批、写保护与 `dsh-safety` 行为仍由 DSH 及其它插件决定。
- 受限模式下的 `bash` 无法在本机运行是 Termux/Android 没有可用沙盒后端的真实行为；插件不会伪造沙盒或自动切换权限预设/审批策略。
- FR-16 的 `retryPolicy` 只能由用户在 profile 的 `llm-pi-ai.providers.<route>` 中应用；插件只读诊断和给出建议，不修改 profile，当前 profile 默认仍是 `500/10000/0.1`。实际 429 等待时长未在本轮模拟，需应用配置后由真实限流验证；该退避是 provider 级，非 429 独占。
- FR-17 是 DSH 0.3 的 agent 作用域工具包装：仅在原调用 `SANDBOX_UNAVAILABLE` 后重试一次并进入工具自身审批路径；第二次调用不会重新执行 `tools/pre-execute` 监听（同一命令已在原调用中通过），但不绕过 bash/pwsh 的提权审批。真实审批弹窗/批准/拒绝未在本自动化会话中手工验证；DSH 0.4 的工具 API 未适配。
- 若审批提示被禁用（`approval/policy: never`），受限模式下 `bash` 升级审批与 `request_writable_path` 会被 DSH 拒绝；插件提示模型停止并说明，而不是绕过。`safety_ask` 使用 `dsh-safety` 独立通道，其可用性以该插件实际注册的工具为准。
- `/glm-fix` 依赖 profile 中的 `@deepseek-ai/dsh-commands` 服务；缺少该服务时会安全跳过命令注册，提示/补丁功能仍工作。`/glm-fix` 的输出与覆盖只作用于当前会话的插件提示，不改变模型能力、权限或其它插件。
- `/glm-fix` 的会话覆盖保存在进程内，重启 DSH 或重载插件后恢复配置默认；不持久化到会话日志。`text-content` 是全局上游补丁，不能按会话切换；只有显式的 `/glm-fix text-content apply|revert` 会修改全局上游文件。
- 本机现有 `web` profile 中无法通过本插件会话自动切换权限预设，`/glm-fix` 也不能切换权限预设；需要在 GUI 中手动切换后验证相应模式行为。
- npm 已发布（1.3.1 起）；当前版本由 tag 推送触发的 Trusted Publishing 工作流发布（若该工作流尚未完成，以 npm 页面实际版本为准）。DSH 0.3.0-rc.1 不会读取 `dsh-promotion.json`，社区索引是否采用该草案由各索引决定。R1~R4 属于 DSH 平台侧需求，不在本插件实现范围。
- PTC/Code Mode 下的提示已与 `tools:ptc-only` 对齐，但 `glm-4-flash` 仍可能只输出工具调用文本而不产生 `run_code` 工具调用；这是模型能力限制，需按验证清单在新的/切换后的 PTC 会话手动确认。
- 新安装默认 `autoPatchUpstream: true`，会在激活时改写上游 pi-ai（先备份、可回退；受 `textContentCompat` 控制）；不希望自动改写时请显式设为 `false`。只检查到 `applied` 不能证明运行进程已加载补丁，必须结合运行时解析/副本诊断与重启状态；插件不会自动重启 DSH。
- Windows / DSH `0.3.0-rc.3` / Desktop `.asar` 环境未在 Termux 上实测；`import.meta.resolve` 解析探测可帮助定位副本但不等同于运行时模块加载证明；如位于 `.asar` 或只读位置，需设置 `upstreamPiAiFile` 或由平台侧处理。
- FR-13 的模型 id/thinking 行为由用户 profile 和 DSH/pi-ai 负责，本插件只更新文档，不改写 reasoning 或 provider 参数；FR-14 的 direct-mode 跨包修改尚未确认和实施。
- 未提供独立 UI 面板；状态通过日志、`status.json` 和命令行输出查看。
- 本插件不负责提升模型通用推理能力或修复所有幻觉。
- 公开验证记录中的本机路径、真实会话 ID 与内部运行状态已脱敏或不入库。

## 安全说明

- 不读取、不打印 API key、token 或任何凭据文件内容。
- 不删除用户数据；状态与备份只写入 `$DSH_HOME/dsh-glm-termux-fix/`。
- 不修改 profile 的 `package.json`/`cordis.patch.yml`（由插件管理器完成安装）；不修改会话事件格式。
- 发布审计要求见 `.gitignore` 与 `docs/VERIFICATION.md`。

## 许可证

MIT，见 [LICENSE](LICENSE)。
