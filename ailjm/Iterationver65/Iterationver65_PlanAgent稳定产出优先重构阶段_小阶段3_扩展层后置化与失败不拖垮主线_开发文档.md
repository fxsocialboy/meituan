# Iterationver65 PlanAgent 稳定产出优先重构阶段 小阶段3 扩展层后置化与失败不拖垮主线 开发文档

## 1. 开发目标

把 Planner 内部的“第二活动 / 饭后活动 / add-on”从主线路径中剥离，形成真正的增强层。

---

## 2. 主要改动范围

重点修改：

1. [planner.ts](G:\mtluo\MTHackson\runonwindows\src\agent\planner.ts)
2. 必要时少量调整 [plan-structure.ts](G:\mtluo\MTHackson\runonwindows\src\agent\plan-structure.ts)

---

## 3. 开发方案

## 3.1 引入主线候选与增强候选分层

建议在 planner 内部明确区分：

1. `mainline candidates`
2. `enhanced candidates`

增强候选只能建立在主线候选成功的前提下。

## 3.2 改造 `alignPlanToStructure(...)`

当前结构对齐仍可能把额外活动拉回主路径。

本阶段应改为：

1. 先返回主线版本
2. 再在增强阶段尝试补第二活动

## 3.3 强化 optional 裁剪优先级

超窗或冲突时，应优先裁掉：

1. add-on
2. post-meal activity
3. secondary activity

最后才考虑主线失败。

---

## 4. 测试计划

1. 多活动请求在基础主线成功后再增强
2. 增强失败仍返回基础方案
3. 超窗时优先裁掉扩展层

---

## 5. 一句话总结

小阶段3要把“更丰富的计划”真正变成一个可选增强层，而不再是基础可用性的前置条件。 
