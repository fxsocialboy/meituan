# Iterationver64 计划Agent方案结构过简问题分析文档

更新时间：`2026-06-04`

## 1. 文档目的

这份文档只回答三个问题：

1. 当前计划智能体实际上是怎么规划活动的。
2. 为什么很多活动都会被设定成 `75-90` 分钟。
3. 为什么当前方案很容易公式化成“一个活动 + 一次吃饭”。

本文档不提出完整优化方案，先把当前实现和当前不足讲清楚，方便后续再决定是否进入新的优化阶段。

## 2. 结论先说

当前计划智能体本质上不是一个开放式、多段式行程编排器，而是一个结构非常固定的组合器：

1. 先找一个活动候选。
2. 再找一个餐厅候选。
3. 把两者拼成一条主链路。
4. 如果还有剩余时间，最多再补一个附加项。

所以你现在观察到的两个现象，本质上都不是偶发 bug，而是当前设计直接导致的结果：

1. 活动时长高度依赖 provider 侧预设的 `durationMinutes`。
2. provider 对活动时长的建模很粗，很多活动直接被压成 `75` 或 `90` 分钟。
3. planner 在结构上强约束每条方案必须包含一个 `activity` 和一个 `meal`。
4. 剩余时间不会优先用来延长主活动，也不会自然扩成第二个主活动，而是最多补一个 `add_on`。

因此，当前计划Agent确实存在明显的结构性不足。

## 3. 当前计划智能体是怎么规划活动的

### 3.1 主流程

从 [planner.ts](G:\mtluo\MTHackson\runonwindows\src\agent\planner.ts) 和 [planning-agent.ts](G:\mtluo\MTHackson\runonwindows\src\agent\planning-agent.ts) 可以看出，当前主流程大致如下：

1. `generatePlans(...)` 先整理意图、人数、时间窗、地点、预算和历史偏好。
2. 调用 `searchActivities(intent)` 搜活动候选。
3. 调用 `searchRestaurants(intent)` 搜餐饮候选。
4. 调用 `runPlanningAgent(...)`，让 LLM 在候选中产出最多 `2` 条草案。
5. 调用 `validateDraftPlanCandidates(...)` 校验草案中引用的候选项是否真实存在。
6. 调用 `evaluateDraftPlan(...)` 计算时长、转场、风险、执行动作和展示文案。
7. 最后按得分排序，输出 `primary` 和 `fallback` 两条方案。

这里最关键的不是“搜索”本身，而是第 4 到第 6 步对方案结构的硬限制。

### 3.2 LLM 草案阶段就被限制成“一个活动 + 一个吃饭”

在 [planning-agent.ts](G:\mtluo\MTHackson\runonwindows\src\agent\planning-agent.ts) 里，system prompt 直接要求：

`Each final plan must include one activity step and one meal step.`

这意味着模型从一开始就不是在做开放式行程编排，而是在做一个固定结构的方案填充。

同时，在 [planning-agent.ts](G:\mtluo\MTHackson\runonwindows\src\domain\planning-agent.ts) 中，草案步骤类型只定义了三类：

1. `activity`
2. `meal`
3. `add_on`

也就是说，当前草案模型里根本没有被自然建模成以下这些结构：

1. `activity -> break -> meal -> second_activity`
2. `long_activity -> meal`
3. `movie -> coffee -> dinner`
4. `ktv -> dinner -> walk`
5. `shopping -> dessert -> movie -> supper`

它被建模成的只有：

1. 一个主活动
2. 一个主用餐
3. 一个可选附加项

所以“一个活动 + 一次吃饭”的格式，并不是模型偶然生成出来的，而是 prompt 和输出 schema 一开始就把它锁死了。

### 3.3 代码层又二次固化了这个结构

在 [planner.ts](G:\mtluo\MTHackson\runonwindows\src\agent\planner.ts) 中还有两层非常明确的硬约束。

第一层是 `ensurePlanRequirements(...)`：

1. 必须存在一个 `activity`
2. 必须存在一个 `meal`

第二层是 `normalizeSteps(...)`：

1. 只抽取 `activityDraft`
2. 只抽取 `mealDraft`
3. 最多再抽取一个 `addOnDraft`

这说明 planner 的真实世界假设非常强：

1. 一次出游只存在一个核心活动。
2. 一次出游只存在一个主餐饮节点。
3. 额外内容只能是附属项，而不是第二主段。

所以它天然更像“活动 + 吃饭组合器”，而不是“通用行程规划器”。

## 4. 为什么所有活动都容易被设成 75-90 分钟

### 4.1 不是 planner 智能推理出来的，而是 provider 预先给的

在当前实现里，planner 本身并没有对不同活动类型做深入的时长推理。大多数情况下，活动时长来自候选项自己的 `durationMinutes` 字段。

换句话说：

1. planner 并不是根据“KTV 通常会唱多久”“电影通常接近两小时”去动态估算。
2. planner 主要只是消费 provider 返回的数据。
3. provider 如果给得粗，planner 最终就会粗。

### 4.2 Amap provider 直接把很多活动压成 75 或 90 分钟

在 [amap-provider.ts](G:\mtluo\MTHackson\runonwindows\src\providers\amap-provider.ts) 里，活动时长的处理是明显模板化的。当前规则本质上接近：

1. 如果命中 `公园|乐园|游乐` 一类标签，就给 `90` 分钟。
2. 其他大多数活动，直接给 `75` 分钟。

这就导致：

1. 电影院、KTV、桌游、展览、商场体验店等不同活动，没有被精细区分。
2. 很多现实中明显不同的活动，被映射到了同一个时长档位。
3. 一旦 activity 搜索结果主要来自这个 provider，最终时间轴就会呈现统一的 `75/90` 分钟风格。

### 4.3 全局 fallback provider 也采用同样粗粒度的时长模板

在 [global-fallback-provider.ts](G:\mtluo\MTHackson\runonwindows\src\providers\global-fallback-provider.ts) 中，默认活动时长也非常粗：

1. 公园类给 `75`
2. 非公园类给 `90`

这说明不仅 Amap 分支是粗建模，就连兜底 provider 也是同一思路。也就是说，当前系统在“活动时长建模”这件事上还没有真正按活动品类做精细化。

### 4.4 用餐时长其实也是模板化的

在 [meal-preference.ts](G:\mtluo\MTHackson\runonwindows\src\agent\meal-preference.ts) 里，用餐时长同样是预设模板，例如：

1. 朋友聚餐火锅、烧烤、自助，可能给 `95`
2. 一般正餐常见给 `90`
3. 咖啡甜品常见给 `45`

只是因为餐饮本来就比活动更适合模板化，用户感知没有活动那么强烈，所以问题没有活动侧那么突出。

## 5. 为什么会公式化成“一个活动 + 吃饭”

### 5.1 时间轴构造方式决定了它天然只会产出一主活动一主餐

在 [planner.ts](G:\mtluo\MTHackson\runonwindows\src\agent\planner.ts) 的 `buildPlanTimeline(...)` 中，当前时间轴基本是这样算出来的：

1. `activityEnd = planStart + activity.durationMinutes`
2. 在活动后加入缓冲和转场
3. 再安排 meal 的开始时间和结束时间
4. 如果还有足够剩余时间，再考虑是否塞入一个 `add_on`

这意味着时间轴本身不是一个“可扩展段列表”，而更像一个固定公式：

`planStart -> activity -> transit/buffer -> meal -> optional add_on`

只要这个公式不变，输出自然就会长期稳定在“一次活动 + 一次吃饭”的形态。

### 5.2 剩余时间没有被用来“扩计划”，而是只被用来“补挂件”

当前逻辑里，如果总时长更长，系统不会优先思考：

1. 这次活动是否应该从 75 分钟延长到 150 分钟。
2. 是否应该在饭前再插入一个轻活动。
3. 是否应该在饭后再增加一个第二主活动。
4. 是否应该基于用户的“先 KTV 再吃饭”生成长时段 KTV 主活动。

它更常见的处理方式是：

1. 主活动照旧
2. 吃饭照旧
3. 剩余时间足够再补一个 `add_on`

所以方案会显得很“拼装化”，不够像真实人类安排半天或一天活动的方式。

### 5.3 当前评审链路不会自动修正这个结构问题

即使现在已经接入了 Judge / Replan 链路，评审模块当前更多是在检查：

1. 是否可执行
2. 是否满足顺序约束
3. 是否存在明显冲突
4. 是否需要重规划

它不是在重新定义“计划结构空间”。如果上游 planner 的候选空间本来就只有“一个活动 + 一个吃饭 + 一个附加项”，那么 judge 再严格，也只能在这个窄空间里挑错和回退，不能自然长出真正多段式的方案结构。

## 6. 当前计划Agent的核心不足

结合上面的代码结构，当前不足可以归纳为四点：

1. 方案空间过窄，不是真正的多段式 itinerary 规划。
2. 活动时长建模过粗，严重依赖 provider 里的固定模板值。
3. 时间分配不理解活动品类差异，KTV、电影、展览、逛街等都容易被同质化。
4. 长时间窗没有被有效利用，最终仍然容易压缩成一个活动加一顿饭。

## 7. 这份分析对后续优化意味着什么

如果后续要优化计划Agent，真正需要动的不是某一个 prompt 句子，而是下面三层：

1. 候选项时长建模层
2. 草案结构 schema 层
3. 时间轴编排与评审约束层

如果只改 prompt、不改 schema 和 timeline 公式，那么“一个活动 + 吃饭”的结果大概率还会持续出现。

## 8. 结语

所以你现在的判断是对的：当前计划Agent不是偶尔把方案做简单了，而是它目前的实现方式本来就偏向简单、固定、模板化。它能跑通主链路，但距离“通用、自然、多段式”的活动规划，还有明显差距。
