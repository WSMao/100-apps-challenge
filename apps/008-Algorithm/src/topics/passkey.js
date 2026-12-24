Lab.register({
  id: 'passkey',
  // 其他主題的內文提到這些詞時，自動連到本主題
  terms: ['通行金鑰', 'Passkey'],
  category: '身分與授權',
  icon: 'fingerprint',
  summary: '刷臉或按指紋就能登入，不用網站密碼，網站也拿不到你的生物特徵。',
  why: '為什麼需要：網站密碼難記、常被重複使用，也可能外洩或被釣魚。改用通行金鑰後，你只需在自己的裝置上刷臉、按指紋或輸入解鎖密碼，這些不會傳給網站；網站收到的只是裝置用私鑰做的簽章。',
  takeaways: [
    '臉部和指紋只在你的裝置上比對，用來解鎖私鑰，不會傳給網站。',
    '網站只存公鑰，資料庫外洩也無法拿它登入。',
    '通行金鑰綁定網域，假網站拿不到簽章，所以能防釣魚。',
  ],
  // 看情境之前的通識，顯示在情境選項上方
  intro: {
    title: '支援 Passkey 的前提',
    items: [
      '裝置與系統支援：例如 iOS 16、macOS Ventura、Android 9 以上，或有 Windows Hello 的 Windows。',
      '能解鎖裝置：臉部或指紋辨識；沒有的話，用螢幕解鎖密碼也可以。',
      '網站或服務有提供通行金鑰，瀏覽器也要夠新。',
    ],
  },
  actors: [
    { id: 'user', name: '使用者', icon: 'user-round' },
    { id: 'evil', name: '釣魚網站', icon: 'venetian-mask', only: (o) => o.flow === 'phishing' },
    { id: 'device', name: '你的裝置', icon: 'smartphone', only: (o) => o.flow !== 'sync' },
    { id: 'phone', name: 'iPhone', icon: 'smartphone', only: (o) => o.flow === 'sync' },
    { id: 'icloud', name: 'iCloud 鑰匙圈', icon: 'key-round', cloud: true, only: (o) => o.flow === 'sync' },
    { id: 'mac', name: 'Mac', icon: 'laptop', only: (o) => o.flow === 'sync' },
    { id: 'server', name: '網站伺服器', icon: 'building-2' },
  ],
  options: [
    { key: 'flow', label: '情境', choices: [['register', '建立通行金鑰'], ['login', '登入'], ['sync', 'iCloud 鑰匙圈同步'], ['phishing', '不怕釣魚網站']] },
  ],
  steps: ({ flow }) => {
    if (flow === 'register') {
      return [
        { from: 'user', to: 'device', title: '選擇「建立通行金鑰」', text: '你先用原本的方式登入網站，再到安全設定新增通行金鑰。', code: '點擊「建立通行金鑰」' },
        { from: 'server', to: 'device', title: '網站出一道題目', text: '伺服器送來一串只用一次的隨機值 (challenge)，以及網站網域和你的帳號資訊。', code: '{ challenge: "8f3a…",\n  rp: { id: "example.com" },\n  user: { name: "you@example.com" } }' },
        { from: 'device', to: 'user', title: '請你解鎖', text: '裝置跳出臉部或指紋辨識；也可以改用螢幕解鎖密碼。', code: 'Face ID / Touch ID / 螢幕鎖' },
        { from: 'user', to: 'device', title: '在裝置上比對', text: '比對只發生在裝置裡，生物特徵不會送出去。', code: '比對通過' },
        { from: 'device', to: 'device', title: '產生一對金鑰', text: '私鑰收在裝置的安全儲存區，並記住它只屬於 example.com。', code: 'privateKey → 留在你這邊\npublicKey  → 可以交出去' },
        { from: 'device', to: 'server', title: '只交出公鑰', text: '裝置把公鑰和這把金鑰的編號傳給網站。', code: '{ credentialId: "Ab12…",\n  publicKey: "MFkw…" }' },
        { from: 'server', to: 'server', title: '存起公鑰', text: '伺服器把公鑰記在你的帳號下。它沒有任何需要保密的密碼。', code: 'you@example.com → publicKey' },
      ];
    }
    if (flow === 'login') {
      return [
        { from: 'user', to: 'device', title: '按下「用通行金鑰登入」', text: '不用輸入密碼。', code: '點擊「登入」' },
        { from: 'server', to: 'device', title: '網站出一道新題目', text: '每次登入的隨機值都不同，舊的回應不能重複使用。', code: '{ challenge: "c71e…",\n  rpId: "example.com" }' },
        { from: 'device', to: 'device', title: '找出這個網站的金鑰', text: '裝置只會拿出屬於目前網域的通行金鑰。', code: 'example.com → 找到 1 把' },
        { from: 'user', to: 'device', title: '刷臉或按指紋', text: '辨識通過，裝置才允許使用私鑰。', code: 'Face ID / Touch ID ✓' },
        { from: 'device', to: 'device', title: '用私鑰簽章', text: '對題目和網域做數位簽章。私鑰本身不會交給網站。', code: 'sign(challenge + 網域, privateKey)' },
        { from: 'device', to: 'server', title: '送回簽章', text: '網站收到的是「這一次」的證明，而不是一個可以重複用的秘密。', code: '{ credentialId: "Ab12…",\n  signature: "3045…" }' },
        { from: 'server', to: 'server', title: '用公鑰驗章', text: '用註冊時存的公鑰檢查簽章，也確認題目和網域都正確。', code: 'verify(signature, publicKey) → true' },
        { from: 'server', to: 'device', title: '登入成功', text: '網站建立登入狀態。', code: '200 OK\nSet-Cookie: session=…' },
      ];
    }
    if (flow === 'sync') {
      return [
        { from: 'user', to: 'phone', title: '在 iPhone 建立通行金鑰', text: '照「建立通行金鑰」的流程做完，網站存了公鑰，私鑰在你這邊。', code: 'example.com → 通行金鑰已建立' },
        { from: 'phone', to: 'phone', title: '先在裝置上加密', text: '私鑰要離開這支手機之前，先加密起來。', code: 'encrypt(privateKey)' },
        { from: 'phone', to: 'icloud', title: '同步到 iCloud 鑰匙圈', text: '採端對端加密，蘋果也讀不到裡面的私鑰。', code: '{ encrypted: "9b7e…" }' },
        { from: 'user', to: 'mac', title: '在 Mac 開啟同一份鑰匙圈', text: '登入同一個 Apple 帳號、開啟 iCloud 鑰匙圈；帳號需開啟雙重認證。', code: 'Apple 帳號 + iCloud 鑰匙圈 ✓' },
        { from: 'icloud', to: 'mac', title: '通行金鑰出現在 Mac', text: 'Mac 取得加密資料後在自己身上解開，不必再向網站註冊一次。', code: 'example.com → 找到 1 把' },
        { from: 'server', to: 'mac', title: '在 Mac 登入：網站出題目', text: '之後和一般登入一樣。', code: '{ challenge: "d42b…",\n  rpId: "example.com" }' },
        { from: 'user', to: 'mac', title: '按指紋確認', text: '用 Mac 的 Touch ID 或登入密碼解鎖私鑰。', code: 'Touch ID ✓' },
        { from: 'mac', to: 'server', title: '送回簽章', text: '網站用同一把公鑰驗證，分不出也不需要知道私鑰同步過。', code: '{ credentialId: "Ab12…",\n  signature: "3046…" }' },
        { from: 'server', to: 'mac', title: '登入成功', text: 'Android 與 Chrome 的 Google 密碼管理工具也有類似的同步。', code: '200 OK' },
      ];
    }
    return [
      { from: 'user', to: 'evil', title: '點到假網站', text: '網址是 examp1e.com（用數字 1 假冒字母 l），畫面做得和真的一模一樣。', code: 'https://examp1e.com/login' },
      { from: 'server', to: 'evil', title: '攻擊者向真網站拿題目', text: '假網站同時連上真網站，想把題目轉手給你簽。', code: 'challenge: "c71e…"' },
      { from: 'evil', to: 'device', title: '要求你用通行金鑰登入', text: '假網站把題目丟給你的裝置。', code: '{ challenge: "c71e…",\n  rpId: "examp1e.com" }' },
      { from: 'device', to: 'device', title: '比對網域', text: '瀏覽器知道你實際在哪個網址。假網站不能冒用 example.com 的金鑰。', code: 'examp1e.com → 找不到金鑰' },
      { from: 'device', to: 'evil', title: '沒有東西可給', text: '沒有簽章、也沒有密碼可以被騙走，攻擊到此失敗。', code: 'NotAllowedError' },
    ];
  },
});
