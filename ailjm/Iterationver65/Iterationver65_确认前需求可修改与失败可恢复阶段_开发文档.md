# Iterationver65 确认前需求可修改与失败可恢复阶段 开发文档

## 1. 开发目标

本阶段的开发目标是补齐一条跨模块的会话恢复主链路：

1. 用户在确认前随时修改需求
2. judge 认为需求不合理时，用户可继续修改需求
3. Mock 执行失败时，用户可继续修改需求或换方案

本阶段不是为了继续提高 planner 单轮规划质量，而是为了让系统具备稳定的：

`失败可恢复 + 会话可协商`

能力。

---

## 2. 开发边界

### 2.1 允许修改的模块

本阶段允许修改：

1. `src/chat/router.ts`
2. `src/chat/session.ts`
3. `src/agent/conversation-intent-router.ts`
4. `src/agent/input-gateway.ts`  
   仅在必要时做最小兼容调整
5. `src/agent/planning-orchestrator.ts`  
   仅在失败说明联动时做最小补充
6. `src/agent/executor.ts`
7. `src/agent/lifecycle-service.ts`
8. `src/cli/presenters.ts`
9. `src/cli/review-summary.ts`
10. 对应测试文件

### 2.2 不应修改的模块

本阶段不修改：

1. `planner.ts` 的核心活动生成策略
2. `plan-judge.ts` 的评分机制主逻辑
3. provider 数据源逻辑
4. execution gate 的 approved / best-effort 放行原则
5. 用户长期记忆模块

---

## 3. 总体开发策略

本阶段必须分小阶段开发，且每个小阶段都要收敛。

总策略不是大改一遍 chat，而是：

1. 先收口确认前 revision 主链路
2. 再收口 judge 不合理需求下的失败解释与继续修改
3. 再收口执行失败后的会话恢复
4. 最后做联调和边界测试

一句话概括：

`先把“能改”做稳，再把“失败后还能改”做完整。`

---

## 4. 小阶段拆分与开发策略

## 4.1 小阶段 R1：确认前需求修改主链路收口

### 目标

让以下阶段中的用户输入，稳定命中当前会话 revision：

1. `plans_shown`
2. `editing_plan`
3. `selected`
4. best-effort 展示后

### 主要改动点

1. [conversation-intent-router.ts](G:\mtluo\MTHackson\runonwindows\src\agent\conversation-intent-router.ts)
   - 稳定识别短句修订
   - 增强 revision 和 new request 的边界判断
2. [chat/router.ts](G:\mtluo\MTHackson\runonwindows\src\chat\router.ts)
   - 在现有会话态下优先走 revision 分支
3. [chat/session.ts](G:\mtluo\MTHackson\runonwindows\src\chat\session.ts)
   - 收口多轮 revision 的上下文维护

### 收敛要求

1. 不重写 planner
2. 不新增复杂 NLP 模块
3. 优先复用当前 merged revision 逻辑

### 单测重点

1. 出方案后改人数
2. 出方案后改时间
3. 出方案后改活动偏好
4. 选中方案后改需求
5. 连续两到三轮修改后上下文不丢

---

## 4.2 小阶段 R2：需求不合理场景的失败解释与继续修改

### 目标

当 judge 认为需求本身不合理时，系统应能更明确解释，并继续支持修改。

### 主要改动点

1. [chat/router.ts](G:\mtluo\MTHackson\runonwindows\src\chat\router.ts)
   - 强化 best-effort / failed_after_max_rounds 下的修改引导
2. [review-summary.ts](G:\mtluo\MTHackson\runonwindows\src\cli\review-summary.ts)
   - 对失败原因展示做最小收口
3. 视情况在 [planning-orchestrator.ts](G:\mtluo\MTHackson\runonwindows\src\agent\planning-orchestrator.ts) 增补更稳定的失败摘要串联

### 实现原则

1. 不重做 judge 评分
2. 只收口“如何解释失败”
3. 用户文案优先于技术文案

### 单测重点

1. best-effort 结果后修改需求继续重进 plan
2. 时间窗明显不足时，提示信息更明确
3. 地点/供给不足时，提示可以换地点或换活动

---

## 4.3 小阶段 R3：Mock 执行失败后的恢复交互

### 目标

把当前执行侧 `needs_attention / partially_ready / failed` 状态，收口成用户可继续操作的交互。

### 主要改动点

1. [executor.ts](G:\mtluo\MTHackson\runonwindows\src\agent\executor.ts)
   - 梳理核心失败动作输出
2. [lifecycle-service.ts](G:\mtluo\MTHackson\runonwindows\src\agent\lifecycle-service.ts)
   - 明确失败后状态与后续动作
3. [presenters.ts](G:\mtluo\MTHackson\runonwindows\src\cli\presenters.ts)
   - 用户可读失败展示
4. [chat/router.ts](G:\mtluo\MTHackson\runonwindows\src\chat\router.ts)
   - 执行失败后允许继续改需求或重新规划

### 推荐收口方式

优先支持以下恢复动作：

1. 去掉失败的附加项
2. 重新改需求
3. 重新回到规划

而不是在本阶段做自动局部补单。

### 单测重点

1. 餐厅失败后给出可读说明
2. 活动锁定失败后给出可读说明
3. 附加项失败后可继续推进或修改
4. 执行失败后不会把会话卡死

---

## 4.4 小阶段 R4：全链路联调与阶段收口

### 目标

把以下完整路径联调跑通：

1. 出方案 -> 改需求 -> 再规划
2. best-effort -> 改需求 -> 再规划
3. judge 失败解释 -> 改需求 -> 再规划
4. Mock 失败 -> 改需求 / 换方案 -> 再规划

### 主要工作

1. 补跨模块状态一致性
2. 补 CLI/chat 文案一致性
3. 做真实测试输入设计与回归

### 收敛要求

1. 不再继续加新能力
2. 只做阶段内联调、补测、修边界

---

## 5. 具体实施步骤

### 步骤一：审查并收口当前 revision 状态机

重点阅读并确认：

1. `plans_shown`
2. `editing_plan`
3. `selected`
4. `confirmed`
5. best-effort 结果后的 session 状态

目标是明确：

1. 哪些状态仍应允许改需求
2. 哪些状态要阻止自动改需求

### 步骤二：补 revision 识别与上下文继承

在 `conversation-intent-router` 和 `chat/router` 中修复：

1. 短句修订
2. 多轮连续修订
3. 选中方案后的修订

### 步骤三：补 judge 失败说明与继续修改入口

在 best-effort 场景中统一补：

1. 为什么没通过
2. 下一步怎么改
3. 如何直接继续说新条件

### 步骤四：补执行失败恢复交互

围绕 `needs_attention / partially_ready / failed` 收口：

1. 原因解释
2. 对当前计划的影响
3. 用户下一步动作建议

### 步骤五：补测试并联调

按小阶段依次补：

1. unit tests
2. integration tests
3. real CLI/chat tests

---

## 6. 测试计划

## 6.1 单元测试

建议重点覆盖：

1. 出方案后修改人数 / 时间 / 偏好
2. 连续多轮修改
3. best-effort 后修改
4. 选中方案后修改
5. 执行失败后修改或重进规划

重点测试文件：

1. [chat-router.test.ts](G:\mtluo\MTHackson\runonwindows\tests\unit\chat-router.test.ts)
2. 如有需要，补 `conversation-intent-router` 相关测试
3. `executor` / `presenters` 相关测试

## 6.2 集成测试

建议补或回归：

1. chat 多轮上下文测试
2. planner-judge-replan 闭环测试
3. confirm 后执行失败展示测试

## 6.3 真实测试

建议至少跑以下类型：

1. 出方案后改人数
2. 出方案后改时间
3. best-effort 后改地点或活动
4. judge 明确不合理后改需求
5. Mock 核心步骤失败后继续改需求

---

## 7. 风险控制

本阶段主要风险：

1. 把新请求误判成旧会话修订
2. 多轮 revision 导致上下文污染
3. 执行失败后状态回退过猛，破坏既有执行状态机
4. 为了支持失败恢复而改动过宽，影响正常 approved 链路

控制策略：

1. 先限定在确认前
2. 优先做最小恢复，不做复杂自动补救
3. 每个小阶段都独立单测
4. 联调只做阶段内边界，不顺手扩功能

---

## 8. 完成定义

本阶段完成的标准是：

1. 用户在确认前可以稳定修改需求并重进规划
2. judge 发现需求不合理时，系统会说明原因并支持继续修改
3. Mock 失败时，系统会说明原因并支持恢复交互
4. 多轮连续修改链路稳定
5. 正常 approved -> confirm 主链路不被破坏
6. 单元测试通过
7. 集成测试通过
8. 真实测试覆盖四类恢复场景

---

## 9. 一句话总结

本阶段开发的本质是：

`让系统在确认前和失败后都能继续协商，把“规划助手”真正补成“可持续对话的规划助手”。`
