/* 把多文件版本打成一个自包含的 html（样式/脚本/梗图全部内联） */
const fs = require('fs'), path = require('path');
const dir = __dirname;
const read = f => fs.readFileSync(path.join(dir, f), 'utf8');
const b64 = f => 'data:image/png;base64,' + fs.readFileSync(path.join(dir, f)).toString('base64');

const memes = ['01', '02', '03', '04', '05', '06'];
const memeData = {};
memes.forEach(id => { memeData[id] = b64('memes/' + id + '.png'); });

let html = read('index.html');
html = html.replace('<link rel="manifest" href="manifest.json">\n', '');
html = html.replace('<link rel="stylesheet" href="styles.css">', '<style>\n' + read('styles.css') + '\n</style>');
html = html.replace(/<script>[\s\S]*?navigator\.serviceWorker[\s\S]*?<\/script>\n/, '');
html = html.replace('<script src="core.js"></script>',
  '<script>window.__MEME_DATA__ = ' + JSON.stringify(memeData) + ';</script>\n<script>\n' + read('core.js') + '\n</script>');
html = html.replace('<script src="tests.js"></script>', '<script>\n' + read('tests.js') + '\n</script>');
html = html.replace('<script src="app.js"></script>', '<script>\n' + read('app.js') + '\n</script>');
html = html.replace('<title>拾刻 · 剪贴板事件时间轴</title>', '<title>拾刻 · 剪贴板事件时间轴（单文件版）</title>');

const out = path.join(dir, '..', '拾刻.html');
fs.writeFileSync(out, html, 'utf8');
console.log('built', out, (html.length / 1024).toFixed(0) + ' KB');
