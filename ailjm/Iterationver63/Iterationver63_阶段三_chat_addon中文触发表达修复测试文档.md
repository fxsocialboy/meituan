# Iterationver63 阶段三 chat add-on 中文触发表达修复测试文档

## 1. 阶段目标

修复 chat 模式下确认语境中的中文 add-on 触发表达，让用户使用更自然的中文说法时，系统仍能命中既有 add-on 执行链路。

本阶段只收敛到：

- `flowers`
- `cake`

对应中文触发表达增强。

不新增 add-on 类型，不改 Mock 执行结构，不改规划逻辑。

## 2. 代码改动

文件：

- `src/chat/router.ts`
- `tests/unit/chat-router.test.ts`

### 2.1 解析规则增强

在原有 `cake / flowers / 蛋糕 / 鲜花` 基础上，补充以下中文表达：

- `买个蛋糕`
- `带蛋糕`
- `花束`
- `一束花`
- `带花`
- `带鲜花`
- `买花`

### 2.2 新增单测

新增 3 条 chat 路由单测：

1. `确认，带一束花` -> `["flowers"]`
2. `确认，买个蛋糕` -> `["cake"]`
3. `确认，带鲜花和蛋糕` -> `["cake", "flowers"]`

## 3. 自动化验证

### 3.1 定向单测

命令：

```powershell
npx vitest run tests/unit/chat-router.test.ts
```

结果：

- 22 个测试通过

### 3.2 构建验证

命令：

```powershell
npm run build
```

结果：

- 通过

### 3.3 全量回归

命令：

```powershell
npm test
```

结果：

- 28 个测试文件通过
- 120 个测试通过

说明：

- 第二阶段的跨进程 CLI 测试也保持通过
- 说明本阶段未破坏已稳定的 `plan-confirm-status-logs` 主链路

## 4. 真实测试

## 4.1 直接 chat 子进程 stdin 手测

尝试方式：

- 启动无参数 chat 模式子进程
- 通过标准输入逐行喂入需求、选方案、确认

结果：

- 该方式下，chat 进程对多轮 stdin 喂入存在独立稳定性问题
- 会落回需求补全提示，未能稳定完成整轮交互

结论：

- 这是 chat 进程恢复/交互层的独立问题
- 不属于本阶段“中文 add-on 触发”修复范围

## 4.2 真实模块链路手测：鲜花表达

测试步骤：

1. 用真实 `plan` 命令生成方案
2. 用真实 `select` 命令选中首个方案
3. 在真实 store 基础上，调用真实 `createChatSessionState + handleChatTurn`
4. 输入：`确认，带一束花`

结果：

- `session.mode = confirmed`
- `activePlanId` 正确指向当前方案
- 回复文本中出现：
  - `附加项：flowers`

说明：

- 中文表达 `带一束花` 已正确映射到 `flowers`
- 并成功进入现有 confirm 执行链路

## 4.3 真实模块链路手测：蛋糕表达

测试步骤：

1. 用真实 `plan` 命令生成方案
2. 用真实 `select` 命令选中首个方案
3. 在真实 store 基础上，调用真实 `createChatSessionState + handleChatTurn`
4. 输入：`确认，买个蛋糕`

结果：

- `session.mode = confirmed`
- `activePlanId` 正确指向当前方案
- 回复文本中出现：
  - `附加项：cake`

说明：

- 中文表达 `买个蛋糕` 已正确映射到 `cake`
- 并成功进入现有 confirm 执行链路

## 5. 阶段结论

阶段三“chat add-on 中文触发表达修复”已完成。

当前已经验证通过：

- `确认，带一束花` -> `flowers`
- `确认，买个蛋糕` -> `cake`
- `确认，带鲜花和蛋糕` -> `cake + flowers`

并且：

- 未破坏 build
- 未破坏全量测试
- 未破坏阶段二的跨进程链路

## 6. 下一阶段入口

按既定计划，下一阶段进入：

- 电影票 Mock 执行语义细化
