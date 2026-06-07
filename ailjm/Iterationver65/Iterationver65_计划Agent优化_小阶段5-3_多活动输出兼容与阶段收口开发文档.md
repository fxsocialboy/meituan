# Iterationver65 计划Agent优化 小阶段5-3 多活动输出兼容与阶段收口开发文档

## 1. 文档目标

本文档用于把 5-3 小阶段“多活动输出兼容与阶段收口”的需求，拆解为可真实落地的工程方案。

本阶段开发原则：

1. 以 planner 为主，做受控的多 activity 输出
2. 只对下游做最小兼容适配
3. 保持阶段 5 的整体收敛性
4. 以“主链路稳定运行”为最高约束

---

## 2. 本阶段开发目标

本阶段需要完成以下工程目标：

1. 让 planner 真正输出多个 `activity` steps
2. 让 5-2 的结构模板不再只存在于决策层和 prompt 中，而是体现在实际计划结果中
3. 对 judge / prejudge / presenter / execution 做最小兼容改造
4. 完成阶段 5 全面测试与收口

---

## 3. 建议改动范围

本阶段建议重点改动以下文件：

1. [planner.ts](G:\mtluo\MTHackson\runonwindows\src\agent\planner.ts)
2. [planning-agent.ts](G:\mtluo\MTHackson\runonwindows\src\agent\planning-agent.ts)
3. [plan-prejudge.ts](G:\mtluo\MTHackson\runonwindows\src\agent\plan-prejudge.ts)
4. [plan-judge.ts](G:\mtluo\MTHackson\runonwindows\src\agent\plan-judge.ts)
5. [cli/presenters.ts](G:\mtluo\MTHackson\runonwindows\src\cli\presenters.ts)
6. 视情况检查：
   - [executor.ts](G:\mtluo\MTHackson\runonwindows\src\agent\executor.ts)
   - [agenda-service.ts](G:\mtluo\MTHackson\runonwindows\src\agent\agenda-service.ts)
   - [lifecycle-service.ts](G:\mtluo\MTHackson\runonwindows\src\agent\lifecycle-service.ts)

测试文件建议重点补充：

1. [planner-output.test.ts](G:\mtluo\MTHackson\runonwindows\tests\unit\planner-output.test.ts)
2. [plan-prejudge.test.ts](G:\mtluo\MTHackson\runonwindows\tests\unit\plan-prejudge.test.ts)
3. [plan-judge.test.ts](G:\mtluo\MTHackson\runonwindows\tests\unit\plan-judge.test.ts)
4. [cli-presenters.test.ts](G:\mtluo\MTHackson\runonwindows\tests\unit\cli-presenters.test.ts)
5. [cli-cross-process-confirm.test.ts](G:\mtluo\MTHackson\runonwindows\tests\integration\cli-cross-process-confirm.test.ts)

---

## 4. 核心设计方案

### 4.1 继续沿用现有 steps 协议，不新增大规模协议

本阶段不建议新造复杂协议。

建议继续沿用当前 `steps` 协议，只允许以下变化：

1. 一个 plan 中可以有多个 `activity`
2. 相邻活动或活动与餐之间，继续自动生成 `transit`
3. `meal` 仍保持一个主餐步骤
4. `add_on` 继续保留为可选轻量尾部能力

这样能最大程度降低对 judge、presenter、execution 的冲击。

### 4.2 planner 的多 activity 输出策略

本阶段不建议把所有组合都交给 LLM 自由发挥。

建议策略：

1. planner 先完成结构模板选择
2. 再把结构模板作为强约束传入 planning agent
3. 对 planning agent 返回的 steps 做本地规范化与补齐

这样实现上仍然延续现有架构，但输出控制力更强。

### 4.3 多 activity 模板的落地方式

建议按模板分别约束输出：

#### 4.3.1 `single_activity_then_meal`

保持当前行为，不做结构变化。

#### 4.3.2 `long_activity_then_meal`

仍只允许一个 `activity`，但该活动时长应明显更长。

这类模板主要服务于：

1. KTV
2. 展览 / museum
3. citywalk / park / mall

#### 4.3.3 `two_activities_then_meal`

允许输出：

1. `activity`
2. `transit`
3. `activity`
4. `transit`
5. `meal`

要求：

1. 第一活动为主活动
2. 第二活动必须轻量且可衔接
3. 第二活动不能明显挤压正餐

#### 4.3.4 `activity_meal_activity`

允许输出：

1. `activity`
2. `transit`
3. `meal`
4. `transit`
5. `activity`

该模板主要服务于：

1. 用户明确表达“饭后再逛”
2. 第二活动是轻量收尾活动

### 4.4 第二活动候选的控制规则

本阶段建议对第二活动做保守候选规则，不建议完全开放。

建议优先选择：

1. tea_house
2. park
3. citywalk
4. mall / shopping / arcade 中的轻量活动
5. museum / exhibition 的短补充活动

不建议本阶段默认把第二活动扩展为：

1. 第二个重型 KTV
2. 第二个重型电影
3. 第二个强预约依赖活动

### 4.5 主活动识别兼容策略

由于 judge / prejudge / execution 之前主要按单活动模型消费，5-3 需要明确主活动识别规则。

建议定义：

1. 若用户显式指定核心活动，则该活动为主活动
2. 否则，默认第一个 `activity` 为主活动
3. 若需要更稳妥，也可在本地 normalize 后标记第一活动为 primary semantic activity

本阶段不建议新增复杂“主活动字段”协议，优先以稳定约定处理。

### 4.6 normalizeSteps 的扩展策略

当前 [planner.ts](G:\mtluo\MTHackson\runonwindows\src\agent\planner.ts) 中的 normalize 逻辑主要按单 activity 组织。

本阶段建议：

1. 重构为支持多个 activity drafts
2. 在 drafts 之间自动补 transit
3. 仍只允许一个 meal draft
4. 允许 meal 前或 meal 后有 activity

这是 5-3 的核心代码改动点。

---

## 5. 下游最小兼容方案

### 5.1 prejudge 兼容

本阶段建议对 prejudge 做最小适配：

1. 不假设只有一个 activity
2. 总时长判断基于完整 steps
3. 主活动判断优先取第一个 activity

目标：

1. 不报错
2. 仍能给出 durationFit 等核心判断

### 5.2 judge 兼容

judge 本阶段不重写，只做最小兼容：

1. 允许 plan 含多个 activity
2. 仍围绕主活动和主餐做主要评估
3. 对节奏与总时长保持现有逻辑

必要时仅补：

1. 主活动提取逻辑
2. 多 activity 下的时间节奏判断兼容

### 5.3 presenter 兼容

presenter 是本阶段必须验证的重点。

建议：

1. 不改展示风格，只增强顺序遍历能力
2. 不再隐式假设只有一个活动
3. 确保多 activity 步骤在线性展示下仍清晰可读

目标不是更漂亮，而是不乱。

### 5.4 execution / confirm / status 兼容

本阶段建议保持 execution 侧保守：

1. confirm 仍围绕主活动和 meal 处理
2. 第二活动若无明确预订动作，可仅作为计划步骤展示
3. status / lifecycle 只要能读取并展示即可

这能确保主链路稳定，不因执行层过度扩展而失控。

---

## 6. 测试策略

### 6.1 单元测试

本阶段必须补的单测至少包括：

1. planner 输出 `two_activities_then_meal`
2. planner 输出 `activity_meal_activity`
3. 主活动识别在多 activity 下仍稳定
4. presenter 可显示多 activity
5. prejudge / judge 不因多 activity 报错

### 6.2 集成测试

建议至少覆盖：

1. CLI 输出多 activity 方案
2. plan -> select -> confirm -> status 跨进程链路仍能跑
3. review 未通过时 best-effort 方案仍能正确阻断 confirm
4. review 通过时多 activity 计划仍能走主链路

### 6.3 全量测试

阶段 5 整体收口要求必须执行：

1. `npm test`
2. `npm run build`

必要时补跑：

1. demo
2. confirm / status 集成链路

### 6.4 真实测试

本阶段完成后建议至少真实测试以下输入：

1. `今天下午两点到八点，我和三个朋友去上海市虹桥天地附近玩，先去KTV再吃饭`
   观察点：是否倾向长活动结构，而不是硬拆碎
2. `今天下午两点到七点，我和女朋友去上海市人民广场玩，我想看电影和吃饭，行程丰富一点`
   观察点：电影是否保持刚性，同时出现第二活动
3. `今天下午三点到八点，我和一个朋友去吴泾宝龙广场附近玩，多安排几个活动`
   观察点：多活动偏好是否真正落到计划输出
4. `今天下午两点到六点，我和朋友去人民广场附近玩，吃完饭后再逛一下`
   观察点：是否出现 `activity_meal_activity`
5. `今天下午两点到五点，我和女朋友去吴泾宝龙广场看电影和吃饭`
   观察点：短时间窗普通电影场景不回归

---

## 7. 阶段 5 整体收口清单

本阶段结束前，需要逐项确认：

### 7.1 5-1 收口确认

1. 时长画像逻辑仍在
2. 刚性活动和弹性活动行为不回退

### 7.2 5-2 收口确认

1. 结构模板选择器仍生效
2. “多安排几个活动”偏好仍能影响结构决策
3. 结构约束仍写入 planning prompt

### 7.3 5-3 收口确认

1. 多 activity 输出已落地
2. 下游最小兼容已完成
3. 全量回归通过
4. 真实测试可跑

---

## 8. 风险与控制

### 8.1 风险一：多 activity 输出破坏下游链路

风险：

1. presenter 假设单活动
2. judge 假设单活动
3. confirm / status 假设单活动

控制方式：

1. 本阶段只做有限模板
2. 保持现有 steps 协议
3. 对下游做最小兼容，不做架构重写

### 8.2 风险二：第二活动把计划挤爆

风险：

1. 第二活动过重
2. 正餐被压缩
3. 总时长超窗严重

控制方式：

1. 第二活动候选做保守过滤
2. 以轻量第二活动为主
3. timeline 仍由本地 normalize 严格校正

### 8.3 风险三：阶段 5 范围失控

风险：

1. 在 5-3 顺便重做 judge
2. 顺便重做 execution
3. 顺便扩展更多规则维度

控制方式：

1. 明确 5-3 的核心是多 activity 输出兼容与阶段收口
2. 只处理会阻断主链路的兼容问题
3. 非阻断优化延后

---

## 9. 开发完成标准

本阶段开发完成必须同时满足：

1. planner 已支持多 activity steps 输出
2. 有限结构模板已真正落地为结果
3. judge / prejudge / presenter / execution 主链路兼容
4. 阶段 5 的三个小阶段整体收口
5. 全量单测通过
6. 构建通过
7. 真实测试可跑通主链路

---

## 10. 结论

5-3 是阶段 5 的最终收口阶段。

它的工作不是继续发散，而是把前两个小阶段已经完成的能力真正接起来，并证明这套 planner 改造在工程上已经稳定可用。

因此，本阶段的实现重点应当是：

1. 多 activity 输出真正落地
2. 下游最小兼容
3. 阶段 5 全面验证

完成这一步之后，阶段 5 才算真正结束。
