# API README

> 这里的“API”在当前仓库首轮主要指**CLI 能力面、provider 抽象、LLM/agenda/geolocation 外部接口接入点**，而不是仓库内自建 HTTP 服务。

## 当前能力分组
### 1. CLI Commands
入口文件：`src/cli/index.ts`

已确认命令：
- `plan`
- `judge`
- `confirm`
- `select`
- `status`
- `track`
- `feedback`
- `logs`

它们构成当前仓库最明确的“对外可调用能力面”。

### 2. Chat turn handling
入口文件：`src/chat/router.ts`

chat 不是 HTTP API，而是自然语言 turn router，会根据输入分流到：
- status
- agenda
- selection
- confirm
- track event
- feedback
- planning
- consented coarse location

### 3. Provider 抽象能力
接口定义：`src/providers/types.ts`

已确认 provider 能力包括：
- `resolveLocation`
- `listActivities`
- `getActivity`
- `listRestaurants`
- `getRestaurant`
- `findAddOnMerchant`
- `getActivityAvailability`
- `getRestaurantAvailability`
- `getExecutionConfig`

装配入口：`src/providers/index.ts`

### 4. Agenda external API
入口文件：`src/providers/agenda-provider.ts`

按配置可切到 external-api 模式，通过 `fetchJson` 请求外部日历源，再转成统一 `AgendaItem`。

### 5. IP geolocation external API
入口文件：`src/agent/ip-geolocation-service.ts`

按配置调用外部 IP 粗定位接口，返回 `ResolvedLocation`，只在授权后用于附近搜索锚点。

### 6. LLM API 封装
入口文件：`src/agent/llm-client.ts`

统一对接：
- Anthropic
- OpenAI 兼容接口

配置来源：`src/config/env.ts`

## 接口定义来源
- CLI command shape：`src/cli/index.ts`
- Provider interface：`src/providers/types.ts`
- LLM config / provider config：`src/config/env.ts`
- Agenda/IP geolocation response normalization：`src/providers/agenda-provider.ts`、`src/agent/ip-geolocation-service.ts`

## 已覆盖边界
- CLI 能力面
- chat router 能力面
- provider 抽象面
- agenda external API 接入点
- IP geolocation 接入点
- LLM provider 分流配置

## 未覆盖边界
- 未生成 `docs/api/http.md`：当前首轮未发现仓库内自建 HTTP server/router/controller 证据
- 未生成 `docs/api/rpc.md`：当前首轮未发现 RPC/IDL 服务入口证据
- provider 各实现细节（mock / amap / composite）尚未横向展开

## 使用提示
如果任务提到“接口”或“API”，先判断用户说的是哪一层：
1. CLI command
2. chat turn intent
3. provider 抽象
4. 外部 agenda / geolocation / LLM 接口

不要默认把它理解成 HTTP route。
