# 复读（repeater）· 已内置，源码存档

> ⚠️ **这个插件已经转正为宿主原生实现，不再以 `.meng` 包发布。**
> 本目录只是原 JS 版本的历史存档，**不要从这里打包**——`tools/meng_pack.py` 只扫
> `src/`，已不会产出 `repeater` 的任何包。

## 现在的它在哪里

| | |
|---|---|
| 实现 | `meng/app/src/main/java/org/fcitx/fcitx5/android/plugin/native/RepeaterPlugin.kt` |
| 注册 | `NativePlugins.definitions`（随 APK 编译进 dex，进程起来就在插件列表里） |
| id / 名称 / 版本 | `repeater` / 复读 / `1.3`（与原插件完全一致，用户设置原样生效） |
| 行为 | 完全一致：读输入框全文，点 ×N 走 REPLACE 通道整体替换 |

## 为什么归档

「转正」＝ 插件的行为从 `plugin.js` 改成 Kotlin 代码，**一次性转写**，不是把目录
换个位置继续用 QuickJS 跑。转写后这个包就没有安装的意义了：

- 宿主 `PluginHost.reloadFrom` 的规则是「id 已存在即跳过，先注册者胜出」，而
  `NativeSource` 先于 `ExternalSource` 注册 → 装同名 `.meng` 会被静默跳过；
- 也就是说即便把 `repeater-v1.3.meng` 装进去，跑的仍是 APK 里那份 Kotlin，
  分发这个包只会让用户以为「装了新版」。

保留 JS 源码的价值在于对照——想知道原生实现有没有漏掉原逻辑，读这两个文件即可。

## 原 JS 版本的内容

- `plugin/plugin.js` — 全部逻辑（约 45 行，最小面板示例）
- `plugin/manifest.json` — 原 manifest，`type` 仍是 `"script"`

要看它转正后的 manifest（`type` 已是 `"code"`），读 `RepeaterPlugin.kt` 文件末尾的
`MANIFEST_JSON`。

## 历史包

`dist/repeater-v1.3.meng`（含更早的 v1、v1.1、v1.2）仍在 `dist/RELEASES.tsv` 台账里，
那是发布历史记录，不要删。