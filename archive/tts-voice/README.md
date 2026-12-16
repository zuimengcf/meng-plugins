# 语音参数（tts-voice）· 已内置，源码存档
> ⚠️ **这个插件已经转正为宿主原生实现，不再以 `.meng` 包发布。**
> 本目录只是原 JS 版本的历史存档，**不要从这里打包**——`tools/meng_pack.py` 只扫
> `src/`，已不会产出 `tts-voice` 的任何包。
## 现在的它在哪里
| | |
|---|---|
| 实现 | `meng/app/src/main/java/org/fcitx/fcitx5/android/plugin/native/TtsVoicePlugin.kt` |
| 注册 | `NativePlugins.definitions`（随 APK 编译进 dex，进程起来就在插件列表里） |
| id / 名称 / 版本 | `tts-voice` / 语音参数 / `1.10`（与原插件完全一致，用户设置原样生效） |
| 行为 | 完全一致：这个插件本来就没有一个字符是逻辑，只承载 12 条设置项，
| 参数由宿主 `TtsAudioCommit` / `MttsTtsClient` 直接读取，`preview` 由 `PluginSettingPrefs.runAction` 处理 |
## 为什么归档
原插件的 `plugin.js` 全文只有注释（宿主对 `type=script` 的包强制要求 `plugin.js`
非空，只能放说明文字凑数）。所有行为都在宿主侧——宿主早就把它当成自己的配置
面板在用，只是还挂着「插件」的壳。转正后删掉的是 QuickJS 加载、脚本文件校验、
以及一次纯为凑非空而存在的文件读取。
宿主 `MengPackage` 的规则是「id 已内置即拒装同名外部包」——分发这个包只会让
用户装不上并看到报错。
保留 JS 源码的价值在于对照——想核对原生 manifest 是否与原插件一致，读这两个文件即可。
## 原 JS 版本的内容
- `plugin/plugin.js` — 全文只有注释（为满足非空要求而存在）
- `plugin/manifest.json` — 原 manifest，`type` 仍是 `"script"`
要看它转正后的 manifest（`type` 已是 `"code"`），读 `TtsVoicePlugin.kt` 里的
`MANIFEST_JSON`。
## 历史包
`dist/tts-voice-v1.10.meng`（含更早的 v1.4–v1.9.1）仍在 `dist/RELEASES.tsv` 台账里，
那是发布历史记录，不要删。
