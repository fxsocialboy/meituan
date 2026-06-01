# Iterationver61 地点解析与连续 Revision 上下文修复测试文档

## 1. 本轮修复目标

本轮按既定优先级修复两个当前会话输入解析 bug：

1. 地点已补充，但系统仍反复进入 `location_consent` / IP 粗定位授权追问。
2. 连续多轮 revision 时，上下文继承不稳定，第二次或第三次修改需求会丢失地点、时间、人数等信息。

## 2. 本轮代码改动

核心改动文件：

- `src/agent/conversation-intent-router.ts`
- `src/chat/router.ts`

新增或更新测试：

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

- 3 个测试文件通过
- 31 个测试通过
- 0 失败

### 3.2 全量测试

执行命令：

```powershell
npm test
```

结果：

- 27 个测试文件通过
- 104 个测试通过
- 0 失败

## 4. 自动化测试覆盖点

### 4.1 地点授权追问链路

已覆盖：

1. nearby 场景下先进入 `location_consent`
2. 用户回复 `允许` 后继续正常规划
3. 用户不回复 `允许/拒绝`，而是直接补地点名时：
   - 中文地点名可被接收
   - 英文地点名可被接收
   - 不再重复弹同一个 IP 授权问题

### 4.2 连续 revision 链路

已覆盖：

1. 完整请求 -> 出方案 -> 改地点 -> 继续出方案
2. 完整请求 -> 出方案 -> 改地点 -> 再改偏好
3. 弱 revision 场景：
   - `我想去ktv和吃烧烤`
   - 会被识别为当前方案修改，而不是重开新请求
4. `时间、人数和之前一样`
   - 能继承上一轮结构化字段

## 5. 真实回归测试结果

## 5.1 英文 nearby + 手动地点补充

真实顺序脚本输入：

1. `I want to hang out nearby this afternoon`
2. `Nanjing East Road, Shanghai`

结果：

1. 第一轮进入位置相关追问
2. 第二轮不再重复弹 IP 授权
3. 第二轮进入正常地点解析链路

本轮修复前的错误表现是：

- 第二轮仍反复回复 `是否允许我基于当前公网 IP 获取粗定位……`

本轮修复后该循环已消失。

注意：

- 在真实模型下，`Nanjing East Road, Shanghai` 被继续追问为“位置还不够精确”，这是地点解析/地理表达细化问题，不再是 `location_consent` 死循环问题。

## 5.2 英文完整请求 + 连续 revision

真实顺序脚本输入：

1. `This afternoon from 2pm to 6pm, I want to hang out with two friends near Jiefang Square in Fuxin, walk around and have dinner`
2. `I changed my mind. Now I want to go near Fuxin Wanda Plaza, keep the same time and group size`
3. `I want to go to KTV and eat BBQ`

结果：

1. 当前真实模型对 `near Jiefang Square in Fuxin` / `near Fuxin Wanda Plaza` 的英文位置表达解析不稳定
2. 因此该真实链路仍会停在地点更具体一点的追问

说明：

- 这暴露的是“英文地点表达给到高德解析时的可解析性问题”
- 不属于本轮修复的两个核心 bug
- 当前 bug 已修复的是：
  - 不再错误地重复 IP 授权追问
  - 在可识别 revision 的情况下，连续 revision 的结构化继承已由自动化测试覆盖通过

## 5.3 中文真实顺序脚本说明

尝试使用 PowerShell + `tsx` 顺序脚本做中文真实回归时，内联中文字符串在当前终端编码环境下会被转成 `?`，导致无法作为可靠真实样本。

因此本轮中文多轮链路的稳定验证主要依赖：

1. 你此前手工真实测试反馈
2. 本轮新增的单测与集成测试

## 6. 本轮结论

### 已确认修复

1. 地点已补充时，不再陷入 `location_consent` / IP 授权重复追问。
2. 连续 revision 的结构化继承逻辑已补强，弱 revision 句式不会轻易重开新请求。
3. 全量自动化回归通过，现有单轮规划、一次 revision、确认链路未被破坏。

### 当前仍存在但不属于本轮核心 bug 的问题

1. 部分英文位置表达对真实地点解析不够稳定。
2. 中文真实顺序脚本受当前 PowerShell 内联编码影响，不适合作为稳定回归入口。
3. 规划质量本身仍有后续优化空间，但不属于本轮输入解析修复范围。

## 7. 建议你后续手动验证的场景

建议优先手动测以下中文对话：

1. `今天想在附近玩一玩`
2. 系统追问后输入：`上海市南京东路`
3. 预期：
   - 不再重复 IP 授权问题
   - 进入正常地点解析或继续追问更具体位置

再测连续 revision：

1. `我今天下午两点到六点想和两个朋友去阜新市解放广场附近散步和吃饭`
2. `我改主意了，现在想去阜新市万达广场附近玩，时间人数不变`
3. `我想去ktv和吃烧烤`

预期：

1. 第二轮应继承时间和人数
2. 第三轮应继续基于万达广场方案修改，而不是从头追问所有条件
