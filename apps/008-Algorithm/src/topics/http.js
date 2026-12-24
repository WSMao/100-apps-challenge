Lab.register({
  id: 'http',
  // 其他主題的內文提到這些詞時，自動連到本主題
  terms: ['HTTPS', 'HTTP'],
  category: '網路通訊',
  icon: 'globe',
  summary: '按下一個按鈕後，瀏覽器和伺服器到底講了什麼？',
  takeaways: [
    'HTTP 是「一問一答」：用戶端送請求，伺服器回回應。',
    'GET 用來「拿資料」，參數放在網址；POST 用來「送資料」，內容放在 body。',
    'POST 不會比 GET 安全，真正負責加密的是 HTTPS（TLS）。',
  ],
  actors: [
    { id: 'browser', name: '瀏覽器', icon: 'laptop' },
    { id: 'dns', name: 'DNS', icon: 'book-text' },
    { id: 'server', name: '伺服器', icon: 'server' },
  ],
  options: [
    { key: 'method', label: '方法', choices: [['GET', 'GET 查資料'], ['POST', 'POST 新增資料']] },
  ],
  steps: ({ method }) => {
    const get = method === 'GET';
    return [
      { from: 'browser', to: 'dns', title: '查地址', text: '電腦只認得 IP 位址，所以先問 DNS：「api.example.com 在哪裡？」', code: '查詢：api.example.com' },
      { from: 'dns', to: 'browser', title: '拿到 IP', text: 'DNS 像電話簿，回覆這個網域對應的 IP。', code: '回覆：203.0.113.10' },
      { from: 'browser', to: 'server', title: '建立加密連線', text: '先完成 TCP 連線與 TLS 交握，雙方協商出一把共用金鑰，之後的內容旁人看不懂。', code: 'TCP 交握 → TLS 交握' },
      {
        from: 'browser', to: 'server', title: `送出 ${method} 請求`,
        text: get ? '要查資料：條件直接寫在網址的 ? 後面，沒有 body。' : '要新增資料：內容放在 body，並用 Content-Type 說明格式。',
        code: get
          ? 'GET /books?author=lin HTTP/1.1\nHost: api.example.com\nAccept: application/json'
          : 'POST /books HTTP/1.1\nHost: api.example.com\nContent-Type: application/json\n\n{ "title": "新書", "author": "lin" }',
      },
      {
        from: 'server', to: 'server', title: '伺服器處理',
        text: get ? '依條件去資料庫「讀取」。重複送幾次，資料都不會改變。' : '驗證內容後「寫入」資料庫。重複送兩次，可能就多兩筆。',
        code: get ? "SELECT * FROM books WHERE author = 'lin'" : "INSERT INTO books (title, author) VALUES ('新書', 'lin')",
      },
      {
        from: 'server', to: 'browser', title: '回傳回應',
        text: '回應一定帶狀態碼：2xx 成功、4xx 是用戶端的問題、5xx 是伺服器的問題。',
        code: get
          ? 'HTTP/1.1 200 OK\nContent-Type: application/json\n\n[ { "id": 7, "title": "舊書" } ]'
          : 'HTTP/1.1 201 Created\nLocation: /books/8\n\n{ "id": 8, "title": "新書" }',
      },
      { from: 'browser', to: 'browser', title: '更新畫面', text: '瀏覽器或前端程式拿到資料，畫到畫面上。', code: get ? '顯示書單' : '提示「新增成功」' },
    ];
  },
});
