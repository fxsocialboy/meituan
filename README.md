# outing-plan-exec

一个本地的短时出游规划与执行 Demo。

它把一句自然语言需求转换成可执行的本地出游方案，并支持后续的选择、确认、状态查询、行程跟踪、反馈记录，以及对话式交互。

当前仓库包含两种使用方式：
- **命令行模式**：适合精确执行 `plan / confirm / status / logs` 等命令
- **对话模式**：直接聊天式输入需求、选方案、确认方案、记录进度和反馈

另外，对话模式现在支持一个独立的 **agenda 查询能力**：当用户输入“我今天有什么安排”“今天有什么安排”这类句子时，系统会优先读取本地已保存的 outing 安排；若配置了外部 agenda API，则会合并外部日程并清楚标注来源。

当用户发起“附近 / 就近”类请求但没有提供地点时，对话模式还可以在用户明确授权后调用公网 IP 粗定位，拿到城市/区县级位置作为临时搜索锚点。这个能力只用于附近推荐起步，不是精确 GPS，后续用户手动输入地点会立即覆盖它。

## 当前能力

- 自然语言解析为结构化 outing intent
- 基于 LLM 生成候选方案，并结合本地规则与 mock provider 做可执行增强
- 支持方案选择、确认执行、状态查询、行程事件记录、反馈记录
- 支持事件日志查询
- 内置两条可复现 Demo：`family` / `friends`
- 支持聊天式交互：例如“选第一个”“确认，带 cake”“状态怎么样”“我们到了”“这次 4 分”

## 项目结构

```text
src/
  agent/      规划、执行、生命周期、状态存储、日志
  chat/       对话式交互路由与会话状态
  cli/        CLI 入口与文本展示
  config/     环境变量读取
  demo/       预置 demo 场景
  domain/     Zod schema 与领域类型
  providers/  mock provider 与数据
  tools/      intent 解析、检查、预订等工具
tests/
  unit/       单元测试
  integration/ 集成测试
```

## 环境要求

- Node.js
- npm
- 如需使用 `plan` 命令，需要可用的 LLM API Key；当前同时支持 Anthropic 原生接口与 OpenAI 兼容接口

## 安装

```bash
npm install
```

## 环境变量

程序会从仓库根目录的 `.env` 读取配置。

可以参考 `.env.example`：

```bash
LLM_PROVIDER=openai
LLM_API_KEY=
LLM_MODEL=gpt-5.4
LLM_BASE_URL=https://api.yuboar.com
```

实际支持的变量如下：

- `LLM_PROVIDER`：可选，`openai` 或 `anthropic`；未显式指定时会按模型名与 Key 自动推断
- `LLM_API_KEY`：通用 API Key；走 OpenAI 兼容网关时推荐使用
- `LLM_MODEL`：通用模型名；默认 `gpt-5.4`
- `LLM_BASE_URL`：通用网关地址；例如 `https://api.yuboar.com`
- `OPENAI_API_KEY` / `OPENAI_MODEL` / `OPENAI_BASE_URL`：OpenAI 兼容接口专用变量
- `ANTHROPIC_API_KEY` / `ANTHROPIC_MODEL` / `ANTHROPIC_BASE_URL`：Anthropic 原生接口专用变量；默认模型 `claude-sonnet-4-6`
- `OUTING_PROVIDER`：地点与周边检索 provider，默认测试环境 `mock`，平时推荐 `composite`
- `AMAP_API_KEY`：高德 API Key；中国地区真实检索建议配置
- `AGENDA_PROVIDER`：agenda 数据源，默认 `local-only`，可选 `external-api`
- `AGENDA_API_URL`：外部 agenda API 地址；仅在 `AGENDA_PROVIDER=external-api` 时生效
- `AGENDA_API_TOKEN`：外部 agenda API 的 Bearer Token，可选
- `AGENDA_API_TIMEOUT_MS`：外部 agenda API 超时，默认 5000ms
- `IP_GEOLOCATION_ENABLED`：是否启用公网 IP 粗定位，默认启用
- `IP_GEOLOCATION_PROVIDER`：粗定位 provider 名称，仅用于标记来源
- `IP_GEOLOCATION_API_URL`：公网 IP 粗定位 API 地址；只有用户授权后才会调用
- `IP_GEOLOCATION_API_KEY`：公网 IP 粗定位 API Key，可选
- `IP_GEOLOCATION_TIMEOUT_MS`：粗定位请求超时，默认 3000ms
- `IP_GEOLOCATION_DEFAULT_RADIUS_KM`：粗定位默认搜索半径，默认 8km
- `IP_GEOLOCATION_MIN_CONFIDENCE`：粗定位写入 intent 时的保守置信度，默认 0.55

示例：

```bash
LLM_PROVIDER=openai
LLM_API_KEY=your_key_here
LLM_MODEL=gpt-5.4
LLM_BASE_URL=https://api.yuboar.com
```

## 常用脚本

```bash
npm run dev
npm run build
npm test
npm run demo:family
npm run demo:friends
```

说明：

- `npm run dev`：不带参数时进入对话模式
- `npm run build`：执行 TypeScript 编译
- `npm test`：运行 Vitest 测试
- `npm run demo:family`：运行家庭场景 demo
- `npm run demo:friends`：运行朋友场景 demo

## 使用方式一：对话模式

直接启动：

```bash
npm run dev
```

进入后可以直接输入自然语言，例如：

```text
今天下午想和老婆孩子出去玩几个小时，别太远，室内一点
```

常见交互：

- `选第一个`
- `选备选`
- `确认`
- `确认，带 cake flowers`
- `状态怎么样`
- `我今天有什么安排`
- `今天日程`
- `我们出发了`
- `我们到了`
- `开始活动`
- `开始吃饭`
- `完成了`
- `这次 4 分，餐厅不错但排队有点久`
- `restart`
- `exit`

适合快速演示完整链路，或者连续操作同一个 request。

## 使用方式二：命令行模式

命令格式：

```bash
npm run dev -- <command> [options]
```

### 1. 生成方案

```bash
npm run dev -- plan --request "今天下午想和老婆孩子出去玩几个小时，别太远，室内一点"
```

输出内容包括：
- `requestId`
- 推荐方案与备选方案
- 每个方案的 `planId`
- 行程安排
- 适配亮点
- 确认后的执行预览
- 出发前检查项

如需 JSON：

```bash
npm run dev -- plan --request "今天下午想和老婆孩子出去玩几个小时，别太远，室内一点" --json
```

### 2. 确认方案

```bash
npm run dev -- confirm --plan-id <planId>
```

可选附加项：

```bash
npm run dev -- confirm --plan-id <planId> --addon cake flowers
```

支持的 add-on 目前为：
- `cake`
- `flowers`
- `balloons`
- `gift`

如需 JSON：

```bash
npm run dev -- confirm --plan-id <planId> --json
```

### 3. 选择方案

```bash
npm run dev -- select --plan-id <planId>
```

### 4. 查询状态

按 request 查询：

```bash
npm run dev -- status --request-id <requestId>
```

按 plan 查询：

```bash
npm run dev -- status --plan-id <planId>
```

如需 JSON：

```bash
npm run dev -- status --request-id <requestId> --json
```

### 5. 记录行程事件

```bash
npm run dev -- track --request-id <requestId> --event departed --note "left home"
```

当前支持的事件：
- `departed`
- `arrived`
- `activity_started`
- `meal_started`
- `completed`
- `cancelled`
- `issue_reported`

可选参数：
- `--step-id <stepId>`
- `--note <note>`

### 6. 记录反馈

```bash
npm run dev -- feedback \
  --request-id <requestId> \
  --plan-id <planId> \
  --rating 5 \
  --would-reuse true \
  --liked quiet_dinner,pottery \
  --budget-fit good \
  --pacing-fit good \
  --weather-fit good \
  --mobility-fit good \
  --note "great outing"
```

支持的附加字段：
- `--liked <values...>`
- `--disliked <values...>`
- `--signal <values...>`
- `--budget-fit <under|good|over>`
- `--pacing-fit <too_short|good|too_long>`
- `--weather-fit <good|bad>`
- `--mobility-fit <good|bad>`

### 7. 查看日志

```bash
npm run dev -- logs --request-id <requestId>
```

也可以按条件过滤：

```bash
npm run dev -- logs --component planner --limit 20
```

支持的过滤参数：
- `--request-id <requestId>`
- `--plan-id <planId>`
- `--event-type <eventType>`
- `--component <component>`
- `--limit <limit>`

## Demo

### 家庭场景

```bash
npm run demo:family
```

### 朋友场景

```bash
npm run demo:friends
```

这两个命令会：
1. 加载预置场景
2. 输出方案展示
3. 自动确认主方案
4. 输出最终状态

Demo 入口位于：`src/demo/run-demo.ts`

## 推荐体验流程

### 方式一：直接跑 Demo

```bash
npm run demo:family
```

或：

```bash
npm run demo:friends
```

### 方式二：手动走完整链路

```bash
npm run dev -- plan --request "今天下午和 4 个朋友出去玩 4-5 小时，别太远，先看展再吃饭，别排太久"
npm run dev -- confirm --plan-id <planId>
npm run dev -- status --request-id <requestId>
```

## 数据存储与日志

本项目会把运行状态写入仓库内的本地文件，便于后续继续操作同一个 request。

默认路径在：

- `.claude/tmp/outing-plan-store*.json`
- `.claude/tmp/outing-agent-events*.jsonl`

其中：
- `outing-plan-store*.json`：保存 request、plan、生命周期、反馈等状态
- `outing-agent-events*.jsonl`：保存 CLI、provider、生命周期等事件日志

## 测试

运行全部测试：

```bash
npm test
```

当前测试覆盖了多个核心模块，包括：
- CLI 入口与展示层
- chat router / session
- planner / planning-agent
- parse-intent
- lifecycle-service
- logger / log-viewer
- mock provider
- demo scenarios
- integration/cli-plan-llm

## 架构说明

一次典型链路如下：

```text
自然语言请求
  -> parse-intent
  -> planner / planning-agent 生成并增强方案
  -> plan-store 持久化 request 与 plans
  -> select / confirm 驱动执行
  -> lifecycle-service 更新状态
  -> status / track / feedback / logs 持续读写生命周期信息
```

主要职责分层：

- `src/tools/parse-intent.ts`：把自然语言解析为结构化 intent
- `src/agent/planner.ts`：生成、增强并排序方案
- `src/agent/executor.ts`：执行确认后的关键动作
- `src/agent/lifecycle-service.ts`：维护 request 生命周期
- `src/agent/agenda-service.ts`：聚合“今天安排”，合并本地 outing 与可选外部日程
- `src/providers/agenda-provider.ts`：外部 agenda provider 抽象与 API 接入
- `src/agent/plan-store.ts`：本地状态持久化
- `src/chat/router.ts`：处理对话式输入
- `src/cli/presenters.ts`：将结构化结果转成可读文本

## 当前限制

这是一个本地 Demo，不是生产系统。当前限制包括：

- 中国地区地点检索若未配置 `AMAP_API_KEY`，真实周边能力会受限；可退回 mock / global fallback
- `plan` 依赖 LLM，因此需要 API Key
- agenda 默认只能读取本系统内的 outing 安排；若未配置 `AGENDA_PROVIDER=external-api`，不会访问个人日历
- 状态存储是本地文件，不适合多人共享会话
- 当前推荐链路默认围绕活动 + 用餐两个核心步骤组织
- 交互输出以 CLI / Demo 展示为主，不是最终产品 UI

## 故障排查

### 缺少 API Key

如果看到类似错误：

```bash
Missing OPENAI_API_KEY or LLM_API_KEY. Add it to your local .env before running plan.
```

请在根目录创建 `.env` 并写入：

```bash
LLM_PROVIDER=openai
LLM_API_KEY=your_key_here
LLM_MODEL=gpt-5.4
LLM_BASE_URL=https://api.yuboar.com
```

### 想看结构化结果

给命令加 `--json`：

```bash
npm run dev -- plan --request "..." --json
npm run dev -- confirm --plan-id <planId> --json
npm run dev -- status --request-id <requestId> --json
```

### 想验证改动没有破坏行为

```bash
npm run build
npm test
```
