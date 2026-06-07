# Iterationver65 JudgeAgent 最终收口优化阶段 JG1 需求文档

## 1. 小阶段名称

`JG1：Judge 超时与结构化失败快速降级`

## 2. 小阶段目标

本阶段只解决一个问题：

`judge agent 失败得不够快，导致完整链路长时间卡住`

当前日志已明确显示：

1. judge 上游 LLM 调用会失败
2. judge 主响应失败后还会进入 repair
3. repair 也可能失败
4. 这一整套失败链路会继续放大耗时

因此，JG1 的唯一目标是：

`让 judge 在失败或不稳定时尽快降级返回，而不是继续拖住全链路`

## 3. 当前问题定义

JG1 关注的当前问题包括：

1. judge 主调用超时或上游不可用
2. judge 返回非结构化 / 损坏 JSON
3. repair 流程仍失败
4. 上述任一问题发生后，用户侧长时间拿不到结果

这些问题的共同特点是：

`它们首先是 judge 自身稳定性问题，而不是 planner 候选质量问题`

## 4. 本阶段要达到的效果

完成 JG1 后，系统至少应达到：

1. judge LLM 异常时能更快降级
2. judge 结构化输出损坏时能更快进入本地 fallback judgement
3. 单轮 judge 失败不再显著拖长主链路耗时
4. 系统即使没有得到“完美评审结果”，也能尽快拿到一个可继续流转的 judgement

## 5. 本阶段范围

### 5.1 纳入范围

本阶段只纳入以下内容：

1. judge 主调用失败后的快速降级
2. judge repair 失败后的快速降级
3. degraded judgement 生成逻辑的稳定性提升
4. judge 失败链路的日志标记增强

### 5.2 不纳入范围

本阶段明确不做：

1. judge 是否继续 replan 的策略修改
2. judge 阈值和评分规则修改
3. best-effort 是否允许确认
4. chat / cli 文案层重写
5. planner 策略调整

这些属于 JG2 以后阶段的范围，不允许在 JG1 提前混入。

## 6. 功能需求

## 6.1 快速失败需求

当 judge 遇到以下情况时：

1. 上游 LLM 调用失败
2. 主响应 JSON 无法解析
3. repair 仍无法解析

系统必须：

1. 尽快停止继续等待
2. 生成 degraded judgement
3. 把 degraded judgement 返回给后续流程

## 6.2 降级结果需求

degraded judgement 必须满足：

1. 结构合法
2. 能被 orchestrator 正常消费
3. 能区分当前失败来源是：
   - LLM 调用失败
   - 结构化输出失败
   - repair 失败
4. 能为后续阶段提供足够的失败来源信息

## 6.3 日志需求

本阶段要求 judge 在以下节点打清晰日志：

1. judge.llm_failed
2. judge.response_invalid
3. judge.repair_failed
4. judge.degraded_fallback_used

并且 degraded fallback 日志里必须能看出：

1. 当前轮次
2. 当前 planId
3. 当前降级原因
4. 当前降级 judgement 的决策级别

## 7. 验收标准

JG1 完成后，以以下标准验收：

1. 强制制造 judge LLM 失败时，链路能更快返回 degraded judgement
2. 强制制造 judge JSON 损坏时，repair 失败后能快速降级
3. 不因 judge 结构化失败直接抛底层错误
4. 相关单测通过

## 8. 成功定义

当以下结论成立时，JG1 即可收口：

1. judge 已经能“更快失败、更快降级”
2. judge 不再因为 repair 链路而显著拉长单轮耗时
3. 后续阶段可以在一个更稳定的 judge 基础上继续开发
