# Iterationver65 Judge稳定性修复阶段 需求文档

## 1. 背景

当前项目的主链路已经能够在部分场景下完成：

`用户输入 -> 解析 -> plan agent 产出方案 -> judge agent 评审 -> 用户确认 -> Mock 执行`

但结合最近多轮真实测试，系统仍不能被认为“稳定可用”。当前最主要的问题已经不再是 `plan agent` 完全产不出方案，也不再是 Judge 分数线过高，而是：

1. `judge agent` 上游 LLM 调用经常超时、失败或返回不稳定结构化输出。
2. 一旦进入 `judge_output_unstable / judge_repair_failed / judge_llm_failed` 路径，系统虽然已有 degraded fallback，但大量结果仍停留在 `revise`，导致用户无法确认。
3. 用户侧看到的是“有方案，但不能确认”，而很多方案从人类角度看已经足够合理，严重影响系统完整可用性和用户体验。
4. 同一类输入有时通过、有时 best-effort、有时直接 degraded，表现不稳定，难以形成可演示、可依赖的产品行为。

因此，本阶段不再继续扩展功能，而是聚焦 `judge agent` 的稳定性修复与放行链路收口。

## 2. 本阶段目标

本阶段目标是：

1. 显著降低 Judge 因上游 LLM 不稳定导致的“卡住 / 无响应 / 输出损坏”问题。
2. 当 Judge 无法稳定返回完整结构化结果时，系统仍能在较短时间内返回稳定、可解释、可继续流转的评审结果。
3. 对“主线合理、仅存在轻微问题”的 degraded 方案，允许进入确认与 Mock 链路，而不是一律阻断。
4. 对“明显不合理或信息不足”的 degraded 方案，继续阻断确认，但必须给出稳定、清晰的解释。
5. 保证本阶段开发完成后，常见场景下系统能更稳定地完成：
   `plan -> judge -> confirm -> mock`

## 3. 当前核心问题定义

### 3.1 Judge 上游调用不稳定

真实测试中已经出现：

1. `judge_llm_failed`
2. `judge_output_unstable`
3. `judge_repair_failed`

这些问题说明 Judge 当前存在两类稳定性不足：

1. 请求级失败
   - 上游超时
   - 网络波动
   - 服务暂不可用
2. 输出级失败
   - 返回非 JSON
   - 返回截断 JSON
   - 返回字段不全
   - repair 后仍不满足 schema

### 3.2 degraded fallback 已有，但放行策略不完整

当前系统已经有 degraded fallback judgement，但仍存在问题：

1. degraded judgement 常以保守 `revise` 返回。
2. execution gate 仍以“非 approved 不可确认”为主。
3. 导致大量“其实可执行”的方案无法继续进入 Mock。

### 3.3 用户体验断裂

当前用户最明显的感知问题不是“没有方案”，而是：

1. 已经看到看起来合理的方案。
2. 但系统因为 Judge 不稳定或过于保守而阻断确认。
3. 用户无法理解为什么一个看起来已经合理的方案仍不能继续执行。

## 4. 本阶段范围

### 4.1 包含范围

本阶段包含：

1. Judge 主调用的超时、失败、repair 失败收口。
2. degraded judgement 的结构稳定性增强。
3. degraded judgement 的来源标签细化。
4. Judge 最终决策分层：
   - approved
   - confirmable degraded
   - reference-only degraded
5. execution gate 对上述分层的最小联调。
6. CLI / chat / JSON 输出中对 degraded 结果的稳定解释。
7. 必要的日志与测试补齐。

### 4.2 不包含范围

本阶段不包含：

1. 重新设计 Judge 的完整评分体系。
2. 大规模重写 plan agent。
3. 新增用户记忆模块。
4. 扩展新的活动类型语义库。
5. 大规模调整 Mock 执行逻辑。

## 5. 核心设计原则

### 5.1 先保链路稳定，再追求评审精细度

Judge 首先要做到“不把主链路拖死”。  
如果上游不稳定，系统应快速落到本地稳定路径，而不是长时间等待或反复 repair。

### 5.2 degraded 不等于失败

Judge 的 degraded 结果应被进一步区分：

1. `confirmable degraded`
   - 方案主线完整
   - 用户硬约束基本满足
   - 风险是轻微的、可解释的
   - 可以允许确认执行
2. `reference-only degraded`
   - 方案仍有明显缺陷
   - 仅能作为参考
   - 不允许确认

### 5.3 放行必须有边界

本阶段不是把所有 best-effort 都放开。  
只能放行那些：

1. 主活动明确命中
2. 主餐明确存在
3. 地点和人群明显匹配
4. 时间窗只有轻微偏差或可接受风险
5. 没有 blocking issue

## 6. 需求一：Judge 主调用失败快速降级

### 6.1 需求说明

当 Judge 上游调用失败、超时、或者在限定次数内无法得到稳定结构化输出时，系统必须快速返回 degraded judgement，而不是继续长时间卡住。

### 6.2 目标行为

1. Judge 主调用失败时，进入本地 degraded judgement。
2. repair 失败时，不再无限延长链路。
3. 在统一时限内返回稳定结果。

### 6.3 验收标准

1. 强制 mock Judge LLM 失败时，链路可稳定返回 degraded judgement。
2. 不再出现长时间无输出或挂起。
3. 降级结果满足现有 schema，可继续进入后续聚合逻辑。

## 7. 需求二：degraded judgement 结构稳定化

### 7.1 需求说明

degraded judgement 不能只是“随便给个 revise”。  
它必须具备最小可解释性和最小可判断性，以支撑后续是否允许确认。

### 7.2 degraded judgement 必须包含

1. 稳定的 `decision`
2. 稳定的 `dimensionScores`
3. 明确的 `warnings`
4. 明确的 `plannerFeedback`
5. 明确的失败来源标签

### 7.3 失败来源标签至少包含

1. `judge_llm_failed`
2. `judge_output_unstable`
3. `judge_repair_failed`
4. `judge_timeout_degraded`

### 7.4 验收标准

1. 任一 degraded judgement 都能通过 schema 校验。
2. CLI / chat / JSON 输出都能读到降级来源。
3. 日志中可区分主调用失败、repair 失败、超时降级。

## 8. 需求三：Judge 最终结果分层

### 8.1 需求说明

当前 Judge 最终结果过于二元：

1. approved
2. 非 approved

这不足以表达“虽然评审不完美，但方案已足够执行”的中间状态。  
因此本阶段需要建立最小分层：

1. `approved`
2. `confirmable degraded`
3. `reference-only degraded`

### 8.2 confirmable degraded 定义

满足以下条件的 degraded judgement 可以进入 `confirmable degraded`：

1. 无 blocking issues
2. 主活动存在且与用户核心偏好不冲突
3. 主餐存在且与用户核心偏好不冲突
4. 地点约束未明显偏离
5. 时间窗仅轻微超出或为可解释偏差
6. 当前问题主要来自 Judge 不稳定，而非方案本身严重错误

### 8.3 reference-only degraded 定义

以下情况仍为 `reference-only degraded`：

1. 无主活动或无主餐
2. 明显偏离用户核心需求
3. 时间窗严重超出
4. 存在 blocking issue
5. 方案结构缺失到无法安全执行

### 8.4 验收标准

1. 系统可稳定区分两类 degraded。
2. 常见“看电影+吃饭”“KTV+吃饭”等合理主线方案，在 Judge 降级时可进入 `confirmable degraded`。
3. 明显不合理方案仍保持阻断。

## 9. 需求四：execution gate 联调放行

### 9.1 需求说明

Judge 结果分层后，execution gate 需要与之对齐。

### 9.2 放行规则

1. `approved` -> 允许确认
2. `confirmable degraded` -> 允许确认
3. `reference-only degraded` -> 不允许确认

### 9.3 用户展示要求

对 `confirmable degraded`，必须明确告诉用户：

1. 当前方案存在哪些不足
2. 为什么仍可继续确认执行
3. 确认后执行的是当前最优可执行方案

对 `reference-only degraded`，必须明确告诉用户：

1. 当前方案为什么只能参考
2. 为什么当前仍不建议确认
3. 用户可以如何修改需求后重试

## 10. 需求五：用户展示与文案稳定化

### 10.1 需求说明

Judge 不稳定属于系统内部问题，不应直接以技术错误形式暴露给用户。

### 10.2 输出要求

1. 不直接向用户展示原始技术性异常字符串。
2. degraded 场景统一使用产品化解释文案。
3. 文案需要区分：
   - 已审通过
   - 当前最优且可确认
   - 当前最优但仅供参考

### 10.3 验收标准

1. CLI / chat 不再直接显示 `Judge returned invalid structured output after repair` 一类技术报错。
2. 用户能看懂当前是“可以确认”还是“只能参考”。

## 11. 阶段划分建议

本阶段建议拆为四个小阶段：

1. `JS1`：Judge 主调用超时/失败快速降级
2. `JS2`：degraded judgement 结构稳定化与来源标签细化
3. `JS3`：Judge 结果分层与 execution gate 放行联调
4. `JS4`：CLI/chat/JSON 最终展示收口与多轮真实测试

## 12. 测试要求

### 12.1 单元测试

至少覆盖：

1. Judge LLM 失败
2. Judge 输出损坏
3. repair 失败
4. degraded judgement schema 合法
5. confirmable degraded 放行
6. reference-only degraded 阻断

### 12.2 真实测试

至少覆盖：

1. 情侣 + 看电影 + 吃饭 + 中等预算
2. 情侣 + 看电影 + 吃火锅
3. 朋友 + KTV + 吃饭
4. 时间窗稍紧但仍合理的场景
5. 明显不合理、应继续阻断的场景

## 13. 本阶段完成标准

满足以下条件，才可认为本阶段收口：

1. Judge 不稳定时，链路能稳定快速返回结果，不再长时间卡住。
2. degraded judgement 结构稳定、来源清晰。
3. 至少一类高频真实场景可稳定进入 `confirm -> mock`。
4. 常见合理方案在 Judge 降级时不再一律被挡在确认前。
5. 明显错误方案仍不会被错误放行。
6. 用户侧文案稳定、可理解、无内部技术报错泄露。
