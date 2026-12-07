# 橘雪莉（GIF 表情包插件）

25 个 GIF 动图贴纸，点按即发到当前输入框。

> 当前版本 **1.0**（正式版，指纹已登记进宿主官方表）。

## 目录结构

```
plugin/
├── manifest.json   插件声明（id=juxueli，面板型）
├── plugin.js       面板渲染：按 data.json 的清单生成图片格子
├── data.json       图片清单（stickers.packs[].images）
└── *.gif           25 个动图文件（00.gif ~ 24.gif）
```

## 渲染契约

| 环节 | 说明 |
|---|---|
| 格子 | `{ image: "文件名" }`，宿主按扩展名分流到 BitmapFactory，gif 自动播 |
| 点按 | 宿主走 `IMAGE_COMMIT` 前缀 → 拼插件目录绝对路径 → `commitImage` 直插 |
| 兜底 | 直插失败时按设置 `shareFallback` 弹系统分享（MIME 精确给 `image/gif`） |

脚本没有文件系统访问，清单靠宿主注入的 `__DATA__`（即 `data.json` 内容）。

## 设置项

| key | 说明 | 默认 |
|---|---|---|
| `cols` | 每行列数（3/4/5） | 4 |
| `showHelp` | 是否附「说明」页 | 开 |
| `shareFallback` | 直插失败时分享兜底 | 开 |

## 增加图片

1. 把 GIF 放进 `plugin/`（文件名只用字母/数字/下划线/短横）
2. 在 `data.json` 的 `stickers.packs[].images` 里追加文件名
3. `python3 tools/meng_pack.py juxueli` 重新打包

宿主包白名单允许 `^[A-Za-z0-9_-]+\.(png|jpg|jpeg|webp|gif)$` 的平铺图片条目。

## 版本号

按项目规范：`x.y` = 正式版（指纹登记进宿主官方表），`x.y.z` = 每夜版（随发随装，无需更新宿主 APK）。
