# 梦工厂（dreamworks）

> 当前版本 **1.13**（指纹已登记进宿主官方表 `OfficialFingerprints.kt`）。

非 API 工具箱：金融行情、单位换算、网页正文抓取、全球天气、万能解析（Pixiv / X 自动认站）、定向抓取。

## 文件

| 文件 | 作用 |
|---|---|
| `plugin/manifest.json` | 声明：12 项设置 + **33 个命令名**（`commands`） |
| `plugin/plugin.js` | 全部门面渲染、请求与解析逻辑（约 4.9k 行） |
| `plugin/data.json` | tag 同义词映射表（4,835 词条，宿主当 `__DATA__` 注入） |

## 六宫格

| 面板 | 说明 |
|---|---|
| 金融行情 | 汇率换算 / 虚拟货币 / 常用股价（三个二级页） |
| 单位换算 | 长度/重量/温度/体积/速度/数据/面积/时间 |
| 网页抓取 | 抓正文；遇 Cloudflare 人机验证时内嵌 WebView 让人手动过 |
| 全球天气 | 三种数据源可切 |
| 万能解析 | 粘链接进来就行：Pixiv 作品 → 正文信息 + 一屏 9 张；X/推特 → 正文 + 一屏 9 张（走 fxtwitter），视频与 GIF 走分享。**站由插件自己认**，不用先选 |
| 定向抓取 | 八个图源、分级过滤、tag 同义词搜索。「定向」指按你给的源 + 分类 + 关键词去取，不是无脑随机 |

## 命令入口（1.11 新增）

`manifest.commands` 声明 33 个名字，宿主剥掉前缀与命令名，把干净参数交给本页。
敲 `.股价 AAPL` 点「更多」**直接落到股价行情**，不必先过菜单。

| 主命令 | 别名 | 落到 |
|---|---|---|
| `梦工厂` | `dw` `dreamworks` | 菜单 |
| `金融` | `fx` `行情` | 金融二级菜单 |
| `汇率` | `rate` | 汇率页（直接停在选币） |
| `币价` | `crypto` `虚拟货币` | 虚拟货币页 |
| `股价` | `stock` `美股` `股票` | 股价页（带参数则直接取行情） |
| `单位` | `unit` `换算` | 单位分类 |
| `网页` | `web` `抓取` | 网页抓取页 |
| `天气` | `weather` | 天气（用设置里的源直接查） |
| `解析` | `parse` `pixiv` | 万能解析：贴什么链接都接，Pixiv 与 X 自动认站 |
| `推文` | `x` `tweet` `推特` | 直进 X 解析页（`.解析` 也能接推文链接，这条是给习惯直说的人） |
| `壁纸` | `girl` `妹子图` | 图源选择（「定向抓取」的旧名，保留但不再作为面板标题；
**没有**为「定向抓取」新增命令名——从输入框敲命令只能落到「选源」页，与点格子等价） |

**一个动作多个名字**：有人记得面板上写的「股价」，有人习惯打 `stock`，有人打 `美股`——
让他去记「插件内部管这个叫 fx/stock」是把实现细节摊到界面上。

### 参数接住策略

命令后面的参数当成本页的**第一个操作数**，只为省掉一次多余点按：

| 输入 | 行为 |
|---|---|
| `.股价 AAPL` | 直接取行情（`usAAPL`，美股必须带 `us` 前缀） |
| `.股价 苹果` | 认中文名 → 同上 |
| `.股价 600519` | 走 A 股通道（`sh600519`） |
| `.股价 不知道啥` | **回列表页让人选**，不猜市场——猜错比查不到更糟 |
| `.抓取 https://…` | 直接抓 |
| `.抓取 帮我看看这页` | 含空格 → 不抓（那是正文不是网址） |
| `.天气` | 用设置里的默认城市 + 默认源直接查 |
| `.解析 <pixiv 链接>` | 直接解析 |
| `.推文 <推文链接>` | 直接解析 |
| `.币价 btc` | 认简称 → `bitcoin` |

### 词表必须两边一致

`manifest.commands`（宿主看的）与 `plugin.js` 的 `CMD_ALIAS`（插件看的）**必须完全等价**：
- manifest 多一条 → 宿主路由进来，插件翻不出动作，回落菜单（用户以为命令没生效）
- manifest 少一条 → 宿主不路由，「更多」照常弹面板（用户不知道有这个命令）

`tools/e2e/e2e_dreamworks_commands.js` 第一条断言就是查这件事。

**重复声明 = 双方都不工作**：两个插件声明同一个名字时，宿主谁都不打开，弹 Toast 点名撞了哪两个。
详见 `src/README.md` 6.13。

## 设置项

| key | 类型 | 默认 | 说明 |
|---|---|---|---|
| `weatherSource` | select | open-meteo | Open-Meteo（免密钥）/ wttr.in（极简）/ 和风（需 Key，质量最好） |
| `hefengKey` | text(secret) | 空 | 仅和风使用，去 dev.qweather.com 申请 |
| `weatherCity` | text | 北京 | 输入框优先，空才用这里 |
| `currencyBase` | select | CNY | 只是推荐值（★ 标出），面板仍让用户选「从」 |
| `stockSymbols` | text(multiline) | AAPL 等 | 预设清单。6 位数字补 A 股后缀（`600519`→`600519.SS`），3–5 位数字当港股（`700`→`0700.HK`） |
| `cryptoSymbols` | text | bitcoin 等 | 预设清单（最多取前 6 个） |
| `nsfwMode` | select | mark | off / mark（默认，标注+过滤）/ allow（标注+放开）/ hide（标注+过滤+隐藏整站成人源） |
| `wallhavenKey` | text(secret) | 空 | 不带 key 时服务端把 purity 降级成只回 SFW |
| `wallhavenCookie` | text(secret) | 空 | 让 w./th. 子域缩略图带登录态 |
| `pixivToken` | text(secret) | 空 | access_token，走 app-api 通道，字段最全 |
| `pixivCookie` | text(secret) | 空 | PHPSESSID，走网页 ajax；与 token 同填时优先 token |
| `yandereCookie` | text(secret) | 空 | 部分标签与 rating:e 需登录 |

## 关键机制

### 金融面板先选再查
不替用户先跑一趟：进面板先让选币种/币/标的，选完才真正取汇率/行情。
**理由**：默认值先跑一次等于占掉联网通道，用户换成真正想查的又得再跑一趟。

### 汇率上屏是 REPLACE 不是插入
输入框里 `100` 换成结果，不会拼成 `100100`。

### 股价：三个市场的代码转换
腾讯行情接口 `qt.gtimg.cn` 一次请求同时给现价、涨跌幅、总市值。

| 用户输入 | 发出去的 |
|---|---|
| `600519` / `600519.SS` | `sh600519` |
| `000001.SZ` | `sz000001` |
| `700` / `0700.HK` | `hk00700`（5 位补零） |
| `AAPL` | **`usAAPL`**（美股必须带 `us`，否则回 `v_pv_none_match`） |
| `usDJI` / `us.INX` / `sh000001` | 原样（表里已存腾讯格式） |

**`us` 前缀判断不能靠「是否以 us 开头」**：`USB`（美国合众银行）、`USFD`（美国食品）、`USM`、`USA` 都是真代码。
判据是「剥掉 `us` 之后剩下的部分确实在 `STOCK_NAMES` 里」：
`usAAPL` → `AAPL` 在表里 → 剥；`USB` → `B` 不在 → 不剥。

表外代码的带前缀写法（`usAAOI`）会被当成裸代码，直接写 `AAOI` 即可。

### Pixiv 解析：一屏 9 张 + 缩略图/原图两段
1. 一次取元数据（标题/作者/页数/tag）；
2. 分页表两个来源：web 通道走 `/pages` 的 `body[]`，app 通道走 `meta_pages[]`；
3. 拿到就按页存两列：`thumbs[i]`（缩略，几十 KB）+ `fulls[i]`（原图地址）；
4. 面板**一屏铺 9 张**（三行三列），超过 9 张按屏翻页（标「1–9」「10–18」）；
5. 缩略图走 `imageUrl` 格子 + `imageRef`（Referer），由**宿主**按地址后台下载；
   点哪张由宿主下载那一张的原图直插。

**为什么不再逐页取图（1.12 的关键改动）**
1.11 及以前是「每轮只取当前页的缩略图」，n 页作品要看 n 轮。
换成一屏 9 张时，最直觉的做法是发 9 条 net 请求——但宿主
`NetForwarder.MAX_REQUESTS_PER_ROUND = 8`，且超限时 `parseDirective`
**整条返回 null**（不是截断），9 张图会连一个请求都不发。
所以改走 `imageUrl` 通道：那是渲染层的下载，不占联网请求配额，9 张、20 张都是 0 个请求。
这条路以前走不通，因为 `imageUrl` 的下载不带 Referer、pximg 必回 403；
宿主 1.12 补了 `imageRef` 字段。实测同一张图：无 Referer 403、带 Referer 200（45KB）。

### 解析：一屏 9 张，视频与 GIF 走分享
`xPhotos()` 过滤出 `type === "photo"` 的项，同样一屏 9 张。
`pbs.twimg.com` **不校验 Referer**，所以 X 这边的格子只给 `imageUrl`、不给 `imageRef`——
这是两个站点的差别，不是漏写：给不需要的图床也加 Referer 只是多带一个无用请求头。
`xVideos()` 另收 `video` 与 `gif`（X 的「GIF」其实是无声 mp4）。
视频**不进面板**（宿主格子只能画位图），只给一格「⤴ 分享视频/GIF」——
走 `IMGSHARE` 通道把文件交给系统分享面板。
挑档规则：优先 `variants[]` 里 URL 带分辨率的 mp4，按 `720x1280` 这类字段
**按面积取最大**。不能取数组最后一项——实测同一推文的 480p 有时排在最后。
`m3u8` 是流清单（分享出去是一段文本），一律跳过。
「分享原图（带说明）」在九图时代改成了**分享这一屏的第一张**：
九张各给一个分享按钮要占九格，不如点图直插发别的。
分享说明由正文 + 作者 + 推文链接拼成，接收端吃不吃得下 `EXTRA_TEXT` 由它自己决定。

### 图源分级
四档（off/mark/allow/hide）在**请求层**生效：booru 拼 `rating:general`、wallhaven 拼 `purity=100`，
不是拿到手才筛。`hide` 额外把整站成人的源从选源页收起。

## 测试

```bash
node tools/e2e/e2e_dreamworks_commands.js   # 34 条：词表一致性 + 每个命令翻页 + 参数接住 + 重渲染
node tools/e2e/e2e_dreamworks_media.js      # 41 条：媒体面板契约（离线，伪造 netResponses）
node tools/e2e/e2e_dreamworks.js            # 8 条：真实接口端到端（需要联网）
node tools/check/check_panels.js            # 全部插件面板契约审计
python3 tools/check/check_net_declaration.py # net 声明与实际请求的白名单核对
```

`e2e_dreamworks_media.js` 全程离线：自己伪造 `netResponses` 喂给面板函数，
**不打真接口**。真接口今天绿明天红（作品删了、账号改名、A/B 分组），
这些断言要守的是「9 张、三列、每张带 Referer、首轮不超配额」这类结构性事实，
不守某张图能不能下载。改完媒体面板一定要跑它，并且**跑一次变异**：
把 `PAGE_SIZE` 改成 1、把 `imageRef` 删掉、把视频挑档改回「取最后一项」，
三条对应断言都必须变红，不红说明测试没咬住。

## 打包

```bash
python3 tools/meng_pack.py dreamworks
# → dist/dreamworks-v1.12.meng，同时登记 dist/RELEASES.tsv
python3 tools/meng_fingerprint.py dist/dreamworks-v1.12.meng   # 取指纹填宿主表
```

`meng_pack.py` 打出的指纹与文件 `sha256sum` **不是一回事**，别看错：
包指纹是「逐条目 sha256 拼接后再整体 sha256」，只跟内容有关，跟压缩方式、
时间戳都无关。要填宿主表就必须用 `meng_fingerprint.py` 输出的那个值。

## 升级注意
1. manifest `version` +1（`1.12` → `1.13`；带三段如 `1.12.1` 是每夜版，不登记指纹）
2. 重打包 → 取新指纹 → 换掉宿主 `OfficialFingerprints.kt` 里 `dreamworks:<编码>` 那一行
   - 版本编码 `1.12` → `1012000`（三段各占 3 位十进制），**写错一位就永久命中不了，静默掉成「第三方」**
3. 改了 `commands` 或 `CMD_ALIAS` → 两边一起改，跑 `e2e_dreamworks_commands.js` 验一致性
