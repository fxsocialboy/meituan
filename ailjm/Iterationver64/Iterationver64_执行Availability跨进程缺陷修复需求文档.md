# Iterationver64 执行 Availability 跨进程缺陷修复需求文档
更新时间：`2026-06-04`

---

## 1. 文档目标

本文档用于定义一个收敛的执行侧缺陷修复需求：

**修复 `plan` 与 `confirm` 分离执行时，活动和餐厅的 availability 依赖进程内 cache，导致跨进程确认失败的问题。**

本次只修复该缺陷，不扩展为新的执行能力建设，不改变现有多智能体规划、评审、Gate 设计。

---

## 2. 问题背景

当前项目已经具备：

1. 规划阶段可生成方案并落库
2. 阶段五已引入评审结果持久化与执行 Gate
3. `confirm --plan-id` 已支持跨进程执行入口

但真实测试暴露出一个执行侧问题：

1. `plan` 命令在进程 A 中运行
2. `confirm` 命令在进程 B 中运行
3. 进程 B 中 `amap provider` 的内存 cache 为空
4. `getRestaurantAvailability()` / `getActivityAvailability()` 返回 `undefined`
5. 最终执行动作失败

用户可见表现为：

1. 餐厅预订失败，提示 `Reservation configuration or restaurant availability was missing.`
2. 活动预订失败，提示 `Activity booking configuration or availability was missing.`

---

## 3. 缺陷定义

### 3.1 缺陷本质

该问题不是“没有写餐厅预订逻辑”，也不是“没有写活动预订逻辑”，而是：

**执行可用性查询错误地依赖了规划阶段进程内的运行时 cache。**

因此它属于：

**跨进程执行一致性缺陷。**

### 3.2 缺陷范围

该问题至少影响两类执行动作：

1. 餐厅预订
2. 活动预订

其中活动预订不仅包括电影，也包括其他通过 `bookActivity(...)` 进入执行链路的活动类型。

因此本次修复不能只修餐厅，必须把同构的活动执行链路一并修复。

---

## 4. 当前成因

当前 `amap provider` 的行为是：

1. `listActivities()` / `listRestaurants()` 在规划阶段把查询结果写入 provider 内存 cache
2. `getActivityAvailability()` / `getRestaurantAvailability()` 只在 cache 命中时返回 availability
3. 新进程执行 `confirm` 时，cache 为空
4. availability 因此缺失

这意味着：

**只要执行入口和规划入口不在同一个进程内，真实执行就存在失败风险。**

---

## 5. 修复目标

本次修复目标只有一个：

**让活动与餐厅的 availability 查询在跨进程 `confirm` 场景下不再依赖规划阶段留下的进程内 cache。**

修复完成后应满足：

1. 同一个 `planId` 在新进程中执行 `confirm` 时，餐厅 availability 可正常获得
2. 同一个 `planId` 在新进程中执行 `confirm` 时，活动 availability 可正常获得
3. 不影响已有 mock provider 测试路径
4. 不影响 planner、judge、orchestrator、execution gate 的已有行为

---

## 6. 范围约束

### 6.1 本次要做

1. 修复 `amap provider` 的餐厅 availability 跨进程缺失问题
2. 修复 `amap provider` 的活动 availability 跨进程缺失问题
3. 保证 `confirm --plan-id` 在跨进程场景下可延续真实执行链路
4. 为餐厅与活动两个同构问题补充回归测试

### 6.2 本次明确不做

1. 不改多智能体规划链路
2. 不改 Judge、PreJudge、Planner 的规则
3. 不改 Execution Gate 判定逻辑
4. 不新增真实第三方预订能力
5. 不重构 provider 总体架构
6. 不改 add-on 订购链路，除非编译或测试要求

---

## 7. 需求拆解

## 7.1 需求 A：availability 查询不能仅依赖内存 cache

当 `getRestaurantAvailability(restaurantId)` 或 `getActivityAvailability(activityId)` 被调用时：

1. 即使当前 provider 进程内没有先前规划阶段留下的 cache
2. 也应当有稳定的兜底路径

兜底路径的目标不是重新设计复杂执行系统，而是保证：

**只要该 `planId` 已在 store 中落库并且目标 step 合法，执行 availability 查询不应直接因为 cache 为空而失败。**

## 7.2 需求 B：餐厅和活动两个同构问题必须同时修复

当前两条失败链路分别是：

1. `reserveRestaurant(...)`
2. `bookActivity(...)`

这两条链路的失败判定结构相同，根因也相同。

因此本次需求要求：

**不能只修餐厅，不修活动。**

否则会造成：

1. 餐厅确认恢复
2. 电影/KTV/展览等活动确认仍失败

这样的修复是不完整的。

## 7.3 需求 C：修复方案必须收敛，不能影响其他模块

本次修复必须控制在执行 provider 的 availability 获取层：

1. 尽量不改 planner 产物结构
2. 尽量不改 executor 总流程
3. 尽量不改 mock provider 行为
4. 尽量不改 plan-store 主数据结构

---

## 8. 非功能要求

### NFR-001 收敛性

修复必须聚焦一个缺陷族：

**跨进程 confirm 导致餐厅/活动 availability 丢失。**

### NFR-002 最小侵入

优先采用局部兜底，而不是重构 provider 或 execution framework。

### NFR-003 可回归

修复后必须能通过自动化测试证明：

1. 跨进程餐厅确认不再因 cache 丢失失败
2. 跨进程活动确认不再因 cache 丢失失败
3. 既有 mock 测试不被破坏

---

## 9. 验收标准

### 验收标准 A：真实跨进程 confirm 可继续执行

步骤：

1. 在进程 A 中执行 `plan`
2. 获取已审通过的 `planId`
3. 在进程 B 中执行 `confirm --plan-id`

预期：

1. 不再因为 `restaurant availability was missing` 直接失败
2. 不再因为 `activity availability was missing` 直接失败

### 验收标准 B：同构活动链路一并修复

对电影、KTV 或其他通过 `bookActivity(...)` 进入的活动，跨进程 `confirm` 的 availability 获取行为一致。

### 验收标准 C：不影响阶段五主链路

修复后以下能力仍保持正常：

1. 评审结果持久化
2. 执行 Gate 拦截
3. CLI `plan/confirm`
4. Chat 确认反馈

---

## 10. 一句话结论

本次需求不是新增执行能力，而是：

**修复执行 provider 对进程内 cache 的错误依赖，让餐厅和活动确认在跨进程场景下保持一致性。**
