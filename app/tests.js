/* 拾刻 tests.js —— 纯断言，浏览器和 Node 都能跑 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.ShikeTests = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  return [
    { name: '① 本周五下午2点全员开组会 → 11/27 14:00 点事件', fn: function (C, t) {
      var d = C.parse('本周五下午2点全员开组会', '2026-11-26T10:00:00+08:00');
      t.eq(d.start, '2026-11-27T14:00:00+08:00', 'start');
      t.eq(d.kind, 'point', 'kind');
      t.eq(d.location, null, 'location 必须留空');
      t.eq(JSON.stringify(d.attendees), '["全员"]', 'attendees');
      t.eq(d.title, '开组会', 'title');
      t.ok(C.shouldPrompt(d), '应弹确认卡');
    }},
    { name: '② 12月15日前交大作业 → 项目类，截止 23:59', fn: function (C, t) {
      var d = C.parse('12月15日前交大作业', '2026-11-26T10:00:00+08:00');
      t.eq(d.kind, 'project', 'kind');
      t.eq(d.deadline, '2026-12-14T23:59:00+08:00', 'deadline（"15日前"= 14 日 23:59）');
      t.eq(d.start, null, 'start');
    }},
    { name: '③ 明天上午9点半开会', fn: function (C, t) {
      var d = C.parse('明天上午9点半开会', '2026-11-26T10:00:00+08:00');
      t.eq(d.start, '2026-11-27T09:30:00+08:00', 'start');
      t.eq(d.kind, 'point', 'kind');
    }},
    { name: '④ 每周三晚8点组会 → 周期事件', fn: function (C, t) {
      var d = C.parse('每周三晚8点组会', '2026-11-26T10:00:00+08:00');
      t.eq(d.kind, 'recurring', 'kind');
      t.eq(d.start, '2026-12-02T20:00:00+08:00', 'start');
    }},
    { name: '⑤ 下周三下午三点', fn: function (C, t) {
      var d = C.parse('下周三下午三点', '2026-11-26T10:00:00+08:00');
      t.eq(d.start, '2026-12-02T15:00:00+08:00', 'start');
    }},
    { name: '⑥ 11/27 14:00 面试', fn: function (C, t) {
      var d = C.parse('11/27 14:00 面试', '2026-11-26T10:00:00+08:00');
      t.eq(d.start, '2026-11-27T14:00:00+08:00', 'start');
      t.eq(d.kind, 'point', 'kind');
    }},
    { name: '⑦ 月底交一版方案 → 11/30 23:59', fn: function (C, t) {
      var d = C.parse('月底交一版方案', '2026-11-26T10:00:00+08:00');
      t.eq(d.deadline, '2026-11-30T23:59:00+08:00', 'deadline');
      t.eq(d.kind, 'project', 'kind');
    }},
    { name: '⑧ 周五前把方案发我', fn: function (C, t) {
      var d = C.parse('周五前把方案发我', '2026-11-26T10:00:00+08:00');
      t.eq(d.deadline, '2026-11-26T23:59:00+08:00', 'deadline（"周五前"= 周四 23:59）');
      t.eq(d.kind, 'project', 'kind');
    }},
    { name: '⑨ 后天下午四点在图书馆二楼开会', fn: function (C, t) {
      var d = C.parse('后天下午四点在图书馆二楼开会', '2026-11-26T10:00:00+08:00');
      t.eq(d.start, '2026-11-28T16:00:00+08:00', 'start');
      t.eq(d.location, '图书馆二楼', 'location');
    }},
    { name: '⑩ 敏感内容必须拦下', fn: function (C, t) {
      t.ok(C.isSensitive('您的验证码是 482913，5 分钟内有效'), '验证码');
      t.ok(C.isSensitive('密码：Abc123456'), '密码');
      t.ok(!C.isSensitive('本周五下午2点全员开组会'), '正常文本不该被拦');
    }},
    { name: '⑪ 没有时间地点就不打扰', fn: function (C, t) {
      var d = C.parse('今天天气不错，出去走走', '2026-11-26T10:00:00+08:00');
      t.ok(!C.shouldPrompt(d), '不该弹卡');
    }},
    { name: '⑫ 点事件 T-30m 排程', fn: function (C, t) {
      var d = C.parse('本周五下午2点全员开组会', '2026-11-26T10:00:00+08:00');
      var ev = { kind: d.kind, start: d.start, deadline: null, allDayDate: null, location: null, created_at: '2026-11-26T10:00:00+08:00', policy: C.policyFor(d) };
      var sc = C.computeSchedule(ev, C.DEFAULT_SETTINGS, '2026-11-26T10:00:00+08:00');
      t.eq(sc[0].fire_at, '2026-11-27T13:30:00+08:00', 'fire_at');
      t.eq(sc[0].reason, 'T-30m', 'reason');
    }},
    { name: '⑬ 免打扰时段顺延到 08:00', fn: function (C, t) {
      var ev = { kind: 'point', start: '2026-11-27T07:00:00+08:00', created_at: '2026-11-26T10:00:00+08:00', policy: { offset_min: 30 } };
      var sc = C.computeSchedule(ev, C.DEFAULT_SETTINGS, '2026-11-26T10:00:00+08:00');
      t.eq(sc[0].fire_at, '2026-11-27T08:00:00+08:00', 'fire_at');
    }},
    { name: '⑭ 项目类按剩余天数变节奏', fn: function (C, t) {
      var ev = { kind: 'project', deadline: '2026-12-15T23:59:00+08:00', created_at: '2026-11-26T10:00:00+08:00', policy: C.policyFor({ kind: 'project' }) };
      var sc = C.computeSchedule(ev, C.DEFAULT_SETTINGS, '2026-11-26T10:00:00+08:00');
      t.ok(sc.length >= 3, '至少 3 条');
      var a = sc.filter(function (s) { return s.reason.indexOf('距截止') === 0; });
      t.eq(a.length, 3, '提前 3/2/1 天各一条');
      t.eq(sc[sc.length - 1].reason, '截止前 6 小时', '最后一条');
    }},
    { name: '⑮ 指纹稳定且同文同指纹', fn: function (C, t) {
      var a = C.fingerprint('本周五下午2点全员开组会');
      var b = C.fingerprint('  本周五下午2点全员开组会 ');
      t.eq(a, b, '指纹');
      t.ok(C.fingerprint('另一段') !== a, '不同文本不同指纹');
    }},
    { name: '⑯ 教九施工通知 → 11/28 全天事件，不取落款日期', fn: function (C, t) {
      var txt = '【教九施工通知】\n各位师生：\n   定于11月28日（周六），学院将对教九楼厕所吊顶进行更换维修。因吊顶年久破损，存在安全隐患，为确保安全，特开展此次整修。\n   届时将采取分层施工方案，自一楼开始逐层向上推进。施工期间可能会带来不便，敬请谅解。\n\n学院办公室\n2026年11月25日';
      var d = C.parse(txt, '2026-11-27T21:00:00+08:00');
      t.eq(d.kind, 'all_day', 'kind');
      t.eq(d.allDayDate, '2026-11-28T00:00:00+08:00', 'allDayDate');
      t.eq(d.deadline, null, 'deadline 不能有');
      t.eq(d.start, null, 'start 不能有');
      t.eq(d.title, '教九施工通知', 'title');
      t.eq(d.location, '教九楼', 'location');
      t.ok(JSON.stringify(d.ignoredDates).indexOf('11/25') >= 0, '落款 11/25 应被排除：' + JSON.stringify(d.ignoredDates));
      t.ok(C.shouldPrompt(d), '应弹卡');
    }},
    { name: '⑰ 一条消息里三个时间：发布 / 截止 / 事件', fn: function (C, t) {
      var txt = '【答辩通知】定于12月5日（周六）上午9点举行毕业论文答辩，请12月1日前提交答辩材料。\n教务办公室\n2026年11月27日';
      var d = C.parse(txt, '2026-11-27T21:00:00+08:00');
      t.eq(d.kind, 'project', 'kind');
      t.eq(d.deadline, '2026-11-30T23:59:00+08:00', 'deadline（"12/1前"= 11/30 23:59）');
      var labels = (d.alternatives || []).map(function (a) { return a.label; });
      t.ok(labels.indexOf('12/5') >= 0, '12/5 应作为备选事件时间：' + JSON.stringify(labels));
      t.eq(labels.length, 1, '（周六）只是注解，不该多出一个 11/28');
      t.eq(d.location, null, '落款的"教务办公室"不是地点');
      t.ok(JSON.stringify(d.ignoredDates).indexOf('11/27') >= 0, '落款 11/27 应被排除');
    }},
    { name: '⑲ 晚6:30-9:00 是 18:30-21:00，不是早上', fn: function (C, t) {
      var txt = '本学期第二次课题组组会定在11月19日（本周四）晚6:30-9:00进行，地点教九227，主题为学术汇报。课题组全体同学均需参加。';
      var d = C.parse(txt, '2026-11-18T10:00:00+08:00');
      t.eq(d.start, '2026-11-19T18:30:00+08:00', 'start');
      t.eq(d.end, '2026-11-19T21:00:00+08:00', 'end');
      t.eq(d.kind, 'point', 'kind');
      t.eq(d.location, '教九227', 'location');
      t.eq(d.title, '课题组组会', 'title');
    }},
    { name: '⑳ 只有时刻没有日期，时间段也要对', fn: function (C, t) {
      var d = C.parse('下午2点到4点开会', '2026-11-18T10:00:00+08:00');
      t.eq(d.start, '2026-11-18T14:00:00+08:00', 'start');
      t.eq(d.end, '2026-11-18T16:00:00+08:00', 'end');
      var e = C.parse('18:30-21:00 开会', '2026-11-18T10:00:00+08:00');
      t.eq(e.start, '2026-11-18T18:30:00+08:00', '24h start');
      t.eq(e.end, '2026-11-18T21:00:00+08:00', '24h end');
    }},
    { name: '㉑ 报名期「11.26—12.2」→ 截止 12/1 23:59', fn: function (C, t) {
      var txt = '📢 指导 | 启真探业训练营第5-7期：汽车制造、人工智能、国企央企训练营\n' +
        '📝 报名：11月26日—12月2日，扫码填信息并勾选意向专场，每场约50人。\n' +
        '📅 时间：汽车制造12/4起｜国企央企12/11起｜人工智能12/18起，均于12/25结营。';
      var d = C.parse(txt, '2026-11-28T00:16:00+08:00');
      t.eq(d.kind, 'project', 'kind');
      t.eq(d.deadline, '2026-12-01T23:59:00+08:00', 'deadline');
      t.eq(d.title, '启真探业训练营第5-7期', 'title');
      var labels = (d.alternatives || []).map(function (a) { return a.label; });
      t.ok(labels.indexOf('12/4') >= 0, '12/4 作为备选：' + JSON.stringify(labels));
      t.ok(labels.indexOf('11/26') < 0, '报名开始日不该混进备选');
    }},
    { name: '⑱ 普通消息不被"方案"两个字带偏', fn: function (C, t) {
      var d = C.parse('明天下午3点开组会，讨论一下开题方案', '2026-11-27T21:00:00+08:00');
      t.eq(d.kind, 'point', 'kind');
      t.eq(d.start, '2026-11-28T15:00:00+08:00', 'start');
    }}
  ];
});
