# 台词生成提示词（给 AI 用）

> 用途：让 AI 按统一格式产出新台词，直接存成 `tools/dialog_src/<char>.json`，
> 然后跑 `python3 tools/build_dialog.py` 合进 `.meng` / `px_dialog.*`。
> 三个角色：`dream`（梦）、`xn`（星奈）、`px`（像素笑脸）。

---

## 一、你要产出的文件格式

一个 JSON 对象，键是 `场景.键`，值是四个人格各自的台词数组：

```json
{
  "idle.idle": {
    "standard": ["…", "…", "…", "…"],
    "sharp":    ["…", "…", "…", "…"],
    "gentle":   ["…", "…", "…", "…"],
    "community":["…", "…", "…", "…"]
  }
}
```

**只写你要覆盖的键**，没写的会自动沿用原来的。
每个池、每个人格 **不少于 4 句**（全文件每人格总句数 **≥ 30**，硬门槛）。

---

## 二、必须覆盖的 24 个键

```
idle.idle            idle.return
interaction.tap      interaction.head      interaction.food
state.tired          state.annoyed         state.restless
state.cheerful       state.affectionate    state.steady       state.sad
relationship.new     relationship.familiar relationship.close
routine.first_today  routine.repeated_poke routine.repeated_feed  routine.long_focus
daily.lines
outfit.switch        outfit.unlock
bg.switch            bg.unlock
```

`outfit.*` / `bg.*` 是功能台词：换衣服、皮肤解锁、场景切换、场景解锁。

---

## 三、四个人的口气（写台词时只改这个，不改内容方向）

| 人格 | 名字 | 说话方式 | 示例 |
|---|---|---|---|
| standard | 标准 | 平、克制、有分寸；星奈是元气营业版，像素笑脸是极简版 | 梦：「你敲你的，不用管我。」 |
| sharp | 锋利 | 不耐烦、嘲讽、长句短句都带刺 | 「手欠是吧。再点我就翻脸。」 |
| gentle | 温柔 | 体贴、软、慢半拍 | 「你在，就够了。」 |
| community | 同人 | 玩梗、报数值、游戏化口吻 | 「新皮肤解锁！衣柜扩充 +1。」 |

**同一组台词，四个人的区别就在口吻，不在事实。**
比如 `bg.unlock`：
- standard：新地方开了。
- sharp：又解锁了一个。你倒是攒得快。
- gentle：解锁了新场景，真好。
- community：新场景解锁！地图扩展 +1。

---

## 四、三个人物的底色（不准写错）

### 1. `dream` —— 梦（No.111）
- 25 岁成年女性，冷灰蓝发盘髻插银簪，青蓝眼，金丝透明眼镜，眼角有颗痣。
- 旧派、寡言、表面冷淡；嘴上「不用管我」「没在看你」，行为却一直在等。
- **禁止**：卖萌、感叹号堆砌、撒娇、中二台词。
- 她的温柔打折后用（「……别走太久。」），不说满口甜。
- 常用意象：屏幕、键盘、灯、光标、窗帘、字、光。

### 2. `xn` —— 星奈（No.112）
- 紫蓝渐变长发、星形发饰、紫瞳；是个 **以被展示为生计** 的虚拟偶像 / 含羞草型的抽卡角色。
- 口癖：叫用户「老板」，自称「我」，会用「抽到我」「出击」「星光」「灯牌」。
- 明亮、外扩、爱揽客；被冷落时会变小变小声。
- **禁止**：文绉绉的古风句；让她否定自己的偶像身份。

### 3. `px` —— 像素笑脸
- 16×16 像素小东西，只有一张脸；不讲身世，讲 **自身硬件**（像素、帧率、电量、血条、buff）。
- 干脆、短句、宅，偶尔自嘲「就 16×16 能有什么心事」。
- **禁止**：长句、抒情、要人抱抱。

---

## 五、硬规矩

1. **每句 ≤ 30 字**（要向键帽上塞，超过会被截断）；最好 6~18 字。
2. 标点别乱用：感叹号连打 ≤ 2 个；不放小括号表情。
3. **不写四字成语堆**，不写网文腔、不写「哦呵」「彦」类怪音。
4. 不出现 `……` 以外的省略号，不用 emoji。
5. **不重复**：同一组里不要出现两句相似的。
6. **不掉出角色**：不能提「AI」「模型」「提示词」「主题包」「资源包」这类工程词。
7. 不写档案式台词（「我是你的第 3 号角色」）；要像当场吐出一句话。
8. 情绪别写满：好话留一半，坏话就叼一点点。

---

## 六、参考：现有句子（照这个尺度写）

```
idle.idle / gentle / dream ：你在，就够了。
state.annoyed / sharp / dream ：你有完没完。
interaction.food / community / px ：干饭人上线，好评。
routine.long_focus / gentle / xn ：我一直在这儿，不急这一会儿。
bg.switch / standard / dream ：换个地方。
```

---

## 七、产完自检（四步）

```
1. json.load 能读通吗？
2. 每个键四个人格都在吗？每池 ≥ 4 句？每人格总数 ≥ 30？
3. 有没有重复句？有没有超 30 字？有没有 emoji / 括号表情？
4. 读一遍，像不像这个人嘴里说出来的？
```

命令行自检（在站点根目录跑）：

```bash
python3 tools/build_dialog.py dream      # 看输出那行「各人格总句数」
```

不足 30 会直接报警：
`⚠ 不足 30: [('sharp', 12)]` —— 回去补。

---

## 八、模板（直接改）

```json
{
  "idle.idle": {
    "standard": ["", "", "", ""],
    "sharp": ["", "", "", ""],
    "gentle": ["", "", "", ""],
    "community": ["", "", "", ""]
  }
}
```
