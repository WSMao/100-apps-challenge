(function () {
  const services = {
    github: { name: 'GitHub', where: 'Settings → Developer settings → Personal access tokens', key: 'github_pat_xxxx', env: 'GITHUB_TOKEN', request: 'GET /user/repos HTTP/1.1\nHost: api.github.com\nAuthorization: Bearer github_pat_xxxx' },
    claude: { name: 'Claude', where: 'Claude Console → API Keys', key: 'sk-ant-xxxx', env: 'ANTHROPIC_API_KEY', request: 'POST /v1/messages HTTP/1.1\nHost: api.anthropic.com\nx-api-key: sk-ant-xxxx\nanthropic-version: 2023-06-01' },
    gemini: { name: 'Gemini', where: 'Google AI Studio → API keys', key: 'AIza-xxxx', env: 'GEMINI_API_KEY', request: 'POST /v1beta/models/{model}:generateContent HTTP/1.1\nHost: generativelanguage.googleapis.com\nx-goog-api-key: AIza-xxxx' },
  };
  const results = {
    ok: { title: '成功回應', text: '金鑰有效、權限足夠、沒超過用量，伺服器回傳資料。', code: 'HTTP/1.1 200 OK' },
    revoked: { title: '拒絕：金鑰無效', text: '金鑰已撤銷或過期，伺服器不知道你是誰。', code: 'HTTP/1.1 401 Unauthorized' },
    scope: { title: '拒絕：權限不足', text: '伺服器認得你，但這把金鑰沒被授權做這件事。', code: 'HTTP/1.1 403 Forbidden' },
  };

  Lab.register({
    id: 'api-key',
    // 其他主題的內文提到這些詞時，自動連到本主題
    terms: ['API Key', 'API 金鑰'],
    category: '身分與授權',
    icon: 'key-round',
    summary: '申請到的那串亂碼，是怎麼讓服務認得你的？',
    takeaways: [
      'API Key / Token 就是「程式用的密碼」，拿到它的人就能以你的身分呼叫。',
      '放在環境變數或密鑰管理工具，不要寫進程式碼、不要 commit。',
      '外洩時立刻撤銷，再發一把新的。',
    ],
    actors: [
      { id: 'you', name: '你', icon: 'code-xml' },
      { id: 'app', name: '你的程式', icon: 'terminal' },
      { id: 'api', name: '服務 API', icon: 'building-2' },
    ],
    options: [
      { key: 'service', label: '服務', choices: Object.entries(services).map(([k, s]) => [k, s.name]) },
      { key: 'state', label: '情境', choices: [['ok', '正常'], ['revoked', '金鑰已撤銷'], ['scope', '權限不足']] },
    ],
    steps: ({ service, state }) => {
      const s = services[service];
      return [
        { from: 'you', to: 'api', title: '申請金鑰', text: `登入 ${s.name} 後建立一把金鑰，可以的話限定權限與期限。`, code: s.where },
        { from: 'api', to: 'you', title: '取得金鑰', text: '服務產生一串隨機字串給你。很多服務只顯示一次，請當下就保存好。', code: s.key },
        { from: 'you', to: 'app', title: '安全地交給程式', text: '寫在 .env 這類不進版控的檔案，程式啟動時讀取。', code: `# .env\n${s.env}=${s.key}` },
        { from: 'app', to: 'api', title: '帶著金鑰發請求', text: '每一次請求都把金鑰放在 HTTP 標頭，走 HTTPS 傳送。', code: s.request },
        { from: 'api', to: 'api', title: '驗證身分', text: '伺服器依序檢查：金鑰存在嗎？還有效嗎？有這個權限嗎？超過用量了嗎？', code: '認證（你是誰） → 授權（你能做什麼） → 限流' },
        { from: 'api', to: 'app', ...results[state] },
      ];
    },
  });
})();
