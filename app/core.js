/* 拾刻 core.js —— 纯逻辑层（解析 / 分型 / 调度 / 指纹），无 DOM 依赖，可直接移植到千问 Go */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.ShikeCore = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var TZ_MIN = 480;                      // 固定 +08:00，全部按"墙钟"运算，与运行环境时区无关
  var TZ_STR = '+08:00';

  /* ---------- 基础工具 ---------- */
  function pad(n) { return (n < 10 ? '0' : '') + n; }

  function normalize(text) {
    return String(text || '')
      .replace(/[０-９]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) - 65248); })
      .replace(/：/g, ':')
      .replace(/[～]/g, '~')
      .replace(/\u3000/g, ' ')
      .replace(/[ \t]+/g, ' ');
  }

  /* 复制时刻 → 民用时间（UTC 字段即本地墙钟），避免依赖运行环境时区 */
  function civil(iso) {
    var t = new Date(iso || Date.now());
    if (isNaN(t.getTime())) t = new Date();
    return new Date(t.getTime() + TZ_MIN * 60000);
  }
  function mk(y, m, d, h, mi) { return new Date(Date.UTC(y, m - 1, d, h || 0, mi || 0, 0)); }
  function civilToISO(c) {
    return c.getUTCFullYear() + '-' + pad(c.getUTCMonth() + 1) + '-' + pad(c.getUTCDate()) +
      'T' + pad(c.getUTCHours()) + ':' + pad(c.getUTCMinutes()) + ':00' + TZ_STR;
  }
  function addDays(c, n) { return new Date(c.getTime() + n * 86400000); }
  function startOfDay(c) { return mk(c.getUTCFullYear(), c.getUTCMonth() + 1, c.getUTCDate(), 0, 0); }
  function dayKey(iso) { return String(iso || '').slice(0, 10); }
  function lastDayOfMonth(y, m) { return new Date(Date.UTC(y, m, 0)).getUTCDate(); }

  var CN_DIGIT = { '零': 0, '〇': 0, '一': 1, '二': 2, '两': 2, '三': 3, '四': 4, '五': 5, '六': 6, '七': 7, '八': 8, '九': 9 };
  function cn2num(s) {
    s = String(s || '').trim();
    if (/^\d+$/.test(s)) return parseInt(s, 10);
    if (s.length === 1) return CN_DIGIT[s] === undefined ? NaN : CN_DIGIT[s];
    if (s === '十') return 10;
    if (s[0] === '十') return 10 + (CN_DIGIT[s[1]] || 0);
    if (s[1] === '十') return (CN_DIGIT[s[0]] || 0) * 10 + (s[2] ? (CN_DIGIT[s[2]] || 0) : 0);
    return NaN;
  }

  var WEEK_IDX = { '一': 0, '二': 1, '三': 2, '四': 3, '五': 4, '六': 5, '日': 6, '天': 6, '1': 0, '2': 1, '3': 2, '4': 3, '5': 4, '6': 5, '7': 6 };
  var WEEK_NAME = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'];

  /* ---------- 日期候选：一次扫出所有时间点，再判它是哪一种 ---------- */
  /*  角色：event（事件时间）/ deadline（截止）/ publish（落款·发布日期）           */

  function roleOf(s, c) {
    var b = s.slice(Math.max(0, c.start - 10), c.start);
    var a = s.slice(c.end, c.end + 14);
    var inTail = c.start > s.length * 0.7;

    // 明确的事件引导词优先：定于… / 时间 2026-11-28
    if (/(定于|将于|订于|改到|改期|推迟|时间|日期|于|在|举行|开展|进行|安排|召开)$/.test(b)) return { role: 'event' };
    // "12月15日前" —— 字面就是"之前"，取前一天
    if (/(之前|以前|前|ddl)$/i.test(b) || /^(之前|以前|前)/.test(a)) return { role: 'deadline', pull: true };
    // "截止 12月15日" —— 当天有效，不提前
    if (/(截止|截止到)$/i.test(b)) return { role: 'deadline' };
    // 发布 / 落款
    if (/(发布|印发|公布|签发)/.test(b)) return { role: 'publish' };
    if (inTail && /(办公室|学院|公司|中心|委员会|团委|学生会|处|局|部|馆|协会)\s*$/.test(b)) return { role: 'publish' };
    if (inTail && c.fullYear && /^\s*$/.test(s.slice(c.end))) return 'publish';
    return { role: 'event' };
  }

  function scanDates(s, now) {
    var today = startOfDay(now);
    var nowY = now.getUTCFullYear(), nowM = now.getUTCMonth() + 1, nowD = now.getUTCDate();
    var raw = [];

    function push(start, end, y, m, d, matched, conf, fullYear) {
      if (!(m >= 1 && m <= 12 && d >= 1 && d <= 31)) return;
      var c = { start: start, end: end, y: y, m: m, d: d, matched: matched, conf: conf, fullYear: !!fullYear };
      for (var i = 0; i < raw.length; i++) {
        if (c.start < raw[i].end && c.end > raw[i].start) {           // 区间重叠取长的（2026年11月25日 优于 11月25日）
          if ((c.end - c.start) > (raw[i].end - raw[i].start)) raw[i] = c;
          return;
        }
      }
      raw.push(c);
    }

    var m, re, t, i;

    // 1) 完整日期
    re = /(\d{4})\s*[-\/.年]\s*(\d{1,2})\s*[-\/.月]\s*(\d{1,2})\s*[日号]?/g;
    while ((m = re.exec(s))) push(m.index, m.index + m[0].length, +m[1], +m[2], +m[3], m[0], 0.95, true);

    // 2) 相对日词
    [['大后天', 3], ['后天', 2], ['明天', 1], ['明日', 1], ['今天', 0], ['今日', 0], ['昨天', -1], ['前天', -2]].forEach(function (w) {
      var k = s.indexOf(w[0]);
      if (k < 0) return;
      var tt = addDays(today, w[1]);
      push(k, k + w[0].length, tt.getUTCFullYear(), tt.getUTCMonth() + 1, tt.getUTCDate(), w[0], 0.92);
    });

    // 3) 周几（含 本周/下周/每周/周六）
    re = /((?:本|这|下下|下|上|每)?\s*个?\s*(?:周|星期|礼拜)\s*([一二三四五六日天1-7]))/g;
    while ((m = re.exec(s))) {
      var preM = m[0].match(/(本|这|下下|下|上|每)/);
      var pre = preM ? preM[1] : '';
      var off = { '本': 0, '这': 0, '下': 1, '下下': 2, '上': -1, '每': 0 }[pre] || 0;
      var mon = addDays(today, -((now.getUTCDay() + 6) % 7));
      var tgt = addDays(mon, off * 7 + WEEK_IDX[m[2]]);
      if (!pre && tgt < today) tgt = addDays(tgt, 7);
      if ((pre === '本' || pre === '这' || pre === '每') && tgt < today) tgt = addDays(tgt, 7);
      push(m.index, m.index + m[0].length, tgt.getUTCFullYear(), tgt.getUTCMonth() + 1, tgt.getUTCDate(), m[0],
        (pre === '下' || pre === '上') ? 0.9 : 0.82);
    }

    // 4) 周末
    if ((m = s.match(/(本|这|下)?\s*(?:周|星期)\s*(?:末|天)/))) {
      var off2 = { '下': 1 }[m[1] || ''] || 0;
      var mon2 = addDays(today, -((now.getUTCDay() + 6) % 7));
      var sat = addDays(mon2, 5 + off2 * 7);
      if (sat < today) sat = addDays(sat, 7);
      push(m.index, m.index + m[0].length, sat.getUTCFullYear(), sat.getUTCMonth() + 1, sat.getUTCDate(), m[0], 0.75);
    }

    // 5) 月 / 年 边界
    if ((m = s.match(/(下|本|这)?\s*个?月(底|末|初|中旬|下旬|上旬)/))) {
      var mm = nowM, yy = nowY, dd;
      if (m[1] === '下') { mm = nowM + 1; if (mm > 12) { mm = 1; yy++; } }
      dd = (m[2] === '底' || m[2] === '末') ? lastDayOfMonth(yy, mm)
        : m[2] === '初' ? 1 : m[2] === '中旬' ? 15 : m[2] === '下旬' ? 25 : 5;
      if (m[2] === '初' && yy === nowY && mm === nowM && nowD > 1) { mm = nowM + 1; if (mm > 12) { mm = 1; yy++; } dd = 1; }
      push(m.index, m.index + m[0].length, yy, mm, dd, m[0], 0.68);
    }
    if ((m = s.match(/年底|年末|跨年前/))) push(m.index, m.index + m[0].length, nowY, 12, 31, m[0], 0.7);

    // 6) N 天后
    re = /(\d+|[一二三四五六七八九十]+)\s*(天|日|周|个?月)\s*(?:后|以后|之后)/g;
    while ((m = re.exec(s))) {
      var n = cn2num(m[1]);
      if (isNaN(n)) continue;
      if (m[2].indexOf('月') >= 0) {
        var y3 = nowY, m3 = nowM + n, d3 = Math.min(nowD, 28);
        while (m3 > 12) { m3 -= 12; y3++; }
        push(m.index, m.index + m[0].length, y3, m3, d3, m[0], 0.85);
      } else {
        t = addDays(today, m[2] === '周' ? n * 7 : n);
        push(m.index, m.index + m[0].length, t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate(), m[0], 0.85);
      }
    }

    // 7) 11月27日 / 11/27 / 12.15（无年份）
    re = /(\d{1,2})\s*[月\/\.\-]\s*(\d{1,2})\s*[日号]?/g;
    while ((m = re.exec(s))) {
      var mo = +m[1], d = +m[2];
      if (!(mo >= 1 && mo <= 12 && d >= 1 && d <= 31)) continue;
      var preC = s.charAt(m.index - 1), postC = s.charAt(m.index + m[0].length);
      if (/[第\d]/.test(preC) || /[期届批折%个天年月日号]/.test(postC)) continue;   // "第5-7期" 不是日期
      var y = nowY;
      if (mk(y, mo, d, 0, 0) < addDays(today, -45)) y++;   // 两个月前的才当作明年，近期的就是过去
      push(m.index, m.index + m[0].length, y, mo, d, m[0], 0.88);
    }

    // 8) 15号 / 15日
    re = /(\d{1,2})\s*(?:号|日)(?!常)/g;
    while ((m = re.exec(s))) {
      var d5 = +m[1];
      if (!(d5 >= 1 && d5 <= 31)) continue;
      var mo5 = nowM, y5 = nowY;
      if (d5 < nowD) { mo5++; if (mo5 > 12) { mo5 = 1; y5++; } }
      push(m.index, m.index + m[0].length, y5, mo5, d5, m[0], 0.7);
    }

    // 括号里的星期只是注解（11月28日（周六）），不当成独立时间点
    raw = raw.filter(function (c) {
      var prev = s.charAt(c.start - 1), next = s.charAt(c.end);
      return !((prev === '（' || prev === '(') && (next === '）' || next === ')'));
    });

    // 同一天只留一条（"11月28日（周六）"里的"周六"会重复出现）
    var byDay = {};
    raw.forEach(function (c) {
      var k = c.y + '-' + c.m + '-' + c.d;
      if (!byDay[k] || (c.end - c.start) > (byDay[k].end - byDay[k].start)) byDay[k] = c;
    });

    var out = Object.keys(byDay).map(function (k) { return byDay[k]; })
      .sort(function (a, b) { return a.start - b.start; });

    // 区间：「11月26日—12月2日」这类报名期 / 活动期
    for (var ri = 1; ri < out.length; ri++) {
      var gapTxt = s.slice(out[ri - 1].end, out[ri].start);
      if (/^\s*(?:-|–|—|~|～|至|到)\s*$/.test(gapTxt)) {
        out[ri - 1].rangeStart = true;
        out[ri].rangeEnd = true;
        out[ri].rangeFrom = out[ri - 1];
      }
    }

    out.forEach(function (c) {
      var r = roleOf(s, c);
      c.role = r.role;
      if (r.pull) c.pull = true;
      if (c.rangeEnd && c.rangeFrom) {
        var ctx = s.slice(Math.max(0, c.rangeFrom.start - 18), c.rangeFrom.start);
        if (/(报名|申请|提交|截止|征稿|征集|注册|选课|预约|招募)/.test(ctx)) {
          // 报名期的终点是截止日；没写具体几点，就保守取前一天 23:59
          c.role = 'deadline';
          c.pull = true;
          c.rangeFrom.role = 'window';
        }
      }
      // 括号里的星期和算出来的日期对不上 → 降置信度，别硬信
      var after = s.slice(c.end, c.end + 6);
      var wm = after.match(/^[（(]?\s*(周|星期)([一二三四五六日天])/);
      if (wm && WEEK_IDX[wm[2]] !== ((new Date(Date.UTC(c.y, c.m - 1, c.d)).getUTCDay() + 6) % 7)) c.conf = Math.min(c.conf, 0.6);
    });
    return out;
  }

  // 兼容旧接口：只取"事件时间"那一个
  function findDate(s, now) {
    var c = scanDates(s, now).filter(function (x) { return x.role !== 'publish'; })[0];
    return c ? { y: c.y, m: c.m, d: c.d, matched: c.matched, conf: c.conf } : null;
  }

  /* ---------- 时刻抽取（含时间段） ---------- */
  var PERIOD_SRC = '(凌晨|清晨|早上|早晨|上午|中午|午后|下午|傍晚|晚上|晚间|夜里|晚|早)';

  function applyPeriod(h, period) {
    if (!period) return h;
    if (/^(下午|午后|傍晚|晚上|晚间|夜里|夜|晚)$/.test(period) && h < 12) return h + 12;
    if (/^中午$/.test(period) && h < 11) return h + 12;
    if (/^凌晨$/.test(period) && h === 12) return 0;
    return h;
  }
  function isPM(p) { return /下午|午后|傍晚|晚上|晚间|夜里|夜|晚|中午/.test(p || ''); }

  function findTime(s) {
    var m, re;

    // A. 时间段（24h 冒号）：晚6:30-9:00 / 18:30-21:00
    re = new RegExp(PERIOD_SRC + '?\\s*(\\d{1,2})\\s*[:：]\\s*(\\d{2})\\s*(?:-|–|—|~|～|至|到)\\s*(\\d{1,2})\\s*[:：]\\s*(\\d{2})');
    if ((m = s.match(re))) {
      var p0 = m[1] || '';
      var h1 = applyPeriod(+m[2], p0), mi1 = +m[3], h2 = +m[4], mi2 = +m[5];
      if (isPM(p0) && h2 < 12) h2 += 12;
      if (h2 < h1) h2 += 12;                       // 6:30-9:00 → 18:30-21:00
      if (h1 <= 24 && h2 <= 24) {
        return { h: h1, mi: mi1, endH: h2, endMi: mi2, matched: m[0], conf: 0.94, idx: m.index };
      }
    }

    // B. 单个时刻（冒号）：晚6:30 / 14:00
    re = new RegExp(PERIOD_SRC + '?\\s*(\\d{1,2})\\s*[:：]\\s*(\\d{2})(?!\\d)');
    if ((m = s.match(re))) {
      var hh = applyPeriod(+m[2], m[1] || ''), mm = +m[3];
      if (hh <= 24 && mm <= 59) return { h: hh, mi: mm, matched: m[0], conf: 0.95, idx: m.index };
    }

    // C. 口语：下午三点半 / 晚8点（后面若接"到4点"则凑成时间段）
    re = new RegExp(PERIOD_SRC + '?\\s*(\\d{1,2}|[一二三四五六七八九十]{1,3})\\s*[点时]\\s*(半|一刻|三刻|(\\d{1,2}|[一二三四五六七八九十]{1,3})\\s*分?)?');
    if ((m = s.match(re))) {
      var pp = m[1] || '';
      var h3 = cn2num(m[2]);
      if (isNaN(h3)) return null;
      var mi3 = 0;
      if (m[3] === '半') mi3 = 30;
      else if (m[3] === '一刻') mi3 = 15;
      else if (m[3] === '三刻') mi3 = 45;
      else if (m[3]) { var t3 = cn2num(String(m[3]).replace(/分$/, '')); mi3 = isNaN(t3) ? 0 : t3; }
      h3 = applyPeriod(h3, pp);
      if (h3 >= 24) h3 = h3 % 24;

      var res = { h: h3, mi: mi3, matched: m[0], conf: pp ? 0.93 : 0.75, idx: m.index };

      var tail = s.slice(m.index + m[0].length);
      var rm = tail.match(new RegExp('^\\s*(?:-|–|—|~|～|至|到)\\s*(\\d{1,2}|[一二三四五六七八九十]{1,3})\\s*[点时]\\s*(半|一刻|三刻|(\\d{1,2}|[一二三四五六七八九十]{1,3})\\s*分?)?'));
      if (rm) {
        var h4 = cn2num(rm[1]);
        if (!isNaN(h4)) {
          var mi4 = rm[2] === '半' ? 30 : rm[2] === '一刻' ? 15 : rm[2] === '三刻' ? 45
            : rm[2] ? (cn2num(String(rm[2]).replace(/分$/, '')) || 0) : 0;
          if (isPM(pp) && h4 < 12) h4 += 12;
          if (h4 < h3) h4 += 12;
          res.endH = h4; res.endMi = mi4;
          res.matched = m[0] + rm[0].trim();
        }
      }
      return res;
    }
    return null;
  }

  /* ---------- 地点 / 人物 ---------- */
  var PLACE_SUFFIX = /([\u4e00-\u9fa5A-Za-z0-9()（）·\-]{2,14}?(?:楼|室|厅|馆|教室|会议室|食堂|图书馆|广场|校区|中心|公园|咖啡厅|咖啡店|酒店|门口|楼下|工位|实验室|体育场|球场|报告厅|腾讯会议|飞书|钉钉))/;
  function findLocation(s) {
    var m = s.match(/(?:地点|地址)\s*[:：]?\s*([^\s，,。；;]{2,20})/);
    if (m && !/^(待定|未知|另行通知|暂无|另定)$/.test(m[1].trim())) return { text: m[1].trim(), matched: m[0] };
    m = s.match(/(?:在|于)\s*([\u4e00-\u9fa5A-Za-z0-9()（）·\-]{2,14}?)(?=(?:面试|开会|上课|集合|聚餐|见面|签到|取件|报名|参加|举行|办理|组会|例会|碰头|吃|去|聊|谈|讨论)|[，,。；;\s]|$)/);
    if (m) {
      var lead = s.charAt(m.index);
      var prev = s.charAt(m.index - 1);
      // "关于/对于/由于/至于/属于/鉴于"里的"于"不是地点引导词
      var fakeYu = (lead === '于' && '关由对至属鉴敢实现存'.indexOf(prev) >= 0);
      var notPlace = /的/.test(m[1]) || /(通知|安排|要求|规定|情况|问题|意见|说明|事项|工作|事宜)/.test(m[1]);
      if (!fakeYu && !notPlace && m.index < s.length * 0.8 && !/^(这|那|此|哪)/.test(m[1]) && !/[\d月日号周]/.test(m[1].slice(0, 3))) {
        return { text: m[1].trim(), matched: m[0] };
      }
    }
    m = s.match(PLACE_SUFFIX);
    if (m) {
      // 末尾的"教务办公室 / 学院办公室"是落款单位，不是地点
      var rest = s.slice(m.index + m[0].length).replace(/\s/g, '');
      if (/(办公室|学院|公司|中心|委员会|教务处|学生会|团委|支部)$/.test(m[1]) && rest.length < 20) return null;
    }
    if (m) {
      var t = m[1].trim().replace(/^(?:学院|学校|公司|单位|我们|大家|将对|将会|将|对|把|在|于|去|到|前往)+/, '');
      if (t.length >= 2) return { text: t, matched: t };
    }
    if (/线上|腾讯会议|飞书|钉钉|zoom/i.test(s)) return { text: '线上', matched: (s.match(/线上|腾讯会议|飞书|钉钉|zoom/i) || [''])[0] };
    return null;
  }

  function findAttendees(s) {
    var out = [];
    if (/(全员|全体成员|全体|所有人|大家|各位|全体同学)/.test(s)) out.push('全员');
    var STOP = /施工|开工|动工|竣工|停工|完工|加工|人工|工作|工程|工会|总结|总体|总则|工人|工时/;
    var names = s.match(/[\u4e00-\u9fa5]{1,2}(?:老师|同学|师兄|师姐|师弟|师妹|教授|经理|主任|书记|队长|工|总)/g);
    if (names) names.forEach(function (n) {
      if (STOP.test(n)) return;
      if (/^[一二三四五六七八九十两几\d]+位/.test(n)) return;      // "四位同学"不是人名
      if (out.indexOf(n) < 0) out.push(n);
    });
    if (out.indexOf('全员') >= 0) out = out.filter(function (n) { return n !== '全体同学' && n !== '全体'; });
    var withWho = s.match(/(?:和|跟|与|同)\s*([\u4e00-\u9fa5]{2,4}?)(?=[开集见吃聊谈讨]|$)/);
    if (withWho && out.indexOf(withWho[1]) < 0) out.push(withWho[1]);
    return out;
  }

  /* ---------- 文类 ---------- */
  var RE_CYCLE = /(每周|每星期|每个?周|每天|每日|每月|每逢|隔天|隔周)/;
  var RE_DEADLINE = /(截止|ddl|deadline|之前|以前|前交|前提交|前完成|前把|前发|前给|前要|前需)/i;
  var RE_POINT = /(开会|组会|会议|例会|研讨|聚会|面试|面谈|见面|上课|听课|参加|出席|签到|集合|聚餐|吃饭|取件|体检|报到|约见|碰头|汇报|宣讲|值班)/;
  var RE_PROJECT = /(大作业|作业|论文|报告|方案|项目|答辩|复习|准备|申请|报名|交付|提交|装修|毕设|课程设计|总结)/;
  var RE_EVENT = /(定于|将于|订于|改到|改期|推迟|举行|开展|举办|召开|安排|进行|维修|施工|检查|培训|讲座|活动|值班|体检)/;

  /*  "施工方案"里也有"方案"，所以先看有没有明确的事件引导词：
      有（定于/举行/施工…）→ 这是事件，不是项目；有截止语 → 一定是截止。 */
  function classify(s, hasDate, hasTime, dl, ev) {
    if (RE_CYCLE.test(s)) return 'recurring';
    if (dl) return 'project';
    if (ev && (hasDate || hasTime)) return hasTime ? (RE_POINT.test(s) ? 'point' : 'all_day') : 'all_day';
    if (hasTime && RE_POINT.test(s)) return 'point';
    if (RE_PROJECT.test(s) && !ev) return 'project';
    if (hasDate || hasTime) return 'all_day';
    return 'unknown';
  }

  /* ---------- 标题 ---------- */
  function extractTitle(text, cuts, fallback) {
    var s = normalize(text);
    var head = s.trim().match(/^[【\[]([^】\]]{2,24})[】\]]/);
    if (head && (/(通知|公告|通告|安排|提醒|须知|说明|邀请|会议|活动)/.test(head[1]) || s.length > 60)) {
      return head[1].trim();
    }
    cuts.forEach(function (c) { if (c) s = s.split(c).join(' '); });
    s = s.replace(/[（(]\s*(?:本|这|下)?\s*(?:周|星期|礼拜)[一二三四五六日天]\s*[）)]/g, ' ')
      .replace(/^[\s\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\uFE0F\u{1F000}-\u{1F2FF}]+/u, '')
      .replace(/^[^|｜]{1,10}[|｜]\s*/, '')
      .replace(/[【】\[\]（）()「」《》“”"]/g, ' ')
      .replace(/^每\s*/, '')
      .split(/[，,。;；\n：:]/)[0]
      .replace(/^(提醒|记得|别忘了|通知|重要|注意|麻烦|请)\s*[:：,，]?\s*/, '')
      .replace(/^(截止|报名|时间|地点|主题|对象)\s*[:：,，]?\s*/, '')
      .replace(/\s+/g, ' ')
      .replace(/^[，,。.、;；:：!！?？~～\s]+|[，,。.、;；:：!！?？~～\s]+$/g, '')
      .replace(/^(要|会|我们|大家|都|将|就|再|还|先|记得)\s*/, '')
      .trim();
    if (s.length < 2) s = fallback;
    return s.slice(0, 24);
  }

  var KIND_LABEL = { point: '点事件', project: '项目/跟进', recurring: '周期事件', all_day: '全天事件', unknown: '待确认' };
  var FALLBACK_TITLE = { point: '待定会议', project: '待定任务', recurring: '周期安排', all_day: '待定日程', unknown: '未命名事件' };

  /* ---------- 主解析 ---------- */
  function parse(rawText, anchorISO) {
    var now = civil(anchorISO);
    var s = normalize(rawText);
    if (!s.trim()) return null;

    var cands = scanDates(s, now);
    var evs = cands.filter(function (c) { return c.role === 'event'; });
    var dls = cands.filter(function (c) { return c.role === 'deadline'; });
    var pubs = cands.filter(function (c) { return c.role === 'publish'; });

    var dlMark = RE_DEADLINE.test(s) || dls.length > 0;
    var evMark = RE_EVENT.test(s);

    // 有截止候选就取截止那天；否则取第一个"事件时间"；落款/发布日期直接排除
    var D = dls.length ? dls[0] : (evs[0] || null);
    var T = findTime(s);
    //  时刻要跟着"最近的那个日期"走：一句话里既有事件时间又有截止时间时，
    //  "上午9点"属于 12/5，不能贴到 12/1 的截止上
    if (T && D) {
      var near = null, best = 1e9;
      cands.forEach(function (c) {
        var dist = (T.idx < c.start) ? (c.start - T.idx) : (T.idx > c.end ? T.idx - c.end : 0);
        if (dist < best) { best = dist; near = c; }
      });
      if (near && near !== D) T = null;
    }
    var loc = findLocation(s);
    var people = findAttendees(s);

    var start = null, end = null, deadline = null, allDayDate = null, conf = 0;
    if (D && T) {
      start = civilToISO(mk(D.y, D.m, D.d, T.h, T.mi));
      if (T.endH != null) end = civilToISO(mk(D.y, D.m, D.d, T.endH, T.endMi));
      conf = 0.95;
      if (dlMark) { deadline = start; start = null; end = null; conf = 0.9; }
    } else if (D) {
      allDayDate = civilToISO(mk(D.y, D.m, D.d, 0, 0));
      if (dlMark) {
        var dbase = D.pull ? addDays(mk(D.y, D.m, D.d, 0, 0), -1) : mk(D.y, D.m, D.d, 0, 0);
        deadline = civilToISO(mk(dbase.getUTCFullYear(), dbase.getUTCMonth() + 1, dbase.getUTCDate(), 23, 59));
        conf = D.pull ? 0.82 : 0.8;
      }
      else conf = 0.78;
    } else if (T) {
      var today0 = startOfDay(now);
      var cand = mk(now.getUTCFullYear(), now.getUTCMonth() + 1, now.getUTCDate(), T.h, T.mi);
      if (cand.getTime() <= now.getTime() + 5 * 60000) cand = addDays(cand, 1);   // 已过 → 顺延到明天
      start = civilToISO(cand);
      if (T.endH != null) end = civilToISO(mk(cand.getUTCFullYear(), cand.getUTCMonth() + 1, cand.getUTCDate(), T.endH, T.endMi));
      conf = 0.6;
    }

    var kind = classify(s, !!D, !!T, dlMark, evMark);
    if (kind === 'project' && !deadline) {
      if (start) deadline = start;
      else if (allDayDate) { deadline = civilToISO(mk(D.y, D.m, D.d, 23, 59)); allDayDate = null; conf = Math.max(conf, 0.78); }
    }
    if (kind === 'point' && !start && allDayDate) { /* 有日期无时刻的会议 → 仍归 point 但仅日期 */ }

    // 其它时间点：给确认卡当"还能换成这个"的备选
    var alts = cands.filter(function (c) { return c !== D && c.role !== 'publish' && c.role !== 'window'; })
      .map(function (c) {
        return { date: civilToISO(mk(c.y, c.m, c.d, 0, 0)), label: c.m + '/' + c.d, role: c.role, matched: c.matched };
      });
    var ignored = pubs.map(function (c) { return { label: c.y + '/' + c.m + '/' + c.d, matched: c.matched }; });

    var cuts = [];
    if (dlMark && D) cuts.push(D.matched + '之前', D.matched + '以前', D.matched + '前');
    cuts.push(D && D.matched, T && T.matched, loc && loc.matched);
    cands.forEach(function (c) { if (c !== D) cuts.push(c.matched); });
    var title = extractTitle(s, cuts, '');
    // "组会定在11月19日…进行" 切开后会剩下残句，改用事件名词
    var noun = (s.match(/([\u4e00-\u9fa5]{2,10}?)(组会|会议|例会|答辩|面试|培训|讲座|活动|聚餐|体检|汇报会)/) || [])[0];
    if (noun && /(定在|定于|将于|将在)/.test(s)) {
      noun = noun.replace(/^(.*?第[一二三四五六七八九十\d]+次)?/, '').replace(/^[的了在和与及]/, '');
      if (noun.length >= 2) title = noun;
    }
    if (people.indexOf('全员') >= 0) title = title.replace(/全员|全体成員|全体成员|全体|大家/g, ' ');
    if (loc) title = title.split(loc.text).join(' ');
    title = title.replace(/\s+/g, ' ').replace(/^[，,。.、;；:：\s]+|[，,。\s]+$/g, '').trim();
    if (title.length < 2) title = FALLBACK_TITLE[kind];

    var need = [];
    if (!start && !deadline && !allDayDate) need.push('时间');
    if (!loc) need.push('地点');
    if (kind === 'project' && !deadline) need.push('截止时间');

    return {
      raw: rawText,
      title: title,
      kind: kind,
      start: start,
      end: end,
      deadline: deadline,
      allDayDate: allDayDate,
      location: loc ? loc.text : null,
      attendees: people,
      notes: '',
      confidence: { time: conf, deadline: dlMark ? 0.9 : 0, kind: kind === 'unknown' ? 0.2 : 0.85 },
      need_clarify: need,
      matched: { date: D && D.matched, time: T && T.matched, place: loc && loc.matched, cycle: (s.match(RE_CYCLE) || [''])[0] },
      alternatives: alts,
      ignoredDates: ignored,
      anchorISO: anchorISO
    };
  }

  /* 命中判定：没有时间也没有地点，就不打扰用户 */
  function shouldPrompt(d) {
    if (!d) return false;
    if (d.kind === 'unknown') return false;
    if (d.start || d.deadline) return true;                    // 有明确时刻/截止 → 一定是事件
    if (d.location) return true;                                // 有地点 → 值得问一句
    if (d.allDayDate && /(会|课|面试|见|餐|取|交|报|活动|讲座|班|约|聚|体检|值班)/.test(d.raw)) return true;
    return false;                                               // 只有"今天"两个字 → 不打扰
  }

  /* ---------- 敏感内容过滤 ---------- */
  function isSensitive(text) {
    var s = String(text || '');
    if (s.length < 3 || s.length > 1500) return true;                    // 过长多为文章，过短无意义
    if (/(password|passwd|密码|验证码|校验码|动态码|密钥|secret|api[_\-\s]?key|access[_\-\s]?token|助记词|私钥|身份证)/i.test(s)) return true;
    if (/-----BEGIN [A-Z ]+-----/.test(s)) return true;
    if (/\b(?:\d[ \-]?){15,19}\b/.test(s)) return true;                  // 卡号
    if (/(?:\b[A-Za-z0-9_\-]{24,}\b)/.test(s) && /[A-Za-z]/.test(s) && /\d/.test(s) && s.length < 90) return true;
    return false;
  }

  /* ---------- 指纹 ---------- */
  function fingerprint(text) {
    var s = normalize(text).trim().replace(/\s+/g, ' ');
    var h1 = 0x811c9dc5, h2 = 0x01000193;
    for (var i = 0; i < s.length; i++) {
      h1 ^= s.charCodeAt(i); h1 = (h1 * 0x01000193) >>> 0;
      h2 = (h2 + s.charCodeAt(i) * (i + 7)) >>> 0;
    }
    return 'text:' + h1.toString(16) + h2.toString(16) + ':' + s.length;
  }

  /* ---------- 提醒策略 L0 ---------- */
  var DEFAULT_SETTINGS = {
    tz: TZ_STR,
    quiet: '23:00-08:00',
    work: '09:00-22:00',
    autoRead: true,
    cloud: false,
    endpoint: '',
    apikey: '',
    notifyOn: false,
    suppressMin: 30,
    ignoreHours: 6,
    travelMin: 15
  };

  function hm(str) { var p = String(str).split(':'); return (+p[0]) * 60 + (+p[1] || 0); }

  function inQuiet(c) {
    var mm = c.getUTCHours() * 60 + c.getUTCMinutes();
    var q0 = hm(DEFAULT_SETTINGS.quiet.split('-')[0]), q1 = hm(DEFAULT_SETTINGS.quiet.split('-')[1]);
    if (q0 <= q1) return mm >= q0 && mm < q1;
    return mm >= q0 || mm < q1;
  }
  function quietEnd(c) {
    var d = mk(c.getUTCFullYear(), c.getUTCMonth() + 1, c.getUTCDate(), 8, 0);
    if (mk(c.getUTCFullYear(), c.getUTCMonth() + 1, c.getUTCDate(), 8, 0) <= c) d = addDays(d, 1);
    return d;
  }

  function policyFor(draft) {
    var k = draft.kind;
    if (k === 'point') return { template: 'meeting', offset_min: 30, travel_buffer_min: 0, auto_adjust: true, nudge_style: 'gentle' };
    if (k === 'project') return { template: 'project', offset_min: 0, cadence_days: 3, auto_adjust: true, nudge_style: 'gentle' };
    if (k === 'all_day') return { template: 'allday', offset_min: 0, auto_adjust: false, nudge_style: 'gentle' };
    if (k === 'recurring') return { template: 'recurring', offset_min: 15, auto_adjust: false, nudge_style: 'gentle' };
    return { template: 'none', offset_min: 0, auto_adjust: false, nudge_style: 'gentle' };
  }

  function projectStep(daysLeft) {
    if (daysLeft > 14) return 3;
    if (daysLeft > 7) return 2;
    if (daysLeft > 3) return 1;
    return 1; // ≤3 天：每天两次，另有晚场
  }

  function computeSchedule(ev, settings, nowISO) {
    settings = settings || DEFAULT_SETTINGS;
    if (ev.policy && ev.policy.template === 'none') return [];   // 用户选了"不提醒"，就一条都不排
    var now = civil(nowISO);
    var out = [];
    function push(d, reason, channel) {
      if (!d) return;
      if (inQuiet(d)) d = quietEnd(d);
      if (d.getTime() <= now.getTime()) return;
      out.push({ fire_at: civilToISO(d), state: 'pending', reason: reason, channel: channel || ['desktop'] });
    }

    if (ev.kind === 'point' && ev.start) {
      var s = civil(ev.start);
      var off = (ev.policy && ev.policy.offset_min) || 0;
      var travel = ev.location ? ((ev.policy && ev.policy.travel_buffer_min) || 0) : 0;
      if (travel > 0) push(new Date(s.getTime() - (off + travel) * 60000), '该出发了（含 ' + travel + ' 分钟通勤）');
      else push(new Date(s.getTime() - off * 60000), 'T-' + off + 'm');
    } else if (ev.kind === 'all_day') {
      var base = civil(ev.allDayDate || ev.start);
      push(new Date(base.getTime() - 4 * 3600000), '前一晚 20:00');
      push(new Date(base.getTime() + 8 * 3600000), '当天 08:00');
    } else if (ev.kind === 'project') {
      var dl = ev.deadline ? civil(ev.deadline) : (ev.start ? civil(ev.start) : null);
      var created = civil(ev.created_at);
      if (dl) {
        // 写不完的事：提前 3 天开始，每天 20:00 一次；最后 6 小时再补一刀
        var daysBefore;
        if (ev.policy && ev.policy.window_days) {
          daysBefore = [];
          for (var wd = ev.policy.window_days; wd >= 1; wd--) daysBefore.push(wd);
        } else if (ev.policy && ev.policy.only_last3) {
          daysBefore = [1];
        } else {
          daysBefore = [3, 2, 1];
        }
        daysBefore.forEach(function (d) {
          var x = addDays(mk(dl.getUTCFullYear(), dl.getUTCMonth() + 1, dl.getUTCDate(), 20, 0), -d);
          push(x, '距截止 ' + d + ' 天');
        });
        push(new Date(dl.getTime() - 6 * 3600000), '截止前 6 小时');
        // 离得还远就先每周看一眼，别一上来就天天地催
        var span = (dl.getTime() - created.getTime()) / 86400000;
        if (span > 9) {
          for (var k = 1; k * 7 <= span - 3 && k <= 12; k++) {
            var w = addDays(created, k * 7);
            w = mk(w.getUTCFullYear(), w.getUTCMonth() + 1, w.getUTCDate(), 20, 0);
            push(w, '每周看一眼');
          }
        }
      } else {
        for (var i = 1; i <= 2; i++) push(addDays(created, i * 7), '无截止，每周收敛一次');
      }
    } else if (ev.kind === 'recurring' && ev.start) {
      var rs = civil(ev.start);
      push(new Date(rs.getTime() - ((ev.policy && ev.policy.offset_min) || 15) * 60000), '周期提醒');
    }
    out.sort(function (a, b) { return a.fire_at.localeCompare(b.fire_at); });
    return out.slice(0, 20);   // 滚动续排，别一次排满
  }

  function nextFireOf(ev) {
    var pend = (ev.schedule || []).filter(function (s) { return s.state === 'pending'; });
    if (!pend.length) return null;
    pend.sort(function (a, b) { return a.fire_at.localeCompare(b.fire_at); });
    return pend[0].fire_at;
  }

  /* ---------- 展示辅助 ---------- */
  function fmtDateTime(iso, withYear) {
    if (!iso) return '';
    var c = civil(iso);
    var w = WEEK_NAME[(c.getUTCDay() + 6) % 7];
    var y = c.getUTCFullYear() + '年';
    return (withYear ? y : '') + (c.getUTCMonth() + 1) + '/' + c.getUTCDate() + ' ' + w +
      ' ' + pad(c.getUTCHours()) + ':' + pad(c.getUTCMinutes());
  }
  function fmtShort(iso) {
    if (!iso) return '';
    var c = civil(iso);
    return (c.getUTCMonth() + 1) + '/' + c.getUTCDate() + ' ' + pad(c.getUTCHours()) + ':' + pad(c.getUTCMinutes());
  }
  function fmtClock(iso) { var c = civil(iso); return pad(c.getUTCHours()) + ':' + pad(c.getUTCMinutes()); }
  function dayLabel(iso, nowISO) {
    var now = civil(nowISO);
    var t0 = startOfDay(now).getTime();
    var d0 = startOfDay(civil(iso)).getTime();
    var diff = Math.round((d0 - t0) / 86400000);
    if (diff === 0) return '今天';
    if (diff === 1) return '明天';
    if (diff === 2) return '后天';
    if (diff === -1) return '昨天';
    if (diff < 0) return Math.abs(diff) + ' 天前';
    if (diff < 7) return diff + ' 天后';
    return fmtDateTime(iso);
  }

  /* ---------- 导出 ics ---------- */
  function toICS(events) {
    var lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//shike//CN', 'CALSCALE:GREGORIAN'];
    events.forEach(function (e) {
      var t = e.start || e.deadline || e.allDayDate;
      if (!t) return;
      var c = civil(t);
      var dt = c.getUTCFullYear() + pad(c.getUTCMonth() + 1) + pad(c.getUTCDate()) + 'T' + pad(c.getUTCHours()) + pad(c.getUTCMinutes()) + '00';
      var endC = e.end ? civil(e.end) : new Date(c.getTime() + 3600000);
      var dt2 = endC.getUTCFullYear() + pad(endC.getUTCMonth() + 1) + pad(endC.getUTCDate()) + 'T' + pad(endC.getUTCHours()) + pad(endC.getUTCMinutes()) + '00';
      lines.push('BEGIN:VEVENT', 'UID:' + e.id + '@shike', 'DTSTART;TZID=Asia/Shanghai:' + dt,
        'DTEND;TZID=Asia/Shanghai:' + dt2,
        'SUMMARY:' + String(e.title || '').replace(/[\n,;]/g, ' '),
        'DESCRIPTION:' + String((e.source && e.source.raw_text) || '').replace(/[\n,;]/g, ' ') + '\\n— 拾刻',
        'END:VEVENT');
    });
    lines.push('END:VCALENDAR');
    return lines.join('\r\n');
  }

  return {
    TZ_STR: TZ_STR,
    normalize: normalize, cn2num: cn2num, civil: civil, mk: mk, civilToISO: civilToISO,
    addDays: addDays, startOfDay: startOfDay, dayKey: dayKey, pad: pad,
    findDate: findDate, scanDates: scanDates, findTime: findTime, findLocation: findLocation, findAttendees: findAttendees,
    parse: parse, shouldPrompt: shouldPrompt, classify: classify, extractTitle: extractTitle,
    isSensitive: isSensitive, fingerprint: fingerprint,
    DEFAULT_SETTINGS: DEFAULT_SETTINGS, policyFor: policyFor, computeSchedule: computeSchedule,
    nextFireOf: nextFireOf, projectStep: projectStep,
    fmtDateTime: fmtDateTime, fmtShort: fmtShort, fmtClock: fmtClock, dayLabel: dayLabel,
    toICS: toICS, WEEK_NAME: WEEK_NAME, KIND_LABEL: KIND_LABEL
  };
});
