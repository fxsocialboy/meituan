# Iterationver65 Judge稳定性修复阶段 开发文档

## 1. 开发目标

本阶段开发目标不是继续丰富 Judge 评分维度，而是把 Judge 从“经常成为主链路阻塞点”收口到“即使上游不稳定，也能稳定返回可操作结果”。

最终目标：

1. Judge 更快失败、更快降级。
2. degraded judgement 更稳定、更可解释。
3. 合理 degraded 方案可以继续确认执行。
4. 不合理 degraded 方案继续阻断，但解释清楚。

## 2. 开发边界

### 2.1 本阶段允许修改

1. `src/agent/plan-judge.ts`
2. `src/agent/plan-judgement-policy.ts`
3. `src/agent/plan-judgement-calibration.ts`
4. `src/agent/execution-gate.ts`
5. `src/domain/plan-judgement.ts`
6. `src/domain/planning-cycle.ts`
7. `src/cli/presenters.ts`
8. `src/chat/router.ts`
9. Judge 相关测试文件

### 2.2 本阶段不修改

1. plan agent 候选生成主逻辑
2. 解析层主要语义能力
3. Mock provider 的主流程
4. 用户记忆等新功能

## 3. 小阶段拆分

### 3.1 JS1：Judge 主调用超时/失败快速降级

目标：

1. 控制 Judge 主调用耗时上限。
2. 在超时、上游失败、repair 失败后，快速生成 degraded judgement。
3. 避免链路长时间卡住。

### 3.2 JS2：degraded judgement 结构稳定化

目标：

1. degraded judgement 结果统一。
2. 增加明确失败来源标签。
3. 保证所有降级结果可通过 schema 校验并参与后续聚合。

### 3.3 JS3：confirmable degraded 放行联调

目标：

1. 在 judge 聚合层加入 `confirmable degraded` 与 `reference-only degraded` 分类。
2. execution gate 与 confirm 命令按新分类放行。

### 3.4 JS4：展示层与真实测试收口

目标：

1. CLI / chat / JSON 输出对新状态保持一致。
2. 多轮真实测试验证主链路稳定性与边界安全。

## 4. JS1 开发方案：Judge 主调用超时/失败快速降级

### 4.1 现状问题

当前 Judge 的主要不稳定点在：

1. 主 LLM 调用失败或过慢。
2. repair 逻辑继续拉长链路。
3. 最终虽然有 degraded fallback，但返回时机不够果断。

### 4.2 开发动作

1. 在 `plan-judge.ts` 中收拢 Judge 调用总预算。
2. 将主调用、repair 调用纳入统一超时控制。
3. 任一关键阶段超时或失败，直接进入本地 degraded judgement 构造函数。

### 4.3 建议实现

可增加内部能力：

1. `withJudgeTimeout(...)`
2. `buildDegradedJudgementFromFailure(...)`
3. `classifyJudgeFailureSource(...)`

### 4.4 输出约束

degraded judgement 必须始终带：

1. `planId`
2. `decision`
3. `dimensionScores`
4. `warnings`
5. `plannerFeedback`
6. `shouldRetryPlanning`

## 5. JS2 开发方案：degraded judgement 结构稳定化

### 5.1 现状问题

现在 degraded judgement 虽能兜底，但仍偏“通用低分模板”，不足以支撑后续放行判断。

### 5.2 开发动作

1. 在 degraded judgement 上增加最小来源标签。
2. 区分失败类型：
   - `judge_llm_failed`
   - `judge_output_unstable`
   - `judge_repair_failed`
   - `judge_timeout_degraded`
3. 对 degraded judgement 的分数与 warning 生成采用统一模板，避免同类问题返回结果差异过大。

### 5.3 结构建议

不强制大改 schema，可优先复用：

1. `warnings[].code`
2. `plannerFeedback.summary`
3. `plannerFeedback.instructions`

必要时再最小补字段，例如：

1. `reviewStability`
2. `degradedReason`
3. `reviewDeliveryClass`

如果现有字段足够表达，优先不扩 schema。

## 6. JS3 开发方案：confirmable degraded 放行联调

### 6.1 现状问题

当前大量 degraded 方案虽然可执行，但因为不是 `approved` 而无法确认。

### 6.2 核心设计

在 Judge 聚合输出层增加最小分类：

1. `approved`
2. `confirmable_degraded`
3. `reference_only_degraded`

### 6.3 判定规则

#### 6.3.1 confirmable degraded

建议满足以下条件：

1. 无 blocking issues
2. 存在 activity step
3. 存在 meal step
4. activity / meal 与用户核心偏好未明显冲突
5. 地点约束满足
6. 时间问题仅为轻微超窗或轻微不确定
7. degraded 的主要原因来自 Judge 不稳定，而非计划严重错误

#### 6.3.2 reference-only degraded

满足以下任一情况：

1. 缺主活动
2. 缺主餐
3. 时间严重超窗
4. 需求偏好明显未命中
5. 存在 blocking issue

### 6.4 execution gate 改造

在 `execution-gate.ts` 中增加放行判断：

1. `approved` -> pass
2. `confirmable_degraded` -> soft pass
3. `reference_only_degraded` -> block

### 6.5 风险控制

本小阶段必须防止“放过头”：

1. 不能因为 Judge 不稳定就把明显错误方案也放行。
2. 不能放行缺主线结构的方案。

## 7. JS4 开发方案：展示层与真实测试收口

### 7.1 展示层改造目标

用户只需要知道三件事：

1. 当前方案是否已经审通过
2. 当前方案能不能继续确认执行
3. 如果不能，下一步该怎么改

### 7.2 CLI / chat 文案规范

#### 7.2.1 approved

文案方向：

`已完成 X 轮规划评审，下面为你生成了 N 条可执行方案。`

#### 7.2.2 confirmable degraded

文案方向：

`当前方案存在一些小问题，但已经可以继续确认执行。若你愿意，也可以先调整需求后重新生成。`

#### 7.2.3 reference-only degraded

文案方向：

`当前已为你保留最接近需求的方案，方便先查看和比较；但这版还不建议直接确认。你可以继续调整时间、地点、人数或偏好后重新生成。`

### 7.3 JSON 输出要求

建议在 JSON 中至少稳定体现：

1. `reviewStatus`
2. `reviewRound`
3. `reviewStability`
4. `reviewDeliveryClass`
5. `approvedPlanId / bestPlanId`

## 8. 推荐代码落点

### 8.1 核心逻辑

1. `src/agent/plan-judge.ts`
   - Judge 主调用
   - repair
   - degraded judgement 构造
   - 最终聚合分类

2. `src/agent/execution-gate.ts`
   - confirmable degraded 放行逻辑

3. `src/agent/plan-judgement-policy.ts`
   - 若需要，为 confirmable degraded 提供最小决策辅助

4. `src/agent/plan-judgement-calibration.ts`
   - 仅在必要时补轻量规则，避免与本阶段目标无关的大改

### 8.2 展示层

1. `src/cli/presenters.ts`
2. `src/chat/router.ts`

### 8.3 测试

1. `tests/unit/plan-judge.test.ts`
2. `tests/unit/execution-gate.test.ts`
3. `tests/unit/chat-router.test.ts`
4. 必要时新增 Judge degraded 分类测试

## 9. 测试计划

### 9.1 JS1 单测

1. Judge LLM 失败 -> degraded judgement
2. Judge 超时 -> degraded judgement
3. repair 失败 -> degraded judgement

### 9.2 JS2 单测

1. degraded judgement 可过 schema
2. degraded judgement 带正确 source warning
3. 不同失败来源文案和日志可区分

### 9.3 JS3 单测

1. 合理 degraded -> confirmable degraded
2. 明显缺陷 degraded -> reference-only degraded
3. execution gate 对 confirmable degraded 放行
4. execution gate 对 reference-only degraded 阻断

### 9.4 JS4 真实测试

建议固定跑以下输入：

1. `今天下午两点到六点半我想和女朋友去上海市吴泾宝龙广场看电影和吃饭，人数两人，预算中等`
2. `今天下午两点到六点我想和女朋友去上海市吴泾宝龙广场看电影和吃火锅，人数两人，预算中等`
3. `今天下午两点到七点我想和三个朋友在上海市吴泾宝龙广场附近先去KTV再吃饭`
4. `今天下午两点到六点我想和女朋友去上海市人民广场附近看电影和吃饭，人数两人，预算中等`

观察点：

1. 是否仍长时间卡住
2. 是否还能直接出现内部技术错误
3. 合理 degraded 方案是否可确认
4. confirm 后是否能进入 Mock

## 10. 实施顺序建议

建议严格按以下顺序开发：

1. 先做 `JS1`
   - 先解决“卡住和无响应”
2. 再做 `JS2`
   - 让 degraded judgement 更稳定
3. 再做 `JS3`
   - 打通确认放行
4. 最后做 `JS4`
   - 收口展示与真实测试

原因：

1. 如果不先解决失败快速降级，后面的放行和展示都没有稳定输入。
2. 如果 degraded judgement 本身不稳定，execution gate 无法可靠联调。

## 11. 本阶段完成判定

以下条件全部满足，才算本阶段收口：

1. Judge 上游失败不会再频繁导致链路卡死。
2. degraded judgement 返回稳定、可解释。
3. 至少一类高频真实场景在 degraded 或 approved 下都能稳定进入 confirm。
4. reference-only degraded 仍保持安全阻断。
5. 用户侧不再直接看到内部 Judge 技术错误。
