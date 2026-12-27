// 音乐键盘：把键盘变成乐器。
//
// 【宿主怎么用这个插件】
// 宿主在三种时机调 keySounds(ctx) 拿走整份表并缓存：
// 插件启用、设置变更、键盘弹起。之后每次敲键只查内存表 + SoundPool 播放，
// 全程不跨沙箱，所以敲多快都不会发涩。
//
// 【为什么插件不画键盘】
// 自绘面板要用户先点开面板、再点格子，等于「换一个键盘去弹」。
// 但用户真正想要的是——用正在用的那个键盘弹。映射表的形式正好实现这一点：
// 宿主把用户敲下的每个字符交过来查表，插件只回答「这个字符播哪个音」。
// 因此本插件没有面板、没有面板入口，只有一个开关（插件列表里的启用开关）。
//
// 【两块键盘的分工】
//   字母区（26 键）：固定音高，三排铺成 C3..G6 连续自然音阶，能弹简单曲子。
//   其余所有键（数字、符号、空格、退格 …）：随机音效，每次按下一个新音。
//
//   用户原始需求就是这两句话：「26 个固定，可以演奏简单的音乐」+
//   「劫持所有点击随机播放，但不破坏 26 区域」。
//
// 【为什么随机不在插件里抽】
// 插件只在「预热/设置变更」时被调用一次，抽出来的是写死的表——那不是随机，
// 那只是给每个键永久分了一个随机音。真随机必须每次按键都重抽，而按键路径
// 不能跨沙箱调用（会卡输入）。所以插件只交出「随机池」（候选音列表），
// 由宿主在按键时从池里抽一个。见 KeySoundConfig.randomPool。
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
 * 这样 26 键铺三个多八度不必打包三倍采样。
 *
 * 【rate 上限】宿主 KeySoundConfig.parse 会把 rate 夹到 0.5~2.0。
 * 超出这个区间的音即使「理论上」能算，实际也会被夹掉变成错音，
 * 所以随机池里不放那些需要 4 倍速的音。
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

/** 12 平均律的音名后缀（自然音 7 + 升号 5） */
var PITCH_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];

/**
 * 随机池：C3–B5 的全部 36 个半音（含 15 个升号）。
 *
 * 【为什么是 36 而不是 21】包内只有 21 个自然音采样，但升号能用下方自然音
 * × 1.05946 变速精确得到（12 平均律下这就是半音的定义）。36 个半音听感上
 * 是完整的一段键盘，随机时不会总落在「do re mi」上显得单调。
 *
 * 【为什么不做 88】真实钢琴 88 键跨 A0–C8，要覆盖它得靠 4~8 倍变速，
 * 而宿主把 rate 夹在 0.5~2.0；硬塞进去只会得到失真且音高错误的音。
 * 随机音效不是旋律，不需要跨越 7 个八度——36 个半音（正好 3 个八度）够用，
 * 也不额外增加包体积。
 *
 * 【为什么不用 84 个采样全放】那会把四种音色混在一起，随机出来一半是钢琴
 * 一半是音乐盒，听感是坏掉而不是随机。音色由设置决定，随机只在音高上随机。
 */
function buildRandomPool(inst, vol) {
  var pool = [];
  for (var oct = MIN_OCT; oct <= MAX_OCT; oct++) {
    for (var i = 0; i < PITCH_NAMES.length; i++) {
      var note = PITCH_NAMES[i] + oct;
      var s = noteToSample(inst, note);
      if (!s) continue;
      // 只收 rate 在宿主可播放区间内的音：超出的会被夹成错音，不如不放
      if (s.rate < 0.5 || s.rate > 2.0) continue;
      pool.push({ file: s.file, rate: s.rate, volume: vol });
    }
  }
  return pool;
}

var INST_NAMES = {
  piano: "大钢琴", epiano: "电钢琴", guitar: "尼龙木吉他", musicbox: "音乐盒"
};

/**
 * 宿主调用：产出「按键 → 音频」映射 + 随机音池。
 *
 * @param ctx 宿主注入的上下文；ctx.settings 是本插件的设置值
 * @return JSON 字符串：
 *   {
 *     "map": {"q": {"file":"piano_C3.wav","rate":1.0,"volume":0.7}, ...},
 *     "random": {"enabled": true, "pool": [{"file":...,"rate":...}, ...]}
 *   }
 *
 * 键一律小写：宿主在查表前会把按下的字符转小写，
 * 这样大写的 Q 与 q 都能响（用户不会关心大小写状态）。
 */
function keySounds(text, ctx) {
  // 签名必须是 (text, ctx)：宿主 qjs.call 按位置传两个实参，args[0] 恒为文本、
  // args[1] 才是 ctx。只写一个形参会把空文本错当成 ctx——settings 全丢、
  // 音色/音量/键位全部回落默认值。
  /* 【ctx 读法已分层】宿主 CtxLayout 把上下文归成 input/env/cache/config 四组，
   * settings 属于 config（用户可改、要落盘的配置）。顶层 ctx.settings 目前还是
   * 别名，但那是给旧插件留的过渡期——迁移目标就是改成走分层路径。
   * 两层都读：先 config.settings，取不到再回退顶层。这样即使在旧宿主上跑
   * （没有 config 这一层）也不会把音色/键位全丢回默认值。 */
  var cfg = (ctx && ctx.config) || {};
  var st = cfg.settings || (ctx && ctx.settings) || {};
  var inst = st.instrument || "piano";
  // 非法值（旧配置残留 / 手改）回落到钢琴：宁可音色不对，也不能整个乐器哑掉
  if (!INST_NAMES[inst]) inst = "piano";
  var vol = parseFloat(st.volume || "0.7");
  if (!(vol >= 0 && vol <= 1)) vol = 0.7;

  var map = {};
  // 【v2.3：9 键映射已取消，数字区并入随机区】
  // 原先数字 1–9 映射到 C4..D5，与中排 A–L 的音高完全重复——打开数字区
  // 一个新高音都拿不到。现在数字键和所有非字母键一样，每次按下抽一个新音。
  //
  // 【旧 layout 单选的兜底】v2.2 之前是 "26"/"9" 二选一。老用户存储里可能
  // 还留着 layout="9"：他当时是把字母区关掉的，这里尊重历史推成 on26=false，
  // 同时随机区保持开启——于是他按数字仍响，只是字母安静，与升级前最接近。
  var legacy9 = st.layout === "9";
  var on26 = st.layout26 == null ? !legacy9 : st.layout26 === "true";
  // 其他按键的随机音效：默认开。用户要的是「除了 26 键都纳入随机」，
  // 所以关掉它是显式选择（纯打字不出声），不是默认状态。
  var randomEnabled = st.randomKeys == null ? true : st.randomKeys === "true";
  // 延音：每个音各走一条独立的 SoundPool 流，新按下不掐断正在响的上一个音。
  // 这是演奏的前提——旋律里前一个音必须还在衰减，否则听起来就是断奏。
  // 关掉它则「一次只响一个音」，快速连打不会糊成一片，适合只当打字音效时用。
  var sustain = st.sustain == null ? true : st.sustain === "true";
  // 不延音时的冷却（毫秒）：一个音发出后多久内不再发新音，好让它响完。
  //
  // 【为什么要交给用户】「响完整」和「跟手」是一对矛盾：采样有 1400ms，
  // 想每个音都听完整就得等 1.4 秒，打字会变成一秒一下；等太短则每个音
  // 刚起头就被下一个掐断，听感发糊。哪个更合适只有用户自己的手速知道，
  // 所以不给写死的常数，让他在设置页调。
  //
  // 存储值可能是 "" 或旧配置残留的非数字，parseFloat 会给 NaN，兜回 500。
  var warm = parseFloat(st.cooldown);
  if (!(warm >= 0)) warm = 500;

  // 字母区：固定音高，是「能弹曲子」的那一块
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

  // 随机区：数字、标点、空格、退格、回车……凡不在 map 里的按键都落到这里。
  // 池子在插件侧只算「有哪些候选音」，真正的抽取由宿主每次按键现做
  // （插件只在预热时被调一次，这里抽出来的是写死的表，那不叫随机）。
  var pool = randomEnabled ? buildRandomPool(inst, vol) : [];

  // 必须返回 JSON 字符串（不能返回对象）：沙箱引擎 call 契约只认字符串返回值，
  // 返回对象直接抛 result is not a string，宿主收到 null → 一个音都不响。
  return JSON.stringify({
    map: map,
    random: { enabled: randomEnabled, pool: pool },
    sustain: sustain,
    cooldownMs: warm
  });
}

// ===== 统一入口（插件接口 v5）=====
//
// 宿主不再按函数名调用插件，也不再退回旧名。它只调这一个入口，用 payload.action
// 说明本次是哪种调用。缺了这个赋值，宿主在装载期就拒用本插件。
//
// 上面的 keySounds 保留原样，它是实现细节，不再是对外接口。
meng.invoke = function (payload) {
  var p = payload || {};
  var ctx = p.ctx || {};
  var t = (p.text === null || p.text === undefined) ? '' : String(p.text);
  if (p.action === 'keySounds') return keySounds(t, ctx);
  /* 【这行是死代码，删掉】`p.action === 'pairRules' && typeof pairRules === 'function'`：
   * 本文件根本没有 pairRules，typeof 恒为 'undefined'，条件永远不成立。它来自
   * 「宿主可能回退旧函数名」那个年代——而那个回退早被删除（ScriptPlugin 只走
   * __meng_dispatch__），留着只会让读代码的人以为还有什么隐藏接口没搬。 */
  return '';
};
