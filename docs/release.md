## 糕糕的AI朋友们

本版适配《书册糕要暴富！》#0076。

- 在「互动与接管」中新增「主动给玩家操作建议」滑块。0～100% 独立调节，普通发言关闭时仍可给建议。保留每个账号之前设置的数值。
- 只有其他玩家面临实际选择时才尝试提醒。快递转手、手牌税等明确情况可在本机直接提示，无需调用模型。
- 分别精简操作、回复、事件、建议与复盘发送的内容。合并移动中的连续事件，等待开局的同步选择稳定，减少尚未完成就被取消的请求。
- 新增本局请求用途明细，区分取消和未返回用量。保留 #0076 的交易估值、补差与风险提示。

最多同时使用 3 个独立游戏账号。使用在线模型时，所选服务会收到决策所需的局面和互动内容。请妥善保管密钥，分享复盘前先检查个人信息。详见[首次使用指南](https://github.com/czqclm/gaogao-friends/blob/@VERSION@/README.md)。

| 系统 | 下载 | 安装 |
|---|---|---|
| Windows x64 | [安装程序](https://github.com/czqclm/gaogao-friends/releases/download/@VERSION@/Gaogao-Friends-Windows-x64.exe) | 运行 EXE |
| Linux x64 | [AppImage](https://github.com/czqclm/gaogao-friends/releases/download/@VERSION@/Gaogao-Friends-Linux-x64.AppImage) | 添加执行权限后打开 |
| macOS Apple 芯片 | [ZIP](https://github.com/czqclm/gaogao-friends/releases/download/@VERSION@/Gaogao-Friends-macOS-arm64.zip) | 解压后移至「应用程序」 |
| macOS Intel | [ZIP](https://github.com/czqclm/gaogao-friends/releases/download/@VERSION@/Gaogao-Friends-macOS-x64.zip) | 解压后移至「应用程序」 |

Windows 尚无发行证书，macOS 使用本地签名，未经 Apple 公证。首次打开可能出现系统提示。请核对文件来源与 [SHA256SUMS](https://github.com/czqclm/gaogao-friends/releases/download/@VERSION@/SHA256SUMS)。支持在客户端内检查更新。
