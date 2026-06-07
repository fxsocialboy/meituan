# Workflows README

## 默认开发 / 查询 / 变更流程入口
### 看规划主链路
1. `src/cli/index.ts` 或 `src/chat/router.ts`
2. `src/agent/input-gateway.ts`
3. `src/agent/planning-orchestrator.ts`
4. `src/agent/planner.ts`
5. `src/agent/planning-agent.ts`
6. `src/agent/plan-store.ts`

### 看确认与执行主链路
1. `src/cli/index.ts` / `src/chat/router.ts`
2. `src/agent/executor.ts`
3. `src/agent/lifecycle-service.ts`
4. `src/agent/plan-store.ts`
5. `src/domain/execution.ts`

### 看 agenda 查询
1. `src/chat/router.ts`
2. `src/agent/agenda-service.ts`
3. `src/providers/agenda-provider.ts`
4. `src/domain/agenda.ts`

## 关键 flow 候选
### Flow 1：自然语言请求 -> 候选方案
```text
CLI plan / chat input
  -> analyzePlanningInput
  -> ParsedIntent ready?
  -> runPlanningCycle
  -> generatePlans
  -> buildPreJudgeEvidenceBatch
  -> judgePlans
  -> approved / replan / failed_after_max_rounds
  -> save plans + planning review
```

### Flow 2：附近请求缺地点 -> 授权粗定位 -> 回到规划
```text
chat input
  -> analyzePlanningInput detects missing location
  -> ask for consent
  -> getAuthorizedCoarseLocation
  -> re-run analyzePlanningInput
  -> continue planning
```

### Flow 3：选择 / 确认方案 -> 执行 summary
```text
selectPlan
  -> markPlanConfirmed
  -> markBookingInProgress
  -> reserve / waitlist / hold / book / addon / share
  -> summarizeExecution
  -> saveExecution
  -> finalizeExecution
```

### Flow 4：行程跟踪与反馈
```text
trackTripEvent
  -> derive lifecycle state
  -> append trip event
  -> update aggregate

recordFeedback
  -> normalize signals
  -> save feedback
  -> build preference snapshot
  -> move aggregate to evaluated
```

### Flow 5：今日 agenda 查询
```text
getTodayAgenda
  -> read local lifecycle aggregates
  -> convert active outing to agenda items
  -> optional external agenda provider
  -> merge snapshot
  -> present in chat
```

## 已覆盖清单
- 规划主流程
- 确认/执行主流程
- trip event / feedback 流程
- agenda 聚合流程
- 粗定位补锚点流程

## 未覆盖清单
- judge / replan 的细节规则
- weather bias / preference defaults / ranking 的逐层影响图
- tools 层（search/check/reserve）内部调用顺序
- demo 运行路径
