# Iterationver65 Judge 稳定性最小修复二 结构化输出不稳定收口 开发文档

## 1. 开发目标

本阶段开发目标是：

`压缩 Judge 结构化输出失败链路，让单个 plan 的结构化异常更快、更统一地落入 degraded fallback，同时保证聚合层和展示层仍能稳定消费结果。`

这是一项稳定性修复，不是评分策略优化，也不是性能优化。

---

## 2. 开发边界

### 2.1 允许修改的模块

本阶段允许优先修改：

1. `src/agent/plan-judge.ts`
2. 如有必要，少量相关辅助解析逻辑
3. 对应测试文件

### 2.2 原则上不修改的模块

本阶段原则上不修改：

1. `src/agent/planner.ts`
2. `src/agent/planning-agent.ts`
3. `src/agent/plan-judgement-policy.ts`
4. `src/chat/router.ts` 主流程逻辑
5. `src/agent/executor.ts`

如果展示层已有 best-effort / degraded 消费能力，则优先复用，不做额外扩展。

---

## 3. 现状判断

当前 Judge 结构化链路大体如下：

1. `judgeSinglePlan()` 调用 LLM。
2. 对输出做 `extractJson()` 和 schema parse。
3. 如果失败，则走 `repairJudgeResult()`。
4. 如果 repair 失败，则部分场景进入 degraded fallback。

当前阶段需要补强的是：

1. 让“首次失败 -> repair -> repair 失败 -> fallback”这条链路更统一。
2. 避免不同失败分支留下裸异常出口。
3. 确保聚合层 `judgePlans()` 拿到的仍是一组 judgement，而不是被某个 plan 的异常中断。

---

## 4. 代码实现方案

### 4.1 收敛 `judgeSinglePlan()` 的结构化失败出口

在 `judgeSinglePlan()` 中，围绕以下节点统一收口：

1. 首次结构化 parse / schema 校验失败。
2. repair 调用失败。
3. repair 结果再次 parse / schema 校验失败。

目标是保证：

1. 这些异常最终尽量统一转换为 `buildDegradedJudgement(...)`。
2. 同时记录必要日志，例如：
   - `llm.validation_error`
   - `judge.repair_failed`
   - `judge.degraded_fallback_used`

### 4.2 保持 repair 为单次、有限路径

本阶段不引入多轮 repair，不增加复杂重试策略。

实现原则：

1. 首次结果失败后，仅调用一次 `repairJudgeResult()`。
2. repair 仍失败时，直接结束修复链路。
3. 不允许 repair 失败后再次进入新的 repair 分支。

### 4.3 统一 degraded fallback 构造

优先复用现有 `buildDegradedJudgement(...)`，不额外引入第二套兜底格式。

要求：

1. degraded judgement 仍符合 `planJudgementSchema`。
2. 含有稳定的 warning / plannerFeedback / decision。
3. 聚合层能继续排序、决策、展示。

### 4.4 保证 `judgePlans()` 聚合可继续运行

只要 `judgeSinglePlan()` 能把结构化失败转成合法 judgement，`judgePlans()` 就无需额外大改。

因此本阶段优先策略是：

1. 修好单 plan 输出稳定性。
2. 让聚合层继续依赖现有 `Promise.all(...) + resolveFinalDecision(...)`。
3. 仅在必要时补最小兼容处理，不重构聚合逻辑。

---

## 5. 测试方案

### 5.1 单元测试

应至少覆盖以下场景：

1. Judge 首次输出合法 JSON，正常通过。
2. Judge 首次输出非法 JSON，repair 成功。
3. Judge 首次输出非法 JSON，repair 失败，返回 degraded fallback judgement。
4. 多 plan 场景下，一个 plan 正常、一个 plan degraded，`judgePlans()` 仍能返回完整结果。
5. `reviewStability`、`bestPlanId`、`finalDecision` 等字段仍能正常生成。

### 5.2 真实测试 / 集成验证

本阶段真实验证优先级如下：

1. 若上游稳定，可跑一轮真实 `plan` 或 `judge` 场景，确认不再出现裸结构化错误。
2. 若上游不稳定，可通过现有单测或强制失败方式，验证 chat / CLI 最终拿到的是 best-effort / degraded 结果，而不是 `invalid structured output after repair`。

---

## 6. 完成定义

本阶段开发完成的标志是：

1. `judgeSinglePlan()` 的结构化失败路径已统一收口。
2. repair 失败后能稳定输出 degraded fallback judgement。
3. `judgePlans()` 在单 plan 失败时仍能继续聚合。
4. 上层展示链路不再直接暴露 Judge 底层结构化错误。
5. 单元测试通过。
6. 至少完成一轮真实验证或强制失败集成验证。

---

## 7. 后续衔接说明

本阶段完成后，Judge 稳定性最小修复的两个核心问题分别收口为：

1. 阶段一：长时间卡住 / 上游无响应时，不再无限挂起。
2. 阶段二：结构化输出不稳定时，不再把底层结构化异常直接扩散。

后续如果继续优化 Judge，大方向应转入：

1. 评分规则与 Plan Agent 优化后的语义进一步对齐。
2. 降低不必要的拒绝率。
3. 改善 best-effort 结果的用户体验，而不是继续做底层稳定性最小修复。

---

## 8. 一句话总结

本阶段开发的本质是：

`把 Judge 的“结构化输出失败”从内部异常问题，收口成系统仍可交付的降级评审结果。`
