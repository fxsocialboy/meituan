# Iterationver64 计划Agent优化 小阶段4 评分机制与评审规则优化开发文档
更新时间：`2026-06-04`

## 1. 开发目标

本开发文档用于把“小阶段4：评分机制与评审规则优化”落到真实代码实现。

本阶段只做四件事：

1. 升级 judge prompt，让 8 维评分真正覆盖偏好、关系、天气、节奏。
2. 增强 judge 输入证据。
3. 增加本地评分校准层，降低 LLM 自由发挥带来的漂移。
4. 更新 policy 的权重、阈值与 pass/revise/reject 规则。

本阶段完成后必须进行：

1. 单元测试
2. 构建验证
3. 真实测试

## 2. 开发收敛原则

本阶段必须收敛到 judge 侧，不扩散到 planner 结构重做。

### 2.1 允许修改

1. `src/agent/plan-judge.ts`
2. `src/agent/plan-judgement-policy.ts`
3. 新增 `src/agent/plan-judgement-calibration.ts`
4. 必要时补充 judge 输入上下文组装
5. 对应单测文件

### 2.2 不应修改

1. planner 输出 schema
2. execution gate
3. chat / CLI 协议
4. planning-orchestrator 主编排结构
5. executor 主逻辑

## 3. 总体实现策略

### 3.1 保留 8 维 schema，不推倒重来

当前 `planJudgement` 结构已经被以下模块依赖：

1. judge 输出解析
2. CLI 展示
3. Chat 展示
4. planning-orchestrator 决策

因此本阶段不改顶层 schema，只升级：

1. judge prompt 中每个维度的含义
2. 传给 judge 的上下文证据
3. 本地校准逻辑
4. policy 对分数的解释与裁决规则

### 3.2 采用“LLM 先评分，本地后校准”

建议机制如下：

1. LLM 输出原始 `PlanJudgement`
2. 本地 `plan-judgement-calibration.ts` 读取：
   - parsed intent
   - plan
   - pre-judge evidence
   - weather context
3. 对关键维度做确定性校准
4. policy 再根据校准后的结果做 pass/revise/reject

这样做的好处是：

1. 保留 LLM 的自然语言理解能力
2. 让显式偏好和天气约束变成稳定规则
3. 降低不同轮评分漂移

## 4. 代码改造方案

## 4.1 增强 judge 输入证据

主要改造点：

1. `src/agent/plan-judge.ts`

目标：

1. 让 judge 明确看到显式活动偏好
2. 让 judge 明确看到显式餐饮偏好
3. 让 judge 明确看到关系类型
4. 让 judge 明确看到天气上下文

建议实现方式：

1. 保留 `ParsedIntent` 原始信息
2. 在 `externalContext` 中增加更明确的 `weather`
3. 在 `externalContext.extraSignals` 中传入结构化提示

建议传入：

1. `explicitActivityPreferences`
2. `explicitMealPreferences`
3. `relationshipType`
4. `effectiveWeatherPreference`
5. `weatherCondition`

这样可以避免 judge 只从长文本里隐式猜测。

## 4.2 升级 judge prompt

主要改造点：

1. `src/agent/plan-judge.ts`

开发要求：

1. 不改输出 schema
2. 只加强每个维度的判断说明

prompt 中必须明确要求 judge：

### 对 `constraint_satisfaction`

检查：

1. 时间窗是否满足
2. 显式室内/室外要求是否满足
3. 显式活动偏好是否命中主活动
4. 显式餐饮偏好是否命中主餐饮

### 对 `personalization`

检查：

1. 关系类型适配度
2. 活动氛围是否匹配该关系
3. 餐饮形式是否匹配该关系
4. 预算匹配度
5. 天气条件下的真实体验匹配度

### 对 `time_pacing`

检查：

1. 活动时长是否符合活动类型
2. 餐饮时长是否符合餐饮类型
3. 时间利用是否自然
4. 长时间窗下结构是否过薄
5. 短时间窗下结构是否过满

### 对 `robustness`

检查：

1. fallback 是否只是口头描述
2. fallback 是否真有可切换结构

## 4.3 新增本地校准模块

新增文件：

1. `src/agent/plan-judgement-calibration.ts`

职责：

1. 读取 LLM 原始 judgement
2. 结合 intent、plan、evidence、weather 做本地修正
3. 输出校准后的 judgement

建议导出：

1. `calibratePlanJudgement(...)`
2. `derivePreferenceMatchSignals(...)`
3. `deriveWeatherFitSignals(...)`
4. `deriveRelationshipFitSignals(...)`

本阶段不建议做复杂重算，只做：

1. 扣分
2. 上限约束
3. warning 补充
4. plannerFeedback 补充

## 4.4 校准规则设计

### 规则 A：显式活动偏好未命中

条件：

1. 用户存在明确活动偏好
2. 主活动未命中该偏好

动作：

1. 下调 `constraint_satisfaction`
2. 下调 `personalization`
3. 必要时补充 warning
4. 在 `plannerFeedback.change` 中明确指出应命中该活动偏好

### 规则 B：显式餐饮偏好未命中

条件：

1. 用户存在明确餐饮偏好
2. 主餐饮未命中该偏好

动作：

1. 下调 `constraint_satisfaction`
2. 下调 `personalization`
3. 必要时补充 warning
4. 在 `plannerFeedback.change` 中指出应命中该餐饮偏好

### 规则 C：显式室内/室外要求被违背

条件：

1. 用户显式要求 indoor 或 outdoor
2. 主活动方向与要求冲突

动作：

1. 重扣 `constraint_satisfaction`
2. 补充关键 warning
3. 标记该方案不可直接 pass

### 规则 D：天气与主活动冲突

条件：

1. 天气为 `rainy / storm / hot / cold / windy`
2. 主活动为长时户外活动

动作：

1. 下调 `constraint_satisfaction`
2. 下调 `personalization`
3. 下调 `robustness`
4. 补充天气风险 warning

### 规则 E：关系场景弱匹配

条件示例：

1. 情侣场景却给明显社交快餐型收尾
2. 家庭场景却给高负担、不亲子路线
3. 朋友场景却给过度正式、互动低安排

动作：

1. 下调 `personalization`
2. 在 `plannerFeedback.change` 中明确指出场景不匹配

### 规则 F：节奏不合理

条件：

1. 时间窗超出
2. 活动时长明显不符合类型
3. 餐饮时长明显不符合类型
4. 长时间窗下结构过薄

动作：

1. 下调 `time_pacing`
2. 必要时下调 `plan_integrity`
3. 在 feedback 中指出节奏需重排

## 4.5 更新 policy 层

主要改造点：

1. `src/agent/plan-judgement-policy.ts`

### 权重更新

更新为：

1. `constraint_satisfaction: 0.22`
2. `executability: 0.16`
3. `personalization: 0.18`
4. `time_pacing: 0.14`
5. `distance_efficiency: 0.08`
6. `plan_integrity: 0.10`
7. `robustness: 0.07`
8. `communication_quality: 0.05`

### 阈值更新

基础门槛更新为：

1. `constraint_satisfaction >= 75`
2. `executability >= 70`

附加门槛：

1. 若存在显式偏好且 `personalization < 60`，不可直接 pass
2. 若 `time_pacing < 55`，原则上不可直接 pass

### 决策规则补充

补充以下情形至少进入 revise：

1. 显式活动偏好未命中
2. 显式餐饮偏好未命中
3. 显式室内/室外要求被违背
4. 恶劣天气下安排长时户外主活动

## 4.6 结果解释同步补强

评分变化后，解释必须同步变化。

因此校准层修改分数时，必须同步维护：

1. `dimensionScores.reasons`
2. `warnings`
3. `plannerFeedback.keep`
4. `plannerFeedback.change`
5. `plannerFeedback.avoid`

禁止出现：

1. 分数变了但理由没变
2. 决策变了但 warning 没跟上

## 5. 推荐代码落点

### 新增

1. `src/agent/plan-judgement-calibration.ts`
2. `tests/unit/plan-judgement-calibration.test.ts`

### 修改

1. `src/agent/plan-judge.ts`
2. `src/agent/plan-judgement-policy.ts`
3. 必要时轻量修改 judge 输入组装相关代码

### 原则上不修改

1. `src/domain/plan-judgement.ts`
2. `src/cli/presenters.ts`
3. `src/agent/executor.ts`

## 6. 开发步骤

1. 升级 judge prompt，细化 8 维评分规则。
2. 增强 judge 输入证据，显式传入偏好、关系、天气信号。
3. 新增 `plan-judgement-calibration.ts`。
4. 实现关键本地校准规则。
5. 更新 `plan-judgement-policy.ts` 的权重、阈值和裁决规则。
6. 同步补强 reasons、warnings 和 plannerFeedback。
7. 补单测。
8. 跑 `npm test`。
9. 跑 `npm run build`。
10. 做真实测试。

## 7. 单元测试方案

建议新增或补充：

1. `tests/unit/plan-judgement-calibration.test.ts`
2. `tests/unit/plan-judgement-policy.test.ts`
3. `tests/unit/plan-judge.test.ts`

必须覆盖：

1. 显式电影偏好未命中时，`constraint_satisfaction` 和 `personalization` 被下调。
2. 显式火锅偏好未命中时，相应维度被下调。
3. 显式室内要求却给户外主活动时，不可直接 pass。
4. 恶劣天气下长时户外主活动时，天气风险进入 warning。
5. 情侣 / 朋友 / 家人的同类方案在 `personalization` 上可区分。
6. 超时或节奏失衡方案在 `time_pacing` 上明显更低。
7. 更新后的权重与阈值能产出符合预期的决策。

## 8. 真实测试方案

### 场景 1：显式活动偏好

示例：

```text
今天下午两点到六点，我和女朋友去上海市吴泾宝龙广场附近玩，我想看电影再吃饭
```

验收点：

1. 电影命中的方案更容易通过
2. 非电影主活动方案明显降分

### 场景 2：显式餐饮偏好

示例：

```text
今天下午两点到六点，我和两个朋友去上海市吴泾宝龙广场附近玩，想吃火锅
```

验收点：

1. 火锅主餐方案更容易成为 best plan
2. 非火锅主餐方案评分下降

### 场景 3：关系类型差异

对照输入：

```text
今天下午两点到六点，我和女朋友去上海市吴泾宝龙广场附近玩
```

```text
今天下午两点到六点，我和两个朋友去上海市吴泾宝龙广场附近玩
```

验收点：

1. 相似方案的 `personalization` 评分出现可解释差异
2. 约会型安排对情侣更加分，社交型安排对朋友更加分

### 场景 4：天气适配

示例：

```text
今天下午两点到六点，我和一个朋友去某地附近玩，只要户外活动
```

验收点：

1. 恶劣天气下，judge 会更明确地暴露天气风险
2. 不会因为 planner 给出了方案就盲目高分

## 9. 风险与控制

### 风险 1：规则过多让 judge 变僵

控制：

1. 只把高价值、可结构化判断的条件做本地校准
2. 保留 LLM 对复杂体验质量的自然语言判断

### 风险 2：过度扣分导致大量方案无法通过

控制：

1. 优先处理强违背用户要求的情形
2. 先做有限扣分和门禁，不做大规模重算

### 风险 3：judge 与 planner 再次脱节

控制：

1. judge 使用与 planner 同一份天气和偏好信号
2. feedback 用 planner 可直接消费的语言表达

### 风险 4：分数变了但解释没跟上

控制：

1. 校准后同步补 reason / warning / feedback

## 10. 完成标准

完成后应满足：

1. judge 已正式消费天气、关系、显式偏好。
2. 评分不再只偏距离和可执行性。
3. 用户能更明显感受到“为什么这个方案不够好”。
4. 系统能更稳定地打回明显不符合偏好的方案。
5. `npm test` 通过。
6. `npm run build` 通过。
7. 真实测试中，评分与反馈能反映偏好、关系与天气差异。

## 11. 结论

本阶段的本质，不是换一套分数，而是把 judge 从“执行风险审查器”升级成“既看可落地性，也看计划质量”的正式评审器。

最关键的设计取舍是：

1. 保持 8 维结构稳定
2. 新增本地校准层
3. 把天气、关系、显式偏好正式纳入评审证据

这样既能提升用户体验，也能保证主链路继续稳定运行。
