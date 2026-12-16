# 链接工具（link-tools）

URL 净化 + 链接提取二合一（粘贴变换型）。

> 当前版本 **1.9**（正式版，指纹已登记进宿主官方表）。目录名 `js-link` 是历史名，**装进设备的包 id 是 `link-tools`**。

## 文件
- `plugin/plugin.js` — 双模式逻辑（transform 入口）
- `plugin/rules.json` — 规则数据：paramBlacklist/paramPatterns/domainRules/mirrorRules
- `plugin/manifest.json` — 设置（autoDecode/autoClean/extractOnly/mirrorMode/preserveFragment/repair）+ 自定义镜像菜单

## 工作模式（三个独立开关，可叠加）

| 开关 | 行为 | 默认 |
|----|------|------|
| `autoDecode` | 还原 `%XX` 转码（链接之外的文字全部还原；链接内部只还原「换了写法但语义不变」的字符） | true |
| `autoClean` | 剥除追踪参数（utm_source/fbclid/spm 等），链接照旧能打开 | true |
| `extractOnly` | 只保留链接，丢掉链接以外全部文字 | false |

`mirrorMode`（链接镜像：关闭 / 替换 / 附加）、`preserveFragment`（保留 # 片段）、`repair`（防爬混淆还原，仅 extractOnly 开时生效）详见下方。

## 怎么改

**加追踪参数黑名单**：rules.json 的 `paramBlacklist` 数组加参数名。
```json
"paramBlacklist": ["_ga", "__hsfp", ...]
```

**加镜像规则**：rules.json 的 `mirrorRules`（如 `x.com → fixupx.com`）；用户自定义镜像在插件详情「自定义链接镜像」菜单编辑（宿主存储，覆盖/追加内置）。

**改混淆修复表**：plugin.js 的 `OBFUSCATE` 对象（数学字母 → ASCII）。

**加域名规则**：rules.json 的 `domainRules`。

## 打包
- `python3 tools/meng_pack.py js-link` → `dist/link-tools-v<version>.meng`（产物名用 id，不用目录名）

## 机制
- PasteTransform：粘贴时宿主调 `transform(text, ctx)`；ctx 含 rules/customMirror/settings
- 防爬混淆修复（settings.repair）：𝑎𝑏𝑐 数学字母→abc 后重提取（settings.repair 开）
- 保留 # 片段：settings.preserveFragment

## 动作（v1.9 新增短链展开）

| 动作 | 行为 | 开关 |
|----|------|------|
| 短链展开 | 粘贴前由宿主把 `t.cn` / `b23.tv` / `xhslink.com` 等换成真实地址 | manifest `shortLink:true`（关掉本插件即停用） |

短链展开**不是脚本行为**：脚本层没有网络能力，而粘贴管线是 100ms 级同步链，塞不进 HTTP 往返。所以你在 manifest 里声明 `shortLink:true`，宿主在管线之前用 `ShortLinkResolver` 做掉。三条安全底线由宿主强制，插件无法绕过：只跟一跳（`instanceFollowRedirects=false`，读到第一个 `Location` 就停）、只把解析结果作为文本写回（绝不访问目标地址）、只认已知短链域名白名单。预算：单请求 700ms、整次 1400ms、最多 2 条，超时静默放弃、照常上屏原文。

## 升级注意
- manifest `version` +1；rules.json 是数据驱动——改规则不用动逻辑
- 黑名单大小写敏感（参数名精确匹配）
- 规则数据全在 `plugin/rules.json`，改规则不用动逻辑代码

## 解码界限（v1.5 起，1.6 收编为正式版）

链接内部的 `%XX` 分两类，判据是「解开会不会改变参数结构」：

| 类别 | 字符 | 处理 | 理由 |
|------|------|------|------|
| 换写法 | `%3A`→`:`　`%2F`→`/`　`%40`→`@`　`%3F`→`?`　`%21 %24 %2A %2D %2E %5F %7E` | **还原** | 只是同一值的另一种写法，服务端两种都认 |
| 分隔符 | `%26`(&)　`%3D`(=)　`%23`(#) | **保持** | 解开会把值切成新参数 / 变成锚点，浏览器在此切断 |
| 嵌套风险 | `%25`(%)　`%3B %2C`(;,) | **保持** | 双重编码可绕过校验；`;` `,` 在旧服务端被当分隔符 |
| 编码语义 | `%2B`(+)　`%20`(空格) | **保持** | form 编码里 `+` 等于空格；裸露空格 URL 非法 |
| 链接边界 | `%22 %27 %3C %3E %28 %29`(`" ' < > ( )`) | **保持** | **本插件 `URL_REGEX` 的终止符**，解开会把链接截断，后续参数剥不掉 |

**路径段（`?` 之前）一律不动**：`%2F` 在路径里可能被服务端当作分隔符校验。

典型效果（图片代理类链接，内层地址被整段转义进 query）：
```
→ https://example.com/proxy/image?url=https%3A%2F%2Fimg.example.net%2Fa%2Fb.jpg
✓ https://example.com/proxy/image?url=https://img.example.net/a/b.jpg
```

改解码逻辑后必跑本地校验脚本（25 项断言，覆盖上表每一类字符）；该脚本不在本仓库内。
