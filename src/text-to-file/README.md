# 文本转文件（text-to-file）

把输入框内容（空则剪贴板最新文本）导出为 txt/md/html 文件，或直接排成一张图片。

> 当前版本 **1.10**（正式版，指纹已登记进宿主官方表）。

## 文件
- `plugin/manifest.json` — 声明（含 defaultFormat 与图片样式共 7 项设置）
- `plugin/plugin.js` — 面板 UI + 格式智能识别 + 文件名预览 + 图片参数拼装

## 怎么改

**加导出格式**：两处——plugin.js 格式按钮数组；宿主 `exportVia()` 的 when 分支（需改宿主重编译）。

**改识别规则**：plugin.js 的 `looksLikeMarkdown()` / `looksLikeHtml()` 正则。
```js
var re = /(^|\n)\s*(#{1,6}\s|[-*+]\s|\d+\.\s|>\s|```|...)/;  // md 特征
```

**改文件名规则**：**两处必须同步**——宿主 `PluginPanelWindow.deriveFileName()`
（决定真实落盘名）与 plugin.js 的 `previewName()`（决定面板上显示的名字）。
两边口径不一致，用户看到的「文件名：xxx」就是假的。

**改列数**：`cols: 1`（单列大按钮）。

**设置项**：`defaultFormat`——auto（智能识别）/txt/md/html。

## 打包
- `python3 tools/meng_pack.py text-to-file` → `dist/text-to-file-v<version>.meng`

## 机制
- 点按 commit = `\uE000EXPORT\uE000` + `{"format":"md","name":"可选名"}` → 宿主 EXPORT 通道
- 宿主：输入框空则读剪贴板 → 写 files/documents/ → FileProvider → 系统分享
- html 自动套 `<!DOCTYPE html>` 骨架；txt/md 原文写入
- EXPORT 是**通用 API**：任何插件都能用（导出任意格式文件）

### 文件名（宿主 deriveFileName）
不给 `name` 时从正文里取：

1. 取首个非空行 → 剥掉行首 Markdown 标记（`#`/`>`/`-`/`1.`/```` ``` ````）与行首行尾 HTML 标签；
2. 在**下标 6..20** 之间找第一个句读（`。！？!?；;，,、`）。找到就收在那里——那是「一句完整短语」的自然结尾；
3. 找不到：整句 ≤16 字就直接用全句；超过就切前 16 字，再退回最近的空格（位置 ≥6 处），避免把英文单词劈成两半；
4. 清洗 `\ / : * ? " < > |` 与换行，去掉尾部 `.` `_` 空格，截到 60 字；
5. 整串不含任何字母/数字/汉字（如「。。。。。」）返回空，由调用方落到「文本 / 笔记 / 页面」。

为什么这两个数字：16 = 一眼能扫完的标题长度；20 = 「带标点的完整短语」上限。导出后正文看不见了，只剩文件名能说明这是什么——所以不用「文本_时间戳」。

**回归测试**：`cd test && node t20.js`（63 项）。这个插件最容易悄悄坏的地方有两处：
①文件名规则——它在 Kotlin 和 JS 里各写了一遍，两边不一致时没有任何报错，只是面板上显示的
名字与实际落盘的名字不同；②图片参数——插件拼的 JSON 与宿主读的键名对不上时同样静默失败
（设置页调了，出图还是老样子）。t20.js 的用例表与 `deriveFileName` 的注释逐条对应，
第 11 节专门守 png* 键名与色值。改规则时两边一起改、一起跑。

### 存成图片（format=png）
- 宿主 `renderTextToPng(source, style)`：`StaticLayout` 排版（M 以下走已弃用构造器）
- 高度按实际排版结果算（下限、上限都由 style 给）；超高先等比缩字号重排，
  缩到可读下限仍装不下才截行加省略号并用 Toast 明确告知「只保留了前面能读清的部分」
- 用 `TextPaint`（`StaticLayout` 要求），不是 `Paint`
- **成功后优先直插当前输入框**（`FcitxInputMethodService.commitImage`），
  目标不支持图片内容提交时才落回 FileProvider 系统分享（MIME `image/png`）

#### 图片样式可配置（1.4 起）
1.3 及更早，这套参数在宿主里是 `private const`：宽 1080、留白 64、字号 42、行距 1.5、白底深字，
**插件一个都改不了**——想换个排面只能改 Kotlin 重编译。1.4 起改成从 EXPORT 通道的 JSON 读：

| JSON 键 | 含义 | 范围（宿主钳制） | 默认 |
|---|---|---|---|
| `pngWidth` | 图片宽度 px | 320..2160 | 1080 |
| `pngPadding` | 四周留白 px | 0..宽/4 | 64 |
| `pngTextSize` | 起始字号 px | 12..120 | 42 |
| `pngLineSpacing` | 行距倍数 | 1.0..3.0 | 1.5 |
| `pngMinHeight` | 高度下限 px | 0..宽×12 | **0**（高度跟内容走） |
| `pngMaxHeight` | 高度上限 px | 宽..宽×12 | 宽×6 |
| `pngMinReadableSize` | 缩字号下限 px | 8..40 | 18 |
| `pngBg` / `pngColor` | 底色 / 字色 | `#RRGGBB` 或 `#AARRGGBB` | 白 / `#202024` |
| `pngAlign` | 对齐 | `left` / `center` | left |
| `pngAutoFit` | 宽度自适应 | `on` / `off` | on |
| `pngMinWidth` | 自适应下限 px | 120..宽 | 240 |

任何一项越界或解析失败 → 退回该项默认值，**不会因为一个参数坏了就出不了图**。
宿主保留的是安全边界（超大位图会让下游应用预览失败），排面本身归插件决定。

插件侧设置页（manifest `settings`，group = 「图片」）暴露 11 项（key 用 `img*`，`pngParams()` 拼进 EXPORT JSON）：
| key | 作用 | 默认 |
|---|---|---|
| `imgWidth` | 图片宽度 px（320..2160） | 1080 |
| `imgFontSize` | 起始字号 px（12..120） | 42 |
| `imgLineSpacing` | 行距倍数（1.0..3.0） | 1.5 |
| `imgPadding` | 四周留白 px | 64 |
| `imgTheme` | 配色（白底深字 / 深底白字 / 米色纸感 / 墨黑底灰白字） | light |
| `imgBgColor` | 背景色 / 渐变（色名 / 色值 / `起色/止色`） | 空 |
| `imgTextColor` | 文字色 / 渐变 | 空 |
| `imgGradientAngle` | 渐变角度（0 左→右，90 上→下） | 90 |
| `imgBgImage` | 背景图（等比缩放铺满，绝不裁切） | 空 |
| `imgFit` | 尺寸自适应（`on` 跟内容走 / `off` 固定宽度） | on |
| `imgAlign` | 文字对齐（left / center） | left |

`THEMES` 表负责颜色映射。

面板上「发成图片 png（1080px · 42号 · 1.5倍行距）」把当前参数直接写出来——
用户改完设置能立刻确认生效没有，不用去设置页反复核对。

**注意**：说明行「图片样式：…（在插件详情页「图片」分组里调）」的 `commit` 必须留空。
写成 `commitFor("png")` 的话，标签说「去设置页」却会在点按时直接出图。

#### 尺寸自适应（1.5 起）
1.4 及更早：宽度恒 1080、高度下限 480——「晚安」两个字也出 1080×475 一整块，
几个字浮在大片空白里。1.5 起自适应默认开：

- **高度**：`pngMinHeight` 默认 0，画多高取决于内容，不再死撑最小高度；
- **宽度**：先按最大宽排一次、量出最长行，再把图收窄到 `内容宽 + 左右留白`。
  收窄有余量保护：+2px 补测量亚像素差（防止右端字被裁半个像素）；
  下限 `max(pngMinWidth, 宽×0.34)`——窄到 1/3 以下一行长句会把图挤成竖条，
  比两边留白更难看；
- 需要固定尺寸（统一规格的封面图）时把「尺寸自适应」设置项关掉，
  传 `pngAutoFit: "off"`，行为退回 1.4。

## 升级注意
- manifest `version` +1；识别正则改完记得用真实 md/html 文本测一遍
- 改完必须重打包 + 重算指纹 + 换掉 `OfficialFingerprints.kt` 里的旧行（key 用
  `MengPackage.parsePluginVersion` 编码：`1.4` → `1004000`）