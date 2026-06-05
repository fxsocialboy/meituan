# Iterationver65 Judge 稳定性最小修复一 长时间卡住与无响应降级 开发文档

## 1. 开发目标

本次开发目标是：

`给 judge 上游调用补超时边界和降级出口，避免 chat/CLI 在评审阶段长时间挂起。`

这是一项稳定性修复，不是 judge 评分优化。

---

## 2. 开发边界

### 2.1 允许修改的模块

本次修复允许优先修改：

1. `src/agent/plan-judge.ts`
2. `src/agent/planning-orchestrator.ts`
3. 如有需要，`src/agent/llm-client` 相关模块
4. chat / CLI 仅做最小展示兼容
5. 对应测试文件

### 2.2 原则上不修改的模块

本次修复原则上不修改：

1. `src/agent/planner.ts`
2. `src/agent/plan-judgement-policy.ts`
3. `src/agent/executor.ts`
4. provider 数据层

---

## 3. 开发方案

### 3.1 超时控制

在 judge 上游调用处增加超时边界。

要求：

1. 超时触发后要返回可识别的错误类型或状态。
2. 不使用无限等待。
3. 优先在 judge 层或 llm-client 层集中实现，而不是到处散落。

### 3.2 超时后降级

超时后优先走现有 degraded fallback 逻辑，避免新造分支。

预期方向：

1. 如果已有足够本地证据，可做 best-effort 降级评审。
2. 若当前轮无法完整通过 judge，则由 orchestrator 进入失败或 best-effort 输出。

### 3.3 最小展示兼容

如果需要，chat / CLI 只补一句更明确的说明：

1. 当前评审超时，系统已按 best-effort 或降级方式处理。
2. 不新增复杂状态。

---

## 4. 实施步骤

1. 审查 judge 上游调用点和现有 degraded fallback 入口。
2. 加入超时控制。
3. 将超时映射进现有 unstable/degraded 分支。
4. 补单测：
   - 正常 judge 返回
   - judge 超时降级
5. 做真实测试回归。

---

## 5. 测试计划

### 5.1 单元测试

重点覆盖：

1. 上游正常返回时，逻辑保持不变。
2. 上游超时时，进入降级结果而不是挂死。
3. orchestrator 在超时后仍返回完整 planningCycle 输出。

### 5.2 真实测试

重点验证：

1. chat 不再长时间卡住。
2. CLI `plan` 不再无限挂起。
3. 边界请求在 judge 慢时也能返回 best-effort 或失败说明。

---

## 6. 完成定义

本次修复完成的标准是：

1. judge 上游调用有明确超时。
2. 超时后主链路能返回结果。
3. 正常成功链路不受影响。
4. 单元测试通过。
5. 至少完成一轮真实验证。

---

## 7. 一句话总结

本次开发的本质是：

`先把 judge 的“挂死风险”去掉，再谈后续策略优化。`
