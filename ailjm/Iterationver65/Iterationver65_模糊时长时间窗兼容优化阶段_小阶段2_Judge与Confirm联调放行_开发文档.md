# Iterationver65 模糊时长时间窗兼容优化阶段 小阶段2 Judge与Confirm联调放行 开发文档

## 1. 开发目标

本小阶段把小阶段1新增的 approximate duration 语义接到主链路。

目标不是放宽所有时间限制，而是只对：

- 明确带模糊词的时长预算

做有限放宽。

## 2. 代码落点

主要修改：

1. [plan-judgement-calibration.ts](G:\mtluo\MTHackson\runonwindows\src\agent\plan-judgement-calibration.ts)
2. [execution-gate.ts](G:\mtluo\MTHackson\runonwindows\src\agent\execution-gate.ts)
3. [plan-prejudge.ts](G:\mtluo\MTHackson\runonwindows\src\agent\plan-prejudge.ts)

可选最小修改：

1. [review-summary.ts](G:\mtluo\MTHackson\runonwindows\src\cli\review-summary.ts)
2. 抽取共享 helper，例如 `time-budget.ts`

测试重点：

1. [plan-judgement-calibration.test.ts](G:\mtluo\MTHackson\runonwindows\tests\unit\plan-judgement-calibration.test.ts)
2. [execution-gate.test.ts](G:\mtluo\MTHackson\runonwindows\tests\unit\execution-gate.test.ts)
3. [plan-prejudge.test.ts](G:\mtluo\MTHackson\runonwindows\tests\unit\plan-prejudge.test.ts)

## 3. 开发方案

### 3.1 提取统一时间预算解释

推荐新增统一 helper：

1. `resolveRequestedTimeBudget(intent)`

输出建议包含：

1. `mode`
2. `targetMinutes`
3. `minAcceptableMinutes`
4. `maxAcceptableMinutes`

示例：

1. strict 4小时
   - min = 240
   - max = 240

2. approximate 4小时
   - min = 180
   - max = 300

### 3.2 Judge 接入

在 `plan-judgement-calibration.ts` 中：

1. 把时间窗评估从“固定终点”扩展为“预算区间”
2. 尽量复用现有 `slight / moderate / severe` 分层
3. strict 规则保持原状

建议行为：

1. 计划总时长在 acceptable 区间内
   - 不因超过中心值而 blocking

2. 略超 `maxAcceptableMinutes`
   - warning

3. 明显超出
   - blocking

### 3.3 Confirm 接入

在 `execution-gate.ts` 中：

1. 统一使用 `resolveRequestedTimeBudget` 或同等逻辑
2. approximate 场景按区间判断
3. strict 场景按现有硬规则继续执行

### 3.4 Prejudge 最小兼容

如果 `plan-prejudge.ts` 会在前置阶段拦截方案：

1. 它也必须读取 approximate 语义
2. 避免把原本应由 judge 放行的方案提前否掉

## 4. 单测要求

至少覆盖：

1. approximate 4小时请求下，4.5小时计划不 blocking
2. approximate 4小时请求下，5小时内合理方案可通过
3. approximate 4小时请求下，6小时计划仍 blocking
4. strict 4小时请求下，旧规则不回退
5. 明确时间窗 `14:00-18:00` 场景不被错误放宽

## 5. 真实测试要求

至少两轮：

### 场景 A

`今天下午两点我想和女朋友在上海市人民广场附近看电影和吃饭，时间大约四小时`

目标：

1. plan 输出
2. judge 通过
3. confirm 可执行
4. mock 完成

### 场景 B

`今天下午两点到六点我想和女朋友在上海市人民广场附近看电影和吃饭`

目标：

1. 强约束保持
2. 若超窗明显，仍可拒绝

## 6. 收口标准

本小阶段完成后应达到：

1. 模糊时长语义已经贯通 judge / confirm
2. 常见 approximate 场景能跑通全链路
3. 强约束时间窗无回归
4. 单测和至少一轮真实测试通过
