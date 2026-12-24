(function () {
  const app = document.getElementById('app');
  const themeBtn = document.getElementById('theme');
  const search = document.getElementById('search');
  const home = {
    category: '全部',
    tag: '',
    sort: localStorage.getItem('lab-sort') || 'default',
    view: localStorage.getItem('lab-view') || 'grid',
    paint: () => {},
  };
  let cleanup = () => {};

  const el = (tag, props = {}, ...children) => {
    const node = Object.assign(document.createElement(tag), props);
    node.append(...children.filter((c) => c !== null && c !== undefined));
    return node;
  };

  const icon = (name) => {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    const attrs = { class: 'icon', viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': 1.75, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' };
    for (const [k, v] of Object.entries(attrs)) svg.setAttribute(k, v);
    for (const [tag, props] of Lab.icons[name]) {
      const shape = document.createElementNS(ns, tag);
      for (const [k, v] of Object.entries(props)) shape.setAttribute(k, v);
      svg.append(shape);
    }
    return svg;
  };
  const setLabel = (button, name, label) => button.replaceChildren(icon(name), label);

  const paintThemeButton = () => {
    const dark = document.documentElement.dataset.theme === 'dark';
    setLabel(themeBtn, dark ? 'sun' : 'moon', dark ? '淺色' : '深色');
  };
  themeBtn.onclick = () => {
    const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = next;
    localStorage.setItem('lab-theme', next);
    paintThemeButton();
  };
  paintThemeButton();

  const field = (tag, topic, original, options, props = {}) => Lab.editor.field(el(tag, props), topic, original, options);

  // 內文欄位：閱讀模式下，提到的其他主題變成連結
  const prose = (tag, topic, original) => {
    const node = field(tag, topic, original);
    if (!Lab.editor.on) {
      node.replaceChildren(...Lab.linkify(node.textContent, topic.id).map((part) =>
        part.id ? el('a', { className: 'xref', href: `#/${part.id}`, textContent: part.text }) : part.text));
    }
    return node;
  };

  // 編輯模式下的標籤：可刪除、可新增
  const tagEditor = (topic) => {
    const box = el('div', { className: 'tag-list' });
    const save = (keywords) => {
      topic.keywords = keywords;
      if (!Lab.allTags().includes(home.tag)) home.tag = '';
      Lab.editor.save(topic);
      paint();
    };
    const paint = () => {
      const input = el('input', { type: 'text', maxLength: 30, placeholder: '+ 標籤' });
      input.setAttribute('aria-label', '新增標籤');
      const add = () => {
        const value = input.value.trim();
        input.value = '';
        if (value && !topic.keywords.includes(value)) {
          save([...topic.keywords, value]);
          box.querySelector('input').focus();
        }
      };
      input.onkeydown = (e) => { if (e.key === 'Enter' && !e.isComposing) add(); };
      input.onchange = add;
      box.replaceChildren(
        ...topic.keywords.map((tag) => {
          const remove = el('button', { type: 'button', onclick: () => save(topic.keywords.filter((t) => t !== tag)) }, icon('x'));
          remove.setAttribute('aria-label', `刪除標籤 ${tag}`);
          return el('span', { className: 'tag' }, tag, remove);
        }),
        input);
    };
    paint();
    return box;
  };

  const card = (t) => {
    const editing = Lab.editor.on;
    // 編輯模式下卡片不是連結，點文字才能輸入
    return el(editing ? 'div' : 'a', editing ? { className: 'card' } : { className: 'card', href: `#/${t.id}` },
      el('span', { className: 'card-icon' }, icon(t.icon)),
      el('div', { className: 'card-text' },
        field('small', t, t.category),
        field('h2', t, undefined),
        field('p', t, t.summary),
        editing ? tagEditor(t) : null,
        editing ? el('a', { className: 'open', href: `#/${t.id}`, textContent: '開啟主題' }) : null));
  };

  function renderHome() {
    const grid = el('div', { className: 'grid' });
    const chips = el('div', { className: 'chips' });
    const select = (label, choices, value, onchange) => {
      const node = el('select', { onchange: () => onchange(node.value) },
        ...choices.map(([v, text]) => el('option', { value: v, textContent: text })));
      node.value = value;
      node.setAttribute('aria-label', label);
      return node;
    };
    const tags = select('依標籤篩選', [['', '全部標籤'], ...Lab.allTags().map((t) => [t, t])], home.tag,
      (v) => { home.tag = v; paint(); });
    const sort = select('排序方式', Object.entries(Lab.sorts).map(([k, [text]]) => [k, `排序：${text}`]), home.sort,
      (v) => { home.sort = v; localStorage.setItem('lab-sort', v); paint(); });
    const views = el('div', { className: 'views' });
    for (const [view, name, label] of [['grid', 'layout-grid', '格狀顯示'], ['list', 'list', '列表顯示']]) {
      const button = el('button', { type: 'button', title: label, onclick: () => { home.view = view; localStorage.setItem('lab-view', view); paint(); } }, icon(name));
      button.setAttribute('aria-label', label);
      button.dataset.view = view;
      views.append(button);
    }

    const paint = () => {
      const list = Lab.sortTopics(Lab.filterTopics(search.value, home.category, home.tag), home.sort);
      grid.className = home.view === 'list' ? 'grid as-list' : 'grid';
      for (const b of views.children) b.setAttribute('aria-pressed', b.dataset.view === home.view);
      grid.replaceChildren(
        ...list.map(card));
      if (!list.length) grid.append(el('p', { className: 'empty', textContent: '找不到符合的主題，換個關鍵字試試。' }));
      for (const chip of chips.children) chip.setAttribute('aria-pressed', chip.textContent === home.category);
    };
    for (const name of ['全部', ...new Set(Lab.topics.map((t) => Lab.tx(t, t.category)))]) {
      chips.append(el('button', { type: 'button', textContent: name, onclick: () => { home.category = name; paint(); } }));
    }
    app.replaceChildren(
      el('section', { className: 'toolbar' },
        chips, el('div', { className: 'tools' }, tags, sort, views)),
      grid);
    home.paint = paint;
    paint();
  }

  // 頁首搜尋框：在主題頁輸入時回首頁顯示結果
  search.before(icon('search'));
  search.oninput = () => {
    if (Lab.topics.some((t) => `#/${t.id}` === location.hash)) location.hash = '#/';
    else home.paint();
  };

  function renderTopic(topic) {
    const options = Object.fromEntries((topic.options || []).map((o) => [o.key, o.choices[0][0]]));
    let steps = [];
    let actors = [];
    let index = 0;
    let timer = null;
    let loop = false;
    let shown = null;

    const optionBar = el('div', { className: 'options' });
    const stage = el('div', { className: 'stage' });
    const list = el('ol', { className: 'steps' });
    const detail = el('article', { className: 'detail' });
    detail.setAttribute('aria-live', 'polite');
    const counter = el('span', { className: 'counter' });
    const prev = el('button', { type: 'button', onclick: () => { stop(); go(index - 1); } }, icon('arrow-left'), '上一步');
    const next = el('button', { type: 'button', onclick: () => { stop(); go(index + 1); } }, '下一步', icon('arrow-right'));
    const play = el('button', { type: 'button', className: 'primary', onclick: () => (timer ? stop() : start()) });
    setLabel(play, 'play', '播放');
    // 編輯時不自動播放，否則正在改的文字會被換掉
    play.disabled = Lab.editor.on;

    const repeat = el('button', { type: 'button', className: 'toggle' }, icon('repeat'), '循環播放');
    repeat.setAttribute('aria-pressed', 'false');
    repeat.onclick = () => {
      loop = !loop;
      repeat.setAttribute('aria-pressed', loop);
    };

    // 拉桿同時控制自動換步與傳遞動畫的快慢
    let speed = Lab.speed(localStorage.getItem('lab-speed'));
    const slider = el('input', { type: 'range', min: 0.25, max: 2.25, step: 0.25, value: speed });
    slider.setAttribute('aria-label', '播放速度');
    const rate = el('output', { textContent: `${speed}×` });
    const applySpeed = () => stage.style.setProperty('--speed', speed);
    applySpeed();
    slider.oninput = () => {
      speed = Lab.speed(slider.value);
      localStorage.setItem('lab-speed', speed);
      rate.textContent = `${speed}×`;
      applySpeed();
      if (timer) {
        clearInterval(timer);
        tick();
      }
    };

    function stop() {
      clearInterval(timer);
      timer = null;
      setLabel(play, 'play', '播放');
    }
    function start() {
      if (index === steps.length - 1) go(0);
      else go(index);
      setLabel(play, 'pause', '暫停');
      tick();
    }
    function tick() {
      timer = setInterval(() => {
        const target = Lab.nextStep(index, steps.length, loop);
        if (target === null) stop();
        else go(target);
      }, Lab.stepDelay(speed));
    }

    // 雲端角色放在上排正中央，其餘角色排在下排；有雲端角色往返的步驟畫斜線
    const SKY_Y = 92;
    const GROUND_Y = 132;

    function skyLink(from, to) {
      const ns = 'http://www.w3.org/2000/svg';
      const svg = document.createElementNS(ns, 'svg');
      svg.setAttribute('class', 'beam');
      const line = document.createElementNS(ns, 'line');
      for (const [k, v] of Object.entries({ x1: `${from.x}%`, y1: from.y, x2: `${to.x}%`, y2: to.y })) line.setAttribute(k, v);
      svg.append(line);
      const packet = el('i', { className: 'flyer' }, icon('mail'));
      for (const [k, v] of Object.entries({ '--x1': `${from.x}%`, '--y1': `${from.y}px`, '--x2': `${to.x}%`, '--y2': `${to.y}px` })) packet.style.setProperty(k, v);
      return [svg, packet];
    }

    function paintStage() {
      const step = steps[index];
      const ground = actors.filter((x) => !x.cloud);
      const sky = actors.filter((x) => x.cloud);
      const center = (i) => ((i + 0.5) / ground.length) * 100;
      const point = (id) => {
        const i = ground.findIndex((x) => x.id === id);
        return i < 0 ? { x: 50, y: SKY_Y, cloud: true } : { x: center(i), y: GROUND_Y };
      };
      const node = (x) =>
        el('div', { className: `actor${x.cloud ? ' cloud' : ''}${x.id === step.from || x.id === step.to ? ' active' : ''}` },
          el('span', { className: 'actor-icon' }, icon(x.icon)),
          field('span', topic, x.name));
      const row = el('div', { className: 'actors' }, ...ground.map(node));
      row.style.gridTemplateColumns = `repeat(${ground.length}, minmax(0, 1fr))`;

      const from = point(step.from);
      const to = point(step.to);
      const vertical = step.from !== step.to && (from.cloud || to.cloud);
      const track = el('div', { className: 'track' });
      if (step.from === step.to) {
        const self = el('div', { className: 'self' }, icon('refresh-cw'), '內部處理');
        // 靠邊的角色往內縮，避免超出畫面
        self.style.left = `${Math.min(Math.max(from.x, 14), 86)}%`;
        track.append(self);
      } else if (!vertical) {
        const wire = el('div', { className: `wire ${to.x > from.x ? 'right' : 'left'}` }, el('i', {}, icon('mail')));
        wire.style.left = `${Math.min(from.x, to.x)}%`;
        wire.style.width = `${Math.abs(to.x - from.x)}%`;
        track.append(wire);
      }
      const scene = sky.length
        ? el('div', { className: 'scene' }, el('div', { className: 'sky' }, ...sky.map(node)), row)
        : row;
      if (vertical) scene.append(...skyLink(from, to));
      stage.replaceChildren(scene, track);
    }

    function go(i) {
      index = Math.max(0, Math.min(steps.length - 1, i));
      const step = steps[index];
      paintStage();
      [...list.children].forEach((li, k) => {
        li.firstChild.setAttribute('aria-current', k === index ? 'step' : 'false');
        li.className = k < index ? 'done' : '';
      });
      const k = index;
      const retitle = () => { list.children[k].firstChild.textContent = Lab.tx(topic, step.title); };
      // 文字沒換就不重畫，避免打斷正在輸入的內容
      if (shown !== step) {
        shown = step;
        detail.replaceChildren(
          el('h2', {}, `${k + 1}. `, field('span', topic, step.title, { onChange: retitle })),
          prose('p', topic, step.text),
          step.code ? el('pre', {}, field('code', topic, step.code, { multiline: true })) : null);
      }
      counter.textContent = `${index + 1} / ${steps.length}`;
      prev.disabled = index === 0;
      next.disabled = index === steps.length - 1;
    }

    function rebuild() {
      stop();
      steps = topic.steps(options);
      actors = topic.actors.filter((x) => !x.only || x.only(options));
      list.replaceChildren(
        ...steps.map((s, k) =>
          el('li', {}, el('button', { type: 'button', textContent: Lab.tx(topic, s.title), onclick: () => { stop(); go(k); } }))));
      go(Math.min(index, steps.length - 1));
    }

    for (const opt of topic.options || []) {
      const group = el('div', { className: 'chips' }, field('small', topic, opt.label));
      for (const [value, label] of opt.choices) {
        const button = el('button', { type: 'button', textContent: Lab.tx(topic, label) });
        button.setAttribute('aria-pressed', options[opt.key] === value);
        button.onclick = () => {
          // 換情境後步驟內容不同，從第一步重新看
          if (options[opt.key] !== value) index = 0;
          options[opt.key] = value;
          group.querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', x === button));
          rebuild();
        };
        group.append(button);
      }
      optionBar.append(group);
    }

    let lab = null;
    if (topic.lab) {
      const input = el('input', { type: 'number', min: topic.lab.min, max: topic.lab.max, value: topic.lab.initial });
      input.setAttribute('aria-label', topic.lab.title);
      const output = el('dl');
      input.oninput = () => {
        const m = Number(input.value);
        const valid = input.value !== '' && Number.isInteger(m) && m >= topic.lab.min && m <= topic.lab.max;
        output.replaceChildren(
          ...(valid
            ? topic.lab.run(m).flatMap(([k, v]) => [el('dt', { textContent: k }), el('dd', { textContent: v })])
            : [el('dt', { textContent: `請輸入 ${topic.lab.min}～${topic.lab.max} 的整數` })]));
      };
      lab = el('section', { className: 'panel' },
        field('h3', topic, topic.lab.title), field('p', topic, topic.lab.hint), input, output);
      input.oninput();
    }

    app.replaceChildren(
      el('a', { className: 'back', href: '#/' }, icon('arrow-left'), '所有主題'),
      el('section', { className: 'topic-head' },
        el('h1', {}, icon(topic.icon), field('span', topic, undefined)),
        prose('p', topic, topic.summary),
        topic.why ? prose('p', topic, topic.why) : null,
        Lab.editor.on ? tagEditor(topic) : null),
      topic.intro
        ? el('section', { className: 'panel intro' },
          field('h3', topic, topic.intro.title),
          el('ul', {}, ...topic.intro.items.map((t) => prose('li', topic, t))))
        : '',
      optionBar, stage,
      el('div', { className: 'controls' }, prev, play, next, repeat, counter,
        el('label', { className: 'speed' }, '速度', slider, rate)),
      el('div', { className: 'learn' }, list, detail),
      lab || '',
      el('section', { className: 'panel' },
        el('h3', { textContent: '重點帶走' }),
        el('ul', {}, ...topic.takeaways.map((t) => prose('li', topic, t)))));
    rebuild();

    const onKey = (e) => {
      if (e.target.tagName === 'INPUT' || e.target.isContentEditable || (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft')) return;
      e.preventDefault();
      stop();
      go(index + (e.key === 'ArrowRight' ? 1 : -1));
    };
    addEventListener('keydown', onKey);
    cleanup = () => { stop(); removeEventListener('keydown', onKey); };
  }

  function route() {
    cleanup();
    cleanup = () => {};
    const topic = Lab.topics.find((t) => `#/${t.id}` === location.hash);
    if (topic) renderTopic(topic);
    else renderHome();
    scrollTo(0, 0);
  }
  addEventListener('hashchange', route);
  route();
  // 只有本機編輯伺服器存在時，才出現閱讀／編輯切換鈕
  Lab.editor.detect().then((available) => {
    if (!available) return;
    // 圖示代表「按下去會切換到的模式」：閱讀中顯示筆，編輯中顯示書本
    const toggle = el('button', { type: 'button', className: 'mode' });
    const paintMode = () => {
      const label = Lab.editor.on ? '切換到閱讀模式' : '切換到編輯模式';
      toggle.replaceChildren(icon(Lab.editor.on ? 'book-open' : 'pencil'));
      toggle.title = label;
      toggle.setAttribute('aria-label', label);
    };
    toggle.onclick = () => {
      Lab.editor.on = !Lab.editor.on;
      paintMode();
      route();
    };
    paintMode();
    themeBtn.before(toggle);
  });
})();
