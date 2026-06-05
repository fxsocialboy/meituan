# Iterationver65 JudgeAgent优化 小阶段J1 评分与阻塞规则校准开发文档

## 1. 开发目标

本小阶段只做一件事：

`校准 judge agent 中“评分 -> 最终拒绝”这一层的规则`

目标是减少过度拒绝，但不影响现有主链路完整性，不扩散到时间窗策略、最佳努力交付、planner 改造等后续议题。

---

## 2. 开发边界

### 2.1 允许修改的模块

本阶段主要允许修改：

1. `src/agent/plan-judge.ts`
2. `src/agent/plan-judgement-policy.ts`
3. 与二者直接对应的单测

必要时，可做非常小的兼容性调整到：

1. `src/agent/plan-judgement-calibration.ts`

但前提是：

1. 只为支撑 J1 的规则归一化
2. 不扩散到更复杂语义策略

### 2.2 不允许修改的模块

本阶段不应修改：

1. `src/agent/planner.ts`
2. `src/agent/planning-agent.ts`
3. `src/tools/parse-intent.ts`
4. `confirm / executor / presenter`
5. provider 层

---

## 3. 现状判断

从当前系统表现看，`judge agent` 目前大概率存在以下实现特征：

1. 总分、分档、blocking 之间耦合过紧
2. `rawDecision` 到 `normalizedDecision` 的归一化过于保守
3. 某些 warning 级别问题通过 policy 被提升为 reject

因此 J1 的核心开发不在于重写评分维度，而在于：

1. 调整决策映射关系
2. 调整 blocking issue 的触发权重
3. 调整弱分档方案的处理策略

---

## 4. 开发策略

## 4.1 策略一：明确三层判断

将评审结果逻辑拆成三层：

1. 分数层
   反映质量高低
2. warning 层
   反映可接受瑕疵
3. blocking 层
   反映必须阻止交付的问题

实现上要保证：

1. 分数层不能直接决定 reject
2. warning 层不能轻易提升为 reject
3. blocking 层才是强拒绝的主要依据

## 4.2 策略二：放宽 decision normalization

当前应重点检查以下归一化逻辑：

1. `rawDecision`
2. `scoreBand`
3. `shouldRetryPlanning`
4. `normalizedDecision`

J1 的调整方向是：

1. `fair / mixed / borderline` 默认不自动 reject
2. 若 `blockingIssues` 为空，则优先保留为可继续交付或可继续修正的结果
3. 若 `blockingIssues` 存在，则无论分数高低仍可 reject

## 4.3 策略三：收窄 blocking 的适用范围

J1 不改具体维度语义，但会调整“哪些东西足以 blocking”。

建议实现策略：

1. 只有核心活动、核心餐饮、核心时间主线、严重自洽性问题才应触发 blocking
2. 文案、fallback 细节、可选步骤瑕疵应优先保留为 warning

## 4.4 策略四：保持反馈不变弱

J1 放宽拒绝，并不意味着弱化 `plannerFeedback`。

要求：

1. 即使某轮不再直接 reject，也要保留高质量反馈
2. `keep / change / avoid / instructions` 仍要完整输出
3. 下一轮 planner 仍能根据反馈优化方案

---

## 5. 具体实现步骤

### 步骤一：梳理当前决策归一化路径

检查当前流程中：

1. 模型原始 decision 如何生成
2. scoreBand 如何影响 normalizedDecision
3. blocking issue 如何影响 normalizedDecision
4. shouldRetryPlanning 是否过于激进

目标是明确哪一步把“低分但可用”错误放大成了 reject。

### 步骤二：调整 policy 规则

在 `plan-judgement-policy` 中调整规则，确保：

1. 低分但无 blocking issue 不自动 reject
2. warning 数量多也不自动 reject
3. blocking issue 存在时才优先 reject

### 步骤三：调整 plan-judge 归一化逻辑

在 `plan-judge` 中修改：

1. raw decision 解释策略
2. normalized decision 的生成逻辑
3. retry planning 的触发条件

注意：

1. 不改变输出结构
2. 不改最终 store 和 confirm 状态机接口

### 步骤四：补测试

需要增加或修改以下类型测试：

1. 低分但无 blocking issue
2. 有 warning 但核心活动与用餐命中
3. 有 blocking issue 时必须 reject
4. `plannerFeedback` 在放宽规则后仍然存在且结构完整

---

## 6. 测试计划

## 6.1 单元测试

重点补充或调整：

1. `tests/unit/plan-judge.test.ts`
2. `tests/unit/plan-judgement-policy.test.ts`

建议至少覆盖：

1. `blockingIssues = []` 且 `scoreBand = fair`
   不应直接 reject
2. `warnings` 存在但主线成立
   不应直接 reject
3. 明确核心约束不成立
   必须 reject

## 6.2 回归测试

J1 完成后应至少回归：

1. `judge` 相关全部单测
2. `planner-output` / `plan-prejudge` 相关单测
3. 关键构建校验

## 6.3 真实测试

真实测试建议至少覆盖：

1. 基本可用但有瑕疵的电影+吃饭方案
2. 基本可用但 fallback 较弱的朋友聚会方案
3. 明显错误的方案

关注点：

1. 是否减少三轮全拒
2. 是否仍能挡住明显坏方案

---

## 7. 非目标说明

本阶段明确不处理以下问题：

1. 时间窗前后容忍带
2. `pass_with_warnings` 正式状态建模
3. 三轮失败后的最佳努力交付展示
4. judge JSON 截断与 repair 稳定性
5. planner 对天气、KTV、电影等选点错误

这些问题都留给后续小阶段处理。

---

## 8. 完成定义

J1 完成的定义是：

1. 评分与拒绝逻辑完成解耦
2. 低分但无 blocking 的方案不再轻易 reject
3. 有 blocking issue 的方案仍可稳定 reject
4. `judge` 单测通过
5. 真实测试中基本可用方案的拒绝率相较当前有所下降

---

## 9. 一句话总结

J1 的开发本质是：

`先把 judge 的“规则门”校准正确，让它只对真正不能交付的方案强拒绝，而不是对不够完美的方案过度否决。`

