# 成对输入（auto-pair）· 已内置，源码存档

> ⚠️ **这个插件已经转正为宿主原生实现，不再以 `.meng` 包发布。**
> 本目录只是原 JS 版本的历史存档，**不要从这里打包**——`tools/meng_pack.py` 只扫
> `src/`，已不会产出 `auto-pair` 的任何包。

## 现在的它在哪里

| | |
|---|---|
| 实现 | `meng/app/src/main/java/org/fcitx/fcitx5/android/plugin/native/AutoPairPlugin.kt` |
| 注册 | `NativePlugins.definitions`（随 APK 编译进 dex） |
| id / 名称 / 版本 | `auto-pair` / 成对输入 / `1.4` |
| hooks | `["KeyCommit"]`（敲键层介入，不打开面板也生效） |

转写后 manifest 的 `settings` 一节是**逐字照搬**的，键名一个没改——用户之前在
设置页调过的分类开关、引号形态、面板列数原样生效，不会出现「转正之后设置全没了」。

## 为什么归档

「转正」＝ 行为从 `plugin.js` 改成 Kotlin，一次性转写，不再经过 QuickJS。
宿主 `reloadFrom` 是「id 已存在即跳过，先注册者胜出」，原生源先注册 → 装同名
`.meng` 会被静默跳过。留着分发只会让用户以为装了新版。

JS 源码的价值是**对照**：原生实现里有一处刻意保留的原样细节——
面板「包住全文」用的是该分类**未换算引号形态**的第一个符号。想知道为什么，
读 `plugin/plugin.js` 里的 `CATEGORIES[i].pairs[0]`，再看 `AutoPairPlugin.kt`
的 `wrapWholeCommit()` 注释。

## 原 JS 版本的内容

- `plugin/plugin.js` — 全部逻辑（127 行）
- `plugin/manifest.json` — 原 manifest，`type` 仍是 `"script"`

转正后的 manifest 见 `AutoPairPlugin.kt` 末尾的 `MANIFEST_JSON`。

## 历史包

`dist/auto-pair-v1.4.meng`（含更早的 v1、v2、v3、v1.3）仍在 `dist/RELEASES.tsv`
台账里，那是发布历史记录，不要删。