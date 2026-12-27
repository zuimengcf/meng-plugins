# 梦输入法 · 插件开发指南

插件是纯文本：`manifest.json` 声明它是什么，`plugin.js` 写它做什么，可选若干数据与图片。打包成 `.meng`（zip）即可安装，不需要编译 APK。

本文所有字段名、通道前缀、上下文字段、限额数值均取自宿主源码。

## 0. 本文只讲怎么写，不讲写什么

这份文档是**宿主接口契约**：manifest 有哪些字段、面板能返回哪几种节点、commit 前缀怎么拼、`ctx` 分层怎么读、`meng.*` 公共库有什么。

17 个官方插件各自的功能、命令、设置项在 **[命令与功能.md](命令与功能.md)**，那份讲「某个插件对用户是什么样」，不是通用规则。写新插件时对着本文抄接口；想知道某个插件怎么实现，去看它的 `plugin.js`。

两份不重叠，别把业务细节塞进本文，也别把接口契约抄到那份去。

### 0.1 阅读路径

| 你要做的事 | 看这几节 |
|---|---|
| 从零写第一个插件 | 1 → 3 → 6.0 → 6.1 → 6.2 → 6.3 |
| 接一个网络接口 | 6.7，再看 6.5 的 IMGURL / IMGSHARE |
| 做粘贴时改文本的插件 | 7，配合 2.1 的规则文件与 6.4 的 ctx |
| 做敲键音效 | manifest 的 `hooks: ["KeySound"]`，见 3 节 hooks 表 |
| 做一个命令入口（`.xxx`） | 6.13 |
| 面板要显示大量图片 | 6.3 的 `imageUrl` 与 6.7 的配额说明 |
| 包被拒装 | 2 的白名单；`meng_bundle.py --verify` 可先查 |
| 装上显示「第三方」 | 12.2 指纹 |
| 面板一片空白 / 点按没反应 | 13 调试 |

## 1. 最小插件

```
my-plugin/plugin/
├── manifest.json
└── plugin.js
```

```json
{
  "id": "my-plugin",
  "name": "示例",
  "version": "1.0",
  "apiVersion": 5,
  "type": "script",
  "action": "panel",
  "ui": "frame",
  "hooks": [],
  "icon": "extension"
}
```

```js
meng.invoke = function (payload) {
  if (payload.action !== "panel") return "";
  return {
    type: "grid",
    cols: 2,
    cells: [
      meng.ui.cell("早上好"),
      meng.ui.cell("晚安"),
      meng.ui.cell("当前时间", "{time:HH:mm}"),
      meng.ui.cell("字数", "{count}")
    ]
  };
};
```

```bash
python3 tools/meng_pack.py my-plugin    # → dist/my-plugin-v1.0.meng
```

`hooks` 必须显式写 `[]`。缺省值是 `["PasteTransform"]`，面板插件若省略该字段会被归入粘贴链，宿主每次粘贴都会去调不存在的 `transform()`。

## 2. 目录与条目白名单

```
plugin-packages/
├── src/<目录名>/plugin/     打进包的内容
├── dist/<id>-v<版本>.meng   产物
├── dist/RELEASES.tsv        发布台账
└── tools/meng_pack.py       打包脚本
```

目录名与包 id 可以不同（例：目录 `js-link`，id `link-tools`）。打包命令用目录名，产物名用 id。

```bash
python3 tools/meng_pack.py <目录名>
python3 tools/meng_pack.py all
python3 tools/meng_pack.py --record dist/xxx.meng
```

宿主对包内条目做白名单校验，任何未列出的文件名会让整包被拒，报错 `bad entry: xxx`。

| 类别 | 规则 |
|---|---|
| 固定文件 | `manifest.json`、`plugin.js`、`rules.json`、`pinyin.json`、`data.json`、`README.md`、`README.txt`、`LICENSE`、`LICENSE.txt`、`dict.txt` |
| 自绘图标 | `icon.xml`（固定名，Android vector，≤1MB）或 `icon.png`（普通图片规则） |
| 词典 | `dict*.txt`，如 `dict_cn.txt`、`dict_hot.txt`，数量不限 |
| 图片 | `png`/`jpg`/`jpeg`/`webp`/`gif`，文件名限 `[A-Za-z0-9_-]`，平铺包根，不能有子目录 |
| 动画贴纸 | `[A-Za-z0-9_-]+.tgs` |
| 音效 | `mp3`/`wav`/`ogg`/`m4a`，文件名限 `[A-Za-z0-9_-]`，平铺包根 |

单条目 ≤256MB，总和 ≤512MB。zip 条目使用固定时间戳，源码不变则产物字节级不变。`.bak`、`.swp`、`.DS_Store` 等杂项既破坏可复现性也会导致拒装，打包脚本会自动排除。

### 2.1 插件目录与文件清单

插件目录里除了 `plugin.js` 这些固定文件，还可以带素材与数据。**根目录平铺**和
**三个语义子目录**两种布局都支持：

| 位置 | 放什么 | 允许的扩展名 | 层数 |
|---|---|---|---|
| 根目录 | `manifest.json` `plugin.js` `rules.json` `pinyin.json` `data.json` `dict*.txt` `icon.xml` `README.md` `LICENSE`，以及平铺的图片/音效/贴纸 | 见白名单 | 0 |
| `assets/` | 素材：贴纸、头像、音效、动画贴纸 | png jpg jpeg webp gif tgs mp3 wav ogg m4a | 最多 3 层 |
| `data/` | 插件自带数据：配置模板、词库源、规则表 | json txt csv tsv md lua yaml yml | 最多 3 层 |
| `dict/` | 分类词典 | txt | 最多 2 层 |

路径段只允许 `[A-Za-z0-9_.-]`，且**不得以点开头**（这样 `..` 与 `.hidden` 在结构上
就不成立）。任一条目不合规则 → **整包拒装**，错误信息会点出是哪个条目。
`meng_bundle.py --verify` 会用同一套规则先查一遍，不必等装到手机上才发现。

#### 宿主告诉插件目录里有什么

| 字段 | 内容 | 路径形态 |
|---|---|---|
| `ctx.images` | 图片文件名列表（**老字段，语义不变**） | 裸文件名，只含根目录 |
| `ctx.assets` | `[{path, kind, size}]`，`kind` ∈ `image`/`sticker`/`audio` | **相对路径**，如 `assets/stickers/001.png` |
| `ctx.files` | `[{path, size}]`，`data/` 下的文件 | 相对路径，如 `data/template.json` |
| `ctx.dictFiles` | 词典文件列表 | 相对路径，如 `dict/poetry.txt` |

`ctx.images` 之所以保持裸文件名：17 个存量插件把它和设置项里存的值比较，
若改成相对路径，`assets/x.png` 与设置里的 `x.png` 就对不上，表现为
「素材明明在，设置页却显示未选」。要看相对路径请用 `ctx.assets`。

#### 提交时怎么指文件

IMAGE / FILE 通道的载荷既接受裸文件名（老契约，等价于根目录下这个文件），
也接受相对路径：

```js
// 老写法：裸文件名，等价于根目录下这个文件
"\uE001IMAGE\uE001" + "logo.png"
// 新写法：子目录里的素材
"\uE001IMAGE\uE001" + "assets/stickers/001.png"
// 对象写法可带说明文字
"\uE005FILE\uE005" + JSON.stringify({ path: "assets/a.tgs" })
```

宿主用同一处逻辑（`PluginFs`）把这些字符串解析成真实文件，越界一律拒绝。
**不要自己拼绝对路径**——你在沙箱里也拿不到磁盘路径，只能给相对路径。

## 3. manifest 字段

| 字段 | 类型 | 缺省 | 说明 |
|---|---|---|---|
| `id` | string | 必填 | 全局唯一，限 `[A-Za-z0-9_-]`，冲突拒载 |
| `name` | string | `id` | 显示名 |
| `version` | string/int | 必填 | `x.y` 正式版，`x.y.z` 每夜版，见 12 节 |
| `type` | string | `"data"` | 脚本插件写 `"script"` |
| `action` | string | `"clean"` | 脚本插件只有 `"panel"` 有特殊含义 |
| `ui` | string | `"frame"` | 只有 `"frame"` 可用，`"free"` 需授权，宿主拒绝渲染 |
| `hooks` | string[] | `["PasteTransform"]` | 见下 |
| `apiVersion` | int | 必填 | 必须为 `5`。宿主只接受 5，低于或高于都拒载 |
| `icon` | string | `extension` | 内置图标名，见下 |
| `priority` | int | `100` | 越大越先执行 |
| `settings` | object[] | `[]` | 见 4 节 |
| `menus` | object[] | `[]` | 见 5 节 |
| `dict` | object | — | `{"defSearch":true,"panelMax":200}`，见 6.8 |
| `net` | object | — | `{"enabled":true,"timeoutMs":15000}`，见 6.7 |
| `rimeLua` | object[] | `[]` | 从 Rime lua 数据生成词典，见 6.9 |
| `statusAreaHide` | string[] | `[]` | 从「更多」面板隐去被接管的条目，见 6.11 |
| `shortLink` | bool/object | `false` | 粘贴前展开短链，见 6.12 |
| `commands` | string[] | `[]` | 输入框里 `.calc 1+1` 这类命令的入口名，见 6.13 |

`description` 宿主不读取。

### type

| `type` | 需要 | 执行方 |
|---|---|---|
| `"script"` | `plugin.js`，必须非空 | QuickJS 沙箱 |
| `"data"` | 按 `action` 要 `rules.json` 或 `pinyin.json` | 宿主 Kotlin |

`type: "data"` 的 `action` 分支：

| `action` | 需要 | 说明 |
|---|---|---|
| `"clean"` | `rules.json` | URL 净化规则表 |
| `"extract"` | 无 | 链接提取 |
| `"annotate"` | `pinyin.json` | 拼音标注 |

缺对应文件时该插件加载返回 null，插件列表里不出现，不报错。新插件一律用 `type: "script"`。

### hooks

| 值 | 说明 | 宿主发给 `meng.invoke` 的 action |
|---|---|---|
| `PasteTransform` | 粘贴时处理文本 | `"transform"` |
| `KeyCommit` | 上屏前取成对规则表 | `"pairRules"` |
| `KeySound` | 敲键时取音效表 | `"keySounds"` |
| `CaptureTransform` / `PanelRender` / `CommitObserve` | 预留，未实现 | — |

未识别的名字被静默忽略。`hooks` 的作用是路由：声明了什么，宿主才会在对应时机来调你。

注意 `hooks` 只决定**时机**，不再决定**调用哪个函数**——所有时机调的都是同一个
`meng.invoke`，靠 `payload.action` 区分。

### action

manifest 里的 `action` 只决定**宿主给这个插件什么待遇**，与 `meng.invoke` 收到的
`payload.action` 是两件事（后者由 hooks 与打开面板的动作决定）。

脚本插件只判断 `action == "panel"`：

- `"panel"` → 状态栏点按直接打开面板
- 其他值 → 不开面板，设置项仍显示在详情页

粘贴变换插件靠 `hooks: ["PasteTransform"]` 生效，`action` 取值任意，仅供人读。

### icon

`text_format` `language` `library_books` `emoji_symbols` `mood` `emoji_people` `format_quote` `search` `content_paste` `edit` `code` `qr_code` `auto_awesome` `extension` `tune` `settings` `palette` `list_alt` `keyboard` `spellcheck` `emoji_objects` `info` `description` `check` `share` `save` `delete` `android`

## 4. settings

```json
{
  "key": "tone",
  "label": "带声调",
  "type": "switch",
  "defaultValue": "true",
  "group": "基础",
  "hint": "关掉后拼音不带声调符号",
  "quick": true
}
```

| 字段 | 说明 |
|---|---|
| `key` | 插件内唯一。运行时经 `ctx.settings.<key>` 读 |
| `label` | 设置页显示名 |
| `type` | `switch` / `select` / `text` / `number` / `profiles` / `dynamic` / `action` / `datetime` |
| `defaultValue` | 一律字符串 |
| `min` / `max` / `step` / `float` | `number` 用：数值范围、步进、是否浮点 |
| `options` | `select` 用。每个元素是一行「存储值 + 竖线 + 显示标签」，宿主按竖线切开，竖线左侧才是存进配置的值 |
| `group` | 分组名，留空归入「基础设置」 |
| `hint` | 显示在设置项下方 |
| `secret` | 摘要显示「已填（…末 4 位）」，值 ≤4 字符时显示末 2 位，编辑框遮罩 |
| `multiline` | 多行编辑（独立布尔字段，不是 `type` 取值） |
| `quick` | 仅 `switch` 有效，进入状态区「更多」的快速切换 |

`number` 支持 `min`/`max`/`step`/`float`；`dynamic` 点开向插件拉取列表（宿主发 GET、读 JSON，失败降级手填）；`action` 触发任意插件动作（当前宿主白名单仅 `ttsPreview`）；`datetime` 点开选日期时间。

### type=profiles

存储为 JSON 字符串，界面上是原生列表（新建/编辑/删除/设为主力）。

```json
{
  "key": "aiProfiles",
  "label": "提供商配置",
  "type": "profiles",
  "group": "模型",
  "fields": [
    { "key": "name",  "label": "名称",     "type": "text",   "defaultValue": "主力" },
    { "key": "url",   "label": "接口地址", "type": "text" },
    { "key": "key",   "label": "密钥",     "type": "secret" },
    { "key": "model", "label": "模型",     "type": "select", "options": ["a|模型A", "b|模型B"] }
  ]
}
```

字段 `type` 支持 `text` / `secret` / `select` / `multiline`。插件读到 `{"active":"0","items":[{...}]}`。

### 单次授权

用户把某个 `quick` 开关设为「只开这一次」时，宿主不写存储，而是在本次调用里把该键强制成 `"true"`，并在 `ctx.settings._once` 标 `{该键: true}`：

```js
var forced = ctx.settings._once && ctx.settings._once.useSearch;
```

调用结束后标记清除，存储中的总开关保持不变。

## 5. menus

在插件详情页注册入口。

```json
{
  "id": "custom-mirror",
  "title": "自定义镜像",
  "type": "text",
  "editType": "kv",
  "editorTitle": "镜像映射",
  "hint": "每行一条 A=B",
  "defaultValue": false
}
```

| `type` | 行为 |
|---|---|
| `text` | 打开编辑器。`editType: "lines"` 存行列表，`"kv"` 存键值对 |
| `toggle` | 布尔开关 |
| `probe` | 连通性测试，点击调 `probe(ctx)`，见 6.7 |

`lines` 经 `PluginHost.customRules(id)` 读成 `Set<String>`，`kv` 经 `PluginHost.customMirror(id)` 读成 `Map<String,String>`，后者出现在 `ctx.customMirror`。

## 6. 插件入口与面板

本章先讲所有脚本插件共用的入口契约（6.0），再讲面板型插件的具体玩法。

面板型插件自绘键盘区 UI，替代默认候选栏。

### 6.0 统一入口 meng.invoke

所有脚本插件（不管面板、粘贴变换还是按键音效）都只导出**一个**入口：

```js
meng.invoke = function (payload) {
  // payload.action 告诉你这次是哪种调用
  return "...";
};
```

#### payload 字段

| 字段 | 类型 | 说明 |
|---|---|---|
| `action` | string | `"panel"` / `"transform"` / `"probe"` / `"pairRules"` / `"keySounds"` |
| `query` | string | 面板查询词（输入框全文）。`action=panel` 时有效，其余为空串 |
| `text` | string | 待处理文本。`action=transform` 时有效，其余时与 `query` 相同 |
| `ctx` | object | 上下文，见 6.4 |

#### action 是怎么来的

| 谁触发 | action |
|---|---|
| 用户点开面板（状态栏 / 命令入口 / 跨插件跳转） | `"panel"` |
| 粘贴进输入框，且 manifest 声明 `hooks: ["PasteTransform"]` | `"transform"` |
| 用户点设置页的「连通性测试」菜单（`type: "probe"`） | `"probe"` |
| 用户敲下左符号，且声明 `hooks: ["KeyCommit"]` | `"pairRules"` |
| 用户按键，且声明 `hooks: ["KeySound"]` | `"keySounds"` |

插件只需处理自己声明过的 action；其余返回 `""` 即可（空串是「本次不介入」的统一
信号，宿主不会把它当成结果）。

#### 返回值

**必须是字符串**。这是引擎的硬约束：JNI 侧收结果时只接受 JS 字符串，返回对象会
抛 `BAD_RESULT`。

- 面板型：返回 UI 树对象即可，**宿主自动 `JSON.stringify`**（你不需要自己转）
- 粘贴变换：返回改后的文本；返回空串或原样文本 = 不改动
- 成对规则表 / 按键音效表：返回数组或对象，宿主自动转成 JSON 读
- 连通性测试：返回纯文本，直接显示在设置页

#### 三个致命错误

| 错误 | 后果 |
|---|---|
| 没写 `meng.invoke` | 装载期直接拒用，面板打不开（错误信息会说明原因） |
| 把 `meng.invoke` 写在函数里、`if` 里、`setTimeout` 里 | 顶层看不到 → 等于没写 |
| 写了 `var meng = {...}` | 把宿主注入的库整个顶掉，`meng.invoke` 连同所有工具方法一起消失 |

最后一条尤其要注意：`meng` 是宿主注入的**全局对象**，插件只能给它挂属性
（`meng.invoke = ...`），绝不能重新赋值。

#### 公共库 meng.*

宿主在插件源码之前注入一份工具库，不需要 `require`，直接可用。它同时也是 `meng.invoke`
的宿主——两者活在同一个对象上。

| 命名空间 | 方法 | 说明 |
|---|---|---|
| `meng.text` | `trim(s)` | 去首尾空白，null/undefined 归一成空串 |
| | `pad(n,width,ch)` | 左补位，`pad(7,3)` → `"007"` |
| | `brief(s,n,tail)` | 按字符数截断加省略号 |
| | `fmtNum(n,digits)` | 千分位 + 定点小数 |
| `meng.ui` | `cell(text,commit,extra)` | 一个格子，`extra` 里的键并进格子对象 |
| | `label(text,commit)` | 纯文字行节点 |
| | `grid(cols,cells)` | grid 节点 |
| | `image(kind,value,height)` | 图片格，见下 |
| | `tabs(list,activeTitle)` | tabs 节点，`list` 每项是 `{title, body}` |
| | `back(commit)` | 「← 返回」格，`commit` 缺省 `"back"` |
| `meng.net` | `hostOf(url)` | 取主机名，失败返空串 |
| | `resp(ctx,matcher)` | 按 id / 序号 / 谓词取 `netResponses` 一项，未命中返 `null` |
| | `json(text)` | 安全解析 JSON，失败返 `null` |
| `meng.util` | `pick(obj,keys)` | 按白名单挑字段 |
| | `newTok(len)` | 生成随机 token |

**`meng.ui` 只有上面六个成员，没有前缀常量。** commit 前缀要自己写字面量，或用 `String.fromCharCode(0xE000)` 拼——把私用区字符直接写进 `plugin.js` 里容易被编辑器吃掉。

`meng.ui.image(kind, value, height)` 的 `kind` 有四种，对应四种数据来源：

| `kind` | `value` | 等价于格子字段 |
|---|---|---|
| `ref` | 插件目录内的文件名 | `imageRef`（注意：渲染器把 `ref` 归一到 `imageRef`） |
| `data` | base64 字符串 | `imageData` + `imageExt` |
| `url` | `http(s)://` 地址 | `imageUrl` |
| `share` | `http(s)://` 地址 | `imageUrl`，并标记为分享意图 |

`meng.ui.tabs(list)` 里每项的标题键写 **`title`**。渲染器优先读 `label`，读不到才读 `title`，所以两个都能用；但 `meng.ui.tabs()` 传的是 `title`，`activeTab` 也是按这个值匹配。

几个实际省事的用法：

```js
// 不用自己写 null 判空，未命中统一返 null
var r = meng.net.resp(ctx, "1");          // 按 id
var r2 = meng.net.resp(ctx, 0);           // 按序号
var r3 = meng.net.resp(ctx, function (x) { return x.status === 200; });

// 拼格子不用手写对象
return meng.ui.grid(3, [
  meng.ui.cell("早上好"),
  meng.ui.cell("复制", "hello"),
  meng.ui.back("home")
]);

// 中文截断按字算，不会截出半个字
meng.text.brief("一二三四五六", 3);        // "一二三…"

// 数字统一格式，两个插件显示的汇率不会再一个带逗号一个不带
meng.text.fmtNum(1234567.891, 2);         // "1,234,567.89"
```

`meng.version` 是库版本号，插件可以据此判断宿主是否支持某个方法。


### 6.1 面板入口

面板型插件在 `meng.invoke` 里接 `payload.action === "panel"`：

```js
meng.invoke = function (payload) {
  if (payload.action !== "panel") return "";
  return { type: "label", text: "hello" };
};
```

- `payload.query`：打开面板时输入框全文，可能为空串
- `payload.ctx`：见 6.4
- 返回值：UI 树对象。宿主自动 `JSON.stringify`，直接返回对象
- 每次点按、每次写设置都整棵树重渲染，单次预算 50ms。超时则该次渲染被丢弃，面板保持上一帧
- 抛异常或返回空 → 面板显示「面板渲染失败」
- 面板路径不累计连续失败数，不会熔断
- 需要暴露错误原因时自行 `try/catch`，把 `e.message` 画成 label

`payload.text` 与 `payload.query` 在面板调用时是同一个值。保留两个字段名是因为
「面板的第一个实参」在不同插件里有不同叫法（查询词 / 待分析文本），统一叫哪个
都会让一半插件觉得别扭。读哪个都行，宿主保证两者一致。

### 6.2 节点

只有三种，`type` 缺省是 `label`。

```js
{ type: "label", text: "请选择一个", size: 17 }

{ type: "grid", cols: 4, cells: [
    { text: "A", commit: "A" },
    { text: "长条目", span: 2 },
    { text: "#C62828", color: "#C62828", commit: "#C62828" },
    { text: "贴纸", image: "sticker_01.tgs", imageHeight: 80 },
]}

{ type: "tabs", activeTab: "常用", tabs: [
    { label: "常用", body: { type: "grid", cols: 3, cells: [] } },
    { label: "全部", body: { type: "label", text: "…" } },
]}
```

| 节点 | 字段 |
|---|---|
| `label` | `text`、`size`（dp，默认 17） |
| `grid` | `cols`（1–12，默认 6）、`cells[]` |
| `tabs` | `tabs[{label, body}]`、`activeTab` |

`tabs` 行为：

1. 根节点写 `activeTab` 可强制切到指定页，用于「点完选项后重渲染仍停在当前页」
2. 页签按 label 路径记忆，重渲染自动还原
3. 只有一个页签时不画标签栏，直接显示 body

`span` 是跨列数，超过 `cols` 会被夹取。

### 6.3 cell 字段

| 字段 | 类型 | 说明 |
|---|---|---|
| `text` | string | 显示文字 |
| `commit` | string | 点按上屏内容，缺省等于 `text` |
| `span` | int | 跨列数，默认 1 |
| `color` | string | `#RRGGBB`，画成色块 |
| `image` | string | 插件目录内的文件名，画成图片格 |
| `imageHeight` | int | 图片格固定高度（dp）。原图 512–1024px 的二维码必须给值，否则会把键盘顶掉 |
| `imageData` | string | base64 图片数据，不需要落盘 |
| `imageExt` | string | `imageData` 的扩展名，只认 `png`/`jpg`/`jpeg`/`webp`，默认 `png`，解码后单张上限 24MB |
| `imageUrl` | string | 远端图片地址，只认 `http://` / `https://`；渲染层后台下载画缩略图 |
| `imageRef` | string | 下载 `imageUrl` 时带的 Referer，只认 `http://` / `https://`，非法值静默置空 |
| `copyText` | string | 图片格的说明文字。点图时连同图片一起写剪贴板（图片格、`imageUrl` 格、`imageData` 格都认） |
| `icon` | string | 画成「图标 + 文字」竖排格，见下 |
| `pluginId` | string | `icon` 取哪个插件的自带图标；缺省用当前插件 |
| `webviewUrl` | string | 内嵌真 WebView 加载该页（人机验证用），只认 `http://` / `https://` |
| `webviewHeight` | int | WebView 格高度（dp），默认 260，夹在 120–480 |

`image`、`icon`、`pluginId` 三个字段渲染器已支持，但 `schema/panel.json` 还没收录——以本文为准。

`imageUrl` 格子的 `commit` 可以覆盖点按行为，常见用法是**显示缩略图、点按发原图**：

```js
// grid 节点：{ cols: 3 }；每格一个 imageUrl
{ imageUrl: thumb,                       // 小图，面板能铺几十张
  imageRef: "https://www.pixiv.net/",    // pximg 不带 Referer 必 403
  imageHeight: 150, span: 1,
  commit: "\uE007IMGURL\uE007" + JSON.stringify({ url: full, ref: "https://www.pixiv.net/" }) }
```

注意这里 `imageRef` 的两种身份：在**格子**上它是「下载 `imageUrl` 时带的 Referer」；在 IMGURL 载荷的 `ref` 字段里是同一个意思。但 `meng.ui.image("ref", 文件名)` 里的 `ref` 是「插件目录内的文件名」，归一到格子字段 `imageRef`——同名不同义，别混。

**多图一定要走 `imageUrl`，别发 net 请求逐张取。** 宿主 `net` 单轮只有 8 个请求，
且超限时整条 net 指令**作废**（不是截断，一个请求都不发）；而 `imageUrl` 的下载
发生在渲染层，**不占联网请求配额**。一个 20 页的 Pixiv 作品，走 net 要 20 轮才看得完，
走 `imageUrl` 是 9 张一屏、0 个请求。

**`copyText` 与 `cap` 不是一回事**：`copyText` 是格子自带的说明文字，宿主在**点图片那一刻**
就写进剪贴板（不需要插件在 commit 里传任何东西）；`cap` 是 IMGURL / IMGSHARE 参数里的说明文字，
同样在点按那一刻写剪贴板。两者选一个即可，`copyText` 更省事（不用拼 JSON）。

**`icon` 格子**：画成「图标在上、文字在下」的竖排格，用来做插件入口（收纳盒）。`icon` 先找
`pluginId` 那份插件的 `icon.xml` / `icon.png`，再查宿主内置名（见 3 节 icon 列表），全落空退回
拼图图标——不会画出空白格。`commit` 为空时是纯展示格。

**`webviewUrl` 格子**（v1.6）：内嵌真 WebView，用于 CF Turnstile / reCAPTCHA 这类**只有真浏览器
环境才能通过**的人机验证。挑战通过后宿主把 Cookie 存进插件会话表，并提交
`\uE010WEBOK\uE010` 回调插件，插件据此重跑抓取。该格子同样受联网授权约束：插件未授权时
画一行说明而不是空白。

提交通道由宿主按后缀判定：

- `.tgs` → 文件通道，按文件附件提交
- 位图后缀 / `imageData` / `imageUrl` → 图片通道，按图片内容插入，要求目标 App 声明支持该类型

### 6.4 ctx

所有字段都可能缺失，取值前判空。

`ctx` 同时提供**平铺**与**分层**两套写法，读哪个都行。分层是纯增量：顶层旧名一个不动，额外挂上 `input` / `env` / `cache` / `config` 四个分组对象。

| 分组 | 归入什么 | 生命周期 |
|---|---|---|
| `input` | 本次调用的入参：`query` `text` `cmd` `arg` `argv` `cmdPrefix` `cmdAction` `cmdTyped` `formItem` `action` | 每次渲染都可能变 |
| `env` | 环境事实：`pkg` `isUrlField` `isEmailField` `isMultiline` `targetPackage` | 随前台应用/输入框变 |
| `cache` | 宿主替插件查好的数据：`netResponses` `cookie` `clipboard` `clipboardImage(s)` `images` `assets` `files` `dictFiles` `actions` `formats` `results` | 按需填充，没有就是没有 |
| `config` | 跨调用不变的配置：`settings` `store` `rules` `customMirror` | 持久 |

**空组不建**：某组一个字段都没有时，那个对象根本不存在。所以判 `ctx.cache` 是否存在不等于「缓存一定填好了」——不存在就是真的一个都没有。

`ctx.layoutVersion` 表示宿主已支持分层；它不存在说明是老宿主，只有平铺字段。

**平铺字段全表**（分层写法里同名可取，例如 `ctx.settings` 与 `ctx.config.settings` 是同一个值）：

| 字段 | 类型 | 何时有 | 说明 |
|---|---|---|---|
| `query` | string | 总是 | 输入框全文；**从命令入口进来时是剥掉前缀与命令名后的参数**，见 6.13 |
| `cmd` | string | 命令入口 / 输入框命中本插件命令时 | 命令名，已转小写，见 6.13 |
| `arg` | string | 同上 | 命令之后的原样参数串（已 trim，保留内部空白） |
| `argv` | array | 同上 | `arg` 按空白切分的结果 |
| `cmdPrefix` | string | 同上 | 用户实际敲的前缀 `.` `/` `。` |
| `cmdAction` | string | 同上 | `commands.json` 里为这条命令声明的动作，宿主透传 |
| `cmdTyped` | string | 同上 | 用户实际敲的那个写法（别名时与 `cmd` 的主名不同） |
| `formItem` | object | 顶部表单回传时 | `\uE011TODOFORM\uE011` 提交的表单内容 |
| `results` | array | 带 `dict_*.txt` 时 | 词典查询结果，见 6.8 |
| `settings` | object | 声明 settings 时 | 键 → 值，值一律字符串 |
| `settings._once` | object | 有单次授权时 | 见 4 节 |
| `rules` | array | 声明了 `rules.json` 时 | `customRules` 读取的行列表 |
| `customMirror` | object | 菜单填了 `kv` 时 | 用户键值对 |
| `store` | array | 总是 | `store.json` 内容，见 9 节 |
| `clipboard` | string | 近 10 分钟有剪贴板文本时 | 最新一条，上限 32KB |
| `clipboardImages` | array | setting `clipboardImage` 打开时 | 剪贴板图片 data URL，最多 2 张，长边 1024 |
| `clipboardImage` | string | 同上 | `clipboardImages[0]` 的单值写法 |
| `actions` | array | 引擎注册了 action 时 | `{id, name, shortText, isChecked, menu}` |
| `formats` | array | 总是 | 码制清单 `{id, label, encode, decode}` |
| `images` | array | 总是 | 插件目录图片文件名，最多 30 个，已排除 `code_*` |
| `assets` / `files` / `dictFiles` | array | 对应子目录有内容时 | 相对路径清单，见 2.1 |
| `pkg` / `targetPackage` | string | 有前台应用时 | 目标包名 |
| `isUrlField` / `isEmailField` / `isMultiline` | bool | 有输入框时 | 当前输入框的性质 |
| `action` | object | 点按回喂时 | 上次返回的 ACTION 参数，见 6.5 |
| `netResponses` | array | 联网轮次中 | 上一轮 HTTP 结果，见 6.7 |
| `cookie` | string | 宿主代取过 Cookie 时 | 该站点的会话 Cookie |

`clipboardImages` 默认不注入，需在 manifest 声明一个 key 为 `clipboardImage` 的开关并由用户打开。

### 6.5 commit 前缀

`commit` 是字符串，宿主按前缀判断点按行为。前缀是私用区字符（`\uE0xx`），正常文本不会撞上。

| 写的内容 | 宿主行为 | 用途 |
|---|---|---|
| 任意文本 | 求值占位符后上屏 | 最普通 |
| `\uE000REPLACE\uE000` + 文本 | 替换输入框全文 | 词条点按 |
| `\uE00CRAW\uE00C` + 文本 | 原样上屏，跳过占位符求值 | 扫码结果、外部数据回填 |
| `\uE000EXPORT\uE000` + `{"format":"txt"}` | 导出输入框（空则剪贴板） | 保存为 txt / md / html |
| `\uE002ACTION\uE002` + JSON | 参数回喂 `ctx.action` 并重渲染 | 二级页、功能入口 |
| `\uE003SETTING\uE003` + `{"set":[{"key","value"}]}` | 写设置后重渲染 | 面板内改配置 |
| `\uE004KEYS\uE004` + 文本 | 逐字符经 fcitx5 按键注入 | 触发 Rime processor |
| `\uE007IMPORT\uE007` | 拉起图片选择器，结果进剪贴板库 | 识图 |
| `\uE008STORE\uE008` + `{"op":"push","item":{}}` | 写 `store.json` | 历史记录 |
| `\uE009LUADICT\uE009` + JSON | 从 Rime `lua/` 搬数据成词典 | 见 6.9 |
| `\uE00AACT\uE00A` + `{"id":N}` | 翻转 fcitx 状态 action | 引擎开关 |
| `\uE00BCODE\uE00B` + JSON | 生成 / 识别码图 | 见 6.10 |
| `\uE00DASSET\uE00D` + `{"key":"logo"}` | 拉起选择器，图落进插件目录并把文件名写回设置 | 选 logo / 背景图 |
| `\uE006IMGDATA\uE006` + `{"data":"<base64>","ext":"png"}` | base64 落盘到 `gen/` 后按图片直插 | 生图结果 |
| `\uE001IMAGE\uE001` + 文件名 或 `{"name":"x.jpg","cap":"…"}` | 插件目录内的图片按图片内容直插；`cap` 写剪贴板 | 贴纸 / 已落盘的图 |
| `\uE005FILE\uE005` + `{"name":"x.tgs"}` | 插件目录内的文件按**文件附件**提交 | 动画贴纸 / 任意文件 |
| `\uE00ESOUND\uE00E` + 文件名 | 播一次插件目录内的音效（mp3/wav/ogg/m4a），不上屏 | 音乐键盘 |
| `\uE00FOPENURL\uE00F` + URL | `ACTION_VIEW` 交给系统浏览器/播放器，只认 http/https | 外链、视频页 |
| `\uE010WEBOK\uE010` + JSON | WebView 挑战通过后的回喂（插件据此重跑抓取） | 人机验证后续 |
| `\uE011TODOFORM\uE011` + JSON | 拉起顶部小表单窗，用户填完回传 | 待办 / 提醒 |
| `\uE012REPLACERAW\uE012` + 文本 | **按字节**全量替换输入框，不求值占位符 | 译文回填 |
| `\uE013CLEAR\uE013` | 清空输入框（`commitText("")` 失败时用 `deleteSurroundingText` 兜底） | 生图后清提示词 |
| `\uE014OPENPLUGIN\uE014` + 插件 id | 直接打开另一个插件的面板 | 收纳盒类插件 |
| `\uE015UNTUCK\uE015` | 把被收纳的插件全部放回状态区 | 收纳盒类插件 |
| `\uE016CLIP\uE016` + 文本 | 直接写入系统剪贴板，带长度提示 | 长文本「复制全部」 |
| `\uE007IMGURL\uE007` + `{"url":"…","ref":"…","cap":"…"}` | 下载该地址 → 直插输入框；`cap` 自动写入剪贴板 | 点按缩略图发原图 |
| `\uE008IMGSHARE\uE008` + `{"url":"…","urls":["…",…],"ref":"…","cap":"…","name":"…"}` | 下载后**拉起系统分享面板**，`cap` 作文本一起交出 | 分享图片 / GIF / 视频 / 音频 / 多图 |

`IMGURL` 与 `IMGSHARE` 的分工是**「插进来」vs「发出去」**，不是两种图片格式：
前者把字节提交进当前输入框，图会随输入框内容一起发；后者是 `ACTION_SEND`，
让用户选目标 App。用户在推文解析里点「分享视频」，要的是后者。

`IMGSHARE` 收的不只是图（v1.12 起）：字节按魔数判 PNG/JPEG/GIF/WebP/MP4/MOV/M4V/WebM/MP3，
上限从 24MB 放宽到 **64MB**（分享只是把文件交出去，不用解码成位图，24MB 会让两分钟的视频发不出去）。
认不出格式就报不支持，**不按 `.jpg` 兜底落盘**。`cap` 的落地效果取决于接收端——
`ACTION_SEND` 只有一个 `EXTRA_TEXT`，微信/QQ 可能拆成两条或直接丢，这不是宿主能控制的。

**多文件分享（v1.13）**：参数里除了 `url`（单文件，老契约不变），还可以给 `urls` 数组——
一次下载多个文件后走 `ACTION_SEND_MULTIPLE` 整组交出。数组上限 **9 个**、单个文件仍限 64MB，
只认 http/https。`name`（可选）作为这组文件的语义名（歌名/标题）：单文件直接用它当文件名
（歌名 —— 歌手.mp3），多文件自动加序号前缀（`1of3_标题`），不传则回退 `gen_<哈希>_<字节>`。
宿主在拉起分享面板前会把 `cap` 自动写入系统剪贴板——微信/QQ 不读 `EXTRA_TEXT`，发完图
直接在输入框粘贴即可。

**`autoCopyCaption` 设置项（可选，默认 `true`）**：插件在 manifest 的 `settings` 里声明
`{"key":"autoCopyCaption","type":"switch","defaultValue":"true"}` 后，用户就能关掉上面这个
「自动写剪贴板」的行为。理由是剪贴板是全局副作用：Telegram 之类本来就会带文字，写剪贴板只是
把用户原先复制的东西顶掉。值为 `"false"` 时宿主完全不碰剪贴板，只走 Intent 的文字槽位；
未声明该键的插件按开处理，行为与旧版一致。`IMGURL` / `IMGSHARE` / 直插失败转分享三条路径
共用这一个开关。
**复制发生在点按那一刻，与这张图最后怎么出去无关（v1.15）**：`cap` 的写入剪贴板放在解析出
参数之后、下载之前。所以点第一张、第二张、第九张都一样会复制；下载失败、图片插不进输入框、
转成分享面板，文字也都已经在剪贴板里。如果交给「插入成功后再复制」，第二张图往往会因为
前一张已经在输入框里而走到别的分支，用户看到的就是「只有第一张复制了」。
顺带 `\uE007IMAGE\uE007`（本地图，直接从插件目录读文件）也接受同样写法：
`\uE007IMAGE\uE007` + `{"name":"gen\/x.jpg","cap":"…"}`。传纯文件名（老契约）时不含文字，
行为与旧版完全一致。

RAW 的用途：默认点按会把 `{editor}` `{count}` `{time}` `{rand}` `{caret}` 当模板换成实时值。外部数据回填时，源数据本身可能就含 `{"count": 3}` 这类字符串，求值后上屏的就不是原内容，且不报错。凡属外部数据回填的，一律走 RAW。

### 6.6 占位符

写在 `commit` 里，点按上屏时求值。

| 占位符 | 结果 |
|---|---|
| `{editor}` | 输入框全文；读不到或为空 → 空串 |
| `{count}` | 输入框字符数（Unicode code point） |
| `{tokens}` | 输入框的 AI token 估算 |
| `{time}` | 当前时间 `HH:mm:ss` |
| `{time:格式}` | 按 `DateTimeFormatter` 模式格式化 |
| `{date}` | `yyyy-MM-dd` |
| `{now}` | 毫秒时间戳 |
| `{rand:n}` | n 位随机十六进制，n 缺省 16，范围 1–512 |
| `{rand:alnum:n}` | n 位随机字母数字 |
| `{caret}` | 光标停放标记 |

占位符只在点按上屏时求值，不在 `text` 里求值。要在面板上显示实时时间，需在渲染时自己算（沙箱有 `Date`）。

`{tokens}` 是启发式估算：英文约 4 字符 1 token、CJK 每字 1、标点约 2 个 1，误差 ±15% 量级。

`{caret}` 写成 `（{caret}）`，上屏后光标停在括号中间。求值层只把它变成标记字符，光标摆放由输入法服务完成。

未识别的 `{..}` 原样保留。

### 6.7 联网

manifest 中声明：

```json
{ "net": { "enabled": true, "timeoutMs": 15000 } }
```

未声明时返回 net 指令会被忽略，按普通模型渲染。

`meng.invoke` 可以返回 net 指令，宿主执行后把结果回喂 `ctx.netResponses` 并再次调用
（同一个 action！宿主每轮都发 `action: "panel"`，所以插件靠「netResponses 有没有」
判断现在是第几轮）：

```js
meng.invoke = function (payload) {
  if (payload.action !== "panel") return "";
  var ctx = payload.ctx || {};
  if (!ctx.netResponses) {
    return { type: "net", requests: [
      { id: "1", url: "https://api.example.com/x", method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ q: payload.query }) }
    ]};
  }
  var r = meng.net.resp(ctx, "1");
  if (!r || r.status !== 200) return { type: "label", text: "请求失败" };
  return { type: "label", text: r.body };
};
```

| 项目 | 限制 |
|---|---|
| 单轮请求数 | 8 |
| 单请求体 | 2MB |
| 单响应体 | 32MB |
| 轮次上限 | 5 |
| 单请求超时 | 默认 15s，上限 60s |
| 返回形状 | `[{id, status, body}]`，`status = 0` 表示失败 |

**单轮 8 条、超了整条作废**：`requests` 长度超过 8 时宿主不是截断前 8 条，而是让整条 net 指令失效
（`parseDirective` 返回 null，按普通模型渲染）。一次发 9 条的结果是一条都不发、插件看到空的
`netResponses`——看起来像「网络挂了」，其实是自己把自己关了。

要一屏显示多张图，别拿 net 去逐张取，走 **`imageUrl` 格子**（6.3）：那是渲染层下载，不占这里
的配额，20 张图 0 个请求。net 通道留给「必须拿到文本/JSON 才能决定下一步」的场合。

回喂时整包 `ctx` 的 UTF-8 字节数限制在 64MB 的 80% 以内（约 51MB）。超出时宿主截断 `body`（先截历史响应，再逐级截最后一条），`id` 与 `status` 始终保留，脚本状态机照常推进。被截断的 `body` 末尾带说明。

轮次也不是无限：最多 5 轮。5 轮走完脚本还在要 net，宿主直接给诊断面板，写明轮次已用完与最后一个请求的状态——
插件拿不到第 6 次机会，所以「先查一次拿到作品号，再查一次拿页列表，再逐页取图」这种链式写法在页数多的时候必然中途断掉。

URL、头、体全部由插件构造，宿主只转发。

连通性测试：`menus` 里 `type: "probe"` 的项点一下发 `payload.action === "probe"`，写法与面板入口相同（同样可返回 net 指令并跑完整轮循环），但返回纯文本给设置页展示。在 `meng.invoke` 里没有处理 `probe` 分支时，宿主显示「插件未实现 probe()」。

### 6.8 词典

包内有 `dict_xxx.txt` 时，宿主建成 SQLite 缓存，查询结果注入 `ctx.results`（`[{word, def}]`）。

```json
{ "dict": { "defSearch": true, "panelMax": 200 } }
```

- `defSearch`：把释义列纳入匹配
- `panelMax`：单次查询返回上限，默认 60，夹在 1–500

查询来源由 ACTION 参数指定：

```js
{ type: "grid", cols: 4, cells: [
    { text: "列出全部", commit: "\uE002ACTION\uE002" + JSON.stringify({ all: true, src: "dict_chem.txt" }) },
    { text: "查「赣」", commit: "\uE002ACTION\uE002" + JSON.stringify({ q: "赣" }) },
]}
```

- `q`：查询词，优先于输入框全文。二级页下钻必须用它，因为点面板时输入框往往是空的
- `all: true`：不查询，直接扫表列出条目
- `src`：只列来自该文件的条目

查询策略按序执行，凑够 `panelMax` 即停：

1. 精确点查 `word = q`
2. 前缀 `word LIKE 'q%'`（ASCII 大小写不敏感）
3. 子串 `word LIKE '%q%'`
4. 释义反查（仅 `defSearch: true`）：`def LIKE '%q%'`，要求释义含中文，纯拼音释义被排除

`q` 长于 8 字符时改走最大正向匹配：从头逐位置试 1–6 长度点查，收集输入框内出现过的所有词条。`q` 为空时宿主不扫表，`ctx.results` 为空数组。

无词典文件的插件 `searchDict` 返回 null，`ctx.results` 同样为空数组。

首次查询把 `dict_*.txt` 建成 `dict.db`，之后走索引。装完插件后的后台预热会提前完成这一步。

### 6.9 从 Rime Lua 搬数据

沙箱没有文件系统，读不到 Rime 用户目录 `lua/data/` 下的 txt。在 manifest 声明规则，宿主在打开面板前搬好：

```json
{ "rimeLua": [
    { "from": "data/tips_show.txt", "prefix": "车牌：", "out": "dict_car.txt",
      "autoOrient": true, "catalog": "__cat_" }
]}
```

| 字段 | 说明 |
|---|---|
| `from` | `lua/` 下的相对路径，必填 |
| `prefix` | 只取以此开头的行的提示值，空则全收 |
| `out` | 输出文件名，必须 `dict*.txt`，默认 `dict_lua.txt` |
| `reverse` | 反向建索引，默认 `true` |
| `merge` | 与已有同名文件合并，默认 `true` |
| `autoOrient` | 自动推断词列与释义列，默认 `false` |
| `catalog` | 生成 `<catalog><首字>\t<首字>` 索引行 |

只开放 `lua/` 子树。

放 manifest 而非脚本的原因：manifest 在装包时解析，宿主读插件前就知道要哪几份数据；脚本没有 fs，也无法在渲染前执行；LUADICT 通道是点按触发，会变成依赖用户手动操作。

源文件不存在时不清空已有产物，保留上一份数据。

### 6.10 码图

沙箱没有位图、base64、文件系统，像素运算交给宿主。

```js
// 生成
{ commit: "\uE00BCODE\uE00B" + JSON.stringify({
    op: "encode", text: "https://example.com", format: "qrcode",
    size: 512, ec: "M",
    fg: "#000000", bg: "#FFFFFF", gradient: "none",
    shape: "square", eyeFrame: "square", eyeBall: "square",
    eyeRingAlpha: 100, logo: "logo.png", logoScale: 22, logoMargin: 8,
    bgImage: "bg.png", bgStrength: 40,
    caption: "扫码打开", captionSize: "中",
    preview: false,
    save: { colorFg: "#000000" }
})}

// 识别
{ commit: "\uE00BCODE\uE00B" + JSON.stringify({
    op: "decode", source: "clipboard"
})}
// 或 source:"file", file:"x.png"
```

生成结果回喂 `ctx.action.code`：

```
{ op:"encode", ok, file, format, bytes, error, warning, text, size, margin, ec, preview, style }
```

`warning` 表示图已生成但自检解码未读回原内容，此时应提示调高强度或换码制，而非报生成失败。

`file` 是落进插件目录的文件名，直接用于画格子：`{ text:"结果", image: r.file, imageHeight: 200 }`。

识别结果：`{ op:"decode", ok, items:[{text, format, x, y}], error }`。

`save` 用于一次点按同时改设置并画图：SETTINGS 通道画不了新预览，CODE 通道存不下选择。其白名单规则与 SETTINGS 通道一致。

`preview: true` 表示这是样式页预览而非正式生成，宿主原样回传，由插件决定留在哪一页。

`logo` / `bgImage` 只接受插件目录内的文件名，不接受路径。

### 6.11 引擎开关

fcitx status action 被搬进 `ctx.actions`：

```js
ctx.actions.forEach(a => {
  // a = { id, name, shortText, isChecked, menu }
});
```

点按交回 id，宿主调 `activateAction(id)` 让 fcitx 翻转：

```js
{ text: a.shortText, commit: "\uE00AACT\uE00A" + JSON.stringify({ id: a.id }) }
```

插件不内置开关名或档位数据，全部由 fcitx 现算。

这些 action 同时出现在「更多」面板，两处都画会重复。用 `statusAreaHide` 声明接管：

```json
{ "statusAreaHide": ["context_reorder", "abbrev", "fcitx-rime-wanxiang*"] }
```

匹配对象是 `action.name`（注册名），大小写不敏感：

- 含 `*` → 通配
- 不含 `*` → 全等，或按 `-<pattern>` 后缀匹配

仅在插件 Enabled 时生效；插件停用或不兼容时条目自动回到「更多」。

### 6.12 短链展开（shortLink）

声明后，宿主在**粘贴管线之前**把文本里的短链换成它一跳之后的目标地址：

```json
{ "shortLink": true }
```

也接受对象写法 `{"shortLink": {"enabled": true}}`，与 `net`/`dict` 的声明风格一致。

| 约束 | 说明 |
|---|---|
| 只跟一跳 | `instanceFollowRedirects=false`，读到第一个 `Location` 就停，不递归 |
| 不访问目标 | 解析出的地址**只作为文本**写回待上屏内容，宿主不去请求它 |
| 域名白名单 | 只认 `t.cn` `b23.tv` `xhslink.com` `bit.ly` 等已知短链服务，野域名不动 |
| 预算 | 单请求 700ms、整次 1400ms、最多展开 2 条，超时静默放弃（粘贴照常上屏原文） |
| 上限 | 输入超过 4096 字符直接放弃 |

**为什么由插件声明、实现放在宿主**：脚本层没有网络能力（联网只能靠 `net` 指令，只有面板渲染与 `probe` 两条路径会处理），而粘贴管线是 100ms 级同步链，塞不进一次 HTTP 往返。

**开关语义**：本插件未启用、被熔断时短链不会展开。统计记在声明者名下（`calls`/`avgMs`），失败不计入 `consecutiveFailures`，一次网络抖动不会把插件熔断。

**宿主不认识任何插件 id**：谁声明谁生效，取第一个可用者。

### 6.13 命令入口（commands）

声明本插件接管的命令名。用户在输入框里敲 `.calc 1+1` 后点「更多」，宿主**直接打开这个插件的面板**，而不是弹面板列表。

```json
{
  "action": "panel",
  "hooks": [],
  "commands": ["calc", "c"]
}
```

#### 前缀

`. ` `/` `。` 三者等价。`。` 是中文标点下敲 `.` 得到的结果，用户心里的意思仍是「点」——让他为了用插件去切一次中英标点，是宿主在给用户出难题。

```text
.calc 1+1        ← 英文句号
/calc 1+1        ← 斜杠
。calc 1+1       ← 中文句号
```

#### 宿主剥命令，插件只拿参数

这是整个机制的核心：**前缀和命令名不会进到 `ctx` 里**。

```js
meng.invoke = function (payload) {
  var ctx = payload.ctx || {};
  // 用户敲的是「.calc 1+1」，这里拿到的：
  ctx.cmd        // "calc"      命令名（已转小写）
  ctx.arg        // "1+1"       命令之后的原样参数串
  ctx.argv       // ["1+1"]     按空白切分
  ctx.cmdPrefix  // "."         用户实际敲的前缀（要复述命令时用）
  ctx.query      // "1+1"       命令入口下 query 也是参数，不含前缀与命令名
  ctx.cmdAction  // "fx/rate"   commands.json 里为这条命令声明的动作（宿主原样透传）
  ctx.cmdTyped   // "汇率"       用户实际敲的那个写法（别名时与 cmd 不同）
}
```

`cmd` 给的是**主名**，不是用户敲的写法：`汇率` 与 `rate` 是同一条命令，插件若按
`ctx.cmd` 做 if-else，两种写法会走进两个分支——而那正是别名机制要消灭的分叉。
想复述用户原话（「你敲的是 .汇率」）用 `ctx.cmdTyped`。

`cmdAction` 是 `commands.json` 里声明的那一栏，宿主不认识它的取值、只负责透传。
有了它，插件不必再维护一份「名字 → 动作」的别名表（那是第二个真相源，
改一边忘一边就是「敲了命令却停在首页」）。

**为什么必须由宿主剥**：沙箱里没有 `require`，公共切分函数无法共享。若各插件自己切，`.天气 北京` 与 `.天气北京` 在不同插件里的行为就会不一致（支不支持无空格、全角空格算不算分隔符），而这种不一致对用户是纯粹的困惑。规则只能有一份，且在宿主。

#### 误吞防护

宿主只在**首字符是字母或 `_`** 时才认定这是命令：

| 输入 | 是否命令 | 原因 |
|---|---|---|
| `.calc` `.天气` `.crazy4` `.git-pr` `.mp3` | ✅ | 首字符是字母 |
| `.5` `.25` `.3元` | ❌ | 首字符是数字（小数、价格） |
| `...` `。。。` `……` | ❌ | 第二字符仍是标点（省略号） |
| `/` `/2` | ❌ | 单独斜杠、斜杠后接数字 |
| `/sdcard/x` | ⚠️ 语法上是命令 | 但没插件注册 `sdcard` → 照常弹「更多」 |
| `好。明天见` | ❌ | 前缀不在开头 |

取舍是「宁可漏判、不可误吞」：漏判时用户看到「没反应」，误吞时他看到「打不出我要的字」。

#### 匹配规则
| 规则 | 说明 |
|---|---|
| 大小写不敏感 | `.Calc` 与 `.calc` 同一条 |
| 全等匹配，不做前缀 | `.calc2` 不命中 `calc` |
| **重复即双方都不工作** | 两个插件都声明 `c` 时，**谁都不响应**这条命令，宿主弹出「`c` 被 A、B 同时声明」。见下 |
| 只在启用时生效 | 插件被停用/熔断/不兼容时命令不响应，「更多」照常弹面板 |
| `ui:"free"` 不参与 | 自由绘制面板宿主不渲染，路由过去也是空白 |

#### 冲突不仲裁，双方一起作废

没有任何仲裁规则。重复声明的那条命令**两个插件都不响应**，宿主弹出提示点名是哪两个插件撞了。

理由：任何「挑一个赢家」的规则都会让同一个命令的去向随安装顺序、别名长度、装卸动作而变，用户看不出原因也复现不了。直接作废并把名字点出来，用户自己去关掉一个——这是有解的。

代价是插件作者必须先查一遍再命名（`tools/check/check_commands.js` 会查）。换来的是任何一次点按的去向都确定。

冲突只影响撞名的那一条：A 还声明了 `calc`，那条照常可用。


#### 点按重渲染时参数仍在

面板里点一次格子会重渲染。宿主在每次重渲染时都会把 `cmd`/`arg`/`argv` 重新带上，所以「输入 `.calc 1+1` → 面板显示 `2`」之后点一下「复制」，参数不会丢。

#### commands 里写什么

| 写法 | 结果 |
|---|---|
| `"calc"` | ✅ 注册 `calc` |
| `" calc "` | ✅ trim 后注册 |
| `".calc"` / `"/calc"` | ✅ 前缀被去掉（有人会照用法写） |
| `""` `"   "` | ❌ 空串丢弃 |
| `"calc 1+1"` | ❌ 含空格，是「用法」不是「命令名」，整条丢弃 |
| `5` `null` `{}` | ❌ 非字符串丢弃 |
| `["calc","Calc"]` | ✅ 去重后只剩 `calc` |

写错不会让插件装不上：坏项被丢弃，其余字段照常解析。

## 7. 粘贴变换插件（hooks: ["PasteTransform"]）

不画界面，只在粘贴进输入框时改文本。

### 7.1 粘贴变换契约

```js
meng.invoke = function (payload) {
  if (payload.action !== "transform") return "";
  return payload.text.replace(/.../g, "...");
};
```

返回空串表示不改动，宿主走 NotHandled，不上屏。

| 约定 | 说明 |
|---|---|
| 入口函数名 | `transform` |
| 参数 | `(text, ctx)`：待粘贴原文、上下文对象 |
| 返回 | 必须是字符串。返回值与入参相同 = 未处理，不计入改动链 |
| 抛异常 / 超时 | 该插件被跳过，上一步输出传给下一个插件 |
| 表示不处理 | 原样返回 `text` |

多插件按 `priority` 从大到小执行（默认 100），同优先级按注册序。每个插件的输出是下一个的输入。

### 7.2 ctx

```js
ctx = {
  isUrlField: false,
  isEmailField: false,
  isMultiline: true,
  targetPackage: "com.tencent.mm",
  settings: { },
  customMirror: { },
  store: [ ]
}
```

`targetPackage` 可能缺失。`store` 在粘贴路径下同样可用（同一个 `store.json`），但粘贴路径预算只有 100ms。

### 7.3 管线时序

```
粘贴触发
  → 逐插件执行 onPaste，单插件上限 100ms
      → 抛异常：跳过该插件，用上一步输出继续，失败计数 +1
      → 超时：跳过该插件，用上一步输出继续，不计失败
      → 返回空串：整条链提前结束
  → 整条管线总上限 150ms
      → 超时：整条管线放弃，粘贴原文
  → 连续抛异常 3 次的插件被标记熔断，不再进入粘贴链
```

熔断只作用于粘贴链。面板路径不累计连续失败数，不会被熔断（见 6.1）。熔断后设置页显示「已熔断」，关掉再打开可清零。

粘贴插件里避免：

- 对几 MB 文本逐字符处理
- 多层嵌套回溯的正则
- 自建索引或缓存结构
- 先遍历全文再决定是否处理——改用低成本的前缀或长度判断

## 8. 成对输入（hooks: ["KeyCommit"]）

敲左符号自动补右，光标停在中间。

### 8.1 成对规则表契约

```js
meng.invoke = function (payload) {
  if (payload.action === "pairRules") {
    return [
      { open: "（", close: "）" },
      { open: "“", close: "”" },
      { open: "**", close: "**", noRepeatAfter: "**" },
      { open: "「", close: "」", caret: 1 }
    ];
  }
  return "";
};
```

| 字段 | 说明 |
|---|---|
| `open` | 左符号（触发字符） |
| `close` | 右符号，可与 `open` 相同 |
| `caret` | 补右后光标距开头几个单元，缺省为 `open` 长度 |
| `wrap` | 有选区时是否包住选中，缺省 `true` |
| `skip` | 右侧紧邻已是 `close` 时跳过而非重复补，缺省 `true` |
| `noRepeatAfter` | 左侧紧邻以这些前缀结尾时不补右（`**` 避免变 `****`） |

返回 `null` / 空串 / `[]` = 不介入。

### 8.2 静态表的原因

按键路径对延迟敏感，每次敲键都要走一遍。跨沙箱调脚本是毫秒级开销。

规则本身是静态数据，只在设置变更时改变。由插件在设置变更时产出规则表，宿主缓存，按键时只做内存查表。

什么算成对属于插件的业务知识（`**` 是否去重、`⟨⟩` 是否算括号），宿主写死会导致插件加符号必须等宿主发版。宿主只做照表执行。

manifest 必须声明 `hooks: ["KeyCommit"]`，否则宿主不会来问。

## 9. 运行时数据与升级保值

插件装在 `files/plugins/<id>/`。安装新版 `.meng` 时宿主整体替换目录，并有选择地搬回两类内容。

### 9.1 搬回

| 文件 | 是什么 |
|---|---|
| `dict.db` / `-wal` / `-shm` | `dict_*.txt` 建成的 SQLite 缓存 |
| `store.json` | STORE 通道存的数据 |
| `dictsync.json` | RimeLua 同步指纹，见 9.3 |
| 用户资产图片 | 用户从相册选进来的 logo / 背景图 |

用户资产按「图片扩展名 + 不属于新包内资产」判定，因为文件名由设置项决定，无法写进白名单。包内资产由新版重新写入，不搬。

### 9.2 不搬

- `manifest.json`、`plugin.js`、`rules.json`、`pinyin.json`、`data.json`、`dict*.txt`：这些就是包的内容
- `code_*.png`：码图是派生缓存，样式一变即需重画。旧文件名可能撞上新版，面板上会出现一张缺少新绘制元素（如码下文字）的旧图，像是改动没生效

### 9.3 dictsync.json

记录上次转换时源文件的内容哈希，是「App 升级重写了同一份资源 ≠ 数据变了」这一判定的唯一依据。

不搬它的后果：升级后指纹消失，所有 `rimeLua` 声明退回首次同步，重转全部 `dict_*.txt`，`dict.db` 全量重建。因此它必须与 `dict.db` 成对搬。

## 10. 沙箱限制

脚本跑在 QuickJS 里，不是 Node，也不是浏览器。

| 没有 | 替代 |
|---|---|
| `require` / `import` | 所有代码写在一个 `plugin.js` 里 |
| `fetch` / `XMLHttpRequest` | 返回 `{type:"net"}` 指令，见 6.7 |
| `setTimeout` / `setInterval` | 没有异步，一切同步 |
| `fs` / 文件读写 | 词典、`ctx.images`、STORE 通道、rimeLua |
| `Buffer` / `btoa` | `imageData` 直接给 base64 字符串，宿主解码 |
| 位图 / canvas | CODE 通道交给宿主，见 6.10 |
| `console.log` 输出到终端 | 没有输出通道，见 13 节 |

| 项目 | 上限 |
|---|---|
| 堆内存 | 128MB |
| 栈 | 256KB |
| 源码 | 64MB |
| 单次输入 | 2MB（面板路径 8MB） |
| 单次输出 | 8MB |
| 脚本加载 | 8000ms |
| 单次调用 | 50ms（所有 action 共用，含 `panel`、`transform`、`pairRules`） |
| 联网轮单次调用 | 4000ms |

深递归会先撞栈（256KB 约几千层），大数组拼接会撞堆。

## 11. 数据注入

除 `plugin.js` 外，宿主把包内数据注入为全局变量，写在脚本开头：

```js
var __RULES__ = ...;   // rules.json
var __PINYIN__ = ...;  // pinyin.json
var __DATA__  = ...;   // data.json
```

| 全局变量 | 来源 | 缺包时 |
|---|---|---|
| `__RULES__` | `rules.json` | 变量不存在 |
| `__PINYIN__` | `pinyin.json` | 变量不存在 |
| `__DATA__` | `data.json` | 变量不存在 |

取值前判存在：

```js
var rules = (typeof __RULES__ !== "undefined" && __RULES__) || [];
```

走全局变量而非参数的原因：这些数据可能几 MB，随每次调用传参等于每次序列化一遍。全局变量在脚本加载时注入一次。

`ctx` 只放小而多变的东西（设置、查询结果、剪贴板），大数据一律走全局变量。

## 12. 版本号与指纹

### 12.1 版本编码

`version` 支持整数（`7`）与点分字符串（`"1.10"`）。字符串按 `主 * 1000000 + 次 * 1000 + 修订` 编码，每段不超过 999：

| 写法 | 编码 |
|---|---|
| `"1.10"` | 1010000 |
| `"1.6"` | 1006000 |
| `"1.9.3"` | 1009003 |
| `"1.11"` | 1011000 |
| `"1.12"` | 1012000 |

整数比较保证 `1.10 > 1.9`，不会出现字典序错位。

段数 ≥ 3 标记为每夜版，设置页显示不同徽标。正式版写两段。

### 12.2 指纹与官方徽标

宿主内置指纹表，键为 `"<id>:<版本编码>"`，值为该版本内容的 SHA-256。

安装 `.meng` 时：

1. 从 manifest 算出 `version` 编码
2. `versionText` 为三段（`x.y.z`）→ 直接判第三方，不查表
3. 否则算包内容指纹，与表中 `id:version` 比对 → 命中显示官方，不命中显示第三方

第 2 条是有意设计：每夜版随发随装，不为其更新 APK 内的表。因此取得官方徽标必须使用两段版本号。

功能上官方与第三方完全一致，区别只在列表标识。

改动内容后需同步三处：

1. 重新打包产物
2. 发布台账
3. 宿主侧指纹表

改版本号不重打包，指纹对不上；重打包不同步宿主表，装上即第三方。

### 12.3 apiVersion

`apiVersion` 声明所需的宿主插件接口版本。当前宿主只接受 **5**，上下界同一个值：

| 情况 | 结果 |
|---|---|
| `apiVersion < 5` | 装包时拒绝，提示「插件接口版本过旧，请更新插件包」 |
| `apiVersion > 5` | 装包时拒绝，提示宿主版本太低 |
| `apiVersion = 5` | 正常安装 |

**下界也拦的原因**：v5 删掉了旧入口，`apiVersion: 1` 的包能装进来但跑不通（它的 `renderPanel` 永远不会被调用）。在安装期就失败并说清原因，比「装上了但面板打不开」好查。

已装插件在宿主降级后显示 Incompatible，不参与管线。

#### 5 版改了什么

| 版本 | 变化 |
|---|---|
| 1~3 | 零散加字段：net 转发、ctx 注入、设置类型 |
| 4 | 按键音效表 |
| **5** | **统一入口**：插件只导出 `meng.invoke(payload)`；旧的 `renderPanel` / `transform` / `probe` / `keySounds` / `pairRules` 五个顶层函数名不再被调用，也没有回退 |

v5 是硬断：入口名写错（比如写成 `meng.Invoke`）时不会悄悄退回旧函数名——旧函数可能是三个月前的实现，行为完全不同却看起来能用。宁可装载期报错。

## 13. 调试

| 现象 | 排查方向 |
|---|---|
| 插件列表里没有 | `type` 与数据文件不匹配（见 3 节）；manifest JSON 不合法；id 冲突 |
| 面板空白 | `meng.invoke` 返回空、抛异常或超时；显示「面板渲染失败」即走这条路径 |
| 插件被拒用，提示「未导出统一入口 meng.invoke」 | `plugin.js` 里没有 `meng.invoke = function (payload) {...}`，或写在了函数作用域内（必须是顶层赋值） |
| 装包提示「插件接口版本过旧」 | manifest 的 `apiVersion` 不是 5 |
| 点按无反应 | `commit` 前缀拼错；前缀字符被编辑器转义 |
| 占位符没替换 | 写在 `text` 而非 `commit`；或走了 RAW 通道 |
| 设置项不出现 | `settings` 数组格式错误；`key` 重复 |
| quick 开关不在「更多」里 | `type` 不是 `switch` |
| 词典无结果 | 文件名不匹配 `dict*.txt`；`q` 为空；`panelMax` 过小 |
| 图片格不显示 | 文件名不在插件目录里，或 `imageHeight` 把格子撑出屏幕 |
| `imageUrl` 格子全是空框 | 图床要 Referer（pximg 不带必 403）→ 加 `imageRef`；地址不是 `http(s)://` 会被静默置空 |
| 一屏只出了一张图 | 逐张发 net 请求且超过 8 条 → 整条指令作废，改走 `imageUrl` 格子 |
| 联网永远失败 | manifest 未声明 `net`，指令被忽略 |

沙箱没有日志输出通道。调试方式是把中间值画成 label 或格子显示在面板上：

```js
meng.invoke = function (payload) {
  try {
    var ctx = payload.ctx || {};
    var debug = JSON.stringify({ q: payload.query, n: (ctx.results || []).length });
    return { type: "label", text: debug };
  } catch (e) {
    return { type: "label", text: "err: " + e.message };
  }
};
```

`action: "probe"` 的返回值直接显示在设置页，也常用于调试（见 6.7）。

## 14. 参考插件

`plugin-packages/src/` 下有 **17** 个官方插件。每个插件「是什么、有什么命令、有哪些设置项」在
**[命令与功能.md](命令与功能.md)**，那份文档按插件分节，逐条写到命令用法与实现约束。

这里只留一张**「想学某个接口，去看哪个插件」**的对照表——本文讲了某个通道的用法，想看真实的完整实现时按这张表跳过去：

| 想看的接口 | 去看 | 特征 |
|---|---|---|
| `PasteTransform` 多阶段串联 | `text-tools` | 八种能力各一个开关，`ctx.config.settings` 分流，`__PINYIN__` + `__DATA__` 各一份大表 |
| `PasteTransform` + 规则文件 | `js-link` | 规则全在 `rules.json`；用户自定义覆盖走 `customMirror`；另声明 `shortLink` |
| `results` 注入 | `smart-dict` | 搜索在宿主 SQLite，脚本只画结果；`defSearch` 释义反查；点按走 REPLACE |
| `query` 当变量 | `smart-phrases` | 格子显示求值后的成品句，所见即所得 |
| 两级 `tabs` + 纯数据面板 | `art-symbols` | 无 `data.json`，1500 行字符表内联；`{caret}` 与 REPLACE 的配合 |
| `EXPORT` 通道 | `text-to-file` | 按内容猜格式；`png*` 参数全量透传给宿主绘制 |
| 图片格子 + `__DATA__` 清单 | `stickers-tieba` / `juxueli` | 单包平铺 vs pack 分组两种写法 |
| 设置项最多 + `CODE` + `ASSET` + RAW 回填 | `barcode` | 32 项设置；素材导入按固定名落盘 |
| net 多轮 + `profiles` + `STORE` | `ai-assistant` | 跨轮状态按响应 id 判定，不依赖脚本变量 |
| `KEY` 按键注入 + ACT 状态条 | `wanxiang-assistant` | rimeLua 数据搬运 |
| `profiles` 存列表 + 面板即请求台 | `api-console` | `{text}` 变量显式流入请求；`#api` 口令快速配置 |
| 命令名最多 + 媒体面板 | `dreamworks` / `telebox` | 36 / 87 个命令名；`imageUrl` + `imageRef` 一屏九图 |
| `KeySound` 敲键发声 | `music-keyboard` | 26 键固定音阶 + 其余随机；采样音色内嵌 |
| 写回 `config.store` | `todo` | 派生数据要两处都写，否则下一页读到旧副本 |
| 多引擎分发 | `translate` | 五家引擎同一套接口；多态循环 |

声明非空 `hooks` 的只有三个：`js-link`（`["PasteTransform"]`，同时 `shortLink: true`）、
`text-tools`（`["PasteTransform"]`）、`music-keyboard`（`["KeySound"]`）。其余 14 个写 `"hooks": []`，只在被点开时执行。

另有 4 个**宿主内置**插件（`auto-pair`、`repeater`、`tuck-box`、`tts-voice`）以 Kotlin 实现、随 APK 编译，
不在这份目录里，`.meng` 包也无法覆盖它们（同 id 的包会被拒装）。`auto-pair` 也声明 `KeyCommit`，但它不在本目录。
