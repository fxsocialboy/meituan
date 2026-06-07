# Iterationver61 地点解析与连续 Revision 上下文修复开发计划

## 1. 开发目标

按优先级修复两个当前会话输入解析 bug：

1. 地点明明已补充，但系统仍卡在 `location_consent`/位置授权追问循环。
2. 连续多轮 revision 时，当前会话上下文继承不稳定，第二次或第三次修改会丢失地点、时间、人数、偏好等条件。

## 2. 开发顺序

## 阶段一：修复地点解析与位置授权追问死循环

### 2.1 目标

确保当系统正在追问地点或位置授权时，用户直接输入地点名能够被正确接收并继续规划，而不是继续弹相同授权问题。

### 2.2 排查重点

重点检查：

1. `src/chat/router.ts`
   - `pendingClarification.kind === "location_consent"` 分支
   - `needsLocation` 的二次判定
   - 是否存在“用户已明确补地点但仍进入 location_consent”的条件漏洞

2. `src/tools/parse-intent.ts`
   - 地点文本提取
   - 地点 grounding 判定
   - 地点缺失字段返回条件

### 2.3 计划修改点

1. 在 `location_consent` 分支中新增“显式地点补充优先”逻辑。
2. 当当前轮输入已明显是地点名时：
   - 直接清理/降级 `location_consent`
   - 转入正常地点补充解析
   - 禁止再次弹出相同授权问题
3. 在底部 `needsLocation` -> `location_consent` 的进入条件中增加保护：
   - 若当前轮已是明确地点补充，则不得再次进入授权追问

### 2.4 阶段一测试

单测与集成测试覆盖：

1. `location_consent` 状态下输入地点名，系统继续规划。
2. 拒绝 IP 后输入地点名，系统继续规划。
3. 已输入地点但地点仍不够具体时，系统追问更具体地点，而不是再次追问授权。

## 阶段二：修复连续 Revision 上下文继承不稳定

### 2.5 目标

确保用户在已有方案后可以连续多轮修改条件，系统始终基于当前最新方案继续改，而不是在第二次、第三次修改时丢失上下文。

### 2.6 排查重点

重点检查：

1. `src/agent/conversation-intent-router.ts`
   - revision/new request 判定规则
   - 弱 revision 文本识别
   - merged request 的构造稳定性

2. `src/chat/router.ts`
   - `shouldTreatAsRevision(session)` 触发条件
   - revision 之后 `latestPlanningInput` / `latestIntent` 的更新是否始终正确

### 2.7 计划修改点

1. 收紧“新请求”与“revision”之间的分界。
2. 在已有方案状态下，对短句偏好修改默认优先按 revision 处理。
3. 支持以下弱 revision 场景稳定继承：
   - `我想去ktv和吃烧烤`
   - `改成室内一点`
   - `预算低一点`
   - `换个吃饭的地方`
4. 每一次 revision 都从当前最新 `latestIntent` 结构化重建 merged request，而不是依赖脆弱的历史文本叠加。
5. 避免只对第一次 revision 有效、第二次开始丢上下文。

### 2.8 阶段二测试

至少覆盖以下链路：

1. 完整请求 -> 出方案 -> 改地点 -> 再改偏好
2. 完整请求 -> 出方案 -> 改地点 -> 再说 `时间地点人数和之前一样，我想吃烧烤`
3. 完整请求 -> 出方案 -> 连续三轮 revision，每轮都应继承最新上下文
4. 真正的新请求：
   - `重新来一个明天下午在苏州中心附近的方案`
   仍应判定为新请求，而不是继承旧条件

## 3. 测试与回归要求

## 3.1 自动化测试

修复后需执行：

```powershell
npm test
```

并新增/更新以下测试：

1. `tests/unit/chat-router.test.ts`
2. `tests/unit/conversation-intent-router.test.ts`
3. `tests/integration/chat-multiturn-context.test.ts`

## 3.2 真实测试

至少覆盖以下真实对话：

1. 地点追问后直接补地点名
2. 首轮完整请求后改地点
3. 改地点后继续改活动和餐饮偏好
4. 使用“时间地点人数和之前一样”进行连续 revision

## 3.3 回归保护

修复过程中必须保证以下已有能力不被破坏：

1. 单轮 `plan` 命令仍能正常出方案。
2. 已修复的“地点缺失不应直接误规划”能力不回退。
3. 已修复的“一次 revision 结构化继承”能力不回退。
4. 真实大模型与高德 API 接入链路不受影响。

## 4. 风险与约束

### 4.1 主要风险

1. 如果 revision 判定放得过宽，可能把真正的新请求误判成旧方案修改。
2. 如果 location_consent 修得不干净，可能出现地点补充与 IP 授权状态互相覆盖。
3. 如果 merged request 继续依赖旧文本叠加，连续 revision 仍可能不稳定。

### 4.2 控制策略

1. 优先增加测试，再按测试修复。
2. 结构化继承优先于自由文本拼接。
3. 每修一个阶段就跑定向测试和全量测试。

## 5. 本轮完成标准

满足以下条件即视为本轮完成：

1. 地点补充不再陷入授权追问循环。
2. 连续 revision 至少两到三轮都能稳定继承上下文。
3. 全量自动化测试通过。
4. 补齐真实测试文档并能清楚说明已修复行为。
