# Iterationver65 PlanJudge 最终联调优化阶段 PJ1.5 开发文档

## 1. 开发目标

PJ1.5 的开发目标是：

`在 PJ1 已经完成基础收紧后，进一步增强 PlanAgent 的生成智能度，让它更稳定地产生 Judge 更容易通过的方案，并尽量减少整体规划耗时。`

这次开发重点不是“再多加几个过滤器”，而是：

1. 改结构决策
2. 改活动数量决策
3. 改时长分配思路
4. 改候选排序策略

---

## 2. 开发原则

PJ1.5 遵循以下原则：

1. 默认稳方案优先。
2. 多活动是升级策略，不是默认策略。
3. 条件型活动永远晚于主线决策。
4. planner 要先追求更高通过率，再追求更花哨的丰富度。
5. 性能优化优先通过“少生成无效候选”实现，而不是额外堆复杂度。

---

## 3. 主要代码落点

本阶段主要涉及：

1. [plan-structure.ts](G:\mtluo\MTHackson\runonwindows\src\agent\plan-structure.ts)
2. [planner.ts](G:\mtluo\MTHackson\runonwindows\src\agent\planner.ts)
3. [activity-duration.ts](G:\mtluo\MTHackson\runonwindows\src\agent\activity-duration.ts)
4. 必要时最小触达 [planning-agent.ts](G:\mtluo\MTHackson\runonwindows\src\agent\planning-agent.ts)

测试文件重点包括：

1. [plan-structure.test.ts](G:\mtluo\MTHackson\runonwindows\tests\unit\plan-structure.test.ts)
2. [planner-phase2.test.ts](G:\mtluo\MTHackson\runonwindows\tests\unit\planner-phase2.test.ts)
3. [planner-output.test.ts](G:\mtluo\MTHackson\runonwindows\tests\unit\planner-output.test.ts)
4. 必要时新增 PJ1.5 对应单测

---

## 4. 当前实现问题拆解

## 4.1 结构选择问题

当前 [plan-structure.ts](G:\mtluo\MTHackson\runonwindows\src\agent\plan-structure.ts) 的 `selectPlanStructure()` 是启发式的：

1. 根据时间窗粗分短/中/长
2. 根据活动刚性和用户是否想多活动，直接选模板

问题在于：

1. 它没有在选模板前做足够强的“可行性预估”。
2. 它对“默认稳方案”的倾向还不够强。
3. 它对“条件型活动”与“必须多活动”的区分还不够细。

## 4.2 时长分配问题

当前 [planner.ts](G:\mtluo\MTHackson\runonwindows\src\agent\planner.ts) 的 `allocateActivityDurations()` 更像：

1. 给模板里的活动分配分钟数
2. 再尝试压缩或扩展

问题在于：

1. 它是在模板已定之后才思考如何分配。
2. 它缺乏“当前更适合长主活动还是更适合双活动”的前置结构意识。

## 4.3 候选生成问题

当前 planner 的候选生成更接近：

1. LLM 给草案
2. 本地按结构补齐
3. 本地修剪和过滤

问题在于：

1. 结构补齐有时会把方案往更复杂方向推。
2. 这会增加后续裁剪和失败概率。

## 4.4 候选排序问题

当前排序更偏：

1. 分数
2. 风险
3. 适配描述

但还不够显式强调：

1. 时间更稳
2. 主偏好更强命中
3. 主线更简洁
4. 更容易被 judge 接受

---

## 5. 开发方案

## 5.1 步骤一：重构结构选择为“默认稳结构优先”

### 目标

让 `selectPlanStructure()` 不再轻易默认 richer structure。

### 建议改法

在 [plan-structure.ts](G:\mtluo\MTHackson\runonwindows\src\agent\plan-structure.ts) 中，把当前模板选择逻辑改成更明确的两段式：

1. 第一段：先判断默认稳结构是否足够
2. 第二段：只有满足升级条件时才扩展为双活动结构

### 新的建议决策顺序

1. 先判断主活动是否刚性
2. 再判断时间窗是否足够容纳主活动 + 正餐
3. 再判断主活动是否适合拉长
4. 再判断用户是否真的强要求多活动
5. 最后才判断是否升级成 richer structure

### 预期效果

1. 电影、演出等刚性活动更少被硬塞复杂结构
2. 默认回到“单活动 + 餐饮”的稳路线

## 5.2 步骤二：引入“结构升级门槛”

### 目标

多活动不再只由语义触发，而必须跨过门槛。

### 建议门槛维度

1. 时间余量是否足够
2. 主活动是否不适合独占整段时间
3. 第二活动是否明显低风险
4. 用户是否明确提出多活动偏好

### 落地方式

在 `selectPlanStructure()` 或 `planner.ts` 中新增一个结构升级判断函数，例如：

1. `shouldUpgradeToMultiActivityStructure(...)`

该函数不需要复杂求解，但要把“丰富一点”和“真的值得双活动”区分开。

## 5.3 步骤三：把“条件型第二活动”从模板核心中剥离

### 目标

让“如果时间够再安排一个活动”不再直接推动主模板升级。

### 落地方式

1. 在意图信号中区分：
   1. 强多活动意图
   2. 条件型多活动意图
2. 条件型多活动只影响 add-on 或后置补充阶段
3. 不直接把主模板从单活动升级成双活动

### 预期效果

1. planner 不再机械地把“如果时间够”当作“必须加活动”
2. 生成阶段更稳

## 5.4 步骤四：把主活动策略从“分钟分配”升级为“主线骨架决策”

### 目标

让 planner 先决定：

1. 是一个长主活动
2. 还是一个刚性主活动 + 一个轻活动
3. 还是单主活动直接结束

### 建议实现

在 [planner.ts](G:\mtluo\MTHackson\runonwindows\src\agent\planner.ts) 中增加一个前置决策层，例如：

1. `resolvePrimaryScheduleStrategy(...)`

输出类似：

1. `single_compact`
2. `single_stretched`
3. `rigid_plus_light_secondary`
4. `single_plus_optional_followup`

然后再让现有模板系统去承接。

### 预期效果

1. planner 不再只是“先选模板再硬装配”
2. 而是先决定这类需求适合什么骨架

## 5.5 步骤五：优化次活动选择逻辑

### 目标

让第二活动更轻、更稳，而不是随便补一个“能放进去的活动”。

### 落地方式

在 `pickSecondaryActivity()` 及相关逻辑中加入更明确排序：

1. 第二活动优先短时、低转场、低排队、低预订压力
2. 第二活动优先作为轻活动，不与主活动争抢核心时间
3. 对电影、演出等刚性活动，第二活动更应是轻活动而不是第二个重活动

## 5.6 步骤六：优化候选排序为“过审友好优先”

### 目标

让排序不再只是“适配分高”，而是“更稳、更可能过审”优先。

### 建议排序因子

1. 主线时间窗稳定度
2. 主偏好命中度
3. 主线简洁度
4. 转场摩擦
5. 可选活动干扰度
6. 预订/排队风险

### 落地方式

可以在现有排序前为候选补一个“planner confidence / planner stability”倾向分。

## 5.7 步骤七：减少无效候选，优化规划时间

### 目标

让 planner 更快，不靠减少功能，而靠少走弯路。

### 方法

1. 少生成本就不适合的 richer structure
2. 少补会被裁掉的 add-on
3. 少让显式主偏好不命中的候选进入后续评估
4. 少把明显低胜率候选送给 judge

### 预期效果

1. planner 本身耗时下降
2. judge 后续处理负担下降
3. 全链路时延下降

---

## 6. 开发边界控制

为了保证 PJ1.5 收敛，建议控制边界如下：

### 6.1 不重写整个 planning-agent LLM 提示体系

本阶段重点是本地结构决策与骨架决策增强，不扩散成大规模 prompt 重写。

### 6.2 不在本阶段正式修改 judge 规则

即便目标是提高过审率，本阶段也通过“planner 更聪明”实现，而不是直接放宽 judge。

### 6.3 不重做活动画像库

活动画像只做必要微调，不在 PJ1.5 搞大规模时长建模重写。

---

## 7. 测试计划

## 7.1 单元测试

建议新增或加强以下场景：

1. 电影 + 吃饭默认走稳结构
2. 电影长时间窗不一定强升双活动，只有在适合时才升级
3. KTV 长时间窗优先走长主活动结构
4. “如果时间够再安排一个活动”不会直接变成强双活动
5. richer structure 候选排序低于稳结构候选
6. 显式主偏好命中且时间更稳的方案排前

## 7.2 真实测试

建议至少覆盖：

1. `今天下午两点到六点 我想和女朋友去吴泾宝龙广场看电影和吃饭`
2. `今天下午两点到六点半 我想和女朋友去吴泾宝龙广场看电影和吃饭`
3. `今天下午两点到八点 我和三个朋友去吴泾宝龙广场先去KTV再吃饭`
4. `今天下午一点到六点 我和女朋友在人民广场看电影和吃饭，如果时间够希望再安排一个活动`
5. `今天下午两点到七点 我和朋友去附近逛展再吃饭`

观察重点：

1. 是否更稳定输出默认稳方案
2. 是否更少无意义丰富结构
3. 是否更少进入 judge 多轮打回
4. 是否整体更快

---

## 8. 完成定义

PJ1.5 完成的定义如下：

1. planner 默认生成策略已经明显偏向稳结构。
2. 多活动结构出现更有根据，不再机械。
3. 条件型活动真正变成条件逻辑。
4. 候选排序更偏过审友好。
5. 真实测试中，planner 结果更像“第一版就有机会过审”的方案。
6. 主链路平均等待体验优于 PJ1 前状态。

---

## 9. 一句话总结

PJ1.5 的开发重点，是把 planner 从“先出结构再补救”的模式，推进到“先判断什么结构最稳、最合理、最容易过审，再去生成和排序”的模式，同时通过减少无效候选来顺带优化响应时间。
