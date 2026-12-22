// 本機編輯模式。只有在本機用 server.js 開啟時才啟用，上線後網站是唯讀的。
(function () {
  Lab.editor = { available: false, on: false };

  Lab.editor.detect = async () => {
    if (!['localhost', '127.0.0.1'].includes(location.hostname)) return false;
    try {
      const res = await fetch('api/editor');
      Lab.editor.available = res.ok && (await res.json()).editable === true;
    } catch {
      Lab.editor.available = false;
    }
    return Lab.editor.available;
  };

  const notice = document.createElement('div');
  notice.className = 'notice';
  notice.setAttribute('role', 'status');
  let timer;
  const notify = (message, failed) => {
    notice.textContent = message;
    notice.classList.toggle('failed', Boolean(failed));
    document.body.append(notice);
    clearTimeout(timer);
    timer = setTimeout(() => notice.remove(), failed ? 6000 : 1500);
  };

  // 依序送出，避免較舊的內容蓋掉較新的
  let queue = Promise.resolve();
  Lab.editor.save = (topic) => {
    const body = JSON.stringify({ title: topic.title, keywords: topic.keywords, text: topic.text || {} });
    queue = queue.then(async () => {
      try {
        const res = await fetch(`api/topics/${topic.id}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body });
        if (!res.ok) throw new Error((await res.json()).error);
        notify('已儲存');
      } catch (error) {
        notify(`儲存失敗，重新整理後會消失：${error.message}`, true);
      }
    });
  };

  // 讓一段文字可以直接修改。original 是程式裡的原文；不給代表是主題名稱
  Lab.editor.field = (node, topic, original, { multiline = false, onChange } = {}) => {
    const isTitle = original === undefined;
    const current = () => (isTitle ? topic.title : Lab.tx(topic, original));
    node.textContent = current();
    if (!Lab.editor.on) return node;
    node.setAttribute('contenteditable', 'plaintext-only');
    node.classList.add('editable');
    node.spellcheck = false;
    node.onkeydown = (e) => {
      if (e.isComposing) return; // 中文輸入法選字中
      if (e.key === 'Escape') {
        node.textContent = current();
        node.blur();
      } else if (e.key === 'Enter' && !multiline) {
        e.preventDefault();
        node.blur();
      }
    };
    node.onblur = () => {
      const value = node.innerText.replace(/\n$/, '').trim();
      if (!value || value === current() || (isTitle && value.length > 60)) {
        node.textContent = current(); // 不允許清空
        return;
      }
      if (isTitle) topic.title = value;
      else {
        topic.text = { ...topic.text };
        if (value === original) delete topic.text[original];
        else topic.text[original] = value;
      }
      node.textContent = value;
      Lab.editor.save(topic);
      onChange?.();
    };
    return node;
  };
})();
