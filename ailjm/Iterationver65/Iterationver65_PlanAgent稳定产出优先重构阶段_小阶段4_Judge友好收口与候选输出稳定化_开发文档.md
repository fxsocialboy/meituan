# Iterationver65 PlanAgent 稳定产出优先重构阶段 小阶段4 Judge友好收口与候选输出稳定化 开发文档

## 1. 开发目标

在不改 Judge Agent 的前提下，进一步优化 Planner 输出候选的结构、排序和时间收口，使其更容易被 Judge 接受。

---

## 2. 主要改动范围

重点修改：

1. [planner.ts](G:\mtluo\MTHackson\runonwindows\src\agent\planner.ts)

必要时最小调整：

1. [planning-agent.ts](G:\mtluo\MTHackson\runonwindows\src\agent\planning-agent.ts)

---

## 3. 开发方案

## 3.1 收缩候选排序因子

建议在现有排序上进一步提高：

1. 主线稳定性
2. 主活动显式命中
3. 主线时间可控

降低：

1. 丰富度
2. optional 数量
3. 复杂结构带来的排序加成

## 3.2 输出结构规整化

建议进一步规整：

1. notes
2. fallbackStrategySummary
3. executionPolicySummary

目标是让 Judge 更容易理解：

1. 什么是主线
2. 什么是可选
3. 什么是 fallback

## 3.3 时间窗边缘候选过滤微调

本阶段建议对边缘超窗候选做更克制的保留策略，减少把明显不稳方案推给 judge。

---

## 4. 测试计划

1. 更稳候选排序在前
2. 同一输入下 judge 轮次下降
3. best-effort 结果比例下降

---

## 5. 完成定义

1. Planner 输出给 Judge 的候选更规则
2. Judge 的无谓打回减少
3. 当前大阶段整体可以收口

---

## 6. 一句话总结

小阶段4是当前大阶段的最后收口步骤，目标是让 Planner 输出结果更适合当前 Judge 体系，而不是再继续增加规划复杂度。 
