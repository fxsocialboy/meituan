# Iterationver65 JudgeAgent 最终收口优化阶段 JG3 开发文档

## 1. 开发目标

JG3 的目标是：

`把一部分可执行降级结果真正打通到 confirm/mock 链路`

## 2. 主要代码落点

1. [execution-gate.ts](G:\mtluo\MTHackson\runonwindows\src\agent\execution-gate.ts)
2. [review-summary.ts](G:\mtluo\MTHackson\runonwindows\src\cli\review-summary.ts)
3. [router.ts](G:\mtluo\MTHackson\runonwindows\src\chat\router.ts)
4. [index.ts](G:\mtluo\MTHackson\runonwindows\src\cli\index.ts)

测试：

1. [execution-gate.test.ts](G:\mtluo\MTHackson\runonwindows\tests\unit\execution-gate.test.ts)
2. [chat-router.test.ts](G:\mtluo\MTHackson\runonwindows\tests\unit\chat-router.test.ts)
3. [review-summary.test.ts](G:\mtluo\MTHackson\runonwindows\tests\unit\review-summary.test.ts)

## 3. 具体开发内容

### 3.1 扩展确认门禁

在 `execution-gate.ts` 中增加一类可放行状态：

1. approved
2. confirmable degraded

继续阻断：

1. review failed
2. reference-only degraded

### 3.2 最小状态传递

若现有 plan-store / cycle 状态不足以表示 confirmable degraded，则最小补充状态字段。

要求：

1. 不新增复杂状态机
2. 只补足当前阶段需要的结果级别

### 3.3 展示文案分层

在 chat / cli 层：

1. approved：维持原表达
2. confirmable degraded：明确写“当前方案存在不足，但可以继续确认执行”
3. reference-only degraded：明确写“仅供参考，当前不可确认”

## 4. 开发边界

JG3 不做：

1. 改 judge 是否继续 replan
2. 改 judge 评分
3. 改 planner 候选生成

## 5. 测试方案

### 5.1 单测

1. execution gate 对 confirmable degraded 放行
2. execution gate 对 reference-only degraded 阻断
3. chat / cli 正确展示三类结果

### 5.2 链路验证

1. 选一个轻微问题方案，验证可确认
2. 选一个明显失败方案，验证不可确认

## 6. 收口标准

当至少一类降级方案能顺利 confirm 并进入 mock 执行时，JG3 收口。
