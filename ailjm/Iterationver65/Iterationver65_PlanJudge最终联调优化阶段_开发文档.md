# Iterationver65 PlanJudge 最终联调优化阶段 开发文档

## 1. 开发目标

在保留当前多智能体协同主链路不变的前提下，对 `planner + judge + orchestrator` 做最后一轮较大但可收敛的联调优化。

本阶段开发目标是：

1. 先收紧 planner 的时间窗与候选质量。
2. 再压缩 judge 的评审成本与误杀率。
3. 最后联调 planner 与 judge 的闭环收敛效率。

本阶段不是单点修 bug，而是一次面向真实可用性的系统性优化。

---

## 2. 开发原则

本阶段开发遵循以下原则：

1. 先解决上游候选质量，再优化下游评审压力。
2. 尽量用局部规则增强与阈值调整解决问题，避免重写整套架构。
3. 每个小阶段完成后都保持主链路可运行。
4. 每个小阶段都必须配套单测。
5. 真实测试必须覆盖短时间窗、中时间窗、长时间窗和显式偏好场景。

---

## 3. 代码落点范围

本阶段主要涉及以下代码模块：

1. [planner.ts](G:\mtluo\MTHackson\runonwindows\src\agent\planner.ts)
2. [plan-structure.ts](G:\mtluo\MTHackson\runonwindows\src\agent\plan-structure.ts)
3. [activity-duration.ts](G:\mtluo\MTHackson\runonwindows\src\agent\activity-duration.ts)
4. [planning-orchestrator.ts](G:\mtluo\MTHackson\runonwindows\src\agent\planning-orchestrator.ts)
5. [plan-judge.ts](G:\mtluo\MTHackson\runonwindows\src\agent\plan-judge.ts)
6. [plan-judgement-calibration.ts](G:\mtluo\MTHackson\runonwindows\src\agent\plan-judgement-calibration.ts)
7. [plan-judgement-policy.ts](G:\mtluo\MTHackson\runonwindows\src\agent\plan-judgement-policy.ts)
8. 必要时最小触达 [plan-prejudge.ts](G:\mtluo\MTHackson\runonwindows\src\agent\plan-prejudge.ts)
9. 必要时最小触达 chat / cli 展示层用于联调结果说明

原则上不在本阶段大改：

1. 解析层主体逻辑
2. provider 主体逻辑
3. executor / confirm 主体能力

---

## 4. 分阶段开发方案

## 4.1 小阶段 PJ1：Planner 时间窗硬约束与候选裁剪

### 4.1.1 目标

让 planner 先对时间窗负责，避免把明显不合理的候选继续推给 judge。

### 4.1.2 主要改动

#### 一：增强时间窗总量校验

在 `planner.ts` 中围绕以下数据加强校验：

1. 主线活动总时长
2. 主线餐饮总时长
3. 转场时长
4. 到店/检票/缓冲时长
5. 可选 add-on 时长

核心要求：

1. 候选方案主线结束时间超过用户时间窗较多时，直接降级或丢弃。
2. 可选步骤不得把本来可行的主线拖成不可行。

#### 二：结构收缩优先级

在候选结构装配中建立更明确的收缩顺序：

1. 先移除 add-on。
2. 再缩减非必要活动。
3. 再调整餐饮时长到合理下限。
4. 若仍不成立，再换成更短结构模板。
5. 若仍不成立，则返回无可行候选。

#### 三：候选前置裁剪

在最终候选进入 `savePlans` / `judgePlans` 前增加更强过滤：

1. 裁掉明显 severe overrun 候选。
2. 裁掉显式主偏好未命中的候选。
3. 裁掉主线不完整但只靠 add-on 凑数的候选。

### 4.1.3 预期收益

1. judge 接收到的候选更干净。
2. planner 自身失败更像“真实不可行”而不是“计划没排好”。
3. 后续评审轮次下降。

### 4.1.4 测试要求

单测重点：

1. 电影 + 正餐在短时间窗下不能再被拼成明显超窗主线。
2. KTV / 长活动在不足时间窗时会优先收缩结构。
3. add-on 被优先裁掉，不影响主线可行性。

真实测试重点：

1. `14:00-18:00 看电影+吃饭`
2. `14:00-18:30 看电影+吃饭`
3. `14:00-20:00 先KTV再吃饭`

---

## 4.2 小阶段 PJ2：Judge 性能压缩与快速校准

### 4.2.1 目标

降低 judge 单轮评审成本，减少超时、长等待和结构化不稳定。

### 4.2.2 主要改动

#### 一：压缩 judge prompt

在 `plan-judge.ts` 中做以下收缩：

1. 删除重复解释性指令。
2. 把高频显然规则转移给本地校准层。
3. 缩短 schema 示例文本。
4. 避免让模型重复解释已有 evidence。

#### 二：提高本地校准优先级

在 `plan-judgement-calibration.ts` 中强化本地规则直接修正：

1. 时间窗 fit
2. 主偏好命中
3. 室内外匹配
4. 天气与主活动适配
5. 可选步骤权重

思路是：

1. LLM 负责较高层次综合判断。
2. 本地 calibration 负责明确、稳定、低成本的规则收敛。

#### 三：控制输出负担

1. 降低 reasons / warnings 冗余长度。
2. 控制 plannerFeedback 字段长度。
3. 降低 repair 被触发概率。

### 4.2.3 预期收益

1. judge 平均耗时下降。
2. LLM 超时和输出截断概率下降。
3. 结构化结果更稳定。

### 4.2.4 测试要求

单测重点：

1. 规则证据足够时，本地校准能稳定修正 judgement。
2. prompt 压缩后结果结构仍满足 schema。
3. degraded fallback 逻辑不回退。

真实测试重点：

1. 中复杂度情侣电影+吃饭场景响应时间对比。
2. 长时间窗多活动场景 judge 是否更快结束。

---

## 4.3 小阶段 PJ3：Judge 规则与 Planner 能力重新对齐

### 4.3.1 目标

进一步降低误杀率，让 judge 更符合当前 planner 的真实能力边界。

### 4.3.2 主要改动

#### 一：调整 blocking / warning / retry 边界

在 `plan-judgement-policy.ts` 中重点梳理：

1. 哪些必须 blocking。
2. 哪些应 warning 但可 pass。
3. 哪些适合 `retry_recommended`。

建议优先级：

1. 显式主活动未命中：高优先级问题。
2. 显式主餐未命中：高优先级问题。
3. 明显超窗：高优先级问题。
4. 轻微超窗、轻微节奏偏紧：warning 或 retry。
5. 可选步骤较弱：尽量不 blocking。

#### 二：让 judge 更理解“结构收缩后的合理方案”

随着 PJ1 完成，planner 可能更多输出“主线更紧凑”的方案。

judge 需要适配：

1. 不把“少一个可选活动”误判为结构缺失。
2. 不把“为满足时间窗而收缩结构”误判为质量差。

#### 三：提高快速放行能力

对满足以下条件的方案提升通过倾向：

1. 主活动命中。
2. 主餐命中。
3. 时间基本可行。
4. 天气与关系类型无明显冲突。
5. 无 blocking issue。

### 4.3.3 预期收益

1. approved 率提升。
2. 不必要 replan 轮次下降。
3. judge 更接近“质量评审”而不是“基础纠错”。

### 4.3.4 测试要求

单测重点：

1. 显式电影/火锅命中方案不被轻易打回。
2. 主线成立但 add-on 较弱的方案不 blocking。
3. 中等时间窗下轻微偏差方案能通过或仅 warning。

真实测试重点：

1. 情侣电影+吃饭。
2. 朋友 KTV+吃饭。
3. 长时间窗“若时间够再安排一个活动”。

---

## 4.4 小阶段 PJ4：Plan-Judge 联调收口与全链路回归

### 4.4.1 目标

把 PJ1-PJ3 串起来，确保系统在真实主链路上稳定收口。

### 4.4.2 主要改动

#### 一：优化反馈吸收顺序

必要时在 `planning-orchestrator.ts` 中最小调整反馈使用方式：

1. 超窗反馈优先触发结构收缩。
2. 偏好未命中优先触发主活动/主餐替换。
3. 结构过薄/过满优先触发模板调整。

#### 二：控制无意义三轮循环

若连续两轮反馈高度同质，需考虑：

1. 更早失败。
2. 更早选择更稳模板。
3. 更早输出 best-effort 或不可行解释。

这里的目标不是减少能力，而是减少空转。

#### 三：做全链路验证与收口

重点回归：

1. Chat 会话模式。
2. CLI 规划模式。
3. confirm gate。
4. best-effort 与失败解释链路。

### 4.4.3 预期收益

1. 实际轮次更少。
2. 主链路更稳。
3. 用户更容易得到已审通过方案或快速明确失败解释。

### 4.4.4 测试要求

单测重点：

1. 同质反馈场景下 orchestrator 行为符合预期。
2. plannerFeedback 能驱动下一轮结构方向变化。

集成测试重点：

1. `plan -> judge -> replan -> approved`
2. `plan -> judge -> failed_after_max_rounds`
3. `planner no feasible candidate`
4. `best-effort 不可确认`

真实测试重点：

1. 短时间窗电影+吃饭
2. 中时间窗电影+吃饭
3. 长时间窗 KTV+吃饭
4. 长时间窗多活动偏好
5. 显式室内/室外偏好

---

## 5. 关键设计策略

## 5.1 先削减无效候选，再优化评审

这是本阶段最关键的顺序。

如果 planner 继续把明显不合理候选交给 judge，那么再怎么优化 judge，也只能在高成本下重复打回。

因此本阶段必须先做 PJ1。

## 5.2 judge 的优化重点是“少做无效劳动”

本阶段不建议继续大幅增加新评审维度，而应优先：

1. 让已存在维度更稳定。
2. 让 blocking 更谨慎。
3. 让 prompt 更短。
4. 让本地规则承担更多确定性工作。

## 5.3 联调目标是“更快收敛”，不是“更复杂”

若某项优化增加了系统复杂度，但没有明显改善：

1. 通过率
2. 平均轮次
3. 响应时延
4. 真实用户体验

则不应纳入本阶段。

---

## 6. 测试计划

## 6.1 单元测试

每个小阶段完成后，新增或更新对应单测，重点覆盖：

1. planner 时间窗裁剪
2. 活动时长装配
3. judge 本地校准
4. blocking / warning / retry 分层
5. orchestrator replan 收敛逻辑

## 6.2 集成测试

建议补充或强化以下场景：

1. 电影 + 吃饭短时间窗
2. 电影 + 吃饭中时间窗
3. KTV + 吃饭长时间窗
4. 多活动偏好
5. 坏天气 + 室外偏好
6. best-effort 与失败解释

## 6.3 真实测试

每个小阶段完成后尽量跑真实测试，重点观察：

1. 是否减少长时间卡住。
2. 是否减少 3 轮全打回。
3. 是否减少明显超窗方案。
4. 是否提升 approved 输出比例。

---

## 7. 风险控制

本阶段的主要风险有：

1. planner 变得过严，导致候选过少。
2. judge 变得过松，放过明显差方案。
3. 联调改动过多，影响现有 best-effort / confirm 逻辑。
4. 追求性能时削弱了解释质量。

控制策略如下：

1. 严格按 PJ1-PJ4 顺序推进。
2. 每阶段只解决一类主问题。
3. 每阶段完成后先单测，再真实测试。
4. 若某阶段收益不明显，优先收缩方案而不是继续加规则。

---

## 8. 完成定义

本阶段完成定义如下：

1. planner 对时间窗的约束显著加强。
2. judge 平均误杀率明显下降。
3. judge 平均评审负担与卡顿概率下降。
4. planner 与 judge 的多轮收敛效率明显提升。
5. 主链路在真实测试中达到“可稳定运行、结果更合理、用户等待更可接受”的阶段目标。

---

## 9. 一句话总结

本阶段的开发重点不是继续孤立地修 planner 或 judge，而是先把 planner 产出的候选质量收紧，再把 judge 的评审成本和误杀率压下来，最后让两者形成更健康的闭环收敛关系，使系统真正进入“完整稳定可用、性能和体验都更像产品”的状态。
