# Iterationver65_Judge评分放宽数值调优最小优化_开发文档

## 1. 开发目标

本阶段只做 Judge 数值调优，不做 Judge 架构重构。

开发目标：

1. 降低若干过重扣分项的惩罚幅度。
2. 下调 policy 里的通过阈值和关键维度阈值。
3. 保持现有 `pass / revise / reject` 流程不变。
4. 让更多“看起来合理、结构完整、能执行”的方案通过 Judge。

## 2. 开发边界

### 2.1 本次允许修改

1. `src/agent/plan-judgement-calibration.ts`
2. `src/agent/plan-judgement-policy.ts`
3. 对应单测文件

### 2.2 本次不修改

1. `src/agent/plan-judge.ts` 的整体流程
2. `src/agent/execution-gate.ts` 的执行放行机制
3. Planner 结构规则
4. Mock 执行逻辑
5. Prompt 结构和 schema

## 3. 代码落点

### 3.1 校准层

文件：

- `src/agent/plan-judgement-calibration.ts`

职责：

1. 针对具体场景做附加扣分或加分
2. 生成 warnings / blockingIssues / plannerFeedback

本次修改重点：

1. 调整显式偏好未命中的扣分值
2. 调整关系场景的风格扣分值
3. 调整时间节奏类扣分值
4. 调整 `durationFit` 差评的影响力度

### 3.2 策略层

文件：

- `src/agent/plan-judgement-policy.ts`

职责：

1. 根据总分、关键维度、blocking issues 最终决定 `pass / revise / reject`

本次修改重点：

1. 降低 `scoreThresholds.pass`
2. 调整 `scoreThresholds.revise / reject`
3. 降低 `criticalDimensionThresholds`

## 4. 具体调参方案

以下为建议实现值，开发时按此落地。

### 4.1 显式活动偏好未命中

当前：

1. `constraint_satisfaction -20`
2. `personalization -20`

建议：

1. `constraint_satisfaction -10`
2. `personalization -8`

说明：

1. 保留其重要性
2. 但不再让“一次偏好未强命中”直接把方案打穿

### 4.2 显式餐饮偏好未命中

当前：

1. `constraint_satisfaction -15`
2. `personalization -15`

建议：

1. `constraint_satisfaction -6`
2. `personalization -6`

说明：

1. 对“火锅命中不够强”“餐厅类型不够理想”只做中度扣分
2. 不再接近硬失败

### 4.3 情侣场景餐饮过于工具型

当前：

1. `personalization -10`

建议：

1. `personalization -4`

### 4.4 家庭场景活动不够亲子

当前：

1. `personalization -12`

建议：

1. `personalization -6`

### 4.5 朋友场景风格不匹配

当前：

1. `personalization -6`

建议：

1. `personalization -3`

### 4.6 电影时长过短 / KTV 时长过短

当前：

1. 电影过短：`time_pacing -15`
2. KTV 过短：`time_pacing -15`

建议：

1. 电影过短：`time_pacing -8`
2. KTV 过短：`time_pacing -8`

说明：

只保留“真实性提醒”，不再作为重罚。

### 4.7 长时间窗结构偏薄

当前：

1. `time_pacing -10`

建议：

1. `time_pacing -5`

### 4.8 短时间窗结构过满

当前：

1. `time_pacing -10`

建议：

1. `time_pacing -6`

### 4.9 PreJudge 的 durationFit = short/long

当前：

1. `time_pacing -12`
2. 并带 `blocking: true`

建议：

1. `time_pacing -6`
2. 去掉 `blocking: true`

说明：

这类信息保留为中等 warning，不再直接推动整案失败。

### 4.10 时间窗容忍带

当前逻辑：

1. slight overrun：轻扣分
2. moderate overrun：`-12 / -12`，并自动进入 revise 倾向
3. severe overrun：强阻塞

建议：

1. `slight_overrun` 保持不变或轻微保守
2. `moderate_overrun`
   - `constraint_satisfaction -6`
   - `time_pacing -6`
   - 保留 warning
3. `severe_overrun` 保持阻塞

说明：

本阶段不改“moderate_overrun 仍会倾向 revise”的整体结构判断，但通过下调分值，让更多临界方案分数不至于被打太低。

## 5. Policy 阈值调整

文件：

- `src/agent/plan-judgement-policy.ts`

### 5.1 总分阈值

当前：

1. `pass: 72`
2. `revise: 60`
3. `reject: 45`

建议：

1. `pass: 64`
2. `revise: 52`
3. `reject: 40`

### 5.2 关键维度阈值

当前：

1. `constraint_satisfaction: 75`
2. `executability: 70`
3. `personalization: 60`
4. `time_pacing: 55`

建议：

1. `constraint_satisfaction: 65`
2. `executability: 60`
3. `personalization: 45`
4. `time_pacing: 45`

说明：

1. 真正的红线保留在 `constraint_satisfaction` 和 `executability`
2. `personalization` 和 `time_pacing` 降到“不过分差即可”

## 6. 不应被放宽的项

以下规则本阶段不放宽：

1. 室内/室外明确反向违背
2. 严重时间超窗
3. 核心活动 / 核心用餐缺失
4. 关键资源不可用

原因：

这些属于真正的不可执行问题，不应因为当前阶段目标是“放宽评分”而被一并放开。

## 7. 单测调整

需要重点更新或补强以下测试：

### 7.1 `tests/unit/plan-judgement-calibration.test.ts`

补充或调整断言：

1. 显式餐饮偏好未命中时，总分下降但不再过重
2. 情侣场景工具型餐饮扣分明显减轻
3. `durationFit short/long` 不再自动带 blocking
4. moderate overrun 的扣分幅度降低

### 7.2 `tests/unit/plan-judgement-policy.test.ts`

补充或调整断言：

1. 新 `pass/revise/reject` 阈值生效
2. 新关键维度阈值生效
3. 一些原本临界失败的中等质量 judgement 现在可以进入 `pass`

## 8. 真实测试建议

建议至少验证以下场景：

### 用例 1

`今天下午两点到六点我想和女朋友去上海市人民广场附近玩，活动为看电影和吃饭，人数两人，预算中等`

目标：

1. 原本中等方案更容易通过

### 用例 2

在上述基础上修改：

`我想吃火锅`

目标：

1. 即便火锅命中不够理想，也不应再出现极低分废案

### 用例 3

情侣 + 室内 + 美术馆/博物馆 + 一般餐饮

目标：

1. 不因“餐饮不够浪漫”被打成极低分

### 用例 4

明显硬失败样例

如：

`下午两点到三点想看电影再吃正餐`

目标：

1. 仍应保持被打回

## 9. 收口标准

本阶段完成后，满足以下条件即可收口：

1. Judge 数值调优已落地
2. 单测通过
3. 常见中等质量方案的通过率明显提升
4. 明显硬失败方案仍然被拒绝
5. 不发生 Judge 结构流程回归

