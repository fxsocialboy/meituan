# Model README

## 核心概念清单
首轮已确认的核心概念：
- **ParsedIntent / UserRequest**：结构化后的用户出游请求
- **ResolvedLocation**：用于 nearby 搜索的地点锚点
- **PlanCandidate / PlanStep**：候选方案与步骤编排
- **PlanningCycleRecord**：规划评审循环的轮次与结果
- **PlanJudgement**：judge 对方案的评审结果（首轮仅记录入口）
- **RequestLifecycleAggregate**：请求级生命周期聚合对象
- **ExecutionSummary / ExecutionAction**：确认后执行动作与结果汇总
- **AgendaSnapshot / AgendaItem**：今日 agenda 视图

## 核心实体 / 状态 / 聚合关系
### 1. Intent 侧
- 定义位置：`src/domain/intent.ts`
- 关键对象：
  - `UserRequest`
  - `ParsedIntent`
  - `ResolvedLocation`
- 关注点：
  - location / startTime / duration / budget / weather / mobility / meal/activity preferences
  - `ParsedIntent` 组合了 request、groupProfile、keywords、optionalAddOns、clarification

### 2. Plan 侧
- 定义位置：`src/domain/itinerary.ts`
- 关键对象：
  - `PlanCandidate`
  - `PlanStep`
  - `ActivityOption`
  - `RestaurantOption`
- 关注点：
  - 每个 plan 至少由 activity + meal 主步骤组成
  - step 带有时间、依赖、执行策略、失败影响等属性
  - provider 返回 activity / restaurant option 作为规划输入

### 3. Planning Cycle 侧
- 定义位置：`src/domain/planning-cycle.ts`
- 关键对象：`PlanningCycleRecord`
- 关注点：
  - round
  - status（draft / review / approved / needs_replan / failed_after_max_rounds）
  - approvedPlanId / candidatePlanIds / judgeSummary

### 4. Lifecycle 侧
- 定义位置：`src/domain/lifecycle.ts`
- 关键对象：`RequestLifecycleAggregate`
- 这是当前仓库最关键的聚合根之一，持有：
  - intent
  - plans
  - planJudgements
  - planningCycle
  - selectedPlanId / confirmedPlanId
  - executionSummary
  - tripEvents
  - feedback
  - preferenceSnapshot

### 5. Execution 侧
- 定义位置：`src/domain/execution.ts`
- 关键对象：
  - `ExecutionAction`
  - `ExecutionSummary`
- 关注点：
  - actionType（reserve/book/addon/share/queue 等）
  - status（pending/succeeded/failed/skipped）
  - executionStatus（ready_to_go / partially_ready / needs_attention / failed）

### 6. Agenda 侧
- 定义位置：`src/domain/agenda.ts`
- 关键对象：
  - `AgendaItem`
  - `AgendaSnapshot`
  - `AgendaPlanningContext`
- 关注点：
  - local outing agenda
  - optional external calendar items
  - busy windows / availability context

## Source of truth 指引
如果你要确认某个概念的真实结构，优先顺序如下：
1. `src/domain/*.ts` 中对应 schema
2. 使用该 schema 的 `src/agent/*.ts` 服务逻辑
3. CLI / chat / presenter 中的消费方式
4. README / tests / fixtures（仅作辅助）

## 建议的模型阅读顺序
1. `src/domain/intent.ts`
2. `src/domain/itinerary.ts`
3. `src/domain/lifecycle.ts`
4. `src/domain/planning-cycle.ts`
5. `src/domain/execution.ts`
6. `src/domain/agenda.ts`

## 已覆盖清单
- Intent / Request / Location
- PlanCandidate / PlanStep
- RequestLifecycleAggregate
- PlanningCycleRecord
- ExecutionSummary
- AgendaSnapshot

## 未覆盖清单
- `group-profile.ts` 细粒度说明
- `plan-judgement.ts` / `plan-prejudge.ts` 模型细节
- `planning-agent.ts` 的结果 schema 补充说明
- preferenceSnapshot 的生成规则细节
