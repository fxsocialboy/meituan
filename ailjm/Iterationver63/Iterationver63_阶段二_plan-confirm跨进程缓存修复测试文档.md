# Iterationver63 阶段二 plan-confirm 跨进程缓存修复测试文档

## 1. 阶段目标

恢复并固化 CLI 模式下以下跨进程链路：

- `plan`
- `confirm`
- `status`
- `logs`

重点不是新增业务功能，而是保证用户先执行一次 `plan`、程序退出后，再执行新的 `confirm/status/logs` 进程时，仍然能基于同一个 `planId` 找回正确上下文。

## 2. 本阶段代码收敛

本阶段只做跨进程状态衔接修复，不改规划逻辑、不改 chat 逻辑、不改 Mock 语义。

### 2.1 修复点

在以下生命周期关键节点，将当前会话锚点持久化为 `requestId + planId`：

- `selectPlan`
- `markPlanConfirmed`
- `markBookingInProgress`
- `finalizeExecution`

对应文件：

- `src/agent/lifecycle-service.ts`

### 2.2 新增回归测试

新增真正的 CLI 跨进程集成测试：

- `tests/integration/cli-cross-process-confirm.test.ts`

测试方式：

1. 先在测试进程内写入一条已保存方案
2. 再启动新的 CLI 进程执行 `confirm`
3. 再启动新的 CLI 进程执行 `status --json`
4. 再启动新的 CLI 进程执行 `logs`
5. 验证：
   - `currentConversation.planId` 已写回 store
   - `status` 中 `selectedPlanId / confirmedPlanId / executionSummary.planId` 正确
   - `logs` 中能聚合到该 planId 的 `lifecycle.transition / execution.summary`

## 3. 自动化测试结果

### 3.1 定向跨进程测试

命令：

```powershell
npx vitest run tests/integration/cli-cross-process-confirm.test.ts
```

结果：

- 1 个测试通过

### 3.2 全量构建

命令：

```powershell
npm run build
```

结果：

- 通过

### 3.3 全量测试

命令：

```powershell
npm test
```

结果：

- 28 个测试文件通过
- 117 个测试通过

## 4. 真实 CLI 手测

### 4.1 手测命令

```powershell
npm run dev -- plan --request "今天下午两点到六点，我想和两个朋友去阜新市解放广场附近散步和吃饭"
```

从输出中提取首个 `planId` 后继续：

```powershell
npm run dev -- confirm --plan-id 7765c2e6-6874-4de5-a48e-2f5c161d5d81_friends_amap-activity-B0GKCKQ6MK_amap-restaurant-B0LAFC1402_primary
```

```powershell
npm run dev -- status --plan-id 7765c2e6-6874-4de5-a48e-2f5c161d5d81_friends_amap-activity-B0GKCKQ6MK_amap-restaurant-B0LAFC1402_primary --json
```

```powershell
npm run dev -- logs --plan-id 7765c2e6-6874-4de5-a48e-2f5c161d5d81_friends_amap-activity-B0GKCKQ6MK_amap-restaurant-B0LAFC1402_primary --limit 20
```

### 4.2 手测结果

- `confirm` 成功识别并执行了同一条 `planId`
- `status --json` 中可见：
  - `requestId = 7765c2e6-6874-4de5-a48e-2f5c161d5d81`
  - `selectedPlanId` 正确
  - `confirmedPlanId` 正确
  - `executionSummary.planId` 正确
  - `lifecycleState = attention_needed`
- `logs` 中可见该 `planId` 下的：
  - `selectPlan`
  - `markPlanConfirmed`
  - `markBookingInProgress`
  - `plan-store execution.summary`
  - `finalizeExecution`
  - `executor execution.summary`

说明：

- 当前这轮真实手测中，执行结果是 `attention_needed`，原因是该方案对应的餐厅预订与活动预订配置缺失
- 这不是本阶段要修的问题
- 本阶段只关心跨进程状态是否正确接续；该目标已达成

## 5. 结论

阶段二“plan-confirm 跨进程缓存修复”已完成。

当前版本已经满足：

- `plan` 结束后，新的 `confirm` 进程可以接住同一个 `planId`
- `confirm` 完成后，新的 `status` 进程可以读取正确执行结果
- `logs` 可以聚合到同一个 request / plan 的执行事件
- `currentConversation` 已能稳定持久化当前激活的 `planId`

## 6. 下一阶段入口

按既定计划，下一阶段进入：

- chat add-on 中文触发表达修复
