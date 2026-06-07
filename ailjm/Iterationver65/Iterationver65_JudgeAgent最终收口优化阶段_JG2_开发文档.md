# Iterationver65 JudgeAgent 最终收口优化阶段 JG2 开发文档

## 1. 开发目标

JG2 的目标是：

`让 replan 只发生在值得重做的时候`

## 2. 主要代码落点

主要修改：

1. [planning-orchestrator.ts](G:\mtluo\MTHackson\runonwindows\src\agent\planning-orchestrator.ts)

必要时最小修改：

1. [plan-judge.ts](G:\mtluo\MTHackson\runonwindows\src\agent\plan-judge.ts)
2. [planning-orchestrator.test.ts](G:\mtluo\MTHackson\runonwindows\tests\unit\planning-orchestrator.test.ts)

## 3. 具体开发内容

### 3.1 给 judge 结果补最小分类

在不改大 schema 的前提下，为 degraded fallback 增加最小可判断来源：

1. `judge_llm_failed`
2. `judge_output_invalid`
3. `judge_repair_failed`
4. `planner_fixable`

只要够 orchestrator 判断是否值得 replan 即可。

### 3.2 收紧 orchestrator 的循环条件

在 `planning-orchestrator.ts` 中：

1. 将“是否继续 replan”拆成单独判断
2. 如果是 judge 自身问题导致的降级：
   - 直接结束
3. 如果是 planner 明确可修问题：
   - 继续 replan

### 3.3 不动评分逻辑

JG2 只收紧是否继续循环，不改总分阈值和 soft-pass 概念。

## 4. 开发边界

JG2 不允许做：

1. execution gate 放行逻辑
2. chat / cli 结果分层展示
3. 评分阈值重写

## 5. 测试方案

### 5.1 单测

覆盖：

1. judge_self_unstable -> stop cycle
2. planner_fixable -> continue cycle
3. max rounds 逻辑仍成立

### 5.2 链路验证

1. 制造 judge repair 失败，验证不再三轮打满
2. 制造 planner 明确可修场景，验证仍继续下一轮

## 6. 收口标准

当以下成立时，JG2 收口：

1. 无意义 replan 明显减少
2. judge 自身不稳定不再拖 planner 重跑
