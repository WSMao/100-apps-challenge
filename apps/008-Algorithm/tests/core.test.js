const test = require('node:test');
const assert = require('node:assert');
const Lab = require('../src/core.js');
Lab.meta = require('./meta.fixture.js');
['http', 'rsa', 'api-key', 'oauth'].forEach((id) => require(`../src/topics/${id}.js`));

test('RSA 教學參數：加密後可用私鑰解回原數字', () => {
  const { n, e, d } = Lab.rsa;
  for (const m of [0, 1, 42, 65, n - 1]) {
    assert.strictEqual(Lab.modPow(Lab.modPow(m, e, n), d, n), m);
  }
});

test('RSA 教學範例：65 加密為 2790', () => {
  assert.strictEqual(Lab.modPow(65, Lab.rsa.e, Lab.rsa.n), 2790);
});

test('搜尋：比對標題與關鍵字，不分大小寫', () => {
  assert.deepStrictEqual(Lab.filterTopics('oauth', '全部').map((t) => t.id), ['oauth']);
  assert.deepStrictEqual(Lab.filterTopics('公鑰', '全部').map((t) => t.id), ['rsa']);
});

test('搜尋：分類與關鍵字同時生效', () => {
  assert.deepStrictEqual(Lab.filterTopics('', '網路通訊').map((t) => t.id), ['http']);
  assert.deepStrictEqual(Lab.filterTopics('oauth', '網路通訊'), []);
});

test('每個主題的每種情境，步驟都指向存在的角色且有說明', () => {
  assert.strictEqual(Lab.topics.length, 4);
  for (const topic of Lab.topics) {
    const ids = topic.actors.map((a) => a.id);
    for (const combo of Lab.optionCombos(topic)) {
      const steps = topic.steps(combo);
      assert.ok(steps.length > 1, topic.id);
      for (const s of steps) {
        assert.ok(ids.includes(s.from) && ids.includes(s.to), `${topic.id}: ${s.title}`);
        assert.ok(s.title && s.text, topic.id);
      }
    }
  }
});

test('API key 情境：已撤銷回 401、權限不足回 403', () => {
  const topic = Lab.topics.find((t) => t.id === 'api-key');
  const last = (state) => topic.steps({ service: 'github', state }).at(-1).code;
  assert.match(last('ok'), /200/);
  assert.match(last('revoked'), /401/);
  assert.match(last('scope'), /403/);
});

test('自動播放：播到尾停止，循環模式回到第一步', () => {
  assert.strictEqual(Lab.nextStep(0, 3, false), 1);
  assert.strictEqual(Lab.nextStep(2, 3, false), null);
  assert.strictEqual(Lab.nextStep(2, 3, true), 0);
});

test('主題與角色使用的圖示都有對應的 SVG', () => {
  require('../src/icons.js');
  for (const topic of Lab.topics) {
    for (const name of [topic.icon, ...topic.actors.map((a) => a.icon)]) {
      assert.ok(Lab.icons[name], `${topic.id}: ${name}`);
    }
  }
});

test('搜尋：內文（步驟說明、重點）也找得到', () => {
  const ids = (q) => Lab.filterTopics(q, '全部').map((t) => t.id);
  assert.deepStrictEqual(ids('電話簿'), ['http']);
  assert.deepStrictEqual(ids('invalid_grant'), ['oauth']);
  assert.deepStrictEqual(ids('分解回兩個質數'), ['rsa']);
});

test('篩選：標籤可與分類、關鍵字同時生效', () => {
  const ids = (q, c, tag) => Lab.filterTopics(q, c, tag).map((t) => t.id);
  assert.deepStrictEqual(ids('', '全部', '金鑰'), ['rsa', 'api-key']);
  assert.deepStrictEqual(ids('', '身分與授權', '金鑰'), ['api-key']);
  assert.deepStrictEqual(ids('oauth', '全部', '金鑰'), []);
  assert.ok(Lab.allTags().includes('OAuth'));
  assert.strictEqual(new Set(Lab.allTags()).size, Lab.allTags().length);
});

test('排序：預設、最新、名稱、分類、步驟數，且不改動原清單', () => {
  const all = Lab.filterTopics('', '全部');
  const ids = (key) => Lab.sortTopics(all, key).map((t) => t.id);
  assert.deepStrictEqual(ids('default'), ['http', 'rsa', 'api-key', 'oauth']);
  assert.deepStrictEqual(ids('newest'), ['oauth', 'api-key', 'rsa', 'http']);
  assert.deepStrictEqual(ids('title').filter((id) => id !== 'rsa'), ['api-key', 'http', 'oauth']);
  const categories = Lab.sortTopics(all, 'category').map((t) => t.category);
  assert.strictEqual(categories.filter((c, i) => c !== categories[i - 1]).length, new Set(categories).size);
  const counts = Lab.sortTopics(all, 'steps').map(Lab.stepCount);
  assert.deepStrictEqual(counts, [...counts].sort((a, b) => a - b));
  assert.deepStrictEqual(all.map((t) => t.id), ['http', 'rsa', 'api-key', 'oauth']);
});

test('實際的資料檔：每個主題都有名稱與標籤', () => {
  const fixture = Lab.meta;
  require('../src/topics-meta.js');
  const real = Lab.meta;
  Lab.meta = fixture;
  for (const { id } of Lab.topics) {
    assert.ok(real[id]?.title, id);
    assert.ok(Array.isArray(real[id].keywords), id);
  }
});

test('修改過的內文：顯示、搜尋、分類篩選都用新文字', () => {
  const http = Lab.topics.find((t) => t.id === 'http');
  http.text = { 網路通訊: '網路', '瀏覽器拿到資料': 'x', '電腦只認得 IP 位址，所以先問 DNS：「api.example.com 在哪裡？」': '獨一無二的新說明' };
  try {
    assert.strictEqual(Lab.tx(http, '網路通訊'), '網路');
    assert.strictEqual(Lab.tx(http, '沒改過'), '沒改過');
    assert.deepStrictEqual(Lab.filterTopics('獨一無二', '全部').map((t) => t.id), ['http']);
    assert.deepStrictEqual(Lab.filterTopics('', '網路').map((t) => t.id), ['http']);
  } finally {
    delete http.text;
  }
});
