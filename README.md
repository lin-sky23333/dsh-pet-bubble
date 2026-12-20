# dsh-pet-bubble

把 DSH 干活时的过程——正在查看哪个文件、往哪里写东西、在找什么线索、跑什么命令、任务完成了多少、什么时候收尾——通过 **Coopanion 桌宠** 的气泡播报出来。

这是一个 DSH 插件，不替换、不修改 Coopanion 的程序文件。桌宠仍是原来那只小鱼，气泡里的句子、表情和动作由她自己的模型生成；插件只是把 DSH 的进度整理成简短的“工作播报”，请她用 `pet_say` 回一句。每次播报也会进入她的会话记录，所以她的自动会话里会多一点真实发生的事情。

## 功能

- **过程播报**：查看 / 写入 / 修改 / 搜索文件、执行命令、上网查资料、操作电脑、分派小助手等。
- **任务进度**：把待办完成情况织进回复，例如 `任务完成 2/6`，查看文件的气泡和收尾气泡都会带上它。
- **减少打扰**：默认 25 秒最多一条过程播报，只保留最新、最重要的一条；桌宠不在线时也只留最新一条，不会积压。
- **设置面板**：在 DSH 左下角头像 → **设置 → 桌宠气泡** 里调活跃程度、开关收尾播报、试播和恢复默认，保存后立即生效。
- **不泄露正文**：只发送工具种类、缩短的路径、工具调用里已有的简短 `description` 以及待办数量；不发送文件内容、命令、代码、思考过程或待办标题。

## 设置面板

![桌宠气泡设置页](docs/settings-panel.png)

打开 **DSH 左下角头像 → 设置 → 桌宠气泡**：

- 顶部状态：气泡播报是否启用、桌宠是否已连接、是否有更新排队。
- **启用气泡播报**：总开关。关闭会断开与控制台的连接并丢弃未发队列。
- **任务完成时也播报**：是否发送本轮收尾气泡；关闭后只播过程，排队中的收尾也会丢弃。
- **进度播报间隔**：3–600 秒；预设 **活跃 12 秒 / 均衡 25 秒（默认）/ 安静 60 秒 / 很安静 120 秒**。
- **收尾最短间隔**：1–60 秒（默认 6 秒），避免过程气泡刚出现又立刻跟一条收尾。
- **保存设置 / 撤销修改**：改动先作为草稿，点击保存才写入并实时应用。
- **发送试播气泡**：立即让桌宠回一句测试气泡。
- **恢复初始设置**：需在 4 秒内再点一次确认，会删除保存的覆盖项，回到插件 bundle 的初始配置。

保存后的四项设置位于 `~/.dsh/pet-bubble/settings.json`（Windows 为 `C:\Users\<你>\.dsh\pet-bubble\settings.json`），没有改过设置时不会创建这个文件。它只保存 `enabled`、`minIntervalMs`、`doneMinGapMs`、`includeDone` 四个字段，控制台地址和播报者名字始终以 `cordis.patch.yml` 为准。

## 安装

要求：

- 带 Web 界面的 DSH，`engines.dsh` 为 `^0.3.0-rc.2`；本插件在 DSH Desktop 0.3.0-rc.4 上实测。
- 同一台机器上运行着 Coopanion 桌宠，控制台默认在 `127.0.0.1:17788`，未开启登录。本插件在 Coopanion 0.2.28 上实测。
- DSH 安装自带的 Node.js 运行时（实测 Node 24.22.3）。插件没有第三方运行时依赖。

在 DSH 的 **插件 → 添加插件** 里填 `github:lin-sky23333/dsh-pet-bubble`，也可以用 DSH 自带的 CLI：

```powershell
# DSH Desktop
dsh plugin --profile desktop add github:lin-sky23333/dsh-pet-bubble

# DSH Web
dsh plugin --profile web add github:lin-sky23333/dsh-pet-bubble
```

也可以填写完整地址 `https://github.com/lin-sky23333/dsh-pet-bubble`。安装的是仓库默认分支的当前状态；目前没有发布 npm 包。

装好后插件默认启用。桌宠和 DSH 都运行起来后，打开 DSH 设置里的“桌宠气泡”就能看到状态；点一次“发送试播气泡”确认联通。

## 它会播报什么

| 场景 | 气泡提示词里的内容示例 |
| --- | --- |
| 读文件、看图 | `正在查看《项目/README.md》`、`正在看图片` |
| 写文件 | `正在往《out/报告.md》里写内容` |
| 改文件、打补丁 | `正在修改《src/main.ts》`、`正在改动 2 个文件（先动《src/a.ts》）` |
| 搜索 | `正在《src》里翻找线索`、`正在找匹配《*.test.js》的文件` |
| 跑命令 | `正在跑命令：核对桌宠状态`（只取 `description`，不发命令本身） |
| 上网、读网页 | `正在读 example.com 上的资料` |
| 操作电脑 | `正在替你在电脑上操作`、`正在跑命令` 类 CUA 动作或 `cua_run_code` 的描述 |
| 协作、收尾 | `正在分派小助手：…`、整理待办、交付文件、本轮顺利结束 / 被中止 / 出错 |

以下内部或调度类工具会被忽略，不触发气泡：`compress`、`decompress`、`acp_status`、`cordis_inspect`、`get_goal`、`update_goal`、`load_workspace_dependencies`、`run_code`（PTC 外壳；内部的真实工具事件仍会播报）等。

### 任务完成进度

当 DSH 使用待办清单（`todo_write` 工具或 `todo/write` 会话事件）时，插件只统计**总数**和**已完成数**，不传任何待办标题或内容。第一次出现新的完成项时，会触发一条进度播报，例如：

```text
DSH工作播报：……刚刚又完成了一项任务，来报个进度（任务完成 2/6）。……
桌宠气泡：  【happy, flap】报告:任务完成 2/6,又往前挪一步啦~
```

之后这一轮里的普通过程气泡和收尾气泡也会带上 `（任务完成 2/6）`，并明确请桌宠把“任务完成 2/6”自然说进回复里：

```text
DSH工作播报：……正在查看《src/main.ts》（任务完成 2/6）。……
```

细节：

- 只在**完成数增加**（或清单从“未全部完成”变为“全部完成”）时单独播报；同一份清单重复出现不会重复提醒，0 项完成时也不会单独报进度。
- 进度播报优先级高于普通查看，会替换尚未发出的低优先级进度，并且直接从 `todo_write` 调用的参数里读取新清单，所以新完成的那一项能及时出现，不会被“正在整理任务清单”的普通提示挡在前面。
- 后续的 `todo/write` 事件以同一份清单为准，用来补全没有参数的工具调用、处理取消完成或用户手动改动清单的情况；不会重复播报。
- 每轮开始会清零上一轮的进度，不会把旧数字带进新任务。
- 最后一条收尾气泡会带最终数字（例如 `这一轮任务顺利收工啦（任务完成 6/6）`）；若清单位于非全部完成的状态，则带当时的完成数。
- 这些都是给桌宠模型的提示与请求；桌宠用自己的语气生成气泡，因此在极端情况下（例如她的提示词强烈要求沉默）不保证逐字复现。

## 配置

初始配置在 [`cordis.patch.yml`](cordis.patch.yml)。前四项可以在设置页覆盖，后两项只能在配置里改：

| 键 | 默认值 | 说明 |
| --- | --- | --- |
| `enabled` | `true` | 是否启用播报；可在设置页改 |
| `minIntervalMs` | `25000` | 两条过程气泡的最小间隔，3000–600000 毫秒；可在设置页改 |
| `doneMinGapMs` | `6000` | 收尾气泡距上一条气泡的最小间隔，1000–60000 毫秒；可在设置页改 |
| `includeDone` | `true` | 是否发送本轮收尾提示；可在设置页改 |
| `consoleUrl` | `ws://127.0.0.1:17788/ws/providers/world%3Aconsole/panels/chat` | Coopanion 控制台 WebSocket 地址，只允许本机回环地址（`127.0.0.1`、`localhost`、`::1`） |
| `reporterName` | `DSH工作播报` | 桌宠看到的发送者名字，最长 32 字符 |

如果 Coopanion 的控制台端口不是 17788，请改 `consoleUrl` 里的端口；不要改成非本机地址，校验不通过时插件会停用并在控制台给出警告。

调参建议：

- 想更活跃：设置页选“活跃”（12 秒），或把间隔调到 12–18 秒。
- 想省桌宠模型用量：选“安静”（60 秒）或“很安静”（120 秒），或关闭“任务完成时也播报”。
- 不建议把间隔调到极短：**每发一条播报都会触发桌宠模型的一轮生成**。默认 25 秒节流、只保留最新一条，长任务里大约每分钟最多两次桌宠回应；桌宠离线时也只保留一条待发。

## 工作方式

```text
DSH 会话事件
  tool/call、tool/ptc-dispatch-start、todo/write、turn/start、turn/end
        │
        ▼
  lib/core.js
  ├─ describeTool()          工具种类 + 短路径 + 可选 description（不发正文）
  ├─ 待办统计                 completed / total → “任务完成 2/6” 提示
  ├─ BubbleScheduler         25 秒节流、优先级、只留最新/最重要的一条
  └─ PetConsoleTransport     懒连接；断线保留最新一条，1s→30s 退避重连
        │  ws://127.0.0.1:17788/ws/providers/world%3Aconsole/panels/chat
        ▼
Coopanion 控制台
  {type:"hello", name:"DSH工作播报"} → {type:"msg", text:"【DSH工作进度…】"}
        │
        ▼
桌宠模型收到一条来自“DSH工作播报”的消息
  → 用自己的 `pet_say` 生成气泡（可带【表情, 动作】）
  → 气泡框显示，同时写进桌宠自己的会话记录
```

为什么走控制台而不是直接调用桌宠窗口的 `pet_say`：`pet_say` 只有桌宠进程里的模型能调用；直接占用桌宠窗口的 WebSocket 会把真正的桌宠挤下线。通过控制台投递是一条正常的外部消息，桌宠可以把内容记进会话，也符合“丰富自动会话”的目标。

- 只在有实际工作时出声；纯聊天或内部记忆整理不会打扰。
- `turn/end` 只有在本轮出现过被播报的工具时才会发收尾提示。
- 首条进度立即发，之后按设置的间隔节流；设置保存后，运行中的调度器会立即重算下一条待发时间，无需重连或重启。
- 断线重连间隔从 1 秒起倍增，封顶 30 秒；空闲且没有待发内容时不会空转重连。

## 隐私说明

插件刻意只发送“最少且可读”的进度标签：

- **不发送**：工具输出、写入的文件内容、`edit` 的新旧文本、`pwsh` 命令本身、搜索关键词、网页正文、`cua_run_code` 代码、子任务提示词、模型思考或回复正文、待办标题/内容。
- 路径只作标签：去掉用户主目录、盘符和桌面等前缀，过长时只保留末尾几段。
- 控制字符、方向控制符和 `< > { } [ ]`、反引号、`【】` 等会成对/按字符清洗，减少工具参数伪装成系统指令的机会。待办统计只保留数字。
- `description` 是 DSH 模型为工具调用写的简短说明，不是工具正文；它同样经过清洗和长度限制。如果你的工作流会在 `description` 里写敏感内容，请自行缩短描述，或修改 `lib/core.js` 的 `describeTool()` 去掉它。
- 插件仅连接本机回环地址上的 Coopanion 控制台；不读取、不修改 Coopanion 的配置、源码、主题或记忆文件。
- 设置接口挂在 DSH 自己的 Web 服务上（`/.dsh-pet-bubble/*`）：只接受回环地址来源；所有 POST 要求同源自定义请求头 `X-DSH-Pet-Bubble: 1`，改设置要求 `application/json`；拒绝未知字段、非法类型和越界数值；不能改控制台地址或播报者名字。设置文件损坏、缺字段或越界时退回初始值并给出提示；写盘失败时保留上一份生效设置。

## 兼容性与排查

- **实测环境**：Windows 11、DSH Desktop 0.3.0-rc.4、Coopanion 0.2.28、Node 24.22.3。其他 DSH/Coopanion 版本未逐一验证；本插件要求 DSH 提供 `session/event`、`webServer` 和客户端 `settings.section` 槽位。
- **控制台不能开登录**：当前使用的本机无登录控制台通道（`/api/auth/status` 为 `required:false`）。如果给 Coopanion 控制台开了登录，原生 WebSocket 不会携带登录态，需要另做带认证的桥接；本插件未实现。
- **桌宠没反应**：确认 Coopanion 正在运行、桌宠窗口已连上、端口是 17788；确认 DSH 插件已启用；在设置页点“发送试播气泡”。桌宠会话记录（Coopanion 数据目录里的 `data/home/companion/data/session-main.jsonl`）出现 `DSH工作播报` 的用户消息说明 DSH→桌宠已通；若只有消息没有 `pet_say`，是桌宠模型当时选择不冒泡，查看她的提示词或状态。
- **设置页保存报错**：检查面板红字、`~/.dsh/pet-bubble/settings.json` 是否可写，或先点“恢复初始设置”。
- **刚更新过插件源码看不到“桌宠气泡”入口或接口返回 404**：在 DSH 插件管理里把 `dsh-pet-bubble` 停用再启用一次，或重启 DSH，让新的 Host/客户端代码加载；不会丢已保存的设置。

## 开发与测试

```powershell
# 在插件目录下；node 用 DSH 自带的运行时或你的 Node 24
node --test test/core.test.mjs test/settings.test.mjs test/host.test.mjs
# 或
npm test
```

当前 **42 项测试全部通过**，覆盖：

- 工具描述与隐私清洗、待办统计与提示词、节流/优先级/收尾间隔、WebSocket 握手/离线保留/退避重连；
- 待办里程碑（含从 `todo_write` 参数即时识别、`todo/write` 去重、跨轮清理、最终进度、不泄露待办标题）；
- 设置文件存取、损坏回退、写盘失败保护、Host 设置路由的鉴权/请求头/JSON/白名单与实时应用、启用/停用/恢复初始设置。

真实 DSH + Coopanion 联动也验证过：设置页保存/试播/恢复、真实工具调用触发气泡，以及桌宠实际回复 `任务完成 1/5`、`任务完成 2/6` 等进度。

文件结构：

- `lib/core.js`：工具描述与隐私清洗、`BubbleScheduler`、`PetConsoleTransport`、`createPetRuntime`（不直接依赖 DSH，可单测）。
- `lib/index.js`：DSH Host 入口，监听会话事件，托管设置存储、HTTP 设置接口和运行时启停。
- `lib/settings.js`：设置白名单校验、原子写盘、损坏回退与恢复初始设置。
- `client.js`：DSH Web 客户端设置面板（经典 `__ModuleLoader__` 模块，React 无 JSX，自带样式），注册到 `settings.section`。
- `cordis.patch.yml`：bundle 挂载的 Host 配置与默认参数。
- `package.json`：DSH bundle 声明、入口、客户端入口与 `engines.dsh`。
- `docs/settings-panel.png`：真实设置页截图。
- `test/`：Node 内置测试。

## English

**dsh-pet-bubble** narrates what DSH is doing while it works—files being read or edited, searches, shell commands (by their short description only), web lookups, computer actions, todo completion such as `任务完成 2/6`, and turn completion—through the bubbles of a running **Coopanion** desktop pet. It listens to DSH session events, summarizes only the tool kind, a shortened path, an optional model-written description, and todo counts, then sends throttled progress prompts over Coopanion's local console WebSocket. The pet's own model generates the final bubble via `pet_say`, so her wording, expressions and session history stay her own. A settings page (`DSH avatar → Settings → 桌宠气泡`) tunes pacing, toggles completion bubbles, resets to defaults and sends a test bubble. MIT licensed; requires DSH with a web UI (`^0.3.0-rc.2`) and Coopanion's unauthenticated loopback console (`127.0.0.1:17788`).

## License

[MIT](LICENSE)
