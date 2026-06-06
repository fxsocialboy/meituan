# Iterationver65 JudgeAgent 最终收口优化阶段 JG3 需求文档

## 1. 小阶段名称

`JG3：可执行降级结果的确认与展示打通`

## 2. 小阶段目标

本阶段只解决一个问题：

`有些方案虽然不完美，但已经足够执行，不该继续一刀切禁止确认`

## 3. 当前问题定义

当前用户经常遇到：

1. 系统已经展示了方案
2. 方案只有轻微问题
3. 但 confirm 时仍被拦截

这种体验对当前产品阶段不合理。

## 4. 本阶段目标效果

JG3 完成后，应做到：

1. 区分“可执行降级结果”和“仅参考失败结果”
2. 对前者允许确认
3. 对后者继续阻断
4. chat / cli 能清楚说明当前结果属于哪一类

## 5. 本阶段范围

### 5.1 纳入范围

1. execution gate 的确认门禁分层
2. review-summary 的结果解释分层
3. chat/cli 最终展示文案最小适配

### 5.2 不纳入范围

1. judge 阈值重写
2. orchestrator replan 逻辑重写
3. planner 改造

## 6. 功能需求

### 6.1 结果分层

本阶段要求把结果分为三类：

1. `approved`
2. `confirmable degraded`
3. `reference-only degraded`

### 6.2 确认门禁

1. approved -> 正常确认
2. confirmable degraded -> 允许确认
3. reference-only degraded -> 仍不可确认

### 6.3 展示解释

对 confirmable degraded，系统必须解释：

1. 方案哪里不完美
2. 为什么仍然可以执行
3. 是否建议用户继续修改需求

## 7. 验收标准

1. 至少一类降级结果可以 confirm
2. 明显失败结果仍不可 confirm
3. chat / cli 文案能区分这两者

## 8. 成功定义

当系统不再频繁出现“有方案但完全不能用”的割裂体验时，JG3 收口。
