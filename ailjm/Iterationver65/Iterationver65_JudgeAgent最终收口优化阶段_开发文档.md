# Iterationver65 JudgeAgent 最终收口优化阶段 开发文档

## 1. 开发总原则

本阶段不再按“把 judge 做得更完整”来开发，而是按：

`以最小必要改动，最大化提升全链路稳定可展示性`

来开发。

因此所有开发决策都以以下问题为判断标准：

1. 这个改动能不能减少链路卡死
2. 这个改动能不能减少无意义 replan
3. 这个改动能不能让用户更容易拿到结果
4. 这个改动能不能帮助最终真实测试稳定展示

如果不能明显帮助以上目标，就不纳入本阶段。

## 2. 当前代码落点

本阶段主要修改以下模块：

1. [plan-judge.ts](G:\mtluo\MTHackson\runonwindows\src\agent\plan-judge.ts)
2. [plan-judgement-policy.ts](G:\mtluo\MTHackson\runonwindows\src\agent\plan-judgement-policy.ts)
3. [planning-orchestrator.ts](G:\mtluo\MTHackson\runonwindows\src\agent\planning-orchestrator.ts)
4. [execution-gate.ts](G:\mtluo\MTHackson\runonwindows\src\agent\execution-gate.ts)
5. [review-summary.ts](G:\mtluo\MTHackson\runonwindows\src\cli\review-summary.ts)
6. [router.ts](G:\mtluo\MTHackson\runonwindows\src\chat\router.ts)
7. [index.ts](G:\mtluo\MTHackson\runonwindows\src\cli\index.ts)

只在必要时最小修改：

1. [plan-store.ts](G:\mtluo\MTHackson\runonwindows\src\agent\plan-store.ts)
2. [plan-judgement-calibration.ts](G:\mtluo\MTHackson\runonwindows\src\agent\plan-judgement-calibration.ts)

测试重点放在：

1. [plan-judge.test.ts](G:\mtluo\MTHackson\runonwindows\tests\unit\plan-judge.test.ts)
2. [planning-orchestrator.test.ts](G:\mtluo\MTHackson\runonwindows\tests\unit\planning-orchestrator.test.ts)
3. [execution-gate.test.ts](G:\mtluo\MTHackson\runonwindows\tests\unit\execution-gate.test.ts)
4. [chat-router.test.ts](G:\mtluo\MTHackson\runonwindows\tests\unit\chat-router.test.ts)
5. [review-summary.test.ts](G:\mtluo\MTHackson\runonwindows\tests\unit\review-summary.test.ts)

## 3. 本阶段拆分

本阶段拆成四个小阶段，严格按顺序做。

## 4. JG1：Judge 超时与结构化失败快速降级

### 4.1 目标

先解决当前最致命的问题：

`judge 经常把整条链路卡死`

### 4.2 问题来源

根据当前日志，judge 的主阻塞点主要是：

1. 上游 LLM 短时不可用
2. judge 输出 JSON 损坏
3. repair 仍失败
4. 单轮 judge 消耗时间过长

### 4.3 开发策略

在 [plan-judge.ts](G:\mtluo\MTHackson\runonwindows\src\agent\plan-judge.ts) 中：

1. 压缩 judge 的失败路径耗时
2. 进一步减少“主响应失败后再 repair，再失败”的总延迟
3. 对结构化失败直接快速降级到本地 judgement，而不是继续拉长等待
4. 优先保留“能交付一个 judgement”，而不是执着于拿到完美 JSON

### 4.4 预期效果

1. judge 失败更快
2. degraded judgement 更稳定
3. CLI/Chat 不再长时间无响应

### 4.5 测试要求

单测：

1. judge 主响应失败
2. judge repair 失败
3. judge 降级 judgement 生成

链路验证：

1. 强制 mock judge LLM 失败
2. 验证链路能在较短时间内返回 degraded 结果

## 5. JG2：Judge 重规划触发条件收紧

### 5.1 目标

解决：

`judge 自己不稳，却把 planner 拖进多轮 replan`

### 5.2 问题来源

当前 orchestrator 里，judge 结果只要是 `replan`，就容易继续下一轮。  
但现实中有两种完全不同的 `replan`：

1. planner 方案确实还有明显可修复价值
2. judge 自己坏了 / 不稳 / repair 失败

这两者不能再混在一起处理。

### 5.3 开发策略

在 [planning-orchestrator.ts](G:\mtluo\MTHackson\runonwindows\src\agent\planning-orchestrator.ts) 中：

1. 新增对 `judge` 失败类型的分层判断
2. 若问题主要来自 judge 自身不稳定，则：
   - 不继续 replan
   - 直接结束循环并降级交付
3. 只有当 judge 明确给出“planner 问题可修、值得重做”的反馈时，才继续 replan

在 [plan-judge.ts](G:\mtluo\MTHackson\runonwindows\src\agent\plan-judge.ts) 中：

1. 让 degraded judgement 带出更清晰的失败来源标签
2. 为 orchestrator 提供：
   - `judge_self_unstable`
   - `planner_fixable`
   这类最小可判别信号

### 5.4 预期效果

1. 大幅减少无意义三轮打满
2. planner 不再因为 judge 自己不稳定而反复重跑
3. 总响应时间下降

### 5.5 测试要求

单测：

1. judge 自身不稳定时，不继续 replan
2. planner 明显可修复时，仍允许 replan

链路验证：

1. 一轮 judge 不稳后，系统直接交付降级结果
2. 不再出现“纯 judge 坏了也三轮打满”的情况

## 6. JG3：可执行降级结果的确认与展示打通

### 6.1 目标

解决：

`用户已经看到方案，却仍然不能确认`

### 6.2 要做的不是全部放开

本阶段不是把所有 best-effort 都放开，而是把结果分为三类：

1. `正式通过`
   - 正常确认
2. `可执行降级结果`
   - 可以确认
   - 但必须带说明
3. `仅参考失败结果`
   - 仍不可确认

### 6.3 开发策略

在 [execution-gate.ts](G:\mtluo\MTHackson\runonwindows\src\agent\execution-gate.ts) 中：

1. 新增“confirmable degraded result”放行逻辑
2. 保持对明显失败结果的阻断

在 [review-summary.ts](G:\mtluo\MTHackson\runonwindows\src\cli\review-summary.ts)、[router.ts](G:\mtluo\MTHackson\runonwindows\src\chat\router.ts)、[index.ts](G:\mtluo\MTHackson\runonwindows\src\cli\index.ts) 中：

1. 把结果文案改成用户可理解的三层表达
2. 对“可确认降级结果”明确提示：
   - 当前方案不足在哪
   - 为什么仍然可以执行
   - 是否建议继续修改需求

### 6.4 预期效果

1. 系统不再频繁出现“有方案但就是不能确认”
2. 用户在高频场景下更容易走到 mock 执行
3. 全链路展示效果明显改善

### 6.5 测试要求

单测：

1. approved 方案仍可确认
2. confirmable degraded 方案可确认
3. failed best-effort 方案仍不可确认

链路验证：

1. 选一个轻微缺陷场景，验证能直接 confirm
2. 选一个明显失败场景，验证仍被阻断

## 7. JG4：高频真实用例联调收口

### 7.1 目标

把前面三步最终收敛到：

`稳定可展示的真实测试案例`

### 7.2 本阶段只保高频场景

为了保证最终可展示，本阶段不追求覆盖所有输入，只优先保住三类高频用例：

1. `电影 + 吃饭`
2. `KTV + 吃饭`
3. `时间明显不足` 的失败解释场景

### 7.3 开发策略

在 [plan-judgement-policy.ts](G:\mtluo\MTHackson\runonwindows\src\agent\plan-judgement-policy.ts) 和 [plan-judgement-calibration.ts](G:\mtluo\MTHackson\runonwindows\src\agent\plan-judgement-calibration.ts) 中做最小规则校准：

1. 对轻微超窗不要一刀切 reject
2. 对主活动命中、主餐存在、地点正确的高频方案更倾向于 soft-pass / confirmable degraded
3. 对明显严重超窗、主活动错配、主餐缺失等问题仍保持拒绝

在 [planning-orchestrator.ts](G:\mtluo\MTHackson\runonwindows\src\agent\planning-orchestrator.ts) 中：

1. 让高频可交付场景更容易在 1-2 轮内结束
2. 避免机械性打满三轮

### 7.4 阶段结束必须给出的真实测试

本阶段完成后，必须向用户展示至少以下完整案例：

1. 电影 + 吃饭：
   - 输入
   - 返回方案
   - 评审状态
   - 是否可确认
   - 确认结果
2. KTV + 吃饭：
   - 输入
   - 返回方案
   - 评审状态
   - 是否可确认
   - 确认结果
3. 时间不足失败场景：
   - 输入
   - 返回解释
   - 是否提供降级方案
   - 是否允许确认

## 8. 风险控制

### 8.1 不允许过度放开

即使为了稳定展示，也不能让明显错误方案直接放行。

硬保留拒绝场景：

1. 主活动明显不匹配
2. 主餐缺失
3. 时间严重超窗
4. 关键步骤明显不可执行

### 8.2 不允许回头大改 planner

如果联调中暴露 planner 小问题，只允许做最小兼容修补，不得重新开启 planner 大发散开发。

### 8.3 以日志验证为准

本阶段所有判断必须以：

1. 单测结果
2. CLI/Chat 真实测试
3. `.claude/tmp/outing-agent-events*.jsonl` 日志

三者共同验证，不凭主观感觉收口。

## 9. 本阶段完成标准

当以下条件满足时，本阶段可以收口：

1. judge 不再是主链路最常见的卡死点
2. judge 自身不稳定时，系统能快速降级而不是继续拖 planner
3. 至少一类可执行降级结果可以被确认
4. 高频真实案例能稳定展示
5. 用户最终能看到完整链路测试结果，而不是只看 planner-only 结果

## 10. 最终交付物

本阶段最终交付应包括：

1. judge 最终收口优化代码
2. 四个小阶段的开发记录
3. 单测结果
4. 完整真实测试案例
5. 最终收口文档

本阶段的成功标志不是“judge 完美”，而是：

`全链路终于稳定可展示。`
