#!/usr/bin/env node
/* 拾刻 · Node 端测试跑批：node tools/run-tests.js */
const path = require('path');
const appDir = path.join(__dirname, '..', 'app');
const C = require(path.join(appDir, 'core.js'));
const tests = require(path.join(appDir, 'tests.js'));

let pass = 0;
const fails = [];
for (const tc of tests) {
  const t = {
    eq(a, b, m) { if (a !== b) throw new Error((m || '') + ' 期望 ' + JSON.stringify(b) + '，实际 ' + JSON.stringify(a)); },
    ok(v, m) { if (!v) throw new Error(m || '断言失败'); }
  };
  try { tc.fn(C, t); pass++; } catch (e) { fails.push(tc.name + ' -> ' + e.message); }
}
console.log('拾刻自检 ' + pass + '/' + tests.length);
fails.forEach(f => console.log('  FAIL ' + f));
process.exit(fails.length ? 1 : 0);
