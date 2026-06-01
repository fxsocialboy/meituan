# Iterationver61 Revision 结构化继承测试文档

## 1. 本轮修复目标

本轮只收敛当前会话内的多轮输入解析问题，不涉及长期记忆与推荐记忆。

重点修复：

1. 用户在已有方案后说“我改主意了”“换个地方”“地点改成……”时，不应被当作全新会话重开。
2. 用户说“时间、人数和之前一样”“其他不变”时，应继承当前会话里上一轮已确认的结构化字段。
3. 修订时如果只改地点，不应丢失原来的时间、时长、人数、同行类型。
4. 修订时如果当前轮没有重新给出旧地点，不应把旧地点错误覆盖回去。

## 2. 代码改动范围

核心代码：

- `src/agent/conversation-intent-router.ts`

新增/更新测试：

- `tests/unit/conversation-intent-router.test.ts`
- `tests/unit/chat-router.test.ts`
- `tests/integration/chat-multiturn-context.test.ts`

## 3. 自动化测试结果

### 3.1 定向测试

执行命令：

```powershell
npm test -- tests/unit/conversation-intent-router.test.ts tests/unit/chat-router.test.ts tests/integration/chat-multiturn-context.test.ts
```

结果：

- `3` 个测试文件通过
- `24` 个测试通过
- 0 失败

### 3.2 全量测试

执行命令：

```powershell
npm test
```

结果：

- `27` 个测试文件通过
- `97` 个测试通过
- 0 失败

## 4. 本轮已覆盖的关键场景

### 4.1 revision 路由判断

已验证：

1. “不要这个餐厅，换清淡一点的”会被识别为当前方案修订。
2. “我改主意了，现在想去阜新市万达广场附近……”会被识别为当前方案修订。
3. “重新来一个明天下午……”会被识别为全新请求，而不是继承旧上下文。
4. 新的一整句完整请求，即使当前会话已有方案，也会被识别为新请求。

### 4.2 结构化继承

已验证：

1. 只改地点时，会自动继承：
   - 人数
   - 同行类型
   - 开始时间
   - 时长
2. “时间、人数和之前一样”会显式继承对应字段。
3. 修订后的 merged request 中会生成结构化字段：
   - `location: ...`
   - `group: ...`
   - `start_time: ...`
   - `duration: ...`
4. 新地点存在时，不会把旧地点错误拼回去。

### 4.3 多轮澄清 + 再修订

已验证：

1. 先缺信息追问，再逐步补齐信息，能够正常进入出方案。
2. 已确认方案后继续说“我想吃烧烤”，仍然会留在当前会话里修订方案。
3. 在已有完整方案后再说“我改主意了，现在想去……时间、人数和之前一样”，不会被重置成从头收集信息。

## 5. 建议手动验证方式

## 5.1 当前限制

当前对外 CLI 仍然是单轮 `plan/confirm/select` 命令，没有正式暴露一个 `chat` 交互命令。

因此：

1. `npm run dev -- plan ...` 只能验证单轮解析与规划。
2. 本轮“当前会话 revision 结构化继承”能力，最稳定的手动验证入口是直接跑集成测试。

## 5.2 手动验证命令

建议先跑本轮集成测试：

```powershell
npm test -- tests/integration/chat-multiturn-context.test.ts
```

如果要看当前会话 revision 路由的纯逻辑测试：

```powershell
npm test -- tests/unit/conversation-intent-router.test.ts
```

如果要看 chat router 全链路单测：

```powershell
npm test -- tests/unit/chat-router.test.ts
```

## 5.3 你后续真实联调时重点关注的输入

后续如果项目补出正式 chat CLI 或 Web UI，建议优先手动测以下句子：

1. 首轮：
   - `我今天下午想和朋友出去玩，下午两点到六点`
   预期：
   - 追问地点

2. 第二轮：
   - `阜新市解放广场附近，给我安排ktv+烧烤的活动`
   预期：
   - 如果还缺人数则继续追问人数

3. 第三轮：
   - `四个人`
   预期：
   - 出方案

4. 第四轮 revision：
   - `我改主意了，现在想去阜新市万达广场附近逛街和吃饭，时间、人数和之前一样`
   预期：
   - 不重新追问时间/人数
   - 直接基于新地点出修订方案

5. 全新请求：
   - `重新来一个明天下午在苏州中心附近的方案`
   预期：
   - 视为新请求，不继承旧会话条件

## 6. 本轮结论

本轮目标已完成：

1. 当前会话内 revision 已从“纯文本拼接”升级为“结构化继承”。
2. 多轮修订时，地点变更不再导致时间/人数/同行类型丢失。
3. 自动化回归全部通过，未影响现有单轮规划与确认链路。
