# Decisions README

## 当前已记录的首轮决策
### D-001 首轮按 single-service 处理该仓库
- 状态：active
- 依据：CLI 与 chat 共用同一套 `src/agent` / `src/domain` / `src/providers` 组件；首轮未发现独立服务入口
- 影响：architecture 与 mapping 先按单应用结构组织，而不是多服务拓扑
- 参考：`docs/bootstrap-key-conclusions.md` KC-01 / KC-03 / KC-15

### D-002 首轮知识库优先覆盖 planning / lifecycle / execution / agenda 主链路
- 状态：active
- 依据：这些链路最影响“仓库能否被快速理解与回答问题”
- 影响：judge 细则、tools 全量 mapping、provider 横向对比暂时降级到 backlog
- 参考：`docs/bootstrap-status.md`、`docs/bootstrap-backlog.md`

### D-003 领域模型以 `src/domain` 为 source of truth
- 状态：active
- 依据：核心对象都以 Zod schema 定义并被 agent/service 层消费
- 影响：新增知识或修正文档时，优先回查 `src/domain/*.ts`
- 参考：`docs/model/README.md`

## 后续建议
后续若发生以下情况，建议在本目录新增专题决策记录：
- 确认引入 HTTP server / RPC service
- 重构 lifecycle aggregate
- 调整 planner / judge / execution gate 的职责边界
- 从本地文件存储迁移到数据库或远程存储
