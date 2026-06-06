# Iterationver65 PlanJudge 最终联调优化阶段 PJ1.6 开发文档

## 1. 开发目标

`PJ1.6` 的开发目标是：

`在不调整 judge agent 规则的前提下，仅通过 plan agent 内部策略优化，提高常见场景的基础方案产出率。`

这次开发不追求重写 planner 架构，而是收敛到三个务实目标：

1. 先让 planner 更容易产出基础方案
2. 再让扩展活动不会拖垮主线
3. 最后让排序更偏向“可执行而非丰富”

---

## 2. 开发原则

### 2.1 不动 judge

本阶段只修改 planner 侧逻辑，不调整 judge 的打分、阈值、评审输出或结构化协议。

### 2.2 不重写整套规划器

本阶段不做大规模重构，应尽量复用当前的：

1. 结构决策逻辑
2. 主活动时长模型
3. 候选生成与补齐流程
4. 现有单测框架

### 2.3 先收敛产出率，再追求最优解

本阶段的成功标准是“能更稳定出方案”，不是“所有方案都达到最优体验”。

---

## 3. 主要代码落点

本阶段建议重点落在以下文件：

1. [planner.ts](G:\mtluo\MTHackson\runonwindows\src\agent\planner.ts)
2. [plan-structure.ts](G:\mtluo\MTHackson\runonwindows\src\agent\plan-structure.ts)
3. [activity-duration.ts](G:\mtluo\MTHackson\runonwindows\src\agent\activity-duration.ts)

必要时最小触达：

1. [planning-failure-guidance.ts](G:\mtluo\MTHackson\runonwindows\src\agent\planning-failure-guidance.ts)

测试文件建议重点覆盖：

1. [plan-structure.test.ts](G:\mtluo\MTHackson\runonwindows\tests\unit\plan-structure.test.ts)
2. [planner-output.test.ts](G:\mtluo\MTHackson\runonwindows\tests\unit\planner-output.test.ts)
3. [planner-phase2.test.ts](G:\mtluo\MTHackson\runonwindows\tests\unit\planner-phase2.test.ts)

---

## 4. 当前实现问题拆解

### 4.1 planner 仍缺少“保底主线”概念

当前逻辑虽然已经更保守，但仍然更像：

1. 先决定一个结构方向
2. 再尝试装配完整方案
3. 如果整体不稳定，则整单失败

缺口在于：

`没有显式区分“基础主线失败”和“扩展结构失败”。`

### 4.2 显式主活动偏好仍可能在生成时被稀释

即便用户说“看电影”，当前 planner 仍可能：

1. 先去生成泛活动结构
2. 再在局部候选里寻找电影
3. 最终因为复杂结构不成立而整单失败

### 4.3 条件型第二活动仍然容易放大复杂度

“如果时间够再安排一个活动”本应是可选扩展，但当前仍可能提前影响主结构选择，导致：

1. 候选变复杂
2. 收敛变慢
3. 失败率上升

### 4.4 planner 当前缺少明确的降级路径

当 richer structure 不成立时，planner 需要更明确地执行：

1. 去掉 add-on
2. 去掉第二活动
3. 保留主活动 + 吃饭

而不是直接走失败出口。

---

## 5. 开发方案

## 5.1 步骤一：增加“基础主线优先”的前置决策层

### 目标

在 planner 进入复杂结构装配前，先判断是否存在一版基础主线值得优先生成。

### 建议实现

在 [planner.ts](G:\mtluo\MTHackson\runonwindows\src\agent\planner.ts) 中增加一个前置判断层，例如：

1. `resolveBasePlanIntent(...)`
2. `buildBasePlanFirst(...)`

该层输出不需要是完整计划，只需要先回答：

1. 当前主活动是什么
2. 当前基础结构是否应为 `single_activity_then_meal` 或 `long_activity_then_meal`
3. 当前是否允许后续扩展第二活动

### 预期效果

planner 在进入 richer structure 前，先有一条稳定主线，而不是一开始就把所有目标混在一起。

## 5.2 步骤二：把“显式主活动”提升为硬优先级输入

### 目标

确保看电影、KTV、展览等明确活动先被当作主线核心，而不是候选中的一个普通条件。

### 建议实现

复用现有意图解析结果，在 [plan-structure.ts](G:\mtluo\MTHackson\runonwindows\src\agent\plan-structure.ts) 或 [planner.ts](G:\mtluo\MTHackson\runonwindows\src\agent\planner.ts) 中增加更强的主活动优先控制，例如：

1. `resolvePrimaryActivityPriority(...)`
2. `shouldFallbackFromExplicitPrimaryActivity(...)`

规则收敛如下：

1. 如果主活动候选存在，则优先围绕它出基础方案
2. 只有主活动附近确实无法与餐饮组成主线时，才允许退化
3. 退化必须是后置分支，不是默认主路径

## 5.3 步骤三：建立“扩展失败不拖垮主线”的降级链路

### 目标

让 planner 在第二活动、add-on、饭后活动失败时，自动回落到基础主线。

### 建议实现

在 [planner.ts](G:\mtluo\MTHackson\runonwindows\src\agent\planner.ts) 中，把当前候选装配逻辑拆成更明确的两层：

1. `assembleBasePlan(...)`
2. `tryEnhanceBasePlan(...)`

其中：

1. `assembleBasePlan(...)` 负责主活动 + 用餐
2. `tryEnhanceBasePlan(...)` 负责可选第二活动 / add-on
3. 若增强失败，直接回退到 `assembleBasePlan(...)` 的结果，而不是抛失败

### 预期效果

planner 的失败边界从“复杂结构失败”收缩为“基础主线失败”。

## 5.4 步骤四：候选排序从“丰富度优先”改为“保底可交付优先”

### 目标

让最终排序更偏向基础可执行方案。

### 建议实现

扩展现有 planner 稳定性评估逻辑，在 [planner.ts](G:\mtluo\MTHackson\runonwindows\src\agent\planner.ts) 中进一步加入如下因子：

1. 主活动命中权重更高
2. 基础主线完整性更高
3. 扩展步骤更少干扰时排序更高
4. richer structure 只有在明显更稳时才排前

可以新增或扩展类似：

1. `assessBasePlanCompleteness(...)`
2. `assessEnhancementRisk(...)`

不要求引入新的大公式，只要求排序逻辑更偏向“先交付”。

## 5.5 步骤五：收紧 planner 失败出口

### 目标

降低“其实能给基础方案，但 planner 直接返回无稳定方案”的概率。

### 建议实现

在 [planner.ts](G:\mtluo\MTHackson\runonwindows\src\agent\planner.ts) 中调整失败出口判断：

1. 先确认基础主线是否真的完全不可建立
2. 再判断是否进入失败指导链路
3. 只有主活动 + 用餐主线也失败时，才抛 `No feasible nearby plan...`

必要时同步微调 [planning-failure-guidance.ts](G:\mtluo\MTHackson\runonwindows\src\agent\planning-failure-guidance.ts) 的文案条件，但本阶段不扩展文案体系。

---

## 6. 建议最小实现顺序

为了保证本阶段收口，建议按以下顺序开发：

1. 先补“基础主线优先”决策层
2. 再补“扩展失败回退主线”
3. 然后调整主活动优先级
4. 最后微调排序与失败出口

这个顺序的好处是：

1. 即使中途停止，也能先提升产出率
2. 不必一次性推翻现有 planner 结构
3. 对既有测试与主链路影响较小

---

## 7. 边界控制

### 7.1 不做 judge 联动改造

本阶段即便目标是提高 judge 放行概率，也只通过 planner 提升方案质量实现，不修改 judge 本身。

### 7.2 不做大规模 prompt 重写

planner 若依赖上游 LLM，当前阶段不把重点放在大改 prompt，而是优先优化本地结构决策与降级链路。

### 7.3 不追求一次解决所有“智能规划”问题

例如以下内容不在本阶段硬收口：

1. 所有活动类别的精细顺序建模
2. 所有复杂时间窗的全局最优
3. 天气、关系、偏好的全面重评分联动

本阶段只保证：常见场景先能出基础方案。

---

## 8. 测试计划

## 8.1 单元测试

至少新增或调整以下测试：

1. 明确电影需求时，基础主线优先于泛活动替代
2. 条件型第二活动不会破坏基础方案输出
3. 第二活动失败时会回退到主活动 + 吃饭
4. 候选排序更偏向主活动命中且结构稳定的方案
5. planner 只有在基础主线也失败时才走无可行候选出口

## 8.2 真实测试

建议覆盖以下输入：

1. `今天下午一点到六点我想和女朋友在上海市人民广场附近看电影和吃饭，如果时间够希望再安排一个活动`
2. `今天下午两点到六点半我想和女朋友在上海市吴泾宝龙广场看电影和吃饭`
3. `今天下午两点到八点我想和三个朋友在上海市吴泾宝龙广场附近先去KTV再吃饭`
4. `明天下午两点到七点我想和女朋友去人民广场看电影和吃饭，人数两人，预算中等`

重点观察：

1. 是否更容易先返回基础方案
2. 是否更少直接进入 planner 无稳定方案
3. 是否更少因为第二活动失败而整单失败
4. 是否更稳定命中主活动偏好

---

## 9. 完成定义

`PJ1.6` 完成后，应满足以下条件：

1. planner 已具备“基础主线先生成、扩展结构后尝试”的能力
2. planner 已具备“扩展失败回退主线”的降级链路
3. 明确主活动场景下，planner 方案产出率提升
4. 条件型多活动场景下，planner 更少直接失败
5. 单元测试通过
6. 至少完成一轮覆盖电影与 KTV 场景的真实测试

---

## 10. 一句话总结

`PJ1.6` 的开发重点不是让 planner 立即变成最优规划器，而是补上一层“先把主线方案稳稳做出来”的能力，让系统先更稳定地给用户返回方案。 
