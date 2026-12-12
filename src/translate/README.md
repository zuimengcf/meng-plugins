# 翻译（translate）

中英日韩互译（含简繁），多引擎可选。
> 当前版本 **2.7**（正式版，指纹已登记进宿主官方表）。

## 文件
- `plugin/manifest.json` — 声明（provider / deeplKey / azureKey / azureRegion / cycle / group / target / target2 / ... 共 9+ 项设置）
- `plugin/plugin.js` — 引擎分发 + 循环逻辑 + 面板渲染

## 引擎
| 引擎 | 密钥 | 说明 |
|---|---|---|
| 谷歌 | 免钥（推荐） | 无需任何密钥 |
| 微软必应 | 免钥 | 无需任何密钥 |
| bilibili Index-Translate | 免钥 | AI 翻译，按官方 call_api 走 /v1/chat/completions，可选 2B/9B/35B 模型，并支持术语表与附加约束指令 |
| DeepL | 需 Key | 免费注册每月 50 万字，质量最佳 |
| Azure | 需 Key | 免费每月 200 万字 |

## 设置项
| key | 类型 | 说明 |
|---|---|---|
| `provider` | select | 谷歌（免钥，推荐）/ 微软必应（免钥）/ bilibili Index-Translate（AI）/ DeepL（需 Key）/ Azure（需 Key） |
| `deeplKey` | text(secret) | 仅 DeepL 使用。去 deepl.com/pro-api 免费注册，以 `fx` 结尾的是免费版 |
| `azureKey` | text(secret) | 仅 Azure 使用。portal.azure.com 创建 Translator 资源后获取 |
| `azureRegion` | text | 如 global、eastasia。全球资源留空或填 global，区域资源填创建时选的区域 |
| `cycle` | select | true 开：输入哪国语，就产出组内其他所有语言；false 关：自己指定要翻成哪几种 |
| `group` | select | cjk 中英日（三种互转）/ cjkk 中英日韩（四种互转）/ zhtw 简繁英日（四种互转） |
| `target` | select | 简体中文 / 繁体中文 / 英语 / 日语 / 韩语（循环关闭时用） |
| `target2` | select | 第二种目标语言（三语对照用），`none` = 只翻一种 |
| `source` | select | 源语言（`auto` 自动识别 / 简繁英日韩） |
| `mode` | select | 输出方式：`pure` 只要译文（不带上原文）/ `bilingual` 原文 + 全部译文 |
| `layout` | select | 排版样式：方括号标签 / 破折号小标题 / 紧凑方标 / 单行紧凑 / 译文在前 / 无标签 / Markdown（拿到 2 种以上语言才看得出差别） |
| `model` | select | 仅 bilibili 引擎：`index-mt-2b` 最快轻量 / `index-mt-9b` 日常均衡（推荐）/ `index-mt-35b` 官方旗舰质量最高 |
| `glossary` | text | 仅 bilibili 引擎：术语表（专名强制对照），一行一个 `原文:译文`，填了就作为硬约束 |
| `instruction` | text | 仅 bilibili 引擎：附加约束指令，一行一条；以【硬性要求】开头的行原样作为硬约束 |

## 机制
- **多态循环**：开启后不需要再设目标语言——源语言由引擎识别（或手选），产出集合 = 循环范围内的语言 - 源语言。打中文出英文+日文，打英文出中文+日文，全同一套规则。
- **面板里直接选「翻成什么语言」与「怎么显示」**：纯翻译 / 双语对照 / 三语对照，选完立刻重译。
- **每段译文各自可单独上屏**：点哪段就上屏哪段。
- bilibili 引擎：走官方 call_api 的提示词模板，支持模型选择、术语表、附加约束指令。

## 打包
- `python3 tools/meng_pack.py translate` → `dist/translate-v2.7.meng`

## 升级注意
- manifest `version` +1；改完必须重打包 + 重算指纹 + 换掉宿主 `OfficialFingerprints.kt` 里的旧行
- 引擎改动用 `tools/e2e/e2e_translate.js` 实测（真实打接口）
- 循环逻辑改动后必须用「打中文 → 出英文+日文」实测，确认不会漏译或重复