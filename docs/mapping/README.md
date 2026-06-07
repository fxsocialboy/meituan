# Mapping README

## 仓库模块 / 服务总图
```text
src/cli        CLI 入口与命令定义
src/chat       对话式路由与会话状态
src/agent      规划、执行、生命周期、agenda、日志、存储
src/domain     schema / type source of truth
src/providers  外部能力抽象与装配
src/tools      搜索、检查、预订、辅助动作
src/config     环境配置解析
src/demo       demo 场景与 demo 入口
```

## 按服务 / 模块阅读入口
### 1. 运行入口
- CLI 入口：`src/cli/index.ts`
- Chat 路由：`src/chat/router.ts`
- Demo 入口：`src/demo/run-demo.ts`

### 2. 规划相关
- 输入分析：`src/agent/input-gateway.ts`
- 规划编排：`src/agent/planning-orchestrator.ts`
- 候选方案生成：`src/agent/planner.ts`
- LLM tool-backed planner：`src/agent/planning-agent.ts`
- LLM 抽象：`src/agent/llm-client.ts`

### 3. 执行与状态
- 方案确认/执行：`src/agent/executor.ts`
- 生命周期推进：`src/agent/lifecycle-service.ts`
- 本地存储：`src/agent/plan-store.ts`
- 事件日志：`src/agent/logger.ts`、`src/agent/log-viewer.ts`

### 4. agenda / 辅助能力
- agenda 聚合：`src/agent/agenda-service.ts`
- IP 粗定位：`src/agent/ip-geolocation-service.ts`
- provider 装配：`src/providers/index.ts`
- agenda provider：`src/providers/agenda-provider.ts`

### 5. 领域模型
- intent：`src/domain/intent.ts`
- itinerary / plan：`src/domain/itinerary.ts`
- lifecycle：`src/domain/lifecycle.ts`
- planning cycle：`src/domain/planning-cycle.ts`
- execution：`src/domain/execution.ts`
- agenda：`src/domain/agenda.ts`

## 按问题类型阅读入口
### 想知道“用户一句话是怎么变成方案的？”
1. `src/cli/index.ts` 或 `src/chat/router.ts`
2. `src/agent/input-gateway.ts`
3. `src/agent/planning-orchestrator.ts`
4. `src/agent/planner.ts`
5. `src/agent/planning-agent.ts`

### 想知道“为什么必须要地点？”
1. `src/domain/intent.ts`
2. `src/agent/planner.ts`
3. `src/agent/ip-geolocation-service.ts`
4. `src/chat/router.ts`

### 想知道“确认后做了什么？”
1. `src/agent/executor.ts`
2. `src/agent/lifecycle-service.ts`
3. `src/domain/execution.ts`
4. `src/agent/plan-store.ts`

### 想知道“今天安排怎么来的？”
1. `src/agent/agenda-service.ts`
2. `src/providers/agenda-provider.ts`
3. `src/domain/agenda.ts`
4. `src/domain/lifecycle.ts`

### 想知道“外部能力如何接入？”
1. `src/config/env.ts`
2. `src/providers/types.ts`
3. `src/providers/index.ts`
4. `src/agent/llm-client.ts`

## 共享层阅读入口
- schema/source of truth：`src/domain/*`
- 本地持久化：`src/agent/plan-store.ts`
- 统一日志：`src/agent/logger.ts`
- 环境配置：`src/config/env.ts`

## 已覆盖清单
- CLI / chat 入口
- planning / execution / lifecycle / agenda 主链路
- provider / LLM / coarse location 能力入口
- intent / plan / lifecycle / execution / agenda 核心模型入口

## 未覆盖清单
- judge / prejudge / calibration / policy 深层阅读图
- `src/tools/*` 逐文件 mapping
- provider 具体实现（`amap-provider.ts`、`composite-provider.ts` 等）对比说明
- `src/demo/*` 的独立阅读页
