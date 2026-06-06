# Iterationver65 PlanAgent 稳定产出优先重构阶段 开发文档

## 1. 开发目标

本阶段的开发目标是：

`在不改动 Judge Agent、Chat、Confirm、Executor、Mock、需求解析层的前提下，仅重构 Plan Agent 内核规划路径，使其更稳定地产出基础方案。`

重点不是增加 planner 能力，而是：

1. 降低 planner 决策复杂度
2. 建立稳定主线
3. 提高基础场景成功率
4. 提高下游 judge 可评审性

---

## 2. 开发原则

## 2.1 只动 Plan Agent 内部

本阶段只允许修改 planner 相关模块：

1. [planner.ts](G:\mtluo\MTHackson\runonwindows\src\agent\planner.ts)
2. [plan-structure.ts](G:\mtluo\MTHackson\runonwindows\src\agent\plan-structure.ts)
3. [planning-agent.ts](G:\mtluo\MTHackson\runonwindows\src\agent\planning-agent.ts)
4. 必要时最小调整 [activity-duration.ts](G:\mtluo\MTHackson\runonwindows\src\agent\activity-duration.ts)

不修改：

1. [plan-judge.ts](G:\mtluo\MTHackson\runonwindows\src\agent\plan-judge.ts)
2. [planning-orchestrator.ts](G:\mtluo\MTHackson\runonwindows\src\agent\planning-orchestrator.ts)
3. [chat/router.ts](G:\mtluo\MTHackson\runonwindows\src\chat\router.ts)
4. [executor.ts](G:\mtluo\MTHackson\runonwindows\src\agent\executor.ts)
5. [parse-intent.ts](G:\mtluo\MTHackson\runonwindows\src\tools\parse-intent.ts)

## 2.2 先简化，不先增强

本阶段的核心技术策略是：

1. 先减少分支
2. 先减少结构选择自由度
3. 先让 planner 更少犯错
4. 再让它在基础之上逐步增强

## 2.3 不追求一次完成“最优体验”

本阶段不是做“最丰富、最真实”的规划器，而是做“最稳定的基础规划器”。

---

## 3. 主要代码问题

## 3.1 当前 planner 的主路径过长

当前主路径是：

1. 搜候选
2. 做天气偏置
3. 做结构判断
4. 调 planning-agent 草案生成
5. 做结构对齐
6. 做时长分配
7. 做候选校验
8. 做时间窗裁剪
9. 做排序

问题在于：

1. 主线不是最先确定的
2. 丰富结构过早进入主路径
3. 基础方案和扩展方案没有明确分层

## 3.2 `plan-structure` 当前仍过于主导

当前 `selectPlanStructure(...)` 过早决定 planner 应采用哪类结构。

这会导致：

1. 一开始就走复杂分支
2. 后续很多逻辑都在为结构服务
3. 主活动和主餐反而成了被结构牵引的对象

## 3.3 `planning-agent` 仍在承担过多自由生成职责

当前 LLM 草案生成仍然有较大自由度。

即使有提示词、结构块、judge feedback，LLM 也可能：

1. 错排顺序
2. 主活动偏离
3. 结构不收敛
4. 过度丰富

本阶段应减少 LLM 的结构决定权。

---

## 4. 开发方案总览

本阶段建议分为三个小步骤，但仍属于一个完整收口阶段。

### 第一步：重建“基础主线优先”路径

目标：

1. 先确定主活动
2. 先确定主餐
3. 先输出基础主线

### 第二步：把多活动与 add-on 下放为增强层

目标：

1. 第二活动不再干扰主路径
2. 扩展失败不拖垮基础方案

### 第三步：让输出更适合 Judge

目标：

1. 输出更规则
2. 时间更收敛
3. optional 更少
4. 更容易被 judge 接受

---

## 5. 详细开发方案

## 5.1 重构 `plan-structure.ts` 的职责

### 当前问题

当前 `plan-structure.ts` 更像“全局规划模板决策器”。

### 本阶段目标

将其职责收缩为：

1. 提供一个主线建议
2. 不再强驱动复杂结构

### 建议改法

在 [plan-structure.ts](G:\mtluo\MTHackson\runonwindows\src\agent\plan-structure.ts) 中：

1. 保留现有模板枚举，避免接口层变动过大
2. 但调整 `selectPlanStructure(...)` 的输出倾向
3. 默认优先返回：
   1. `single_activity_then_meal`
   2. `long_activity_then_meal`
4. 只有在满足明确条件时才返回：
   1. `two_activities_then_meal`
   2. `activity_meal_activity`

### 收缩后的判定规则

建议收敛为：

1. 四小时及以下：
   - 默认 `single_activity_then_meal`

2. 四到六小时：
   - 电影、演出等刚性活动：默认 `single_activity_then_meal`
   - KTV、展览、商场、citywalk 等可拉伸活动：默认 `long_activity_then_meal`

3. 六小时以上且用户明确强要求多个活动：
   - 才允许 richer structure

这一步的目的，是降低结构模板的主导权。

## 5.2 在 `planner.ts` 中建立“基础主线优先”层

### 当前问题

现在 planner 仍然是先拿草案再修整。

### 本阶段目标

在 [planner.ts](G:\mtluo\MTHackson\runonwindows\src\agent\planner.ts) 中增加一个明确的前置层：

1. 先识别主活动
2. 先识别主餐
3. 先构造基础主线候选

### 建议新增能力

建议新增以下本地逻辑函数：

1. `resolvePrimaryScenario(...)`
2. `buildBaseMainlineCandidates(...)`
3. `shouldAttemptEnhancedStructure(...)`

这些函数不一定必须用这个名字，但职责必须明确：

1. 判断当前是不是“电影主线”“KTV主线”“展览主线”“泛活动主线”
2. 直接生成一组基础主线候选
3. 只有基础候选存在时，才允许 richer plan

## 5.3 将 `runPlanningAgent(...)` 的角色从“主规划器”收缩为“候选草案器”

### 当前问题

LLM 目前承担了过多结构生成职责。

### 本阶段目标

在 [planning-agent.ts](G:\mtluo\MTHackson\runonwindows\src\agent\planning-agent.ts) 中，减少 LLM 自由发挥空间，让它更像：

1. 候选确认器
2. 细节补全器
3. 标题与文案草案器

而不是完整结构决策器。

### 建议改法

1. 在 prompt 中明确强调：
   - 优先保持一个主活动 + 一个主餐
   - 不要主动加第二活动，除非明确要求
   - 显式活动偏好必须作为主线

2. 对以下场景加入更硬的提示：
   - movie
   - ktv
   - exhibition
   - walk / citywalk

3. 若有 judge feedback，也优先要求它修主线，而不是重构复杂结构

## 5.4 建立“基础主线候选永不被扩展拖垮”的机制

### 当前问题

扩展结构失败可能干扰整单。

### 本阶段目标

在 [planner.ts](G:\mtluo\MTHackson\runonwindows\src\agent\planner.ts) 中明确分离：

1. `base mainline candidates`
2. `enhanced candidates`

### 建议做法

1. 先生成基础候选集合
2. 对基础候选做 normalize / fit / timing / score
3. 只有基础候选通过后，才尝试增强
4. 增强失败时，不影响基础候选继续输出

这一步是本阶段最关键的收敛措施之一。

## 5.5 简化候选排序

### 当前问题

当前排序受太多因素影响，容易让“更丰富但不稳”的方案排到前面。

### 本阶段目标

候选排序优先看：

1. 主活动命中
2. 主餐命中
3. 主线时间稳定
4. 转场简单
5. 主线完整

### 建议改法

在 [planner.ts](G:\mtluo\MTHackson\runonwindows\src\agent\planner.ts) 中收缩排序因子：

1. 优先基础主线完整性
2. 降低 optional / richer structure 带来的排序加成
3. 让更简单、更稳的方案排在前面

## 5.6 收紧 planner 失败出口

### 当前问题

planner 仍可能在基础场景里过早返回“无稳定方案”。

### 本阶段目标

只有在基础主线都无法成立时才失败。

### 建议改法

1. 先判断是否存在主活动候选
2. 再判断是否存在合理餐厅候选
3. 再判断二者能否组成基本主线
4. 若能组成基础主线，即使 richer structure 不成立，也不失败

这一步要求 planner 的失败出口从“复杂结构失败”缩回到“基础主线失败”。

---

## 6. 建议阶段内优先支持的硬场景

本阶段建议先把以下四类场景做成强支持主线：

1. `movie + meal`
2. `ktv + meal`
3. `museum/exhibition + meal`
4. `walk/citywalk + meal`

其中优先级建议为：

1. `movie + meal`
2. `ktv + meal`
3. `exhibition + meal`
4. `citywalk + meal`

原因是：

1. 电影与 KTV 是当前用户最关心、最常测的场景
2. 也是最容易暴露 planner 是否真的回到“主线优先”的场景

---

## 7. 测试计划

## 7.1 单元测试

建议新增或重写以下测试：

1. 四小时电影 + 吃饭默认走基础主线
2. 六小时 KTV + 吃饭默认走长活动主线
3. “如果时间够再安排一个活动”不会优先触发复杂结构
4. richer structure 失败时仍保留基础主线
5. 显式主活动命中优先于泛活动替代
6. planner 不会因扩展失败直接返回无稳定方案

## 7.2 真实测试

建议覆盖：

1. `今天下午两点到六点我想和女朋友在上海市吴泾宝龙广场看电影和吃饭`
2. `今天下午两点到八点我想和三个朋友在上海市吴泾宝龙广场附近先去KTV再吃饭`
3. `今天下午一点到六点我想和女朋友在上海市人民广场附近看电影和吃饭，如果时间够希望再安排一个活动`
4. `今天下午两点到六点我和朋友在附近玩，先逛展再吃饭`

重点观察：

1. 是否更稳定产出基础方案
2. 是否更少直接失败
3. 是否更少出现主活动偏离
4. 是否更容易让 judge 继续处理

---

## 8. 完成定义

本阶段完成后，应满足以下条件：

1. Planner 已具备“先基础主线、后增强”的稳定主路径
2. 常见电影/KTV场景显著更稳定输出
3. 扩展结构失败不再显著拉高整单失败率
4. 输出给 judge 的候选更规则、更容易评审
5. 单元测试通过
6. 至少完成多轮真实测试，且基础主线场景成功率明显高于当前版本

---

## 9. 一句话总结

本阶段的开发重点不是把 Plan Agent 继续做复杂，而是把它重构成一个“主线稳定、扩展后置、先产出方案、再追求丰富度”的基础规划器，让它能稳定承接上游需求并稳定向下游 Judge 提供可评审方案。 
