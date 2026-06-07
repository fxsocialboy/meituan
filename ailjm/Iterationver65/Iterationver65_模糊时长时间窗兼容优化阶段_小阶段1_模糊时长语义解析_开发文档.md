# Iterationver65 模糊时长时间窗兼容优化阶段 小阶段1 模糊时长语义解析 开发文档

## 1. 开发目标

本小阶段只做解析层和数据结构层补齐，不触碰 judge / confirm 行为。

核心原则：

1. 改动面尽量小
2. 先补语义，再改联调
3. 对现有字段保持兼容

## 2. 代码落点

主要修改：

1. [intent.ts](G:\mtluo\MTHackson\runonwindows\src\domain\intent.ts)
2. [parse-intent.ts](G:\mtluo\MTHackson\runonwindows\src\tools\parse-intent.ts)

测试重点：

1. [parse-intent.test.ts](G:\mtluo\MTHackson\runonwindows\tests\unit\parse-intent.test.ts)
2. [input-gateway.test.ts](G:\mtluo\MTHackson\runonwindows\tests\unit\input-gateway.test.ts)
3. [chat-router.test.ts](G:\mtluo\MTHackson\runonwindows\tests\unit\chat-router.test.ts)

## 3. 开发方案

### 3.1 数据结构扩展

在 `intent.request` 中增加最小字段：

1. `durationConstraintMode`
   - `strict | approximate`
2. `durationToleranceHours`
   - number

默认值建议：

1. `durationConstraintMode = strict`
2. `durationToleranceHours = 0`

### 3.2 解析辅助函数

在 `parse-intent.ts` 中新增辅助函数：

1. `hasExplicitTimeWindow(rawText)`
2. `detectApproximateDuration(rawText)`
3. `resolveDurationConstraint(rawText, durationHours, hasExplicitWindow)`

职责划分：

1. `hasExplicitTimeWindow`
   - 判断是否存在 `两点到六点` 这类明确时间窗

2. `detectApproximateDuration`
   - 判断模糊词是否与时长表达共现

3. `resolveDurationConstraint`
   - 决定最终写入 strict 还是 approximate

### 3.3 判定规则

规则固定为：

1. 有明确时间窗
   - 一律按 strict 处理

2. 无明确时间窗，但有模糊时长词
   - `approximate`
   - tolerance = 1

3. 其他情况
   - `strict`

### 3.4 对旧逻辑的兼容

不修改：

1. `durationHours` 的推断主逻辑
2. clarifying missing fields 的主流程
3. chat session 中原有的时长字段合并逻辑

只在解析结果最后补充两个附加字段。

## 4. 单测要求

至少覆盖：

1. `大约四小时` -> approximate
2. `四小时左右` -> approximate
3. `玩4小时` -> strict
4. `下午两点到六点` -> strict
5. `下午两点到六点，大约四小时` -> 仍按时间窗优先

## 5. 收口标准

本小阶段完成后应达到：

1. 语义字段已稳定输出
2. 所有旧解析用例通过
3. 新增模糊时长单测通过
4. 暂不要求真实测试必须体现最终放行效果

原因：

当前只是补上游语义，judge / confirm 还未接入该语义，真实放行要在小阶段2完成。
