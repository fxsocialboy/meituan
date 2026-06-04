# Iterationver64 计划Agent优化 小阶段2 天气接入与规划层消费开发文档

更新时间：`2026-06-04`

## 1. 开发目标

本开发文档用于把“小阶段2：天气接入与规划层消费”落到真实可执行的代码改造方案。

本小阶段只做三件事：

1. 把用户输入中的时间和地点转成天气查询上下文。
2. 用高德 API 获取天气并映射成 planner 可用信号。
3. 让 planner 依据天气信号实际调整活动选择。

本小阶段开发完成后，必须立即进行：

1. 单元测试
2. 真实链路测试

并在通过后收口，不继续串入评分升级和 judge 重构。

## 2. 当前阶段如何收敛

这是这一小阶段最关键的工程要求。

当前阶段必须收敛为：

1. `天气接入`
2. `规划层消费`
3. `最小 judge 兼容预留`

明确不做：

1. 不改最终 `适配分` 公式
2. 不重构 planner 的结构空间
3. 不做多段式计划
4. 不重构 judge 的维度和决策规则
5. 不改 execution

因此，本阶段的开发闭环应该是：

`用户输入时间地点 -> 解析天气查询上下文 -> 查高德天气 -> 映射天气信号 -> 注入 planning context -> planner 消费天气 -> 输出更符合天气的候选方案`

## 3. 总体实现策略

### 3.1 不把天气逻辑塞进 provider 主类

虽然天气也走高德 API，但不建议把天气直接塞进 [amap-provider.ts](G:\mtluo\MTHackson\runonwindows\src\providers\amap-provider.ts) 的主搜索类里。

原因：

1. venue provider 已经负责地点解析、活动搜索、餐厅搜索。
2. 再塞天气会让 provider 责任继续膨胀。
3. 天气本质上是 planning external context，不是 venue catalog 本身。

建议新增独立 service，例如：

`src/tools/get-weather.ts`

或

`src/agent/weather-context.ts`

## 3.2 用 planning context 承接天气，而不是直接污染 intent 主体

本阶段不建议大改 `ParsedIntent` 主结构。

更合适的方式是：

1. 保留 `ParsedIntent` 作为需求解析结果
2. 新增 planning external context 或 planning context builder
3. 把天气作为 planner 额外输入

这样做的好处是：

1. 对现有 intent 模型侵入小
2. judge 后续如果要消费天气，也可以复用这个上下文
3. 查询失败时更容易整体降级

## 4. 代码改造方案

## 4.1 新增天气服务层

建议新增文件：

`src/tools/get-weather.ts`

职责：

1. 基于地点与时间上下文调用高德天气
2. 将结果映射为简化天气信号
3. 提供统一对外接口

建议导出能力：

1. `getWeatherContext(input)`
2. `mapAmapWeatherToPlanningSignal(raw)`

### 输入建议

输入建议至少包括：

1. `location`
2. `startTime`
3. `endTime`
4. `dayOffset` 或日期信息
5. `weatherPreference`

### 输出建议

输出建议至少包括：

1. `weatherCondition`
2. `outdoorSuitability`
3. `weatherPlanningBias`
4. `source`
5. `degraded`

## 4.2 时间上下文提取

当前用户输入里的时间已经会进入 planning request。

本阶段建议复用已有时间解析结果，不额外再做一套复杂时间理解。

建议做法：

1. 若已有明确开始时间、持续时长或结束时间，直接生成天气查询时间窗
2. 若只有“今天/明天/下午/晚上”类语义，做最小映射

建议新增轻量辅助模块，例如：

`src/agent/weather-query-window.ts`

职责：

1. 从 parsed intent/request 推导天气查询窗口
2. 给天气 service 提供统一输入

## 4.3 地点上下文提取

当前系统已经能解析到位置锚点。

本阶段建议直接消费现有：

1. `resolved location`
2. `city`
3. `district`
4. `coordinates`

如果高德天气需要行政区编码，则可通过已有高德 geocode 结果补充；若无法稳定得到行政区编码，则先采用城市/区县级退化策略。

## 4.4 planner 输入层改造

需要为 planner 增加天气上下文输入。

推荐改造点：

1. `generatePlans(...)` 外围增加天气上下文获取
2. 或新增 `buildPlanningContext(...)` 统一组装 planner 输入

如果当前要追求最小改动，建议先在 planner 主入口附近做：

1. 获取天气上下文
2. 形成 `effectiveWeatherPreference`
3. 把它传入候选搜索与 planning-agent prompt

## 4.5 活动候选选择改造

这是本小阶段 planner 真正消费天气的地方。

### AMap provider / searchActivities 层

不建议直接重写 provider 的评分公式，但可以做最小增强：

1. 在 query 侧引入天气偏向后的 `weatherPreference`
2. 让现有 indoor/outdoor 逻辑继续工作

本质上，本小阶段最小落地方案可以是：

1. 根据真实天气先推导一个 planner 用的偏向值
2. 再把这个偏向值喂给现有活动搜索和 fit 逻辑

这样改动小、兼容性高。

### effectiveWeatherPreference 设计

建议新增一个决策函数，例如：

`resolveEffectiveWeatherPreference(intentPreference, weatherSignal)`

规则建议：

1. 用户明确 `indoor`，直接返回 `indoor`
2. 用户明确 `outdoor`，直接返回 `outdoor`
3. 用户是 `flexible` 时：
   - 雨天 / 暴雨 / 雷雨 / 极端高温 / 寒冷 / 大风：返回 `indoor`
   - 晴天 / 舒适天气：返回 `outdoor` 或 `flexible`
   - 不确定时：返回 `flexible`

这样可复用现有大量 weatherPreference 消费逻辑，而不必在一小阶段里到处加新分支。

## 4.6 planning-agent prompt 最小增强

本阶段不改 planner 结构，但建议在 [planning-agent.ts](G:\mtluo\MTHackson\runonwindows\src\agent\planning-agent.ts) 的 user prompt 中补充天气上下文描述，例如：

1. 当前天气信号
2. 是否更适合室内 / 户外
3. 用户显式天气偏好与自动天气偏向谁优先

这样 planner 在 LLM 层也会更自然理解天气约束，而不只是工具候选层受影响。

## 4.7 judge 兼容策略

当前阶段是否要改 judge？

结论是：

1. 不作为主开发内容
2. 只做最小兼容预留

具体策略：

1. 如果 planning-orchestrator 调 judge 时已有 `externalContext` 结构，则可以把天气作为可选字段透传
2. judge 当前可以不消费天气
3. 只要不报错，就满足本阶段要求

因此本阶段对 judge 的处理应收敛为：

1. 预留天气 external context
2. 不改 judge prompt 主逻辑
3. 不改 policy

## 5. 开发步骤

### 步骤 1

新增天气查询窗口推导模块。

### 步骤 2

新增高德天气 service，并实现天气信号映射。

### 步骤 3

在 planner 入口处接入天气查询与降级逻辑。

### 步骤 4

实现 `effectiveWeatherPreference` 决策函数。

### 步骤 5

让活动搜索、fit 逻辑和 planning-agent prompt 消费该天气偏向。

### 步骤 6

如有必要，在 judge external context 中预留天气透传，但不改 judge 主逻辑。

### 步骤 7

补单元测试。

### 步骤 8

跑真实链路测试。

## 6. 单元测试方案

建议新增或补充测试文件，例如：

1. `src/tools/get-weather.test.ts`
2. `src/agent/weather-query-window.test.ts`
3. `tests/unit/planner-weather.test.ts`

至少覆盖以下断言：

1. 明确时间窗能生成天气查询上下文
2. 只有“下午/晚上”时也能生成退化查询窗口
3. 雨天映射为 `indoor` 偏向
4. 晴天映射为 `outdoor` 或 `flexible` 偏向
5. 用户显式 `indoor` 时可覆盖自动晴天偏向
6. 天气查询失败时可退回原始 `weatherPreference`

## 7. 真实测试方案

本小阶段完成后，必须至少做以下真实测试：

### 场景 1：雨天同地点测试

输入示例：

`今天下午两点到六点，我和一个朋友在上海市闵行区吴泾宝龙广场附近玩`

在雨天或模拟雨天结果下，验收点：

1. 活动明显偏室内
2. 不再优先给长时间户外活动

### 场景 2：晴天同地点测试

输入示例：

`今天下午两点到六点，我和一个朋友在上海市闵行区吴泾宝龙广场附近玩`

在晴天或模拟晴天结果下，验收点：

1. 户外候选权重明显回升
2. planner 理由里能解释天气偏向

### 场景 3：用户偏好覆盖天气

输入示例：

`今天下午两点到六点，我想在附近玩，只要室内活动`

验收点：

1. 即使天气晴朗，也优先输出室内活动

## 8. 风险与控制

### 风险一：天气接口不稳定导致规划卡住

控制方式：

1. 设置严格超时
2. 查询失败时立即降级
3. 不让天气失败阻断主规划链路

### 风险二：时间语义过复杂，导致查询窗口不可靠

控制方式：

1. 本阶段只支持最常见“今天/明天/下午/晚上/明确时间窗”
2. 复杂自然语言时间不在本阶段强求
3. 无法稳定推导时退回实时/当天天气

### 风险三：天气引入后影响现有行为过大

控制方式：

1. 只让天气先影响 `weatherPreference` 的有效值
2. 不在本阶段同时改评分和结构
3. 通过真实场景回归验证行为变化

### 风险四：judge 后续是否要改

结论：

1. 后续大概率要让 judge 认识天气
2. 但不是本阶段重点
3. 本阶段只需保证后续可接入，不需要当场重构

## 9. 完成标准

本小阶段开发完成时，必须满足：

1. 天气 service 已落到代码
2. 时间与地点已能转成天气查询上下文
3. planner 已能消费天气信号
4. 用户显式偏好能覆盖自动天气偏向
5. 查询失败可降级
6. 单元测试通过
7. 真实测试通过
8. judge / chat / cli / confirm 主链路未被破坏

## 10. 结论

这个小阶段必须做得足够克制。

它的成功标准不是“天气能力做得多炫”，而是：

1. 真实天气已经成为 planner 的有效输入
2. 主链路仍稳定
3. 后续评分优化和 judge 适配有了可靠基础

只要这一层收住，下一阶段就可以在真实天气信号基础上做更合理的规划质量评分，而不是继续停留在用户手动指定室内/室外的粗粒度模式。
