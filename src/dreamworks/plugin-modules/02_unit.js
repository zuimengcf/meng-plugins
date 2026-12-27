/* ============================ 2. 单位换算 ============================ */

// 每类：单位名 → 换算到基准单位的系数
var UNITS = {
  "长度": {
    base: "m",
    map: {
      "毫米 mm": 0.001, "厘米 cm": 0.01, "分米 dm": 0.1, "米 m": 1,
      "千米 km": 1000, "英寸 in": 0.0254, "英尺 ft": 0.3048,
      "码 yd": 0.9144, "英里 mi": 1609.344, "海里 nmi": 1852,
      "里": 500, "尺": 0.3333333333, "寸": 0.03333333333
    }
  },
  "重量": {
    base: "kg",
    map: {
      "毫克 mg": 1e-6, "克 g": 0.001, "千克 kg": 1, "吨 t": 1000,
      "斤": 0.5, "两": 0.05, "磅 lb": 0.45359237, "盎司 oz": 0.028349523125,
      "英石 st": 6.35029318
    }
  },
  "体积": {
    base: "L",
    map: {
      "毫升 mL": 0.001, "升 L": 1, "立方米 m³": 1000,
      "立方厘米 cm³": 0.001, "加仑(美) gal": 3.785411784,
      "加仑(英) gal": 4.54609, "品脱(美) pt": 0.473176473,
      "液量盎司(美) fl oz": 0.0295735295625, "杯(美) cup": 0.2365882365
    }
  },
  "面积": {
    base: "m²",
    map: {
      "平方厘米 cm²": 1e-4, "平方米 m²": 1, "平方千米 km²": 1e6,
      "公顷 ha": 10000, "亩": 666.6666667, "平方英尺 ft²": 0.09290304,
      "平方英寸 in²": 0.00064516, "英亩 acre": 4046.8564224
    }
  },
  "速度": {
    base: "m/s",
    map: {
      "米每秒 m/s": 1, "千米每小时 km/h": 0.2777777778, "英里每小时 mph": 0.44704,
      "节 kn": 0.5144444444, "英尺每秒 ft/s": 0.3048
    }
  },
  "数据": {
    base: "B",
    map: {
      "比特 bit": 0.125, "字节 B": 1, "千字节 KB": 1024, "兆字节 MB": 1048576,
      "吉字节 GB": 1073741824, "太字节 TB": 1099511627776,
      // 厂商口径（1000 进制）另列，避免「买的 1TB 只有 931GB」的困惑
      "千字节 KB(1000)": 1000, "兆字节 MB(1000)": 1e6, "吉字节 GB(1000)": 1e9
    }
  },
  "时间": {
    base: "s",
    map: {
      "毫秒 ms": 0.001, "秒 s": 1, "分钟 min": 60, "小时 h": 3600,
      "天 d": 86400, "周 wk": 604800, "年(365天) yr": 31536000
    }
  },
  // 温度是仿射变换（有零点偏移），不能靠系数乘，值只用来占位让分类出现在菜单里，
  // 实际换算走 [tempConvert]。
  "温度": {
    base: "°C",
    affine: true,
    map: { "摄氏度 °C": 1, "华氏度 °F": 1, "开尔文 K": 1 }
  }
};

function unitMenuPanel() {
  var cats = Object.keys(UNITS);
  var cells = [];
  for (var i = 0; i < cats.length; i++) {
    cells.push({ text: cats[i], commit: ACTION + JSON.stringify({ cmd: "unit", cat: cats[i] }) });
  }
  cells.push(backCell());
  return { type: "tabs", tabs: [{ label: "单位换算", body: { type: "grid", cols: 2, cells: cells } }] };
}

/** 温度是仿射变换，不能靠系数乘，单独处理 */
function tempConvert(v, from, to) {
  var c;
  if (from === "摄氏度 °C") c = v;
  else if (from === "华氏度 °F") c = (v - 32) * 5 / 9;
  else if (from === "开尔文 K") c = v - 273.15;
  else return NaN;
  if (to === "摄氏度 °C") return c;
  if (to === "华氏度 °F") return c * 9 / 5 + 32;
  if (to === "开尔文 K") return c + 273.15;
  return NaN;
}

/**
 * 单位换算：用户只在输入框放数字，单位全部面板点选。
 *
 * 【交互流】输入 100 → 点「千米 km」（定为源）→ 点「英里 mi」（定为目标）→ 出结果。
 * 状态经 ACTION 通道回喂（from/to 记在 act 里），三次点按各自重渲染面板。
 * 已选源之后，源单位在列表里高亮标记；再点另一个单位即出换算结果。
 * 点「重选」清空状态回到第一步。
 */
function unitPanel(cat, ctx, act, query) {
  var data = UNITS[cat];
  if (!data) return unitMenuPanel();
  // 输入框只取数字（容错：全角、带空格、带旧单位残留都剥掉，只留数值）
  var q = ctx.query == null ? query : ctx.query;
  var num = parseFloat(String(q == null ? "" : q).replace(/[^\d.\-eE+]/g, ""));
  var hasNum = !isNaN(num);

  // 温度单独一类（仿射变换，不走线性 map）
  var names, values;
  if (cat === "温度") {
    names = ["摄氏度 °C", "华氏度 °F", "开尔文 K"];
    values = null; // 用 tempConvert
  } else {
    names = Object.keys(data.map);
  }

  var from = act && act.from;
  var to = act && act.to;
  // 状态合法性：from/to 必须还在本类单位表里（切类后旧状态作废）
  if (from && names.indexOf(from) < 0) from = null;
  if (to && names.indexOf(to) < 0) to = null;

  var cells = [];

  // 步骤提示条
  if (!hasNum) {
    cells.push({ text: "① 在输入框输入数字（如 100），再点单位", commit: "" });
  } else if (!from) {
    cells.push({ text: "② 点选「从」哪个单位：", commit: "" });
  } else if (!to) {
    cells.push({ text: "③ 点选「换到」哪个单位（当前从 " + from + "）：", commit: "" });
  } else {
    cells.push({ text: "已选 " + from + " → " + to + "，点其它单位可再换：", commit: "" });
  }

  // 结果条（from+to+数字齐了才算）
  if (hasNum && from && to && from !== to) {
    var out;
    if (cat === "温度") {
      out = tempConvert(num, from, to);
    } else {
      out = num * data.map[from] / data.map[to];
    }
    var line = fmtNum(num) + " " + from + " = " + fmtNum(out) + " " + to;
    // 输入框里的那个数字就是这次换算的数值，上屏时替换掉它（q 与取数同源）。
    // 顺带把本类单位名与符号交给它剥掉，这样「100米」也算算式而不是正文。
    cells.push({ text: "📏 " + line, commit: commitResult(line, q, false, unitWords(names)) });
  }

  // 单位列表：每个单位一行，点按即「设为源」或「设为目标」
  for (var i = 0; i < names.length; i++) {
    var n = names[i];
    var mark = n === from ? "〔从〕" : (n === to ? "〔到〕" : "");
    var hint;
    if (cat === "温度") {
      hint = n === "摄氏度 °C" ? "" : "（=" + tempConvert(0, "摄氏度 °C", n).toFixed(1) + " 于 0°C）";
    } else {
      var f = data.map[n];
      hint = f >= 1 ? "（1 = " + fmtNum(f) + " " + data.base + "）" : "（" + fmtNum(1 / f) + " = 1 " + data.base + "）";
    }
    cells.push({
      text: mark + n + " " + hint,
      // 未选源：这次点按设为源；已选源：设为目标（点同一个源则取消）
      commit: ACTION + JSON.stringify({
        cmd: "unit", cat: cat,
        from: !from ? n : (n === from ? null : from),
        to: !from ? null : (n === from ? null : n)
      })
    });
  }

  // 重选 + 返回
  if (from || to) {
    cells.push({ text: "↻ 重选单位", commit: ACTION + JSON.stringify({ cmd: "unit", cat: cat }) });
  }
  cells.push(backCell());
  return { type: "tabs", tabs: [{ label: cat + (hasNum ? " · " + fmtNum(num) : ""), body: { type: "grid", cols: 1, cells: cells } }] };
}

