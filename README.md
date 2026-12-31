<div align="center">

# 梦输入法 · 插件库

**给梦输入法装上新能力的地方。**

插件是纯文本的（一个 `manifest.json` + 一个 `plugin.js`），装进输入法就能用，**不用更新 APK**。

[![插件数](https://img.shields.io/badge/插件-16-6B4FD8?style=flat-square)](#-插件一览)
[![apiVersion](https://img.shields.io/badge/apiVersion-5-8A5FE8?style=flat-square)](#-插件一览)
[![内置插件](https://img.shields.io/badge/已内置-6-2FB36B?style=flat-square)](#-已内置的插件)
[![许可](https://img.shields.io/badge/许可-LGPL--2.1--or--later-555?style=flat-square)](#-致谢与许可)

[⬇ 下载插件](#-下载与安装) · [🧩 插件一览](#-插件一览) · [🛠 自己写一个](#-写一个插件) · [📖 文档](#-文档)

</div>

---

## ✨ 这是什么

梦输入法（`com.meng.ime`）基于 fcitx5 内核，自带联想、纠错、主题、剪贴板、语音……
**插件库负责「还有更多」的部分**：翻译、词典、表情包、文本处理、联网工具箱、API 转发台、甚至把键盘变成钢琴。

一个插件就是一个 `.meng` 文件（本质是 zip）：

```
my-plugin.meng
├── manifest.json   # 叫什么、有哪些设置、被点开做什么
└── plugin.js       # 逻辑（QuickJS 沙箱，标准 ECMAScript）
```

- **不随主程序内置** —— 装不装随你，随发随装
- **不改 APK** —— 输入法更新了插件照样能用
- **装完默认是关的** —— 要在插件列表里手动打开，不会偷偷跑
- **密码框不经过插件** —— 输入内容进插件前就会被拦住
- **官方包带指纹校验** —— 装的时候会算内容指纹，对得上的显示「官方」

---

## ⬇ 下载与安装

1. 在下面的[插件一览](#-插件一览)里点插件名，下载对应的 `.meng` 文件（或从 `dist/` 里直接拿）
2. 打开梦输入法 → **设置 → 插件 → 安装插件** → 选刚下载的文件
3. 回到插件列表，**把新插件打开**

> 想一次装完？到 [Releases](../../releases) 下载 `meng-plugins-all.zip`，在「安装插件」里选它即可。

装完会算一次内容指纹：命中官方指纹表显示 **官方**；未命中显示 **第三方** —— 后者只代表「这个包不是官方发布的」，不代表不能用。

---

## 🧩 插件一览

16 个插件，`apiVersion` 统一为 **5**。绝大多数是「**被点开才算**」——不点开就不存在，对输入零开销。

### 🧠 文本与语言

| 插件 | 能做什么 | 版本 | 下载 |
|---|---|---|---|
| **[翻译](dist/translate-v3.5.meng)** | 中英日韩互译（含简繁），谷歌 / 必应 / bilibili Index-Translate（AI，可选 2B·9B·35B + 术语表）三引擎免钥，亦可填 DeepL / Azure Key。面板里直接选语言与显示方式（纯译文 / 双语 / 三语），每段译文可单独上屏 | 3.5 | [`.meng`](dist/translate-v3.5.meng) |
| **[本地词典](dist/smart-dict-v2.5.meng)** | 约 55 万条离线词库：热点百科、中文词库、英文 Rime 过滤版、古文文集（全唐诗、全宋词、诗经、楚辞、古文观止……）。打开面板即以输入框全文为查询词，点按上屏释义 | 2.5 | [`.meng`](dist/smart-dict-v2.5.meng) |
| **[文本工具](dist/text-tools-v2.3.meng)** | 粘贴时自动跑一遍管线：拼音标注、繁简互转、摩斯编解码、数字转中文、公历农历、年号换算……八种能力各自开关，可任意叠加 | 2.3 | [`.meng`](dist/text-tools-v2.3.meng) |
| **[链接工具](dist/link-tools-v2.3.meng)** | 粘贴时自动还原 `%XX` 转码、剥掉 `utm_*` 等追踪参数、可选只留纯链接；另有短链展开（`t.cn` / `b23.tv`）与链接镜像 | 2.3 | [`.meng`](dist/link-tools-v2.3.meng) |
| **[高级短语](dist/smart-phrases-v2.4.meng)** | 定式文短语面板：输入框内容当变量嵌进句式，格子上显示求值后的成品句，点按上屏整句（整活 / 夸夸 / 吐槽 / 消息体 / 通知……） | 2.4 | [`.meng`](dist/smart-phrases-v2.4.meng) |
| **[艺术字·符号面板](dist/art-symbols-v3.3.meng)** | 氛围组合、爱心、网名装饰、列表/框式模板、分隔线、颜文字、花藤、围合昵称等**整串成品**。网名与正文框会套用输入框里已打好的字，括号与列表上屏后光标停在要填的位置 | 3.3 | [`.meng`](dist/art-symbols-v3.3.meng) |

### 🧰 工具与联网

| 插件 | 能做什么 | 版本 | 下载 |
|---|---|---|---|
| **[梦工厂](dist/dreamworks-v2.13.meng)** | 六宫格工具箱：金融行情（汇率 / 币价 / 股价 / 商品）、单位换算、网页正文抓取、全球天气（三源可选）、**解析**（粘链接自动认站：Pixiv / X 推文 / 微博）、定向抓取。Pixiv 与推文一屏铺 9 张可翻页，缩略图由宿主后台下载、不占联网配额。50 个命令名可从输入框直达 | 2.13 | [`.meng`](dist/dreamworks-v2.13.meng) |
| **[TeleBox 命令](dist/telebox-v3.8.meng)** | 输入框里写 `.calc 1+1` 点「更多」，面板首帧就是结果。**87 个命令名**：四则运算、盘古之白、Base64/URL 编解码、反转、Markdown 标记、离线语料、十几条联网命令、语录卡本地绘制（含头像四档 + 人物模板） | 3.8 | [`.meng`](dist/telebox-v3.8.meng) |
| **[API 控制台](dist/api-console-v4.9.meng)** | 通用 API 转发台：接口逐条独立配置，面板点哪个发哪个。输入框文本经 `{text}` / `{text:json}` / `{text:url}` **显式**流入请求，不写变量就一个字符都不带。支持 `#api` JSON 口令快速配置、MCP（streamable HTTP + SSE） | 4.9 | [`.meng`](dist/api-console-v4.9.meng) |
| **[二维码与条码](dist/barcode-v2.4.meng)** | 生成（样式可调 / 可加 logo / 可铺背景照片）与识别。照片铺满方案下二维码只盖模块中心 1/9，照片几乎原样保留 | 2.4 | [`.meng`](dist/barcode-v2.4.meng) |
| **[文本转文件](dist/text-to-file-v2.5.meng)** | 把输入框内容（空则剪贴板）导出为 txt / md / html，或排成一张图片。**先出预览确认**，点「发出」才直插输入框。宽度、字号、行距、留白、配色、对齐、比例全部可调，短句出小卡片 | 2.5 | [`.meng`](dist/text-to-file-v2.5.meng) |
| **[待办提醒](dist/todo-v2.5.meng)** | 到期提醒（倒计时、临近先提醒、到期周期性再提醒，样式可选 toast / 弹窗）+ 每日任务（手动打卡 / 按当前应用自动打卡） | 2.5 | [`.meng`](dist/todo-v2.5.meng) |
| **[万象助手](dist/wanxiang-assistant-v2.3.meng)** | 万象 Lua 功能的按钮面板：点一下把触发码送进编码流，让 Rime 自己出候选。插件零计算零数据，万象更新后按钮永久有效 | 2.3 | [`.meng`](dist/wanxiang-assistant-v2.3.meng) |

### 🎨 表情与趣味

| 插件 | 能做什么 | 版本 | 下载 |
|---|---|---|---|
| **[贴吧表情](dist/stickers-tieba-v2.2.meng)** | 93 张 webp 贴纸按序平铺展示，点按直接以图片发送 | 2.2 | [`.meng`](dist/stickers-tieba-v2.2.meng) |
| **[橘雪莉](dist/juxueli-v2.3.meng)** | 25 个 GIF 动图表情包，缩略图在面板里自己播放 | 2.3 | [`.meng`](dist/juxueli-v2.3.meng) |
| **[音乐键盘](dist/music-keyboard-v3.3.meng)** | 把键盘变成乐器：26 个字母键有固定音高（三排三个八度），其余按键随机抽 C3–B5 半音。四种真实采样音色，延音可关 | 3.3 | [`.meng`](dist/music-keyboard-v3.3.meng) |

> 只有 `链接工具`、`文本工具`、`音乐键盘` **三个**挂 hook（粘贴 / 敲键时触发），其余都是「被点开才算」。

---

## ⚡ 已内置的插件

这几个已经**转正为宿主原生实现**，随 APK 编译进 dex —— 装好输入法就在插件列表里，无需再装 `.meng`，也卸载不掉（可以停用）：

| 插件 | 包 id | 说明 |
|---|---|---|
| **AI 助手** | `ai-assistant` | 对话、润色、回复、词典、联网搜索（带链接直抓）、识图、生图、用量结算、历史留存 |
| **复读** | `repeater` | 读输入框内容，点按倍数重复 N 次替换上屏 |
| **成对输入** | `auto-pair` | 敲左符号自动补右并把光标停在中间，有选区时把选区包起来 |
| **语音参数** | `tts-voice` | 语音发送的合成参数：语速、音调、输出格式、发送兜底 |
| **收纳** | `tuck-box` | 把别的插件收进自己里面当一个入口（一开始就是原生） |
| **图片剪贴板** | `clip-images` | 剪贴板里的图片管理与发送（一开始就是原生） |

它们不再出现在 `dist/` 里：宿主装载规则是「id 已存在即拒装同名外部包」，继续分发只会让人以为「装了新版」。原 JS 源码存档在 `archive/`。

---

## 🛠 写一个插件

最小插件只要两个文件：

```
my-plugin/plugin/
├── manifest.json   # id / 名称 / 设置项 / 菜单
└── plugin.js       # 逻辑（QuickJS 沙箱，标准 ECMAScript）
```

放好之后在仓库根目录执行：

```bash
python3 tools/meng_pack.py my-plugin
```

产物是 `dist/<id>-v<版本>.meng`，同时自动追加一行到 `dist/RELEASES.tsv` 台账。

**版本号有两种：**

- **`x.y`** —— 正式版。指纹登记进宿主内置官方表 → 安装时显示「官方」
- **`x.y.z`** —— 每夜版。不登记指纹 → 显示「第三方」，随发随装，不用发版 APK

打包是**可复现**的：zip 时间戳固定，源码不变则字节级一致，指纹稳定。用户侧重算指纹比对，就能判断包有没有被改过。

---

## 📖 文档

| 文档 | 管什么 |
|---|---|
| [`src/README.md`](src/README.md) | **宿主接口契约**：manifest 全部字段、settings、menus、面板节点、`meng.invoke` 入口、commit 前缀、`ctx` 分层读法、`meng.*` 公共库、沙箱限制、数据注入 |
| [`src/命令与功能.md`](src/命令与功能.md) | **每个插件各自是什么**：功能、命令表、设置项、实现约束与踩过的坑（含「命令逐条行为」实测节） |
| [`tools/`](tools) | 打包、校验、指纹、端到端验证脚本 |

两份不重叠：一份讲「怎么写」，一份讲「能干什么」。

---

## 🎨 主题也在同一个仓库里

108 套键盘皮肤（99 套编号主题 + 9 套内置）在线展示、试用输入、单套下载：

**[➡ 梦键盘主题展示站](https://zuimengcf.github.io/meng-plugins/)** · **[🎲 随机抽一套](https://zuimengcf.github.io/meng-plugins/#/random)**

---

## 🙏 致谢与许可

- 插件源码与主程序一致，采用 **LGPL-2.1-or-later**
- `telebox` 的部分语料与语录卡排版 token 移植自 [TeleBoxOrg/TeleBox-Next-Plugins](https://github.com/TeleBoxOrg/TeleBox-Next-Plugins)（MIT）与 LyoSU/quote-api
- 音乐键盘采样音源：FluidR3

<div align="center">

**遇到问题 / 想要新插件 → [开一个 Issue](../../issues)**

</div>
