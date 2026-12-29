/* 雲端同步：把 Google Apps Script 包成頁面使用的資料庫介面 */
(() => {
  const KEY = 'plan_token';
  let token = ''; try { token = localStorage.getItem(KEY) || ''; } catch {}
  const setToken = t => { token = t; try { t ? localStorage.setItem(KEY, t) : localStorage.removeItem(KEY); } catch {} };
  const err = (code, message) => Object.assign(new Error(message || code), { code });

  async function api(body) {
    let r;
    const text = JSON.stringify({ ...body, token });
    try {
      r = await fetch(API_URL, { method: 'POST', body: text, keepalive: document.hidden && text.length < 20000 });
      r = await r.json();
    } catch { throw err('unavailable', '連不上，請確認網路後再試'); }
    if (!r.ok) {
      if (r.error === 'LOGIN') { setToken(''); login(); throw err('unavailable', '請重新登入'); }
      throw err('failed', r.error);
    }
    return r;
  }

  /* ---------- 登入 ---------- */
  let asking = null;
  function login() {
    return asking ??= new Promise(done => {
      const key = (location.hash.match(/^#setup=(.+)$/) || [])[1];
      const w = document.createElement('div');
      w.style.cssText = 'position:fixed;inset:0;z-index:50;background:var(--sun);color:#fff;display:grid;place-items:center;padding:20px;overflow:auto';
      w.innerHTML = `<form style="width:min(380px,100%);display:grid;gap:14px"><h1>作戰計劃</h1>
        <p>${key ? '設定你的登入密碼，至少 8 個字。之後在手機或電腦都用這組密碼登入。' : '輸入密碼登入'}</p>
        <input name="username" autocomplete="username" value="plan" hidden>
        <label style="color:#fff">密碼<input id="pw1" type="password" required ${key ? 'minlength="8" autocomplete="new-password"' : 'autocomplete="current-password"'}></label>
        ${key ? '<label style="color:#fff">再輸入一次<input id="pw2" type="password" required autocomplete="new-password"></label>' : ''}
        <p role="alert" id="pwe"></p><button style="background:#fff;color:#24446b;font-weight:700">${key ? '設定並登入' : '登入'}</button></form>`;
      document.body.append(w);
      const f = w.querySelector('form'), msg = w.querySelector('#pwe'), b = w.querySelector('button');
      f.addEventListener('submit', async e => {
        e.preventDefault();
        const p = w.querySelector('#pw1').value;
        if (key && p !== w.querySelector('#pw2').value) { msg.textContent = '兩次輸入的密碼不一樣'; return; }
        b.disabled = true; msg.textContent = '登入中';
        try {
          const r = await api(key ? { action: 'setpw', key, password: p } : { action: 'login', password: p });
          setToken(r.token);
          if (key) history.replaceState(null, '', location.pathname);
          w.remove(); asking = null; done();
        } catch (x) { msg.textContent = x.message; b.disabled = false; }
      });
      w.querySelector('#pw1').focus();
    });
  }

  /* ---------- 讀寫 ---------- */
  let docs = null, writes = 0, loading = null, busy = false, q = [], timer;
  const subs = [];
  const give = ([c, f]) => f({ metadata: { fromCache: false }, docs: Object.keys(docs).filter(k => k.startsWith(c + '/')).map(k => ({ id: k.slice(c.length + 1), data: () => docs[k] })) });
  function load() {
    return loading ??= (async () => {
      try {
        for (;;) {
          if (!token) await login();
          const n = writes;
          try {
            const r = await api({ action: 'load' });
            if (docs && (n !== writes || q.length || busy)) return;   // 讀取期間有新的修改，下次再同步
            docs = Object.fromEntries(Object.entries(r.docs).map(([k, v]) => [k, JSON.parse(v)]));
            subs.forEach(give); return;
          } catch (x) { if (docs) return; await new Promise(r => setTimeout(r, 3000)); }
        }
      } finally { loading = null; }
    })();
  }
  async function send() {
    clearTimeout(timer);
    if (busy || !q.length) return;
    busy = true; const now = q; q = [];
    const items = {}; now.forEach(x => items[x.k] = x.v);
    try {
      if (!token) await login();
      await api({ action: 'put', items });
      for (const [k, v] of Object.entries(items)) v === null ? delete docs[k] : docs[k] = JSON.parse(v);
      now.forEach(x => x.ok());
    } catch (e) { now.forEach(x => x.no(e)); }
    busy = false; if (q.length) send();
  }
  const put = (k, v) => new Promise((ok, no) => { writes++; q.push({ k, v, ok, no }); clearTimeout(timer); document.hidden ? send() : timer = setTimeout(send, 150); });
  const col = c => ({
    doc: id => ({ set: v => put(c + '/' + id, JSON.stringify(v)), delete: () => put(c + '/' + id, null) }),
    onSnapshot: f => { const s = [c, f]; subs.push(s); docs ? give(s) : load(); }
  });
  let seen = Date.now();
  addEventListener('visibilitychange', () => { if (!document.hidden && docs && Date.now() - seen > 15000) { seen = Date.now(); load(); } });
  addEventListener('beforeunload', e => { if (busy || q.length) e.preventDefault(); });

  const caps = {
    db: { doc: () => ({ collection: col }) },
    user: { id: async () => 'me' },
    downloads: { save: async ({ filename, data }) => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([data], { type: 'application/json' })); a.download = filename; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); } }
  };
  window.claude = { use: async n => caps[n] || null };
})();
