# 待办提醒（todo）

到期提醒 + 每日任务打卡。提醒与打卡分两个页签。
> 当前版本 **1.4**（正式版，指纹已登记进宿主官方表）。

## 文件
- `plugin/manifest.json` — 声明（`todoList` profiles + `notifyStyle` / `remindBeforeMin` / `dueRepeatMin` 共 4 项设置）
- `plugin/plugin.js` — 待办清单渲染 + 提醒调度 + 打卡逻辑

## 两个页签
| 页签 | 说明 |
|---|---|
| 提醒 | 一次性提醒（倒计时、临近到期先提醒一次，到期未完成可周期性再提醒，样式可选 toast/弹窗） |
| 打卡 | 每日任务（手动点按打卡 / 按当前应用自动打卡，绑定可改） |

## 设置项
| key | 类型 | 说明 |
|---|---|---|
| `todoList` | profiles | 待办清单（可逐条编辑）。字段：`title`（内容）、`kind`（reminder 一次性提醒 / daily 每日打卡）、`time`（提醒时间，点开选日期时间）、`app`（自动打卡的应用包名，留空 = 手动点按） |
| `notifyStyle` | select | toast 轻提示（不打断输入，推荐）/ dialog 确认弹窗（醒目，需点掉） |
| `remindBeforeMin` | text | 到期前多少分钟先提醒一次（只提醒一次）。0 = 不提前 |
| `dueRepeatMin` | text | 过了时间还没完成的待办，每隔多少分钟再提醒一次，直到完成或删除。0 = 到期只提醒一次 |

## 机制
- 待办可直接在设置里逐条维护，也可一行一条批量粘贴
- 面板里增删的也是同一份清单，两边随时一致
- 自动打卡绑定当前应用：在面板里创建打卡时会自动绑定当前应用，一般不用手填包名

## 打包
- `python3 tools/meng_pack.py todo` → `dist/todo-v1.4.meng`

## 升级注意
- manifest `version` +1；改完必须重打包 + 重算指纹 + 换掉宿主 `OfficialFingerprints.kt` 里的旧行