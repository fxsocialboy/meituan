# Iterationver64 上游LLM瞬时失败最小修复开发文档

## 1. 开发目标

基于当前项目代码，对上游 LLM 瞬时失败做最小可落地修复：

1. 在 `llm-client` 层统一识别临时性失败。
2. 为可重试错误增加轻量自动重试。
3. 将最终失败信息转成更稳定、可理解的业务错误。
4. 补齐日志，便于后续区分是 LLM 网关问题还是业务问题。

本轮不做 provider 切换，不做 planner / judge 逻辑重构，不做复杂容灾。

## 2. 现状分析

### 2.1 当前调用链

当前调用路径大致为：

1. `parse-intent` / `planning-agent` / `plan-judge`
2. `callLlm(...)`
3. `callOpenAiLlm(...)` 或 `callAnthropicLlm(...)`
4. 上游网关

### 2.2 当前薄弱点

当前主要薄弱点位于 [llm-client.ts](G:\mtluo\MTHackson\runonwindows\src\agent\llm-client.ts)：

1. `callOpenAiLlm()` 中 `fetch(...)` 没有 `try/catch` 包装。
2. 网络层错误会直接抛出生 `fetch failed`。
3. HTTP 非 2xx 只会抛出一条通用字符串，没有错误分类。
4. `callLlm()` 只有 `llm.request` 和 `llm.response`，没有 `llm.error`、`llm.retry`。
5. 上层 chat/cli 只能拿到原始异常文本。

### 2.3 当前已有可复用能力

已有能力：

1. `logEvent(...)` 可用于记录结构化日志。
2. `parse-intent` 已存在 `llm.unavailable_fallback` 思路，说明项目允许 LLM 不可用时做兜底处理。

本轮不需要重写这些能力，只需在 `llm-client` 层补齐统一处理。

## 3. 方案总览

本轮方案收敛为 4 个开发点：

1. 新增统一 LLM 错误归一化模块
2. 在 `llm-client` 中加入轻量重试
3. 记录 `llm.error` / `llm.retry`
4. 对最终异常输出做稳定文案包装

## 4. 详细设计

### 4.1 新增错误归一化模块

建议新增文件：

1. `src/agent/llm-error.ts`

职责：

1. 解析任意 `unknown` 错误
2. 输出统一结构，例如：
   - `category`
   - `retryable`
   - `displayMessage`
   - `debugMessage`

建议结构：

```ts
export type LlmErrorCategory =
  | "transient_network"
  | "upstream_service"
  | "request_invalid"
  | "auth_or_quota"
  | "unknown";

export type NormalizedLlmError = {
  category: LlmErrorCategory;
  retryable: boolean;
  displayMessage: string;
  debugMessage: string;
};
```

最小判定规则建议：

1. `message` 包含 `fetch failed` -> `transient_network`，可重试
2. `message` 包含 `AbortError` / `timeout` -> `transient_network`，可重试
3. `message` 包含 `upstream_error` -> `upstream_service`，可重试
4. `message` 命中 HTTP `502/503/504` -> `upstream_service`，可重试
5. `message` 命中 `401/403/429/quota` -> `auth_or_quota`，不可重试
6. `message` 命中 `400` -> `request_invalid`，不可重试
7. 其他 -> `unknown`

### 4.2 在 llm-client 中加入统一重试包装

建议在 [llm-client.ts](G:\mtluo\MTHackson\runonwindows\src\agent\llm-client.ts) 中新增一个通用执行器，例如：

1. `executeWithLlmRetry(...)`

职责：

1. 执行一次真实 LLM 调用
2. 捕获错误并归一化
3. 对 `retryable` 错误执行少量重试
4. 记录重试日志
5. 重试耗尽后抛出统一错误

建议最小策略：

1. 最大尝试次数：`2` 或 `3`
2. 重试间隔：`300ms` 到 `800ms` 的固定或轻微递增等待
3. 仅对 `retryable === true` 的错误重试

推荐本轮配置：

1. 首次请求 + 2 次重试，总共最多 3 次
2. 等待时间：`300ms`、`800ms`

这样修复效果明显，但不会把等待时间拉得太长。

### 4.3 统一抛出业务化错误

当重试全部失败后，不应继续把底层原文直接向上抛。

建议在 `llm-client` 层抛出统一 `Error`：

1. 主文案稳定
2. 尾部追加简短分类信息

例如：

```ts
throw new Error("LLM upstream temporarily unavailable");
```

或：

```ts
throw new Error(`LLM upstream temporarily unavailable (${normalized.category})`);
```

这样上层 chat/cli 仍可保持现有处理方式，但用户看到的不会再是 `fetch failed`。

### 4.4 日志设计

当前 [logger.ts](G:\mtluo\MTHackson\runonwindows\src\agent\logger.ts) 已支持 `llm.request` 与 `llm.response`。

本轮建议补充：

1. `llm.error`
2. `llm.retry`

若不想修改枚举过大，也至少要增加 `llm.error`，并在 payload 中带：

1. `attempt`
2. `maxAttempts`
3. `category`
4. `retryable`
5. `message`

若增加 `llm.retry`，则记录：

1. `attempt`
2. `nextAttempt`
3. `waitMs`
4. `category`

## 5. 代码改动范围

本轮建议仅修改以下文件：

1. `src/agent/llm-client.ts`
2. `src/agent/logger.ts`
3. `src/agent/llm-error.ts`（新增）

建议新增测试文件：

1. `tests/unit/llm-error.test.ts`
2. `tests/unit/llm-client-retry.test.ts`

## 6. 与现有模块的关系

### 6.1 parse-intent

不改变现有 rule-based fallback 机制。

收益：

1. 如果短暂网络失败但随后重试成功，`parse-intent` 不必进入 fallback。
2. 如果最终仍失败，`parse-intent` 仍可走现有 fallback。

### 6.2 planning-agent

无需修改 planner 业务逻辑。

收益：

1. 规划阶段遇到瞬时上游异常时，有机会被自动恢复。
2. 若最终失败，错误文本比现在更稳定。

### 6.3 plan-judge

无需修改 judge 评分逻辑。

收益：

1. 评审阶段瞬时失败不再立即打断整轮流程。
2. 后续日志可分辨 judge 是否因为上游不稳而失败。

## 7. 不做事项

本轮明确不做：

1. 按业务阶段定制不同重试次数
2. 多模型兜底切换
3. planner / judge 的本地规则替代
4. 对所有 HTTP provider 统一接入这一套机制
5. Chat UI 的大规模提示改版

## 8. 测试方案

### 8.1 单元测试

需要覆盖：

1. `fetch failed` 被识别为 `transient_network`
2. `upstream_error` 被识别为 `upstream_service`
3. `401/quota` 被识别为不可重试
4. 可重试错误在前两次失败、第三次成功时能成功返回
5. 可重试错误在全部失败时会抛出统一错误文案
6. 不可重试错误不会重复请求

### 8.2 集成回归

至少验证：

1. 现有 `parse-intent` fallback 单测不被破坏
2. 主链路相关测试继续通过

### 8.3 真实测试

真实测试不强制构造真实网关故障，但可以做两类验证：

1. 正常请求仍能成功
2. 通过 mock/注入方式模拟上游失败，验证日志和报错文案

## 9. 风险与控制

### 9.1 风险

1. 重试可能增加少量时延
2. 过度重试可能放大上游压力
3. 错误分类过粗可能误判

### 9.2 控制策略

1. 只做极小次数重试
2. 仅对明显暂时性错误重试
3. 保留原始 debug message 到日志，不在用户侧完整暴露

## 10. 预期结果

完成后，系统表现应变为：

1. 遇到瞬时 `fetch failed` 时，先自动重试，而不是直接失败。
2. 遇到 `upstream_error` / 5xx 时，先自动重试，而不是直接失败。
3. 若最终仍失败，用户看到的是稳定业务文案，而不是原始底层异常。
4. 日志中可以明确看到失败分类与重试轨迹。

## 11. 实施结论

本轮最佳落点是 `llm-client` 层。

原因是：

1. 改动最小
2. 覆盖 `parse-intent`、`planning-agent`、`judge`
3. 不侵入现有业务模块
4. 能直接改善真实手测中频繁出现的上游瞬时失败问题
