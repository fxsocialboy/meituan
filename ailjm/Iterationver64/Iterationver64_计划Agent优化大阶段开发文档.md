# Iterationver64 计划Agent优化大阶段开发文档

更新时间：`2026-06-04`

## 1. 开发目标

本开发文档用于把“计划Agent优化大阶段”拆解成可真实执行的小阶段开发计划。

要求如下：

1. 开发边界只收敛在 planner 主体及其直接依赖。
2. 每个小阶段必须有清晰代码落点。
3. 每个小阶段必须有明确测试方案。
4. 每个小阶段开发完成后，立即进行单测和真实测试，再进入下一小阶段。

## 2. 总体开发策略

### 2.1 主策略

本大阶段采取：

1. `Planner 优先`
2. `Judge 兼容`
3. `Execution 不扩张`
4. `按小阶段收口`

原因是：

1. 当前最大体验问题在 planner。
2. judge 目前更多是在审核一个本来就偏弱的方案空间。
3. 如果同时重做 planner 和 judge，开发面会迅速失控。

### 2.2 开发顺序

建议固定按以下顺序推进：

1. 小阶段 1：时长建模层优化
2. 小阶段 2：天气接入与天气信号层
3. 小阶段 3：planner 评分机制升级
4. 小阶段 4：多段式计划结构改造
5. 小阶段 5：兼容性收口与测试补齐

这个顺序不能随意打乱，原因是：

1. 时长和天气是后续评分与结构改造的基础输入。
2. 评分逻辑应在新时长和天气信号上建立。
3. 多段结构是风险最大的一步，应该放在评分与输入层稳定之后。

## 3. 小阶段 1：时长建模层优化

## 3.1 目标

解决当前活动时长和餐饮时长过于模板化的问题。

## 3.2 主要改造点

### 代码落点

1. [amap-provider.ts](G:\mtluo\MTHackson\runonwindows\src\providers\amap-provider.ts)
2. [global-fallback-provider.ts](G:\mtluo\MTHackson\runonwindows\src\providers\global-fallback-provider.ts)
3. [meal-preference.ts](G:\mtluo\MTHackson\runonwindows\src\agent\meal-preference.ts)
4. 新增统一时长推断模块，建议：
   `src/agent/activity-duration.ts`

### 开发内容

1. 提取活动类型识别逻辑。
2. 建立活动类型到默认时长的映射。
3. provider 改为调用统一时长推断模块。
4. 细化餐饮时长模型。

### 推荐最小分类映射

1. 电影：`120-150`
2. KTV：`150-240`
3. 展览/博物馆：`90-150`
4. 公园/散步：`60-120`
5. 桌游/电玩城/商场娱乐：`90-180`
6. 亲子乐园：`120-180`
7. 轻室内活动：`60-90`
8. 轻户外活动：`60-90`

## 3.3 不做项

1. 不在这一小阶段改 planner 结构。
2. 不改 judge。
3. 不引入天气。

## 3.4 单元测试

至少覆盖：

1. 活动类型识别
2. 活动时长映射
3. 餐饮时长区分

## 3.5 真实测试

建议至少测：

1. “我想看电影再吃饭”
2. “我想先去 KTV 再吃饭”
3. “带孩子去亲子乐园附近玩”

验收重点：

1. 不同活动时长是否明显分化
2. 不影响原有主链路出结果

## 4. 小阶段 2：天气接入与天气信号层

## 4.1 目标

把真实天气接入 planning context。

## 4.2 主要改造点

### 代码落点

1. [env.ts](G:\mtluo\MTHackson\runonwindows\src\config\env.ts)
2. 新增天气 service，建议：
   `src/tools/get-weather.ts`
3. planner 输入组装层
4. 活动搜索和排序相关逻辑

### 开发内容

1. 复用 `AMAP_API_KEY` 调高德天气接口。
2. 基于地点获得天气结果。
3. 将天气映射成简化信号，例如：
   - `weatherCondition`
   - `outdoorSuitability`
   - `planningBias`
4. 将天气信号传入 planning context。
5. 在候选筛选与排序中消费天气信号。

## 4.3 不做项

1. 不在这一小阶段重做评分总公式。
2. 不改多段结构。
3. 不改 judge。

## 4.4 单元测试

至少覆盖：

1. 天气接口返回映射
2. 天气信号降级逻辑
3. 用户偏好与天气偏向冲突时的优先级逻辑

## 4.5 真实测试

至少测：

1. 雨天附近活动规划
2. 晴天附近活动规划
3. 用户明确说“我只要室内”时是否压过自动天气偏向

验收重点：

1. 天气是否真正影响活动候选
2. 天气接口失败时主链路是否能降级运行

## 5. 小阶段 3：Planner 评分机制升级

## 5.1 目标

让 planner 评分同时反映：

1. 执行可落地性
2. 计划安排质量

## 5.2 主要改造点

### 代码落点

1. [planner.ts](G:\mtluo\MTHackson\runonwindows\src\agent\planner.ts)
2. 新增评分模块，建议：
   `src/agent/planning-score.ts`
   或 `src/agent/planning-quality-score.ts`

### 开发内容

1. 保留现有执行风险信号收集。
2. 新增计划质量信号收集层。
3. 引入新的质量评分维度。
4. 重新组合最终 `suitabilityScore`。
5. 升级 `rationale` 和 `fitSummary`，让推荐理由可解释。

### 推荐评分结构

1. `executionScore`
2. `planningQualityScore`
3. `finalScore`

推荐质量维度：

1. 活动匹配度
2. 天气适配度
3. 时长合理性
4. 时间窗利用率
5. 结构完整性
6. 节奏舒适度
7. 兴趣命中度
8. 角色/人群适配度

## 5.3 不做项

1. 不在这一小阶段放开多段式结构。
2. 不重构 judge 的评分体系。

## 5.4 单元测试

至少覆盖：

1. 不同角色输入下评分差异
2. 天气不同导致的评分差异
3. 时长不合理时的扣分逻辑
4. 时间窗利用不足时的扣分逻辑

## 5.5 真实测试

至少测：

1. 情侣 vs 朋友在同地点同时间下方案评分差异
2. 雨天 vs 晴天下同地点规划差异
3. 电影场景评分是否优于明显不合理的轻活动替代

验收重点：

1. `适配分` 是否不再只是执行风险分
2. 推荐理由是否能说清楚为什么合适

## 6. 小阶段 4：多段式计划结构改造

## 6.1 目标

从结构上解除“一个活动 + 一次吃饭”的强限制。

## 6.2 主要改造点

### 代码落点

1. [planning-agent.ts](G:\mtluo\MTHackson\runonwindows\src\agent\planning-agent.ts)
2. [planning-agent.ts](G:\mtluo\MTHackson\runonwindows\src\domain\planning-agent.ts)
3. [planner.ts](G:\mtluo\MTHackson\runonwindows\src\agent\planner.ts)
4. [itinerary.ts](G:\mtluo\MTHackson\runonwindows\src\domain\itinerary.ts)

### 开发内容

1. 放开 draft step 数量限制。
2. 修改 planner prompt，不再强制“每个方案只有一个 activity 和一个 meal”。
3. 改造 timeline 生成逻辑为段列表编排。
4. 改造完整性校验逻辑。
5. 支持：
   - 长活动
   - 两段活动
   - 三段活动
6. 在时间窗不足时自动收缩结构。

### 实施原则

1. 优先支持“多条 activity + 一条主 meal”的可扩展结构。
2. 不在这一轮引入过多新 stepType，避免 execution 侧一起爆炸。
3. 先改为“结构可扩”，再逐步精化。

## 6.3 不做项

1. 不在这一小阶段深度扩展执行侧逐段执行能力。
2. 不重构 confirm 流程。
3. 不重做 judge。

## 6.4 单元测试

至少覆盖：

1. 两段活动结构的 timeline 计算
2. 长活动结构的 timeline 计算
3. 超出时间窗时的裁剪或判 invalid 逻辑
4. 结构完整性校验

## 6.5 真实测试

至少测：

1. “下午两点到八点，先 KTV 再吃饭再逛”
2. “下午两点到六点，看电影再吃饭再喝咖啡”
3. “长时间窗下系统是否还只出一个活动 + 吃饭”

验收重点：

1. 是否真正出现多段结构
2. 是否不会因结构变复杂而完全跑不通

## 7. 小阶段 5：兼容性收口与测试补齐

## 7.1 目标

在完成 planner 核心优化后，确保现有多智能体主链路仍稳定。

## 7.2 主要改造点

### 代码落点

1. [plan-prejudge.ts](G:\mtluo\MTHackson\runonwindows\src\agent\plan-prejudge.ts)
2. [plan-judge.ts](G:\mtluo\MTHackson\runonwindows\src\agent\plan-judge.ts)
3. [planning-orchestrator.ts](G:\mtluo\MTHackson\runonwindows\src\agent\planning-orchestrator.ts)
4. CLI / Chat presenter 层
5. 相关测试文件

### 开发内容

1. 保证 prejudge 能兼容更长 steps 列表。
2. 保证 judge 对新结构至少能稳定读取与评审。
3. 保证 chat / CLI 展示不会因多段结构错乱。
4. 保证 confirm / execution gate 在新结构下仍可用。
5. 补齐整个大阶段的回归测试。

## 7.3 单元测试

至少覆盖：

1. prejudge 在多段结构下的稳定性
2. judge 输入输出在新结构下不报错
3. cli/chat 展示兼容性

## 7.4 真实测试

至少测：

1. Chat 主链路完整跑通
2. 方案选择与确认跑通
3. 多段结构方案在 judge / replan 闭环下可运行

验收重点：

1. 新 planner 不破坏旧主链路
2. 项目可继续手测、可继续迭代

## 8. 每个小阶段完成后的固定动作

每个小阶段开发结束后，都必须按同一流程收口：

1. 完成代码实现
2. 运行对应单元测试
3. 做至少一轮真实测试
4. 记录本阶段结果
5. 明确是否存在遗留问题
6. 只有收口完成，才能进入下一小阶段

## 9. 风险与控制

### 风险一：Planner 改动过大，影响既有链路

控制方式：

1. 分小阶段推进
2. 每阶段立即测试
3. 优先保护 CLI / Chat / Confirm 主链路

### 风险二：多段结构拖垮 judge 兼容性

控制方式：

1. judge 本阶段不重构
2. 先做到可兼容读取
3. 必要时做最小适配，不扩大战线

### 风险三：天气接入增加外部依赖风险

控制方式：

1. 设置超时
2. 设置降级
3. 查不到天气时回退到用户偏好逻辑

### 风险四：评分升级引发输出不稳定

控制方式：

1. 保留执行评分作为稳定底盘
2. 逐步加质量评分
3. 用真实案例回归调权重

## 10. 开发完成标准

这个大阶段完成时，应至少达到：

1. planner 时长建模明显改善
2. weather 已进入 planning
3. 评分机制已升级
4. 多段式结构已落到代码
5. judge / chat / cli / confirm 主链路仍可运行
6. 整个大阶段各小阶段都完成了单测和真实测试

## 11. 结论

这份开发文档的重点不是“把目标写得很大”，而是把开发拆成能真实完成、能及时测试、能逐步收口的小阶段。

后续如果你确认这套拆分方式可行，我们就按这个文档逐小阶段推进开发，而不是再一次把时长、天气、评分、结构、judge 改造全部混在同一轮里并行推进。
