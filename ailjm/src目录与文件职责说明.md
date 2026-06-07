# `src` 目录与文件职责说明

这份文档专门回答一个问题：

**`src` 里的各个子文件夹，以及每个子文件，分别是做什么的。**

适合你在正式逐文件阅读源码前，先建立一个结构地图。

项目源码根目录：

`G:\mtluo\MTHackson\src`

---

## 1. `src` 总体分层

从职责上看，这个 `src` 可以理解为 6 层：

1. **入口与交互层**
   - `cli`
   - `chat`

2. **核心业务编排层**
   - `agent`

3. **领域模型层**
   - `domain`

4. **外部数据源适配层**
   - `providers`

5. **原子工具层**
   - `tools`

6. **配置 / 基础库 / demo**
   - `config`
   - `lib`
   - `demo`

你可以把整个系统理解成：

```text
CLI / Chat 输入
-> Agent 业务编排
-> Tools / Providers
-> Domain 模型约束
-> 本地存储、日志、输出展示
```

---

## 2. `src/agent`

这是 **核心业务编排层**，也是整个项目最重要的目录。

它负责把：

- 用户请求
- 规划逻辑
- 执行逻辑
- 生命周期状态
- 本地存储
- 日志与历史

串成一条完整链路。

### `src/agent/.gitkeep`

占位文件，没有业务逻辑。

### `src/agent/agenda-service.ts`

负责“今天有什么安排”这类 agenda 能力。

主要作用：

- 聚合本地 outing 安排
- 聚合可选外部 agenda API
- 生成今日 agenda 快照
- 给 parser/planner 提供 agenda planning context

### `src/agent/executor.ts`

负责 **确认方案后的执行阶段**。

主要作用：

- 接收 `planId`
- 执行餐厅预订、活动预订、加购、分享等动作
- 汇总动作结果为 `ExecutionSummary`
- 决定当前是否 `ready_to_go` 或 `needs_attention`

### `src/agent/history-query.ts`

负责查询历史 request / feedback / lifecycle 数据。

主要作用：

- 找“相关历史”
- 找“最近历史”
- 给 preference engine 和 parse-intent 提供历史上下文

### `src/agent/ip-geolocation-service.ts`

负责基于公网 IP 的粗定位。

主要作用：

- 在用户授权后调用 IP geolocation API
- 返回城市/区县级别的粗粒度位置
- 给 nearby/就近类请求补 location anchor

### `src/agent/lifecycle-service.ts`

负责 **生命周期状态机**。

主要作用：

- select plan
- confirm plan
- booking in progress
- track trip event
- record feedback
- 按 requestId / planId 查询状态

这是系统状态流转的核心文件。

### `src/agent/llm-client.ts`

负责统一封装 LLM 调用。

主要作用：

- 读取模型配置
- 调用 Anthropic / 兼容 API
- 为 parser 和 planning-agent 提供统一 LLM 接口

### `src/agent/log-viewer.ts`

负责读取和过滤日志。

主要作用：

- 根据 requestId / planId / component / eventType / limit 构造日志查询结果
- 给 CLI `logs` 命令使用

### `src/agent/logger.ts`

负责写日志。

主要作用：

- 统一记录 CLI、planner、provider、lifecycle 等组件事件
- 把日志写入本地 `.jsonl`

### `src/agent/plan-store.ts`

负责本地持久化存储。

主要作用：

- 存 request lifecycle aggregate
- 存 plans
- 存当前 conversation
- 存 feedback / trip events / execution summary

这个文件决定了为什么系统能跨命令维持上下文。

### `src/agent/planner.ts`

负责 **方案生成总控**。

主要作用：

- 接收 `ParsedIntent`
- 调用 planning-agent 获取候选方案
- 对草案做工程化增强
- 生成主方案/备选方案
- 打分、排序、存储

这是“规划阶段”的主文件。

### `src/agent/planning-agent.ts`

负责 **LLM + tool calling 规划代理**。

主要作用：

- 构造规划 prompt
- 暴露工具给 LLM
- 执行 tool use
- 校验和修复 LLM 返回的 JSON

这是大模型参与规划的核心文件。

### `src/agent/preference-engine.ts`

负责偏好总结与默认偏好应用。

主要作用：

- 从历史反馈提炼 preference summary
- 把历史偏好应用到当前 intent

### `src/agent/share-message.ts`

负责生成可分享给他人的简短文案。

主要作用：

- 根据当前方案拼接“搞定了，几点出发，先去哪再去哪”的分享内容

---

## 3. `src/chat`

这是 **聊天交互层**。

主要目标是：把底层 CLI / Agent 能力包装成聊天模式。

### `src/chat/router.ts`

负责对话路由。

主要作用：

- 识别 help / exit / restart
- 识别 status / agenda
- 识别“选第一个”“确认”
- 识别 trip event
- 识别 feedback
- 识别普通自然语言新需求
- 必要时处理澄清和定位授权

### `src/chat/session.ts`

负责聊天会话状态管理。

主要作用：

- 记录当前 active request / plan
- 记录上次展示的方案列表
- 记录当前 mode
- 记录 pending clarification
- 记录位置授权状态

---

## 4. `src/cli`

这是 **命令行入口层**。

### `src/cli/.gitkeep`

占位文件，没有业务逻辑。

### `src/cli/index.ts`

这是 CLI 主入口。

主要作用：

- 定义 `plan / confirm / select / status / track / feedback / logs`
- 没有参数时进入聊天模式
- 有参数时执行命令模式

如果你想看“程序怎么启动”，先看这个文件。

### `src/cli/presenters.ts`

负责展示层格式化。

主要作用：

- 把 plan 格式化成可读文本
- 把 execution summary 格式化成可读文本
- 把 lifecycle 格式化成可读文本
- 把 agenda 格式化成可读文本

它不决定业务逻辑，只决定用户最终看到什么。

---

## 5. `src/config`

这是 **配置读取层**。

### `src/config/env.ts`

负责读取环境变量和 `.env`。

主要作用：

- 读取 `ANTHROPIC_API_KEY`
- 读取 provider 配置
- 读取 agenda 配置
- 读取 IP geolocation 配置

可以把它看成整个项目的配置中心。

---

## 6. `src/demo`

这是 **演示场景目录**。

主要用来在没有实时用户输入的情况下稳定展示完整流程。

### `src/demo/run-demo.ts`

负责启动 demo。

主要作用：

- 读取预置 scenario
- 打印 plan
- 自动 confirm 主方案
- 打印 status

### `src/demo/scenarios.ts`

负责定义预置 demo 数据。

主要作用：

- 构造 family 场景
- 构造 friends 场景
- 提供固定 intent、fixed plans、selected add-ons

---

## 7. `src/domain`

这是 **领域模型和 schema 定义层**。

这些文件不负责跑业务流程，但负责定义“数据长什么样”。

### `src/domain/.gitkeep`

占位文件，没有业务逻辑。

### `src/domain/agenda.ts`

定义 agenda 相关数据结构。

主要包括：

- `AgendaItem`
- `AgendaSnapshot`
- `AgendaPlanningContext`

### `src/domain/execution.ts`

定义执行阶段数据结构。

主要包括：

- `ExecutionAction`
- `ExecutionSummary`

### `src/domain/group-profile.ts`

定义 group profile。

主要包括：

- groupType
- adults
- children
- childAges
- dietaryNotes
- socialNotes

### `src/domain/intent.ts`

定义意图解析结果。

主要包括：

- `ResolvedLocation`
- `UserRequest`
- `ParsedIntent`
- clarification 结构

这是 parser 和 planner 的核心数据模型之一。

### `src/domain/itinerary.ts`

定义规划结果数据结构。

主要包括：

- `PlanStep`
- `ActivityOption`
- `RestaurantOption`
- `PlanCandidate`

### `src/domain/lifecycle.ts`

定义生命周期数据结构。

主要包括：

- lifecycle state
- trip event
- trip feedback
- preference summary
- request lifecycle aggregate

### `src/domain/planning-agent.ts`

定义大模型输入输出约束。

主要包括：

- LLM 规划结果 schema
- parser 抽取结果 schema

---

## 8. `src/lib`

这是 **基础工具库目录**。

这些文件为上层业务提供通用能力。

### `src/lib/.gitkeep`

占位文件，没有业务逻辑。

### `src/lib/fixtures.ts`

负责读取本地 fixtures 数据。

主要作用：

- 从 JSON 文件读 mock 数据

### `src/lib/geo.ts`

负责地理相关计算。

主要作用：

- 计算经纬度距离
- 估算转场时间
- 解析坐标输入
- 判断是否像中国地点

### `src/lib/http.ts`

负责 HTTP 请求封装。

主要作用：

- GET/POST 请求
- query 拼接
- timeout 控制
- JSON 响应处理

### `src/lib/ranking.ts`

负责排序/评分相关的辅助逻辑。

它是支撑层，不是主业务入口。

---

## 9. `src/providers`

这是 **数据源适配层**。

作用是对接不同来源的地点、活动、餐厅、availability、execution config。

### `src/providers/agenda-provider.ts`

负责 agenda provider 抽象与实现选择。

主要作用：

- 读取本地或外部 agenda 数据

### `src/providers/amap-provider.ts`

负责接入高德地图 / POI。

主要作用：

- 地点解析
- 周边活动搜索
- 周边餐厅搜索
- 把高德数据转成内部数据结构

### `src/providers/composite-provider.ts`

负责组合多个 provider。

主要作用：

- 根据地点特征判断走 AMap 还是 global fallback
- 提供统一 provider 接口给上层调用

### `src/providers/global-fallback-provider.ts`

负责非 AMap 场景下的兜底 provider。

主要作用：

- 提供通用全球地点和周边能力

### `src/providers/index.ts`

是 provider 总入口。

主要作用：

- 根据配置选择当前 provider
- 给 provider 调用自动加日志

### `src/providers/mock-data.ts`

负责定义 mock 数据。

主要包括：

- mock 活动
- mock 餐厅
- mock availability
- mock execution config

### `src/providers/mock-provider.ts`

负责 mock provider 实现。

主要作用：

- 用本地数据模拟搜索、查询、availability、execution config
- 支撑 demo 和测试

### `src/providers/types.ts`

定义 provider 接口。

主要包括：

- `OutingProvider`
- `ActivityQuery`
- `RestaurantQuery`
- `LocationResolutionQuery`

---

## 10. `src/tools`

这是 **原子工具层**。

可以理解为被 planner / executor 调用的基础动作集合。

### `src/tools/.gitkeep`

占位文件，没有业务逻辑。

### `src/tools/book-activity.ts`

负责活动预订动作。

主要作用：

- 根据 `planId` 和 `activityId` 生成活动预订 execution action

### `src/tools/build-execution-action.ts`

负责统一构造 execution action。

主要作用：

- 把成功/失败、referenceId、message、blocking 等字段标准化

### `src/tools/check-availability.ts`

负责检查活动和餐厅 availability。

主要作用：

- 查询 activity availability
- 查询 restaurant availability

### `src/tools/check-fit.ts`

负责判断候选项是否适合当前 intent。

主要作用：

- 检查 activity fit
- 检查 restaurant fit

### `src/tools/check-queue.ts`

负责排队信息摘要。

主要作用：

- 根据 queue minutes 和 queueRequired 给出排队指导

### `src/tools/order-addon.ts`

负责附加项下单。

主要作用：

- 处理 cake / flowers / balloons / gift 的 mock 下单动作

### `src/tools/parse-intent.ts`

负责自然语言意图解析。

主要作用：

- 调 LLM 抽取结构化字段
- 补齐信息
- 处理澄清逻辑
- 解析 location

这是整个工具层里最核心的文件之一。

### `src/tools/reserve.ts`

负责餐厅预订动作。

主要作用：

- 根据 `planId` 和 `restaurantId` 生成餐厅预订 execution action

### `src/tools/search-activities.ts`

负责活动搜索。

主要作用：

- 把 `ParsedIntent` 转成 provider 的 `ActivityQuery`
- 返回 activity 列表

### `src/tools/search-restaurants.ts`

负责餐厅搜索。

主要作用：

- 把 `ParsedIntent` 转成 provider 的 `RestaurantQuery`
- 返回 restaurant 列表

---

## 11. 你接下来读源码时怎么用这份文档

建议这样用：

### 第一步

先只记住目录级别：

- `cli/chat`：入口和交互
- `agent`：主业务
- `domain`：数据模型
- `providers/tools`：底层能力
- `config/lib/demo`：辅助能力

### 第二步

再记住主链路关键文件：

- `src/cli/index.ts`
- `src/chat/router.ts`
- `src/tools/parse-intent.ts`
- `src/agent/planner.ts`
- `src/agent/planning-agent.ts`
- `src/agent/executor.ts`
- `src/agent/lifecycle-service.ts`
- `src/agent/plan-store.ts`

### 第三步

当你在 IDEA 里读到某个文件不明白时，就回这份文档查：

- 这个文件属于哪一层
- 这个文件在整条链路里负责什么

---

## 12. 一句话总结

`src` 里的结构本质上是：

- `cli/chat` 负责接用户输入
- `agent` 负责组织完整业务流程
- `domain` 负责定义数据结构
- `providers/tools` 负责搜索、检查、预订等底层动作
- `config/lib/demo` 负责配置、工具和演示支持

