Lab.register({
  id: 'rsa',
  // 其他主題的內文提到這些詞時，自動連到本主題
  terms: ['公鑰', '私鑰', 'RSA'],
  category: '加密與安全',
  icon: 'lock-keyhole',
  summary: '公開的鑰匙負責上鎖，只有你手上的鑰匙能開。',
  takeaways: [
    '公鑰可以給任何人，私鑰永遠留在自己手上。',
    '用公鑰加密，只有對應的私鑰能解開。',
    '安全性來自：把很大的 n 分解回兩個質數，實務上非常困難。',
  ],
  actors: [
    { id: 'alice', name: '小美（寄件）', icon: 'user-round' },
    { id: 'net', name: '公開網路', icon: 'radio-tower' },
    { id: 'bob', name: '阿寶（收件）', icon: 'user-round' },
  ],
  steps: () => [
    { from: 'bob', to: 'bob', title: '挑兩個質數', text: '阿寶祕密挑兩個質數 p、q，相乘得到 n。（這裡用小數字方便看懂。）', code: 'p = 61, q = 53\nn = p × q = 3233' },
    { from: 'bob', to: 'bob', title: '算出一對鑰匙', text: '選一個公開指數 e，再算出與它互相抵消的私密指數 d。', code: '公鑰 (n=3233, e=17)\n私鑰 (n=3233, d=2753)' },
    { from: 'bob', to: 'alice', title: '公開公鑰', text: '公鑰可以大方傳出去，被偷看也沒關係。', code: '公鑰：n=3233, e=17' },
    { from: 'alice', to: 'alice', title: '用公鑰加密', text: '小美把訊息變成數字 m，用阿寶的公鑰算出密文 c。', code: 'm = 65\nc = 65^17 mod 3233 = 2790' },
    { from: 'alice', to: 'net', title: '送出密文', text: '路上的人看得到 2790 和公鑰，但沒有 d 就解不回來。', code: '密文：2790' },
    { from: 'net', to: 'bob', title: '阿寶收到', text: '密文原封不動抵達。', code: '密文：2790' },
    { from: 'bob', to: 'bob', title: '用私鑰解密', text: '只有阿寶有 d，算一次就還原出原本的訊息。', code: 'm = 2790^2753 mod 3233 = 65' },
  ],
  lab: {
    title: '自己試試看',
    hint: '輸入 0～3232 的整數，看它被加密再解回來。',
    min: 0,
    max: 3232,
    initial: 65,
    run: (m) => {
      const { n, e, d } = Lab.rsa;
      const c = Lab.modPow(m, e, n);
      return [
        ['原文 m', String(m)],
        [`加密 m^${e} mod ${n}`, String(c)],
        [`解密 c^${d} mod ${n}`, String(Lab.modPow(c, d, n))],
      ];
    },
  },
});
