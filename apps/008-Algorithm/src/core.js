// 純邏輯：主題註冊、搜尋、RSA 教學運算。瀏覽器與 Node 測試共用。
(function () {
  const Lab = { topics: [] };

  // 名稱與標籤放在 topics-meta.js，註冊時合併進主題
  Lab.meta = {};
  Lab.register = (topic) => Lab.topics.push({ ...topic, ...Lab.meta[topic.id] });

  // 教學用小質數，真實 RSA 使用 2048 bit 以上
  Lab.rsa = { p: 61, q: 53, n: 3233, e: 17, d: 2753 };

  Lab.modPow = (base, exp, mod) => {
    let result = 1;
    let b = base % mod;
    for (let k = exp; k > 0; k = Math.floor(k / 2)) {
      if (k % 2 === 1) result = (result * b) % mod;
      b = (b * b) % mod;
    }
    return result;
  };

  // 網頁上改過的文字以「原文 → 新文字」記錄在各主題的 text
  Lab.tx = (topic, original) => (topic.text && Object.hasOwn(topic.text, original) ? topic.text[original] : original);

  // 可搜尋的內容：主題、標籤（分類與關鍵字）、內文（各情境的步驟與重點）
  const searchText = (t) => {
    const steps = Lab.optionCombos(t).flatMap((combo) => t.steps(combo));
    const intro = t.intro ? [t.intro.title, ...t.intro.items] : [];
    const content = [t.summary, t.why || '', t.category, ...intro, ...t.takeaways, ...steps.flatMap((s) => [s.title, s.text, s.code || ''])];
    return [t.title, ...t.keywords, ...content.map((s) => Lab.tx(t, s))]
      .join(' ')
      .toLowerCase();
  };

  Lab.filterTopics = (query, category, tag = '') => {
    const q = query.trim().toLowerCase();
    return Lab.topics.filter((t) => {
      if (category !== '全部' && Lab.tx(t, t.category) !== category) return false;
      if (tag && !t.keywords.includes(tag)) return false;
      return searchText(t).includes(q);
    });
  };

  // 主題所有情境選項的排列組合
  Lab.optionCombos = (topic) =>
    (topic.options || []).reduce(
      (combos, opt) => combos.flatMap((c) => opt.choices.map(([value]) => ({ ...c, [opt.key]: value }))),
      [{}]
    );

  const byName = (a, b) => a.localeCompare(b, 'zh-Hant');

  Lab.allTags = () => [...new Set(Lab.topics.flatMap((t) => t.keywords))].sort(byName);

  // 以第一種情境的步驟數為準
  Lab.stepCount = (topic) => topic.steps(Lab.optionCombos(topic)[0]).length;

  // 「預設」是主題加入順序
  Lab.sorts = {
    default: ['預設順序', (list) => list],
    newest: ['最新加入', (list) => list.reverse()],
    title: ['名稱', (list) => list.sort((a, b) => byName(a.title, b.title))],
    category: ['分類', (list) => list.sort((a, b) => byName(Lab.tx(a, a.category), Lab.tx(b, b.category)) || byName(a.title, b.title))],
    steps: ['步驟少到多', (list) => list.sort((a, b) => Lab.stepCount(a) - Lab.stepCount(b))],
  };
  Lab.sortTopics = (list, key) => (Lab.sorts[key] || Lab.sorts.default)[1]([...list]);

  // 自動播放的下一步；null 代表停止
  Lab.nextStep = (index, length, loop) => {
    if (index < length - 1) return index + 1;
    return loop ? 0 : null;
  };

  // 播放速度倍率，限制在拉桿範圍內；讀不到就是原速
  Lab.speed = (value) => Math.min(2.25, Math.max(0.25, Number(value) || 1));
  Lab.stepDelay = (speed) => 3500 / Lab.speed(speed);

  // 把文字切成片段；提到其他主題的詞帶上該主題 id，同一段同一主題只連第一次
  Lab.linkify = (text, selfId) => {
    const terms = Lab.topics
      .filter((t) => t.id !== selfId)
      .flatMap((t) => (t.terms || []).map((term) => ({ term, id: t.id })));
    const linked = new Set();
    const parts = [];
    let rest = text;
    while (rest) {
      let hit = null;
      for (const c of terms) {
        if (linked.has(c.id)) continue;
        const at = rest.indexOf(c.term);
        // 位置最前面的優先；同位置取較長的詞
        if (at >= 0 && (!hit || at < hit.at || (at === hit.at && c.term.length > hit.term.length))) hit = { ...c, at };
      }
      if (!hit) break;
      if (hit.at) parts.push({ text: rest.slice(0, hit.at) });
      parts.push({ text: hit.term, id: hit.id });
      linked.add(hit.id);
      rest = rest.slice(hit.at + hit.term.length);
    }
    if (rest) parts.push({ text: rest });
    return parts;
  };

  globalThis.Lab = Lab;
  if (typeof module !== 'undefined') module.exports = Lab;
})();
