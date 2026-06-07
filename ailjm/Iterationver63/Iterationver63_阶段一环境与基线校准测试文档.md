# Iterationver63 阶段一环境与基线校准测试文档

## 1. 目标

本阶段目标是将 `G:\mtluo\MTHackson\runonwindows` 校准回可继续开发的稳定基线，并确认以下三项能力同时成立：

- `build` 可通过
- `test` 可通过
- CLI 可正常启动并执行最小真实链路

本阶段不进入后续功能重开发，不新增电影票、展览预约等后续能力。

## 2. 基线说明

- 工作目录：`G:\mtluo\MTHackson\runonwindows`
- 开发范围：仅限 `runonwindows`
- 基线目标：恢复到 2026-06-01 15:20 左右可继续开发的正式版本能力

## 3. 本阶段修复内容

仅做编译层和基线层修复，不改业务行为：

1. 删除残留的未完成电影票文件，避免污染正式基线
   - `src/tools/buy-movie-ticket.ts`
   - `dist/src/tools/buy-movie-ticket.js`
2. 补齐日志事件类型 `llm.unavailable_fallback`
3. 修正测试辅助构造器的嵌套覆写类型，消除 TypeScript 编译错误
4. 为偏好测试中的 summary 对象补正式类型，消除编译期推断偏差

## 4. 执行命令与结果

### 4.1 Build

命令：

```powershell
npm run build
```

结果：

- 通过

### 4.2 Unit / Integration Tests

命令：

```powershell
npm test
```

结果：

- 27 个测试文件通过
- 116 个测试通过
- 无失败用例

### 4.3 CLI 启动检查

命令：

```powershell
npm run dev -- --help
```

结果：

- CLI 正常输出帮助信息
- `plan / confirm / select / status / track / feedback / logs` 命令可见

### 4.4 最小真实链路

命令：

```powershell
npm run dev -- plan --request "今天下午两点到六点，我想和两个朋友去阜新市解放广场附近散步和吃饭"
```

结果：

- 成功生成 2 条方案
- 请求 ID：`f9d7fbc1-46ce-4504-84fe-a6892eec93db`
- 已正常输出 `planId`
- 已正常输出后续 `confirm` 命令提示

说明：

- 该链路仅用于验证基线恢复后 `plan` 命令可正常运行
- 本阶段未继续验证 chat 中文命令选择、add-on、电影票展示增强等后续开发项

## 5. 阶段结论

阶段一“环境与基线校准”已完成。

当前 `runonwindows` 基线已满足后续第二阶段开发前提：

- 可以编译
- 可以测试
- 可以运行 CLI
- 可以产出最小真实规划结果

## 6. 第二阶段入口

下一阶段按既定计划进入：

- `plan-confirm` 跨进程缓存修复

本阶段完成前，不应跳过该问题直接进入后续 add-on 或电影票优化功能。
