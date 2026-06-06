# Iterationver65 PlanAgent 稳定产出优先重构阶段 小阶段1 基础主线优先化 开发文档

## 1. 开发目标

小阶段1的开发目标是：

`仅通过重构 Plan Agent 内部主生成路径，让 planner 默认优先输出“主活动 + 主餐”的基础主线。`

本阶段不解决多活动增强问题，也不解决 judge 收口问题，只处理：

1. 主活动优先
2. 基础结构优先
3. 主线失败条件收紧

---

## 2. 开发原则

## 2.1 不改其他模块

本阶段只修改：

1. [plan-structure.ts](G:\mtluo\MTHackson\runonwindows\src\agent\plan-structure.ts)
2. [planner.ts](G:\mtluo\MTHackson\runonwindows\src\agent\planner.ts)
3. [planning-agent.ts](G:\mtluo\MTHackson\runonwindows\src\agent\planning-agent.ts)

不修改：

1. [plan-judge.ts](G:\mtluo\MTHackson\runonwindows\src\agent\plan-judge.ts)
2. [planning-orchestrator.ts](G:\mtluo\MTHackson\runonwindows\src\agent\planning-orchestrator.ts)
3. [chat/router.ts](G:\mtluo\MTHackson\runonwindows\src\chat\router.ts)
4. [executor.ts](G:\mtluo\MTHackson\runonwindows\src\agent\executor.ts)
5. [parse-intent.ts](G:\mtluo\MTHackson\runonwindows\src\tools\parse-intent.ts)

## 2.2 优先降低复杂度

本阶段不是继续加规则，而是收缩 planner 的默认自由度。

## 2.3 以常见基础场景为先

优先支持：

1. `movie + meal`
2. `ktv + meal`
3. `exhibition + meal`

---

## 3. 当前代码问题

## 3.1 `plan-structure.ts` 当前仍让 richer structure 太早参与

当前 `selectPlanStructure(...)` 在以下场景仍可能过早切换到复杂结构：

1. 中等时间窗
2. 弱多活动表达
3. 刚性活动但时间稍长

这会干扰基础主线生成。

## 3.2 `planner.ts` 当前主路径缺少“先主线”的明确阶段

当前 planner 流程里，结构、草案、修补、裁剪混在一起，导致：

1. 主活动不一定先被稳定确定
2. 基础主线没有明确优先级

## 3.3 `planning-agent.ts` 的提示仍允许过多自由发挥

LLM 目前仍可能：

1. 过度丰富结构
2. 主活动偏离
3. 主线不收敛

因此需要通过 prompt 收缩主路径。

---

## 4. 开发方案

## 4.1 收缩 `plan-structure.ts` 的默认输出

### 目标

让结构判断不再优先导向双活动。

### 建议改法

在 [plan-structure.ts](G:\mtluo\MTHackson\runonwindows\src\agent\plan-structure.ts) 中：

1. 保留现有结构枚举和返回类型，减少接口改动
2. 调整 `selectPlanStructure(...)` 的默认倾向

### 具体策略

1. `durationHours <= 4`
   - 默认 `single_activity_then_meal`

2. `4 < durationHours <= 6`
   - `movie / performance` 默认 `single_activity_then_meal`
   - `ktv / museum_exhibition / citywalk / arcade_mall_entertainment / park` 默认 `long_activity_then_meal`

3. 弱多活动表达不直接触发 richer structure

### 预期效果

结构模板在本阶段从“主导规划”变成“给基础主线一个保守表达”。

## 4.2 在 `planner.ts` 中增加基础主线优先层

### 目标

让 planner 在进入复杂处理前，先确定一条基础主线。

### 建议新增职责

在 [planner.ts](G:\mtluo\MTHackson\runonwindows\src\agent\planner.ts) 中新增一个前置逻辑层，职责为：

1. 判断当前主活动类型
2. 锁定基础结构方向
3. 要求后续草案优先围绕基础主线生成

### 建议实现方式

可以新增类似函数：

1. `resolveBaseMainlineMode(...)`
2. `isPrimaryActivityDrivenScenario(...)`

输出不需要很复杂，只需要告诉后续逻辑：

1. 当前是否为电影主线
2. 当前是否为 KTV 主线
3. 当前是否为展览主线
4. 当前基础结构应为单活动还是长活动

## 4.3 收紧 `planning-agent.ts` 的提示词

### 目标

让 LLM 草案默认先生成基础主线，不主动扩展复杂结构。

### 建议改法

在 [planning-agent.ts](G:\mtluo\MTHackson\runonwindows\src\agent\planning-agent.ts) 中：

1. 强化 system prompt / user prompt 中的基础主线要求
2. 明确要求：
   - 优先返回一个主活动和一个主餐
   - 不主动加第二活动，除非结构强要求
   - 显式活动偏好必须成为主线

### 对强场景增加更硬提示

对于 `movie / ktv / exhibition / walk` 等显式活动类型，可以在 prompt 中加入更明确的约束语句：

1. movie 请求应优先保证影院活动成为主线
2. KTV 请求应优先保证 KTV 成为主线
3. 不要用泛娱乐活动替代显式主活动

## 4.4 主线失败条件收紧

### 目标

让 planner 只有在基础主线确实不成立时才失败。

### 建议改法

在 [planner.ts](G:\mtluo\MTHackson\runonwindows\src\agent\planner.ts) 中：

1. 调整现有失败路径判断
2. 明确先看：
   - 主活动是否存在
   - 主餐是否存在
   - 二者是否可组成主线

本阶段先不处理第二活动失败场景，只确保基础主线的失败门槛提高。

## 4.5 候选排序先看主线稳定性

### 目标

让更简单、更稳定的候选排在前面。

### 建议改法

在 [planner.ts](G:\mtluo\MTHackson\runonwindows\src\agent\planner.ts) 中微调排序因子：

1. 提高主活动命中权重
2. 提高主餐命中权重
3. 提高主线完整性权重
4. 降低 richer structure 的默认排序优势

本阶段只做轻度排序收缩，不做复杂打分体系重写。

---

## 5. 建议实现顺序

为保证本小阶段可测试、可回滚，建议按以下顺序实现：

1. 先改 `plan-structure.ts`
2. 再补 `planner.ts` 的基础主线优先逻辑
3. 再收紧 `planning-agent.ts` prompt
4. 最后微调失败出口与排序

这个顺序的好处是：

1. 风险最低
2. 每一步都可独立观察效果
3. 一旦某一步走偏，容易定位与回滚

---

## 6. 测试计划

## 6.1 单元测试

建议新增或调整以下测试：

1. 4 小时 `movie + meal` 返回基础主线
2. 6 小时 `ktv + meal` 返回长活动主线
3. 弱多活动表达不改变基础主线默认值
4. 显式主活动优先于泛活动替代
5. 基础主线失败条件收紧

## 6.2 真实测试

建议至少测试：

1. `今天下午两点到六点我想和女朋友在上海市吴泾宝龙广场看电影和吃饭`
2. `今天下午两点到八点我想和三个朋友在上海市吴泾宝龙广场附近先去KTV再吃饭`
3. `今天下午一点到六点我想和朋友去附近看展再吃饭`

重点看：

1. 是否更容易直接出基础方案
2. 是否更少直接失败
3. 主活动是否更稳定命中

---

## 7. 完成定义

小阶段1完成后，应满足：

1. `plan-structure` 默认明显更保守
2. planner 主路径明显更偏向基础主线
3. 电影/KTV/展览场景基础方案成功率提升
4. 单元测试通过
5. 至少完成一轮真实测试

---

## 8. 一句话总结

小阶段1的开发重点，是把 Plan Agent 的第一步重新拉回到“先稳定生成一个主活动 + 一次主餐”，而不是让它一开始就进入复杂结构规划。 
