# Iterationver64 执行 Availability 跨进程缺陷修复开发文档
更新时间：`2026-06-04`

---

## 1. 文档目标

本文档用于定义“执行 availability 跨进程缺陷”的最小开发方案。

目标：

**以最小改动修复 `confirm` 新进程内无法获取餐厅/活动 availability 的问题，并同步覆盖同构活动链路。**

---

## 2. 缺陷定位

当前失败链路位于：

1. [src/tools/reserve.ts](G:\mtluo\MTHackson\runonwindows\src\tools\reserve.ts)
2. [src/tools/book-activity.ts](G:\mtluo\MTHackson\runonwindows\src\tools\book-activity.ts)
3. [src/providers/amap-provider.ts](G:\mtluo\MTHackson\runonwindows\src\providers\amap-provider.ts)

问题不是工具层逻辑缺失，而是 provider 返回了 `undefined`。

当前 `amap provider` 的逻辑是：

1. `listActivities()` / `listRestaurants()` 把规划结果放入内存 cache
2. `getActivityAvailability()` / `getRestaurantAvailability()` 只看 cache 是否命中
3. 新进程 `confirm` 时 cache 天然为空

结果：

1. 餐厅 availability 丢失
2. 活动 availability 丢失
3. 触发执行失败

---

## 3. 最小修复原则

### 原则 1：只修 availability 获取，不改执行总流程

不改：

1. `executor.ts` 主流程
2. `execution-gate.ts`
3. `planning-orchestrator.ts`
4. `chat/router.ts`

### 原则 2：优先在 Amap provider 内做兜底

因为当前问题只出现在 `amap provider` 的 cache 依赖上，最小方案应优先落在 provider 层，而不是把大量补丁打到工具层或 store 层。

### 原则 3：同类问题一次修完

餐厅和活动两条链路结构相同，因此开发上必须同时修：

1. `getRestaurantAvailability(...)`
2. `getActivityAvailability(...)`

---

## 4. 开发范围

## 4.1 需要修改的代码文件

建议修改：

1. [src/providers/amap-provider.ts](G:\mtluo\MTHackson\runonwindows\src\providers\amap-provider.ts)

如实现需要轻量辅助函数，可少量修改：

2. [src/agent/plan-store.ts](G:\mtluo\MTHackson\runonwindows\src\agent\plan-store.ts) 或新增 provider 内部辅助读取逻辑

但原则上尽量避免扩散。

## 4.2 需要补充的测试文件

建议补充或扩展：

1. [tests/integration/cli-cross-process-confirm.test.ts](G:\mtluo\MTHackson\runonwindows\tests\integration\cli-cross-process-confirm.test.ts)
2. [tests/unit/executor-receipt.test.ts](G:\mtluo\MTHackson\runonwindows\tests\unit\executor-receipt.test.ts)
3. 如需要，可补充 provider 定向单测

---

## 5. 详细开发方案

## 5.1 方案核心

在 `amap provider` 中，为 activity 和 restaurant availability 查询增加“cache miss 兜底”。

兜底目标：

1. 当目标 `id` 在当前 provider cache 中命中时，保持现有行为
2. 当目标 `id` 未命中时，不直接返回 `undefined`
3. 改为根据当前系统已保存的 plan/store 信息判断该目标是否为合法已规划目标
4. 对合法已规划目标返回一个最小可执行的 mock availability

这意味着修复后的逻辑是：

`cache hit -> 走原逻辑`

`cache miss but id exists in stored plan -> 返回兜底 availability`

`cache miss and id truly unknown -> 仍返回 undefined`

这样既保证最小侵入，也避免把所有未知 id 都误判为可执行。

---

## 5.2 餐厅 availability 兜底

目标函数：

1. `getRestaurantAvailability(restaurantId)`

修复策略：

1. 先保留 `restaurantCache.has(restaurantId)` 的现有逻辑
2. 若未命中，则从 store 中查找是否存在任一已保存 plan 的 meal step 使用该 `restaurantId`
3. 若存在，则返回与当前 Amap mock 风格一致的默认 availability：
   - `available: true`
   - `queueRequired: false`
   - `referenceId: amap-${restaurantId}`
   - `queueVolatility: low`
   - `arrivalGraceMinutes: 15`
4. 若不存在，则返回 `undefined`

---

## 5.3 活动 availability 兜底

目标函数：

1. `getActivityAvailability(activityId)`

修复策略：

1. 先保留 `activityCache.has(activityId)` 的现有逻辑
2. 若未命中，则从 store 中查找是否存在任一已保存 plan 的 activity step 使用该 `activityId`
3. 若存在，则返回与当前 Amap mock 风格一致的默认 availability：
   - `available: true`
   - `queueMinutes: 0`
   - `slots: 8`
   - `holdSupported: true`
   - `holdExpiresInMinutes: 20`
4. 若不存在，则返回 `undefined`

这样可同时覆盖：

1. 电影
2. KTV
3. 展览
4. 公园/其他活动

只要这些活动进入 `bookActivity(...)` 执行链路，就不会再因跨进程 cache 丢失触发同构失败。

---

## 5.4 为什么不直接改 reserve/book tool

不建议把兜底逻辑塞进：

1. `reserve.ts`
2. `book-activity.ts`

原因：

1. 根因在 provider，不在工具层
2. 工具层应继续只消费 provider 输出
3. 把兜底放进工具层会造成 provider 语义泄漏
4. 后续如果还有其他执行入口，也会重复踩同类问题

因此 provider 层修复更收敛。

---

## 6. 明确不做的实现

本次不做：

1. 不把 Amap availability 改成真实远端查询
2. 不新增第三方预订接口
3. 不重构 cache 体系
4. 不扩展 add-on merchant 可用性逻辑
5. 不改 mock provider 的 fixture 结构
6. 不重写 executor 失败语义

---

## 7. 测试方案

## 7.1 单元测试重点

### 测试 A：跨进程餐厅确认可获得 availability

验证点：

1. 规划完成后清空进程内 cache
2. 新进程/新上下文 confirm 时
3. `reserveRestaurant(...)` 不再因为 `availability missing` 失败

### 测试 B：跨进程活动确认可获得 availability

验证点：

1. 规划完成后清空进程内 cache
2. 新进程/新上下文 confirm 时
3. `bookActivity(...)` 不再因为 `availability missing` 失败

### 测试 C：未知 id 仍应返回 undefined

验证点：

1. 对从未进入 store 的随机 id
2. `getRestaurantAvailability()` / `getActivityAvailability()` 仍保持失败语义

---

## 7.2 集成测试重点

### 集成测试 A：`plan -> confirm` 跨进程成功延续

使用 CLI 真实链路：

1. `plan --request ...`
2. 取 `approvedPlanId`
3. 单独执行 `confirm --plan-id ...`

预期：

1. gate 正常通过
2. 不再出现 availability missing

### 集成测试 B：best-effort 结果仍应被 Gate 拦截

本修复不能影响阶段五既有能力。

因此要验证：

1. `failed_after_max_rounds` 的 plan
2. 仍然被 Gate 拦截
3. 不会因为 provider 修复而绕过 Gate

---

## 8. 风险评估

风险较低，原因：

1. 改动集中在 `amap provider`
2. 只在 cache miss 时走兜底
3. cache hit 场景完全保持原状
4. Gate、Planner、Judge 不受影响

主要注意点：

1. 兜底命中条件必须足够保守，只对 store 中真实存在的 step id 生效
2. 不能把任意未知 id 都判为可用
3. 不能破坏现有 mock provider 测试

---

## 9. 交付标准

修复完成后应满足：

1. `Amap provider` 跨进程 `confirm` 不再因 activity/restaurant availability 丢失失败
2. 餐厅与活动两类同构问题均已覆盖
3. 阶段五 Gate 逻辑保持不变
4. 单测通过
5. 真实 CLI `plan -> confirm` 测试通过

---

## 10. 一句话结论

这次开发不是新增预订功能，而是：

**把 Amap 执行侧从“依赖规划进程内 cache”修正为“对已落库 plan 具备跨进程 availability 兜底能力”，并一次性覆盖餐厅和活动两个同构缺陷。**
