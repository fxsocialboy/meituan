# Iterationver65 JudgeAgent 最终收口优化阶段 JG2 需求文档

## 1. 小阶段名称

`JG2：Judge 重规划触发条件收紧`

## 2. 小阶段目标

本阶段只解决一个问题：

`judge 自己不稳定时，不该再驱动 planner 继续重跑`

## 3. 当前问题定义

当前 orchestrator 对 judge 结果的处理过于粗：

1. 只要结果落到 `replan` 语义，就容易进入下一轮
2. 但很多时候问题不是 planner 还能修，而是 judge 自己坏了

这会产生：

1. 无意义三轮打满
2. 总时延暴涨
3. 用户拿不到稳定结果

## 4. 本阶段目标效果

JG2 完成后，应做到：

1. judge 自身不稳定时，不继续 replan
2. 只有 planner 问题明确可修时，才继续 replan
3. 重规划轮次下降
4. 整体链路响应时间下降

## 5. 本阶段范围

### 5.1 纳入范围

1. orchestrator 对 judge 结果的重规划触发条件
2. judge 降级结果的最小来源分类
3. plannerFeedback 是否值得继续消费的判断

### 5.2 不纳入范围

1. judge 分数阈值调整
2. best-effort 是否允许确认
3. 展示文案优化
4. planner 策略重写

## 6. 功能需求

### 6.1 Judge 自身不稳定时终止循环

当 judge 结果主要由以下问题导致时：

1. LLM upstream 失败
2. response invalid
3. repair failed

系统应：

1. 不继续 replan
2. 尽快结束当前 cycle
3. 交付降级结果

### 6.2 Planner 可修复问题时允许 replan

当 judge 明确指出的问题是：

1. 时间可收紧
2. 主活动可替换
3. 主餐可替换
4. fallback 可补强

且判断“继续一轮值得”时，才允许进入下一轮。

## 7. 验收标准

1. judge 自身失败场景不再打满三轮
2. planner 真实可修的场景仍能继续一轮或两轮
3. 单测能区分两类情形

## 8. 成功定义

当 `replan` 不再被 judge 自身不稳定滥触发时，JG2 收口。
