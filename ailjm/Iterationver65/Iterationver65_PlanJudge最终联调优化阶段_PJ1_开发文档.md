# Iterationver65 PlanJudge 最终联调优化阶段 PJ1 开发文档

## 1. 开发目标

`PJ1` 的开发目标是：

`在不重写 planner 架构的前提下，增强时间窗约束、结构收缩和候选裁剪，让 planner 先对主线可行性负责。`

这是一项 planner 侧收敛优化，不是 judge 优化，不是展示层优化。

---

## 2. 开发原则

PJ1 遵循以下原则：

1. 优先用局部规则增强解决问题，不推翻现有 planner 流程。
2. 优先保证主活动 + 主餐可行，再保留可选丰富度。
3. 先处理明显超窗，再处理边界轻偏差。
4. 不把 judge 规则改动混入 PJ1。

---

## 3. 主要代码落点

本阶段主要改动文件如下：

1. [planner.ts](G:\mtluo\MTHackson\runonwindows\src\agent\planner.ts)
2. [plan-structure.ts](G:\mtluo\MTHackson\runonwindows\src\agent\plan-structure.ts)
3. 必要时最小触达 [activity-duration.ts](G:\mtluo\MTHackson\runonwindows\src\agent\activity-duration.ts)

测试文件建议重点落在：

1. [planner-phase2.test.ts](G:\mtluo\MTHackson\runonwindows\tests\unit\planner-phase2.test.ts)
2. [planner-output.test.ts](G:\mtluo\MTHackson\runonwindows\tests\unit\planner-output.test.ts)
3. [plan-structure.test.ts](G:\mtluo\MTHackson\runonwindows\tests\unit\plan-structure.test.ts)
4. 必要时新增 PJ1 对应 planner 单测文件

---

## 4. 现状实现判断

从当前代码看，planner 已经具备以下基础：

1. `resolveActivityDurationMinutes()` 会根据总时长、餐饮时长、转场、队列缓冲来推算主活动时长。
2. `allocateActivityDurations()` 已支持多活动结构的时长分配。
3. `selectPlanStructure()` 已支持单活动、长活动、双活动、餐后活动等模板。
4. `alignPlanToStructure()` 和候选验证链路已存在。
5. `validateDraftPlanCandidates()` 已做部分候选合法性检查。

但当前缺口在于：

1. 总窗约束更多是在“尽量装配”而不是“强约束筛除”。
2. 可选 add-on 仍可能在末尾把主线拖出时间窗。
3. 双活动结构与长活动结构的退化顺序还不够明确。
4. 显式主活动偏好未命中的候选前置裁剪仍不够强。

---

## 5. 开发方案

## 5.1 步骤一：建立统一的主线时间窗校验函数

在 `planner.ts` 中新增或抽取统一的主线时间窗评估逻辑。

建议能力：

1. 输入：
   1. intent
   2. steps
   3. 是否包含 optional / add_on
2. 输出：
   1. 主线开始时间
   2. 主线结束时间
   3. 用户目标结束时间
   4. 是否超窗
   5. 超窗分钟数
   6. 是否仅因 optional/add_on 导致超窗

目标：

1. 让所有模板和所有候选都通过统一口径判断。
2. 为后续收缩逻辑提供稳定依据。

## 5.2 步骤二：把 optional / add_on 从主线可行性里剥离

当前 planner 已能识别 `add_on`，但 PJ1 要进一步强化：

1. 主线可行性判断先只看：
   1. activity
   2. meal
   3. transit
2. add_on 单独计算，不得反向拖垮主线。
3. 若 add_on 导致超窗，则直接去掉 add_on 重算，不进入最终候选。

实现重点：

1. 在计划装配后但候选落地前做一次“去 add_on 再验证”。
2. 如果去掉 add_on 后主线可行，则保留无 add_on 版本作为有效候选。

## 5.3 步骤三：增强多活动模板的退化逻辑

在 `planner.ts` 与必要时 `plan-structure.ts` 中补充规则：

### 对 `two_activities_then_meal`

若超窗，则按顺序处理：

1. 先尝试压缩可伸缩活动到最小时长。
2. 若仍超窗，则去掉第二活动。
3. 若去掉第二活动后可行，则退化为 `single_activity_then_meal` 或 `long_activity_then_meal` 语义等价结果。
4. 若仍不可行，则候选无效。

### 对 `activity_meal_activity`

若超窗，则按顺序处理：

1. 先压缩第二活动。
2. 再考虑直接移除饭后活动。
3. 若主线恢复可行，则保留退化版本。

### 对 `long_activity_then_meal`

若超窗，则按顺序处理：

1. 先压缩主活动到合理下限。
2. 再压缩用餐到合理下限。
3. 若仍不可行，则候选无效。

## 5.4 步骤四：增强显式主偏好前置裁剪

复用现有结构化意图中的：

1. `intent.request.activityCategories`
2. 顺序偏好相关文本

在候选验证阶段增加更强过滤：

1. 如果用户明确要 `movie`，而候选主活动不是电影相关，则降低优先级或直接判无效。
2. 如果用户明确要 `ktv`，而候选主活动不是 KTV，则降低优先级或直接判无效。
3. 对“先 KTV 再吃饭”“先看电影再吃饭”这类顺序型要求，至少保证主活动命中，不要求本阶段做特别复杂的完整顺序语义建模。

收敛要求：

1. 只做已有结构化偏好结果的严格消费。
2. 不在 PJ1 新建复杂语义解析模块。

## 5.5 步骤五：候选过滤输出更强约束

在最终 `.filter((plan) => plan.valid)` 前，增强候选有效性判定。

建议新增无效原因类别：

1. `time_window_mainline_overrun`
2. `optional_step_pushes_plan_over_window`
3. `explicit_primary_activity_preference_missed`
4. `structure_cannot_fit_time_window`

目的：

1. 让 planner 更可解释。
2. 让后续真实测试更容易定位失败原因。

---

## 6. 代码改动收敛建议

为了避免 PJ1 扩散，建议按以下边界控制：

### 6.1 `planner.ts` 为主战场

绝大多数逻辑尽量收敛在 `planner.ts`：

1. 主线时间窗评估
2. optional/add_on 剥离
3. 结构退化
4. 候选过滤

### 6.2 `plan-structure.ts` 只做最小调节

仅在以下情况触达：

1. 某些模板选择条件显然与 PJ1 收缩目标冲突
2. 需要更保守地选择模板

否则不大改。

### 6.3 `activity-duration.ts` 原则上不改

除非在真实测试中发现某一类活动时长画像明显不适合作为 PJ1 约束前提，否则不在本阶段修改时长基础画像。

---

## 7. 单元测试方案

## 7.1 推荐新增/补强测试场景

### 场景一：电影 + 正餐短时间窗

输入：

1. 14:00 开始
2. 4 小时
3. 主活动 movie
4. 正餐

断言：

1. 不输出明显结束于 18:30 之后很多的主线方案
2. 若有 add_on，必须被裁掉或不进入最终候选

### 场景二：KTV 长活动时间不足

输入：

1. 14:00 开始
2. 3.5 或 4 小时
3. 主活动 ktv
4. 吃饭

断言：

1. KTV 时长优先压缩到合理下限
2. 若仍不可行，退化或失败，而不是硬塞附加活动

### 场景三：双活动结构超窗退化

输入：

1. 用户偏好多活动
2. 时间窗中等偏短

断言：

1. 原始双活动结构若超窗，会退化为单活动结构
2. 而不是继续保留超窗版本

### 场景四：显式主偏好未命中候选被过滤

输入：

1. 用户显式说看电影

断言：

1. 商场闲逛主活动候选不会优先保留
2. 命中电影的候选优先保留

---

## 8. 真实测试方案

建议在 PJ1 完成后至少跑以下真实测试：

### 用例一

`今天下午两点到六点我想和女朋友去上海市吴泾宝龙广场看电影和吃饭`

观察点：

1. planner 是否还会生成明显超过 18:00 很多的主线

### 用例二

`今天下午两点到六点半我想和女朋友去上海市吴泾宝龙广场看电影和吃饭`

观察点：

1. 电影 + 正餐是否更容易形成可行主线

### 用例三

`今天下午两点到八点我想和三个朋友在上海市吴泾宝龙广场先去KTV再吃饭`

观察点：

1. KTV 是否作为主活动被合理保留
2. 是否不会因为附加活动乱塞导致超窗

### 用例四

`今天下午一点到六点我想和女朋友在上海市人民广场附近看电影和吃饭，如果时间够希望再安排一个活动`

观察点：

1. “如果时间够”是否真正变成可裁掉的 optional 结构
2. 主线是否先成立

---

## 9. 风险控制

PJ1 需要特别注意以下风险：

### 风险一：过滤过强导致候选数骤减

控制方式：

1. 先只强拦截明显超窗候选
2. 对边界轻偏差先保留给后续 judge 处理

### 风险二：结构退化后方案过薄

控制方式：

1. 优先退化到更稳模板，而不是直接失败
2. 只在确实不可行时才返回无可行候选

### 风险三：显式偏好过滤伤及泛需求

控制方式：

1. 只对明确的结构化主活动偏好做强过滤
2. 对泛需求仍保持一定候选弹性

---

## 10. 完成定义

PJ1 完成的定义如下：

1. planner 已具备统一的主线时间窗校验。
2. optional / add_on 不再频繁把主线拖出总窗。
3. 双活动或饭后活动结构在超窗时会优先退化。
4. 显式主活动偏好未命中的候选过滤更严格。
5. 对应单测通过。
6. 至少一轮真实测试中，明显超窗主线问题得到实际改善。

---

## 11. 一句话总结

PJ1 的开发重点是：不再让 planner 把“明显超窗、结构不收敛、主偏好不命中”的低质量候选继续交给 judge，而是先在 planner 侧把这些问题收紧掉。
