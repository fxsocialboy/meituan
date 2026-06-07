# Iterationver64 计划Agent优化 小阶段5-2 结构模板选择与自主规划开发文档

## 1. 文档目标

本文档用于把“小阶段 5-2 结构模板选择与自主规划需求”转化为可直接落地的工程方案。

本阶段开发原则：

1. 只增强 `plan agent` 的结构决策能力
2. 保持改动收敛，不同步展开 judge 体系重写
3. 先做结构选择，再做步骤组装
4. 允许最小兼容改动，但不扩散为全链路重构

---

## 2. 本阶段开发目标

本阶段需要完成以下工程目标：

1. 抽出独立的结构模板定义与结构选择逻辑
2. 让 planner 在拿到活动候选、餐厅候选后，先进行结构决策
3. 让结构决策显式消费：
   - 活动时长画像
   - 用户总时长
   - 用户显式偏好是否要求多个活动
   - 顺序偏好
4. 在不大改现有输出协议的前提下，为后续 5-3 的多 activity 输出做好中间层准备

---

## 3. 建议改动范围

建议本阶段主要改动以下文件或模块：

1. [planner.ts](G:\mtluo\MTHackson\runonwindows\src\agent\planner.ts)
2. 新增 [plan-structure.ts](G:\mtluo\MTHackson\runonwindows\src\agent\plan-structure.ts)
3. 视情况补充少量测试：
   - [planner-output.test.ts](G:\mtluo\MTHackson\runonwindows\tests\unit\planner-output.test.ts)
   - 新增 [plan-structure.test.ts](G:\mtluo\MTHackson\runonwindows\tests\unit\plan-structure.test.ts)

本阶段不建议直接大改：

1. judge 主流程
2. presenter 主流程
3. execution gate

---

## 4. 核心设计方案

### 4.1 新增结构模板枚举

建议新增结构模板枚举，收敛为固定集合：

1. `single_activity_then_meal`
2. `long_activity_then_meal`
3. `two_activities_then_meal`
4. `activity_meal_activity`

建议同时定义结构选择结果对象，例如：

1. `template`
2. `reason`
3. `wantsMultipleActivities`
4. `primaryActivityStrategy`
   - `fixed`
   - `stretch`
   - `pair_with_second_activity`

这样后续 planner 与测试都可以稳定消费。

### 4.2 新增结构选择模块

建议新增独立模块：

[plan-structure.ts](G:\mtluo\MTHackson\runonwindows\src\agent\plan-structure.ts)

职责：

1. 输入 intent
2. 输入候选活动列表
3. 输入活动时长画像
4. 输出选中的结构模板

不建议把结构选择散落在 `planner.ts` 中，因为：

1. 不利于单测
2. 不利于后续继续优化
3. 不利于日志解释为什么选了某种结构

### 4.3 用户“多安排几个活动”偏好的建模方案

本阶段不建议重做 intent schema，只做最小可落地建模。

优先使用以下两种来源：

1. 已解析的软偏好字段
   - 如已有 `softPreferences`、`keywords`、`rawText`
2. 基于 `rawText` / `keywords` 的轻量模式识别

建议先做一个轻量判断函数，例如：

1. `detectMultipleActivitiesPreference(intent)`

命中语义包括但不限于：

1. 多安排几个活动
2. 丰富一点
3. 不要太单一
4. 多逛几个地方
5. 多玩一会儿

输出仅为布尔或低维标志，例如：

1. `wantsMultipleActivities: boolean`

这样可以最小化对上游解析模块的侵入。

### 4.4 结构选择规则建议

建议结构规则采用显式 if/else 策略，不引入复杂打分器。

可按以下顺序判断：

1. 先判断总时长窗口
2. 再判断是否存在用户显式“多活动”偏好
3. 再判断核心活动是否刚性
4. 再判断核心活动是否适合拉长
5. 最后决定使用哪种结构模板

建议的收敛规则：

1. 若总时长 `<= 4h`
   - 默认 `single_activity_then_meal`
   - 若用户强烈要求多个活动，且存在轻量第二活动空间，则允许 `activity_meal_activity`
2. 若总时长 `> 4h && <= 6h`
   - 若核心活动可拉长，优先 `long_activity_then_meal`
   - 若用户明确要求多个活动，优先 `two_activities_then_meal` 或 `activity_meal_activity`
   - 若核心活动刚性且不可拉长，优先补第二活动
3. 若总时长 `> 6h`
   - 不应默认继续 `single_activity_then_meal`
   - 若核心活动高弹性，优先 `long_activity_then_meal`
   - 若核心活动刚性，优先 `two_activities_then_meal`

### 4.5 核心活动识别与结构协同

本阶段建议基于现有 `intent.request.activityCategories` 和候选活动画像，做一个最小的“核心活动类型推断”。

例如：

1. 用户明确说看电影，则核心活动视为 `movie`
2. 用户明确说去 KTV，则核心活动视为 `ktv`
3. 用户明确说逛展，则核心活动视为 `museum_exhibition`

结构选择时：

1. `movie`、`performance`
   - 默认不可拉长
   - 长窗口优先补第二活动
2. `ktv`
   - 优先允许长活动结构
3. `museum_exhibition`、`citywalk`、`park`
   - 可拉长，也可与第二活动配对

### 4.6 顺序偏好落地方案

本阶段只做最小顺序消费，不重做复杂排序器。

建议基于已有字段或原始文本轻量判断：

1. `先玩后吃`
2. `先吃后玩`
3. `吃完再逛`

若命中：

1. 默认先玩后吃时
   - `single_activity_then_meal`
   - `long_activity_then_meal`
   - `two_activities_then_meal`
2. 明确提到饭后继续活动时
   - 优先 `activity_meal_activity`

---

## 5. 与 planner 的集成方案

### 5.1 当前 planner 集成位置

建议在 `generatePlans()` 主流程中，完成候选检索后、生成 draft plan 前接入结构选择步骤。

建议流程变为：

1. 解析并修正 intent
2. 获取天气上下文
3. 搜索活动与餐厅候选
4. 计算活动画像与结构选择结果
5. 将结构结果传入 planning agent 或 draft plan 组装逻辑
6. 再进行后续 normalize / evaluate / judge 链路

### 5.2 本阶段对 planner 的收敛落地

本阶段不建议直接完整放开多活动步骤输出。

因此建议 5-2 先完成以下两件事：

1. planner 已能选出结构模板
2. planner 已能把该模板作为生成约束传入 planning agent

也就是说，本阶段重点是：

1. “会选”
2. “会传”

而不是立刻把所有模板都完整渲染成多 activity 输出。

完整多 activity 步骤输出，留在 5-3 实施。

### 5.3 对 LLM planning agent 的约束注入

如果 `runPlanningAgent()` 仍由 LLM 负责生成 draft plan，则本阶段建议把结构模板作为显式约束传给 planning prompt。

例如增加类似约束语义：

1. 当前模板为 `long_activity_then_meal`
2. 当前模板为 `two_activities_then_meal`
3. 当前请求明确希望多个活动

这样可以先让 LLM 在受控结构内生成草案，而不是让主程序直接承担全部复杂拼装。

这是本阶段最收敛、最符合现有架构的做法。

---

## 6. 日志与可解释性要求

由于本阶段是“planner 自主结构决策”的第一次引入，建议同步增加最小日志可观察性。

至少记录：

1. 本次选中的结构模板
2. 是否识别到用户想要多个活动
3. 核心活动类型
4. 选择结构的原因摘要

这有助于后续排查：

1. 为什么仍然是单活动
2. 为什么没有补第二活动
3. 为什么把 KTV 拉长而不是补第二活动

---

## 7. 测试方案

### 7.1 单元测试

建议新增独立测试文件：

[plan-structure.test.ts](G:\mtluo\MTHackson\runonwindows\tests\unit\plan-structure.test.ts)

至少覆盖以下场景：

1. 短窗口默认选择 `single_activity_then_meal`
2. 长窗口 + 高弹性核心活动，选择 `long_activity_then_meal`
3. 长窗口 + 刚性电影活动，选择 `two_activities_then_meal` 或非长活动模板
4. 命中“多安排几个活动”偏好时，模板从默认单活动切换为多活动倾向
5. 命中“饭后继续逛”时，选择 `activity_meal_activity`

### 7.2 planner 级单测

在 [planner-output.test.ts](G:\mtluo\MTHackson\runonwindows\tests\unit\planner-output.test.ts) 中补充：

1. 结构模板结果被 planner 正确消费
2. 电影场景不会误判为长活动模板
3. KTV / 展览场景会触发长活动模板倾向

### 7.3 回归验证

必须跑：

1. `npm test`
2. `npm run build`

以确保：

1. judge 链路不回归
2. CLI/Chat 展示不回归
3. confirm/status 不回归

### 7.4 真实测试建议

若本阶段代码开发完成，可优先手测以下输入：

1. `今天下午两点到八点，我和三个朋友去上海市虹桥天地附近玩，先去KTV再吃饭`
2. `今天下午两点到七点，我和女朋友去上海市人民广场玩，我想看电影和吃饭，行程丰富一点`
3. `今天下午三点到八点，我和一个朋友去吴泾宝龙广场附近玩，多安排几个活动`
4. `今天下午两点到六点，我和朋友去人民广场附近玩，吃完饭后再逛一下`

本阶段真实测试关注点不是 judge 是否满分，而是：

1. planner 是否开始显式体现结构差异
2. 用户的“多活动偏好”是否被规划层识别

---

## 8. 风险与控制

### 8.1 风险一：结构选择做得太激进

风险：

1. 过早放开多活动结构
2. 导致 judge、presenter、execution 侧兼容压力过大

控制方式：

1. 本阶段只完成结构选择与约束传递
2. 多 activity 完整输出留在 5-3

### 8.2 风险二：用户偏好识别侵入过大

风险：

1. 为了识别“多安排几个活动”去重做 intent schema
2. 改动面扩散到解析主链路

控制方式：

1. 优先基于 `rawText`、`keywords`、已有偏好字段做轻量识别
2. 先做布尔级偏好，不做复杂强度建模

### 8.3 风险三：结构规则不透明，难以调试

风险：

1. 规则散落在 planner 中
2. 出现误判时难以定位原因

控制方式：

1. 独立出 `plan-structure.ts`
2. 给结构选择结果加 reason
3. 补独立单测

---

## 9. 开发完成标准

本阶段开发完成必须同时满足：

1. 已新增独立结构模板与结构选择模块
2. planner 能在生成计划前完成结构判断
3. “多安排几个活动”类偏好已能影响结构模板选择
4. 单测通过
5. 全量测试通过
6. 构建通过
7. 不破坏现有 judge / presenter / execution 主链路

---

## 10. 结论

小阶段 5-2 的本质，是把 `plan agent` 从“只会算单个活动时长”推进到“会先决定该怎么组织这次出行结构”。

这一阶段的代码落地必须保持克制：

1. 先建立结构模板和结构选择器
2. 先让 planner 学会识别“长活动”与“多活动”倾向
3. 先把用户“多安排几个活动”的偏好正式接入结构决策

等这一步稳定后，再进入 5-3，把多 activity 输出与下游兼容真正落到代码与主链路上。
