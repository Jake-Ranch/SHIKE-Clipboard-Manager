/* 163 SMTP 直发测试（零依赖，raw TLS） */
const tls = require('tls');

/* 用法：设置环境变量后运行
 *   PowerShell:  $env:SHIKE_USER='you@163.com'; $env:SHIKE_PASS='授权码'; node test-mail.js
 *   或 bash:      SHIKE_USER=you@163.com SHIKE_PASS=授权码 node test-mail.js
 */
const HOST = process.env.SHIKE_HOST || 'smtp.163.com', PORT = +process.env.SHIKE_PORT || 465;
const USER = process.env.SHIKE_USER || '';
const PASS = process.env.SHIKE_PASS || '';
const TO = process.env.SHIKE_TO || USER;
if (!USER || !PASS) { console.log('缺少 SHIKE_USER / SHIKE_PASS 环境变量'); process.exit(1); }

function b64(s) { return Buffer.from(s, 'utf8').toString('base64'); }
function encSubject(s) { return '=?UTF-8?B?' + b64(s) + '?='; }

function run() {
  return new Promise((resolve, reject) => {
    const sock = tls.connect({ host: HOST, port: PORT, servername: HOST }, () => {});
    let buf = '';
    const steps = [];
    let i = 0;

    const script = [
      { send: 'EHLO shike.local', expect: 250 },
      { send: 'AUTH LOGIN', expect: 334 },
      { send: b64(USER), expect: 334 },
      { send: b64(PASS), expect: 235 },
      { send: 'MAIL FROM:<' + USER + '>', expect: 250 },
      { send: 'RCPT TO:<' + TO + '>', expect: 250 },
      { send: 'DATA', expect: 354 },
      { send: null, expect: 250 },   // 正文单独拼
      { send: 'QUIT', expect: 221 }
    ];

    sock.setEncoding('utf8');
    sock.on('data', (chunk) => {
      buf += chunk;
      const lines = buf.split('\r\n');
      buf = lines.pop();
      const last = lines[lines.length - 1] || '';
      if (!/^\d{3} /.test(last)) return;
      const code = parseInt(last.slice(0, 3), 10);
      if (code >= 400) { sock.end(); return reject(new Error('SMTP ' + code + ' at step ' + i + ': ' + last)); }
      next();
    });
    sock.on('error', reject);

    function next() {
      if (i >= script.length) { sock.end(); return; }
      const st = script[i++];
      if (st.send === null) {
        const body = [
          'From: =?UTF-8?B?' + b64('拾刻') + '?= <' + USER + '>',
          'To: <' + TO + '>',
          'Subject: ' + encSubject('拾刻 · 163 发信测试'),
          'MIME-Version: 1.0',
          'Content-Type: text/html; charset=UTF-8',
          'Content-Transfer-Encoding: base64',
          '',
          b64('<p>163 SMTP 直发成功。</p><p>如果你看到这封，说明授权码和 SMTP 都通了。</p><p>—— 拾刻</p>')
        ].join('\r\n');
        sock.write(body + '\r\n.\r\n');
        return;
      }
      sock.write(st.send + '\r\n');
      if (st.send === 'QUIT') { setTimeout(() => resolve('sent'), 800); }
    }
  });
}

run().then(r => { console.log('OK', r); process.exit(0); })
     .catch(e => { console.log('FAIL', e.message); process.exit(1); });
