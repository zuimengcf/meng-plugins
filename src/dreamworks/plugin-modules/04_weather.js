/* ============================ 4. 全球天气 ============================ */

// WMO 天气代码 → 中文
var WMO = {
  0: "晴", 1: "晴间多云", 2: "多云", 3: "阴",
  45: "雾", 48: "冻雾",
  51: "小毛毛雨", 53: "毛毛雨", 55: "大毛毛雨",
  56: "冻毛毛雨", 57: "强冻毛毛雨",
  61: "小雨", 63: "中雨", 65: "大雨",
  66: "冻雨", 67: "强冻雨",
  71: "小雪", 73: "中雪", 75: "大雪", 77: "雪粒",
  80: "阵雨", 81: "强阵雨", 82: "暴雨",
  85: "阵雪", 86: "强阵雪",
  95: "雷阵雨", 96: "雷阵雨伴冰雹", 99: "强雷阵雨伴冰雹"
};

function wmoText(code) {
  var t = WMO[code];
  return t == null ? ("天气码 " + code) : t;
}

function weatherPanel(query, ctx, act) {
  var st = (ctx.config && ctx.config.settings) || ctx.settings || {};
  // 输入框优先，空则回落到设置里的「默认城市」。
  // 【为什么要有回落】设置页让用户填了默认城市，如果面板只认输入框，
  // 那一栏就是个假旋钮：填了不生效，每次查天气还得手打一遍城市名。
  var city = trim(query) || trim(st.weatherCity);
  var source = (act && act.source) || st.weatherSource || "open-meteo";
  // 搜索门：输入框只放城市名，点面板上的源才真正发请求
  if (!act || !act.search) {
    return {
      type: "tabs", tabs: [{
        label: "天气", body: { type: "grid", cols: 1, cells: [
          { text: city
            ? ("将查「" + city + "」" + (trim(query) ? "" : "（来自设置里的默认城市）") + "，点下面任一源查询：")
            : "在输入框输入城市名，再点下面任一源查询：", commit: "" },
          { text: "Open-Meteo（免钥·3日预报）", commit: ACTION + JSON.stringify({ cmd: "weather", search: 1, source: "open-meteo" }) },
          { text: "wttr.in（免钥·3日预报）", commit: ACTION + JSON.stringify({ cmd: "weather", search: 1, source: "wttr" }) },
          { text: "和风天气（需 Key）", commit: ACTION + JSON.stringify({ cmd: "weather", search: 1, source: "hefeng" }) },
          backCell()
        ] }
      }]
    };
  }
  if (!city) {
    return {
      type: "tabs", tabs: [{
        label: "天气", body: { type: "grid", cols: 1, cells: [
          { text: "先在输入框输入城市名，再点这里查询。", commit: ACTION + JSON.stringify({ cmd: "weather", search: 1, source: source }) },
          backCell()
        ] }
      }]
    };
  }
  if (!((ctx.cache && ctx.cache.netResponses) || ctx.netResponses)) {
    if (source === "wttr") {
      return {
        type: "net",
        requests: [{
          id: "wthr",
          url: "https://wttr.in/" + encodeURIComponent(city) + "?format=j1&lang=zh",
          method: "GET",
          headers: { "Accept": "application/json", "User-Agent": "curl/8" }
        }]
      };
    }
    if (source === "hefeng") {
      var key = trim(st.hefengKey);
      if (!key) {
        return {
          type: "tabs", tabs: [{
            label: "天气",
            body: { type: "grid", cols: 1, cells: [
              { text: "选了和风天气但没填 Key。", commit: "" },
              { text: "去 dev.qweather.com 申请后填进插件设置的「和风天气 Key」。", commit: "" },
              backCell()
            ] }
          }]
        };
      }
      // 和风的城市查询与天气是两次请求，这里用 geo 查询拿 LocationID
      return {
        type: "net",
        requests: [{
          id: "hfgeo",
          url: "https://geoapi.qweather.com/v2/city/lookup?location=" +
            encodeURIComponent(city) + "&key=" + encodeURIComponent(key),
          method: "GET",
          headers: { "Accept": "application/json" }
        }]
      };
    }
    // open-meteo：先地理编码
    return {
      type: "net",
      requests: [{
        id: "geo",
        url: "https://geocoding-api.open-meteo.com/v1/search?name=" +
          encodeURIComponent(city) + "&count=1&language=zh",
        method: "GET",
        headers: { "Accept": "application/json" }
      }]
    };
  }

  // ---- wttr.in 分支 ----
  if (source === "wttr") {
    var rw = findResp(ctx, "wthr");
    if (!rw) return { type: "label", text: "天气请求未发出" };
    if (rw.status !== 200) return weatherError(rw);
    try {
      var ow = JSON.parse(rw.body);
      var cur = ow.current_condition && ow.current_condition[0];
      var near = ow.nearest_area && ow.nearest_area[0];
      if (!cur) return weatherError(rw);
      var place = near ? (near.areaName[0].value + " " + (near.country[0].value || "")) : city;
      var cells = [];
      cells.push({ text: place, commit: "" });
      cells.push({ text: cur.temp_C + "°C  体感 " + cur.FeelsLikeC + "°C", commit: cur.temp_C + "°C" });
      cells.push({ text: cur.weatherDesc[0].value + "  湿度 " + cur.humidity + "%  风 " + cur.windspeedKmph + " km/h", commit: "" });
      var days = ow.weather || [];
      for (var i = 0; i < Math.min(3, days.length); i++) {
        var d = days[i];
        cells.push({
          text: d.date + "  " + d.mintempC + "~" + d.maxtempC + "°C",
          commit: d.date + " " + d.mintempC + "~" + d.maxtempC + "°C"
        });
      }
      cells.push(backCell());
      return { type: "tabs", tabs: [{ label: "天气", body: { type: "grid", cols: 1, cells: cells } }] };
    } catch (e) {
      return { type: "label", text: "wttr.in 解析失败：" + e.message };
    }
  }

  // ---- 和风分支（两轮：geo → weather）----
  if (source === "hefeng") {
    /* 【分层】和风 Key 是设置项，归 config.settings。 */
    var _cfgS = (ctx.config && ctx.config.settings) || ctx.settings || {};
    var key2 = trim(_cfgS.hefengKey);
    var geo = findResp(ctx, "hfgeo");
    if (geo && !findResp(ctx, "hfnow")) {
      if (geo.status !== 200) return weatherError(geo);
      var locId;
      try {
        var og = JSON.parse(geo.body);
        if (!og.location || og.location.length === 0) {
          return { type: "label", text: "和风没找到这个城市：" + city };
        }
        locId = og.location[0].id;
        city = og.location[0].name;
      } catch (e) {
        return { type: "label", text: "和风城市解析失败：" + e.message };
      }
      return {
        type: "net",
        requests: [{
          id: "hfnow",
          url: "https://devapi.qweather.com/v7/weather/now?location=" + encodeURIComponent(locId) +
            "&key=" + encodeURIComponent(key2),
          method: "GET",
          headers: { "Accept": "application/json" }
        }]
      };
    }
    var now = findResp(ctx, "hfnow");
    if (!now) return { type: "label", text: "和风天气请求未发出" };
    if (now.status !== 200) return weatherError(now);
    try {
      var oNow = JSON.parse(now.body);
      if (oNow.code !== "200" || !oNow.now) {
        return { type: "label", text: "和风返回码 " + (oNow.code || "?") + "（常见：401 Key 无效，402 超额）" };
      }
      var n = oNow.now;
      var cells2 = [];
      cells2.push({ text: city, commit: "" });
      cells2.push({ text: n.temp + "°C  体感 " + n.feelsLike + "°C", commit: n.temp + "°C" });
      cells2.push({ text: n.text + "  湿度 " + n.humidity + "%  风 " + n.windDir + n.windScale + "级", commit: "" });
      cells2.push({ text: "观测时间 " + n.obsTime, commit: "" });
      cells2.push(backCell());
      return { type: "tabs", tabs: [{ label: "天气", body: { type: "grid", cols: 1, cells: cells2 } }] };
    } catch (e) {
      return { type: "label", text: "和风天气解析失败：" + e.message };
    }
  }

  // ---- open-meteo 分支（两轮：geo → forecast）----
  var geoR = findResp(ctx, "geo");
  var fc = findResp(ctx, "fc");
  if (geoR && !fc) {
    if (geoR.status !== 200) return weatherError(geoR);
    var lat, lon, label;
    try {
      var ogm = JSON.parse(geoR.body);
      if (!ogm.results || ogm.results.length === 0) {
        return { type: "label", text: "没找到这个城市：" + city + "（试试英文名或加省份）" };
      }
      var g = ogm.results[0];
      lat = g.latitude;
      lon = g.longitude;
      label = (g.name || city) + (g.admin1 ? " " + g.admin1 : "") + (g.country ? " " + g.country : "");
    } catch (e) {
      return { type: "label", text: "地理编码解析失败：" + e.message };
    }
    return {
      type: "net",
      requests: [{
        id: "fc",
        url: "https://api.open-meteo.com/v1/forecast?latitude=" + lat + "&longitude=" + lon +
          "&current=temperature_2m,relative_humidity_2m,apparent_temperature,weather_code,wind_speed_10m" +
          "&daily=weather_code,temperature_2m_max,temperature_2m_min" +
          "&timezone=auto&forecast_days=3",
        method: "GET",
        headers: { "Accept": "application/json" }
      }]
    };
  }
  if (!fc) return { type: "label", text: "天气请求未发出" };
  if (fc.status !== 200) return weatherError(fc);
  try {
    var o = JSON.parse(fc.body);
    var c = o.current || {};
    var cells3 = [];
    cells3.push({ text: city + (o.timezone ? "（" + o.timezone + "）" : ""), commit: "" });
    cells3.push({
      text: c.temperature_2m + "°C  体感 " + c.apparent_temperature + "°C  " + wmoText(c.weather_code),
      commit: c.temperature_2m + "°C " + wmoText(c.weather_code)
    });
    cells3.push({
      text: "湿度 " + c.relative_humidity_2m + "%  风 " + c.wind_speed_10m + " km/h",
      commit: ""
    });
    var d = o.daily || {};
    var dates = d.time || [];
    for (var j = 0; j < Math.min(3, dates.length); j++) {
      var line = dates[j] + "  " + wmoText(d.weather_code[j]) + "  " +
        Math.round(d.temperature_2m_min[j]) + "~" + Math.round(d.temperature_2m_max[j]) + "°C";
      cells3.push({ text: line, commit: line });
    }
    cells3.push(backCell());
    return { type: "tabs", tabs: [{ label: "天气", body: { type: "grid", cols: 1, cells: cells3 } }] };
  } catch (e) {
    return { type: "label", text: "天气解析失败：" + e.message };
  }
}

function weatherError(r) {
  // status=0 不是状态码：宿主在网络层失败时用它表示「请求没走完」。
  // 直接拼成「天气接口 HTTP 0」等于什么都没说，这里按宿主给的 hint 说清原因。
  if (!r || r.status === 0) {
    var why = (r && r.hint) ? r.hint : ((r && r.error) ? "错误：" + r.error : "网络层失败，请求没发出去。");
    return msgPanel("天气查询没有成功：" + why,
      { cmd: "weather", search: 1, source: "open-meteo" }, "天气");
  }
  return {
    type: "tabs", tabs: [{
      label: "天气",
      body: { type: "grid", cols: 1, cells: [
        { text: "天气接口 HTTP " + r.status, commit: "" },
        { text: String(r.body || "").slice(0, 300), commit: "" },
        { text: "↻ 重试", commit: ACTION + JSON.stringify({ cmd: "weather", search: 1, source: "open-meteo" }) },
        backCell()
      ] }
    }]
  };
}

