Lab.register({
  id: 'e2ee',
  // 其他主題的內文提到這些詞時，自動連到本主題
  terms: ['端對端加密'],
  category: '加密與安全',
  icon: 'lock-keyhole',
  summary: '訊息只有你和對方讀得到，連幫忙轉送的伺服器也看不懂。',
  why: '為什麼需要：訊息和檔案都要經過別人的伺服器。只要伺服器讀得到原文，它被入侵、被內部人員查看或被要求交出資料時，內容就會外流。',
  takeaways: [
    '加密在寄件人的裝置上做，解密在收件人的裝置上做。',
    '伺服器仍看得到誰傳給誰、什麼時候傳，只是看不到內容。',
    '要確認拿到的公鑰真的是對方的（例如比對安全碼），否則可能被中間人掉包。',
  ],
  actors: [
    { id: 'a', name: '小美的手機', icon: 'smartphone' },
    { id: 'server', name: '訊息伺服器', icon: 'building-2', cloud: true },
    { id: 'b', name: '阿明的手機', icon: 'smartphone' },
  ],
  options: [
    { key: 'flow', label: '情境', choices: [['e2e', '端對端加密'], ['transit', '只有傳輸加密']] },
  ],
  steps: ({ flow }) => {
    if (flow === 'transit') {
      return [
        { from: 'a', to: 'a', title: '寫好訊息', text: '小美想傳一句話給阿明。', code: '「晚上七點見」' },
        { from: 'a', to: 'server', title: '加密送到伺服器', text: '路上用 HTTPS (TLS) 保護，旁人攔截也看不懂。', code: 'TLS(訊息)' },
        { from: 'server', to: 'server', title: '伺服器解開來看', text: '加密只到伺服器為止，所以伺服器拿得到原文，也可能存進資料庫。', code: '讀到：「晚上七點見」' },
        { from: 'server', to: 'b', title: '再加密送給阿明', text: '第二段路同樣有 TLS 保護。', code: 'TLS(訊息)' },
        { from: 'b', to: 'b', title: '阿明讀到訊息', text: '訊息送到了，但中間的服務也看過內容。', code: '「晚上七點見」' },
      ];
    }
    return [
      { from: 'b', to: 'b', title: '阿明的手機產生金鑰', text: '私鑰只留在手機裡，公鑰可以公開。小美的手機也一樣有一對。', code: 'privateKey → 留在手機\npublicKey  → 可以公開' },
      { from: 'b', to: 'server', title: '把公鑰交給伺服器', text: '伺服器只是幫忙保管公開的資料。', code: 'publicKey(阿明)' },
      { from: 'server', to: 'a', title: '小美拿到阿明的公鑰', text: '傳訊息前，小美的手機先向伺服器要這把公鑰。', code: 'publicKey(阿明)' },
      { from: 'a', to: 'a', title: '在手機上加密', text: '用阿明的公鑰加密。實務上是用雙方的金鑰協商出一把臨時的對稱金鑰來加密。', code: '「晚上七點見」→ 8c1f9a…' },
      { from: 'a', to: 'server', title: '送出密文', text: '離開手機的就已經是亂碼。', code: '8c1f9a…' },
      { from: 'server', to: 'server', title: '伺服器看不懂', text: '伺服器沒有阿明的私鑰，只知道要轉給誰。', code: '收件人：阿明\n內容：8c1f9a…（無法解開）' },
      { from: 'server', to: 'b', title: '原封不動轉送', text: '伺服器把密文交給阿明。', code: '8c1f9a…' },
      { from: 'b', to: 'b', title: '用私鑰解開', text: '只有阿明手機裡的私鑰能還原內容。', code: '8c1f9a… →「晚上七點見」' },
    ];
  },
});
