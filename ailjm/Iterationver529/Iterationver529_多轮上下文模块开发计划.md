# Iterationver529 多轮上下文模块开发计划

## 1. 开发原则

本轮开发遵循以下原则：

1. 收敛范围，只解决多轮上下文稳定性，不扩展额外功能边界。
2. 优先修复“串会话”“丢上下文”“revision 失败后断链”这类核心问题。
3. 不破坏当前已修复的输入解析、时间解析与规划主链路。
4. 先补状态与测试，再逐步替换内部上下文策略。

---

## 2. 总体策略

本轮不建议直接大改所有对话代码，而应按“先约束状态，再增强上下文，再回归测试”的顺序推进。

优先级排序：

1. 当前轮与历史轮隔离
2. 澄清阶段结构化补信息
3. revision 链路稳态保持
4. confirmed 后 revision 规则
5. 回归测试与手测文档

---

## 3. 分阶段开发计划

### Phase A：会话边界收紧

目标：

先修掉最危险的问题，即当前轮操作串到历史会话。

工作内容：

1. 审查 `chat/router` 中 `choose / confirm / status` 的 candidate 来源。
2. 调整策略：
   - 当前轮若没有 `lastPresentedPlanIds`，不得直接回退到历史 plan 执行 `choose`
   - 当前轮 revision 失败后，不得自动借用旧 request 的候选
3. 明确当前轮是否存在“可操作方案”的判断条件。
4. 为 `plans_shown / selected / confirmed / editing_plan` 分别定义允许的操作范围。

重点文件：

1. `src/chat/router.ts`
2. `src/chat/session.ts`
3. `src/agent/plan-store.ts`

验收：

1. revision 失败后执行“选第一个”，不会选中旧历史方案。
2. 当前轮无候选时，系统明确提示无法选择或确认。

---

### Phase B：澄清阶段从文本拼接转向结构化累积

目标：

让系统在澄清阶段真正累积字段，而不是只拼接文本。

工作内容：

1. 为 `pendingClarification` 增加结构化上下文字段，例如：
   - 已解析地点
   - 已解析开始时间
   - 已解析时长
   - 已解析人群
   - 已解析偏好
2. 每轮补充输入优先更新这些结构化字段。
3. 仅在必要时回退到“合并文本重新解析”，而不是默认每轮全量重跑。
4. 让澄清问题只围绕“仍缺失字段”生成。

重点文件：

1. `src/chat/session.ts`
2. `src/chat/router.ts`
3. `src/agent/input-gateway.ts`
4. `src/tools/parse-intent.ts`

验收：

1. 用户分四轮补齐信息后，可稳定生成方案。
2. 已补过字段不会在下一轮再次丢失。
3. 追问字段数会随着补充逐步减少。

---

### Phase C：revision 稳态优化

目标：

让方案修改成为一个稳定连续的链路，而不是“一次性碰运气”。

工作内容：

1. 梳理 `editing_plan` 状态下的上下文来源：
   - 以当前 request 为主
   - 以当前 latestIntent 为主
   - 还是以 latestPlanningInput 为主
2. 建议建立“当前结构化需求快照”，revision 时直接在快照上改字段，而不是只拼接文本。
3. 当 revision 失败时：
   - 保持会话仍处于可继续 revision 的模式
   - 保留当前 latestIntent / latestPlanningInput / requestId 边界
   - 给出明确可继续修改的提示
4. 允许用户在失败后继续提出第二次、第三次修改。

重点文件：

1. `src/chat/router.ts`
2. `src/agent/conversation-intent-router.ts`
3. `src/chat/session.ts`

验收：

1. “想吃烧烤”失败后继续说“那改成室内一点”，系统仍基于当前轮继续规划。
2. revision 失败不会把 session 掉回无上下文状态。

---

### Phase D：confirmed 后的对话规则收敛

目标：

让已确认后的再修改行为可预测。

工作内容：

1. 明确 `confirmed` 状态下哪些输入视为：
   - trip event
   - feedback
   - revision
   - new request
2. 若进入 revision：
   - 应从当前 confirmed 对应的需求快照出发
   - 生成新的 request / plans
   - 保持旧确认记录仍可追踪
3. 避免 confirmed 后直接污染旧 plan 的执行链路。

重点文件：

1. `src/chat/router.ts`
2. `src/chat/session.ts`
3. `src/agent/plan-store.ts`

验收：

1. confirmed 后用户再提“改成室内一点”，系统能明确作为当前方案修订处理。
2. 旧执行记录仍然保留，新方案有新的 request 绑定。

---

### Phase E：测试与文档

目标：

把多轮上下文模块做成可验证、可回归的单元。

工作内容：

1. 新增单元测试：
   - 澄清阶段多轮补信息
   - revision 失败后继续修改
   - choose 不串历史
   - confirmed 后 revision
2. 新增手测文档：
   - 完整多轮输入脚本
   - 预期系统回复
   - 重点检查点
3. 新增本轮提交说明。

建议测试文件：

1. `tests/unit/chat-router.test.ts`
2. 新增 `tests/unit/chat-context-phase.test.ts`
3. 视需要补 `input-gateway` / `conversation-intent-router` 测试

---

## 4. 预计修改范围

本轮预计重点修改：

1. `src/chat/router.ts`
2. `src/chat/session.ts`
3. `src/agent/conversation-intent-router.ts`
4. `src/agent/input-gateway.ts`
5. `src/tools/parse-intent.ts`
6. `src/agent/plan-store.ts`

可能少量触及：

1. `src/domain/intent.ts`
2. `src/domain/lifecycle.ts`
3. CLI presenter 或测试文件

---

## 5. 风险与控制

### 风险 1：多轮上下文增强后影响单轮解析

控制方式：

1. 保持单轮输入链路仍可独立工作。
2. 所有多轮逻辑只在 `chat` 路径生效，不干扰 `plan --request` 单轮命令。

---

### 风险 2：结构化补信息与已有 parse-intent 逻辑冲突

控制方式：

1. 先做增量封装，不直接推翻 `parse-intent`。
2. 允许保留“必要时全量重解析”的 fallback。

---

### 风险 3：currentConversation 行为变化影响历史恢复

控制方式：

1. 历史恢复与当前轮操作分开处理。
2. 明确哪些操作只能使用 session 当前候选，不能从 store 回退。

---

### 风险 4：revision 链路过早复杂化

控制方式：

1. 第一轮先保证稳定，不追求最聪明。
2. 优先实现“改需求后不丢上下文”，再优化“改需求后更智能”。

---

## 6. 完成标志

满足以下条件即可视为本模块完成：

1. 多轮补信息链路稳定，能逐步收敛缺失字段。
2. revision 失败后仍能在当前轮继续修改。
3. `choose / confirm` 不再串历史。
4. confirmed 后 revision 规则清晰可测。
5. 有专项单元测试和手测文档支撑。

---

## 7. 一句话总结

> 这一轮开发的重点不是“让系统更会聊天”，而是把它真正变成一个有状态、有边界、不会串会话、不会轻易忘事的多轮出游规划助手。
