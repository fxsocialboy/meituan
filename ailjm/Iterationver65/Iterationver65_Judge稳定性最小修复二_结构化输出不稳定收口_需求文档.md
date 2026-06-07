# Iterationver65 Judge 稳定性最小修复二 结构化输出不稳定收口 需求文档

## 1. 文档目的

本文档用于定义当前 Judge 稳定性最小修复的第二项工作：

`Judge 结构化输出不稳定收口`

本阶段不讨论评分策略优化，也不讨论 Plan Agent 出方案质量优化，只处理 Judge 在结构化输出阶段不稳定时，如何更一致、更可控地收口，避免把底层异常直接放大到主链路和用户侧。

---

## 2. 背景说明

### 2.1 当前已有能力

当前 Judge 已经具备以下基础能力：

1. 对结构化输出做 JSON 解析和 schema 校验。
2. 当首次输出不合法时，会尝试 repair。
3. 当 repair 失败时，部分场景已经可以退回 degraded fallback judgement。

这说明系统并不是完全没有兜底能力，阶段一和之前的修复已经解决了部分问题。

### 2.2 当前仍存在的问题

结合前期真实测试和日志，Judge 仍然存在以下不稳定表现：

1. Judge 返回的 JSON 被截断，或字段不完整。
2. Judge 首次输出不合法后，repair 结果仍然不合法。
3. 某个 plan 的 Judge 结果失败后，异常链路在不同分支上表现不一致。
4. 主链路有时会暴露底层错误语义，例如结构化输出失败、repair 失败等内部原因。
5. 即便最终能降级，也可能因为 repair 链路过长，放大整轮规划评审时延。

因此，当前仍需要一个单独的小阶段，对 “结构化输出不稳定” 做更完整的最小收口。

---

## 3. 本阶段目标

本阶段的目标是：

1. 当 Judge 首次输出结构化结果不合法时，进入受控的修复路径。
2. 当 repair 失败时，稳定回落到统一的 degraded fallback judgement。
3. 保证 `judgeSinglePlan` 在结构化输出不稳定时，仍尽量返回可消费的 judgement，而不是直接抛裸异常。
4. 保证 `judgePlans` 聚合多个 plan 时，单个 plan 的结构化异常不会轻易拖垮整轮评审。
5. 保证 CLI / chat / orchestrator 侧拿到的是可展示、可解释、可继续流转的结果。

---

## 4. 范围定义

### 4.1 本阶段包含

1. Judge 首次输出 JSON 不合法时的收口。
2. Judge repair 输出仍不合法时的收口。
3. 单个 plan judgement 失败时的 degraded fallback 统一处理。
4. 聚合层继续输出完整 `JudgeOutput` 的稳定性保障。
5. 对应单元测试与真实测试验证。

### 4.2 本阶段不包含

1. 不调整 Judge 评分维度、分值公式、阈值规则。
2. 不修改 Plan Agent 的计划生成策略。
3. 不修改 confirm / execution / mock 执行规则。
4. 不做大规模 prompt 重构。
5. 不处理 Planner 自身上游超时问题。

---

## 5. 需求细化

### 5.1 单个 plan 的结构化失败必须可收口

当 Judge 针对某个 plan 的返回结果出现以下情况时：

1. 非法 JSON。
2. JSON 合法但 schema 不通过。
3. repair 后仍然非法或不通过 schema。

系统应尽量返回 degraded fallback judgement，而不是继续抛出裸错误中断主链路。

### 5.2 repair 必须是受控路径

repair 的目的只是修复结构化输出，不是重新做一轮复杂评审。因此本阶段要求：

1. repair 只走有限的一次修复路径。
2. repair 失败后立即结束，不继续叠加更多隐藏分支。
3. repair 失败后的结果必须统一进入 degraded fallback。

### 5.3 多 plan 聚合必须保持稳定

Judge 一轮通常会评审多个 plan。本阶段要求：

1. 某一个 plan 的结构化输出失败，不应让整轮 `judgePlans()` 直接失效。
2. 多个 plan 中只要还能形成完整 judgement 数组，聚合层就应继续给 orchestrator 返回结果。
3. 最终结果中应能体现本轮评审稳定性，例如 degraded。

### 5.4 用户侧不得再看到底层结构化错误

本阶段要求系统尽量避免将如下底层错误直接暴露给用户：

1. `Judge returned invalid structured output after repair`
2. `Unterminated string in JSON`
3. schema 内部校验错误文本

用户最终应看到的是：

1. 已审通过结果；或
2. best-effort 结果；或
3. 更高层的失败说明

而不是 Judge 内部结构化异常。

---

## 6. 典型场景

### 6.1 首次输出 JSON 截断

场景：

1. Judge 返回半截 JSON。
2. 首次 parse 失败。
3. repair 成功。

期望：

1. 正常返回修复后的 judgement。
2. 不影响本轮后续聚合。

### 6.2 首次输出非法且 repair 也失败

场景：

1. 首次输出非法 JSON。
2. repair 返回仍不合法，或字段缺失。

期望：

1. 单个 plan 返回 degraded fallback judgement。
2. 整轮 `judgePlans` 仍能继续聚合。
3. review 稳定性标记为 degraded。

### 6.3 多个 plan 中仅一个失败

场景：

1. plan A 结构化输出成功。
2. plan B 首次输出失败且 repair 失败。

期望：

1. A 保持正常 judgement。
2. B 返回 degraded fallback judgement。
3. 聚合层仍能给出 `approved/replan/failed` 的最终决策。

---

## 7. 验收标准

本阶段完成后，应满足以下标准：

1. Judge 首次结构化输出失败时，有受控 repair。
2. repair 失败后，能稳定落入 degraded fallback。
3. `judgeSinglePlan()` 不再因为这类问题直接抛出裸结构化异常。
4. `judgePlans()` 在单个 plan 结构化失败时仍能聚合输出。
5. `reviewStability` 等上层可消费字段仍保持完整。
6. 单元测试通过。
7. 至少完成一轮真实测试或强制失败集成验证，确认链路不再直接暴露底层结构化错误。

---

## 8. 风险与约束

本阶段的主要风险：

1. 兜底过早，导致本来可修复的结构化结果直接降级。
2. 兜底过强，导致损失部分 Judge 原始评审信息。
3. 新的收口逻辑与现有 degraded fallback 重复或冲突。

因此本阶段必须坚持：

1. repair 有限且单一。
2. 失败后统一收口，不继续扩散。
3. 不改评分规则，不引入新的业务判断分支。

---

## 9. 一句话总结

本阶段的本质是：

`让 Judge 在结构化输出不稳定时，更稳定地交付“可用结果”，而不是把内部结构化错误继续向主链路和用户侧扩散。`
