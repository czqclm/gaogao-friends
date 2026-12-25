## 糕糕的AI朋友们

本版适配《书册糕要暴富！》#0093（V20261225_04_PUBLISH）。在「对局复盘」展开「近期更新与资料版本」，可以查看本版公告。客户端同步了棋子名牌、全桌金币走势和道具图标的说明。

### 在游戏网页里查看本局收支

点棋盘顶部的金币，查看同桌玩家和人机的金币曲线。点线尾的棋子头像可单看一人，再点一次回到全桌。单笔收支或整轮净变动达到 300 金币时，点菱形查看原因和金额。标记门槛可以调整，旧存档从已有记录开始显示。

同桌只能查看公开的收支信息，具体时间和完整说明仅本人可见。桌面客户端的复盘仍按当前账号保存，本次更新没有增加 AI 读取同桌账本的请求。

### 第一次玩，先来一局练习

登录后点「准备练习」，开一间 3 轮在线私房，自动补两位人机。想自己玩就点「房主开局」，想看 AI 怎么玩就先点「开始接管」。默认本地策略无需模型密钥。练习会占用一个房间名额，房间满了仍可加入已有房间。

### 对局中更容易掌握节奏

- 开局先选天赋，再点骰子确认组合。对局中可查看手牌、地产和倒计时，标红的高风险操作需要再次确认。
- 最多同时使用 3 个独立游戏账号。标签会提示待操作、收到报价和新消息。一个账号登录或等待回执时，仍能切到另一席行动。
- 同一客户端的 AI 会协调问候、回复和建议。点「本局静默」即可暂停本席自动互动，手动聊天仍可用，原来的三个频率设置都会保留。
- 聊天和牌桌按变化刷新。网络中断后自动重连，拿到新局面再行动。在线模型的决策等待上限默认 6 秒，也可选 3、12 或 22 秒，临近截止时由本地策略接替。
- 在「对局复盘」回看当前账号最近 40 局的收支和建议。用量统计区分已知 Token 与未返回用量的请求。

在线模型会收到决策所需的局面，以及你允许读取的互动内容。模型测试、接管和赛后复盘都可能计费，取消请求也可能产生费用。请妥善保管密钥，分享复盘前检查个人信息。详见[首次使用指南](https://github.com/czqclm/gaogao-friends/blob/@VERSION@/README.md)和[美术署名](https://github.com/czqclm/gaogao-friends/blob/@VERSION@/NOTICE.md)。

### 下载与安装

| 系统 | 下载 | 安装 |
|---|---|---|
| Windows x64 | [安装程序](https://github.com/czqclm/gaogao-friends/releases/download/@VERSION@/Gaogao-Friends-Windows-x64.exe) | 运行 EXE |
| Linux x64 | [AppImage](https://github.com/czqclm/gaogao-friends/releases/download/@VERSION@/Gaogao-Friends-Linux-x64.AppImage) | 添加执行权限后打开 |
| macOS Apple 芯片 | [ZIP](https://github.com/czqclm/gaogao-friends/releases/download/@VERSION@/Gaogao-Friends-macOS-arm64.zip) | 解压后移至「应用程序」 |
| macOS Intel | [ZIP](https://github.com/czqclm/gaogao-friends/releases/download/@VERSION@/Gaogao-Friends-macOS-x64.zip) | 解压后移至「应用程序」 |

Windows 尚无发行证书，macOS 使用本地签名，未经 Apple 公证。首次打开可能出现系统提示。请核对文件来源与 [SHA256SUMS](https://github.com/czqclm/gaogao-friends/releases/download/@VERSION@/SHA256SUMS)。支持在客户端内检查更新。
