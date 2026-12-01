/* 拾刻 app.js —— 采集 / 时间轴 / 提醒 / 邮件 / 梗图；判定逻辑都在 core.js */
(function () {
  'use strict';
  var C = window.ShikeCore;
  var LS = 'shike.v1';
  var $ = function (id) { return document.getElementById(id); };
  var qs = new URLSearchParams(location.search);
  if (qs.get('shot') === '1') document.documentElement.classList.add('no-anim');

  /* 想让它永远不再问发信服务：把 EmailJS 的三个值填在这里，任何人都直接能用 */
  var DEFAULT_MAILER = { service: '', template: '', publicKey: '' };
  /* 想让它默认走 163 网关，就填 'http://127.0.0.1:5433/send' */
  var DEFAULT_BRIDGE = '';

  var MEMES = [
    { id: '01', t: '作业搞定了吗？', s: '新建文件夹阶段？' },
    { id: '02', t: '在干啥呀', s: '又双叒叕在摸鱼' },
    { id: '03', t: '组会还有 30 分钟', s: '你的 PPT 打开了吗' },
    { id: '04', t: 'DDL 就剩 3 天', s: '人呢？' },
    { id: '05', t: '已完成', s: '这波很稳' },
    { id: '06', t: '已取消', s: '好，这事翻篇了' }
  ];
  var KIND_LABEL = C.KIND_LABEL;

  var FORCE_NOW = qs.get('now') || null;
  function isoNow() { return FORCE_NOW || C.civilToISO(C.civil(new Date().toISOString())); }
  function nowMs() { return new Date(isoNow()).getTime(); }
  function whenOf(ev) { return ev.start || ev.deadline || null; }
  function realOf(iso) { return new Date(iso).getTime(); }
  function civilReal(d) { return d.getTime() - 480 * 60000; }   // civil（UTC 字段=墙钟）→ 真实时间戳

  var state = { events: [], settings: null, suppressed: {}, missed: 0, mailLog: [], pendingMail: 0 };

  /* ---------------- 存取 ---------------- */
  function load() {
    try { var raw = localStorage.getItem(LS); if (raw) Object.assign(state, JSON.parse(raw)); } catch (e) { }
    state.events = state.events || [];
    state.suppressed = state.suppressed || {};
    state.mailLog = state.mailLog || [];
    state.settings = Object.assign({
      autoRead: true, quiet: '23:00-08:00', work: '09:00-22:00', travelMin: 15,
      suppressMin: 30, ignoreHours: 6, notifyOn: false,
      email: '', mailer: { service: '', template: '', publicKey: '' },
      bridgeUrl: DEFAULT_BRIDGE,
      memeOn: true, memePick: '01', memes: [], imageKey: '', onboarded: false, welcomeTo: ''
    }, C.DEFAULT_SETTINGS, state.settings || {});
    if (!state.settings.mailer) state.settings.mailer = { service: '', template: '', publicKey: '' };
    if (DEFAULT_MAILER.service && !state.settings.mailer.service) state.settings.mailer = Object.assign({}, DEFAULT_MAILER);
  }
  function save() {
    try {
      localStorage.setItem(LS, JSON.stringify({
        events: state.events, settings: state.settings, suppressed: state.suppressed,
        missed: state.missed, mailLog: state.mailLog.slice(-20), pendingMail: state.pendingMail
      }));
    } catch (e) { }
  }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function status(msg, hit) {
    var el = $('status'); el.textContent = msg;
    el.className = 'status' + (hit ? ' hit' : '');
  }
  function toast(title, sub) {
    var w = $('toasts'); var d = document.createElement('div');
    d.className = 'toast';
    d.innerHTML = '<b>' + esc(title) + '</b>' + (sub ? '<small>' + esc(sub) + '</small>' : '');
    w.appendChild(d);
    setTimeout(function () { d.style.transition = 'opacity .3s'; d.style.opacity = '0'; }, 4200);
    setTimeout(function () { d.remove(); }, 4600);
  }
  function relDay(iso) { var l = C.dayLabel(iso, isoNow()); return l.length > 5 ? '' : l; }
  function dayHead(iso) {
    var c = C.civil(iso);
    var lbl = C.dayLabel(iso, isoNow());
    if (lbl.length > 5) lbl = (c.getUTCMonth() + 1) + '/' + c.getUTCDate();
    return { lbl: lbl, wd: '周' + '日一二三四五六'.charAt(c.getUTCDay()) };
  }

  /* ---------------- 采集 ---------------- */
  function suppress(fp, min) { state.suppressed[fp] = nowMs() + min * 60000; save(); }
  function isSuppressed(fp) {
    var t = state.suppressed[fp];
    if (!t) return false;
    if (t < nowMs()) { delete state.suppressed[fp]; return false; }
    return true;
  }
  function handleIncoming(text, from, opts) {
    opts = opts || {};
    if (!text || !text.trim()) { if (!opts.silent) status('剪贴板是空的，先复制一段文字'); return; }
    if (C.isSensitive(text)) { status('这段含密码/验证码一类信息，已跳过，不进日志'); return; }
    var fp = C.fingerprint(text);
    if (isSuppressed(fp)) { if (!opts.silent) status('这段刚处理过，先不重复打扰'); return; }
    var draft = C.parse(text, isoNow());
    if (!C.shouldPrompt(draft)) { if (!opts.silent) status('这段没看出时间或地点，就不打扰了'); return; }
    status('识别到 1 条，等你确认', true);
    openConfirm(draft, from, fp);
  }
  function readClipboard() {
    if (!navigator.clipboard || !navigator.clipboard.readText) {
      status('这个环境不给读剪贴板，用手动粘贴'); openSheet('pasteSheet'); return;
    }
    navigator.clipboard.readText().then(function (t) { handleIncoming(t, '剪贴板'); })
      .catch(function () { status('读不到剪贴板（可能没授权），用手动粘贴'); openSheet('pasteSheet'); });
  }

  /* ---------------- 面板 ---------------- */
  function openSheet(id) { $('mask').classList.add('on'); $(id).classList.add('on'); }
  function closeSheets() {
    $('mask').classList.remove('on');
    ['confirmSheet', 'detailSheet', 'pasteSheet', 'onboardSheet', 'mailSheet'].forEach(function (i) {
      var el = $(i); if (el) el.classList.remove('on');
    });
  }

  var current = { draft: null, fp: null, app: '微信', policy: null };
  var POLICY_SET = {
    point: [
      { label: '提前 15 分钟', p: { template: 'meeting', offset_min: 15 } },
      { label: '提前 30 分钟', p: { template: 'meeting', offset_min: 30 }, def: true },
      { label: '提前 1 小时', p: { template: 'meeting', offset_min: 60 } },
      { label: '提前 2 小时', p: { template: 'meeting', offset_min: 120 } },
      { label: '提前半天', p: { template: 'meeting', offset_min: 720 } },
      { label: '提前 1 天', p: { template: 'meeting', offset_min: 1440 } },
      { label: '提前 2 天', p: { template: 'meeting', offset_min: 2880 } },
      { label: '自定义…', p: { template: 'meeting', offset_min: 180, custom: true } },
      { label: '不提醒', p: { template: 'none', offset_min: 0 } }
    ],
    project: [
      { label: '提前 3/2/1 天各一次', p: { template: 'project' }, def: true },
      { label: '最后一周每天', p: { template: 'project', window_days: 7 } },
      { label: '只在最后 3 天', p: { template: 'project', only_last3: true } },
      { label: '不提醒', p: { template: 'none' } }
    ],
    all_day: [
      { label: '前一晚 + 当天早上', p: { template: 'allday' } },
      { label: '不提醒', p: { template: 'none' } }
    ],
    recurring: [
      { label: '提前 15 分钟', p: { template: 'recurring', offset_min: 15 }, def: true },
      { label: '提前 1 小时', p: { template: 'recurring', offset_min: 60 } },
      { label: '提前 1 天', p: { template: 'recurring', offset_min: 1440 } },
      { label: '不提醒', p: { template: 'none' } }
    ],
    unknown: [{ label: '不提醒，先记下', p: { template: 'none' } }]
  };

  function openConfirm(d, from, fp) {
    current = { draft: d, fp: fp || C.fingerprint(d.raw), app: from || '微信', policy: null };
    var kind = d.kind;
    var defOpt = (POLICY_SET[kind] || []).filter(function (o) { return o.def; })[0] || POLICY_SET[kind][0];
    current.policy = JSON.parse(JSON.stringify(defOpt.p));
    current.policy.travel_buffer_min = d.location ? state.settings.travelMin : 0;

    $('cTitle').textContent = kind === 'project' ? '检测到一条可能需要跟进的事' : '检测到一条可能的事件';
    $('cSrc').textContent = '来自 ' + current.app + ' · 刚刚 · ' + (KIND_LABEL[kind] || '');
    $('cEvent').value = d.title || '';
    $('cWhere').value = d.location || '';
    $('cWho').value = (d.attendees || []).join('、');

    var t = d.start || d.deadline || d.allDayDate || isoNow();
    $('cWhen').value = String(t).slice(0, 16);
    $('cWhenLabel').textContent = kind === 'project' ? '截止时间' : (kind === 'all_day' ? '日期（全天事件）' : '时间');
    $('cEndField').classList.toggle('hidden', !d.end);
    $('cEnd').value = d.end ? String(d.end).slice(0, 16) : '';

    var hint = $('cHint');
    if (d.confidence.time < 0.7) {
      hint.textContent = '时间不太确定（置信度 ' + Math.round(d.confidence.time * 100) + '%），建议先确认再存';
      hint.classList.remove('hidden');
    } else hint.classList.add('hidden');

    var marks = [d.matched.date, d.matched.time, d.matched.place].filter(Boolean);
    var out = esc(d.raw);
    marks.forEach(function (m) { if (m) { var e = esc(m); out = out.split(e).join('<mark>' + e + '</mark>'); } });
    $('cRaw').innerHTML = '「' + out + '」';

    var alts = d.alternatives || [], ign = d.ignoredDates || [];
    $('cMulti').classList.toggle('hidden', !alts.length && !ign.length);
    $('cAltTitle').classList.toggle('hidden', !alts.length);
    var altBox = $('cAlts'); altBox.innerHTML = '';
    alts.forEach(function (a) {
      var b = document.createElement('button');
      b.className = 'chip';
      b.textContent = a.label + (a.role === 'deadline' ? ' 截止' : ' 事件');
      b.onclick = function () {
        $('cWhen').value = String(a.date).slice(0, 16);
        Array.prototype.forEach.call(altBox.children, function (c) { c.classList.remove('on'); });
        b.classList.add('on');
      };
      altBox.appendChild(b);
    });
    $('cIgnored').textContent = ign.length ? '已忽略落款/发布日期：' + ign.map(function (x) { return x.label; }).join('、') : '';

    renderPolicyChips(kind);
    openSheet('confirmSheet');
  }
  function renderPolicyChips(kind) {
    var box = $('cPolicy'); box.innerHTML = '';
    var defOpt = (POLICY_SET[kind] || []).filter(function (o) { return o.def; })[0];
    (POLICY_SET[kind] || POLICY_SET.unknown).forEach(function (opt) {
      var b = document.createElement('button');
      b.className = 'chip' + (opt === defOpt || (!defOpt && opt === POLICY_SET[kind][0]) ? ' on' : '');
      b.textContent = opt.label;
      b.onclick = function () {
        current.policy = JSON.parse(JSON.stringify(opt.p));
        current.policy.travel_buffer_min = current.draft.location ? state.settings.travelMin : 0;
        Array.prototype.forEach.call(box.children, function (c) { c.classList.remove('on'); });
        b.classList.add('on');
        $('cCustomField').classList.toggle('hidden', !opt.p.custom);
        if (opt.p.custom) { $('cCustomH').value = (+opt.p.offset_min / 60) || 3; $('cCustomH').focus(); }
      };
      box.appendChild(b);
    });
    $('cCustomField').classList.add('hidden');
  }
  function commitConfirmed() {
    var d = current.draft, kind = d.kind;
    var title = ($('cEvent').value || '').trim() || d.title || '未命名事件';
    var whenIso = $('cWhen').value ? $('cWhen').value + ':00+08:00' : null;
    var endIso = (!$('cEndField').classList.contains('hidden') && $('cEnd').value) ? $('cEnd').value + ':00+08:00' : null;
    var where = ($('cWhere').value || '').trim() || null;
    var who = ($('cWho').value || '').trim();

    var ev = {
      id: 'evt_' + nowMs().toString(36) + Math.random().toString(36).slice(2, 5),
      kind: kind, status: 'active', title: title,
      start: null, end: endIso, deadline: null, all_day: kind === 'all_day',
      location: where,
      attendees: who ? who.split(/[，,、\s]+/).filter(Boolean) : [],
      timezone: 'Asia/Shanghai',
      confidence: d.confidence, policy: current.policy,
      schedule: [], next_fire_at: null,
      progress: { percent: 0, reports: [], last_report: null, stalled_count: 0 },
      audit: [{ at: isoNow(), change: 'initial', detail: '用户确认加入，采用 ' + current.policy.template + ' 模板' }],
      source: { raw_text: d.raw, app: current.app, copied_at: d.anchorISO || isoNow(), fingerprint: current.fp },
      created_at: isoNow(), confirmed_by_user: true
    };
    if (kind === 'project') { ev.deadline = whenIso; ev.start = d.start; }
    else ev.start = whenIso;

    ev.schedule = C.computeSchedule(ev, state.settings, isoNow());
    ev.next_fire_at = C.nextFireOf(ev);
    state.events.push(ev);
    save(); closeSheets(); renderAll();
    status('已加入时间轴：' + title, true);
    toast('已加入时间轴', title + (ev.schedule.length ? ' · 下次提醒 ' + C.fmtShort(ev.schedule[0].fire_at) : ' · 不提醒'));
  }

  /* ---------------- 时间轴（真正的轴） ---------------- */
  /* 轴：范围跟着事件走，默认压缩到一屏；可拖、可放大 */
  var axisZoom = 1;

  function renderAxis(keepAnchor) {
    var wrap = $('axisWrap'), track = $('axisTrack'), sc = $('axisScroll');
    var list = state.events.filter(function (e) {
      return e.status !== 'done' && e.status !== 'cancelled' && whenOf(e);
    }).sort(function (a, b) { return whenOf(a).localeCompare(whenOf(b)); });

    if (!list.length) { wrap.classList.add('hidden'); return; }
    wrap.classList.remove('hidden');

    var containerW = sc.clientWidth || 430;
    var first = realOf(whenOf(list[0])), last = realOf(whenOf(list[list.length - 1]));
    var span0 = Math.max(last - first, 2 * 3600e3);
    var pad = Math.min(Math.max(span0 * 0.06, 20 * 60000), 12 * 3600e3);
    var t0 = first - pad, t1 = last + pad;
    var span = t1 - t0;

    var width = Math.round(containerW * axisZoom);
    var PAD = Math.max(50, Math.min(60, width * 0.1));
    var innerW = width - PAD * 2;
    function xOf(t) { return PAD + (t - t0) / span * innerW; }

    // 每个节点各自判断挤不挤：只看它和左右邻居的距离
    var xs = list.map(function (ev) { return xOf(realOf(whenOf(ev))); });
    var lvls = xs.map(function (x, i) {
      var d = Math.min(i > 0 ? x - xs[i - 1] : 9999, i < xs.length - 1 ? xs[i + 1] - x : 9999);
      return d < 44 ? 'tiny' : (d < 78 ? 'compact' : '');
    });

    // 放大时以视口中心为锚，别让内容跳走
    var anchorT = null;
    if (keepAnchor && axisZoom > 1 && sc.clientWidth) {
      var centerX = sc.scrollLeft + sc.clientWidth / 2;
      anchorT = t0 + (centerX - PAD) / innerW * span;
    }

    var html = '<div class="axis-line"></div>';

    // 每天 0 点一条参考线
    var day = C.civil(new Date(t0).toISOString());
    day = C.mk(day.getUTCFullYear(), day.getUTCMonth() + 1, day.getUTCDate());
    var guard = 0, lastLabelX = -999;
    while (civilReal(day) < t1 && guard++ < 120) {
      var rt = civilReal(day);
      if (rt > t0) {
        var gx = xOf(rt);
        var showLabel = (gx - lastLabelX) > 54;
        html += '<div class="grid-line" style="left:' + gx.toFixed(1) + 'px;opacity:' + (showLabel ? 1 : .4) + '"></div>';
        if (showLabel) {
          lastLabelX = gx;
          html += '<div class="grid-label" style="left:' + gx.toFixed(1) + 'px">' +
            (day.getUTCMonth() + 1) + '/' + day.getUTCDate() + '</div>';
        }
      }
      day = C.addDays(day, 1);
    }

    var now = nowMs();
    if (now >= t0 && now <= t1) {
      html += '<div class="nowline" style="left:' + xOf(now).toFixed(1) + 'px"><b>现在</b></div>';
    }

    var lastX = { up: -9999, down: -9999 };
    list.forEach(function (ev, i) {
      var x = xs[i];
      // 上/下自动避让：同侧离上一张不到 92px 就换一边，换不了再选更空的那侧
      var dUp = x - lastX.up, dDown = x - lastX.down;
      var up = dUp >= 92 ? true : (dDown >= 92 ? false : (dUp >= dDown));
      lastX[up ? 'up' : 'down'] = x;
      var label = ev.kind === 'project' ? '截止' : (ev.all_day ? '全天' : C.fmtClock(whenOf(ev)));
      html += '<div class="node ' + (up ? 'up' : 'down') + (lvls[i] ? ' ' + lvls[i] : '') + '" data-id="' + ev.id + '" style="left:' + x.toFixed(1) + 'px">' +
        '<div class="ncard"><b>' + esc(label) + '</b><span>' + esc(ev.title) + '</span></div></div>' +
        '<div class="dot' + (ev.kind === 'project' ? ' p' : '') + '" style="left:' + x.toFixed(1) + 'px"></div>';
    });

    track.className = 'axis-track';
    track.style.width = width + 'px';
    track.innerHTML = html;

    var c0 = C.civil(new Date(t0).toISOString()), c1 = C.civil(new Date(t1).toISOString());
    $('axisRange').textContent = (c0.getUTCMonth() + 1) + '/' + c0.getUTCDate() + ' – ' + (c1.getUTCMonth() + 1) + '/' + c1.getUTCDate() +
      ' · ' + list.length + ' 个节点' + (axisZoom > 1 ? ' · ' + axisZoom.toFixed(1) + '×' : '');

    Array.prototype.forEach.call(track.querySelectorAll('.node'), function (n) {
      n.onclick = function () { if (dragState.moved) return; openDetail(n.getAttribute('data-id')); };
    });

    if (anchorT != null) sc.scrollLeft = Math.max(0, xOf(anchorT) - sc.clientWidth / 2);
  }

  /* 拖动平移（鼠标；触屏走原生滚动） */
  var dragState = { on: false, x: 0, left: 0, moved: false };

  function bindAxisDrag() {
    var sc = $('axisScroll');
    sc.addEventListener('pointerdown', function (e) {
      if (e.pointerType !== 'mouse') return;
      dragState = { on: true, x: e.clientX, left: sc.scrollLeft, moved: false };
      sc.classList.add('grabbing');
    });
    window.addEventListener('pointermove', function (e) {
      if (!dragState.on) return;
      var dx = e.clientX - dragState.x;
      if (Math.abs(dx) > 5) dragState.moved = true;
      sc.scrollLeft = dragState.left - dx;
    });
    window.addEventListener('pointerup', function () {
      dragState.on = false;
      $('axisScroll').classList.remove('grabbing');
      setTimeout(function () { dragState.moved = false; }, 60);
    });
  }

  /* ---------------- 列表 ---------------- */
  function timeCell(ev) {
    if (ev.kind === 'project') return '<div class="tm"><small>截止</small>' + C.fmtShort(ev.deadline).split(' ')[0] + '</div>';
    if (ev.all_day) return '<div class="tm">全天<small>' + C.fmtShort(ev.start).split(' ')[0] + '</small></div>';
    var w = whenOf(ev);
    return '<div class="tm">' + C.fmtClock(w) + '<small>' + (ev.end ? '至 ' + C.fmtClock(ev.end) : C.fmtShort(w).split(' ')[0]) + '</small></div>';
  }
  function card(ev) {
    var w = whenOf(ev);
    var past = w && realOf(w) < nowMs() - 60000;
    var st = ev.status || 'active';
    var badge = st === 'done' ? '<span class="badge done">已完成</span>' : (st === 'cancelled' ? '<span class="badge cancel">已取消</span>' : '');
    var meta = [];
    if (ev.location) meta.push('📍 ' + esc(ev.location));
    if (ev.attendees && ev.attendees.length) meta.push('👥 ' + esc(ev.attendees.join('、')));
    meta.push('<span class="tag">' + esc(KIND_LABEL[ev.kind] || '') + '</span>');
    meta.push('<span class="tag">' + esc((ev.source && ev.source.app) || '') + '</span>');
    meta.push(badge);
    var dots = '';
    if (ev.kind === 'project' && st === 'active') {
      var p = (ev.progress && ev.progress.percent) || 0;
      dots = '<div class="dots"><i class="' + (p >= 25 ? 'on' : '') + '"></i><i class="' + (p >= 50 ? 'on' : '') + '"></i><i class="' + (p >= 75 ? 'on' : '') + '"></i><i class="' + (p >= 100 ? 'on' : '') + '"></i></div>';
    }
    return '<div class="ev ' + (past && st === 'active' ? 'past ' : '') + st + '" data-id="' + ev.id + '">' + timeCell(ev) +
      '<div class="bd"><div class="tt">' + esc(ev.title) + '</div><div class="meta">' + meta.join('') + '</div>' + dots + '</div></div>';
  }
  function renderList() {
    var all = state.events.slice().sort(function (a, b) { return String(whenOf(a) || '9999').localeCompare(String(whenOf(b) || '9999')); });
    var live = all.filter(function (e) { return (e.status || 'active') === 'active'; });
    var done = all.filter(function (e) { return (e.status || 'active') !== 'active'; });

    var past = [], future = [], none = [];
    live.forEach(function (ev) {
      var w = whenOf(ev);
      if (!w) none.push(ev);
      else if (realOf(w) < nowMs() - 60000) past.push(ev);
      else future.push(ev);
    });

    var todayCnt = future.filter(function (e) { return C.dayLabel(whenOf(e), isoNow()) === '今天'; }).length;
    var weekCnt = future.filter(function (e) { var d = (realOf(whenOf(e)) - nowMs()) / 86400000; return d >= 0 && d < 7; }).length;
    $('summary').innerHTML =
      '<div class="sum hot"><b>' + todayCnt + '</b><span>今天</span></div>' +
      '<div class="sum"><b>' + weekCnt + '</b><span>本周</span></div>' +
      '<div class="sum"><b>' + live.length + '</b><span>待办节点</span></div>' +
      '<div class="sum"><b>' + (state.pendingMail || 0) + '</b><span>待发提醒</span></div>';

    var html = '';
    if (!state.events.length) {
      html = '<div class="empty"><b>还没有节点</b>复制一段带时间的话，<br>比如「本周五下午2点全员开组会」，<br>再点上面的按钮。</div>';
    } else {
      var groups = {};
      future.forEach(function (ev) { (groups[C.dayKey(whenOf(ev))] = groups[C.dayKey(whenOf(ev))] || []).push(ev); });
      Object.keys(groups).sort().forEach(function (k) {
        var hd = dayHead(k + 'T00:00:00+08:00');
        html += '<div class="day"><b>' + esc(hd.lbl) + '</b><span>' + esc(hd.wd) + '</span><span class="cnt">' + groups[k].length + ' 条</span></div>';
        groups[k].forEach(function (ev) { html += card(ev); });
      });
      if (none.length) {
        html += '<div class="day"><b>未排期</b><span class="cnt">' + none.length + ' 条</span></div>';
        none.forEach(function (ev) { html += card(ev); });
      }
      if (past.length) {
        html += '<div class="day"><b>已过期</b><span class="cnt">' + past.length + ' 条</span></div>';
        past.slice(-6).reverse().forEach(function (ev) { html += card(ev); });
      }
      if (done.length) {
        html += '<div class="day"><b>已完成 / 已取消</b><span class="cnt">' + done.length + ' 条</span></div>';
        done.slice(-8).reverse().forEach(function (ev) { html += card(ev); });
      }
    }
    $('timelineBody').innerHTML = html;
    Array.prototype.forEach.call($('timelineBody').querySelectorAll('.ev'), function (n) {
      n.onclick = function () { openDetail(n.getAttribute('data-id')); };
    });
  }

  /* ---------------- 提醒 ---------------- */
  function pickMeme(ev) {
    if (!state.settings.memeOn) return null;
    var id = (state.settings.memePick || '01');
    if (state.settings.memePick === 'auto') {
      if (ev && ev.kind === 'project') {
        var dl = ev.deadline ? realOf(ev.deadline) : nowMs();
        return (dl - nowMs()) / 86400000 <= 3 ? '01' : '04';
      }
      if (ev && ev.kind === 'point') return '03';
      id = '02';
    }
    var custom = (state.settings.memes || []).filter(function (m) { return m.id === id; })[0];
    return custom || null;
  }
  function memeSrc(id) {
    var custom = (state.settings.memes || []).filter(function (m) { return m.id === id; })[0];
    if (custom) return custom.src;
    if (window.__MEME_DATA__ && window.__MEME_DATA__[id]) return window.__MEME_DATA__[id];
    return 'memes/' + id + '.png';
  }
  function renderMemes() {
    var strip = $('memeStrip');
    var picks = state.settings.memeOn ? ['01', '03', '04'] : [];
    strip.innerHTML = picks.map(function (id) {
      return '<img src="' + memeSrc(id) + '" alt="">';
    }).join('');
    var lib = $('memeLib');
    var all = MEMES.concat(state.settings.memes || []);
    lib.innerHTML = all.map(function (m) {
      return '<button class="' + (state.settings.memePick === m.id ? 'on' : '') + '" data-m="' + m.id + '">' +
        '<img src="' + memeSrc(m.id) + '" alt="' + esc(m.t) + '"></button>';
    }).join('');
    Array.prototype.forEach.call(lib.querySelectorAll('button'), function (b) {
      b.onclick = function () { state.settings.memePick = b.getAttribute('data-m'); save(); renderMemes(); };
    });
  }

  function renderRemind() {
    var fires = [];
    state.events.forEach(function (ev) {
      if ((ev.status || 'active') !== 'active') return;
      (ev.schedule || []).forEach(function (s) { if (s.state === 'pending') fires.push({ ev: ev, s: s }); });
    });
    fires.sort(function (a, b) { return a.s.fire_at.localeCompare(b.s.fire_at); });

    var html = '';
    if (state.pendingMail) html += '<div class="banner">有 ' + state.pendingMail + ' 条提醒在排队：' + (mailReady() ? '会自动发到 ' + esc(state.settings.email) : '还没接发信服务，配一下就能发') + '。</div>';
    if (state.missed) html += '<div class="banner">离开时有 ' + state.missed + ' 条提醒到点了，已合并成一条摘要，不逐条弹。</div>';

    if (!fires.length) {
      html += '<div class="empty"><b>暂时没有排出去的提醒</b>会议提前 30 分钟；<br>作业这类会在截止前 3/2/1 天各催一次。</div>';
    } else {
      var nx = fires[0];
      html += '<div class="sec-title">下一条</div>';
      html += '<div class="ev" data-id="' + nx.ev.id + '" style="align-items:flex-start">' +
        '<div class="tm">' + C.fmtClock(nx.s.fire_at) + '<small>' + C.fmtShort(nx.s.fire_at).split(' ')[0] + '</small></div>' +
        '<div class="bd"><div class="tt">' + esc(nx.ev.title) + '</div><div class="meta">' + esc(nx.s.reason) +
        (relDay(nx.s.fire_at) ? ' · ' + esc(relDay(nx.s.fire_at)) : '') + '</div></div></div>';
      if (state.settings.memeOn) {
        var mcPrev = mailCopy(nx.ev, nx.s);
      html += '<div class="note" style="padding:0 4px 6px">邮件会这样开头：<b style="color:#241F1B">' + esc(mcPrev.s) + '</b></div>';
      html += '<div class="sec-title">到点邮件里会带一张</div><div class="meme-strip">' +
          ['01', '03', '04'].map(function (id) { return '<img src="' + memeSrc(id) + '" alt="">'; }).join('') + '</div>';
      }
      html += '<div class="sec-title">之后</div>';
      fires.slice(1, 15).forEach(function (f) {
        html += '<div class="fire"><div class="w">' + C.fmtShort(f.s.fire_at) + '</div>' +
          '<div class="n">' + esc(f.ev.title) + '<span class="r">' + esc(f.s.reason) + '</span></div>' +
          '<div class="d">' + esc(relDay(f.s.fire_at)) + '</div></div>';
      });
    }
    $('remindBody').innerHTML = html;
    $('memeStrip').innerHTML = '';
    Array.prototype.forEach.call($('remindBody').querySelectorAll('.ev'), function (n) {
      n.onclick = function () { openDetail(n.getAttribute('data-id')); };
    });
    renderMemes();
  }

  /* ---------------- 明细 ---------------- */
  function openDetail(id) {
    var ev = state.events.filter(function (e) { return e.id === id; })[0];
    if (!ev) return;
    var st = ev.status || 'active';
    var c = C.civil(ev.start || ev.created_at);
    $('dTitle').textContent = ev.title;
    $('dSrc').textContent = (KIND_LABEL[ev.kind] || '') + ' · 来自 ' + ((ev.source && ev.source.app) || '') + ' · 确认于 ' + C.fmtDateTime(ev.created_at, true);

    var when = ev.kind === 'project' ? '截止 ' + C.fmtDateTime(ev.deadline, true)
      : (ev.all_day ? C.fmtDateTime(ev.start, true) + '（全天）' : C.fmtDateTime(ev.start, true));
    var pend = (ev.schedule || []).filter(function (s) { return s.state === 'pending'; }).slice(0, 5);
    var tpl = { meeting: '会前提醒', project: '进度跟进', allday: '全天提醒', recurring: '周期提醒', none: '不提醒' }[(ev.policy && ev.policy.template)] || '无';

    var html = '';
    html += '<div class="kv"><span>状态</span><b>' + (st === 'done' ? '已完成 · 不再提醒' : st === 'cancelled' ? '已取消 · 不再提醒' : '进行中') + '</b></div>';
    html += '<div class="kv"><span>时间</span><b>' + esc(when) + '</b></div>';
    if (ev.end) html += '<div class="kv"><span>结束</span><b>' + esc(C.fmtDateTime(ev.end, false)) + '</b></div>';
    html += '<div class="kv"><span>地点</span><b>' + esc(ev.location || '未知') + '</b></div>';
    html += '<div class="kv"><span>人物</span><b>' + esc((ev.attendees || []).join('、') || '未知') + '</b></div>';
    html += '<div class="kv"><span>提醒</span><b>' + esc(tpl) + (pend.length ? ' · 还剩 ' + pend.length + ' 条' : '') + '</b></div>';

    html += '<div class="q">提醒计划（滚动续排）</div>';
    html += pend.length ? pend.map(function (s) {
      return '<div class="kv"><span>' + esc(s.reason) + '</span><b>' + esc(C.fmtShort(s.fire_at)) + '</b></div>';
    }).join('') : '<div class="kv"><span>没有排出去的提醒</span><b>—</b></div>';

    if (ev.kind === 'project' && st === 'active') {
      html += '<div class="q">进度</div><div class="chips">' +
        [['还没动', 0], ['有进展', 50], ['快好了', 75], ['完成了', 100]].map(function (p) {
          return '<button class="chip' + (ev.progress.percent === p[1] ? ' on' : '') + '" data-p="' + p[1] + '">' + p[0] + '</button>';
        }).join('') + '</div>';
    }

    html += '<div class="q">原文（溯源）</div><div class="raw">「' + esc(ev.source.raw_text) + '」</div>';
    html += '<div class="q">变更记录</div><div class="audit">' +
      (ev.audit || []).slice(-4).map(function (a) { return esc(C.fmtShort(a.at)) + ' · ' + esc(a.detail); }).join('<br>') + '</div>';

    if (st === 'active') {
      html += '<div class="chips" style="margin-top:12px">' +
        '<button class="chip" data-act="done">标记完成</button>' +
        '<button class="chip" data-act="cancel">取消这件事</button></div>';
    } else {
      html += '<div class="chips" style="margin-top:12px"><button class="chip" data-act="restore">恢复成待办</button></div>';
    }

    $('dBody').innerHTML = html;
    $('dBody').setAttribute('data-current', ev.id);

    Array.prototype.forEach.call($('dBody').querySelectorAll('.chip[data-p]'), function (b) {
      b.onclick = function () {
        var v = +b.getAttribute('data-p');
        ev.progress.percent = v;
        ev.progress.reports.push({ at: isoNow(), percent: v });
        ev.audit.push({ at: isoNow(), change: 'progress', detail: '进度回报 ' + v + '%' });
        if (v === 100) setStatus(ev, 'done', true);
        ev.schedule = C.computeSchedule(ev, state.settings, isoNow());
        ev.next_fire_at = C.nextFireOf(ev);
        save(); renderAll(); openDetail(ev.id);
        toast('已记录进度 ' + v + '%', '提醒节奏按新进度重排了');
      };
    });
    Array.prototype.forEach.call($('dBody').querySelectorAll('.chip[data-act]'), function (b) {
      b.onclick = function () {
        var act = b.getAttribute('data-act');
        if (act === 'restore') { setStatus(ev, 'active', true); }
        else { setStatus(ev, act === 'done' ? 'done' : 'cancelled'); }
        openDetail(ev.id);
      };
    });
    openSheet('detailSheet');
  }

  function setStatus(ev, st, silent) {
    ev.status = st;
    ev.audit = ev.audit || [];
    if (st === 'active') {
      ev.audit.push({ at: isoNow(), change: 'restore', detail: '恢复为待办' });
      ev.schedule = C.computeSchedule(ev, state.settings, isoNow());
    } else {
      ev.audit.push({ at: isoNow(), change: st, detail: st === 'done' ? '已完成，停止提醒' : '已取消，停止提醒' });
      (ev.schedule || []).forEach(function (s) { if (s.state === 'pending') s.state = 'skipped'; });
    }
    ev.next_fire_at = C.nextFireOf(ev);
    save(); renderAll();
    if (!silent) toast(st === 'done' ? '已完成，不会再提醒' : '已取消，不会再提醒', '卡片留在归档里，随时能恢复');
  }

  /* ---------------- 邮件 ---------------- */
  function mailReady() {
    if (!state.settings.email) return false;
    if (state.settings.bridgeUrl) return true;
    var m = state.settings.mailer || {};
    return !!(m.service && m.template && m.publicKey);
  }
  function memeHtml(ev) {
    if (!state.settings.memeOn) return '';
    var id = pickMeme(ev);
    if (!id) return '';
    var src = memeSrc(id);
    return '<img src="' + new URL(src, location.href).href + '" width="480" alt="meme">';
  }
  function sendMail(subject, message, ev) {
    // 1) 163 网关（浏览器不能直连 SMTP，交给 mail-bridge.js）
    if (state.settings.bridgeUrl) {
      var id = state.settings.memeOn ? pickMeme(ev) : null;
      return fetch(state.settings.bridgeUrl, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          to: state.settings.email, subject: subject, message: message,
          meme: id ? new URL(memeSrc(id), location.href).href : ''
        })
      }).then(function (r) { return r.ok; }).catch(function () { return false; });
    }
    // 2) EmailJS（纯前端可直连）
    var m = state.settings.mailer;
    var body = {
      service_id: m.service, template_id: m.template, user_id: m.publicKey,
      template_params: { to_email: state.settings.email, subject: subject, message: message, meme_html: memeHtml(ev) }
    };
    return fetch('https://api.emailjs.com/api/v1.0/email/send', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
    }).then(function (r) { return r.ok; }).catch(function () { return false; });
  }
  /* 邮件文案：像朋友，不像系统 */
  function mailCopy(ev, fire) {
    var t = ev.title || '这件事';
    var when = fire ? C.fmtShort(fire.fire_at) : '';
    var days = ev.deadline ? Math.ceil((realOf(ev.deadline) - nowMs()) / 86400000) : null;
    var leaving = fire && String(fire.reason || '').indexOf('出发') >= 0;

    if (ev.kind === 'project' && days !== null) {
      if (days <= 1) return {
        s: t + ' 明天就到点了，新建文件夹阶段？',
        b: '在干啥呀——\n' + t + ' 明天就截止了。\n上次你说"快了快了"，现在到哪一步了？\n真没动的话，先写五分钟，开了头就顺了。'
      };
      if (days <= 3) return {
        s: '还剩 ' + days + ' 天：' + t + '，人呢？',
        b: '还剩 ' + days + ' 天。\n' + t + '，你的进度还停在原地。\n今天先推一小步，哪怕只改一页。'
      };
      return {
        s: '这周看一眼：「' + t + '」还在',
        b: '离截止还有 ' + days + ' 天。\n不催你，只说一句：' + t + ' 还在那儿。\n有空就动一动。'
      };
    }
    if (ev.kind === 'point') return {
      s: '「' + t + '」' + (leaving ? '该出门了，别跑错楼' : '还有一会儿，人到位了吗？'),
      b: '在吗在吗——\n' + t + '，' + when + '。\n' + (ev.location ? '地点：' + ev.location + '，别跑错楼。\n' : '') +
        '提前十分钟到，比踩点体面。'
    };
    if (ev.kind === 'all_day') return {
      s: '今天：' + t,
      b: '今天有一件事：' + t + '。\n不用回我，做完点一下"完成"就行。'
    };
    return { s: t, b: t + '\n' + when };
  }

  /* 第一次填好邮箱 → 立刻发一封测试信 */
  function sendWelcome(addr) {
    addr = (addr || '').trim();
    if (!addr) return;
    state.settings.email = addr;
    save();

    if (!mailReady()) {
      toast('邮箱记下了：' + addr, '发信服务还没填，这封信先排队；在设置里补上就能发');
      return;
    }

    var subject = '拾刻已就位 · 以后到点我来吵你';
    var body = '邮箱通了。\n\n' +
      '以后周五的组会、凌晨两点的灵感、还有那个永远停在“新建文件夹”的作业，我替你记着。\n\n' +
      '前面这张图是提前打个招呼，正事到时候再发。\n\n' +
      '想改提醒节奏：打开拾刻 → 设置。\n\n—— 拾刻';

    sendMail(subject, body, state.events[0]).then(function (ok) {
      if (ok) { state.settings.welcomeTo = addr; save(); }
      toast(ok ? '测试邮件已发出' : '测试邮件没发出去', ok ? addr : '检查 EmailJS 的服务号/模板号/公钥或额度');
    });
  }

  function flushMails(onLoad) {
    var due = [];
    state.events.forEach(function (ev) {
      if ((ev.status || 'active') !== 'active') return;
      (ev.schedule || []).forEach(function (s) {
        if (s.state === 'pending' && realOf(s.fire_at) <= nowMs()) due.push({ ev: ev, s: s });
      });
    });
    if (!due.length) return;
    due.forEach(function (d) {
      d.s.state = onLoad && nowMs() - realOf(d.s.fire_at) > 10 * 60000 ? 'missed' : 'fired';
      d.s.fired_at = isoNow();
      d.ev.audit.push({ at: isoNow(), change: 'fire', detail: '触发：' + d.s.reason });
      d.ev.next_fire_at = C.nextFireOf(d.ev);
    });

    if (onLoad) state.missed = (state.missed || 0) + due.length;
    save(); renderAll();

    if (!mailReady()) {
      state.pendingMail = (state.pendingMail || 0) + due.length;
      save(); renderAll();
      due.slice(0, 2).forEach(function (d) { toast(d.ev.title, d.s.reason + ' · 未接发信，先排队'); });
      return;
    }
    if (onLoad) {
      var titles = due.slice(0, 5).map(function (d) { return '· ' + d.ev.title + '（' + d.s.reason + '）'; }).join('\n');
      sendMail('你不在的时候，有 ' + due.length + ' 条提醒到点了', titles, due[0].ev).then(function (ok) {
        state.mailLog.push({ at: isoNow(), subject: '补发摘要', ok: ok });
        state.pendingMail = 0; save(); renderAll();
        toast(ok ? '摘要邮件已发' : '发信失败', ok ? state.settings.email : '检查 EmailJS 配置');
      });
    } else {
      due.slice(0, 1).forEach(function (d) {
        var mc = mailCopy(d.ev, d.s);
        sendMail(mc.s, mc.b + '\n\n（写完点一下"完成"，我就不吵你了。）', d.ev).then(function (ok) {
          state.mailLog.push({ at: isoNow(), subject: d.ev.title, ok: ok });
          save();
          if (ok) toast('提醒邮件已发', state.settings.email);
        });
        toast(d.ev.title, d.s.reason);
      });
    }
  }

  /* ---------------- 设置 ---------------- */
  function renderSettings() {
    var s = state.settings;
    $('swAuto').className = 'sw' + (s.autoRead ? ' on' : '');
    $('inpSuppress').value = s.suppressMin;
    $('inpIgnore').value = s.ignoreHours;
    $('inpQuiet').value = s.quiet;
    $('inpTravel').value = s.travelMin;
    $('inpEmail').value = s.email || '';
    $('inpImageKey').value = s.imageKey || '';
    $('inpBridge').value = s.bridgeUrl || '';
    $('swMeme').className = 'sw' + (s.memeOn ? ' on' : '');
    $('mailNote').textContent = mailReady()
      ? '已接通' + (s.bridgeUrl ? '（163 网关）' : '（EmailJS）') + '：到点发到 ' + s.email + '。网页关掉后不会自己发，下次打开补一封摘要。'
      : '未接通：提醒只在应用内。填邮箱 + 163 网关地址，或填 EmailJS 三项。';
    $('permNotify').textContent = ('Notification' in window) ? (Notification.permission === 'granted' ? '已授权' : Notification.permission === 'denied' ? '已被拒绝' : '未申请') : '浏览器不支持';
    $('permPersist').textContent = (navigator.storage && navigator.storage.persisted) ? '可申请' : '浏览器不支持';
    $('permInstall').textContent = '像 App 一样打开，支持分享文本进来';
    renderMemes();
  }

  /* ---------------- 渲染入口 ---------------- */
  function renderAll() { renderAxis(); renderList(); renderRemind(); renderSettings(); }
  function setView(v) {
    ['timeline', 'remind', 'settings'].forEach(function (k) {
      $('view' + k.charAt(0).toUpperCase() + k.slice(1)).classList.toggle('hidden', k !== v);
    });
    Array.prototype.forEach.call(document.querySelectorAll('.tabbar button'), function (b) {
      b.classList.toggle('on', b.getAttribute('data-view') === v);
    });
    window.scrollTo(0, 0);
  }

  /* ---------------- 绑定 ---------------- */
  $('btnRead').onclick = readClipboard;
  $('btnPaste').onclick = function () { $('pText').value = ''; openSheet('pasteSheet'); setTimeout(function () { $('pText').focus(); }, 250); };
  $('pCancel').onclick = closeSheets;
  $('pGo').onclick = function () { var t = $('pText').value; closeSheets(); setTimeout(function () { handleIncoming(t, '粘贴'); }, 240); };
  $('mask').onclick = closeSheets;
  $('cCustomH').oninput = function () {
    if (current.policy) current.policy.offset_min = Math.max(1, +this.value || 1) * 60;
  };
  $('cIgnore').onclick = function () { suppress(current.fp, state.settings.ignoreHours * 60); closeSheets(); status('已忽略，这段时间不再问这段内容'); renderAll(); };
  $('cAdd').onclick = commitConfirmed;
  $('dClose').onclick = closeSheets;
  $('dDelete').onclick = function () {
    var id = $('dBody').getAttribute('data-current');
    var ev = state.events.filter(function (e) { return e.id === id; })[0];
    state.events = state.events.filter(function (e) { return e.id !== id; });
    if (ev) suppress(ev.source.fingerprint, state.settings.ignoreHours * 60);
    save(); closeSheets(); renderAll();
    toast('已删除', '原文也一并删掉了');
  };
  Array.prototype.forEach.call(document.querySelectorAll('.tabbar button'), function (b) {
    b.onclick = function () { setView(b.getAttribute('data-view')); };
  });

  document.addEventListener('visibilitychange', function () {
    if (document.hidden || !state.settings.autoRead) return;
    if (!navigator.clipboard || !navigator.clipboard.readText) return;
    navigator.clipboard.readText().then(function (t) { if (t) handleIncoming(t, '剪贴板', { silent: true }); }).catch(function () { });
  });

  $('axIn').onclick = function () { axisZoom = Math.min(32, axisZoom * 2); renderAxis(true); };
  $('axOut').onclick = function () { axisZoom = Math.max(1, axisZoom / 2); renderAxis(true); };
  $('axFit').onclick = function () { axisZoom = 1; renderAxis(); };
  $('swAuto').onclick = function () { state.settings.autoRead = !state.settings.autoRead; save(); renderSettings(); };
  ['inpSuppress', 'inpIgnore', 'inpTravel'].forEach(function (id) {
    $(id).onchange = function () {
      var k = { inpSuppress: 'suppressMin', inpIgnore: 'ignoreHours', inpTravel: 'travelMin' }[id];
      state.settings[k] = +$(id).value || 0; save();
    };
  });
  $('inpQuiet').onchange = function () { state.settings.quiet = this.value; save(); };
  $('inpEmail').onchange = function () {
    var v = this.value.trim();
    state.settings.email = v; state.settings.onboarded = true; save(); renderSettings();
    if (!v) return;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) { toast('邮箱格式不对', '再检查一下'); return; }
    if (state.settings.welcomeTo !== v) sendWelcome(v);
  };
  $('inpImageKey').onchange = function () { state.settings.imageKey = this.value.trim(); save(); };
  $('inpBridge').onchange = function () { state.settings.bridgeUrl = this.value.trim(); save(); renderSettings(); };
  $('swMeme').onclick = function () { state.settings.memeOn = !state.settings.memeOn; save(); renderSettings(); };
  $('btnMailCfg').onclick = function () {
    var m = state.settings.mailer;
    $('mService').value = m.service || ''; $('mTemplate').value = m.template || ''; $('mPublic').value = m.publicKey || '';
    openSheet('mailSheet');
  };
  $('mCancel').onclick = closeSheets;
  $('mSave').onclick = function () {
    state.settings.mailer = { service: $('mService').value.trim(), template: $('mTemplate').value.trim(), publicKey: $('mPublic').value.trim() };
    save(); closeSheets(); renderSettings();
    toast('已保存', mailReady() ? '可以发测试邮件试试' : '三项都要填才算接通');
  };
  $('btnMailTest').onclick = function () {
    if (!mailReady()) { toast('还没接通', '先填邮箱和发信服务'); return; }
    sendMail('拾刻 · 测试邮件', '看到这封就说明通了。下面这张是今天挑的梗图。', state.events[0]).then(function (ok) {
      toast(ok ? '测试邮件已发出' : '发送失败', ok ? state.settings.email : '检查 EmailJS 配置或额度');
    });
  };
  $('btnNotify').onclick = function () {
    if (!('Notification' in window)) { toast('这个环境不支持系统通知', '应用内提醒照常'); return; }
    Notification.requestPermission().then(function (p) {
      state.settings.notifyOn = p === 'granted'; save(); renderSettings();
      toast(p === 'granted' ? '通知已开启' : '没拿到通知权限', p === 'granted' ? '到点会弹一条' : '只在应用内提醒');
    });
  };
  $('btnPermNotify').onclick = function () { $('btnNotify').click(); };
  $('btnPermPersist').onclick = function () {
    if (!navigator.storage || !navigator.storage.persist) { toast('浏览器不支持', '换 Chrome / Edge'); return; }
    navigator.storage.persist().then(function (ok) { toast(ok ? '已获得持久存储' : '浏览器拒绝了', ok ? '数据不容易被清掉' : '空间紧张时可能被清理'); });
  };
  $('btnInstall').onclick = function () {
    if (window.__installPrompt) { window.__installPrompt.prompt(); return; }
    toast('装到桌面', '浏览器菜单里选「安装应用 / 添加到主屏幕」');
  };
  window.addEventListener('beforeinstallprompt', function (e) { e.preventDefault(); window.__installPrompt = e; });
  $('btnMemeUp').onclick = function () {
    var inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'image/*';
    inp.onchange = function () {
      var f = inp.files && inp.files[0]; if (!f) return;
      if (f.size > 800 * 1024) { toast('图太大了', '控制在 800KB 以内'); return; }
      var r = new FileReader();
      r.onload = function () {
        state.settings.memes = state.settings.memes || [];
        state.settings.memes.push({ id: 'u' + Date.now(), t: '我的梗图', src: r.result });
        state.settings.memePick = state.settings.memes[state.settings.memes.length - 1].id;
        save(); renderSettings(); toast('已加入梗图库', '提醒时会带上它');
      };
      r.readAsDataURL(f);
    };
    inp.click();
  };
  $('btnIcs').onclick = function () {
    var blob = new Blob([C.toICS(state.events.filter(function (e) { return (e.status || 'active') === 'active'; }))], { type: 'text/calendar' });
    download(blob, 'shike-' + C.dayKey(isoNow()) + '.ics');
  };
  $('btnJson').onclick = function () { download(new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' }), 'shike-backup.json'); };
  $('btnClear').onclick = function () {
    if (!confirm('清空全部节点与原文？不可恢复。')) return;
    state.events = []; state.suppressed = {}; state.missed = 0; state.pendingMail = 0; save(); renderAll();
    toast('已清空', '本地数据都删了');
  };
  $('btnSelfTest').onclick = function () {
    if (!window.ShikeTests) { toast('测试脚本没加载', '检查 tests.js'); return; }
    var pass = 0, fails = [];
    window.ShikeTests.forEach(function (tc) {
      var t = {
        eq: function (a, b, m) { if (a !== b) throw new Error((m || '') + ' 期望 ' + JSON.stringify(b) + '，实际 ' + JSON.stringify(a)); },
        ok: function (v, m) { if (!v) throw new Error(m || '断言失败'); }
      };
      try { tc.fn(C, t); pass++; } catch (e) { fails.push(tc.name + ' → ' + e.message); }
    });
    toast('自检 ' + pass + '/' + window.ShikeTests.length + (fails.length ? ' 有失败' : ' 全绿'), fails.length ? fails[0] : '解析、分型、排程都正常');
  };
  function download(blob, name) {
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = name; a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 2000);
  }

  /* ---------------- 引导 ---------------- */
  $('obSkip').onclick = function () { state.settings.onboarded = true; save(); closeSheets(); };
  $('obSave').onclick = function () {
    var v = $('obEmail').value.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) { toast('邮箱格式不对', '再填一次'); return; }
    state.settings.email = v; state.settings.onboarded = true; save(); closeSheets(); renderSettings();
    if (state.settings.welcomeTo !== v) sendWelcome(v);
  };

  /* ---------------- 启动 ---------------- */
  load();
  var z0 = parseFloat(qs.get('zoom')); if (z0 && z0 > 0) axisZoom = z0;
  bindAxisDrag();
  $('todayLabel').textContent = C.fmtShort(isoNow()) + ' ' + dayHead(isoNow()).wd + ' · 复制 → 确认 → 时间轴';

  if (qs.get('seed') === '1' && !state.events.length) seed();
  if (qs.get('text') && qs.get('sheet') === 'confirm') {
    setTimeout(function () { handleIncoming(qs.get('text'), '微信'); }, 200);
  }
  renderAll();
  if (window.__SHARED__) setTimeout(function () { handleIncoming(window.__SHARED__, '分享'); }, 400);
  flushMails(true);
  setInterval(function () { flushMails(false); }, 15000);
  setInterval(function () { renderAxis(); renderList(); renderRemind(); }, 60000);

  var v = qs.get('view'); if (v) setView(v);
  if (qs.get('welcome')) setTimeout(function () { sendWelcome(qs.get('welcome')); }, 800);
  if (qs.get('ob') === '0') { state.settings.onboarded = true; }
  if (qs.get('sheet') === 'onboard' || (!state.settings.onboarded && !qs.get('sheet'))) {
    setTimeout(function () { openSheet('onboardSheet'); }, 300);
  }
  if (qs.get('sheet') === 'detail' && state.events.length) {
    setTimeout(function () { openDetail(state.events[0].id); }, 250);
  }
  if (qs.get('sheet') === 'confirm') {
    var t0 = qs.get('text') || '本周五下午2点全员开组会，记得带进度表';
    if (!qs.get('text')) setTimeout(function () { handleIncoming(t0, '微信'); }, 200);
  }

  function seed() {
    var samples = [
      ['本周五下午2点全员开组会，记得带进度表', '微信'],
      ['今天下午4点在体育馆集合，带学生证', '微信'],
      ['12月2日晚6:30-9:00课题组组会，地点教九227', '微信'],
      ['12月15日前交课程大作业，PDF 版', '邮件'],
      ['明天上午9点半在图书馆二楼面试', '微信'],
      ['1月10日之前提交论文初稿', '飞书']
    ];
    samples.forEach(function (s) {
      var d = C.parse(s[0], isoNow()); if (!d) return;
      var opt = (POLICY_SET[d.kind] || []).filter(function (o) { return o.def; })[0] || POLICY_SET[d.kind][0];
      var pol = JSON.parse(JSON.stringify(opt.p));
      var ev = {
        id: 'evt_seed_' + Math.random().toString(36).slice(2, 6), kind: d.kind, status: 'active', title: d.title,
        start: d.kind === 'project' ? d.start : (d.start || d.allDayDate),
        end: d.end || null,
        deadline: d.kind === 'project' ? d.deadline : null, all_day: d.kind === 'all_day',
        location: d.location, attendees: d.attendees, timezone: 'Asia/Shanghai', confidence: d.confidence,
        policy: pol, schedule: [], next_fire_at: null,
        progress: { percent: 0, reports: [], last_report: null, stalled_count: 0 },
        audit: [{ at: isoNow(), change: 'initial', detail: '演示数据 · 用户确认加入' }],
        source: { raw_text: d.raw, app: s[1], copied_at: isoNow(), fingerprint: C.fingerprint(d.raw) },
        created_at: isoNow(), confirmed_by_user: true
      };
      ev.schedule = C.computeSchedule(ev, state.settings, isoNow());
      ev.next_fire_at = C.nextFireOf(ev);
      state.events.push(ev);
    });
    save();
  }

  window.SHIKE = { state: state, C: C, renderAll: renderAll, handleIncoming: handleIncoming, setView: setView, flushMails: flushMails };

  /* 端到端自测：?e2e=1 */
  if (qs.get('e2e') === '1') {
    setTimeout(function () {
      var r = {};
      try {
        handleIncoming('本周五下午2点全员开组会', '微信');
        r.whenInput = $('cWhen').value;
        $('cAdd').click();
        var ev = state.events[0] || {};
        r.count = state.events.length;
        r.start = ev.start;
        r.fire = ev.schedule && ev.schedule[0] && ev.schedule[0].fire_at;
        r.axisNodes = document.querySelectorAll('#axisTrack .node').length;
        r.listCards = document.querySelectorAll('#timelineBody .ev').length;
        r.ok = r.count === 1 && r.start === '2026-11-27T14:00:00+08:00' &&
          r.fire === '2026-11-27T13:30:00+08:00' && r.axisNodes === 1 && r.listCards === 1;
      } catch (e) { r.error = String(e && e.message || e); r.ok = false; }
      document.title = 'E2E ' + JSON.stringify(r);
    }, 500);
  }
})();
