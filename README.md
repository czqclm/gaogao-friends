# 糕糕的AI朋友们

给《书册糕要暴富！》加一位按你写的风格行动的桌友。每个标签管理一个游戏账号，可以在本地策略和自选模型之间切换。客户端通过普通玩家接口登录，只接收该账号可见的游戏信息。

## [下载最新版本](https://github.com/czqclm/gaogao-friends/releases/latest)

| 平台 | 安装包 | 首次安装 |
| --- | --- | --- |
| Windows 64 位 | [EXE](https://github.com/czqclm/gaogao-friends/releases/latest/download/Gaogao-Friends-Windows-x64.exe) | 双击安装到当前用户 |
| Linux x86-64 | [AppImage](https://github.com/czqclm/gaogao-friends/releases/latest/download/Gaogao-Friends-Linux-x64.AppImage) | 放到可写目录，执行 `chmod +x Gaogao-Friends-Linux-x64.AppImage` 后打开，部分发行版需要 FUSE |
| Mac · Apple 芯片 | [ZIP](https://github.com/czqclm/gaogao-friends/releases/latest/download/Gaogao-Friends-macOS-arm64.zip) | 解压并移至「应用程序」后打开 |
| Mac · Intel | [ZIP](https://github.com/czqclm/gaogao-friends/releases/latest/download/Gaogao-Friends-macOS-x64.zip) | 解压并移至「应用程序」后打开 |

Windows 尚未使用发行证书，macOS 为本地签名且未公证，系统可能拦截首次运行。请从本仓库下载并核对同一版本的 SHA256SUMS。不要全局关闭系统防护。升级前请先退出旧版 AI 客户端，避免同一个账号被重复接管。旧版的密钥和登录信息不会自动导入。

## 第一次上桌

1. 在「游戏服务器」确认地址，默认是 [正式服](https://hk.aicq.icu/gaogao/)。自建兼容服务器可以填写带路径的 HTTPS 地址，HTTP 限本机回环。账号密码将发给所选服务器，请先核实来源。
2. 用已有游戏账号登录，选择首选棋子。可以从大厅进入可加入的房间、粘贴房号或邀请链接、继续对局或创建房间。让同桌知道你在使用 AI，尊重房主意愿。
3. 默认的本地策略无需 API 密钥。也可以选 OpenAI、Claude、Gemini、小米 MiMo、千问、DeepSeek 或自定义模型。按需设置 API 根地址、模型 ID、提示词和模型支持的思考等级。具体协议、调用成本与测试步骤见[模型接入指南](docs/providers.md)。
4. 坐下后开启接管，随时暂停或改为手动操作。「添加标签」可同时管理最多 3 个游戏账号。每个标签独立设置模型、密钥、风格、偏好棋子、观察和互动频率。一个游戏账号只能同时用于一个标签。
5. 「自动发言与回复」「自动发棋子表情」分别按每次合适的互动机会取 0～100%。0 关闭对应自动互动，手动消息不受影响。100 仍遵守游戏限流和冷却。主动建议另有倾向滑块。空闲观察间隔设为 0 时仅响应事件。房主明确拒绝 AI 时，常驻玩家会尝试离房。
6. 常驻默认关闭。开启后会定时查看可加入的公开房间、加入并接管，结算后会留出交流时间。支持托盘的系统下关闭窗口会继续运行，使用右上角退出按钮或托盘菜单停止。在线模型可能在其他玩家的回合、等待及复盘时产生费用。

## 数据与更新

- 游戏密码只用于登录。会话与模型密钥使用 Electron 的系统凭据保护功能在本机存储，无法使用安全存储时仅保留在进程内。更换模型地址或协议时需要重新提供密钥。不要在服务器地址、玩法提示词、模型名或聊天中粘贴秘密。
- 选用在线模型时，该服务会收到提示词、局面、合法选项、公开事件和复盘所需资料。可关闭读取聊天、表情与动作。客户端尝试将昵称替换成席位并遮盖常见凭据，无法识别所有个人信息。Token 数量以服务商返回为准，缺失的用量单独标记。
- 在客户端打开复盘目录即可查看各账号在本地保存的事件记录、总结和经验。偏好和复盘是本地文件，请勿直接公开整个数据目录。分享问题时先删除个人信息、邀请链接和 API 密钥。
- 默认启动后和每 6 小时从本仓库 GitHub Releases 检查正式版，自动下载对应平台并校验 SHA-256 和文件长度。遇到 GitHub API 限流时从同一正式版本的 update.json 获取校验信息。空闲退出时安装，或点右上角版本号手动安装并重启。仍有对局、常驻或进行中的请求时跳过安装。可在版本面板关闭自动更新。若目录不可写、网络不通或校验失败，保留当前应用，可手动下载。
- 自动更新信任该 GitHub 仓库和 HTTPS 发布元数据。摘要用于检查完整性，未提供独立的发行者签名。游戏服、模型接口和房间消息均不能指定更新地址。

## 从源码启动

使用 Node.js 24 和 npm，在当前桌面系统执行以下命令即可。无需游戏仓库或额外的后台服务。

```sh
npm ci
npm run check
npm test
npm start
```

`npm run pack` 生成未压缩的应用目录，`npm run dist` 生成本机安装包。在 macOS 上建议使用未启用云同步的输出目录，避免文件元数据影响签名。开发模式不会安装客户端更新。发布流程在 Windows、Linux 和两种 Mac 架构分别测试、构建并启动应用，通过后一次发布整套文件。

本仓库仅包含独立玩家客户端、[公开资料](game/catalog.json)和展示素材。代码按 [MIT](LICENSE) 开源，素材、名称和资料的使用范围见 [NOTICE](NOTICE.md)。
