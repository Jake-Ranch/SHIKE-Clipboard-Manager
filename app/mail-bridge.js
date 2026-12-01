/* 拾刻 · 163 发信网关
 * 浏览器不能直连 SMTP，所以用这 100 行做中转。
 * 用法：node mail-bridge.js   （默认 http://127.0.0.1:5433/send）
 * 密码只从 mail-config.json 或环境变量 SHIKE_SMTP_PASS 读，绝不写进网页。
 */
const http = require('http'), fs = require('fs'), path = require('path'), tls = require('tls');

let CFG = { host: 'smtp.163.com', port: 465, user: '', pass: '', from: '', port_http: 5433 };
try { Object.assign(CFG, JSON.parse(fs.readFileSync(path.join(__dirname, 'mail-config.json'), 'utf8'))); } catch (e) { }
if (process.env.SHIKE_SMTP_PASS) CFG.pass = process.env.SHIKE_SMTP_PASS;
CFG.from = CFG.from || CFG.user;

const b64 = s => Buffer.from(String(s), 'utf8').toString('base64');
const enc = s => '=?UTF-8?B?' + b64(s) + '?=';

function sendSMTP({ to, subject, html }) {
  return new Promise((resolve, reject) => {
    if (!CFG.user || !CFG.pass) return reject(new Error('缺少账号或授权码（mail-config.json）'));
    const sock = tls.connect({ host: CFG.host, port: CFG.port, servername: CFG.host }, () => { });
    let buf = '', step = 0, done = false;

    const steps = [
      { send: 'EHLO shike.local', code: 250 },
      { send: 'AUTH LOGIN', code: 334 },
      { send: b64(CFG.user), code: 334 },
      { send: b64(CFG.pass), code: 235 },
      { send: 'MAIL FROM:<' + CFG.from + '>', code: 250 },
      { send: 'RCPT TO:<' + to + '>', code: 250 },
      { send: 'DATA', code: 354 },
      { send: null, code: 250 },
      { send: 'QUIT', code: 221 }
    ];

    const fail = e => { try { sock.destroy(); } catch (_) { } reject(e); };

    sock.setEncoding('utf8');
    sock.on('error', fail);
    sock.setTimeout(20000, () => fail(new Error('SMTP 超时')));

    sock.on('data', chunk => {
      buf += chunk;
      const lines = buf.split('\r\n');
      buf = lines.pop();
      const last = lines[lines.length - 1] || '';
      if (!/^\d{3} /.test(last)) return;
      const code = parseInt(last.slice(0, 3), 10);
      if (code >= 400) return fail(new Error('SMTP ' + code + ': ' + last));
      next();
    });

    function next() {
      if (done) return;
      if (step >= steps.length) { done = true; return resolve('sent'); }
      const st = steps[step++];
      if (st.send === null) {
        const body = [
          'From: ' + enc('拾刻') + ' <' + CFG.from + '>',
          'To: <' + to + '>',
          'Subject: ' + enc(subject),
          'MIME-Version: 1.0',
          'Content-Type: text/html; charset=UTF-8',
          'Content-Transfer-Encoding: base64',
          '',
          b64(html)
        ].join('\r\n');
        sock.write(body + '\r\n.\r\n');
        return;
      }
      sock.write(st.send + '\r\n');
      if (st.send === 'QUIT') { done = true; setTimeout(() => resolve('sent'), 500); }
    }
  });
}

const server = http.createServer((req, res) => {
  const cors = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type'
  };
  if (req.method === 'OPTIONS') { res.writeHead(204, cors); return res.end(); }
  if (req.method !== 'POST' || req.url.split('?')[0] !== '/send') {
    res.writeHead(404, Object.assign({ 'Content-Type': 'application/json' }, cors));
    return res.end(JSON.stringify({ ok: false, error: 'not found' }));
  }
  let body = '';
  req.on('data', c => { body += c; if (body.length > 2e6) req.destroy(); });
  req.on('end', () => {
    let p;
    try { p = JSON.parse(body || '{}'); } catch (e) { p = null; }
    if (!p || !p.to) {
      res.writeHead(400, Object.assign({ 'Content-Type': 'application/json' }, cors));
      return res.end(JSON.stringify({ ok: false, error: 'need {to, subject, message}' }));
    }
    const html = '<div style="font:15px/1.7 \'Microsoft YaHei\',sans-serif;color:#241F1B">' +
      String(p.message || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/\n/g, '<br>') +
      (p.meme ? '<br><img src="' + String(p.meme).replace(/"/g, '') + '" width="480" style="border-radius:12px">' : '') +
      '</div><p style="color:#8C7B69;font:12px sans-serif">—— 拾刻</p>';
    sendSMTP({ to: p.to, subject: p.subject || '拾刻提醒', html })
      .then(r => {
        res.writeHead(200, Object.assign({ 'Content-Type': 'application/json' }, cors));
        res.end(JSON.stringify({ ok: true, result: r }));
        console.log('[sent]', p.to, '|', p.subject);
      })
      .catch(e => {
        res.writeHead(500, Object.assign({ 'Content-Type': 'application/json' }, cors));
        res.end(JSON.stringify({ ok: false, error: e.message }));
        console.log('[fail]', p.to, '|', e.message);
      });
  });
});

server.listen(CFG.port_http, '127.0.0.1', () => {
  console.log('拾刻发信网关 → http://127.0.0.1:' + CFG.port_http + '/send');
  console.log('账号：' + (CFG.user || '(未配置)') + '  授权码：' + (CFG.pass ? '已配置' : '缺失'));
});
