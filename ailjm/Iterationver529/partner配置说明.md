# partner 配置说明

本文档面向协作开发同学，说明当前仓库拉下来后需要怎样配置，才能尽快在本地跑通。

## 1. 先说结论

当前仓库不包含真实密钥。

仓库内提供了：

- 完整 `.env.example`
- 可运行代码
- 可通过的测试
- 可复现的启动说明

协作者只需要：

1. 拿到真实 LLM key
2. 拿到真实高德 key
3. 按模板填入 `.env`

即可开始跑项目。

## 2. 需要单独提供给 partner 的内容

以下内容不要直接写进仓库，而是通过私下渠道提供：

- `LLM_API_KEY`
- `AMAP_API_KEY`

如果后续更换网关，还需要同步：

- `LLM_BASE_URL`
- `LLM_MODEL`

## 3. 当前推荐配置

当前默认推荐：

```env
LLM_PROVIDER=openai
LLM_MODEL=gpt-5.4
LLM_BASE_URL=https://api.yuboar.com
OUTING_PROVIDER=composite
AGENDA_PROVIDER=local-only
IP_GEOLOCATION_ENABLED=true
```

partner 只需额外填：

```env
LLM_API_KEY=真实可用的大模型key
AMAP_API_KEY=真实可用的高德key
```

## 4. partner 本地配置步骤

### 4.1 复制模板

```powershell
Copy-Item .env.example .env
```

### 4.2 编辑 `.env`

推荐至少配置为：

```env
LLM_PROVIDER=openai
LLM_API_KEY=真实大模型key
LLM_MODEL=gpt-5.4
LLM_BASE_URL=https://api.yuboar.com

OUTING_PROVIDER=composite
AMAP_API_KEY=真实高德key

AGENDA_PROVIDER=local-only
IP_GEOLOCATION_ENABLED=true
```

## 5. partner 拉下来后如何验证

### 验证 1：编译

```powershell
npm run build
```

### 验证 2：测试

```powershell
npm test
```

### 验证 3：真实地点样例

```powershell
npm run dev -- plan --request "今天下午想和老婆孩子在上海静安寺附近玩4到5小时，先玩再吃饭，室内一点，孩子5岁" --json
```

### 验证 4：mock 样例

```powershell
$env:OUTING_PROVIDER='mock'
npm run dev -- plan --request "今天下午想和老婆孩子在北京海淀黄庄附近玩4到5小时，先玩再吃饭，室内，孩子5岁" --json
```

## 6. 当前真实运行状态说明

当前已确认：

- OpenAI 兼容网关可通
- `gpt-5.4` 可通
- 高德地点检索已接通
- `plan` 在部分真实地点下可成功返回

但仍存在：

- `parse-intent` 输出不稳定
- `planning-agent` 可能伪造不存在的 `targetId`
- 因此真实地点结果不是 100% 稳定

所以当前更准确的说法是：

- “项目已能跑起来”
- 但“真实场景稳定性仍在迭代中”

## 7. partner 开发时的建议

建议优先用两套模式：

### 模式 A：做主链路开发时

先用：

```env
OUTING_PROVIDER=mock
```

好处：

- 不受真实地点波动影响
- 更容易复现

### 模式 B：做真实场景联调时

切回：

```env
OUTING_PROVIDER=composite
```

好处：

- 能验证高德实际候选

## 8. 关联文档

- [快速启动文档.md](G:\mtluo\MTHackson\runonwindows\ailjm\Iterationver529\快速启动文档.md)
- [本次提交说明.md](G:\mtluo\MTHackson\runonwindows\ailjm\Iterationver529\本次提交说明.md)
- [当前大模型阶段问题与测试记录.md](G:\mtluo\MTHackson\runonwindows\ailjm\当前大模型阶段问题与测试记录.md)
