# Iterationver65 JudgeAgent 最终收口优化阶段 JG1 开发文档

## 1. 开发目标

JG1 的开发目标非常单一：

`把 judge 失败链路从“慢失败”改成“快降级”`

本阶段只改 judge 的失败处理，不改评分策略，不改是否继续 replan。

## 2. 主要代码落点

JG1 主要修改：

1. [plan-judge.ts](G:\mtluo\MTHackson\runonwindows\src\agent\plan-judge.ts)

必要时最小辅助修改：

1. [logger.ts](G:\mtluo\MTHackson\runonwindows\src\agent\logger.ts)
2. [plan-judge.test.ts](G:\mtluo\MTHackson\runonwindows\tests\unit\plan-judge.test.ts)

## 3. 具体开发内容

### 3.1 收紧主失败链路

在 `plan-judge.ts` 中：

1. 明确区分：
   - 主调用失败
   - 主调用成功但 JSON 解析失败
   - repair 失败
2. 任一失败进入降级路径后，不再继续额外扩展处理
3. 确保降级 judgement 能立即返回

### 3.2 强化 degraded judgement

改造 degraded judgement 生成逻辑，使其：

1. 结构稳定
2. 字段完整
3. 对后续 orchestrator 可消费
4. 附带最小失败来源信息

建议做法：

1. 继续沿用现有 degraded judgement 结构
2. 仅补充内部 reason / source 标记
3. 不新增复杂 schema

### 3.3 补充日志信号

在 judge 失败路径中增加更清晰日志，使后续 JG2 能直接消费这些信号做 replan 判定。

本阶段只需要：

1. 保证日志足够清晰
2. 不在本阶段里消费这些日志做策略判断

## 4. 开发边界

JG1 不允许做的事：

1. 改 orchestrator 的 replan 逻辑
2. 改 execution gate
3. 改 review-summary 展示
4. 调评分阈值
5. 引入 soft-pass

这些全部留到后续阶段。

## 5. 测试方案

### 5.1 单元测试

新增或完善以下测试：

1. judge 主调用失败时返回 degraded judgement
2. judge 响应 JSON 损坏时触发 repair
3. judge repair 仍失败时返回 degraded judgement
4. degraded judgement 结果能通过 schema 校验

### 5.2 链路验证

做一轮强制 mock judge 失败的链路验证：

1. 模拟 LLM upstream failure
2. 模拟 response invalid + repair failed
3. 观察是否能快速拿到降级结果

## 6. 收口标准

当以下验证完成时，JG1 收口：

1. judge 失败路径单测通过
2. 强制失败链路验证通过
3. 日志中能明确看到失败来源与 degraded fallback
