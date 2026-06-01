# Iterationver529 关键槽位缺失误规划修复开发计划

## 1. 开发目标

围绕“关键槽位缺失时误进入规划”的问题，完成一次收敛式修复。

本轮开发后的目标状态：

1. 关键槽位缺失时，统一走澄清链路。
2. 模糊地点与错误地点解析被拦截。
3. 历史 / agenda / 偏好不会再偷偷把关键槽位补成“已满足”。
4. 规划器只接收已经达到最小可规划条件的 intent。

## 2. 总体策略

本轮不从规划器往后修，而是从解析前门开始修。

修复顺序：

1. 先修缺失字段计算与 blocking 规则。
2. 再修历史、agenda、上下文的补全边界。
3. 再修地点歧义与占位词拦截。
4. 最后补单元测试、真实测试和手测文档。

## 3. 具体开发阶段

### Phase A：梳理关键槽位来源与 blocking 规则

目标：

把“字段有值”与“字段可用于规划”区分开。

工作内容：

1. 检查 `parse-intent.ts` 中 `computeCandidateMissingFields`、`resolveMissingFields`、`blockingFields` 的生成逻辑。
2. 为关键槽位建立“可信来源”概念。
3. 若关键槽位仅来自历史、agenda、默认值、模糊占位词，则不视为已满足。

重点文件：

1. `src/tools/parse-intent.ts`
2. `src/agent/input-gateway.ts`

预期结果：

1. `needsReview` 与 `clarificationMissingFields` 不再被虚假清空。
2. 关键槽位未明确时，不再返回 `ready`。

### Phase B：收紧 location 补全边界

目标：

禁止错误地点自动变成真实锚点。

工作内容：

1. 拦截占位词，如 `待确定`、`未定`、`附近`、`nearby` 等，不允许进入地理解析。
2. 若用户输入的地点文本存在明显歧义，则进入 location clarification。
3. 对解析结果与显性城市语义冲突的情况，改为强制澄清。

重点文件：

1. `src/tools/parse-intent.ts`
2. 可能少量涉及 provider 输入校验

预期结果：

1. 不再出现把 `待确定` 解析成实体地点。
2. `南京东路` 这类歧义地名不会直接出方案。

### Phase C：收紧人数 / 同行结构自动补全

目标：

防止规则默认把“朋友”“出去玩”之类弱表达升级为可执行群体画像。

工作内容：

1. 审查 `inferGroupProfileFromRawText` 的默认推断。
2. 区分“可推测场景类型”和“已确认群体人数”。
3. 若只是识别到 `friends / couple / family` 大类，但人数不明确，则保留 `group_size` 缺失。

重点文件：

1. `src/tools/parse-intent.ts`

预期结果：

1. `今天下午在上海交通大学附近玩` 不再直接视为可规划。
2. `我和女朋友今晚约会` 可识别为 couple，但若地点和时长未给，仍继续追问。

### Phase D：限制时间 / 时长从历史与 agenda 直接解阻塞

目标：

确保时间和时长不会被偷偷继承成当前请求已确认值。

工作内容：

1. 审查 `inferStartTimeFromAgenda`、`inferDurationFromAgenda`、`inferStartTimeFromHistory`、`inferDurationFromHistory`。
2. 将这些推断值降级为“建议值”或“候选值”，不直接清除 blocking。
3. 对当前请求未明确给出的时间 / 时长，继续保留澄清。

重点文件：

1. `src/tools/parse-intent.ts`
2. 可能涉及输出提示文案

预期结果：

1. 不再出现“用户没说时长，但系统直接补成 4-6 小时并开跑”。
2. 不再出现“缺时间时直接进入规划器失败”。

### Phase E：统一澄清优先级与错误出口

目标：

把当前不稳定的“有时追问、有时报规划失败”统一成自然澄清。

工作内容：

1. 保证 `input-gateway` 在关键槽位未满足时优先返回 `needs_clarification`。
2. 避免规划器底层错误直接暴露给用户，尤其是明显属于前置参数缺失的情况。
3. 保证 CLI `plan --request` 也遵循同一规则。

重点文件：

1. `src/agent/input-gateway.ts`
2. 如有必要，少量触及 `src/cli/index.ts`

预期结果：

1. `A resolved location is required before generating nearby plans.` 这类文案不再直接出现给终端用户。
2. 转而输出明确的澄清问题。

## 4. 测试计划

### 4.1 单元测试

重点补充：

1. 缺地点时必须 `needs_clarification`
2. 缺人数时必须 `needs_clarification`
3. 缺开始时间 / 时长时必须 `needs_clarification`
4. 占位地点不得被 geocode
5. 模糊地名不得直接进入规划
6. 历史 / agenda 不能直接清空关键 blocking fields

建议测试文件：

1. `tests/unit/parse-intent.test.ts`
2. `tests/unit/input-gateway.test.ts`
3. 如有必要新增 `tests/unit/parse-intent-blocking.test.ts`

### 4.2 真实联调测试

至少复测以下输入：

1. `我今天和朋友出去玩`
2. `今天想出去玩`
3. `今天下午和老婆孩子出去玩`
4. `我和女朋友今晚约会`
5. `今天下午在上海交通大学附近玩`
6. `和朋友在上海交通大学闵行校区附近吃饭`
7. `今天晚上和朋友在南京东路附近玩`
8. `和朋友在附近玩`

期望：

1. 前 7 个用例必须以澄清为主，不能直接规划或直接报规划失败。
2. 第 8 个用例继续保持正确的 location clarification。

## 5. 风险与控制

### 风险 1：修得过严，导致正常请求也被频繁追问

控制方式：

1. 仅对关键槽位提高门槛。
2. 对已明确给出地点、时间、人数的完整输入保持现有直达规划能力。

### 风险 2：影响多轮上下文继承

控制方式：

1. 只限制“初始请求的关键槽位解阻塞”。
2. 已在多轮澄清中由用户明确补充的字段，仍视为当前请求有效字段。

### 风险 3：影响后续规划质量优化阶段

控制方式：

1. 本轮只修解析门槛和澄清前门。
2. 不改规划器评分策略和候选组合策略。

## 6. 完成标志

满足以下条件即可视为本轮完成：

1. 关键槽位缺失输入不再直接出方案。
2. 关键槽位缺失输入不再直接进入规划器报错。
3. 模糊地点不会被错误当作可执行锚点。
4. 真实联调用例通过。
5. 补齐测试文档与手测说明。

## 7. 一句话总结

> 本轮开发的重点，是把“先问清楚再规划”这条底层规则做稳，而不是继续让系统靠猜测往前冲。
