# 梦工厂（dreamworks）

非 API 工具箱第一批四个命令：金融行情、单位换算、网页正文抓取、全球天气。
> 当前版本 **1.3**（正式版，指纹已登记进宿主官方表）。

## 文件
- `plugin/manifest.json` — 声明（weatherSource / hefengKey / weatherCity / currencyBase / stockSymbols / cryptoSymbols 共 6 项设置）
- `plugin/plugin.js` — 四个命令的面板渲染与请求

## 四个命令
| 命令 | 说明 |
|---|---|
| 汇率换算 | 读输入框金额并可指定 A→B，结果上屏时把输入框里那串计算输入换成结果，不会拼成 `100100` |
| 虚拟货币 | 常用币价，先选币种再查 |
| 常用股价 | 先选标的再查 |
| 单位换算 | 长度/重量/温度/体积/速度/数据/面积/时间 |
| 网页正文抓取 | 抓取网页正文文本 |
| 全球天气 | 三种数据源可选 |

**联网的三个金融面板都是先选再查**：进面板先让你选币种/币/标的，不替你先跑一趟。

## 设置项
| key | 类型 | 默认 | 说明 |
|---|---|---|---|
| `weatherSource` | select | open-meteo | Open-Meteo（免密钥，推荐）/ wttr.in（纯文本极简）/ 和风天气（需 Key，质量最好） |
| `hefengKey` | text(secret) | 空 | 仅和风天气使用。去 dev.qweather.com 申请 |
| `weatherCity` | text | 北京 | 面板里用输入框内容优先作城市名，输入框为空才用这里 |
| `currencyBase` | select | CNY | 汇率默认「从」。面板会先让选币种（★ 标出推荐），选完才真正取汇率 |
| `stockSymbols` | text(multiline) | AAPL 等 | 只是预设清单。6 位数字自动补 A 股后缀（`600519` → `600519.SS`），4 位数字自动当港股（`700` → `0700.HK`） |
| `cryptoSymbols` | text | bitcoin 等 | 预设清单（最多取前 6 个）。面板先停在选币页 |

## 机制
- 金融面板先选再查：不替用户先跑一趟，避免浪费额度
- 汇率上屏把输入框那串计算输入换成结果（REPLACE 通道），不是插入
- 天气三种源可切，Open-Meteo 免密钥最稳

## 打包
- `python3 tools/meng_pack.py dreamworks` → `dist/dreamworks-v1.3.meng`

## 升级注意
- manifest `version` +1；改完必须重打包 + 重算指纹 + 换掉宿主 `OfficialFingerprints.kt` 里的旧行