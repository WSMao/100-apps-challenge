Lab.register({
  id: 'oauth',
  // 其他主題的內文提到這些詞時，自動連到本主題
  terms: ['OAuth'],
  category: '身分與授權',
  icon: 'handshake',
  summary: '不把密碼交給第三方，也能讓它存取你授權的資料。',
  takeaways: [
    '你的密碼只輸入在 Google，App 從頭到尾看不到。',
    'App 拿到的是「有範圍、有期限」的 access token。',
    'PKCE 讓半路偷到授權碼的人也換不到 token。',
  ],
  actors: [
    { id: 'user', name: '使用者', icon: 'user-round' },
    { id: 'client', name: 'App (Client)', icon: 'smartphone' },
    { id: 'evil', name: '攻擊者', icon: 'venetian-mask', only: (o) => o.attack === 'stolen' },
    { id: 'auth', name: 'Google 授權伺服器', icon: 'shield-check' },
    { id: 'res', name: '資源伺服器', icon: 'calendar-days' },
  ],
  options: [
    { key: 'attack', label: '情境', choices: [['none', '正常流程'], ['stolen', '授權碼被偷']] },
  ],
  steps: ({ attack }) => {
    const head = [
      { from: 'user', to: 'client', title: '按下「用 Google 登入」', text: '你想讓這個 App 讀你的行事曆。', code: '點擊按鈕' },
      { from: 'client', to: 'client', title: '準備 PKCE 暗號', text: 'App 產生一組只有自己知道的 verifier，並算出它的雜湊 challenge。', code: 'code_challenge = SHA256(code_verifier)' },
      { from: 'client', to: 'auth', title: '導向 Google', text: 'App 帶著自己的身分、想要的權限範圍和 challenge，把你送到 Google。', code: 'GET /authorize\n  ?client_id=my-app\n  &scope=calendar.readonly\n  &code_challenge=…\n  &response_type=code' },
      { from: 'user', to: 'auth', title: '登入並同意', text: '你在 Google 的頁面輸入密碼，確認「允許這個 App 讀取行事曆」。', code: '按下「允許」' },
      { from: 'auth', to: 'client', title: '發授權碼', text: 'Google 把一次性、很快過期的授權碼帶回 App。它還不是通行證。', code: 'redirect → myapp://callback?code=abc123' },
    ];
    if (attack === 'stolen') {
      return [
        ...head,
        { from: 'evil', to: 'auth', title: '攻擊者拿偷到的碼來換', text: '假設有人攔截到授權碼，想自己拿去換 token。但他沒有原本的 verifier。', code: 'POST /token\n  code=abc123\n  code_verifier=亂猜的值' },
        { from: 'auth', to: 'evil', title: '拒絕', text: 'Google 把收到的 verifier 雜湊後和 challenge 比對，對不上就不給。', code: '400 invalid_grant' },
      ];
    }
    return [
      ...head,
      { from: 'client', to: 'auth', title: '用授權碼換 token', text: 'App 交出授權碼和原始 verifier，證明自己就是剛剛發起的那一個。', code: 'POST /token\n  code=abc123\n  code_verifier=…' },
      { from: 'auth', to: 'client', title: '發 access token', text: '比對通過，給短期的 access token（可能另附 refresh token 用來續期）。', code: '{ "access_token": "ya29…",\n  "expires_in": 3600 }' },
      { from: 'client', to: 'res', title: '帶 token 拿資料', text: 'App 用 token 向行事曆 API 要資料。', code: 'GET /calendar/events\nAuthorization: Bearer ya29…' },
      { from: 'res', to: 'client', title: '回傳行事曆', text: '只給授權範圍內的資料。你隨時可以到 Google 帳號設定撤銷。', code: '200 OK\n[ 你的行程 ]' },
    ];
  },
});
