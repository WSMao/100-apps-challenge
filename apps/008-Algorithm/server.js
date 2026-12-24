// 本機編輯工具：提供靜態檔案，並讓網頁把主題名稱與標籤寫回 src/topics-meta.js。
// 只監聽本機；上線時只需部署靜態檔案，不需要這支程式。
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.json': 'application/json', '.md': 'text/plain' };
const MARK = 'Lab.meta = ';

function clean(input) {
  const { title, keywords } = input || {};
  if (typeof title !== 'string' || !Array.isArray(keywords) || keywords.some((k) => typeof k !== 'string')) return null;
  const name = title.trim();
  const tags = [...new Set(keywords.map((k) => k.trim()).filter(Boolean))];
  if (!name || name.length > 60 || tags.length > 20 || tags.some((k) => k.length > 30)) return null;
  const result = { title: name, keywords: tags };
  if (input.text !== undefined) {
    if (!input.text || typeof input.text !== 'object' || Array.isArray(input.text)) return null;
    const entries = Object.entries(input.text);
    const valid = entries.length <= 300 && entries.every(([from, to]) =>
      from.length <= 2000 && typeof to === 'string' && to.trim() && to.length <= 2000);
    if (!valid) return null;
    result.text = input.text;
  }
  return result;
}

function createServer(root) {
  const base = path.resolve(root);
  const metaFile = path.join(base, 'src/topics-meta.js');

  const send = (res, status, body, type = 'application/json') => {
    res.writeHead(status, { 'Content-Type': `${type}; charset=utf-8`, 'Cache-Control': 'no-store' });
    res.end(body);
  };
  const fail = (res, status, error) => send(res, status, JSON.stringify({ error }));

  // 防止其他網頁或改過的網域指到本機來寫檔
  const isLocal = (req) => {
    const { port } = req.socket.address();
    const hosts = [`localhost:${port}`, `127.0.0.1:${port}`];
    const { host, origin } = req.headers;
    return hosts.includes(host) && (!origin || origin === `http://${host}`);
  };

  function save(req, res, id) {
    if (!isLocal(req)) return fail(res, 403, '只接受本機的請求');
    if (!String(req.headers['content-type']).startsWith('application/json')) return fail(res, 415, '需要 JSON');
    let body = '';
    req.setEncoding('utf8');
    req.on('data', (chunk) => {
      body += chunk;
      if (body.length > 300000) req.destroy();
    });
    req.on('end', () => {
      let data;
      try {
        data = clean(JSON.parse(body));
      } catch {
        data = null;
      }
      if (!data) return fail(res, 400, '內容格式不符（名稱 1～60 字、標籤最多 20 個且各 30 字內、內文不可空白）');
      try {
        const source = fs.readFileSync(metaFile, 'utf8');
        const at = source.indexOf(MARK);
        const meta = JSON.parse(source.slice(at + MARK.length).trim().replace(/;$/, ''));
        if (!Object.hasOwn(meta, id)) return fail(res, 404, '找不到主題');
        meta[id] = data;
        // 先寫暫存檔再改名，避免寫到一半壞掉
        fs.writeFileSync(`${metaFile}.tmp`, `${source.slice(0, at)}${MARK}${JSON.stringify(meta, null, 2)};\n`);
        fs.renameSync(`${metaFile}.tmp`, metaFile);
        send(res, 200, JSON.stringify(data));
      } catch (error) {
        console.error(error);
        fail(res, 500, '資料檔讀寫失敗');
      }
    });
  }

  function serveFile(res, pathname) {
    const relative = pathname === '/' ? 'index.html' : pathname.slice(1);
    const file = path.resolve(base, relative);
    const hidden = path.relative(base, file).split(path.sep).some((part) => part.startsWith('.'));
    if (!file.startsWith(base + path.sep) || hidden) return fail(res, 404, 'not found');
    fs.readFile(file, (error, content) => {
      if (error) return fail(res, 404, 'not found');
      send(res, 200, content, TYPES[path.extname(file)] || 'application/octet-stream');
    });
  }

  return http.createServer((req, res) => {
    let pathname;
    try {
      pathname = decodeURIComponent(req.url.split('?')[0]);
    } catch {
      return fail(res, 400, 'bad url');
    }
    const topic = pathname.match(/^\/api\/topics\/([\w-]+)$/);
    if (topic && req.method === 'PUT') return save(req, res, topic[1]);
    if (req.method !== 'GET') return fail(res, 405, 'method not allowed');
    if (pathname === '/api/editor') return send(res, 200, JSON.stringify({ editable: true }));
    serveFile(res, pathname);
  });
}

module.exports = { createServer };

if (require.main === module) {
  const port = Number(process.env.PORT) || 5180;
  createServer(__dirname).listen(port, '127.0.0.1', () => console.log(`http://localhost:${port} （可編輯模式）`));
}
