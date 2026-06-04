# Iterationver64 计划Agent优化 小阶段1 时长建模层优化开发文档

更新时间：`2026-06-04`

## 1. 开发目标

本开发文档用于把“小阶段1：时长建模层优化”落到真实可执行的代码改造方案。

本小阶段只做一件事：

1. 把活动和餐饮时长从分散、粗糙的模板中抽离出来
2. 建立统一、可测试、可被 provider 复用的时长推断层

本小阶段开发完成后，必须立即进行：

1. 单元测试
2. 真实链路测试

并在通过后收口，不继续串入天气、评分或多段结构开发。

## 2. 开发原则

### 2.1 收敛性原则

本小阶段只允许修改以下能力范围：

1. 活动类型识别与时长推断
2. provider 对 `durationMinutes` 的赋值来源
3. 餐饮时长规则的轻量收口
4. 与时长推断直接相关的测试

明确不做：

1. 不改 planner 主结构
2. 不改 judge
3. 不改 orchestrator
4. 不改 execution
5. 不改天气
6. 不改评分公式

### 2.2 最小侵入原则

为了避免影响其他功能，本小阶段不应把大量逻辑散改到多个模块里。

建议方案是：

1. 新增统一时长模块
2. provider 只改为调用这个模块
3. planner 继续消费 `durationMinutes`，无需感知底层时长推断来源变化

这样能把改动控制在输入层。

## 3. 当前代码改造点

## 3.1 需要新增的模块

建议新增：

`src/agent/activity-duration.ts`

该模块负责：

1. 识别活动类别
2. 计算默认活动时长
3. 提供统一对外接口

建议导出以下能力：

1. `inferActivityDurationProfile(input)`
2. `inferActivityDurationMinutes(input)`
3. 可选：`inferActivityKind(input)`

### 输入建议

输入不应依赖某个单一 provider 类型，应做成 provider 无关的轻结构，例如：

1. `name`
2. `type`
3. `tags`
4. `suitableFor`
5. `ambienceTags`

### 输出建议

输出至少包含：

1. `kind`
2. `durationMinutes`
3. `reason`

其中 `reason` 主要用于测试和后续调试，不一定要进入最终用户展示。

## 3.2 需要改造的 provider

### AMap provider

改造文件：
[amap-provider.ts](G:\mtluo\MTHackson\runonwindows\src\providers\amap-provider.ts)

当前问题：

1. 活动时长基本是 `/公园|乐园|游乐/ ? 90 : 75`

改造要求：

1. 保留当前搜索和标签构造方式
2. 删除直接写死的 `75/90` 逻辑
3. 调用统一时长推断模块生成 `durationMinutes`

### global fallback provider

改造文件：
[global-fallback-provider.ts](G:\mtluo\MTHackson\runonwindows\src\providers\global-fallback-provider.ts)

当前问题：

1. park 给 `75`
2. 其他给 `90`

改造要求：

1. 保留当前 OSM 数据抓取方式
2. 删除粗粒度默认值
3. 调用统一时长推断模块生成 `durationMinutes`

### mock 数据与 mock provider

改造文件：

1. [mock-data.ts](G:\mtluo\MTHackson\runonwindows\src\providers\mock-data.ts)
2. [mock-provider.ts](G:\mtluo\MTHackson\runonwindows\src\providers\mock-provider.ts)

建议策略：

1. mock provider 不需要接统一推断模块
2. mock data 维持手工活动时长
3. 仅修正明显不合理值，保证整体趋势与统一规则一致

这样可以减少对现有 mock 手测基线的扰动。

## 3.3 餐饮时长模块收口

改造文件：
[meal-preference.ts](G:\mtluo\MTHackson\runonwindows\src\agent\meal-preference.ts)

当前情况：

1. 已经有分层，但规则还偏散

本小阶段要求：

1. 保留现有主接口 `getSuggestedMealDurationMinutes(...)`
2. 对内部分类规则做显式收口
3. 让餐饮时长层级更稳定清晰

建议目标值：

1. 火锅/烧烤/自助：`95`
2. 标准正餐：`80-90`
3. 快餐/简餐：`50`
4. 咖啡/茶/甜品/饮品：`40-45`

注意：

1. 本小阶段不做更复杂的“按人数动态增减”模型
2. 只做最小合理分层

## 4. 活动时长识别规则设计

## 4.1 识别优先级

为避免一个活动同时命中多个关键词，必须定义统一优先级。

建议优先级从高到低如下：

1. `ktv`
2. `movie`
3. `performance`
4. `museum_exhibition`
5. `playground_theme_park`
6. `aquarium_zoo_attraction`
7. `citywalk`
8. `arcade_mall_entertainment`
9. `sports`
10. `tea_house`
11. `park`
12. `workshop`
13. `cruise`
14. `generic_indoor`
15. `generic_outdoor`

目的：

1. 避免 “商场里的电影院” 被识别成 mall 而不是 movie
2. 避免 “KTV 商场店” 被识别成 mall 而不是 ktv

## 4.2 识别来源

识别必须综合以下字段，而不是只看 `type`：

1. `type`
2. `name`
3. `ambienceTags`
4. `suitableFor`
5. provider 原始标签文本

建议实现为统一拼接文本后做匹配。

## 4.3 关键词建议

### KTV

关键词：

1. `ktv`
2. `KTV`
3. `唱歌`
4. `歌城`
5. `量贩`
6. `包厢`

### 电影

关键词：

1. `电影`
2. `影院`
3. `影城`
4. `cinema`
5. `movie`

### 展览 / 博物馆 / 美术馆

关键词：

1. `博物馆`
2. `美术馆`
3. `展览`
4. `科技馆`
5. `museum`
6. `gallery`
7. `exhibition`

### 公园 / 散步

关键词：

1. `公园`
2. `park`
3. `garden`
4. `绿地`
5. `步道`

### citywalk / walk / outdoor_sightseeing

关键词：

1. `citywalk`
2. `walk`
3. `散步`
4. `逛街`
5. `步行街`
6. `老街`

### 游乐 / 亲子 / playground

关键词：

1. `playground`
2. `亲子`
3. `乐园`
4. `游乐`
5. `theme_park`
6. `water_park`

### 电玩城 / arcade / mall entertainment

关键词：

1. `arcade`
2. `电玩城`
3. `游戏厅`
4. `桌游`
5. `体验馆`

### 演出 / theatre / performance

关键词：

1. `剧场`
2. `剧院`
3. `演出`
4. `theatre`
5. `performance`

### 茶馆 / tea_house

关键词：

1. `茶馆`
2. `teahouse`
3. `tea house`
4. `茶室`

### 手作 / workshop

关键词：

1. `workshop`
2. `陶艺`
3. `手作`
4. `体验课`

### cruise

关键词：

1. `cruise`
2. `游船`
3. `游轮`
4. `船`

## 5. 推荐默认时长表

本小阶段建议直接落一个统一默认时长表：

1. `ktv`: `180`
2. `movie`: `120`
3. `performance`: `120`
4. `museum_exhibition`: `105`
5. `playground_theme_park`: `120`
6. `aquarium_zoo_attraction`: `120`
7. `citywalk`: `120`
8. `arcade_mall_entertainment`: `105`
9. `sports`: `90`
10. `tea_house`: `75`
11. `park`: `75`
12. `workshop`: `105`
13. `cruise`: `90`
14. `generic_indoor`: `90`
15. `generic_outdoor`: `75`

这个版本追求的是：

1. 先把大错纠正
2. 不追求一步到位的极细粒度拟真
3. 只要先摆脱 `75/90` 大面积模板化即可

## 6. 开发步骤

### 步骤 1

新增统一时长推断模块，并补单元测试。

### 步骤 2

将 AMap provider 切换到统一时长推断模块。

### 步骤 3

将 global fallback provider 切换到统一时长推断模块。

### 步骤 4

收口 `meal-preference.ts` 内部时长层级。

### 步骤 5

检查 mock 数据，仅做最小必要修正。

### 步骤 6

跑单元测试。

### 步骤 7

跑真实链路测试，验证典型场景。

## 7. 单元测试方案

建议新增或补充测试文件，例如：

1. `src/agent/activity-duration.test.ts`
2. `src/agent/meal-preference.test.ts`
3. provider 相关测试文件

至少覆盖以下断言：

1. 电影识别为 `movie` 且时长为 `120`
2. KTV 识别为 `ktv` 且时长为 `180`
3. 博物馆识别为 `museum_exhibition`
4. citywalk 识别为 `citywalk`
5. park 识别为 `park`
6. 未知室内活动走 `generic_indoor`
7. 未知户外活动走 `generic_outdoor`
8. 火锅/烧烤/自助时长高于普通正餐
9. 咖啡/甜品时长明显短于正餐

## 8. 真实测试方案

本小阶段完成后，必须至少做以下真实测试：

### 场景 1：电影

输入示例：

`今天下午两点到五点，我和一个朋友在上海市闵行区吴泾宝龙广场附近玩，先看电影再吃饭，在同一个商场里完成`

验收点：

1. 电影活动时长不再落到 `75/90`
2. 应明显接近完整观影时长

### 场景 2：KTV

输入示例：

`今天下午两点到八点，我和三个朋友在上海市虹桥天地商场附近玩，先去KTV再吃饭`

验收点：

1. KTV 活动时长应明显长于电影和普通轻活动
2. 不得继续被识别成短活动

### 场景 3：公园散步

输入示例：

`今天下午两点到五点，我和家人在附近公园散步再吃饭`

验收点：

1. 公园活动时长不应与 KTV、电影等长活动等同
2. 仍保持合理的中短时长

## 9. 风险与控制

### 风险一：时长识别误判

控制方式：

1. 采用优先级匹配
2. 先覆盖高价值类型
3. 加充足单测

### 风险二：provider 改造影响候选排序

控制方式：

1. 本小阶段不改排序公式
2. 只改 `durationMinutes`
3. 保持其他字段不动

### 风险三：mock 与真实 provider 表现割裂

控制方式：

1. mock 数据只做最小修正
2. 保持整体时长趋势一致

## 10. 完成标准

本小阶段开发完成时，必须满足：

1. 统一时长推断模块已落到代码
2. AMap 与 fallback provider 已接入统一时长逻辑
3. 餐饮时长层级已收口
4. 单元测试通过
5. 真实测试通过
6. 未影响现有主链路功能

## 11. 结论

这个小阶段必须做得小而实。

它不是为了追求一次性完成全部规划优化，而是先把最基础、最确定、最能直接提升时间轴真实性的那一层做好。只要这层收住，后续天气、评分和多段结构才有可靠基础。
