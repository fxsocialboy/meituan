# Iterationver64 Judge结构化输出解析稳定性修复开发文档
更新时间：`2026-06-04`

---

## 1. 文档目标

本文档用于给出本次 Judge 结构化输出解析稳定性 bug 的最小修复方案。

修复目标非常收敛：

1. 给 `Judge Agent` 增加与 `Planner` 类似的结构化输出 repair 兜底
2. 增强 Judge 输出解析的稳定性
3. 不修改现有评审业务逻辑
4. 不影响当前主链路继续开发

---

## 2. 现状分析

### 2.1 当前实现特征

当前 Judge 主体位于：

1. `src/agent/plan-judge.ts`

当前解析路径大致为：

1. LLM 返回 `response.text`
2. `extractJson(response.text)` 直接做 `JSON.parse(...)`
3. `coerceRawJudgement(...)`
4. `planJudgementSchema.parse(...)`

对应风险点：

1. 只要 `response.text` 不是合法 JSON，链路就会直接抛错
2. 当前 Judge 没有像 `planning-agent.ts` 那样的 repair 分支
3. 因此 Judge 比 Planner 更脆弱

### 2.2 已确认的真实失败模式

这次真实日志里，Judge 输出并不是字段名不匹配，而是 JSON 本身损坏，例如：

1. 某个 `fixHint` 字符串未闭合
2. 后续对象直接跟在字符串后面
3. 形成 `Expected ',' or '}' after property value...`

这种问题说明：

1. LLM 已经大体理解了 Judge 输出结构
2. 但最终文本协议不稳定
3. 适合使用 repair 兜底，而不是重写 Judge 逻辑

---

## 3. 修复原则

### 3.1 最小改动原则

优先只改：

1. `src/agent/plan-judge.ts`
2. 必要时补充相关测试文件

不建议牵动：

1. `src/agent/planning-orchestrator.ts`
2. `src/chat/router.ts`
3. `src/agent/planner.ts`

除非测试接入需要极小改动。

### 3.2 与 Planner 对齐原则

当前 `planning-agent.ts` 已有：

1. 首轮解析
2. 失败日志
3. repair prompt
4. repair 调用

Judge 最稳妥的最小修复方式，就是采用同类模式，而不是重新设计另一套复杂恢复机制。

### 3.3 不放宽 schema 原则

本次修复不能通过“弱化 schema”来掩盖问题。

必须坚持：

1. repair 的目的是把坏文本修正为合法 JSON
2. 最终仍要经过 `planJudgementSchema.parse(...)`

---

## 4. 建议改动范围

建议修改文件：

1. `src/agent/plan-judge.ts`

建议新增或补充测试文件：

1. `tests/unit/plan-judge.test.ts`
2. 如当前已有 orchestrator 集成测试，可补最小异常恢复用例

---

## 5. 代码设计

## 5.1 在 `plan-judge.ts` 中新增 repair prompt

建议新增一个 Judge repair prompt，风格与 Planner repair 保持一致，目标明确限定为：

1. 返回 corrected JSON only
2. 不要 markdown fence
3. 必须符合当前 judgement schema
4. 不要补充解释性文本

该 prompt 只服务于结构化修复，不承担重新评审职责。

## 5.2 抽取 Judge repair 方法

建议新增类似：

```ts
async function repairJudgeOutput(
  input: JudgeSingleInput,
  rawText: string,
  errorMessage: string
): Promise<PlanJudgement>
```

职责：

1. 记录 `llm.repair_attempt`
2. 调 LLM 要求只修正结构化输出
3. 再走 `extractJson -> coerceRawJudgement -> planJudgementSchema.parse`

注意：

1. repair 输入应尽量只包含当前 plan 的必要上下文
2. 不要把 repair 做成重新跑完整 Judge 批处理

## 5.3 增强 Judge 解析入口

当前大概率是：

```ts
const parsed = planJudgementSchema.parse(coerceRawJudgement(extractJson(response.text)));
```

建议改为：

1. 首次尝试正常解析
2. 捕获 `JSON.parse` 或 schema parse 错误
3. 记录 `llm.validation_error`
4. 若允许 repair，则调用 `repairJudgeOutput(...)`
5. repair 仍失败时再抛错

这样能覆盖两类问题：

1. JSON 语法错
2. JSON 合法但字段结构不匹配

## 5.4 错误消息收敛

建议在 Judge repair 失败后抛出更明确错误，例如：

1. `Judge returned invalid structured output after repair.`

这样后续日志和上层异常更容易区分：

1. Planner 输出坏了
2. Judge 输出坏了

---

## 6. 日志设计

本次修复建议补齐以下日志行为：

### 6.1 首轮失败日志

沿用现有风格记录：

1. `component: "plan-judge"`
2. `eventType: "llm.validation_error"`
3. `requestId`
4. `traceId`
5. `responseText`
6. `errorMessage`

### 6.2 repair 触发日志

新增或沿用：

1. `component: "plan-judge"`
2. `eventType: "llm.repair_attempt"`
3. `rawText`
4. `errorMessage`

### 6.3 不新增复杂日志体系

本次不需要额外设计新的持久化事件模型，只需沿用现有日志习惯。

---

## 7. 测试设计

## 7.1 单元测试

至少补以下用例：

1. Judge 首轮返回合法 JSON，正常解析成功
2. Judge 首轮返回非法 JSON，repair 成功后仍能产出 `PlanJudgement`
3. Judge 首轮返回非法 JSON，repair 仍失败时抛出明确错误
4. Judge 首轮返回合法 JSON 但字段不符合 schema，repair 后成功

### 7.2 集成回归测试

建议补一个最小闭环测试：

1. Orchestrator 调用 Judge
2. Judge 首轮坏 JSON
3. repair 成功
4. 整轮规划继续完成，不因技术性异常中断

### 7.3 主链路回归重点

要重点确认：

1. 现有正常通过的电影/吃饭规划不受影响
2. Chat 不会因为 Judge repair 接入而改变原本成功请求的表现
3. 阶段五相关开发不会被本次修复牵连

---

## 8. 实现顺序

### 第一步

在 `src/agent/plan-judge.ts` 中补 Judge repair prompt 和 repair 方法。

### 第二步

把 Judge 主解析入口改成：

1. 正常解析
2. 失败记录日志
3. repair 重试
4. repair 后再 parse schema

### 第三步

补 Judge 单元测试，覆盖非法 JSON 恢复路径。

### 第四步

跑现有相关单测与最小真实链路测试，确认不影响主链路。

---

## 9. 风险与控制

### 风险 1：repair 变成“重做评审”

如果 repair prompt 写得过宽，模型可能借 repair 改写业务结论，而不是只修格式。

控制方式：

1. prompt 明确要求只返回 corrected JSON
2. 传入原始文本和错误原因
3. 不在 repair 中重新扩展业务上下文

### 风险 2：误把 schema 错误都吞掉

如果 repair 逻辑过强，可能掩盖真实的 Judge 业务输出问题。

控制方式：

1. repair 只做一次
2. repair 后仍必须过 schema
3. 失败时保留明确错误

### 风险 3：影响主链路行为

如果修改范围过大，可能影响 planner/orchestrator 的正常成功路径。

控制方式：

1. 改动集中在 `plan-judge.ts`
2. 用回归测试覆盖正常路径

---

## 10. 一句话结论

这次 bug 的最小修复方式不是改业务判断，而是让 Judge 和 Planner 一样，具备一次结构化输出 repair 兜底能力，把“坏 JSON”从整轮链路致命错误降级为可恢复异常。
