# Iterationver64 阶段六 存储日志展示与测试补齐需求文档
更新时间：`2026-06-04`

---

## 1. 文档目标

本文档用于定义阶段六的需求边界。在不改变以下既有文档中的产品需求、功能定义和阶段划分前提下，完成多智能体规划链路的收口性补齐：

1. `ailjm/Iterationver64/计划评判智能体需求文档.md`
2. `ailjm/Iterationver64/计划评判智能体技术方案.md`
3. `ailjm/Iterationver64/Iterationver64_计划评判智能体分阶段开发计划.md`
4. 已完成的阶段一到阶段五相关需求文档与开发文档

阶段六只解决一类问题：

> 在 `Planner -> Judge -> Replan -> Execution Gate` 主链路已经落地之后，把多智能体协同过程的存储、日志、展示和测试补齐到可追踪、可回放、可回归的状态。

阶段六不是新功能扩展，而是对现有多智能体主链路做工程化补完。

---

## 2. 阶段定位

截至阶段五结束，系统已经具备以下能力：

1. `Planner Agent` 生成候选方案
2. `Judge Agent` 对候选方案做独立评审
3. `Planning Orchestrator` 控制评审与再规划轮次
4. 只有 `approvedPlanId` 才允许进入 `confirm` 和执行链路
5. CLI 与 Chat 已经能最小化体现“已评审/未通过/不可执行”的状态

但当前仍存在工程化缺口：

1. 评审结果虽然已部分落盘，但状态展示还不够集中、不够直观
2. 日志虽然已有关键事件，但事件分类还没有补齐到便于排障和回放
3. CLI/Chat 的结果展示仍偏“能看懂”，还未完全达到“能清楚感知多智能体协同过程”
4. 已有单测和集成测试覆盖了主链路的一部分，但阶段六要求的测试闭环还没有完全收口

因此，阶段六的职责非常明确：

1. 不再改变 Planner/Judge 的产品行为
2. 不再新增新的规划能力
3. 只补齐多智能体协同链路的可观测性、可持久化性和可验证性

---

## 3. 范围约束

### 3.1 本阶段必须完成

1. 补齐 planning review 相关存储字段在实际链路中的使用一致性
2. 补齐多智能体协同过程的关键日志事件
3. 补齐 CLI/Chat/状态展示对 planning cycle 和 judgement 的结果表达
4. 补齐阶段计划中要求的单元测试与集成测试
5. 确保跨进程 `plan -> confirm -> status/logs` 链路中的评审信息可稳定读取

### 3.2 本阶段明确不做

1. 不优化 Planner 的方案质量
2. 不调整活动时长建模
3. 不把“一次活动+一次吃饭”的规划结构扩展成更复杂的通用组合
4. 不新增真实执行能力
5. 不重构 Chat 交互风格
6. 不重做 store、logger 或 presenter 的整体架构

---

## 4. 当前代码现状与阶段六缺口

结合当前代码，阶段六相关基础已经部分存在：

1. `src/domain/lifecycle.ts` 已包含 `planJudgements` 和 `planningCycle`
2. `src/agent/plan-store.ts` 已支持 `savePlanningReview(...)`
3. `src/agent/logger.ts` 已包含 `execution.gate_passed`、`execution.gate_blocked`、`planning.review_saved`
4. `src/cli/index.ts` 与 `src/chat/router.ts` 已能输出基础评审状态前缀
5. 已存在部分单测与跨进程测试

阶段六仍需补齐的缺口主要在以下四类：

1. 展示层还没有把 `planningCycle.status`、`approvedPlanId`、计划评审摘要统一体现在主要输出里
2. 日志事件还没有覆盖 judge 请求、judge 响应、policy 决策、replan 触发、replan 穷尽等关键协同节点
3. 测试覆盖还没有完整对应分阶段计划中的阶段六清单
4. 已有持久化能力需要继续围绕“展示、日志、测试消费”收口，而不是停留在“字段已存下来”

---

## 5. 存储补齐需求

### FR-601

系统必须能够围绕 `requestId` 和 `planId` 稳定读取到以下规划评审事实：

1. 本轮 planning cycle 状态
2. 当前轮次 `round`
3. `approvedPlanId`
4. 已保存的 `planJudgements`
5. 可用于状态展示的 `judgeSummary`

### FR-602

跨进程场景下，CLI `plan`、CLI `confirm`、CLI `status`、Chat 状态查询必须消费同一份 planning review 持久化结果，而不是依赖内存状态。

### FR-603

如果当前请求存在 planning review 数据，生命周期展示必须能够使用这些数据；如果不存在，则必须优雅降级，而不是抛出空指针式错误或展示混乱状态。

### FR-604

阶段六不要求新增更复杂的历史版本体系，但至少要保证“最后一轮规划评审结果”能够稳定落盘、稳定读取、稳定展示。

---

## 6. 日志补齐需求

### FR-605

系统必须为多智能体协同关键节点补齐结构化日志事件，至少覆盖：

1. `judge.request`
2. `judge.response`
3. `judge.policy_applied`
4. `judge.plan_failed`
5. `judge.plan_approved`
6. `planner.replan_requested`
7. `planner.replan_exhausted`
8. 已有 `execution.gate_blocked`
9. 已有 `execution.gate_passed`
10. 已有 `planning.review_saved`

### FR-606

每条关键日志必须尽量带上可关联字段，至少包括：

1. `requestId`
2. `planId` 或候选 plan 列表
3. `round`
4. `cycleStatus`
5. `approvedPlanId`
6. 关键 decision 或 blocked reason

### FR-607

日志补齐的目标是便于排障、回放和验证多智能体协同过程，不是为了增加用户可见功能。

---

## 7. 展示补齐需求

### FR-608

CLI `plan` 输出必须能更清楚地区分以下结果：

1. 当前结果已通过评审，可确认执行
2. 当前结果是 best-effort，未通过评审，不可执行
3. 当前结果经历了几轮规划评审
4. 当前批准方案是哪一个

### FR-609

生命周期展示和状态查询必须能够体现最小必要的评审信息，至少包括：

1. `planningCycle.status`
2. `round`
3. `approvedPlanId`
4. 当前活跃方案是否为 approved plan
5. 若不可执行，给出简洁原因摘要

### FR-610

Chat 模式下，用户在以下节点应能感知多智能体协同过程已经发生：

1. 初次出方案后
2. 因评审不通过而触发重规划后
3. 选择非 approved 方案并尝试确认时
4. 查询状态时

这里的“感知”要求是最小明确表达，不要求把所有 judge 细节全部暴露给用户。

---

## 8. 测试补齐需求

### FR-611

阶段六必须补齐并通过以下类型测试：

1. judgement policy 相关单测
2. prejudge 相关单测
3. judge 相关单测
4. execution gate 相关单测
5. planner-judge-pass 集成测试
6. planner-judge-replan 集成测试
7. planner-judge-max-rounds 集成测试
8. confirm-blocked-before-approval 或等价跨进程阻断测试

### FR-612

如果其中部分测试已在前面阶段实现，阶段六要求对照既有阶段计划补齐缺失部分，而不是重复建设。

### FR-613

测试应重点验证：

1. approved plan 可以确认
2. 非 approved plan 无法确认
3. replan 会被触发且可追踪
4. max rounds 收敛后不会误执行
5. 持久化后的 planning review 可被跨进程读取
6. CLI/Chat 展示不会因 planning review 存在而回归失败

---

## 9. 非功能需求

### NFR-601 一致性

CLI、Chat、status、confirm、logs 对同一 `planId` 的评审状态理解必须一致。

### NFR-602 最小改动

阶段六应尽量在 `store`、`logger`、`presenter`、`tests` 层做补齐，避免回流改写前面阶段的核心规划逻辑。

### NFR-603 可解释性

开发和测试人员必须能从持久化数据和日志中看出：

1. 本轮是否经过 Judge
2. 是否触发 replan
3. 为什么某个方案被允许或被阻断

### NFR-604 可回归

新增补齐不能破坏既有主链路，包括：

1. CLI `plan -> confirm`
2. Chat 规划与确认
3. Mock 执行
4. 跨进程确认

---

## 10. 验收标准

### 验收 A：状态可读

对任意一次完整规划，请求级状态展示中都能读到：

1. planning cycle 状态
2. 当前轮次
3. 是否存在 approved plan
4. 当前方案是否可执行

### 验收 B：日志可追踪

从日志中可以清晰回放一次“计划 -> 评审 -> 再计划 -> 批准/失败 -> 确认阻断或放行”的关键过程。

### 验收 C：跨进程可用

同一条请求在不同 CLI 命令之间切换时，仍能读取并消费 planning review 结果，不依赖单进程内存。

### 验收 D：测试补齐

阶段六要求的单测和集成测试通过，且不破坏已有稳定测试。

### 验收 E：不扩需求

本阶段完成后，系统的新增变化只体现在存储、日志、展示和测试补齐，不引入新的业务功能扩展。

---

## 11. 一句话结论

阶段六的本质不是继续增强“怎么规划”，而是把前五阶段已经落地的多智能体协同主链路补齐成一个可持久化、可观测、可展示、可回归验证的工程化闭环。
