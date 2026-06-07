# Iterationver64 阶段二 Pre-Judge 证据层开发计划

更新时间：`2026-06-04`

---

## 1. 文档目标

本文档用于给出阶段二的详细开发计划。

阶段二对应的需求目标是：

**实现独立的 Pre-Judge 证据层，把现有计划和工具信号整理成结构化证据输出。**

本开发计划只服务于阶段二，不提前实现：

1. Judge Agent
2. Planner-Judge-Replan 编排闭环
3. Execution Gate
4. CLI / Chat 展示接入

---

## 2. 阶段二开发范围

本阶段建议把改动控制在以下范围内：

### 2.1 新增文件

1. `src/agent/plan-prejudge.ts`
2. 视需要新增 `src/domain/plan-prejudge.ts`
3. `tests/unit/plan-prejudge.test.ts`

### 2.2 允许复用和读取的现有文件

1. `src/agent/planner.ts`
2. `src/tools/check-fit.ts`
3. `src/tools/check-availability.ts`
4. `src/tools/check-queue.ts`
5. `src/providers/index.ts`
6. `src/domain/itinerary.ts`
7. `src/domain/intent.ts`
8. `src/domain/plan-judgement.ts`
9. `src/agent/plan-judgement-policy.ts`

### 2.3 尽量不改的文件

1. `src/chat/router.ts`
2. `src/cli/index.ts`
3. `src/agent/executor.ts`
4. `src/agent/planning-agent.ts`

阶段二应尽量保持主链路不动，只补独立证据层。

---

## 3. 阶段二开发目标拆解

建议拆成五个小步骤执行：

1. 步骤一：定义 Pre-Judge 证据结构
2. 步骤二：实现核心步骤与硬约束检查
3. 步骤三：实现资源、队列、转场与时长证据整理
4. 步骤四：实现适配性与 fallback 证据整理
5. 步骤五：补齐单元测试

这样拆分的原因是：

1. 先定输出结构，再做计算逻辑
2. 先做硬性检查，再做质量型证据
3. 先做可确定信号，再做边界和兜底

---

## 4. 步骤一：定义 Pre-Judge 证据结构

## 4.1 目标

先明确 Pre-Judge 的输出结构，避免实现时一边写逻辑一边发明字段。

## 4.2 推荐实现方式

建议新增：

1. `src/domain/plan-prejudge.ts`

如果团队当前更偏向把小结构放在 agent 文件里，也可以先放在 `src/agent/plan-prejudge.ts` 中导出类型，但从后续 Judge 复用看，更建议独立到 `domain`。

## 4.3 必须定义的内容

### A. 风险等级枚举

建议定义：

1. `low`
2. `medium`
3. `high`

用于：

1. `queueRiskLevel`
2. `transferRiskLevel`

### B. 适配枚举

建议定义：

1. `good`
2. `borderline`
3. `bad`
4. `unknown`

用于：

1. `childFit`
2. `dietaryFit`
3. `socialFit`
4. `distanceFit`

### C. 时长匹配枚举

建议定义：

1. `good`
2. `short`
3. `long`
3. `unknown`

### D. fallback 覆盖枚举

建议定义：

1. `good`
2. `weak`
3. `none`

### E. `PreJudgeEvidence` 主结构

必须至少包含：

1. `planId`
2. `hardConstraintViolations`
3. `missingCoreSteps`
4. `activityAvailable`
5. `restaurantAvailable`
6. `queueRiskLevel`
7. `transferRiskLevel`
8. `durationFit`
9. `distanceFit`
10. `childFit`
11. `dietaryFit`
12. `socialFit`
13. `fallbackCoverage`

必要时可补：

1. `notes`
2. `evidenceWarnings`
3. `unknownSignals`

但必须保持最小必要原则。

## 4.4 完成标志

1. `PreJudgeEvidence` 结构被正式定义
2. 后续逻辑可以围绕它稳定产出结果

---

## 5. 步骤二：实现核心步骤与硬约束检查

## 5.1 目标

先把最确定、最关键、最适合作为一票否决输入的证据做出来。

## 5.2 必做内容

### A. 核心步骤检查

必须检查：

1. 是否存在 `activity` step
2. 是否存在 `meal` step

并生成：

1. `missingCoreSteps`
2. 必要时加入 `hardConstraintViolations`

### B. 硬约束违背整理

必须把 plan 和 intent 的显式冲突整理成结构化字符串或稳定 code 列表。

优先覆盖：

1. 室内/室外硬偏好冲突
2. 明显距离超出要求
3. 明显活动结构不满足“活动 + 用餐”
4. 明显不适合儿童或饮食限制

### C. 明确 unknown 处理策略

如果当前证据不足以判断，不允许伪造肯定结论。

例如：

1. 不知道儿童适配时，输出 `unknown`
2. 不知道饮食适配时，输出 `unknown`

## 5.3 推荐实现方式

在 `plan-prejudge.ts` 中先落一批纯函数：

1. `hasActivityStep(...)`
2. `hasMealStep(...)`
3. `collectHardConstraintViolations(...)`
4. `resolveMissingCoreSteps(...)`

这些函数优先保持无副作用。

## 5.4 完成标志

1. 缺活动或缺用餐的计划能稳定识别
2. 最基础硬约束冲突能稳定落成 evidence

---

## 6. 步骤三：实现资源、队列、转场与时长证据整理

## 6.1 目标

把计划可执行性相关的主要信号从工具层与 planner 逻辑中抽出来，形成稳定证据。

## 6.2 必做内容

### A. 活动/餐厅 availability 整理

必须输出：

1. `activityAvailable`
2. `restaurantAvailable`

优先复用：

1. `checkActivityAvailability`
2. `checkRestaurantAvailability`

### B. queue 风险整理

必须输出：

1. `queueRiskLevel`

优先复用：

1. `checkQueue`

并定义风险映射规则，例如：

1. 低风险
2. 中风险
3. 高风险

该规则必须写死在代码里，不允许留成模糊口径。

### C. transfer 风险整理

必须输出：

1. `transferRiskLevel`

优先复用 planner 中已存在的 transit / distance / transfer 相关逻辑，避免新起一套规则。

### D. durationFit 整理

必须输出：

1. `durationFit`

用于表达：

1. 当前计划总时长与用户目标时长是否匹配
2. 当前活动 + 用餐 + 转场是否明显偏短或偏长

## 6.3 推荐实现方式

建议新增一批辅助函数：

1. `resolveActivityAvailabilitySignal(...)`
2. `resolveRestaurantAvailabilitySignal(...)`
3. `resolveQueueRiskLevel(...)`
4. `resolveTransferRiskLevel(...)`
5. `resolveDurationFit(...)`

## 6.4 完成标志

1. 可执行性相关关键信号能稳定产出
2. 输出结果不依赖 LLM
3. 风险映射规则清晰可测

---

## 7. 步骤四：实现适配性与 fallback 证据整理

## 7.1 目标

补齐个性化与稳健性相关的证据，让后续 Judge 不只会看到“可执行”，还能看到“是否适合这拨人”。

## 7.2 必做内容

### A. childFit

优先复用：

1. 活动 `ageSuitabilityTags`
2. plan / intent 中儿童年龄信息
3. `checkActivityFit` 的结果信号

### B. dietaryFit

优先复用：

1. `checkRestaurantFit`
2. 餐厅 `dietaryTags`
3. intent/groupProfile 中饮食信息

### C. socialFit

优先复用：

1. activity / restaurant 的 `suitableFor`、`ambienceTags`
2. intent 中 groupType、socialNotes

### D. distanceFit

优先结合：

1. 活动距离
2. 餐厅距离
3. maxDistanceKm
4. 用户“别太远/附近”的要求

### E. fallbackCoverage

优先结合：

1. `backupTargetIds`
2. planner 结果中的 fallback summary
3. 活动/餐厅备选是否存在

## 7.3 推荐实现方式

建议新增辅助函数：

1. `resolveChildFit(...)`
2. `resolveDietaryFit(...)`
3. `resolveSocialFit(...)`
4. `resolveDistanceFit(...)`
5. `resolveFallbackCoverage(...)`

## 7.4 完成标志

1. 适配性和稳健性证据都能稳定输出
2. `good / borderline / bad / unknown` 等结果有清晰映射依据

---

## 8. 步骤五：补齐单元测试

## 8.1 目标

在阶段二就把 `Pre-Judge` 的主要证据计算逻辑覆盖住，避免阶段三接 Judge 时才暴露基础问题。

## 8.2 必须覆盖的测试点

### A. 核心结构检查

至少覆盖：

1. 有活动 + 用餐 -> `missingCoreSteps = false`
2. 缺活动 -> `missingCoreSteps = true`
3. 缺用餐 -> `missingCoreSteps = true`

### B. 资源与风险信号

至少覆盖：

1. activityAvailable true/false
2. restaurantAvailable true/false
3. queueRiskLevel low/medium/high
4. transferRiskLevel low/medium/high
5. durationFit good/short/long

### C. 适配性信号

至少覆盖：

1. childFit good/bad/unknown
2. dietaryFit good/bad/unknown
3. socialFit good/borderline/unknown
4. distanceFit good/borderline/bad

### D. fallback 证据

至少覆盖：

1. 有充分备选 -> `good`
2. 只有弱备选 -> `weak`
3. 无备选 -> `none`

## 8.3 测试文件建议

建议新增：

1. `tests/unit/plan-prejudge.test.ts`

如果实现中拆出较多纯函数，也可在一个测试文件中按 describe 分组，不必过早把测试文件拆太多。

---

## 9. 阶段二开发顺序建议

建议严格按以下顺序实施：

1. 先定义 `PreJudgeEvidence` 结构
2. 先做最硬的结构检查和硬约束检查
3. 再做 availability / queue / transfer / duration
4. 再做 child / dietary / social / distance / fallback
5. 最后补测试

不建议的顺序：

1. 先做很复杂的适配性推断
2. 最后才定义 evidence schema

原因是：

阶段二最重要的是先把“Judge 能依赖什么证据”这件事定下来。

---

## 10. 风险点与控制

## 10.1 风险一：重复实现 planner 规则

控制方式：

1. 优先抽取和复用已有 planner 逻辑
2. 只在确有必要时新增辅助函数
3. 不重新发明另一套转场、时长、风险算法

## 10.2 风险二：字段过多，提前长成完整 Judge 结果

控制方式：

1. 只保留 evidence 层需要的字段
2. 不提前加入 decision、totalScore、plannerFeedback

## 10.3 风险三：unknown 情况被错误硬判

控制方式：

1. 明确 unknown 合法存在
2. 没证据时不伪造 good
3. 测试覆盖 unknown 分支

## 10.4 风险四：过早接入主链路导致回归

控制方式：

1. 阶段二先只做独立模块
2. 不改 chat / CLI / executor 主流程
3. 先把 unit tests 做扎实

---

## 11. 阶段二交付标准

阶段二交付完成后，应当满足以下标准：

1. 新增独立的 `plan-prejudge` 模块。
2. 如有必要，新增独立的 `plan-prejudge` domain 结构文件。
3. 新增 `tests/unit/plan-prejudge.test.ts`。
4. Pre-Judge 能产出稳定结构化 evidence。
5. 阶段二不改主链路行为。

---

## 12. 阶段二完成后的状态

阶段二完成后，系统应处于这样一个状态：

1. 评判体系已经有了领域模型和 policy
2. 计划也已经能被整理成结构化证据
3. 下一步只差把这些证据正式喂给 Judge Agent

也就是说，阶段二完成后的系统还没有真正“评审”，但已经具备：

**把 Planner 输出变成 Judge 可消费证据输入的能力。**

---

## 13. 一句话结论

阶段二的开发重点不是生成结论，而是先把“计划事实”做扎实；只有结构化证据先站住，后续 Judge 的多维评判才不会沦为只看文案的主观判断。
