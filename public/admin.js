// 👑 Admin-Werkzeuge für die Einzelspieler-Spiele (Fahrrad- und Skate-Simulator).
//
// - Chef ist dranoelgaming: Login mit Name + Admin-Passwort des Servers.
// - Der Chef kann anderen für eine Zeitspanne Admin geben (sie bekommen einen Admin-Code).
// - Admin-Menü: Knopf 👑 oder Taste F2. Geheimcodes: Taste F4 (oder 5× schnell auf das Geld tippen).
// - Geheime Tasten-Kombination: ↑ ↑ ↓ ↓ ← → ← → (nur für Admins).
import { ADMIN_NAME } from '/shared/world.js';

const CSS = `
#admBtn{position:fixed;z-index:30;top:max(12px,env(safe-area-inset-top));right:196px;display:none}
body.touch #admBtn{right:146px}
body.adm-on #admBtn{display:block}
#admBtn,#admMenuBtn{font:inherit;font-weight:800;border:0;border-radius:12px;padding:7px 11px;cursor:pointer;background:linear-gradient(#ffe27a,#f0b400);color:#2a1d00;pointer-events:auto}
#admBtn.temp{background:linear-gradient(#a8e6ff,#3fb6e8);color:#04202c}
#admMenuBtn{background:rgba(255,255,255,.1);color:#ffd34a;width:100%}
body.adm-photo #hud,body.adm-photo #touch,body.adm-photo #admBtn{display:none!important}
.adm-box{position:fixed;z-index:40;inset:0;display:flex;align-items:center;justify-content:center;background:rgba(0,0,0,.55);padding:16px}
.adm-card{background:rgba(22,20,14,.96);border:1px solid rgba(255,210,70,.45);border-radius:16px;padding:16px;width:min(440px,100%);max-height:100%;overflow-y:auto;display:flex;flex-direction:column;gap:8px;color:#f6f2e6;font:14px/1.4 system-ui,sans-serif;box-shadow:0 20px 60px rgba(0,0,0,.6)}
.adm-card h2{margin:0;font-size:20px;color:#ffd34a}
.adm-card h4{margin:6px 0 0;font-size:11px;letter-spacing:1px;text-transform:uppercase;color:#b9ad8a}
.adm-card input,.adm-card select{font:inherit;background:rgba(255,255,255,.08);color:#fff;border:1px solid rgba(255,255,255,.25);border-radius:8px;padding:8px;min-width:0}
.adm-card select option{background:#222}
.adm-card button{font:inherit;font-weight:700;border:0;border-radius:10px;padding:8px 10px;cursor:pointer;background:rgba(255,255,255,.1);color:#fff;text-align:left}
.adm-card button.on{background:rgba(255,211,74,.3);color:#ffe27a}
.adm-card button.main{background:linear-gradient(#ffe27a,#f0b400);color:#2a1d00;text-align:center}
.adm-card button.small{padding:5px 8px;font-size:12px;text-align:center}
.adm-grid{display:grid;grid-template-columns:1fr 1fr;gap:6px}
.adm-row{display:flex;gap:6px;align-items:center}
.adm-row>*{flex:1}
.adm-err{color:#ff7a6a;min-height:1.2em;margin:0}
.adm-small{color:#b9ad8a;font-size:12px;margin:0}
.adm-role{background:rgba(255,211,74,.12);border-radius:10px;padding:6px 10px;margin:0}
.adm-list{display:flex;flex-direction:column;gap:5px}
.adm-item{display:flex;gap:6px;align-items:center;background:rgba(255,255,255,.06);border-radius:10px;padding:6px 8px}
.adm-item div{flex:1;min-width:0}
.adm-item small{display:block;color:#b9ad8a}
.adm-code{font:800 22px/1.2 ui-monospace,monospace;letter-spacing:3px;color:#7dffb0;text-align:center;background:rgba(0,0,0,.35);border-radius:10px;padding:8px;user-select:all}
.adm-secret{position:fixed;z-index:41;left:50%;top:18%;transform:translateX(-50%);background:rgba(10,10,14,.92);border:1px solid rgba(160,120,255,.6);border-radius:14px;padding:10px;display:flex;gap:6px;box-shadow:0 10px 40px rgba(0,0,0,.6)}
.adm-secret input{font:700 18px ui-monospace,monospace;letter-spacing:2px;background:rgba(255,255,255,.08);color:#fff;border:1px solid rgba(255,255,255,.25);border-radius:8px;padding:8px;width:200px;text-transform:lowercase}
.adm-secret button{font:inherit;font-weight:800;border:0;border-radius:8px;padding:8px 12px;background:#8a5cff;color:#fff;cursor:pointer}
`;

const DURATIONS = [
  [5, '5 Minuten'], [15, '15 Minuten'], [30, '30 Minuten'], [60, '1 Stunde'], [180, '3 Stunden'],
  [1440, '1 Tag'], [10080, '1 Woche'], [43200, '30 Tage'], [-1, 'Für immer'], [0, 'Eigene Minuten …'],
];
export function fmtLeft(ms) {
  if (ms == null) return 'für immer';
  const m = Math.max(0, Math.round(ms / 60000));
  if (m < 1) return 'unter 1 Min';
  if (m < 60) return `${m} Min`;
  if (m < 1440) return `${Math.floor(m / 60)} Std ${m % 60 ? `${m % 60} Min` : ''}`.trim();
  return `${Math.floor(m / 1440)} Tag${m >= 2880 ? 'e' : ''} ${Math.floor((m % 1440) / 60) ? `${Math.floor((m % 1440) / 60)} Std` : ''}`.trim();
}
const fmtDate = (t) => (t == null ? 'für immer' : new Date(t).toLocaleString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }));
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

async function api(body) {
  const r = await fetch('/api/admin', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  return { status: r.status, ...j };
}

/**
 * tools: Liste aus { section } oder { label, run, close?, owner? } oder { label, toggle: true, get, set, owner? }.
 * secrets: Liste aus { code: 'wort', label, run } – Geheimcodes (F4) nur für Admins.
 * combo: Funktion für die geheime Pfeiltasten-Kombination ↑↑↓↓←→←→.
 */
export function setupAdmin({ tools, menuCard, notify = () => {}, secrets = [], combo = null, moneyEl = null }) {
  const st = document.createElement('style'); st.textContent = CSS; document.head.append(st);
  const ss = (k, v) => { try { if (v === undefined) return sessionStorage.getItem(k); if (v === null) sessionStorage.removeItem(k); else sessionStorage.setItem(k, v); } catch {} return null; };
  let me = null; // { role, name, until, token }
  try { sessionStorage.removeItem('adm_ok'); } catch {}
  const saved = ss('adm_me');
  if (saved) { try { me = JSON.parse(saved); } catch { me = null; } }

  const hudBtn = document.createElement('button'); hudBtn.id = 'admBtn'; hudBtn.textContent = '👑 Admin';
  document.body.append(hudBtn);
  const menuBtn = document.createElement('button'); menuBtn.id = 'admMenuBtn';
  menuCard.append(menuBtn);
  const isAdmin = () => !!me && (me.until == null || me.until > Date.now());
  const isOwner = () => isAdmin() && me.role === 'owner';
  function sync() {
    const on = isAdmin();
    document.body.classList.toggle('adm-on', on);
    if (!on) document.body.classList.remove('adm-photo');
    menuBtn.textContent = on ? (isOwner() ? '👑 Admin-Werkzeuge' : `⏳ Admin-Werkzeuge (noch ${fmtLeft(me.until && me.until - Date.now())})`) : '👑 Admin-Login';
    hudBtn.classList.toggle('temp', on && !isOwner());
    hudBtn.textContent = !on ? '' : isOwner() ? '👑 Admin' : me.until ? `⏳ ${fmtLeft(me.until - Date.now())}` : '⏳ Admin';
  }
  function logout(msg) {
    me = null; ss('adm_me', null); sync(); close();
    if (msg) notify(msg);
  }
  // Admin-Zeit im Blick behalten: lokal jede Sekunde, beim Server alle 60 s
  setInterval(() => { if (me && me.until != null && me.until <= Date.now()) logout('⏳ Deine Admin-Zeit ist abgelaufen'); else sync(); }, 1000);
  async function verify() {
    if (!me) return;
    try {
      const r = await api({ action: 'check', token: me.token });
      if (r.status === 401) logout(me.role === 'owner' ? 'Admin-Login abgelaufen' : '⏳ Du bist kein Admin mehr');
      else if (r.ok) { me.until = r.until; ss('adm_me', JSON.stringify(me)); sync(); }
    } catch {}
  }
  setInterval(verify, 60000);
  verify();
  sync();

  let box = null;
  const close = () => { box?.remove(); box = null; };
  function modal(build) {
    close();
    box = document.createElement('div'); box.className = 'adm-box';
    const card = document.createElement('div'); card.className = 'adm-card';
    box.append(card); document.body.append(box);
    box.addEventListener('pointerdown', (e) => { if (e.target === box) close(); });
    // Tasten im Admin-Fenster nicht ans Spiel weitergeben
    box.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Escape' || e.code === 'F2') { e.preventDefault(); close(); } });
    box.addEventListener('keyup', (e) => e.stopPropagation());
    build(card);
  }

  function login() {
    modal((c) => {
      c.innerHTML = `<h2>👑 Admin-Login</h2>
        <p class="adm-small"><b>${ADMIN_NAME}</b>: Admin-Passwort. Alle anderen: der Admin-Code, den sie von ${ADMIN_NAME} bekommen haben.</p>
        <input id="admName" placeholder="Name" autocomplete="username" maxlength="24">
        <input id="admPw" type="password" placeholder="Admin-Passwort oder Admin-Code" autocomplete="current-password">
        <p class="adm-err" id="admErr"></p>
        <button class="main" id="admGo">Einloggen</button><button id="admX">Abbrechen</button>`;
      const go = async () => {
        const btn = c.querySelector('#admGo'); btn.disabled = true;
        try {
          const r = await api({ action: 'login', name: c.querySelector('#admName').value, password: c.querySelector('#admPw').value });
          if (r.ok) {
            me = { role: r.role, name: r.name, until: r.until, token: r.token }; ss('adm_me', JSON.stringify(me));
            sync(); notify(r.role === 'owner' ? '👑 Hallo Chef!' : `⏳ Admin für ${fmtLeft(r.until && r.until - Date.now())}`); panel();
          } else c.querySelector('#admErr').textContent = r.error || 'Login fehlgeschlagen.';
        } catch { c.querySelector('#admErr').textContent = 'Server nicht erreichbar.'; }
        btn.disabled = false;
      };
      c.querySelector('#admGo').onclick = go;
      c.querySelector('#admPw').addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
      c.querySelector('#admX').onclick = close;
      setTimeout(() => c.querySelector('#admName').focus(), 50);
    });
  }

  // ---------- Chef: Admins vergeben ----------
  function adminManager(c) {
    const h = document.createElement('h4'); h.textContent = '👥 Admin vergeben (nur Chef)'; c.append(h);
    const wrap = document.createElement('div'); wrap.style.cssText = 'display:flex;flex-direction:column;gap:6px';
    wrap.innerHTML = `<div class="adm-row"><input id="admGName" placeholder="Name des Spielers" maxlength="24">
        <select id="admGDur">${DURATIONS.map(([m, l]) => `<option value="${m}"${m === 60 ? ' selected' : ''}>${l}</option>`).join('')}</select></div>
      <div class="adm-row" id="admGCustomRow" hidden><input id="admGCustom" type="number" min="1" max="525600" placeholder="Minuten" value="90"></div>
      <button class="main" id="admGGo">⏳ Admin geben</button>
      <p class="adm-err" id="admGErr"></p>
      <div id="admGOut"></div>
      <h4>Aktive Admins</h4>
      <div class="adm-list" id="admGList"><p class="adm-small">Lade …</p></div>`;
    c.append(wrap);
    const $ = (s) => wrap.querySelector(s);
    $('#admGDur').onchange = () => { $('#admGCustomRow').hidden = $('#admGDur').value !== '0'; };
    function renderList(admins) {
      const L = $('#admGList');
      if (!admins.length) { L.innerHTML = '<p class="adm-small">Noch niemand. Gib jemandem oben Admin.</p>'; return; }
      L.innerHTML = '';
      for (const a of admins) {
        const row = document.createElement('div'); row.className = 'adm-item';
        row.innerHTML = `<div><b>${esc(a.name)}</b><small>Code ${esc(a.code)} · ${a.until == null ? 'für immer' : `noch ${fmtLeft(a.until - Date.now())} (bis ${fmtDate(a.until)})`}</small></div>`;
        const plus = document.createElement('button'); plus.className = 'small'; plus.textContent = '+1 Std';
        plus.onclick = async () => { const r = await api({ action: 'grant', token: me.token, name: a.name, minutes: 60, extend: true }); if (r.ok) renderList(r.admins); };
        const del = document.createElement('button'); del.className = 'small'; del.textContent = '✖ Entfernen';
        del.onclick = async () => { const r = await api({ action: 'revoke', token: me.token, name: a.name }); if (r.ok) { renderList(r.admins); notify(`${a.name} ist kein Admin mehr`); } };
        row.append(plus, del); L.append(row);
      }
    }
    $('#admGGo').onclick = async () => {
      $('#admGErr').textContent = '';
      const sel = Number($('#admGDur').value), minutes = sel === 0 ? Number($('#admGCustom').value) : sel;
      try {
        const r = await api({ action: 'grant', token: me.token, name: $('#admGName').value, minutes });
        if (!r.ok) { $('#admGErr').textContent = r.error || 'Hat nicht geklappt.'; if (r.status === 401) logout('Bitte neu einloggen'); return; }
        $('#admGOut').innerHTML = `<p class="adm-small">Admin-Code für <b>${esc(r.grant.name)}</b> (${r.grant.until == null ? 'für immer' : `bis ${fmtDate(r.grant.until)}`}). Sag ihm/ihr: Name <b>${esc(r.grant.name)}</b> + diesen Code:</p><div class="adm-code">${esc(r.grant.code)}</div>`;
        $('#admGName').value = '';
        renderList(r.admins);
      } catch { $('#admGErr').textContent = 'Server nicht erreichbar.'; }
    };
    api({ action: 'list', token: me.token }).then((r) => { if (r.ok) renderList(r.admins); else $('#admGList').innerHTML = `<p class="adm-err">${esc(r.error || 'Fehler')}</p>`; }).catch(() => {});
  }

  function panel() {
    modal((c) => {
      c.innerHTML = `<h2>👑 Admin-Werkzeuge</h2>
        <p class="adm-role">${isOwner() ? `👑 <b>${ADMIN_NAME}</b> · Chef` : `⏳ <b>${esc(me.name)}</b> · Admin noch ${fmtLeft(me.until && me.until - Date.now())}${me.until ? ` (bis ${fmtDate(me.until)})` : ''}`}</p>
        <p class="adm-small">F2 = dieses Fenster · F4 = Geheimcode eingeben</p>`;
      if (isOwner()) adminManager(c);
      let grid = null;
      for (const t of tools) {
        if (t.owner && !isOwner()) continue;
        if (t.section) { const h = document.createElement('h4'); h.textContent = t.section; c.append(h); grid = document.createElement('div'); grid.className = 'adm-grid'; c.append(grid); continue; }
        if (!grid) { grid = document.createElement('div'); grid.className = 'adm-grid'; c.append(grid); }
        const b = document.createElement('button');
        const paint = () => { b.textContent = t.toggle ? `${t.get() ? '✅' : '⬜'} ${t.label}` : t.label; b.classList.toggle('on', !!(t.toggle && t.get())); };
        b.onclick = () => {
          if (!isAdmin()) { close(); return; }
          if (t.toggle) t.set(!t.get());
          else { const msg = t.run(); if (msg) notify(msg); if (t.close) close(); }
          paint();
        };
        paint(); grid.append(b);
      }
      // Fotomodus + Geheimcodes gibt es in jedem Spiel
      const h = document.createElement('h4'); h.textContent = '📸 Extras'; c.append(h);
      const g2 = document.createElement('div'); g2.className = 'adm-grid'; c.append(g2);
      const photo = document.createElement('button'); photo.textContent = '📸 Fotomodus (ohne Anzeigen)';
      photo.onclick = () => { document.body.classList.add('adm-photo'); close(); notify('📸 Fotomodus – F2 beendet ihn'); };
      g2.append(photo);
      if (secrets.length) {
        const h2 = document.createElement('h4'); h2.textContent = '🤫 Geheimcodes (F4 drücken und eintippen)'; c.append(h2);
        const p = document.createElement('p'); p.className = 'adm-small';
        p.innerHTML = secrets.map((s) => `<b>${esc(s.code)}</b> = ${esc(s.label)}`).join(' · ') + (combo ? ' · <b>↑↑↓↓←→←→</b> = Party-Modus' : '');
        c.append(p);
      }
      const out = document.createElement('button'); out.textContent = '🚪 Admin ausloggen'; out.style.marginTop = '8px';
      out.onclick = () => logout('Admin-Modus aus');
      const done = document.createElement('button'); done.className = 'main'; done.textContent = 'Fertig'; done.onclick = close;
      c.append(out, done);
    });
  }

  // ---------- Geheimcodes ----------
  let secretBox = null;
  function runSecret(word) {
    const w = word.trim().toLowerCase();
    if (!w) return;
    if (w === 'dranoel' || w === ADMIN_NAME) { open(); return; } // geheimer Eingang zum Login
    const s = secrets.find((x) => x.code === w);
    if (!s || !isAdmin()) { notify('❓ Unbekannter Code'); return; }
    const msg = s.run();
    notify(`🤫 ${msg || s.label}`);
  }
  function secretInput() {
    if (secretBox) { secretBox.remove(); secretBox = null; return; }
    secretBox = document.createElement('div'); secretBox.className = 'adm-secret';
    secretBox.innerHTML = '<input placeholder="🤫 Geheimcode" maxlength="20" autocomplete="off" autocapitalize="off" spellcheck="false"><button>OK</button>';
    document.body.append(secretBox);
    const inp = secretBox.querySelector('input');
    const done = () => { const v = inp.value; secretBox?.remove(); secretBox = null; runSecret(v); };
    secretBox.querySelector('button').onclick = done;
    inp.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') done(); if (e.key === 'Escape' || e.code === 'F4') { secretBox?.remove(); secretBox = null; } });
    inp.addEventListener('keyup', (e) => e.stopPropagation());
    inp.focus(); setTimeout(() => inp.focus(), 30);
  }
  // 5× schnell auf das Geld tippen = Geheimcode-Feld (für Handy/Tablet)
  if (moneyEl) {
    let taps = [];
    moneyEl.style.pointerEvents = 'auto';
    moneyEl.addEventListener('pointerdown', () => {
      const t = performance.now(); taps = taps.filter((x) => t - x < 2000); taps.push(t);
      if (taps.length >= 5) { taps = []; secretInput(); }
    });
  }
  const COMBO = ['ArrowUp', 'ArrowUp', 'ArrowDown', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ArrowLeft', 'ArrowRight'];
  let seq = [];

  const open = () => (isAdmin() ? panel() : login());
  menuBtn.onclick = open;
  hudBtn.onclick = open;
  addEventListener('keydown', (e) => {
    if (e.code === 'F2') { e.preventDefault(); document.body.classList.remove('adm-photo'); if (box) close(); else open(); return; }
    if (e.code === 'F4') { e.preventDefault(); secretInput(); return; }
    if (e.repeat) return;
    if (e.code.startsWith('Arrow')) {
      seq.push(e.code); if (seq.length > COMBO.length) seq.shift();
      if (combo && seq.length === COMBO.length && seq.every((k, i) => k === COMBO[i])) {
        seq = [];
        if (isAdmin()) notify(combo() || '🎉 Party-Modus!');
      }
    } else if (!e.code.startsWith('Shift')) seq = [];
  });
  return { isAdmin, isOwner };
}
