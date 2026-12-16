# TeleBox 命令 · telebox

输入框里写 `.calc 1+1` 点「更多」，面板首帧就是 `2`，再点一下把结果换进输入框。
不写命令直接开面板，出的是一张**功能主页**（四页签），点哪一格就在面板里出结果。

当前版本 **2.3.0**，`apiVersion 1`，`priority 20`，`icon: send`。

---

## 一、它是什么

一组「不用离开键盘就能用」的小功能，分四类：

| 类别 | 数量 | 举例 |
|---|---|---|
| 纯本地文本处理 | 10 | 四则运算、中英文间加空格、Base64/URL 编解码、反转、Markdown 标记、娇喘体 |
| 语料类（离线随机抽条） | 4 | 疯狂星期四、掷筊、祖安、发电语录 |
| 联网 | 13 | 天气、一言、猫图、壁纸、二次元、cos、番号、卡头、Epic 限免、新闻、汇率、IP、摸鱼 |
| 本地绘制出图 | 1 | 语录卡（含头像三档 + 人物模板） |

共 **58 个命令名**、28 个功能入口，全部在 `manifest.commands` 里声明过。
命令名由宿主剥掉前缀（`.` `/` `。`）并转小写后交进来，插件只拿干净参数——
所以 `.Calc 1+1`、`/calc 1+1`、`。算 1+1` 三种写法等价。

---

## 二、文件

| 文件 | 大小 | 内容 |
|---|---|---|
| `plugin/manifest.json` | 7.1 KB | 58 个命令名、12 条设置、net 声明 |
| `plugin/plugin.js` | 151 KB / 3162 行 | 全部逻辑 |
| `plugin/data.json` | 836 KB | 语料（见下） |
| `plugin/icon.xml` / `icon.png` | 859 B / 4.3 KB | 自绘图标 |

### 为什么是单文件

宿主只有 `plugin.js` 一个脚本入口（`MengPackage.kt` 只解 zip 里的 `plugin.js`，
`ScriptPlugin` 只读这一个文件，`qjs.load()` 只调一次），而沙箱编译时未开
`QJS_BUILD_LIBC`——脚本没有 `require`、没有文件 API、没有宿主注入的 `readFile`。
`commands/core.js` 这种拆分方案落盘了也读不到，`eval()` 也救不了（要先把源码变成
字符串，而读文件本身就没入口）。所以单文件，用 `════` 分节。

要拆文件就必须给 C 层注入 `readFile()`，那等于把「无 IO 沙箱」改成「插件能读应用私有
目录里任何可读文件」——那是安全模型变更，不值得为代码整齐付这个代价。

### 为什么语料单独放 data.json

语料共 2,432 条、约 29.8 万字符。塞进 `plugin.js` 会让单文件胀到 350KB，且每次改语料都要动
代码。宿主 `buildSource()` 会把 `data.json` 作为 `var __DATA__ = ...` 拼在脚本前面，
正好是给这件事准备的通道（见插件开发指南 11 节）。

| 键 | 条数 | 内容 |
|---|---|---|
| `crazy4` | 157 | 疯狂星期四 |
| `zhijiao` | 27（映射表） | 筊杯卦辞，胜/阳/阴 27 种组合 |
| `diss` | 68 | 祖安语录 |
| `fadian_kfc` | 634 | KFC 文学 |
| `fadian_psycho` | 566 | 心理语录 |
| `fadian_tg` | 552 | 土味情话 |
| `fadian_wyy` | 97 | 网易云热评 |
| `fadian_cp` | 331 | 情侣小剧场 |

**`data.json` 缺失时插件不会崩**：`corpus()` / `corpusMap()` 都先判 `__DATA__` 是否存在，
语料类命令返回「缺少语料」，`calc`/`pangu`/`b64`/`rev`/`mode`/`help` 等纯逻辑命令照常。

---

## 三、命令总表

「联网」列写的是**帧数**，不是「要不要密钥」。帧数多意味着用户要多等一轮 net 往返。

### 3.1 纯本地（10 个功能 / 13 个命令名）

| 功能 | 命令名 | 用法 |
|---|---|---|
| 四则运算 | `calc` `c` `算` | `.calc (10-3)*4` |
| 中英文间加空格 | `pangu` `pg` | `.pangu 用iPhone拍的照片` |
| Base64 编码 | `b64encode` `b64e` | `.b64e 你好` |
| Base64 解码 | `b64decode` `b64d` | `.b64d 5L2g5aW9` |
| URL 编码 | `urlencode` `urle` | `.urle 你好世界` |
| URL 解码 | `urldecode` `urld` | `.urld %E4%BD%A0%E5%A5%BD` |
| 反转文字 | `rev` `反转` | `.rev 你好世界` |
| Markdown 标记 | `mode` `md` | `.mode b 文本` / `.mode all 文本` |
| 娇喘体 | `yinglish` | `.yinglish 今天真高兴` |
| 命令速查 | `help` `帮助` | `.help` |

`mode` 的标记码：`b` 粗体 `i` 斜体 `s` 删除线 `u` 下划线 `c` 行内代码 `all` 全部套一遍。

### 3.2 语料类（4 个，离线）

| 功能 | 命令名 | 用法 |
|---|---|---|
| 疯狂星期四 | `crazy4` `kfc` | `.crazy4` |
| 掷筊 | `zhijiao` `jiao` | `.zhijiao` |
| 祖安语录 | `diss` `祖安` | `.diss` |
| 发电语录 | `fadian` `发电` | `.fadian kfc` / `.fadian cp 张三 李四` |

`fadian` 的四种口味：`kfc` `psycho`（心理） `tg`（土味） `wyy`（网易云） `cp`（情侣，要两个名字）。
不写口味时随机挑一种。

### 3.3 联网（13 个）

| 功能 | 命令名 | 用法 | 帧数 | 接口 |
|---|---|---|---|---|
| 天气 | `weather` `天气` `w` | `.weather 北京` | 2 | `geocoding-api.open-meteo.com` → `api.open-meteo.com` |
| 一言 | `hitokoto` `一言` | `.hitokoto` / `.hitokoto a c` | 1 | `v1.hitokoto.cn` |
| 状态码猫图 | `httpcat` `猫` | `.httpcat 404` | 1 | `http.cat`（图片，宿主代下） |
| 举牌小人 | `jupai` `举牌` | `.jupai 你好` | 1 | `api.txqq.pro`（图片，宿主代下） |
| 壁纸 | `bizhi` `壁纸` | `.bizhi dongman` | 1 | `api.btstu.cn`（直返图，宿主代下） |
| 二次元图 | `zpr` `二次元` | `.zpr [标签]` | 2 | `api.lolicon.app` |
| 随机 cos | `cosplay` `cos` | `.cosplay` | 2 | `cosplaytele.com`（抓 HTML） |
| 番号查询 | `javdb` `av` | `.javdb ABP-123` | 2 | `javdb.com`（抓 HTML） |
| 卡头检测 | `bin` `卡头` | `.bin 415042` | 1 | `data.handyapi.com` + `lookup.binlist.net`（同轮并行） |
| Epic 限免 | `epic` `限免` | `.epic` | 1 | `store-site-backend-static-ipv4.ak.epicgames.com` |
| 每日新闻 | `news` `新闻` | `.news` | 1 | `news.topurl.cn` |
| 汇率 | `rate` `汇率` | `.rate btc cny 0.5` | 1 | `latest.currency-api.pages.dev` |
| IP 归属 | `ip` | `.ip 8.8.8.8` | 1 | `ipwho.is` + `ip-api.com`（同轮并行） |
| 摸鱼日报 | `moyu` `摸鱼` | `.moyu` | 1 | `api.52vmy.cn`（源站已挂，见 9.2） |

`bin` 与 `ip` 都是**同一轮发两条请求、两个源互相兜底**——一个源 403/超时，另一个的结果照样能出。

### 3.4 语录卡（1 个命令，4 个子命令）

| 用法 | 说明 |
|---|---|
| `.quote 苏东坡: 人生如逆旅` | 带名字出图，套同名人物模板 |
| `.quote 人生如逆旅` | 不署名，只留正文 |
| `.quote 苏东坡[东坡居士]: 人生如逆旅` | 名字里写头衔（方括号是头衔语法） |
| `.quote avatar` | 头像页：三档 + 临时槽 |
| `.quote set 1` / `set 2` / `set 3` / `set tmp` | 从相册选图存进该档 |
| `.quote use 1` / `2` / `3` / `none` | 选默认用哪一档 |
| `.quote people [正文]` | 人物模板：选人（带正文时为「把这段挂到谁名下」） |

出图不是截图，是**本地绘制**：EXPORT 通道交给宿主 `renderSpansToPng`（TextPaint +
StaticLayout + 系统字体），落盘 `.webp` 后直插输入框或系统分享。

---

## 四、主页（不写命令时）

宿主只认 `label` / `grid` / `tabs` 三种节点，一屏放不下 29 个入口，所以主页是四页签。
**每一格都是 `ACTION` 重渲染**——点下去就在面板里出结果，不经过输入框。

| 页签 | 内容 |
|---|---|
| **就地** | 对着输入框里已有的文字直接跑：补空格、倒序、五种 Markdown 包装、Base64/URL 编解码、娇喘体、做语录卡。输入框像算式时多一格「算出这段式子」 |
| **娱乐** | 疯狂星期四 / 掷筊 / 祖安 / 五种发电语录 / 一言，点一下抽一条 |
| **联网** | 天气、猫图、壁纸、二次元、cos、番号、卡头、Epic、新闻、汇率、IP、摸鱼 |
| **语录** | 人物模板格（有头像用图片格、没头像用名字色块）+ 13 个主题色块 + 头像设置入口 |

输入框空时，「就地」与「语录」页会给一行说明而不是给空壳按钮——点了必然报错的格子
不如不放。「就地」页只在输入框**全是数字与运算符**时才出现计算按钮，否则点下去
必然报「含不支持的字符」。

---

## 五、设置项（12 条）

12 条分三组。`profiles` 类型由宿主渲染成原生列表编辑器（新建 / 编辑 / 删除 / 设为主力），
插件侧只读 `ctx.settings`。

### 人物（1 条）

| 键 | 类型 | 说明 |
|---|---|---|
| `people` | profiles | 语录人物模板。一套 = 昵称 + 头衔 + 头像来源 + 名字色 + 主题 |

模板的五个字段：`name`（命令行里写这个）、`badge`（右上角头衔药丸）、`avatar`
（`auto` 跟随默认档 / `1` / `2` / `3` / `tmp` 临时槽 / `none` 不画）、`color`
（`#RRGGBB`，留空按名字哈希自动）、`theme`（13 个主题之一，留空跟随默认）。

模板是**补齐**不是覆盖：命令行写的名字不会被模板改（敲的是谁就该是谁），模板只补
「没写的那几项」。面板上会明确标出「主题：茶（模板）」这种来源，用户才知道自己
什么都没写时那个茶是哪来的。

### 头像（5 条）

| 键 | 类型 | 说明 |
|---|---|---|
| `avatar1` / `avatar2` / `avatar3` | text | 三档头像文件名。由 ASSET 通道写入，一般不手填 |
| `avatarTmp` | text | 临时槽：只在 `.quote t <名>: <文>` 时用一次 |
| `avatarSel` | select | 默认用哪一档：`1` / `2` / `3` / `none` |

### 出图（6 条）

| 键 | 类型 | 默认 | 说明 |
|---|---|---|---|
| `quoteTheme` | select | 紫 | 默认主题。优先级：命令行 > 模板 > 这里 |
| `quoteWidth` | number | 800 | 整张图宽度（320–2160）。发聊天 800 够清楚，做封面 1200–1600 |
| `quoteTextSize` | number | 34 | 正文字号（12–120）。大 = 短句占满，小 = 塞下长文 |
| `quoteWall` | switch | false | 加背景墙。关 = 四周透明，像原生气泡；开 = 一整块深色底 |
| `quoteFormat` | select | webp | 导出格式。WebP 体积约小一半；要无损或带透明预览就 PNG |
| `quoteMaxH` | number | 6 | 单图最高（宽度的 3–12 倍）。超了就缩字重排 |

---

## 六、语录卡的绘制细节

这一节是给要改它的人看的——排版不是随便摆几个字。

### 6.1 13 套主题

| 亮色 | 暗色 |
|---|---|
| 亮灰 `#E7E7E7→#C9C9C9` | 紫 `#372E44→#231D2B` |
| 米白 `#F1E8E0→#D4C5B5` | 黑 `#262528→#1B1A1C` |
| 淡蓝 `#D7E3F0→#B8CCDD` | 灰蓝 `#3C4B57→#27323B` |
| 淡紫 `#E4D9F0→#C7B4D9` | 深红 `#572E36→#3B1F24` |
| 淡粉 `#F5E0D9→#DCC2B8` | 茶 `#57493E→#3A312A` |
| 淡黄 `#F5EFD9→#DCD2B8` | 天蓝 `#35688F→#24455F` |
| | 海蓝 `#26537C→#1B3854` |

紫色那一组必须是精确值 `#372E44` / `#231D2B`：原项目默认底色写的是 `//#292232`
（注意那两个斜杠），走 `startsWith('//')` 分支按 ±35%/∓15% 亮度展开，算出来正是这两个值。
早先写的 `#3B2F43` / `#241D2B` 肉眼几乎看不出，但和官方样例并排时会整体偏亮偏灰一格。

### 6.2 名字七色

名字颜色 = 名字字符串哈希 % 7，同一名字永远同一色（换手机重装都一致）。等价原版的
`peerColorIndex = id % 7`。正文色按底色亮度自动选黑或白（`qtIsLight`）。

### 6.3 头像三档 + 一临时

插件沙箱拿不到相册，唯一能把图弄进插件目录的是宿主 ASSET 通道，而那条通道按
「固定文件名落盘 + 写回 setting 键」工作（换图即覆盖，目录不会堆成几十个
`logo_时间戳.png`）。所以头像天然就是**几个命名槽位**，不是图库。

**没导图不等于没头像**：档位为空时用名字首字（无名字则用正文首字）画圆形文字头像。形状、
尺寸、位置与图片头像完全一致，用户从「没导图」到「导了图」时卡片一点不跳。首字按
**码点**取而不是按 `Char`——emoji 是代理对，按 `Char` 会切出半个画出方块。

头像只跟 `pngSpans` 走：单段文字路径（无 spans）不画头像——那条路是「一段流式文字」，
没有名字行也没有左列，硬塞一个圆只会让文字莫名其妙右移。

### 6.4 宽度账只能算一遍

旧实现是「先按纯文字量宽定画布 → 再把文字区右移让出头像列」，于是量宽时没扣头像列、
绘制时才扣，文字真正能用的宽度比按文字算出来的少一整列头像（34 号字下 112px，约三个汉字）。
一段话本来一行放得下就成了两行。

现在头像尺寸（`hasAvatar` / `avatarSide` / `avatarGap` / `extra`）提到量宽之前，
「测宽 → 定画布宽 → 定文字宽」三步共用同一个 `extra`。以
`.quote 苏东坡: 人生如逆旅，我亦是行人。` 为例（34 号字、留白 56、宽 800）：

| | 画布宽 | 文字区宽 | 正文需要 | 结果 |
|---|---|---|---|---|
| 旧 | 522 | 298 | 408 | 折成两行 |
| 新 | 634 | 410 | 408 | 一行放下 |

另有一道兜底：卡片高度算完后，头像边长收进 `height - 留白×2`，留白极小 + 单行短句时
圆不会画到卡外。

### 6.5 绘制顺序

底色 → 背景图 → 画框 → 头像 → 文字。头像用 `BitmapShader` + `Matrix` 中心裁剪而不是
`clipPath`（后者在硬件加速画布上某些 API 级别有锯齿）。

---

## 七、三条实现决定

### 7.1 不用 `btoa` / `atob`，自带 Base64

宿主 QuickJS 确实有它们（`qjs_jni.c` 用 `JS_NewContext` 而非 `Raw`，会走
`JS_AddIntrinsicAToB`）。**但这是宿主的实现细节**：哪天换成 `NewContextRaw` 或关掉该
intrinsic，插件就会在运行时抛 `btoa is not defined`。插件包和宿主分开升级，这种崩法最难查
——现象是「昨天还好好的，今天装了个宿主更新就坏了」。

自带 30 行实现，代价为零。顺带解决两件事：4 字节 UTF-8（emoji）往返正确、URL-safe
Base64（JWT 那类 `-_` 变体）能解。

### 7.2 图片不占 net 配额

宿主的 `imageUrl` 格子由渲染层后台下载，**不占 net 单轮 8 条的上限**。所以 `httpcat`
`jupai` `bizhi` 三条是首帧直接出图，没有「等一轮网络」的中间态。

反过来，`net` 通道的单轮上限是 8 条，**超了整条指令作废**（不是截断，一条都不发），
所以 `bin` / `ip` 这种「两个源互相兜底」必须压在 2 条以内。

### 7.3 命令只在首帧生效

点「换一条」「换个码」时，宿主会把**上一轮的 `ctx.cmd` 一起带回来**。若不加
`if (act.cmd) rawCmd = act.cmd` 这个判断，用户在 `httpcat` 里点「换一句」就会被
`ctx.cmd` 拽回最初那条命令，面板再也点不动。

同理，`arg` 在 ACTION 里为空时**必须回退到上一轮的 `ctx.arg`**：net 轮询第二轮进来时
`ctx.arg` 常是空的（宿主只回填 `netResponses`，不重放原参数），清成空串会让 `javdb` 的番号、
`weather` 的城市丢掉，表现为「点了没反应」。

---

## 八、面板不返回指令，只返回 grid

宿主渲染器只认 `{type:"grid"|"tabs"|"label"}`。EXPORT / ASSET / SETTINGS 这些前缀的解析
**只发生在格子被点按时的 `commit` 里**，从来不在「面板模型」这一层。

拿 `\uE000EXPORT\uE000{...}` 当 `renderPanel` 的返回值，渲染器 `JSONObject(...)` 会失败并
返回 null，面板显示「面板内容无效」。所以面板永远返回 grid，指令放进对应格子的 `commit`。

| 通道 | 用途 | 本插件用法 |
|---|---|---|
| `REPLACE` | 全量替换输入框 | 结果上屏 |
| `ACTION` | 参数回喂并重渲染 | 所有换页 / 换参数 / 换主题 |
| `SETTING` | 写设置后重渲染 | `.quote use` 切档 |
| `ASSET` | 拉起相册、固定名落盘并写回设置键 | `.quote set N` 导头像 |
| `EXPORT` | 交给宿主导出 / 绘制 | 语录图生成 |

**「↩ 改一改」这类格子已经全部去掉**：面板没有文本编辑控件，把 `.calc (10-3)*4`
塞回输入框让人自己补参数，那是给命令做了张菜单，不是功能页。现在改成一行提示
「改参数：回输入框改「.xxx …」，面板会跟着变」。仍有 `REPLACE` 的地方只剩「内容上屏」
——那才是把内容放进输入框，不是把命令塞回去。

---

## 九、与原仓库的差异

上游 [TeleBoxOrg/TeleBox-Next-Plugins](https://github.com/TeleBoxOrg/TeleBox-Next-Plugins)（MIT）
是 Telegram 机器人插件，本插件只移植**不依赖 TG 服务端数据**的部分。

### 9.1 实现差异

| 原插件 | 本插件 | 原因 |
|---|---|---|
| `diss` 每次 GET `api.oddfar.com` | 内置语料（68 条） | 为一条语录等一轮 net 不值得 |
| `zhijiao` 三投带 800ms 动画 | 一次出结果 | 面板不是聊天流 |
| `zhijiao` 用 `crypto.randomInt` | `Math.random` | QuickJS 无 `crypto` 模块 |
| `mode` 按会话开关自动格式化 | 一次性包装 | 宿主没有「会话」概念 |
| `pangu` 会话级 on/off + 黑白名单 | 只留 `.pangu 文本` | 同上 |
| `yinglish` 用 jieba 分词 | 30 词表 + 单字回退 | 无法引第三方库 |
| `fadian` 远程拉 JSON | 内置 `data.json` | 秒出结果，且离线可用 |
| `cosplay` / `javdb` 用 cheerio | **正则** | 沙箱不能引第三方库；两者 HTML 结构简单，实测可替代 |
| `bizhi` 走 wallhaven JSON | `btstu` 直返图 | 少一帧，且不占 net 配额 |
| `javdb` 下载封面再 sendMedia | `imageUrl` + `imageRef` 格子 | 宿主代下带 Referer，不用落盘 |
| 所有 `sendMedia` | 面板格子 | 输出方式，不影响功能 |
| 所有 `msg.delete`（清理「正在获取」） | 去掉 | 面板没有中间消息 |

**丢掉的**（TG 登录态才有）：管理员头衔、语音波形、真实引用链。名字由用户写在参数里。

### 9.2 源站变更（都是被逼的）

| 命令 | 原用什么 | 换成什么 | 为什么 |
|---|---|---|---|
| `bin` | `bincheck.io` 抓 `og:description` | `data.handyapi.com` + `lookup.binlist.net` | bincheck 对非浏览器直接 403（Cloudflare 盾）。handyapi 返纯 JSON 且字段更全（含 CardTier、Luhn） |
| `rate` | 串行试 `api.exchangerate.host` / `frankfurter.app` | `latest.currency-api.pages.dev` | 前两个已 301 到别处或下线。新的不管 base 是法币还是加密货币都是同一 URL 形状，且一条响应含全部目标币种，永远只需一轮 |
| `moyu` | `api.52vmy.cn/api/wl/moyu` | **未换**，保留原地址 | 实测整域名返 522。试过 `oioweb` `lolimi` `vvshu` `vvhan` `qqsuu` 等 20+ 镜像，全部不可达或返回 PHP 警告文本。**没用假图充数，也没删命令**——源站是第三方的，可能明天复活 |

---

## 十、加一条命令

**纯离线命令**（四步）：

1. 写 `xxxPanel(arg)`，返回 `grid([...])`，结果格子用 `resultCell(显示, 上屏值)`
2. `ALIAS` 里加别名（若要）
3. `renderPanel` 路由里加一行 `if (cmd === "xxx") return xxxPanel(arg);`
4. `manifest.json` 的 `commands` 加命令名

**语料类**：`data.json` 加键，`corpus("键名")` 取用。别写进 `plugin.js`。

**联网命令**：照 `hitokotoPanel` 的写法——先 `readNetResponse(ctx, id)` 判断是否已拿到
响应，没拿到就返回 `netReq(id, url)`。注意超 8 条**整条作废**。

**多页命令**：页面之间跳转一律用 `runOn(cmd, arg)`（`ACTION` 前缀），不要用 `REPLACE`
把命令塞回输入框。

---

## 十一、测试

```bash
# 都在 plugin-packages/ 目录下执行
# 面板契约审计（含全部插件）
node tools/check/check_panels.js
# 设置声明合规（插件读的键必须先声明）
python3 tools/check/check_settings.py
# 联网声明合规
python3 tools/check/check_net_declaration.py
# 本插件专有的「不许把命令塞回输入框」守门
node tools/check/check_telebox_no_cmd_cells.js
```

`check_telebox_no_cmd_cells.js` 会把每条命令的空参与示例参、主页两种输入状态、quote
四个子页全部渲染一遍，逐格检查 `REPLACE` 载荷——不许以 `.` `/` `／` 开头，也不许整段
就是命令名。当前 **45 个面板状态 / 260 个格子全部通过**。做过负向验证（塞一个
`.calc 1+1` 进 calc 菜单，审计当场报红，去掉后立刻恢复）。

### 用真实 HTML 快照测解析

`cosplay` 和 `javdb` 抓 HTML，正则写错的典型表现是「静默返回空」或「返回杂数据」，
单元测试用假 HTML 测不出来。所以这两个直接读真实抓下来的页面快照：

- `cosplay`：实测 `<figure class='gallery-item'>` 用的是**单引号**。只写双引号时会静默
  走兜底分支，把整页推荐图当成套图（174 张 vs 正确的 71 张）。断言「全部图 URL 含
  Aegir」就能咬住。
- `javdb`：`<div class="item">` 嵌套太深，`([\s\S]*?)</div>\s*</div>` 这种配对正则切不出来。
  改成按 `<div class="item">` 切段。断言番号、评分、封面域名、Referer 四项。

### 踩过的两个真 bug

1. **`readNetResponse` 的「只有一条就直接用」兜底**：weather 三帧流程里第二轮只有 geo、
   第三轮只有 forecast，都「只有一条」。兜底让 geo 响应被当成 forecast 解析，表现为
   「点了城市没反应」。改成严格按 id 匹配。
2. **ACTION 分支把 `arg` 清空**：net 轮询第二轮进来时 `ctx.arg` 是空的，原代码
   `else arg = ""` 会把番号/城市清掉。改成「action 的 arg 为空时保留原 arg」。

---

## 十二、打包

```bash
python3 tools/meng_pack.py telebox   # 在 plugin-packages/ 下
# → dist/telebox-v2.3.0.meng
```

包内 5 个条目全部通过 `MengPackage.ALLOWED_ENTRIES` 白名单（`manifest.json` / `plugin.js` /
`data.json` / `icon.xml` / `icon.png`）、`..` 校验、体积上限校验。

**版本号规则**：`2.3.0` 三段 = 每夜版，安装时显示「第三方」徽标（功能完全一致，只是免责标识）。
要取得「官方」徽标必须用**两段**版本号（`2.3`），并把该版本的内容指纹登记进宿主
`meng/app/src/main/java/.../plugin/OfficialFingerprints.kt`。

登记方式：`python3 tools/sync_fingerprints.py`（扫 `dist/` 里现存的 `.meng`，从 zip 内
`manifest.json` 读版本号、按宿主同算法现算指纹，直接改写 Kotlin 表体）。不要手抄——
key 是版本整数编码（三段各占 3 位十进制），抄错一位照样编译通过，安装后静默失配。

---

## 十三、语料来源与许可

`crazy4`、`zhijiao`、`diss`、`fadian/*` 语料提取自
[TeleBoxOrg/TeleBox-Next-Plugins](https://github.com/TeleBoxOrg/TeleBox-Next-Plugins)（MIT）。
抽取方式：从 `.ts` 源码里用 `eval` 读出数组字面量，逐字节保留原文，未做任何改写或清洗
——所以面板里显示的就是原插件的文案，不是自拟。

语录卡的排版 token（七色表、默认底色、13 套主题、名字/正文字号比）来自
LyoSU/quote-api 的 `styles.js` / `constants.js`。