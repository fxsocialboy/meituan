# Iterationver64 阶段七 计划Agent优化开发文档

更新时间：`2026-06-04`

## 1. 开发目标

本开发文档用于将“阶段七计划Agent优化需求”落到可执行的工程实施方案。

本阶段采用“Planner 优先、Judge 兼容”的策略，开发重点放在以下四条主线：

1. 活动与餐饮时长建模升级
2. 多段式计划结构改造
3. 天气接入与规划上下文扩展
4. Planner 评分体系升级

## 2. 总体策略

### 2.1 为什么先不动 Judge Agent

当前最核心的问题不是 judge 评不评，而是 planner 候选空间本身过窄、时长过粗、评分偏执行侧。

如果先重构 judge，而 planner 仍然只能产出“一个活动 + 吃饭”的粗方案，那么 judge 再精细也只能在错误的候选空间里做评分。

因此本阶段采取：

1. 先让 planner 能产出更合理的方案。
2. judge 先继续使用现有 8 维框架。
3. 仅在必要处做兼容适配，例如允许新的 step 结构被读取和评审。

### 2.2 迭代顺序

建议按以下顺序开发：

1. 提取时长建模层
2. 接入天气上下文
3. 升级 planner 评分
4. 改造多段式结构
5. 做兼容性修整、单测与真实测试

原因是：

1. 时长和天气是局部增强，最容易收敛。
2. 评分升级可以先在旧结构下落地，再承接新结构。
3. 多段结构是最大改造，放在后半段风险更可控。

## 3. 模块级改造方案

## 3.1 时长建模层改造

### 目标

把当前分散在 provider 和 meal helper 里的粗粒度时长模板，抽离成更清晰的“时长推断能力”。

### 当前主要问题

1. AMap provider 大量活动直接给 `75/90` 分钟。
2. fallback provider 也采用同类粗模板。
3. meal 时长虽已有区分，但还可以和更完整的计划结构对齐。

### 实施方案

新增或抽象一个时长推断模块，例如：

1. `src/agent/activity-duration.ts`
2. 或 `src/domain/duration-profile.ts`

核心职责：

1. 根据活动名称、类型、标签、关键词推断活动类别。
2. 根据活动类别返回默认时长区间和推荐时长。
3. 对特定活动类型给出更真实的默认值。

推荐最小分类表：

1. `movie`: `120-150`
2. `ktv`: `150-240`
3. `museum_exhibition`: `90-150`
4. `park_walk`: `60-120`
5. `arcade_boardgame`: `90-180`
6. `mall_entertainment`: `90-150`
7. `family_play`: `120-180`
8. `light_indoor_activity`: `60-90`
9. `light_outdoor_activity`: `60-90`

Provider 的职责调整为：

1. 负责取回 POI 与标签。
2. 负责调用统一时长推断模块。
3. 不再自己写大量 `75/90` 的分支判断。

餐饮时长则继续由 `meal-preference.ts` 管理，但需要统一向“计划结构编排器”暴露标准接口。

### 影响文件

1. [amap-provider.ts](G:\mtluo\MTHackson\runonwindows\src\providers\amap-provider.ts)
2. [global-fallback-provider.ts](G:\mtluo\MTHackson\runonwindows\src\providers\global-fallback-provider.ts)
3. [meal-preference.ts](G:\mtluo\MTHackson\runonwindows\src\agent\meal-preference.ts)
4. 新增时长推断模块

## 3.2 天气接入改造

### 目标

把真实天气纳入 planning context，而不是只依赖用户手动输入 `indoor/outdoor/flexible`。

### 实施方案

新增天气服务层，例如：

1. `src/tools/get-weather.ts`
2. 或 `src/providers/amap-weather.ts`

建议实现为独立 service，不直接塞进现有 venue provider 的主类中，避免 provider 责任继续膨胀。

推荐流程：

1. 基于已解析地点获取行政区编码或定位锚点。
2. 调高德天气接口。
3. 将原始天气结果映射成 planner 可直接使用的简化信号。

建议简化信号模型：

1. `weatherCondition`: `sunny | cloudy | rainy | storm | cold | hot | windy | unknown`
2. `outdoorSuitability`: `good | neutral | bad`
3. `planningBias`: `indoor | outdoor | flexible`

决策优先级建议：

1. 用户明确说“我要室内/户外”时，优先尊重用户偏好。
2. 用户未明确指定时，由真实天气驱动默认偏向。
3. 天气信号作为 planner 候选排序和评分输入。

### 配置改造

需要在环境配置层补入天气配置读取，复用已有 `AMAP_API_KEY` 即可，尽量不新增多套 key 配置。

### 影响文件

1. [env.ts](G:\mtluo\MTHackson\runonwindows\src\config\env.ts)
2. 新增天气 service
3. `parse-intent` 或 planning input 组装层
4. planner 评分与候选筛选相关模块

## 3.3 Planning Context 扩展

### 目标

把角色、用户偏好、天气、时间窗强度这些信号统一整理成 planner 可消费的上下文。

### 实施方案

可以在 `ParsedIntent` 基础上不直接塞入所有新字段，而是新增一个 planner 专用 context 组装步骤，例如：

1. `buildPlanningContext(intent, externalSignals)`

该 context 至少应包含：

1. 基础 intent
2. 角色/人群画像
3. 时间窗强度
4. 天气信号
5. 用户明确偏好
6. 历史偏好摘要

好处是：

1. 不会污染 intent 主模型太多。
2. 后续 judge 若要消费天气，也能复用这个中间层。

## 3.4 评分体系升级

### 目标

让 planner 评分从“执行可落地性分”升级成“执行质量 + 计划质量”的组合评分。

### 当前逻辑

当前 `deriveScore(...)` 主要是：

1. 默认高 base score
2. 加少量 fit bonus
3. 减执行 penalty

该逻辑应保留为“执行侧分数”的一部分，但不能继续作为唯一总分来源。

### 新评分结构建议

将最终评分拆成两大块：

1. `executionScore`
2. `planningQualityScore`

再按权重合成为最终 `suitabilityScore`。

建议初始权重：

1. `executionScore`: `40%`
2. `planningQualityScore`: `60%`

这样可以把“安排得好不好”提升到高于“仅能执行”的权重。

### Planning Quality 建议维度

1. `activityMatchScore`
   - 活动是否匹配角色和场景
2. `weatherFitScore`
   - 是否适合当前天气
3. `durationReasonablenessScore`
   - 活动/餐饮时长是否符合活动品类
4. `timeWindowUtilizationScore`
   - 是否合理利用总时间窗
5. `structureCompletenessScore`
   - 结构是否适合本次时间窗和需求
6. `pacingComfortScore`
   - 节奏是否紧凑但不过赶
7. `interestHitScore`
   - 是否命中用户明确表达的活动偏好
8. `roleFitScore`
   - 是否符合情侣/朋友/家庭/混合人群语境

### 实施方式

建议不要把所有评分都塞回 `planner.ts` 单文件。

可新增：

1. `src/agent/planning-score.ts`
2. 或 `src/agent/planning-quality-score.ts`

其中：

1. `collectOperationalSignals(...)` 保留为执行侧信号采集
2. 新增 `collectPlanningQualitySignals(...)`
3. 新增 `derivePlanningQualityScore(...)`
4. 最终在 `evaluateDraftPlan(...)` 中组合分数

## 3.5 多段式计划结构改造

### 目标

让 planner 能输出不止“一次活动 + 一次吃饭”的方案结构。

### 当前约束点

当前结构被锁在三层：

1. planner prompt 强制每个 final plan 包含一个 activity 和一个 meal
2. planning-agent schema 只支持 `activity / meal / add_on`
3. planner timeline 构造只支持单主活动链路

### 改造方案

#### 3.5.1 扩展草案 step schema

需要先在 planning-agent domain 层允许更多 step。

建议仍保留基础 stepType 集合，但放开数量和顺序：

1. 多个 `activity`
2. 一个或多个 `meal/light_meal`
3. 必要时保留 `transit`

如果本阶段要控制复杂度，可以先不新增过多新 stepType 名称，而是：

1. 允许多条 `activity`
2. 允许一条主 `meal`
3. 可选保留 `add_on`

先把“数量受限”改成“序列可扩展”。

#### 3.5.2 改造 planner prompt

把当前“Each final plan must include one activity step and one meal step.” 改成更开放但仍可收敛的规则，例如：

1. 必须至少包含一条 activity。
2. 若时间窗覆盖正餐时段，应包含一条合适的 meal。
3. 当时间窗较长时，可包含两段或更多活动。
4. 长活动也可独立占据大部分时间窗。

#### 3.5.3 改造时间轴编排

当前 `buildPlanTimeline(...)` 是固定公式，必须升级为“段列表编排器”。

建议重构成：

1. 输入：草案步骤序列
2. 输出：逐段补全开始时间、结束时间、缓冲、转场

关键能力包括：

1. 按顺序累加各段时长
2. 在段与段之间插入缓冲和转场
3. 检查是否超出时间窗
4. 当超出时支持裁剪、降级或判无效

#### 3.5.4 完整性校验调整

当前 `ensurePlanRequirements(...)` 需要从硬编码的：

1. 必须有一个 activity
2. 必须有一个 meal

调整为更灵活的规则：

1. 必须至少有一条 activity
2. 若时间窗和语义表明有主用餐需求，则必须包含 meal
3. 若用户明确要求多个活动顺序，则步骤序列需尽量满足

## 3.6 与 Judge 的兼容策略

本阶段不重构 judge，但 planner 结构升级后必须保证 judge 不崩。

最小兼容策略建议：

1. `PreJudge` 的 activity / meal 抽取逻辑先兼容“取第一条主 activity、第一条主 meal”。
2. judge 仍按现有 8 维评审，但允许读取更长 steps 列表。
3. 对新增多段结构先做到“可评、不报错、不阻塞主链路”。

如果发现 judge 对多 activity 方案误判严重，再在后续单独开 judge 优化阶段。

## 4. 开发分解

### 子阶段 A：时长建模与天气接入

目标：

1. 建立统一活动时长推断能力
2. 接入天气服务
3. 将天气上下文传入 planner

交付：

1. 时长推断模块
2. 天气 service
3. provider 改为调用统一时长映射
4. planner 能读到天气上下文

### 子阶段 B：评分体系升级

目标：

1. 拆分执行评分与计划质量评分
2. 将角色、天气、时长合理性等纳入评分

交付：

1. 质量评分模块
2. 新的 `deriveScore` 组合逻辑
3. 更可解释的 `rationale / fitSummary`

### 子阶段 C：多段结构改造

目标：

1. 放开 plan draft 结构
2. 改造 timeline 编排
3. 支持长活动与多段活动

交付：

1. 新 step schema
2. 新 timeline builder
3. 更灵活的 plan validation

### 子阶段 D：兼容、测试与真实验证

目标：

1. 保证 CLI/Chat 主链路不回退
2. 保证 judge/replan 不崩
3. 覆盖代表性手测场景

交付：

1. 单元测试
2. 集成测试
3. 真实链路测试记录
4. 手测输入清单

## 5. 测试方案

### 5.1 单元测试

至少覆盖：

1. 活动时长映射是否正确
2. 餐饮时长区分是否正确
3. 天气信号映射是否正确
4. 新评分模块是否对角色/天气/偏好产生差异化结果
5. 多段 timeline 是否正确计算

### 5.2 集成测试

至少覆盖：

1. 电影 + 吃饭场景
2. KTV + 吃饭场景
3. 长时间窗双活动场景
4. 雨天室内优先场景
5. 家庭与情侣同地点不同输出场景

### 5.3 真实测试

建议手测最少覆盖：

1. “下午两点到六点，情侣，在商场附近看电影再吃饭”
2. “下午两点到八点，朋友三人，先 KTV 再吃饭再逛”
3. “下雨天，家庭带孩子，附近找室内活动和晚饭”
4. “晴天，朋友在公园附近玩一下午”

## 6. 风险与控制

### 风险一：多段结构改造影响现有 confirm/execution

控制方式：

1. 先保证核心 step 仍可识别
2. 执行侧继续聚焦主 activity 和主 meal
3. 新增 activity 段先只影响展示与评分，不立即要求执行侧逐段深度支持

### 风险二：天气接入导致外部依赖变慢

控制方式：

1. 天气查询设置超时和降级策略
2. 查不到天气时回退到用户显式 `weatherPreference`
3. 不让天气接口失败阻塞整条规划链路

### 风险三：评分升级后结果波动过大

控制方式：

1. 先做显式维度打分，再控制总权重
2. 保留旧执行评分作为稳定锚点
3. 通过回归案例微调权重而不是一次性大改

### 风险四：Judge 对新结构不适配

控制方式：

1. 本阶段先做最小兼容
2. 若 judge 仅表现出“评得不够准”，先允许运行
3. 将 judge 优化留待后续独立阶段

## 7. 预期结果

本阶段完成后，系统应表现为：

1. 活动时长明显更接近现实。
2. 长时间窗不再普遍退化为“一个活动 + 一顿饭”。
3. 天气能真实影响规划偏向。
4. 情侣、朋友、家庭等角色输入下，计划结构和评分表现出明显差异。
5. `适配分` 不再只是执行风险分，而能体现计划安排质量。

## 8. 结论

阶段七是一次以 Planner 为中心的质量升级，不追求全链路重做，而是先把当前最影响用户体验的几个问题集中解决：

1. 时长建模过粗
2. 计划结构过死
3. 天气上下文缺失
4. 评分过于偏执行侧

只要这四点收住，当前多智能体主链路的整体体验就会有实质提升，而且不会把开发面无序扩散到 Judge 和执行侧。
