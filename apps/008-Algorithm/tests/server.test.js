const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { createServer } = require('../server.js');

async function start(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'algo-'));
  fs.mkdirSync(path.join(root, 'src'));
  fs.writeFileSync(path.join(root, 'index.html'), '<h1>hi</h1>');
  fs.writeFileSync(path.join(root, '.env'), 'SECRET=1');
  fs.writeFileSync(path.join(root, 'src/topics-meta.js'), '// 註解\nLab.meta = {"http":{"title":"舊名稱","keywords":["HTTP"]}};\n');
  const server = createServer(root);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => { server.close(); fs.rmSync(root, { recursive: true, force: true }); });
  const { port } = server.address();
  const request = (method, url, { body, headers = {} } = {}) =>
    new Promise((resolve, reject) => {
      const req = http.request({ host: '127.0.0.1', port, method, path: url, headers }, (res) => {
        let data = '';
        res.on('data', (c) => (data += c));
        res.on('end', () => resolve({ status: res.statusCode, body: data }));
      });
      req.on('error', reject);
      req.end(body);
    });
  const save = (id, data, headers = {}) =>
    request('PUT', `/api/topics/${id}`, { body: JSON.stringify(data), headers: { 'Content-Type': 'application/json', ...headers } });
  const file = () => fs.readFileSync(path.join(root, 'src/topics-meta.js'), 'utf8');
  return { port, request, save, file };
}

test('提供靜態檔案與編輯功能偵測', async (t) => {
  const { request } = await start(t);
  assert.strictEqual((await request('GET', '/')).body, '<h1>hi</h1>');
  assert.strictEqual((await request('GET', '/?v=2')).status, 200);
  assert.deepStrictEqual(JSON.parse((await request('GET', '/api/editor')).body), { editable: true });
});

test('不提供隱藏檔與專案外的檔案', async (t) => {
  const { request } = await start(t);
  for (const url of ['/.env', '/%2e%2e/%2e%2e/etc/hosts', '/..%2f..%2fetc%2fhosts', '/nope.js']) {
    assert.strictEqual((await request('GET', url)).status, 404, url);
  }
});

test('儲存名稱與標籤：寫進資料檔，並去除空白與重複', async (t) => {
  const { save, file } = await start(t);
  const res = await save('http', { title: '  新名稱 ', keywords: ['GET', ' GET ', '', 'POST'] });
  assert.strictEqual(res.status, 200);
  assert.deepStrictEqual(JSON.parse(res.body), { title: '新名稱', keywords: ['GET', 'POST'] });
  const saved = JSON.parse(file().slice(file().indexOf('Lab.meta = ') + 11).trim().replace(/;$/, ''));
  assert.deepStrictEqual(saved.http, { title: '新名稱', keywords: ['GET', 'POST'] });
  assert.ok(file().startsWith('// 註解\n'));
});

test('拒絕不合法的內容，檔案不變', async (t) => {
  const { save, file } = await start(t);
  const before = file();
  const good = { title: 'x', keywords: [] };
  assert.strictEqual((await save('http', { title: '  ', keywords: [] })).status, 400);
  assert.strictEqual((await save('http', { title: 'x'.repeat(61), keywords: [] })).status, 400);
  assert.strictEqual((await save('http', { title: 'x', keywords: 'GET' })).status, 400);
  assert.strictEqual((await save('http', { title: 'x', keywords: [1] })).status, 400);
  assert.strictEqual((await save('unknown', good)).status, 404);
  assert.strictEqual((await save('__proto__', good)).status, 404);
  assert.strictEqual(file(), before);
});

test('拒絕其他網站發出的寫入請求', async (t) => {
  const { save, request, file, port } = await start(t);
  const before = file();
  const good = { title: 'x', keywords: [] };
  assert.strictEqual((await save('http', good, { Origin: 'https://evil.example' })).status, 403);
  assert.strictEqual((await save('http', good, { Host: 'evil.example' })).status, 403);
  assert.strictEqual((await save('http', good, { 'Content-Type': 'text/plain' })).status, 415);
  assert.strictEqual(file(), before);
  assert.strictEqual((await save('http', good, { Origin: `http://localhost:${port}`, Host: `localhost:${port}` })).status, 200);
});

test('儲存修改過的內文，空白內容被拒絕', async (t) => {
  const { save, file } = await start(t);
  const data = { title: '名稱', keywords: [], text: { 原文: '新的文字\n第二行' } };
  const res = await save('http', data);
  assert.strictEqual(res.status, 200);
  assert.deepStrictEqual(JSON.parse(res.body), data);
  assert.match(file(), /新的文字\\n第二行/);
  const before = file();
  for (const text of [{ 原文: '  ' }, { 原文: 1 }, ['x'], 'x']) {
    assert.strictEqual((await save('http', { title: '名稱', keywords: [], text })).status, 400);
  }
  assert.strictEqual(file(), before);
});
