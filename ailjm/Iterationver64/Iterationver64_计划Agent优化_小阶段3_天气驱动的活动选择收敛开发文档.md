# Iterationver64 计划Agent优化 小阶段3 天气驱动的活动选择收敛开发文档
更新时间：`2026-06-04`

## 1. 开发目标

本文档用于把“小阶段3：天气驱动的活动选择收敛”落成真实可执行的代码开发方案。

本阶段只做三件事：
1. 把天气信号从“planner 可见”进一步推进到“候选选择可感知”
2. 把天气偏置落实到活动候选筛选与排序
3. 保持用户显式偏好优先，不改 judge 评分体系

本阶段开发完成后，必须进行：
1. 单元测试
2. 构建验证
3. 真实测试

并在通过后收口，不继续串入评分重构或多活动结构扩展。

## 2. 阶段收敛原则

这是本阶段最重要的工程约束。

本阶段必须收敛为：
1. `weather context -> planning bias`
2. `planning bias -> activity candidate filtering / ranking`
3. `planner prompt -> 明确消费该偏置`

明确不做：
1. 不改 judge 的八维评分计算
2. 不改 execution
3. 不改聊天确认门禁
4. 不做多活动结构优化
5. 不重写 provider 总体架构

## 3. 总体实现策略

## 3.1 两层消费，不做三处散改

本阶段不建议把天气逻辑零散写进多个模块内部，而应采用“集中决策，轻量消费”的方式。

推荐结构：
1. 先在 planner 入口得到天气上下文
2. 再生成一个稳定的 `activityPlanningBias`
3. 搜索和排序层只消费该 bias
4. planning-agent prompt 也消费同一份 bias

这样做的好处：
1. 避免天气规则分散复制
2. 后续 judge 若要消费天气，可复用同一层信号
3. 不会破坏当前 planner 主结构

## 3.2 继续复用现有 effectiveWeatherPreference 思路，但增加活动候选层偏置

小阶段2已经实现了：
1. `getWeatherPlanningContext(...)`
2. `resolveEffectiveWeatherPreference(...)`

本阶段不应推翻这一层，而应在其上再增加一层更贴近活动筛选的结构，例如：
1. `activityBias = favor_indoor`
2. `activityBias = favor_outdoor`
3. `activityBias = neutral`
4. `activityBias = avoid_outdoor_risk`

核心思路是：
1. `effectiveWeatherPreference` 继续服务于现有兼容逻辑
2. 新增 `activityPlanningBias` 服务于更明确的活动选择收敛

## 4. 代码改造方案

## 4.1 新增天气到活动偏置的转换模块

建议新增文件：

`src/agent/weather-activity-bias.ts`

职责：
1. 接收 `WeatherPlanningContext`
2. 接收用户显式 `weatherPreference`
3. 输出 planner 活动候选层可直接消费的偏置结果

建议导出：
1. `resolveActivityPlanningBias(...)`
2. `isOutdoorCandidatePenalized(...)`
3. `isIndoorCandidatePromoted(...)`

建议输出结构示例：

```ts
export type ActivityPlanningBias = {
  mode: "favor_indoor" | "favor_outdoor" | "neutral";
  penalizeOutdoor: boolean;
  promoteOutdoor: boolean;
  reason: string;
  explicitPreferenceApplied: boolean;
};
```

设计原则：
1. 这是 planner 内部结构，不必暴露到 domain 主模型
2. 该结构必须尽量简单，便于单测
3. 所有天气对活动选择的规则，集中在这里管理

## 4.2 planner 入口接入活动偏置

主要改造点：

`src/agent/planner.ts`

当前该文件已经完成：
1. 查询天气上下文
2. 计算 `effectiveWeatherPreference`
3. 构造 `effectiveIntent`

本阶段在此基础上新增：
1. 基于 `weatherContext + explicit preference` 计算 `activityPlanningBias`
2. 把 `activityPlanningBias` 传给活动搜索 / 排序层
3. 把 `activityPlanningBias` 传给 planning-agent prompt

推荐实现方式：
1. 保持 `effectiveIntent` 逻辑不动
2. 在 `searchActivities(...)` 调用前后增加 bias 参与
3. 不大改 `ParsedIntent`

## 4.3 活动候选层的最小改造策略

本阶段的核心是让天气影响活动候选，但不重构整个 provider。

推荐两种最小方案，优先采用第二种：

### 方案A：直接改 provider 返回顺序

在 provider 或 `searchActivities` 内部直接按天气 bias 改结果顺序。

问题：
1. 侵入 provider
2. 容易和其他排序耦合
3. 不利于后续回归排查

### 方案B：planner 侧做候选重排

先拿到 provider 正常返回的活动候选，再在 planner 侧按天气 bias 做二次排序或轻量过滤。

推荐原因：
1. 改动面更小
2. 行为更集中
3. 更容易单测
4. 不破坏 provider 的通用职责

因此本阶段建议：
1. `searchActivities(effectiveIntent)` 保持现有入口
2. 在 planner 拿到活动列表后新增 `applyWeatherActivityBias(...)`
3. 将重排后的活动列表送入后续 fit / plan 生成链路

## 4.4 活动重排规则

建议新增 helper，例如：

`src/agent/activity-weather-ranking.ts`

职责：
1. 根据活动候选标签判断 indoor / outdoor 倾向
2. 结合 `ActivityPlanningBias` 做重排
3. 尽量不做硬删除，只做轻量筛选和排序

建议规则：

1. `favor_indoor`
   - 室内活动前置
   - 户外活动后置
   - 明显户外高暴露活动可直接过滤掉一部分低优先级项，但不要把全部户外候选删空

2. `favor_outdoor`
   - 合理户外活动前置
   - 室内活动保留
   - 若用户显式 `outdoor`，则 outdoor 排序提升更明显

3. `neutral`
   - 基本保持原有排序
   - 仅做极弱偏置

候选判定依据优先复用现有字段：
1. `suitableFor`
2. `ambienceTags`
3. `type`
4. 已存在的 indoor / outdoor 标签

## 4.5 planning-agent prompt 增强

主要改造点：

`src/agent/planning-agent.ts`

本阶段要把已有天气上下文进一步明确成 planner 可执行约束。

建议在 prompt 中增加如下内容：
1. 当前天气摘要
2. 当前活动候选偏置
3. 用户显式偏好是否覆盖自动天气偏置
4. 规划时应优先体现该偏置

例如要表达的语义是：
1. 当前天气更适合室内，请优先从室内活动中选主活动
2. 当前天气适宜户外，可适度提高户外活动优先级
3. 若用户明确要求室内/室外，则以用户要求为准

注意：
1. 只增强 prompt，不改 planner 输出 schema
2. 不在本阶段把天气单独加成数值评分条目

## 4.6 理由与说明文本收敛

本阶段不是 UI 文案重构阶段，但为了让真实测试可感知，建议最小补强 planner 的结果说明。

做法：
1. 当天气偏置实际起作用时，在 `rationale` 或 `notes` 中补入简短原因
2. 文本应与实际天气偏置一致
3. 避免出现“天气灵活”但又明显做了强室内偏置却不解释的情况

推荐只在 planner 结果组装处做最小增强，不改 CLI 展示结构。

## 4.7 judge 兼容策略

本阶段对 judge 的策略仍然是：
1. 不改评分公式
2. 不改 pass/reject 规则
3. 不主动把天气并入八维评分

但需要保证：
1. 若 planner-orchestrator 已带有天气上下文，judge 不报错
2. 日后 judge 要接天气时，字段位置可复用

因此本阶段只做最小兼容，不做 judge 功能开发。

## 5. 代码落点建议

建议新增或修改的文件如下：

### 新增

1. `src/agent/weather-activity-bias.ts`
2. `src/agent/weather-activity-bias.test.ts`
3. `src/agent/activity-weather-ranking.ts`
4. `src/agent/activity-weather-ranking.test.ts`

### 修改

1. `src/agent/planner.ts`
2. `src/agent/planning-agent.ts`

视现有实现情况，若需要最小兼容，也可能轻微修改：
1. `src/tools/search-activities.ts`
2. `src/providers/amap-provider.ts`

但原则上优先把天气驱动逻辑收在 planner 层，而不是下沉到 provider。

## 6. 开发步骤

### 步骤1

新增 `weather-activity-bias` 模块，完成天气信号到活动偏置的统一决策。

### 步骤2

新增活动天气重排 helper，完成候选列表二次重排。

### 步骤3

在 `planner.ts` 中接入：
1. 获取 `activityPlanningBias`
2. 对活动候选列表应用天气重排
3. 把 bias 传给 planning-agent

### 步骤4

在 `planning-agent.ts` 中增强 prompt，明确天气驱动规则和优先级。

### 步骤5

在 planner 结果理由中增加最小天气解释，使真实测试可感知。

### 步骤6

补单元测试。

### 步骤7

运行：
1. `npm test`
2. `npm run build`

### 步骤8

进行真实测试，验证天气对活动方向产生可解释影响。

## 7. 单元测试方案

建议新增以下测试：

1. `src/agent/weather-activity-bias.test.ts`
2. `src/agent/activity-weather-ranking.test.ts`

必要断言包括：

1. 雨天 + 用户 flexible 时，得到 `favor_indoor`
2. 晴天 + 用户 flexible 时，得到 `favor_outdoor` 或弱 outdoor 偏置
3. 用户显式 indoor 时，无论天气如何，都得到 indoor 优先
4. 用户显式 outdoor 时，不会被晴雨条件直接改写为 indoor
5. 室内候选在 `favor_indoor` 下排序前置
6. 户外候选在 `favor_outdoor` 下排序前置
7. `neutral` 情况下排序变化最小

若已有 planner 集成测试可复用，建议补一个轻量集成断言：
1. 同一批活动候选，在不同天气 bias 下排序结果不同

## 8. 真实测试方案

本阶段完成后，至少做以下真实测试：

### 场景1：默认天气偏置生效

输入示例：

```text
今天下午两点到六点，我和一个朋友去上海市闵行区吴泾宝龙广场附近玩
```

验收点：
1. 若天气不利户外，主活动明显偏向室内
2. 方案理由中能解释这种选择

### 场景2：显式室内覆盖天气偏置

输入示例：

```text
今天下午两点到六点，我和一个朋友去上海市闵行区吴泾宝龙广场附近玩，只要室内活动
```

验收点：
1. 即使天气适宜，也仍然优先室内活动
2. 输出中不出现主活动方向与显式偏好冲突

### 场景3：显式户外覆盖自动保守倾向

输入示例：

```text
今天下午两点到六点，我和一个朋友去上海市闵行区吴泾宝龙广场附近玩，只要户外活动
```

验收点：
1. 仍能给出户外倾向结果
2. 如天气不佳，理由中会提示风险，而不是直接失去户外候选

## 9. 风险与控制

### 风险一：天气偏置过强，导致候选过窄

控制方式：
1. 本阶段尽量做排序与轻量筛选，不做大规模硬过滤
2. 保留少量反方向候选，避免 planner 无候选可用

### 风险二：天气偏置过弱，真实测试不可感知

控制方式：
1. 在活动层而不是仅 prompt 层生效
2. 在结果理由中补最小解释

### 风险三：与现有时长建模、餐饮时长逻辑耦合

控制方式：
1. 本阶段只动活动候选方向
2. 不同步改餐饮时长与评分机制

### 风险四：judge 与 planner 行为进一步拉开

控制方式：
1. 本阶段接受 judge 仍未正式消费天气评分
2. 后续再专门做 judge 升级
3. 当前先把 planning 质量提高，减少 judge 被动打回

## 10. 完成标准

本阶段完成后，应满足：

1. 天气驱动逻辑已落到代码，不只是 prompt 描述
2. 活动候选会随天气偏置产生稳定变化
3. 用户显式偏好优先级正确
4. planner 输出理由与天气选择方向一致
5. `npm test` 通过
6. `npm run build` 通过
7. 真实测试能观察到天气驱动的活动方向变化

## 11. 结论

本阶段的本质，是把天气从“已接入的上下文”推进为“真正影响活动选择的规划条件”。

它是天气能力从数据接通走向行为落地的关键一步，同时仍然保持开发收敛：先优化 planner，不提前展开 judge 评分体系重构。
