// 音乐键盘：把键盘变成乐器。
//
// 【宿主怎么用这个插件】
// 宿主在三种时机调 keySounds(ctx) 拿「按键 → 音频」映射表并缓存：
// 插件启用、设置变更、键盘弹起。之后每次敲键只查内存表 + SoundPool 播放，
// 全程不跨沙箱，所以敲多快都不会发涩。
//
// 【为什么插件不画键盘】
// 自绘面板要用户先点开面板、再点格子，等于「换一个键盘去弹」。
// 但用户真正想要的是——用正在用的那个键盘弹。映射表的形式正好实现这一点：
// 宿主把用户敲下的每个字符交过来查表，插件只回答「这个字符播哪个音」。
// 因此本插件没有面板、没有面板入口，只有一个开关（插件列表里的启用开关）。
//
// 【音色与半音】包内是 FluidR3 真实采样的自然音（C3..B5 共 21 个 × 四种乐器）。
// FluidR3 的 mp3 目录不提供升号音文件，故半音用「下方自然音 × 2^(1/12)」变速播放
// 近似：宿主 SoundPool 的 rate 同时改变速度和音高，12 平均律下正好高一个半音。
var SEMI_BASE = { "C#": "C", "D#": "D", "F#": "F", "G#": "G", "A#": "A" };
var SEMITONE = 1.0594630943592953; // 2^(1/12)
/** 采样包覆盖范围：C3–B5（FluidR3 提供的自然音） */
var MIN_OCT = 3, MAX_OCT = 5;

/**
 * 音名（C4 / C#4 / C6）→ 包内采样文件名 + 播放速率。
 *
 * 超出 C3–B5 的音用「降/升八度采样 × 倍速」回放：
 * 八度 = 频率 ×2，12 平均律下精确，所以 C6 用 C5 以 rate=2.0 播放即为准确音高。
 * 这样 26 键铺三个八度不必打包三倍采样。
 */
function noteToSample(inst, note) {
  var m = /^([A-G]#?)([0-9])$/.exec(note);
  if (!m) return null;
  var name = m[1];
  var oct = parseInt(m[2], 10);
  var base = SEMI_BASE[name];
  if (oct >= MIN_OCT && oct <= MAX_OCT) {
    if (base) return { file: inst + "_" + base + oct + ".wav", rate: SEMITONE };
    return { file: inst + "_" + name + oct + ".wav", rate: 1.0 };
  }
  var srcOct = oct;
  var rate = 1.0;
  while (srcOct > MAX_OCT) { srcOct -= 1; rate *= 2.0; }
  while (srcOct < MIN_OCT) { srcOct += 1; rate *= 0.5; }
  var eff = base ? rate * SEMITONE : rate;
  return { file: inst + "_" + (base || name) + srcOct + ".wav", rate: eff };
}

/**
 * 26 键：接管字母键盘（QWERTY 三排）。
 *
 * 【映射规则 = 乐理本身】
 *   - 键位与音符一一绑定：下排 Z–M 是 C3..B3（完整一个八度自然音阶），
 *     中排 A–L 是 C4..D5（高八度续行），上排 Q–P 是 E5..G6（再续一行）。
 *   - 「越往下音越低」与钢琴键排列同构；每排从左到右按音阶严格上行；
 *     整个键盘 = 三个八度自然音阶连续上行，不夹半音。
 *   - 采样包只有自然音（FluidR3 无升号 mp3），此映射恰好零变速零失真。
 *
 * 【键位】
 *   上排  Q  W  E  R  T  Y  U  I  O  P
 *   音名  E5 F5 G5 A5 B5 C6 D6 E6 F6 G6
 *   中排  A  S  D  F  G  H  J  K  L
 *   音名  C4 D4 E4 F4 G4 A4 B4 C5 D5
 *   下排  Z  X  C  V  B  N  M
 *   音名  C3 D3 E3 F3 G3 A3 B3
 */
var ROW26 = [
  { keys: ["Z", "X", "C", "V", "B", "N", "M"],
    notes: ["C3", "D3", "E3", "F3", "G3", "A3", "B3"] },
  { keys: ["A", "S", "D", "F", "G", "H", "J", "K", "L"],
    notes: ["C4", "D4", "E4", "F4", "G4", "A4", "B4", "C5", "D5"] },
  { keys: ["Q", "W", "E", "R", "T", "Y", "U", "I", "O", "P"],
    notes: ["E5", "F5", "G5", "A5", "B5", "C6", "D6", "E6", "F6", "G6"] }
];

/**
 * 9 键：接管数字键盘。
 *
 * 【映射规则】数字 1–9 从左上到右下严格对应自然音阶上行：
 *   1=do 2=re 3=mi / 4=fa 5=sol 6=la / 7=si 8=do' 9=re'
 * 数字顺序 = 音阶顺序，看着数字就能哼出音高。
 */
var GRID9 = [
  { num: "1", note: "C4" }, { num: "2", note: "D4" }, { num: "3", note: "E4" },
  { num: "4", note: "F4" }, { num: "5", note: "G4" }, { num: "6", note: "A4" },
  { num: "7", note: "B4" }, { num: "8", note: "C5" }, { num: "9", note: "D5" }
];

var INST_NAMES = {
  piano: "大钢琴", epiano: "电钢琴", guitar: "尼龙木吉他", musicbox: "音乐盒"
};

/**
 * 宿主调用：产出「按键 → 音频」映射。
 *
 * @param ctx 宿主注入的上下文；ctx.settings 是本插件的设置值
 * @return {"map": {"q": {"file":"piano_C3.wav","rate":1.0,"volume":0.7}, ...}}
 *
 * 键一律小写：宿主在查表前会把按下的字符转小写，
 * 这样大写的 Q 与 q 都能响（用户不会关心大小写状态）。
 */
function keySounds(text, ctx) {
  // 签名必须是 (text, ctx)：宿主 qjs.call 按位置传两个实参，args[0] 恒为文本、
  // args[1] 才是 ctx。只写一个形参会把空文本错当成 ctx——settings 全丢、
  // 音色/音量/键位全部回落默认值。
  var st = (ctx && ctx.settings) || {};
  var inst = st.instrument || "piano";
  // 非法值（旧配置残留 / 手改）回落到钢琴：宁可音色不对，也不能整个乐器哑掉
  if (!INST_NAMES[inst]) inst = "piano";
  var vol = parseFloat(st.volume || "0.7");
  if (!(vol >= 0 && vol <= 1)) vol = 0.7;

  var map = {};
  // 两块键盘独立开关，可同时开启：字母区与数字区没有重叠键位，
  // 合并在同一张表里不会互相覆盖，用户想「用字母弹旋律、顺手拿数字加低音」
  // 时不必二选一。
  //
  // 【旧的 layout 单选已废弃】老用户存储里可能还留着 layout="9" 或 "26"，
  // 读到它就把对应那块打开，否则升级后开关全是默认值，用户会以为设置被清了。
  var legacy = st.layout;
  var on26 = st.layout26 == null ? (legacy != "9") : st.layout26 == "true";
  var on9 = st.layout9 == null ? (legacy == "9") : st.layout9 == "true";
  // 两个都关 → 空表。不能让「都关」塌回默认的 26 键，那等于开关失灵。
  if (on26) {
    for (var r = 0; r < ROW26.length; r++) {
      var row = ROW26[r];
      for (var j = 0; j < row.keys.length; j++) {
        var s = noteToSample(inst, row.notes[j]);
        if (!s) continue;
        map[row.keys[j].toLowerCase()] = { file: s.file, rate: s.rate, volume: vol };
      }
    }
  }
  if (on9) {
    // 数字键 "1".."9"。字母区用的是 a-z，两边键位不重叠。
    for (var i = 0; i < GRID9.length; i++) {
      var s9 = noteToSample(inst, GRID9[i].note);
      if (!s9) continue;
      map[GRID9[i].num] = { file: s9.file, rate: s9.rate, volume: vol };
    }
  }
  // 必须返回 JSON 字符串（不能返回对象）：沙箱引擎 call 契约只认字符串返回值，
  // 返回对象直接抛 result is not a string，宿主收到 null → 一个音都不响。
  return JSON.stringify({ map: map });
}
