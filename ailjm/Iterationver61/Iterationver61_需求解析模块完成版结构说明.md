# Iterationver61 需求解析模块完成版结构说明

## 1. 模块目标

当前需求解析模块的目标，不是直接“规划行程”，而是先把用户输入稳定地转换成一份可用于后续规划的结构化出游意图，并在信息不足时进行多轮澄清。

它目前已经覆盖三类核心能力：

1. 单轮输入解析
   - 识别是否是赛题范围内的“短时出游规划”请求。
   - 识别同行人、人数、地点、开始时间、时长、偏好等字段。
   - 将自然语言转成统一结构。

2. 缺失信息追问
   - 当信息不足时，不直接失败。
   - 返回缺失字段，并生成更细粒度的问题。
   - 支持多轮逐步补全。

3. 当前会话内的上下文继承
   - 区分“新请求”和“在上一版方案上修改”。
   - 对真正的 revision 继承地点、人数、时间、偏好。
   - 避免把全新的模糊请求误判成上一轮方案的延续。

## 2. 模块边界

本模块负责：

1. 输入是否属于出游规划场景的判断。
2. 自然语言到结构化意图的抽取。
3. 缺失字段判定。
4. 澄清问题生成。
5. 当前会话内的结构化继承。

本模块不负责：

1. 规划候选活动和餐厅质量本身的优化。
2. mock 下单、预约执行。
3. 长期记忆推荐。
4. Web UI 表现层。

## 3. 核心文件结构

### 3.1 [parse-intent.ts](G:\mtluo\MTHackson\runonwindows\src\tools\parse-intent.ts)

这是需求解析模块的核心。

主要职责：

1. 调用大模型抽取结构化意图。
2. 当大模型输出非法 JSON 或字段不完整时，进行 repair。
3. 当大模型不可用时，执行规则兜底解析。
4. 统一处理地点、时间、人数、偏好等字段。
5. 判断哪些字段仍然缺失，需要继续追问。

主要实现点：

1. `parseIntent()`
   - 模块总入口。
   - 优先走 LLM 抽取。
   - 失败时走 repair，再失败走 rule-based fallback。

2. 地点解析相关
   - `extractLocationTextFromRawText()`
   - `normalizeLocationCandidate()`
   - `buildLocationResolutionCandidates()`
   - `resolveLocationField()`
   - `applyRawLocationFallback()`

   这些逻辑共同负责：
   - 从原文中提取地点锚点。
   - 标准化 `near/in/at/around` 等英文地点表达。
   - 对 `Nanjing East Road, Shanghai` 这类表达做候选重排。
   - 防止 repair 阶段丢失地点后无法恢复。
   - 防止把“附近”“待定”这类占位词错误当地点。

3. 时间与时长解析相关
   - `normalizeClockFromRawText()`
   - `inferDurationFromRawText()`
   - `normalizePreferredStartTimeValue()`

   负责解析：
   - `今晚七点到九点`
   - `下午两点开始`
   - `玩4小时`
   - `4 to 5 hours`
   - `7pm for 2 hours`

4. 缺失字段收敛
   - `computeCandidateMissingFields()`
   - `resolveMissingFields()`
   - `defaultClarificationQuestion()`

   负责把“LLM 说缺什么”和“规则判断还缺什么”合并成稳定结果。

### 3.2 [input-gateway.ts](G:\mtluo\MTHackson\runonwindows\src\agent\input-gateway.ts)

这是需求解析模块对上层聊天/CLI 的统一入口。

主要职责：

1. 判断输入是否在赛题范围内。
2. 调用 `parseIntent()`。
3. 将解析结果统一包装为：
   - `ready`
   - `needs_clarification`
   - `out_of_scope`

主要实现点：

1. `classifyScope()`
   - 先判断是不是出游规划相关。
   - 屏蔽明显的代码、算法、翻译、股票等无关问题。

2. `inferFallbackMissingFields()`
   - 当 `parseIntent()` 抛错或不稳定时，走轻量兜底。

3. `buildFallbackClarificationQuestion()`
   - 当前已经支持单字段精确追问。
   - 例如只缺地点时，只问地点。
   - 只缺人数时，只问人数。
   - 只缺同行类型时，给出朋友/情侣/家庭等示例。

4. `analyzePlanningInput()`
   - 外层总入口。
   - 聊天模式和 CLI 最终都通过这个入口拿到统一结果。

### 3.3 [conversation-intent-router.ts](G:\mtluo\MTHackson\runonwindows\src\agent\conversation-intent-router.ts)

这是“当前输入到底是新请求，还是对上一轮方案的修改”的判定模块。

主要职责：

1. 识别明确 revision
   - 如“我改主意了”“换个地方”“预算改成”“地点改成”

2. 识别弱 revision
   - 如“我想吃烧烤”“预算低一点”“改成室内一点”

3. 识别新请求
   - 如“我今天要出去玩”“今天想和朋友出去玩”

主要实现点：

1. `looksLikeFreshFullRequest()`
   - 当当前输入本身已经是较完整的新需求时，直接作为新请求。

2. `isRevisionInput()`
   - 当前版本已经收紧。
   - 不再因为“信息少”就默认判为 revision。
   - 只有存在明确修改信号，才继承上一轮上下文。

3. `buildMergedRevisionRequest()`
   - 对真正的 revision，把上一轮的地点、人数、时间、偏好补入当前请求。
   - 生成一份新的结构化合并请求，交给下游再次解析。

### 3.4 [router.ts](G:\mtluo\MTHackson\runonwindows\src\chat\router.ts)

这是聊天链路中的会话控制器。

主要职责：

1. 处理 help、exit、status、confirm 等命令。
2. 处理澄清状态下的用户补充输入。
3. 调用 `conversation-intent-router` 判断是新请求还是 revision。
4. 调用 `analyzePlanningInput()` 获得结构化结果。
5. 在需要时进入“location consent”或“missing_info”状态。

和需求解析直接相关的能力：

1. 结构化澄清草稿累积
   - 把多轮补充内容累积到 `group/location/start_time/duration/preferences/notes`。

2. 地点权限追问
   - 当用户只说“附近”时，可进入 IP 粗定位授权分支。

3. 手动地点回复识别
   - 当用户不授权定位，而是直接回地点名时，可直接并回当前澄清链路。

### 3.5 [session.ts](G:\mtluo\MTHackson\runonwindows\src\chat\session.ts)

这是聊天态会话状态定义。

主要职责：

1. 保存当前活跃请求和活跃方案。
2. 保存最新一次解析出的 `intent` 和 `planningInput`。
3. 保存待澄清状态 `pendingClarification`。
4. 保存当前会话中的地点授权状态。

关键结构：

1. `ChatSessionState`
2. `PendingClarification`
3. `ClarificationDraft`

这里是需求解析多轮能力能成立的状态基础。

## 4. 当前完整调用链

### 4.1 单轮新请求

1. 用户输入自然语言请求。
2. `chat/router.ts` 调用 `analyzePlanningInput()`。
3. `input-gateway.ts` 先做 scope 判断。
4. `parse-intent.ts` 做结构化抽取。
5. 若字段完整，返回 `ready`。
6. 聊天层进入规划模块。

### 4.2 单轮信息不足

1. 用户输入信息不全。
2. `parse-intent.ts` 判断缺失字段。
3. `input-gateway.ts` 返回 `needs_clarification`。
4. `chat/router.ts` 把缺失字段写入 `pendingClarification`。
5. 系统追问用户。

### 4.3 多轮补充信息

1. 用户补一句“下午两点开始”或“我们四个人”。
2. `chat/router.ts` 将补充内容合并进 `ClarificationDraft`。
3. 重新生成结构化补充请求。
4. 再次调用 `analyzePlanningInput()`。
5. 若仍缺字段，继续追问。
6. 若字段已齐，进入规划阶段。

### 4.4 方案生成后用户修改要求

1. 用户先拿到方案。
2. 再输入“我想吃烧烤”“换去万达附近”“预算低一点”。
3. `conversation-intent-router.ts` 判断为 `plan_revision`。
4. 继承上一轮地点/人数/时间/偏好。
5. 合并成新的请求文本。
6. 再走一次 `analyzePlanningInput()` 和规划。

## 5. 当前已完成的核心功能

### 5.1 已完成

1. 范围过滤
   - 能区分赛题内问题和明显无关输入。

2. 单轮结构化解析
   - 同行人类型
   - 人数
   - 子女人数与年龄
   - 地点
   - 开始时间
   - 时长
   - 预算
   - 室内/室外
   - 餐饮偏好
   - 活动偏好

3. 多轮澄清
   - 当前会话内逐步补字段。
   - 支持结构化累积而非简单文本拼接。

4. 当前会话内 revision 继承
   - 支持连续改地点、改预算、改偏好。
   - 支持“时间人数和之前一样”这类表达。

5. 地点解析增强
   - 中文地点表达
   - 英文 near/in/at/around 表达
   - repair 阶段丢地点时回退恢复
   - 占位地点过滤

6. 时间解析增强
   - 中文时间段
   - 英文时间段
   - `下午两点到六点` 这类时间区间兜底

### 5.2 已修过的关键 bug

1. 没给地点却直接编出一套方案。
2. 时间范围明明明确，却一直追问时长。
3. `两个人` 和 `2个人` 表现不一致。
4. 多轮修改中地点、人数、时间继承丢失。
5. 用户直接回复地点名时，陷入 IP 粗定位授权循环。
6. `我今天要出去玩` 被错误当成对上一轮方案的修改。

## 6. 当前测试覆盖

相关测试文件：

1. [parse-intent.test.ts](G:\mtluo\MTHackson\runonwindows\tests\unit\parse-intent.test.ts)
2. [input-gateway.test.ts](G:\mtluo\MTHackson\runonwindows\tests\unit\input-gateway.test.ts)
3. [conversation-intent-router.test.ts](G:\mtluo\MTHackson\runonwindows\tests\unit\conversation-intent-router.test.ts)
4. [chat-multiturn-context.test.ts](G:\mtluo\MTHackson\runonwindows\tests\integration\chat-multiturn-context.test.ts)

已覆盖的主要场景：

1. 单轮完整请求。
2. 单轮信息缺失。
3. 多轮补充字段。
4. 地点缺失与地点模糊。
5. 英文地点表达。
6. 连续 revision。
7. 确认方案后继续修改。
8. 不能把新请求误当成旧方案 revision。

## 7. 当前模块结论

到目前为止，需求解析模块已经从“容易误判、容易丢上下文、容易直接编方案”的状态，进入了“主链路稳定可用”的状态。

也就是说：

1. 它已经不再是当前项目的主阻塞模块。
2. 后续还可以继续打磨，但更多属于体验优化，不再是核心功能缺失。
3. 现在可以把开发重点逐步切到规划质量、mock 执行链路、确认后持续对话等后续模块。
