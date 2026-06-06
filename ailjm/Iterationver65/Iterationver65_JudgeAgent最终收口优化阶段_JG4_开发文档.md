# Iterationver65 JudgeAgent 最终收口优化阶段 JG4 开发文档

## 1. 开发目标

JG4 的目标不是再做新功能，而是：

`联调、压测、补小口子，最后形成稳定可展示的真实案例`

## 2. 主要代码落点

JG4 允许对以下模块做最小收口修改：

1. [plan-judgement-policy.ts](G:\mtluo\MTHackson\runonwindows\src\agent\plan-judgement-policy.ts)
2. [plan-judgement-calibration.ts](G:\mtluo\MTHackson\runonwindows\src\agent\plan-judgement-calibration.ts)
3. [planning-orchestrator.ts](G:\mtluo\MTHackson\runonwindows\src\agent\planning-orchestrator.ts)
4. [review-summary.ts](G:\mtluo\MTHackson\runonwindows\src\cli\review-summary.ts)
5. [router.ts](G:\mtluo\MTHackson\runonwindows\src\chat\router.ts)

测试：

1. 对应 unit test
2. 多轮 CLI 真实测试
3. 日志复核

## 3. 具体开发内容

### 3.1 高频场景阈值微调

只对高频真实用例中暴露的问题做最小阈值微调，例如：

1. 轻微超窗是否进入 confirmable degraded
2. fallback 弱是否仍允许降级交付

要求：

1. 只做高频场景最小收口
2. 不做全面阈值重写

### 3.2 最终停止条件微调

若联调中发现：

1. 仍存在无意义多轮
2. 仍有应降级却继续循环

可在 orchestrator 做最小修补。

### 3.3 真实案例跑通

本阶段必须实际跑出：

1. 成功链路案例
2. confirm 案例
3. 失败解释案例

并记录最终结果。

## 4. 开发边界

JG4 只允许：

1. 最小联调修补
2. 高频场景收口

JG4 不允许：

1. 再开新的策略大阶段
2. 再重构 planner
3. 再大改 judge 结构

## 5. 测试方案

### 5.1 单测

补充联调后受影响模块的单测。

### 5.2 真实测试

至少跑：

1. `今天下午两点到六点我想和女朋友去吴泾宝龙广场看电影和吃饭，人数两人，预算中等`
2. `今天下午两点到八点我想和三个朋友去吴泾宝龙广场先去KTV再吃饭，人数四人，预算中等`
3. 一个明显时间不足的失败场景

### 5.3 日志验收

看日志确认：

1. judge 是否仍频繁卡死
2. 是否仍出现无意义 replan
3. degraded result 是否按预期流转

## 6. 收口标准

当最终真实测试能稳定展示，且日志表明 judge 已不再是主链路最大阻塞点时，JG4 收口。
