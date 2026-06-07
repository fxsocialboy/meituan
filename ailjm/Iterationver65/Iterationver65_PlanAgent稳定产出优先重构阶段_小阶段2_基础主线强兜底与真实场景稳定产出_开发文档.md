# Iterationver65 PlanAgent 稳定产出优先重构阶段 小阶段2 基础主线强兜底与真实场景稳定产出 开发文档

## 1. 开发目标

小阶段2的开发目标是：

`让 planner 在 LLM 草案不理想或真实候选组合较难时，仍能本地稳定拼出基础主线候选。`

---

## 2. 主要改动范围

重点修改：

1. [planner.ts](G:\mtluo\MTHackson\runonwindows\src\agent\planner.ts)
2. 必要时最小调整 [planning-agent.ts](G:\mtluo\MTHackson\runonwindows\src\agent\planning-agent.ts)

不修改：

1. [plan-judge.ts](G:\mtluo\MTHackson\runonwindows\src\agent\plan-judge.ts)
2. [planning-orchestrator.ts](G:\mtluo\MTHackson\runonwindows\src\agent\planning-orchestrator.ts)

---

## 3. 开发方案

## 3.1 新增本地基础主线构造函数

建议在 [planner.ts](G:\mtluo\MTHackson\runonwindows\src\agent\planner.ts) 中新增：

1. `buildPrimaryActivityMealMainline(...)`
2. `buildMovieMealFallback(...)`
3. `buildKtvMealFallback(...)`

目标是按主活动类别直接从搜索候选中构造基础主线草案。

## 3.2 将本地基础主线插入到 LLM 草案前或失败后

建议顺序：

1. 搜索候选
2. 先尝试本地构造基础主线候选
3. 再调用 `runPlanningAgent(...)`
4. 最终合并候选并排序

或者：

1. 先保留现有 `runPlanningAgent(...)`
2. 但在 validatedPlans 为空或主活动命中失败时，强制注入本地基础主线候选

本阶段建议采用第二种方式，改动更小。

## 3.3 电影 / KTV / 展览场景做专门 fallback

不要只用泛化 fallback。

本阶段建议：

1. `movie` 请求优先 fallback 到电影院候选 + 主餐候选
2. `ktv` 请求优先 fallback 到 KTV 候选 + 主餐候选
3. `museum/exhibition` 请求优先 fallback 到展览候选 + 主餐候选

## 3.4 收紧“无稳定方案”的触发条件

当且仅当以下条件不满足时，才允许失败：

1. 没有可命中的主活动候选
2. 没有合理主餐候选
3. 两者无法形成可行主线

---

## 4. 测试计划

## 4.1 单元测试

新增：

1. `movie + meal` 本地主线 fallback 成功
2. `ktv + meal` 本地主线 fallback 成功
3. LLM 草案偏离主活动时 fallback 接管

## 4.2 真实测试

重点测试：

1. 四小时电影 + 吃饭
2. 六小时 KTV + 吃饭
3. 展览 + 吃饭

---

## 5. 完成定义

完成后应满足：

1. Planner 本地已具备主线强兜底能力
2. 常见基础真实场景成功率明显提升
3. 单测通过

---

## 6. 一句话总结

小阶段2不是继续改结构判断，而是把“基础主线能不能先稳定拼出来”这件事从弱能力变成强能力。 
