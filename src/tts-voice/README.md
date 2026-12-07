# 语音参数（tts-voice）

文字转语音的合成参数设置。插件本身不含任何脚本逻辑，只声明设置项；宿主 `TtsAudioCommit` 在每次合成前直接读取这些键值。

> 当前版本 **1.4**（正式版，指纹已登记进宿主官方表）。

## 文件

- `plugin/manifest.json` — 4 个设置项声明
- `plugin/plugin.js` — 只有注释，无代码（宿主对 `type=script` 强制要求文件非空，见下）

## 设置项（宿主真正读取的键）

| key | 作用 | 默认 |
|-----|------|------|
| `rate` | 语速，宿主读为 float 并夹到 0.25~4.0 | `0.7` |
| `pitch` | 音调，同上限 0.25~4.0 | `1.0` |
| `oggExt` | 输出改 `.ogg` 扩展名（内容仍是 wav 数据） | `false` |
| `shareFallback` | 直插失败时弹分享面板 | `true` |

这张表是**穷举**：`TtsAudioCommit.kt` 里 `PluginHost.settingOf("tts-voice", …)` 只出现上面四个键，manifest 里多写任何一个键都不会生效。加新参数必须同时改宿主读取逻辑并重编 APK，只在 manifest 里加是空操作。

## 怎么进设置

状态栏「更多」面板里点本插件图标 → 弹出菜单 → 点「打开插件设置」→ 跳主应用详情页调整。

（不是长按：长按走 fcitx action，本插件没注册；点按才进插件菜单。）

## 为什么不写 renderPanel

本插件 `action` 是 `settings`，不是 `panel`。宿主 `ScriptPlugin.panelModel()` 和 `PluginHost.prewarmPanel()` 都先判 `action == "panel"` 才继续，settings 型永远进不去那条路径，写了也调不到。

同理 `hooks: []`：声明空数组，管线不会把它当粘贴变换插件调用 `transform()`。

## 打包

```bash
python3 tools/meng_pack.py tts-voice   # → dist/tts-voice-v<version>.meng
```

## 机制

- 设置值由宿主 `PluginHost` 持久化，插件升级不丢
- 宿主每次合成前读取，改完下一次发送即生效
- 本插件是「插件存参数、宿主执行」模式的标准示例：插件只管 UI 声明，执行逻辑全在宿主
