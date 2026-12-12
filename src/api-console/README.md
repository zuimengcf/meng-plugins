# API 控制台（api-console）

通用 API 请求转发台：可配置多个接口，面板里点哪个就发哪个，不必来回切设置。
> 当前版本 **3.1**（正式版，指纹已登记进宿主官方表）。

## 文件
- `plugin/manifest.json` — 声明（单个 `apis` profiles 设置项，8 个字段）
- `plugin/plugin.js` — 口令解析 + 面板渲染 + 请求发送

## 是什么
每个接口自成一条，请求侧（地址、方法、请求头、请求体模板）与响应侧（取哪个字段、是否格式化、上屏模板）全部逐条独立、互不影响。输入框文本通过 `{text}` / `{text:json}` / `{text:url}` 变量显式流进请求，不写变量就一个字符都不带。插件只负责发请求并展示结果，点按即可把取到的内容上屏。**不预置任何第三方接口**。

## 设置项（`apis` profiles）
| 字段 | 类型 | 说明 |
|---|---|---|
| `name` | text | 名称（显示标签） |
| `endpoint` | text | 完整 URL。占位符：`{text:url}` = URL 编码后替换（推荐，如 `https://api.x.com/word/{text:url}`）、`{text}` = 原样替换。**不写占位符就一个字符都不带** |
| `method` | select | GET / POST / PUT / DELETE |
| `headers` | multiline | 一行一个 `名称: 值`，不用引号。留空自动带 `Content-Type: application/json`。值里可用 `{text}`、`{text:url}` |
| `bodyTemplate` | multiline | POST/PUT 时发送。`{text:json}` = JSON 字符串转义（模板写 `{"q": "{text:json}"}`，任意引号换行都安全）。GET/DELETE 忽略 |
| `pickPath` | text | 留空 = 显示整个响应。点分号路径取嵌套字段（数组用数字下标）。如 `hitokoto`、`choices.0.message.content`。取到对象/数组会格式化后显示 |
| `pretty` | select | 响应是 JSON 时缩进显示（填了 pickPath 时不生效） |
| `commitTemplate` | text | 留空 = 取到什么上屏什么。填了就用它拼，可引用响应任意字段：`{text}` = pickPath 取到的值、`{from}` 等 = 按路径取别的字段、`{from_who|佚名}` = 取不到时用兜底 |

## 文字口令（v3.1 起）
配置本质是规则列表，存储格式不暴露给用户；但支持 **JSON 快速配置口令**，用户提供 JSON 口令即注册为配置。前缀 `#api` 不区分位置（`indexOf` 定位），句子中间夹带也能识别。无 `#api` 前缀一律不动配置。

| 语法 | 行为 |
|---|---|
| `#api {"name":"...","endpoint":"..."}` | 覆盖（替换全部） |
| `#api + {"name":"..."}` | 追加 |
| `#api [ {"name":"..."}, {...} ]` | 多条追加 |

### 示例口令
一条「一言 · 精选」的追加口令（可直接粘进输入框）：

```
#api + {"name":"一言 · 精选","endpoint":"https://v1.hitokoto.cn/?c=i&encode=json","method":"GET","headers":"","bodyTemplate":"","pickPath":"hitokoto","pretty":"true","commitTemplate":"「{text}」\n　　—— {from|佚名}"}
```

解析后：追加一条，`name="一言 · 精选"`、请求 `GET https://v1.hitokoto.cn/?c=i`、取 `hitokoto` 字段、上屏时套 `「{text}」\n　　—— {from|佚名}` 模板（`from` 取不到用「佚名」）。同一口令再粘一遍会被指纹判重跳过，不会变出「一言 · 精选 2」。

批量多条用数组，每条之间用 `,` 分隔；每条可省略字段（省略的用默认值）。

### 去重逻辑（两层）
- **指纹判重**：`endpoint`(小写) + `method`(大写) + `bodyTemplate` + `pickPath`，用 `\u0001` 连接。指纹相同 → 整条跳过（含口令内部自重复）。**不含 name**（名字是标签）、**不含 headers**（换 token 仍是同一接口）。
- **重名改名**：指纹不同但名字撞 → 改名保留（`xxx 2` 起编号），因为「同站点两个分类」「同翻译地址换目标语言」是正常需求。

确认页如实报告「追加 N 条，跳过 M 条重复的」；全重复时不渲染写入按钮。

### 口令容忍度
`tryJsonLoose` 先整段试，失败则从第一个 `{` 或 `[` 截到最后一个对应括号——容忍「配置如下：{…} 试试」这类带前后语的话。

## 机制
- 口令返回结构：`{kind:"none"}` / `{kind:"bad", reason}` / `{kind:"ok", items, append}`
- 请求侧变量：`{text}` 原样、`{text:url}` `encodeURIComponent`、`{text:json}` `JSON.stringify` 去引号，别的一律字面
- 上屏侧：`{text}` → pickPath 值；`{路径}` → 响应字段；`{路径|兜底}` → 取不到用兜底；取不到且无兜底**原样保留**；非字符串 `JSON.stringify`
- 口令里含 `{text:url}`、`{from|佚名}` 这类占位符不会被宿主在写盘前求值——宿主 `PluginPanelWindow` 的 commit 分发链（`KEY_PREFIX` → `REPLACE_RAW_PREFIX` → `RAW_PREFIX` → `ACTION_PREFIX` → `EXPORT_PREFIX` → `SETTINGS_PREFIX`）全部在通用点按求值之前 return，写设置通道的 value 原样落盘

## 打包
- `python3 tools/meng_pack.py api-console` → `dist/api-console-v3.1.meng`

## 测试
- `node tools/check/check_panels.js` — 面板契约（含 renderPanel 口令判断）
- 口令解析可用 node + vm 实测：`renderPanel` 在零配置时仍先判口令，保证口令可用

## 升级注意
- manifest `version` +1；改完必须重打包 + 重算指纹 + 换掉宿主 `OfficialFingerprints.kt` 里的旧行（key 用 `MengPackage.parsePluginVersion` 编码：`3.1` → `3001000`）
- 去重逻辑改动后必须用「同口令粘两遍」实测，确认不会变出 `xxx 2` 副本
