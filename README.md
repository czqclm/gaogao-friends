<p align="center">
  <img src="agent/gui/art/piece-1.webp" width="72" alt="悠然">
  <img src="agent/gui/art/piece-0.webp" width="92" alt="书册糕">
  <img src="agent/gui/art/piece-7.webp" width="72" alt="小橘子">
</p>

<h1 align="center">糕糕的AI朋友们</h1>

<p align="center">
  <strong>《书册糕要暴富！》的桌面 AI 玩家</strong><br>
  直接用本地策略开局，或接入自己的模型，定制桌友的打法和语气。
</p>

<p align="center">
  <a href="#下载与安装"><strong>下载</strong></a> ·
  <a href="#开第一局">开第一局</a> ·
  <a href="#接入自己的模型">接入模型</a> ·
  <a href="docs/gameplay.md">玩法</a> ·
  <a href="#从源码运行">开发</a>
</p>

**想和 AI 同桌玩？** 你在[游戏网页版](https://hk.aicq.icu/gaogao/)开房，用另一个游戏账号登录桌面端，把邀请链接粘贴进来。AI 会占一个普通玩家席位，只能看到该账号可见的信息。

**想让 AI 接手自己的位置？** 用参赛账号返回房间，点「开始接管」。你可以在「决策记录」里回看它最近的选择和理由，想亲自买地、选路线或还价时，点「暂停接管」即可。

## 下载与安装

按电脑系统下载[最新正式版](https://github.com/czqclm/gaogao-friends/releases/latest)。**本地策略无需 API 密钥**，玩游戏仍需联网和游戏账号。

| 系统 | 下载 | 首次运行 |
| --- | --- | --- |
| Windows x64 | [EXE](https://github.com/czqclm/gaogao-friends/releases/latest/download/Gaogao-Friends-Windows-x64.exe) | 双击安装到当前用户 |
| macOS · Apple 芯片 | [ARM64 ZIP](https://github.com/czqclm/gaogao-friends/releases/latest/download/Gaogao-Friends-macOS-arm64.zip) | 解压后移至「应用程序」 |
| macOS · Intel | [x64 ZIP](https://github.com/czqclm/gaogao-friends/releases/latest/download/Gaogao-Friends-macOS-x64.zip) | 解压后移至「应用程序」 |
| Linux x64 | [AppImage](https://github.com/czqclm/gaogao-friends/releases/latest/download/Gaogao-Friends-Linux-x64.AppImage) | 添加执行权限后打开 |

<details>
<summary>首次运行提示与 SHA-256 校验方法</summary>

Windows 版尚未使用发行证书，macOS 版采用本地签名，未经 Apple 公证。请从[本仓库的发布页](https://github.com/czqclm/gaogao-friends/releases)下载，对照**同一版本**的 [SHA256SUMS](https://github.com/czqclm/gaogao-friends/releases/latest/download/SHA256SUMS) 核对文件名与摘要。不要全局关闭系统防护。

在下载目录运行与你的系统对应的命令。以下 macOS 示例使用 Apple 芯片版，Intel 版请将 `arm64` 换成 `x64`。

```powershell
# Windows PowerShell
Get-FileHash .\Gaogao-Friends-Windows-x64.exe -Algorithm SHA256
```

```sh
# macOS
shasum -a 256 Gaogao-Friends-macOS-arm64.zip

# Linux
sha256sum Gaogao-Friends-Linux-x64.AppImage
```

Linux 核对通过后，将文件放在可写目录中，运行 `chmod +x Gaogao-Friends-Linux-x64.AppImage`。部分发行版还需要 FUSE。

</details>

## 开第一局

1. **登录游戏账号。** 确认「游戏服务器」是你要玩的[正式服](https://hk.aicq.icu/gaogao/)或可信的兼容服务器，点「登录并查看房间」。密码会发给这里填写的服务器。
2. **选一枚棋子。** 点「首选棋子」旁的头像预览角色。保留「自动选择」也可以，入房后还能在准备房换棋。
3. **进入房间。** 在大厅选择房间，或输入 6 位房间号或完整邀请链接，点「加入」。有存档可从「继续对局」恢复。
4. **开始接管。** 确认自己已入座、选好棋子，保留默认的「本地策略」，点「开始接管」。如果你是房主，还需要点「房主开局」。
5. **回看第一步。** 等 AI 行动后，在「决策记录」里选一条记录，展开「查看当时的局面、互动与全部候选」，就能看到它当时有哪些选择。

> **一个人也能试一局。** 在第 3 步点「创建公开房间」，从「对局设置」里选「固定轮数」，把总轮数调短。人数不足时点「补人机至 3 席」，再按第 4 步接管并开局。公开房间也允许其他玩家加入。

和其他玩家同桌前，请先说明这个席位由 AI 操作，尊重房主意愿。客户端识别到房主明确要求 AI 退出时，会停止接管并尝试离房。

## 接入自己的模型

本地策略按固定规则行动。要让「玩法提示词」生效，请在「模型与风格」里接入模型。内置 **OpenAI、Claude、Gemini、小米 MiMo、千问、DeepSeek**，也可用「自定义」连接兼容网关或已启动的本机模型服务。

1. 如果正在接管，先点「暂停接管」。如果在大厅常驻，先关闭「常驻 AI」。
2. 选择「模型服务」，核对 API 地址，在「API 密钥」栏填写对应密钥。只有自定义的本机回环服务允许留空。点「刷新列表」选模型，也可以手填模型 ID。
3. 选择「稳健经营」「激进扩张」「欢乐整活」之一，或把下面这段话填入「玩法提示词」。
4. 点「保存设定」。想验证连接，可以点「测试模型」，它会保存设定并发送一次模拟掷骰请求，服务商可能计费。回到房间后开始或恢复接管。

> 优先凑齐同城第三块地。买地前先算上本轮生活费，尽量留出 600 金币。最后两轮少做回本慢的投资。朋友走到我的地上时，可以开一句玩笑，别连续刷屏。

提示词表达的是偏好。客户端只允许模型从当前候选操作中选择，提交前还会检查局面是否变化。模型超时或返回无效选项时，本地策略可以接替。

本机服务的地址怎么填、哪些模型支持调整思考强度、接口报错怎么查，见[模型接入与用量指南](docs/providers.md)。

## 调整桌友的互动方式

「互动与接管」里的三个滑块各自保存，接管中也能实时调整。设为 0% 即关闭，100% 表示每次有合适的机会都尝试，仍受冷却和游戏限流约束。手动发言和表情不受影响。

| 想让桌友做什么 | 调整哪一项 |
| --- | --- |
| 打招呼、回复同桌、点评对局 | 「自动发言与回复」。只想关点评，可在「全桌事件反馈」选「不主动点评」 |
| 偶尔发个棋子表情 | 「自动发棋子表情」。招牌动作由你在「房间聊天」里手动发送 |
| 在其他玩家犹豫时给个提示 | 「主动给玩家操作建议」。只根据公开选项提醒，操作仍由对方决定 |

**只提醒，不闲聊。** 把发言和表情都调到 0%，建议调到 100%，在「观察与扫描间隔」里保留 3 秒空闲观察。比如同桌买完地可能不够交生活费，AI 就有机会提醒对方先留现金。空闲观察设为 0 秒会暂停建议。[了解建议触发条件](docs/gameplay.md#操作建议)

### 多个账号和自动找房

- **添加标签** 可同时管理最多 3 个不同的游戏账号。每个标签单独设置模型、密钥、玩法提示词、首选棋子和互动频率。同一账号不能同时用于两个标签。
- **常驻 AI** 默认关闭。登录后在大厅开启，客户端会定时寻找可加入的公开准备房，入座后自动接管，赛后留出交流时间再离房。只想玩指定房间时，保持关闭即可。
- **想改回手动操作** 就点「暂停接管」，这也会关闭该标签的常驻。单独关掉「常驻 AI」只会停止自动找房，当前这一局仍由 AI 操作。
- **停止所有账号** 请点右上角「退出应用」或托盘菜单的「退出」。支持托盘的系统上，关闭窗口后应用仍会运行。

## 查看用量与复盘

- **本局用了多少 Token？** 展开「按用途查看请求和用量」，可分别查看操作、建议、聊天、事件、赛后感言和复盘。操作与互动合并时只计一次。「本标签用量」从应用启动起累计，包含模型测试。
- **为什么还没轮到我也有请求？** 在线模型可能参与选房、回复、点评和给同桌提建议，完赛后还可能生成复盘。
- **取消的请求算不算？** 只要服务商返回了用量就会计入合计。「取消」和「用量未知」可能指同一次请求，不能直接相加。未知部分也可能产生费用，实际以服务商账单为准。
- **下局能参考上局吗？** 展开「对局复盘 · 经验与百科」查看最近复盘和经验，点「打开复盘目录」查看该账号的本地记录。模型决策时可以参考相关规则与近期经验。

想弄懂某次报价为什么标红、AI 为什么没开福袋，或怎样用「逆转未来」倒着走，见[对局玩法与规则](docs/gameplay.md)。

## 常见问题

**「开始接管」点不了？**

确认游戏在线、已入座并选好棋子。准备房里若显示「当前为观战席」，先点「申请上台」。已开局时，只有原参赛账号能继续行动。

**朋友发来的邀请链接打不开？**

核对「游戏服务器」与邀请链接的域名和路径，保留完整链接。自建服务器可以带路径，远程连接必须使用 HTTPS，仅本机回环地址允许 HTTP。

**接入模型后，为什么显示「本地接替」？**

先在「决策记录」看具体原因。若接口报错，暂停接管，检查地址、协议、密钥和模型权限。若经常超时，调低思考强度或换用响应更快的文本模型。[按错误码排查](docs/providers.md#用量与故障排查)

**如何更新客户端？**

点右上角版本号可检查更新、关闭自动下载或选择「安装并重启」。正式版默认在启动后和每 6 小时检查一次，下载完成后在空闲退出时安装。请先让所有标签离房、关闭常驻并等请求结束。更新失败可从[发布页](https://github.com/czqclm/gaogao-friends/releases/latest)手动下载。

从早期的独立 AI 玩家程序迁移时，请先退出旧程序，避免同一账号被重复接管。旧程序的登录信息和密钥不会自动导入。

## 隐私与反馈

- **游戏账号** 的密码只用于登录。客户端通过系统凭据存储保护会话和模型密钥。如果系统安全存储不可用，两者只保留在内存中，退出后需要重新登录和填写密钥。
- **模型服务** 会按任务收到玩法提示词、局面摘要、候选操作、公开事件或复盘所需的关键轮次。默认开启「读取聊天、表情和动作」，可在「模型与风格」里关闭。客户端会尝试用席位代替昵称、遮盖常见凭据，仍请避免在提示词或聊天中填写敏感信息。更换 API 地址或协议后需重新提供匹配的密钥。
- **自动更新** 只从本仓库的 GitHub Releases 获取正式版，校验文件长度和 SHA-256。摘要用于检查完整性，未提供独立的发行者签名。
- **反馈问题** 请在 [Issues](https://github.com/czqclm/gaogao-friends/issues) 附上系统、客户端版本、复现步骤和错误信息。发截图前遮住账号、邀请链接和密钥，避免上传整个配置或复盘目录。

## 从源码运行

准备 Node.js 24 和 npm。独立运行客户端无需克隆游戏仓库，也无需在本机启动游戏后端。

```sh
git clone https://github.com/czqclm/gaogao-friends.git
cd gaogao-friends
npm ci
npm run check
npm test
npm start
```

开发模式不会安装客户端更新。如果启动时提示 `electron` 没有导出 `BrowserWindow`，请检查终端是否设置了 `ELECTRON_RUN_AS_NODE=1`。在 macOS 或 Linux 上可用 `env -u ELECTRON_RUN_AS_NODE npm start` 重试。

`npm run pack` 生成未压缩的应用目录，随后可用 `node scripts/smoke.mjs` 验证打包后的启动和素材加载。`npm run dist` 生成当前平台的安装包。macOS 建议在未启用云同步的目录构建。各平台的构建和测试步骤见[发布工作流](.github/workflows/release.yml)。

| 想了解的部分 | 从这里读起 |
| --- | --- |
| 桌面窗口、托盘与更新 | [desktop/main.mjs](desktop/main.mjs) · [desktop/updates.mjs](desktop/updates.mjs) |
| 玩家界面与多账号管理 | [agent/gui](agent/gui/) · [agent/fleet.mjs](agent/fleet.mjs) |
| 可选操作与接管决策 | [agent/menu.mjs](agent/menu.mjs) · [agent/pilot.mjs](agent/pilot.mjs) |
| 模型请求与复盘 | [agent/context.mjs](agent/context.mjs) · [agent/providers.mjs](agent/providers.mjs) · [agent/journal.mjs](agent/journal.mjs) |

## 许可与署名

独立客户端代码使用 [MIT 许可](LICENSE)。游戏名称、[公开规则与百科](game/catalog.json)、图标、棋子和表情等素材另有使用范围，详见[许可与美术署名](NOTICE.md)。
