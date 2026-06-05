# Iterationver65 Planner 无可行候选失败收口最小修复 开发文档

## 1. 开发目标

本次开发目标是：

`对 planner / provider 直接无可行候选的失败做最小收口，让 Chat 和 CLI 都输出用户可读解释，并支持继续修改需求。`

这不是 planner 能力优化，也不是 Judge 优化，而是异常展示层的最小修复。

---

## 2. 开发边界

### 2.1 允许修改的模块

本次修复允许优先修改：

1. `src/chat/router.ts`
2. `src/cli/index.ts`
3. 如有必要，可新增一个轻量失败解释辅助函数文件
4. 对应测试文件

### 2.2 原则上不修改的模块

本次修复原则上不修改：

1. `src/agent/planner.ts`
2. `src/agent/plan-judge.ts`
3. `src/agent/planning-orchestrator.ts`
4. `src/agent/executor.ts`
5. provider 数据层

也就是说：

`不改变失败发生的事实，只改变失败如何被解释给用户。`

---

## 3. 现状分析

当前链路里有两类失败：

1. 已进入规划评审闭环，最终返回 `failed_after_max_rounds / best-effort`
2. Planner/provider 更早阶段直接抛错，例如：
   - `No feasible nearby plan was available after tool-backed planning.`

第一类已经在 `R2` 中收口。  
第二类当前仍直接透传到底层 catch 分支，因此 Chat 和 CLI 会直接看到原始错误文本。

问题不在于缺少异常捕获，而在于：

1. 没有识别这是“无可行候选”这一类业务失败。
2. 没有针对这类失败给出用户可读解释。

因此实现策略应是：

`补一个最小失败识别与展示映射层，挂在现有 catch 分支中。`

---

## 4. 开发方案

### 4.1 模块一：`src/chat/router.ts`

#### 目标

当规划过程中抛出“无可行候选”类错误时，Chat 模式不再原样回显底层英文错误，而是输出用户可读解释。

#### 开发重点

1. 在现有规划 catch 分支中识别：
   - `No feasible nearby plan was available after tool-backed planning.`
   - 同类语义错误
2. 转换为稳定中文文案：
   - 当前条件下没有找到可执行候选方案
   - 可能是时间太紧、地点附近供给不足、活动限制太强
   - 你可以继续改时间、地点、范围或活动偏好
3. 保持会话上下文不清空，让用户可继续 revision

#### 收口原则

1. 不动现有 revision 逻辑。
2. 不改其他异常分支。
3. 只新增该类错误的专门解释。

### 4.2 模块二：`src/cli/index.ts`

#### 目标

CLI `plan` 命令在命中同类失败时，不再只打印原始错误，而是输出一致的用户可读解释。

#### 开发重点

1. 在 `plan` 命令的 catch 分支识别同类错误。
2. 输出与 Chat 口径一致的简洁失败说明。
3. 保持 exit code 行为不变，避免影响现有脚本判断。

#### 收口原则

1. 不改 CLI 其他命令。
2. 不改 JSON 输出契约，除非当前分支本就没有 JSON 成功返回。

### 4.3 可选最小辅助函数

如果 Chat 和 CLI 都需要复用同一套识别与文案逻辑，可新增一个轻量辅助函数，例如：

1. `isNoFeasiblePlanError(message)`
2. `formatNoFeasiblePlanGuidance(message)`

要求：

1. 逻辑轻量
2. 不引入复杂分类器
3. 只服务本次最小修复

---

## 5. 具体实施步骤

### 步骤一：提取错误识别规则

先识别当前真实测试中稳定出现的错误文本模式：

1. `No feasible nearby plan was available after tool-backed planning.`
2. 如存在相近变体，一并兼容

### 步骤二：补 Chat 侧失败解释

在 `src/chat/router.ts` 的规划失败 catch 中：

1. 优先识别无可行候选类错误
2. 命中后输出专门中文解释
3. 其他错误继续走原有兜底

### 步骤三：补 CLI `plan` 侧失败解释

在 `src/cli/index.ts` 的 `plan` 命令 catch 中：

1. 复用同一识别规则
2. 命中后输出一致说明
3. 其他错误维持原行为

### 步骤四：补测试

至少补：

1. Chat 侧无可行候选错误映射测试
2. CLI 侧失败解释测试
3. 不误伤其他系统错误的测试

### 步骤五：真实测试回归

优先复跑之前暴露问题的三类输入，确认不再直接回显底层英文错误。

---

## 6. 测试计划

### 6.1 单元测试

建议重点覆盖：

1. `No feasible nearby plan was available after tool-backed planning.` 在 Chat 中被映射为用户可读解释。
2. 同样错误在 CLI `plan` 中被映射为用户可读解释。
3. `LLM upstream temporarily unavailable` 这类错误仍保持系统错误兜底，不被误判。

重点测试文件：

1. `tests/unit/chat-router.test.ts`
2. `tests/unit/cli-entrypoint.test.ts` 或新增合适的 CLI 相关测试

### 6.2 真实测试

建议至少复跑：

1. `今天下午两点到四点我想和女朋友去上海市吴泾宝龙广场附近看电影再吃正餐`
2. `今天下午两点到八点我想和三个朋友去上海市吴泾宝龙广场附近先去KTV再吃饭`
3. `今天下午两点到六点我想和女朋友去上海市人民广场附近玩，只要户外活动`

验收重点：

1. 不再直接输出底层英文错误
2. 会明确告诉用户下一步怎么改

---

## 7. 风险控制

主要风险：

1. 错误匹配范围太宽，吞掉其他本应暴露的异常。
2. Chat 和 CLI 文案不一致。
3. 修复过程中误改 catch 主流程。

控制策略：

1. 仅匹配明确已知错误文本。
2. 优先抽公共辅助函数复用。
3. 单测覆盖“命中”和“未命中”两类分支。

---

## 8. 完成定义

本次修复完成的标准是：

1. Planner 无可行候选失败在 Chat 中已被收口为中文可读解释。
2. 同类失败在 CLI `plan` 中也被收口。
3. 失败提示包含可执行的下一步修改建议。
4. 其他系统错误不被误分类。
5. 单元测试通过。
6. 至少完成一轮真实失败场景回归。

---

## 9. 一句话总结

本次开发的本质是：

`把“还没到 Judge 就失败”的 Planner 无候选异常，也纳入统一的用户失败恢复体验。`
