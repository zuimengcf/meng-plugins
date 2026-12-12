# 语音参数（tts-voice）

文字转语音的合成参数与通道设置。插件本身不含脚本逻辑，只声明设置项；宿主 `TtsAudioCommit` 在每次合成前直接读取这些键值。
> 当前版本 **1.9**（正式版，指纹已登记进宿主官方表）。

## 文件
- `plugin/manifest.json` — 11 个设置项声明（合成通道 / mtts 服务 / 音调语速 / 输出 / 发送 / 试听 六组）
- `plugin/plugin.js` — 只有注释，无代码（宿主对 `type=script` 强制要求文件非空，见下）

## 设置项（宿主真正读取的键）

| key | 类型 | 作用 | 默认 |
|-----|------|------|------|
| `ttsEngine` | select | 合成通道：`system` 系统 TTS（手机自带）/ `mtts` mtts 服务（HTTP 请求） | `system` |
| `mttsUrl` | text | mtts 服务地址，填到端口即可（宿主自动补 `/api/v1/synthesize`），也可直接贴完整接口 | `http://127.0.0.1:8080` |
| `mttsEngine` | dynamic | mtts 引擎代码（点开向 mtts 拉取列表点选，失败可手动填） | `microsoft` |
| `mttsVoice` | dynamic | mtts 发音人（点开拉取当前引擎发音人列表点选，留空用服务端默认） | 空 |
| `mttsToken` | text | mtts 访问 token（服务端开鉴权才需填，作 `X-Auth-Token` 头发送） | 空 |
| `rate` | select | 语速：系统 TTS 直接用；mtts 作 speed 参数（1.0 正常，0.7 较慢） | `0.7` |
| `pitch` | select | 音调：系统 TTS 直接用；mtts 把比例折算成 Hz 偏移（0.8→-10Hz，1.2→+10Hz） | `1.0` |
| `oggExt` | switch | 输出为 `.ogg` 扩展名（伪装语音，内容仍为真实格式；系统 TTS 为 wav，mtts 为服务端返回的 mp3/wav） | `false` |
| `shareFallback` | switch | 直插失败时弹系统分享面板兜底 | `true` |
| `previewText` | text | 试听用的文本（点「试听」念的就是这句） | 内置示例 |
| `preview` | action | ▶ 试听当前音色（与正式发送同引擎/发音人/语速/音调/格式，播完自动删临时文件） | — |

## 合成通道（1.6+ 新增 mtts）
- **系统 TTS**：手机自带语音引擎，无需配置。
- **mtts 服务**：把输入框文字发给 mtts 地址合成，再把音频直插输入框。mtts 与手机同一台机器时用 `127.0.0.1`，端口是 **8080** 不是 8000。
- `mttsEngine` / `mttsVoice` 是 `dynamic` 类型：点开向 mtts 拉取列表点选，不必手背代码。**mtts 开了鉴权时，`mttsToken` 必须先填好**，否则拉取只会报「未授权」。

## 试听（1.8+）
- 设置页「▶ 试听当前音色」：用 `previewText` 合成一段并立即播放，参数与正式发送完全一致——听到的与实际发出去的一样。
- 播完自动删掉临时文件；连点会打断上一段。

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

## 升级注意
- manifest `version` +1；改完必须重打包 + 重算指纹 + 换掉宿主 `OfficialFingerprints.kt` 里的旧行