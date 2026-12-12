# 音乐键盘（music-keyboard）

把键盘变成乐器：打开开关后，直接用当前键盘弹奏（不弹面板）。
> 当前版本 **2.5**（正式版，指纹已登记进宿主官方表）。

## 文件
- `plugin/manifest.json` — 声明（instrument / layout26 / randomKeys / sustain / cooldown / volume 共 6 项设置）
- `plugin/plugin.js` — 音高映射 + 随机音抽选 + 音色加载
- 插件挂 **`KeySound`** hook，是少数「不弹面板、敲键即触发」的插件之一

## 功能
- **26 个字母键有固定音高**：Z–M 低音、A–L 中音、Q–P 高音，三排字母铺成三个八度自然音阶，可以照着谱子弹简单曲子。这是唯一有固定音高、能弹曲子的区域。
- **其余所有按键**（数字、标点、空格、退格、回车、换行）每次按下随机抽一个音，取 C3–B5 全部 36 个半音。关掉它（`randomKeys`）就只剩字母区发声，其余按键安静打字。
- **四种真实采样音色**：大钢琴 / 电钢琴 / 木吉他 / 音乐盒（FluidR3 音源，每个音高独立采样）。

## 设置项
| key | 类型 | 默认 | 说明 |
|---|---|---|---|
| `instrument` | select | piano | 大钢琴 / 电钢琴 / 尼龙木吉他 / 音乐盒 |
| `layout26` | switch | true | 字母区发声（26 键，三排三音阶） |
| `randomKeys` | switch | true | 其他按键随机音效 |
| `sustain` | switch | true | 延音：开着时每个音各自衰减到自然结束，连按能让前一个音还在响，能弹出和弦与旋律的感觉。关掉则一次只响一个音，上一音还在响时不出新音（冷却到播完），快速连打不糊成一片，代价是打太快会跳掉几个音 |
| `cooldown` | number | 500 | 不延音时的冷却（毫秒），0 = 不冷却每一刻都立刻发声并掐断上一音 |
| `volume` | select | 0.7 | 30% / 50% / 70%（推荐）/ 85% / 100% |

## 机制
- `KeySound` hook：宿主每敲一键就调插件，返回 `{sound: {file, volume}}` 或空
- 字母键按固定映射；其余按键随机抽 C3–B5 的 36 个半音
- 采样音色内嵌在 `.meng` 包里（`apiVersion 4`）

## 打包
- `python3 tools/meng_pack.py music-keyboard` → `dist/music-keyboard-v2.5.meng`

## 升级注意
- manifest `version` +1；改完必须重打包 + 重算指纹 + 换掉宿主 `OfficialFingerprints.kt` 里的旧行
- 音色文件较大（~4.6MB），改动后确认包尺寸没异常膨胀