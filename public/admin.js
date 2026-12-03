// 👑 Admin-Werkzeuge für dranoelgaming in den Einzelspieler-Spielen.
// Login: Name + Admin-Code (= ADMIN_PASSWORD des Servers), geprüft über POST /api/admin.
// Danach gibt es ein Admin-Menü (Knopf 👑 oder Taste F2) mit den Werkzeugen des jeweiligen Spiels.
import { ADMIN_NAME } from '/shared/world.js';

const CSS = `
#admBtn{position:fixed;z-index:30;top:max(12px,env(safe-area-inset-top));right:196px;display:none}
body.touch #admBtn{right:146px}
body.adm-on #admBtn{display:block}
#admBtn,#admMenuBtn{font:inherit;font-weight:800;border:0;border-radius:12px;padding:7px 11px;cursor:pointer;background:linear-gradient(#ffe27a,#f0b400);color:#2a1d00;pointer-events:auto}
#admMenuBtn{background:rgba(255,255,255,.1);color:#ffd34a;width:100%}
.adm-box{position:fixed;z-index:40;inset:0;display:flex;align-items:center;justify-content:center;background:rgba(0,0,0,.55);padding:16px}
.adm-card{background:rgba(22,20,14,.95);border:1px solid rgba(255,210,70,.45);border-radius:16px;padding:16px;width:min(400px,100%);max-height:100%;overflow-y:auto;display:flex;flex-direction:column;gap:8px;color:#f6f2e6;font:14px/1.4 system-ui,sans-serif;box-shadow:0 20px 60px rgba(0,0,0,.6)}
.adm-card h2{margin:0;font-size:20px;color:#ffd34a}
.adm-card h4{margin:6px 0 0;font-size:11px;letter-spacing:1px;text-transform:uppercase;color:#b9ad8a}
.adm-card input{font:inherit;background:rgba(255,255,255,.08);color:#fff;border:1px solid rgba(255,255,255,.25);border-radius:8px;padding:8px}
.adm-card button{font:inherit;font-weight:700;border:0;border-radius:10px;padding:8px 10px;cursor:pointer;background:rgba(255,255,255,.1);color:#fff;text-align:left}
.adm-card button.on{background:rgba(255,211,74,.3);color:#ffe27a}
.adm-card button.main{background:linear-gradient(#ffe27a,#f0b400);color:#2a1d00;text-align:center}
.adm-grid{display:grid;grid-template-columns:1fr 1fr;gap:6px}
.adm-err{color:#ff7a6a;min-height:1.2em;margin:0}
.adm-small{color:#b9ad8a;font-size:12px;margin:0}
`;

/**
 * tools: Liste aus { section: 'Titel' } oder { label, run } oder { label, toggle: true, get, set }.
 * Werkzeuge mit run() geben optional einen Text zurück, der kurz angezeigt wird.
 */
export function setupAdmin({ tools, menuCard, notify = () => {} }) {
  const st = document.createElement('style'); st.textContent = CSS; document.head.append(st);
  let ok = false;
  try { ok = sessionStorage.getItem('adm_ok') === '1'; } catch {}

  const hudBtn = document.createElement('button'); hudBtn.id = 'admBtn'; hudBtn.textContent = '👑 Admin';
  document.body.append(hudBtn);
  const menuBtn = document.createElement('button'); menuBtn.id = 'admMenuBtn';
  menuCard.append(menuBtn);
  const sync = () => { document.body.classList.toggle('adm-on', ok); menuBtn.textContent = ok ? '👑 Admin-Werkzeuge' : '👑 Admin-Login'; };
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
    build(card);
  }

  function login() {
    modal((c) => {
      c.innerHTML = `<h2>👑 Admin-Login</h2><p class="adm-small">Nur für ${ADMIN_NAME}. Der Admin-Code ist das Admin-Passwort des Servers.</p>
        <input id="admName" placeholder="Name" autocomplete="username" value="${ADMIN_NAME}">
        <input id="admPw" type="password" placeholder="Admin-Code" autocomplete="current-password">
        <p class="adm-err" id="admErr"></p>
        <button class="main" id="admGo">Einloggen</button><button id="admX">Abbrechen</button>`;
      const go = async () => {
        const btn = c.querySelector('#admGo'); btn.disabled = true;
        try {
          const r = await fetch('/api/admin', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: c.querySelector('#admName').value, password: c.querySelector('#admPw').value }) });
          const j = await r.json().catch(() => ({}));
          if (r.ok && j.ok) {
            ok = true; try { sessionStorage.setItem('adm_ok', '1'); } catch {}
            sync(); notify('👑 Admin-Modus an'); panel();
          } else c.querySelector('#admErr').textContent = j.error || 'Login fehlgeschlagen.';
        } catch { c.querySelector('#admErr').textContent = 'Server nicht erreichbar.'; }
        btn.disabled = false;
      };
      c.querySelector('#admGo').onclick = go;
      c.querySelector('#admPw').addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
      c.querySelector('#admX').onclick = close;
      setTimeout(() => c.querySelector('#admPw').focus(), 50);
    });
  }

  function panel() {
    modal((c) => {
      c.innerHTML = '<h2>👑 Admin-Werkzeuge</h2><p class="adm-small">F2 öffnet und schließt dieses Fenster.</p>';
      let grid = null;
      for (const t of tools) {
        if (t.section) { const h = document.createElement('h4'); h.textContent = t.section; c.append(h); grid = document.createElement('div'); grid.className = 'adm-grid'; c.append(grid); continue; }
        if (!grid) { grid = document.createElement('div'); grid.className = 'adm-grid'; c.append(grid); }
        const b = document.createElement('button');
        const paint = () => { b.textContent = t.toggle ? `${t.get() ? '✅' : '⬜'} ${t.label}` : t.label; b.classList.toggle('on', !!(t.toggle && t.get())); };
        b.onclick = () => {
          if (t.toggle) t.set(!t.get());
          else { const msg = t.run(); if (msg) notify(msg); if (t.close) close(); }
          paint();
        };
        paint(); grid.append(b);
      }
      const out = document.createElement('button'); out.textContent = '🚪 Admin ausloggen'; out.style.marginTop = '8px';
      out.onclick = () => { ok = false; try { sessionStorage.removeItem('adm_ok'); } catch {} sync(); close(); notify('Admin-Modus aus'); };
      const done = document.createElement('button'); done.className = 'main'; done.textContent = 'Fertig'; done.onclick = close;
      c.append(out, done);
    });
  }

  const open = () => (ok ? panel() : login());
  menuBtn.onclick = open;
  hudBtn.onclick = open;
  addEventListener('keydown', (e) => { if (e.code === 'F2') { e.preventDefault(); if (box) close(); else open(); } });
  return { isAdmin: () => ok };
}
