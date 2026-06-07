# Iterationver65 b31b48a版本 PlanAgent 优化历史与当前实现说明文档

## 1. 文档目的

本文档用于说明截止 `b31b48a` 版本，`Plan Agent` 已经做过哪些方向的优化、当前实际采用了什么规划策略，以及这些优化分别落在了哪些代码层。

本文档只描述现状，不提出新的开发方案。

---

## 2. 当前版本定位

`b31b48a` 不是最早的“简单稳定输出”版本，也不是之后继续试图加强 planner 智能化的试验版本。

它处于一个中间状态：

1. 外层多智能体链路已经比较完整
2. `judge agent -> replan -> chat/cli 展示 -> confirm gate` 等机制已经接入
3. `plan agent` 已经不再是最早的“固定一个活动 + 一顿饭”的简单生成器
4. `plan agent` 已经承载了较多结构判断、时长建模、天气偏置、偏好校验、可执行性修整等职责

所以，截止 `b31b48a`，`plan agent` 已经从“简单稳定的模板生成器”演进成了“带较多本地规则的规划器”。

---

## 3. 截止 b31b48a 已做过的 Plan Agent 优化方向

## 3.1 活动时长不再统一写死

早期方案里，活动时长更接近统一模板化处理，容易出现：

1. 电影只排 75 到 90 分钟
2. KTV 也排成 75 到 90 分钟
3. 吃正餐和喝咖啡时长过于接近

到 `b31b48a`，系统已经引入按活动类型划分的时长画像，代码在：

- [activity-duration.ts](G:\mtluo\MTHackson\runonwindows\src\agent\activity-duration.ts)

当前已区分的活动类型包括：

1. `ktv`
2. `movie`
3. `performance`
4. `museum_exhibition`
5. `playground_theme_park`
6. `aquarium_zoo_attraction`
7. `citywalk`
8. `arcade_mall_entertainment`
9. `sports`
10. `tea_house`
11. `park`
12. `workshop`
13. `cruise`
14. `generic_indoor`
15. `generic_outdoor`

其中典型时长策略例如：

1. 电影默认 120 分钟，且基本不可拉伸
2. KTV 默认 180 分钟，可在 120 到 240 分钟间伸缩
3. 展览/商场/城市散步等被视为可拉伸活动

这一步优化的目标，是让活动时长更贴近真实世界，而不是统一模板化。

## 3.2 引入计划结构层

系统不再默认所有需求都只生成一种结构，而是新增了结构选择逻辑，代码在：

- [plan-structure.ts](G:\mtluo\MTHackson\runonwindows\src\agent\plan-structure.ts)

当前结构模板包括：

1. `single_activity_then_meal`
2. `long_activity_then_meal`
3. `two_activities_then_meal`
4. `activity_meal_activity`

结构判断时会参考：

1. 总时长
2. 用户是否表达“多安排几个活动”“饭后再去一下”之类多活动意图
3. 主活动是否是刚性活动
4. 主活动是否适合拉长

这一步优化的目标，是让 planner 不再始终只输出“一个活动 + 吃饭”的单一结构。

## 3.3 引入主活动策略判断

除了选择整体结构，当前 planner 还会给主活动设定一种处理策略：

1. `fixed`
2. `stretch`
3. `pair_with_second_activity`

含义是：

1. `fixed`：活动时长应接近自然时长，不要随意拉长
2. `stretch`：活动时长可以吸收更长的时间窗
3. `pair_with_second_activity`：不要强拉主活动，优先配第二活动

这一步优化本质上是在回答：

`面对同样的时间窗口，到底应该拉长主活动，还是补一个第二活动。`

## 3.4 用餐时长也做了差异化

系统不仅对活动做了时长区分，也对餐饮节奏做了区分，相关逻辑在：

- [meal-preference.ts](G:\mtluo\MTHackson\runonwindows\src\agent\meal-preference.ts)

当前系统已经能区分：

1. 正餐
2. 简餐
3. 咖啡/饮品/甜品类短停留

并通过 `getSuggestedMealDurationMinutes(...)` 参与总时间分配。

这一步优化的目标，是避免把咖啡馆与火锅、烧烤、正餐安排成差不多时长。

## 3.5 引入天气接入与天气偏置

系统已经接入天气模块，并把天气信号接进 planner，相关代码在：

- [get-weather.ts](G:\mtluo\MTHackson\runonwindows\src\tools\get-weather.ts)
- [weather-activity-bias.ts](G:\mtluo\MTHackson\runonwindows\src\agent\weather-activity-bias.ts)
- [activity-weather-ranking.ts](G:\mtluo\MTHackson\runonwindows\src\agent\activity-weather-ranking.ts)

当前逻辑包括：

1. 通过高德天气接口获取天气上下文
2. 将天气映射为 `indoor / outdoor / flexible` 偏置
3. 在用户没有明确指定室内外时，用天气对活动候选排序加偏置

这一步优化的目标，是让 planner 在晴天/雨天等条件下对活动选择更自然。

## 3.6 引入用户历史偏好默认值

planner 当前已经不是完全只看本轮需求，还会结合历史偏好作为弱默认值，相关代码在：

- [preference-engine.ts](G:\mtluo\MTHackson\runonwindows\src\agent\preference-engine.ts)
- [history-query.ts](G:\mtluo\MTHackson\runonwindows\src\agent\history-query.ts)

当前逻辑是：

1. 若本轮需求明确，则本轮需求优先
2. 若本轮需求较弱或未指定，则历史偏好可作为 tiebreaker 或默认值

这一步优化的目标，是让 planner 不是完全无状态。

## 3.7 引入 planner -> 本地归一化步骤

当前 `runPlanningAgent(...)` 并不直接产出可落地最终计划，planner 本地还会进行一步较重的归一化和补齐，主要在：

- [planner.ts](G:\mtluo\MTHackson\runonwindows\src\agent\planner.ts)

主要包括：

1. 结构对齐
2. 时长分配
3. 转场时间计算
4. queue buffer 计算
5. optional add-on 插入
6. 核心步骤校验
7. fit summary / execution preview / fallback summary 生成

这一步优化的目标，是让输出计划更可执行、更可展示，而不是只是一段 LLM 文本。

## 3.8 引入显式偏好命中校验

planner 当前会检查主活动是否命中用户明确要求的活动类型，相关代码在：

- [planner.ts](G:\mtluo\MTHackson\runonwindows\src\agent\planner.ts)

核心逻辑是：

1. 抽取显式主活动偏好
2. 校验第一活动是否真的属于电影/KTV/散步/展览等所要求的类型
3. 若未命中，则丢弃该候选

这一步优化的目标，是避免用户说“看电影”，结果主活动变成商场闲逛。

## 3.9 引入时间窗裁剪

planner 当前会在生成结果后进行时间窗裁剪，相关代码在：

- [planner.ts](G:\mtluo\MTHackson\runonwindows\src\agent\planner.ts)

当前逻辑包括：

1. 如果 optional step 使结果超窗，则优先裁掉 optional
2. 若主线仍超窗，则记录时间窗超出原因
3. 超出过大时直接过滤候选

这一步优化的目标，是减少明显超窗的计划进入评审。

## 3.10 引入 planner 侧的“可执行性包装”

planner 输出已经不仅仅是行程步骤，还包含：

1. 适配理由
2. 亮点总结
3. 预订提示
4. fallback 提示
5. execution preview
6. ready-to-go checklist
7. execution policy summary

这些逻辑主要也落在：

- [planner.ts](G:\mtluo\MTHackson\runonwindows\src\agent\planner.ts)

这一步优化的目标，是让方案不仅能排出来，还能被后续执行侧和 chat/cli 展示消费。

## 3.11 接入 judge feedback 的再规划能力

截止 `b31b48a`，`plan agent` 已经不是盲目每轮重来，而是能够接收 `judge` 的结构化反馈，相关代码在：

- [plan-judgement.ts](G:\mtluo\MTHackson\runonwindows\src\domain\plan-judgement.ts)
- [planning-orchestrator.ts](G:\mtluo\MTHackson\runonwindows\src\agent\planning-orchestrator.ts)
- [planning-agent.ts](G:\mtluo\MTHackson\runonwindows\src\agent\planning-agent.ts)

反馈结构包括：

1. `summary`
2. `instructions`
3. `keep`
4. `change`
5. `avoid`

也就是说，judge 已经能告诉 planner：

1. 哪部分可以保留
2. 哪部分需要改
3. 哪些错误不要重复犯

这一步优化的目标，是让多轮规划不是完全重复，而是具备定向修正能力。

---

## 4. 当前 b31b48a 版本 PlanAgent 的实际规划流程

当前 planner 的真实工作流已经不再简单，整体可以概括为：

1. 先读取历史偏好并应用默认值
2. 查询天气并生成天气偏置
3. 搜索活动候选与餐厅候选
4. 对活动候选施加天气排序偏置
5. 根据时长、活动类型、多活动意图选择结构模板
6. 调用 `planning-agent` 进行工具辅助式 LLM 草案生成
7. 本地按结构模板对齐计划
8. 校验主活动是否命中显式偏好
9. 归一化步骤、重新分配活动时长、补转场和 buffer
10. 评估可执行性、整理执行提示
11. 裁剪 optional 步骤并过滤超窗候选
12. 保存结果供外层 orchestrator 和 judge 使用

可以看出，截止 `b31b48a`，`plan agent` 已经从“一个纯生成模块”变成了“搜索 + 结构判断 + LLM 草案 + 本地修整 + 可执行包装”的复合式规划器。

---

## 5. 当前优化的总体特征

截止 `b31b48a`，这些优化的总体特征可以总结为：

1. 方案更像真实世界
2. 结构更灵活
3. 时长更贴近常识
4. 对天气、偏好、关系等因素更敏感
5. 与 judge 的协同能力更强

但与此同时，也带来了一个重要变化：

`plan agent 已经不再是最初那个“简单、模板化、稳定给结果”的生成器，而是变成了一个高耦合、高规则密度的规划器。`

这也是后续出现“更难稳定产生可通过 judge 的方案”的基础背景。

---

## 6. 一句话总结

截止 `b31b48a`，`Plan Agent` 已完成的优化不是单点增强，而是一整套从活动时长、计划结构、天气接入、偏好命中、时间裁剪到 judge feedback 重规划的复合式增强；它已经明显更智能，但也明显更复杂。 
