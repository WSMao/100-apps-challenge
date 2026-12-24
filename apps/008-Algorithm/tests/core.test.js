const test = require('node:test');
const assert = require('node:assert');
const Lab = require('../src/core.js');
Lab.meta = require('./meta.fixture.js');
['http', 'rsa', 'api-key', 'oauth', 'passkey', 'e2ee'].forEach((id) => require(`../src/topics/${id}.js`));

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
  assert.deepStrictEqual(Lab.filterTopics('公鑰', '全部').map((t) => t.id), ['rsa', 'passkey', 'e2ee']);
});

test('搜尋：分類與關鍵字同時生效', () => {
  assert.deepStrictEqual(Lab.filterTopics('', '網路通訊').map((t) => t.id), ['http']);
  assert.deepStrictEqual(Lab.filterTopics('oauth', '網路通訊'), []);
});

test('每個主題的每種情境，步驟都指向存在的角色且有說明', () => {
  assert.strictEqual(Lab.topics.length, 6);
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
  assert.deepStrictEqual(ids('default'), ['http', 'rsa', 'api-key', 'oauth', 'passkey', 'e2ee']);
  assert.deepStrictEqual(ids('newest'), ['e2ee', 'passkey', 'oauth', 'api-key', 'rsa', 'http']);
  assert.deepStrictEqual(ids('title').filter((id) => id !== 'rsa' && id !== 'e2ee'), ['api-key', 'http', 'oauth', 'passkey']);
  const categories = Lab.sortTopics(all, 'category').map((t) => t.category);
  assert.strictEqual(categories.filter((c, i) => c !== categories[i - 1]).length, new Set(categories).size);
  const counts = Lab.sortTopics(all, 'steps').map(Lab.stepCount);
  assert.deepStrictEqual(counts, [...counts].sort((a, b) => a - b));
  assert.deepStrictEqual(all.map((t) => t.id), ['http', 'rsa', 'api-key', 'oauth', 'passkey', 'e2ee']);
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

test('Passkey：可用中英文與生物辨識找到', () => {
  for (const q of ['passkey', '通行金鑰', '指紋', '臉部', '免密碼']) {
    assert.ok(Lab.filterTopics(q, '全部').some((t) => t.id === 'passkey'), q);
  }
});

test('Passkey 情境：伺服器只收到公鑰與簽章，釣魚網站拿不到簽章', () => {
  const topic = Lab.topics.find((t) => t.id === 'passkey');
  const toServer = (flow) => topic.steps({ flow }).filter((s) => s.from === 'device' && s.to === 'server');
  assert.match(toServer('register').map((s) => s.code).join(), /publicKey/);
  assert.match(toServer('login').map((s) => s.code).join(), /signature/);
  for (const flow of ['register', 'login']) {
    assert.doesNotMatch(toServer(flow).map((s) => s.code).join(), /privateKey|fingerprint|faceData/);
  }
  assert.ok(!topic.steps({ flow: 'phishing' }).some((s) => /signature:/.test(s.code)));
});

test('播放速度：倍率越高換步越快，超出範圍或空值回到合理值', () => {
  assert.strictEqual(Lab.stepDelay(1), 3500);
  assert.strictEqual(Lab.stepDelay(2), 1750);
  assert.strictEqual(Lab.stepDelay(0.5), 7000);
  assert.strictEqual(Lab.speed(9), 2.25);
  assert.strictEqual(Lab.speed(2.25), 2.25);
  assert.strictEqual(Lab.speed(0.1), 0.25);
  assert.strictEqual(Lab.speed(0.25), 0.25);
  assert.strictEqual(Lab.speed(null), 1);
  assert.strictEqual(Lab.speed('abc'), 1);
});

test('Passkey 先備知識：裝置、解鎖方式、網站三個條件，且搜尋得到', () => {
  const { intro } = Lab.topics.find((t) => t.id === 'passkey');
  const text = intro.items.join(' ');
  for (const word of [/iOS/, /Android/, /Windows/, /螢幕解鎖密碼/, /網站/]) assert.match(text, word);
  assert.deepStrictEqual(Lab.filterTopics('Windows Hello', '全部').map((t) => t.id), ['passkey']);
});

test('Passkey：說明為什麼需要它（免密碼，也防外洩與釣魚），且搜尋得到', () => {
  const { why } = Lab.topics.find((t) => t.id === 'passkey');
  for (const word of [/解鎖密碼/, /不會傳給網站/, /簽章/, /重複使用/, /外洩/, /釣魚/]) assert.match(why, word);
  assert.ok(Lab.filterTopics('為什麼需要', '全部').some((t) => t.id === 'passkey'));
});

test('Passkey 同步情境：私鑰加密後才進 iCloud 鑰匙圈，網站只收到簽章', () => {
  const topic = Lab.topics.find((t) => t.id === 'passkey');
  assert.ok(topic.options[0].choices.some(([value]) => value === 'sync'));
  const steps = topic.steps({ flow: 'sync' });
  const sent = (to) => steps.filter((s) => s.to === to && s.from !== to).map((s) => s.code).join();
  assert.match(sent('icloud'), /encrypted/);
  assert.match(sent('server'), /signature/);
  assert.doesNotMatch(sent('server'), /privateKey/);
  const names = topic.actors.filter((a) => !a.only || a.only({ flow: 'sync' })).map((a) => a.name);
  assert.deepStrictEqual(names, ['使用者', 'iPhone', 'iCloud 鑰匙圈', 'Mac', '網站伺服器']);
});

test('端對端加密：伺服器只轉送密文；只有傳輸加密時伺服器看得到原文', () => {
  const topic = Lab.topics.find((t) => t.id === 'e2ee');
  const codes = (flow, match) => topic.steps({ flow }).filter(match).map((s) => s.code).join(' ');
  const throughServer = (s) => s.from === 'server' || s.to === 'server';
  assert.doesNotMatch(codes('e2e', throughServer), /晚上七點見|privateKey/);
  assert.match(codes('transit', (s) => s.from === 'server' && s.to === 'server'), /晚上七點見/);
  assert.ok(topic.actors.find((a) => a.id === 'server').cloud);
  assert.ok(Lab.filterTopics('端對端', '加密與安全').some((t) => t.id === 'e2ee'));
});

test('主題連結：內文提到別的主題就可點過去，不連自己、同一段同一主題只連一次', () => {
  const links = (text, self) => Lab.linkify(text, self).filter((p) => p.id).map((p) => [p.text, p.id]);
  assert.deepStrictEqual(links('採端對端加密，蘋果也讀不到裡面的私鑰。', 'passkey'), [['端對端加密', 'e2ee'], ['私鑰', 'rsa']]);
  assert.deepStrictEqual(links('公鑰和私鑰', 'passkey'), [['公鑰', 'rsa']]);
  assert.deepStrictEqual(links('端對端加密用到公鑰', 'rsa'), [['端對端加密', 'e2ee']]);
  assert.deepStrictEqual(links('路上用 HTTPS 保護', 'e2ee'), [['HTTPS', 'http']]);
  assert.strictEqual(Lab.linkify('沒有提到任何主題', 'http').map((p) => p.text).join(''), '沒有提到任何主題');
  for (const t of Lab.topics) assert.ok(t.terms?.length, t.id);
});
