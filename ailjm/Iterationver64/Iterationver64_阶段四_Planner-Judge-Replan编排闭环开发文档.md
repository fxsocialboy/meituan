# Iterationver64 阶段四 Planner-Judge-Replan 编排闭环开发文档
更新时间：`2026-06-04`

---

## 1. 文档目标

本文档用于给出阶段四的代码落地方案。目标不是扩张需求，而是在既有阶段一、阶段二、阶段三能力基础上，以最小必要改动完成 Planner-Judge-Replan 编排闭环接入。

对应需求来源：

1. `ailjm/Iterationver64/计划评判智能体需求文档.md`
2. `ailjm/Iterationver64/计划评判智能体技术方案.md`
3. `ailjm/Iterationver64/Iterationver64_计划评判智能体分阶段开发计划.md`
4. `ailjm/Iterationver64/Iterationver64_阶段四_Planner-Judge-Replan编排闭环需求文档.md`

---

## 2. 开发原则

### 2.1 最小改动原则

阶段四尽量通过新增编排层完成闭环，不重写已有 Planner、PreJudge、Judge 主体逻辑。

### 2.2 单一编排入口原则

Planner 与 Judge 的协同必须集中在统一编排层，不允许：

1. 在 CLI 写一套闭环
2. 在 Chat 再写一套闭环
3. 在 Planner 内部散落循环与裁决逻辑

### 2.3 职责分离原则

1. Planner 只负责生成和修正候选计划
2. PreJudge 只负责证据预检
3. Judge 只负责评审与反馈
4. Policy 只负责裁决
5. Orchestrator 只负责流程驱动与终止控制

---

## 3. 现有基础

阶段四开发前，代码侧已有基础能力如下：

1. `src/domain/plan-judgement.ts`
   提供评判结果 schema
2. `src/domain/planning-cycle.ts`
   提供规划轮次状态 schema
3. `src/agent/plan-judgement-policy.ts`
   提供本地裁决策略
4. `src/agent/plan-prejudge.ts`
   提供候选计划证据预检
5. `src/agent/plan-judge.ts`
   提供 Judge Agent 本体调用能力

当前缺失的是：

1. 编排主入口
2. Planner 与 Judge 的正式串联
3. 结构化反馈驱动的重规划循环
4. 统一的最大轮次控制

---

## 4. 阶段四目标代码结构

建议新增核心模块：

1. `src/agent/planning-orchestrator.ts`

建议最小接入修改模块：

1. `src/agent/planner.ts`
2. `src/agent/planning-agent.ts`
3. `src/chat/router.ts` 或当前主链路复用入口
4. `src/cli/index.ts` 中的 `plan` 路径接入点

说明：

1. 具体主链路接入文件以当前代码真实入口为准
2. 目标不是让所有外层都立刻大改，而是让它们复用统一 orchestrator

---

## 5. 新增模块设计

## 5.1 `src/agent/planning-orchestrator.ts`

这是阶段四的核心实现文件，建议对外提供统一入口，例如：

```ts
export async function runPlanningCycle(input: PlanningCycleInput): Promise<PlanningCycleOutput>
```

### 输入建议

```ts
type PlanningCycleInput = {
  rawUserInput: string;
  normalizedInputs: string[];
  intent: ParsedIntent;
  context?: PlanningContext;
};
```

如果现有 Planner 已有自己的输入类型，则应尽量复用，而不是再定义一套并行体系。

### 输出建议

```ts
type PlanningCycleOutput = {
  status: "approved" | "needs_replan" | "failed_after_max_rounds";
  round: number;
  candidatePlans: PlanCandidate[];
  planJudgements: PlanJudgement[];
  approvedPlanId?: string;
  bestPlanId?: string;
  judgeSummary?: string;
  plannerFeedback?: PlannerFeedback;
};
```

### 核心职责

1. 驱动 Planner 首轮生成候选计划
2. 对每个候选计划生成 PreJudge 证据
3. 调用 Judge 完成评审
4. 根据 Policy 得到本轮结论
5. 如需继续，整理反馈并再次调用 Planner
6. 达到通过或达到轮次上限后终止

---

## 6. 编排流程设计

### 6.1 首轮规划

第 1 轮流程：

1. 调用 Planner 生成候选计划
2. 校验候选计划结构完整性
3. 为每个候选计划生成 `PreJudgeEvidence`
4. 将计划、证据、意图和上下文送入 Judge

### 6.2 评审与裁决

Judge 返回后：

1. 获取每个 plan 的 `PlanJudgement`
2. 调用 `plan-judgement-policy` 做统一裁决
3. 判断是否存在 `pass` 计划
4. 判断是否需要继续重规划

### 6.3 通过路径

若当前轮存在至少一个通过方案：

1. 选出得分最高的通过方案
2. 标记 `approvedPlanId`
3. 返回 `status = approved`
4. 结束整个闭环

### 6.4 重规划路径

若当前轮没有通过方案，且轮次未超限：

1. 从当前轮最佳候选中抽取 `PlannerFeedback`
2. 将反馈注入下一轮 Planner 输入
3. 调用 Planner 重新生成候选计划
4. 重复 PreJudge -> Judge -> Policy 流程

### 6.5 超限终止路径

当 `round >= MAX_PLANNING_ROUNDS` 且仍没有通过方案时：

1. 选出 best-effort 计划
2. 返回 `status = failed_after_max_rounds`
3. 携带最后一轮 judgement 与 judgeSummary
4. 明确该结果不可视为通过方案

---

## 7. 轮次与反馈设计

## 7.1 固定轮次常量

按既有总方案落地：

```ts
const MAX_PLANNING_ROUNDS = 3;
```

建议将该常量集中定义在编排层，避免多处重复。

## 7.2 反馈注入方式

从第二轮开始，Planner 必须接收上一轮的结构化反馈。建议做法：

1. 若 Planner 已支持附加 prompt/context，则把 `PlannerFeedback` 注入其重规划输入
2. 若 Planner 还没有显式重规划输入类型，则做最小扩展，新增可选字段：

```ts
feedback?: PlannerFeedback
round?: number
```

要求：

1. `feedback.keep` 明确保留要素
2. `feedback.change` 明确需要替换部分
3. `feedback.avoid` 明确禁止再次出现的问题
4. `feedback.instructions` 用于指导 Planner 收敛

---

## 8. 现有模块改动建议

## 8.1 `src/agent/planner.ts`

建议改动收敛为：

1. 支持接收可选 `PlannerFeedback`
2. 支持识别当前是第几轮规划
3. 保持原有候选计划生成逻辑不被大改

不建议：

1. 让 Planner 自己判断是否通过
2. 把 Judge 或 Policy 逻辑塞回 Planner
3. 在 Planner 里直接写死多轮 while 循环

## 8.2 `src/agent/planning-agent.ts`

如果当前由该文件负责组织 Planner 提示词或模型输出：

1. 最小增加重规划输入承接能力
2. 把 Judge 反馈转成 Planner 可消费上下文
3. 不改已有意图解析和计划结构 schema，除非接入必需

## 8.3 主链路入口文件

无论当前真正入口在 CLI、Chat 还是 service 层，阶段四都应改为：

1. 主链路不再直接调 Planner 获取最终计划
2. 主链路统一调用 `runPlanningCycle(...)`
3. 外层只消费 orchestrator 输出结果

---

## 9. 状态与结果结构建议

虽然阶段四不强制完整持久化，但编排层内部必须明确维护最小状态：

```ts
type OrchestratorRoundState = {
  round: number;
  candidatePlanIds: string[];
  approvedPlanId?: string;
  status: "draft_generated" | "under_review" | "needs_replan" | "approved" | "failed_after_max_rounds";
  judgeSummary?: string;
};
```

用途：

1. 统一内部流程状态
2. 为阶段五执行门禁和阶段六存储扩展留接口
3. 避免后续再返工拆状态

---

## 10. 建议实现顺序

### 第一步：补齐 orchestrator I/O

1. 新增 `planning-orchestrator.ts`
2. 定义输入输出类型
3. 先能跑通“单轮 planner -> judge -> 返回结果”

### 第二步：接入 Judge 全链路

1. 接 Planner 候选计划
2. 批量生成 PreJudge evidence
3. 调 Judge 获取 judgement
4. 按 Policy 得出本轮状态

### 第三步：加入 replan 回路

1. 注入 `PlannerFeedback`
2. 支持第二轮和第三轮规划
3. 控制最大轮次

### 第四步：接入主链路

1. 把现有 `plan` 主流程改为调用 orchestrator
2. 保持外部返回结构兼容
3. 不在此阶段引入执行门禁逻辑

### 第五步：补测试

1. 单测编排层判定逻辑
2. 集成测试闭环
3. 验证不会无限循环

---

## 11. 测试方案

## 11.1 单元测试

建议新增：

1. `tests/unit/planning-orchestrator.test.ts`

至少覆盖：

1. 存在 `pass` 方案时能直接 `approved`
2. 全部未通过时能触发下一轮
3. 达到最大轮次后返回 `failed_after_max_rounds`
4. 反馈会被注入下一轮 Planner
5. 多个 `pass` 时能稳定选出最高分方案

## 11.2 集成测试

建议新增：

1. `tests/integration/planner-judge-pass.test.ts`
2. `tests/integration/planner-judge-replan.test.ts`
3. `tests/integration/planner-judge-max-rounds.test.ts`

至少验证：

1. 主链路确实经过 Judge，而非 Planner 直接出结果
2. 低分方案会被重规划
3. 第三轮后会停止

## 11.3 回归要求

阶段四开发完成后，至少需要回归：

1. 现有 `plan` 命令链路
2. 现有 Chat 规划链路
3. 现有 confirm 前的数据兼容性

说明：

1. 阶段四不做执行门禁
2. 但不能因为编排层接入而破坏已有确认流程的数据依赖

---

## 12. 风险与控制

### 风险 1：Judge 接入后主链路表现为“像没接”

原因通常是：

1. 主链路仍直接调用旧 Planner 入口
2. orchestrator 只在测试命令可用，未真正接入生产路径

控制方式：

1. 明确让主规划入口只走 orchestrator
2. 用日志或测试断言验证 Judge 一定被调用

### 风险 2：重规划回路不收敛

原因通常是：

1. feedback 太模糊
2. Planner 没真正消费 feedback
3. 没有轮次上限

控制方式：

1. 强制使用结构化反馈
2. 增加反馈注入测试
3. 固定 `MAX_PLANNING_ROUNDS = 3`

### 风险 3：阶段四过早混入阶段五职责

表现为：

1. 一起去改 confirm gate
2. 一起去改 executor 拦截
3. 一起去改大量 UI/展示

控制方式：

1. 本阶段只做编排闭环
2. 执行门禁统一留到阶段五

---

## 13. 本阶段交付物

阶段四完成后，代码交付应至少包括：

1. `src/agent/planning-orchestrator.ts`
2. Planner 最小必要扩展以支持 feedback / round
3. 主规划入口接入 orchestrator
4. `tests/unit/planning-orchestrator.test.ts`
5. 至少一组 Planner-Judge-Replan 集成测试

---

## 14. 一句话结论

阶段四的开发重点不是“再做一个智能体”，而是增加一个编排层，把现有 Planner、PreJudge、Judge 三块能力真正接成统一、可终止、可回传反馈的多智能体闭环主链路。
