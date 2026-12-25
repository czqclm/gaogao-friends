# 模型接入与用量

首次打开时使用本地策略，无需模型密钥。要使用在线模型或本机模型服务，在相应标签页展开「模型与风格」。

1. 选择「模型服务」。内置选项已填好 API 根地址。使用代理、自建网关或其他地域的服务时，核对该地址、协议和密钥是否配套。
2. 在「API 密钥」中填写当前服务的密钥。密钥只放在此处。地址、模型 ID、玩法提示词中均不要填写密钥。
3. 点「刷新列表」，或直接填写模型 ID。列表读取失败时仍能手动输入。建议项不代表该账号已获授权，服务商可能按地域、套餐或时间调整型号。
4. 先用「模型默认」或可选的低强度。点击「测试模型」会保存设定并提交一次模拟掷骰请求，服务商可能计费。测试时可以切换标签，返回原标签查看结果或取消。只想保存时点「保存设定」。
5. 如果正在接管，先暂停再改模型。更换地址或协议后应重新输入对应密钥。若从有密钥的接口改用免密本机服务，先在原地址点「删除密钥」。

## 内置服务

| 服务 | 默认 API 根地址 | 建议起点 | 协议与官方说明 |
| --- | --- | --- | --- |
| OpenAI | `https://api.openai.com/v1` | `gpt-5.4-mini` | [Responses](https://developers.openai.com/api/reference/resources/responses/methods/create) · [模型列表](https://developers.openai.com/api/reference/resources/models/methods/list) · [推理强度](https://developers.openai.com/api/docs/guides/reasoning) |
| Claude | `https://api.anthropic.com/v1` | `claude-haiku-5-5` | [Messages 思考模式](https://platform.claude.com/docs/en/build-with-claude/thinking) · [模型列表](https://platform.claude.com/docs/en/api/models/list) · [强度](https://platform.claude.com/docs/en/build-with-claude/effort) |
| Gemini | `https://generativelanguage.googleapis.com/v1beta` | `gemini-3.5-flash-lite` | [generateContent](https://aistudio.google.com/api-reference/generate-content/generate-content) · [模型列表](https://aistudio.google.com/api-reference/models/list-models) · [思考控制](https://aistudio.google.com/docs/thinking) |
| 小米 MiMo | `https://api.xiaomimimo.com/v1` | `mimo-v2.6-flash` | [Chat Completions](https://mimo.mi.com/docs/zh-CN/api/chat/openai-api) · [模型列表](https://mimo.mi.com/docs/zh-CN/api/model/list-models-get) · [深度思考](https://mimo.mi.com/docs/zh-CN/quick-start/usage-guide/text-generation/deep-thinking) |
| 千问 | `https://dashscope.aliyuncs.com/compatible-mode/v1` | `qwen-plus` | [Chat Completions](https://help.aliyun.com/zh/model-studio/qwen-api-via-openai-chat-completions) · [业务空间、地域和套餐地址](https://help.aliyun.com/zh/model-studio/base-url) · [深度思考](https://help.aliyun.com/zh/model-studio/deep-thinking) |
| DeepSeek | `https://api.deepseek.com` | `deepseek-flash` | [Chat Completions](https://api-docs.deepseek.com/zh-cn/api/create-chat-completion/) · [模型列表](https://api-docs.deepseek.com/zh-cn/api/list-models/) · [思考模式](https://api-docs.deepseek.com/zh-cn/guides/thinking_mode/) |

千问默认使用北京地域的共享地址。其他地域、业务空间专属域名和套餐需按对应服务文档填写根地址。MiMo 的默认地址用于按量付费接口，使用不同套餐前也应核对地址。各平台的网页聊天登录状态与这里的 API 密钥分开使用。

## 自定义模型或网关

选择「自定义」后选择接口协议。API 地址只填到版本或服务前缀，例如 `https://gateway.example/v1`。不要再附加 `chat/completions`、`messages` 等请求路径。客户端会在根地址后追加路径，所有协议均按非流式 JSON 调用。

| 协议 | 追加的生成路径 | 鉴权 | 读取结果 |
| --- | --- | --- | --- |
| OpenAI Chat Completions | `/chat/completions` | `Authorization: Bearer` | `choices[0].message.content` |
| OpenAI Responses | `/responses` | `Authorization: Bearer` | 消息中的 `output_text` |
| Claude Messages | `/messages` | `x-api-key` 和 `anthropic-version` | `content` 中的文本块 |
| Gemini generateContent | `/models/{模型 ID}:generateContent` | `x-goog-api-key` | 候选结果中的普通文本片段 |

例如本机模型服务已提供 OpenAI Chat 接口 `http://127.0.0.1:11434/v1/chat/completions`，就把根地址填成 `http://127.0.0.1:11434/v1`，再输入该服务实际提供的模型 ID。客户端不会安装或启动本机模型。自定义 Chat 允许 `组织名/模型名` 和 `模型名:标签` 形式的英文 ID。Gemini 可直接输入 `gemini-…`，列表里的 `models/` 前缀会自动移除。

- 所有协议尝试读取根地址下的 `GET /models`。部分网关只开放生成接口，或要求不同权限，此时手填模型再测试。只支持流式响应或要求额外签名的服务需要兼容网关。
- 远程服务必须使用 HTTPS。仅本机回环地址允许 HTTP，仅「自定义」的回环服务允许空密钥。请求禁止跟随重定向。若服务跳转，核对服务归属并直接填写最终 API 根地址。
- 只使用可信任的接口。对局请求会发送玩法提示词与局面摘要，开启读取聊天时也会发送最近的互动。正常完赛后可能单独发送关键轮次摘要生成私有复盘。不要在提示词或聊天中放入敏感信息。
- 自定义 Chat 依靠提示词要求模型只返回 JSON。客户端校验选项范围和表情 ID。结果被截断、无法解析或不符合对局要求时，客户端会放弃该结果，必要时由本地策略接替。

## 思考与延时

「模型默认」不发送思考控制参数，默认是否思考由服务端决定。内置服务未识别的模型只提供该选项。自定义网关使用别名时可手动尝试低、中、高档。Chat 发送 reasoning_effort，Responses 发送 reasoning.effort，Claude 发送自适应思考和 output_config.effort，Gemini 发送 thinkingLevel。若接口不兼容，请恢复模型默认并重新测试。模型列表通常无法说明每个型号的参数范围，界面与请求发送前都按已知型号检查。

- OpenAI 使用 `reasoning.effort`。部分模型不允许关闭思考。Claude 按型号使用自适应思考与 `output_config.effort`，部分旧型号使用思考预算。
- Gemini 3 和 4 使用原生强度。`minimal` 表示极低思考量，仍可能产生思考用量。支持预算控制的 Gemini 2.5 Flash 可将预算设为 0 关闭思考。
- MiMo 2.6 只提供开关。DeepSeek 的已知型号提供关闭或低、高、最高三档，初始设置为关闭。
- 千问按型号使用 `enable_thinking` 加原生强度或预算。部分型号开启思考后不支持[结构化输出](https://help.aliyun.com/zh/model-studio/qwen-structured-output)，此时只通过提示词约束格式。对只支持预算的型号，应用把低、中、高分别映射到 1024、2048、3072 个思考 token。
- 思考和最终答案共享响应额度或时间。「决策等待上限」按标签保存，可选 3、6、12 或 22 秒，默认 6 秒。客户端会根据回合倒计时、报价时限和连接延迟给提交操作留出时间。时间不够时由本地策略接替。该设置只限制对局操作，连接测试、聊天、建议和复盘有各自的时限。
- 若常见「模型响应超时」，先调低思考强度或尝试响应更快的文本模型。需要长思考时可提高等待上限。单一强制动作会优先执行，无需为回复一条聊天而等待模型。

## 用量与故障排查

本机保留可供回看的局面摘要。客户端按用途决定发送哪些内容。操作请求保留全部候选编号、交易风险与相关规则，回复优先保留触发它的玩家消息，单独的事件评论只参考关注的事件和必要的席位信息。赛后感言只用结算信息，复盘使用关键轮次。聊天旁的「模型已读」只标记已发送且收到有效模型答复的消息。

开局同步选择会短暂等待局面稳定。移动与结算期间的事件合并到后续机会，简单表情、明确的本地提醒和单一强制动作通常无需请求模型。主动建议只在设置的空闲间隔后检查。新问题、局面变化、暂停或断线仍可能使在途请求作废。

本局统计可按用途查看调用和已知用量。一次操作连同互动只记为操作决策。取消请求如果返回了用量仍计入合计，没返回则标记为缺用量。此处未计入的部分仍可能产生费用。

用量取自服务返回的统计。Claude 的输入包含[未缓存输入、缓存写入和读取](https://platform.claude.com/docs/en/build-with-claude/prompt-caching)。Gemini 的输出包含[回答和思考](https://aistudio.google.com/api-reference/generate-content)两部分。缓存命中和思考用量是分项，计算总量时无需再加。即使回答无效也保留已返回的用量。请求取消或服务未报告统计时会记为未知，实际费用以服务商账单为准。

| 现象 | 优先检查 |
| --- | --- |
| 400 | 模型 ID、协议、思考档位、是否支持非流式 JSON 或结构化输出 |
| 401、403 | 密钥、地域、套餐、模型授权 |
| 404 或列表为空 | 根地址是否包含正确的版本前缀、是否重复填写生成路径。可手填模型 ID 测试 |
| 429 | 限流或余额、额度，多个标签是否共用同一配额 |
| 连接失败 | 是否使用最终地址、证书是否受信、服务是否启动 |
| 没有返回有效选项 | 是否为文本模型，是否能返回完整的 JSON，是否因较高思考量截断 |

开发时可运行 `node --test test/providers.test.mjs`。测试使用模拟响应和临时回环 HTTP 服务，不需要真实密钥，也不检查账号本身能否使用特定模型。
