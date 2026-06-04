# Iterationver64 KTV需求解析缺陷修复开发文档
更新时间：`2026-06-04`

---

## 1. 文档目标

本文档用于定义 `KTV` 需求解析缺陷的最小修复方案。

目标只有一个：

**以最小代码改动，修复“想去 KTV”无法被系统正确解析并传递到规划活动检索层的问题。**

本文档不覆盖：

1. KTV 执行能力增强
2. KTV 展示增强
3. KTV 候选排序优化
4. Judge / PreJudge 规则扩展
5. Planner-Judge-Replan 闭环调整

---

## 2. 缺陷定位

结合现有实现，问题落在三个连续层次上。

### 2.1 领域层缺失正式类别

文件：

- `src/domain/intent.ts`

当前 `activityCategorySchema` 中没有 `ktv`。

结果：

1. KTV 无法成为合法的结构化活动类别
2. 解析层即使识别出 KTV，也没有标准枚举可写入

### 2.2 解析层缺少 KTV 映射

文件：

- `src/tools/parse-intent.ts`

当前 `detectStructuredPreferences(...)` 已支持：

1. `movie`
2. `shopping`
3. `park`
4. `arcade`
5. `performance`

但没有支持：

1. `ktv`
2. `唱歌`
3. `歌城`
4. `量贩KTV`

结果：

KTV 只能残留在原始文本、关键词或 `socialNotes` 中，不能进入正式 `activityCategories`。

### 2.3 检索层没有按 KTV 召回候选

文件：

- `src/providers/amap-provider.ts`

当前 `listActivities(...)` 使用固定关键词集合发起检索，如：

1. 博物馆
2. 美术馆
3. 公园
4. 乐园
5. 剧场
6. 影院
7. 商场

没有 KTV 相关关键词。

结果：

即使上游文本里已经出现 KTV，活动检索也不会专门按 KTV 方向召回候选。

---

## 3. 最小修复原则

本次修复遵循以下原则。

### 原则 1：只补链路，不重构体系

只补齐：

1. 结构化类别
2. KTV 表达识别
3. KTV 检索关键词承接

不重构整个活动偏好体系。

### 原则 2：不扩散到后续模块

不修改：

1. `plan-prejudge.ts`
2. `plan-judge.ts`
3. `executor.ts`
4. `presenters.ts`

除非编译或测试要求，否则不碰这些模块。

### 原则 3：优先保证“能被识别并进入检索”

本次修复的成功标准不是“规划结果一定最优”，而是：

**KTV 需求不能在解析前半段丢失。**

---

## 4. 开发范围

## 4.1 需要修改的文件

1. `src/domain/intent.ts`
2. `src/tools/parse-intent.ts`
3. `src/providers/amap-provider.ts`

## 4.2 需要新增或补充的测试

建议至少补：

1. `tests/unit/parse-intent.test.ts`
2. 如有必要，补一个 provider 或 planner 侧的定向单测

---

## 5. 详细开发方案

## 5.1 修改一：为活动类别新增 `ktv`

文件：

- `src/domain/intent.ts`

修改内容：

在 `activityCategorySchema` 中新增：

- `ktv`

目的：

1. 让 KTV 成为合法结构化活动类别
2. 让解析层和后续链路有统一枚举值可写

这是整个修复的前置条件。

---

## 5.2 修改二：在解析层识别 KTV 相关表达

文件：

- `src/tools/parse-intent.ts`

修改位置：

- `detectStructuredPreferences(rawText)`

新增识别规则：

当命中以下表达时：

1. `ktv`
2. `KTV`
3. `唱歌`
4. `歌城`
5. `量贩KTV`

执行：

1. `activityCategories.add("ktv")`
2. 可选增加一个硬约束，例如 `activity_category:ktv`

建议保持与现有 `movie / walk / shopping` 规则风格一致，不额外引入新的复杂数据结构。

---

## 5.3 修改三：活动检索层补 KTV 检索关键词

文件：

- `src/providers/amap-provider.ts`

修改位置：

- `listActivities(query)`

当前问题是活动关键词集合固定，且不消费 KTV 意图。

最小修复做法：

当以下任一条件满足时：

1. `query.keywords` 中包含 `ktv / KTV / 唱歌 / 歌城`
2. 或后续实现能从 query 中直接感知 `ktv` 偏好

则在活动关键词列表前置插入：

1. `KTV`
2. `量贩KTV`
3. `歌城`

前置插入而不是尾部追加，原因是：

1. 最小改动下可提升 KTV 召回概率
2. 不需要改评分体系
3. 不需要改 planner prompt

---

## 5.4 可选但仍然收敛的微增强

如果改动量可接受，可以顺手在：

- `src/providers/amap-provider.ts`

的 `buildActivityTags(...)` 中补 KTV 类型识别，使 KTV 候选更容易带上：

1. `friends`
2. `indoor`
3. `date-night`

但这一步不是本次最小修复的强制项。

如果时间紧或想绝对收敛，可以先不做。

---

## 6. 明确不做的实现

为防止开发扩散，本次明确不做：

1. 不新增 `KTVBookingSummary` 相关展示逻辑
2. 不改 `executor.ts` 的 KTV 执行输出
3. 不新增 KTV 专属 fit 函数
4. 不新增 KTV 专属 Judge 评分逻辑
5. 不把活动检索改造成完全动态关键词系统
6. 不重写 planner prompt

---

## 7. 测试方案

## 7.1 单元测试重点

### 测试 A：解析层能识别 KTV

输入示例：

`今天下午两点，3个朋友，在吴泾宝龙广场附近玩4小时，我想去ktv再吃饭`

断言：

1. `activityCategories` 包含 `ktv`

### 测试 B：连续 revision 能识别 KTV

输入示例：

`活动上我想去ktv`

在连续上下文合并后，断言最终结构化输入中：

1. `activityCategories` 包含 `ktv`

### 测试 C：检索层收到 KTV 关键词

如果测试方便，可通过 mock provider 或 spy 断言 KTV 相关检索关键词被加入活动检索集合。

---

## 7.2 回归测试重点

必须确认以下既有场景不被破坏：

1. `我想看电影`
2. `我想散步`
3. `我想逛街`
4. 家庭亲子场景
5. 情侣电影场景

原因是本次修改集中在活动类别和活动检索层，容易对其他活动类型产生误伤。

---

## 8. 交付标准

修复完成后，需满足以下交付标准：

1. `src/domain/intent.ts` 已正式支持 `ktv`
2. `src/tools/parse-intent.ts` 能识别 `ktv / 唱歌 / 歌城 / 量贩KTV`
3. `src/providers/amap-provider.ts` 能在 KTV 意图下尝试按 KTV 关键词召回候选
4. 补齐相应单测
5. 全量测试通过
6. 真实手测中，“我想去ktv”不再在解析前半段丢失

---

## 9. 一句话结论

这次开发不是要“新增完整 KTV 功能”，而是：

**用最小修改，把 KTV 从自由文本里的弱信号，提升为系统可识别、可传递、可检索的正式活动偏好。**
