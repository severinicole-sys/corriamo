/* Corriamo – app principale (nessuna libreria, tutto in questo file). */
(function () {
  'use strict';
  const C = window.CONFIG || {};
  ['SUPABASE_URL', 'SUPABASE_ANON_KEY', 'VAPID_PUBLIC_KEY'].forEach((k) => { if (typeof C[k] === 'string') C[k] = C[k].trim(); });
  const APP_VERSION = '3';
  const PEOPLE = {
    nicole: { name: 'Nicole', heart: '💜' },
    elisa: { name: 'Elisa', heart: '💚' }
  };
  const IDS = ['nicole', 'elisa'];
  const MESI = ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno', 'luglio', 'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre'];
  const GIORNI = ['domenica', 'lunedì', 'martedì', 'mercoledì', 'giovedì', 'venerdì', 'sabato'];
  const WARM = [
    'Che bello, oggi ci sei! 🌿', 'Un passo alla volta, e oggi l’hai fatto.', 'Brava! Anche pochi minuti contano.',
    'Ottimo modo di iniziare (o finire) la giornata.', 'Ogni uscita è un regalo per te.', 'Che bella abitudine che stai costruendo.'
  ];
  const INVITO = ['Un tocco e hai fatto', 'Anche una passeggiata breve va benissimo', 'Quando vuoi, anche solo 10 minuti', 'Piano piano, ma ogni giorno'];

  /* ---------- Utilità ---------- */
  const $ = (s, r) => (r || document).querySelector(s);
  const pad = (n) => String(n).padStart(2, '0');
  const ymd = (d) => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  const parse = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d, 12); };
  const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
  const dayNum = (s) => { const [y, m, d] = s.split('-').map(Number); return Math.round(Date.UTC(y, m - 1, d) / 86400000); };
  const todayStr = () => ymd(new Date());
  const weekStart = (d) => { const x = new Date(d); x.setHours(12, 0, 0, 0); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return x; };
  const store = {
    get(k, def) { try { const v = localStorage.getItem('cf_' + k); return v === null ? def : JSON.parse(v); } catch (e) { return def; } },
    set(k, v) { try { localStorage.setItem('cf_' + k, JSON.stringify(v)); } catch (e) { /* pieno */ } },
    del(k) { try { localStorage.removeItem('cf_' + k); } catch (e) { /* niente */ } }
  };
  const configured = () => !!(C.SUPABASE_URL && C.SUPABASE_ANON_KEY);
  const pushConfigured = () => configured() && !!C.VAPID_PUBLIC_KEY;

  async function sha256hex(text) {
    const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
    return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('');
  }
  const normCode = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

  /* ---------- Stato ---------- */
  const S = {
    family: store.get('family', null),     // impronta (hash) del codice di famiglia
    me: store.get('me', null),             // 'nicole' | 'elisa'
    code: store.get('code', null),         // il codice in chiaro (normalizzato), solo per mostrarlo nelle Info
    pushErr: null,   err: null,                             // ultimo problema di sincronizzazione (testo in italiano)
    data: store.get('data', {}),           // { "nicole|2026-12-16": {kind, minutes} }
    queue: store.get('queue', []),         // operazioni in attesa di invio
    view: 'home',
    month: (() => { const n = new Date(); return { y: n.getFullYear(), m: n.getMonth() }; })(),
    lastSync: store.get('lastsync', null),
    online: true,
    notif: { state: 'unknown', busy: false },
    sheetDay: null, confirmUndo: false, justDone: false
  };
  const key = (p, d) => p + '|' + d;
  const has = (p, d) => !!S.data[key(p, d)];
  const persist = () => { store.set('data', S.data); store.set('queue', S.queue); };

  /* ---------- Rete (Supabase) ---------- */
  async function rpc(name, args) {
    if (!configured()) throw Object.assign(new Error('noconfig'), { offline: true });
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), 12000);
    try {
      const r = await fetch(C.SUPABASE_URL.replace(/\/$/, '') + '/rest/v1/rpc/' + name, {
        method: 'POST', headers: { apikey: C.SUPABASE_ANON_KEY, 'Content-Type': 'application/json' },
        body: JSON.stringify(args), signal: ctl.signal
      });
      if (!r.ok) throw Object.assign(new Error('http ' + r.status), { status: r.status });
      const txt = await r.text();
      return txt ? JSON.parse(txt) : null;
    } catch (e) {
      if (e.status === undefined) e.offline = true;   // errore di rete / timeout
      throw e;
    } finally { clearTimeout(t); }
  }
  async function callPush(body) {
    const r = await fetch(C.SUPABASE_URL.replace(/\/$/, '') + '/functions/v1/push', {
      method: 'POST', headers: { apikey: C.SUPABASE_ANON_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify(Object.assign({ family: S.family }, body))
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(j.error || 'http ' + r.status), { status: r.status, detail: j.detail || '' });
    return j;
  }

  function explain(e) {
    if (!configured()) return 'L’app non è collegata al database: nel file config.js mancano l’indirizzo e la chiave di Supabase.';
    if (e && (e.status === 401 || e.status === 403)) return 'Il database ha rifiutato la chiave (errore ' + e.status + '). Controlla la chiave in config.js.';
    if (e && e.status === 404) return 'Il database non trova le funzioni dell’app (errore 404). Va eseguito il file setup.sql in Supabase.';
    if (e && (e.status === 400 || e.status === 422)) return 'Il database ha rifiutato i dati (errore ' + e.status + ').';
    if (e && e.status) return 'Errore del database (' + e.status + ').';
    return 'Nessuna connessione a internet, oppure l’indirizzo del database in config.js non è corretto.';
  }

  /* ---------- Coda offline e sincronizzazione ---------- */
  function enqueue(op) {
    // un'operazione nuova sullo stesso giorno sostituisce la precedente
    const i = S.queue.findIndex((o) => o.person === op.person && o.day === op.day);
    if (i >= 0) { if (S.queue[i].notify && op.type === 'set') op.notify = true; S.queue.splice(i, 1); }
    S.queue.push(op); persist();
  }
  let flushing = false;
  async function flush() {
    if (flushing || !configured() || !S.family) return;
    flushing = true;
    try {
      while (S.queue.length) {
        const op = S.queue[0];
        try {
          if (op.type === 'set') {
            await rpc('set_outing', { p_family: S.family, p_person: op.person, p_day: op.day, p_kind: op.kind || null, p_minutes: op.minutes || null });
            if (op.notify && pushConfigured() && op.day === todayStr()) { callPush({ action: 'outing', person: op.person, day: op.day }).catch(() => {}); }
          } else {
            await rpc('remove_outing', { p_family: S.family, p_person: op.person, p_day: op.day });
          }
          S.queue.shift(); persist();
        } catch (e) {
          if (e.status === 400 || e.status === 422) { S.err = explain(e); S.queue.shift(); persist(); }   // dato non valido: lo scartiamo
          else throw e;                                                                                 // rete, chiave, 404, 5xx: si tiene in coda e si riprova
        }
      }
      S.online = true;
    } catch (e) { S.online = false; S.err = explain(e); } finally { flushing = false; }
  }
  async function pull() {
    if (!configured() || !S.family) return;
    try {
      const rows = await rpc('get_outings', { p_family: S.family });
      const d = {};
      (rows || []).forEach((r) => { d[key(r.person, r.day)] = { kind: r.kind || null, minutes: r.minutes || null }; });
      // Prima volta che questo telefono parla col database: carica online le uscite già segnate solo in locale
      const mk = 'migrated_' + S.family.slice(0, 16);
      if (!store.get(mk, false)) {
        Object.keys(S.data).forEach((k) => {
          if (d[k] || S.queue.some((op) => key(op.person, op.day) === k)) return;
          const [person, day] = k.split('|'), r = S.data[k];
          S.queue.push({ type: 'set', person, day, kind: r.kind || null, minutes: r.minutes || null });
        });
        store.set(mk, true);
      }
      S.queue.forEach((op) => { if (op.type === 'set') d[key(op.person, op.day)] = { kind: op.kind || null, minutes: op.minutes || null }; else delete d[key(op.person, op.day)]; });
      S.data = d; S.online = true; S.err = null; S.lastSync = Date.now(); store.set('lastsync', S.lastSync); persist();
    } catch (e) { S.online = false; S.err = explain(e); }
  }
  let syncing = false;
  async function sync() {
    if (syncing || !S.family) return;
    if (!configured()) { S.err = explain(); render('bg'); return; }
    syncing = true;
    try { await flush(); if (!S.queue.length) await pull(); if (S.queue.length && S.online) await flush(); } finally { syncing = false; }
    render('bg');
  }

  /* ---------- Azioni ---------- */
  function setOuting(person, day, on, extra) {
    const k = key(person, day);
    if (on) {
      const cur = S.data[k] || {};
      const rec = { kind: (extra && 'kind' in extra) ? extra.kind : (cur.kind || null), minutes: (extra && 'minutes' in extra) ? extra.minutes : (cur.minutes || null) };
      S.data[k] = rec;
      enqueue({ type: 'set', person, day, kind: rec.kind, minutes: rec.minutes, notify: !!(extra && extra.notify) });
    } else {
      delete S.data[k];
      enqueue({ type: 'rm', person, day });
    }
    persist(); render(); sync();
  }
  function toast(msg) {
    const t = $('#toast'); t.textContent = msg; t.classList.add('show');
    clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('show'), 2600);
  }

  /* ---------- Statistiche ---------- */
  function streak(p) {
    let d = new Date(); d.setHours(12, 0, 0, 0);
    if (!has(p, ymd(d))) d = addDays(d, -1);    // la serie resta viva fino a fine giornata
    let n = 0;
    while (has(p, ymd(d))) { n++; d = addDays(d, -1); }
    return n;
  }
  function allDays(p) { return Object.keys(S.data).filter((k) => k.startsWith(p + '|')).map((k) => k.slice(p.length + 1)).sort(); }
  function longest(p) {
    let best = 0, cur = 0, prev = null;
    allDays(p).forEach((d) => { const n = dayNum(d); cur = (prev !== null && n === prev + 1) ? cur + 1 : 1; prev = n; if (cur > best) best = cur; });
    return best;
  }
  const monthCount = (p, y, m) => allDays(p).filter((d) => d.startsWith(y + '-' + pad(m + 1) + '-')).length;
  function weekActive(p) {
    const ws = weekStart(new Date()); let n = 0;
    for (let i = 0; i < 7; i++) if (has(p, ymd(addDays(ws, i)))) n++;
    return n;
  }
  const totalMinutes = (p) => allDays(p).reduce((s, d) => s + (S.data[key(p, d)].minutes || 0), 0);

  /* ---------- Schermate ---------- */
  const app = $('#app');
  const dayIndex = () => Math.floor(Date.now() / 86400000);

  function render(bg) {
    if (!S.family || !S.me) return renderWelcome();
    if (bg === 'bg' && document.activeElement && document.activeElement.id === 'min') return;   // la sincronizzazione non interrompe chi sta scrivendo
    const scroll = window.scrollY;
    app.innerHTML = (S.view === 'home' ? homeHTML() : progressHTML()) + tabsHTML() + (S.sheetDay ? sheetHTML() : '') + (S.confirmUndo ? confirmHTML() : '');
    bind();
    window.scrollTo(0, scroll);
    S.justDone = false;
  }

  function renderWelcome() {
    const pick = S._pick || S.me;
    app.innerHTML = `
      <div class="welcome">
        <div class="logo"><i style="background:var(--nicole)"></i><i style="background:var(--elisa)"></i></div>
        <h1>Corriamo</h1>
        <p class="note">Un’uscita al giorno, insieme, senza fretta.</p>
        <label>Chi sei?</label>
        <div class="bigpick">
          <button class="nicole ${pick === 'nicole' ? 'on' : ''}" data-pick="nicole">Nicole</button>
          <button class="elisa ${pick === 'elisa' ? 'on' : ''}" data-pick="elisa">Elisa</button>
        </div>
        <label for="code">Codice di famiglia</label>
        <input id="code" class="field" type="text" autocomplete="off" autocapitalize="none" autocorrect="off" spellcheck="false" placeholder="una parola o frase segreta" value="${S._code || ''}">
        <p class="note" style="margin-top:8px;font-size:15px">Inserite lo stesso codice su entrambi i telefoni: così vedrete le stesse uscite.</p>
        <p class="err" id="err"></p>
        <button class="btn block" id="enter" style="margin-top:6px">Entra</button>
        ${configured() ? '' : '<p class="note" style="margin-top:18px;font-size:14px">Nota: il collegamento tra i telefoni non è ancora configurato, per ora i dati restano solo su questo telefono.</p>'}
      </div>`;
    app.querySelectorAll('[data-pick]').forEach((b) => b.onclick = () => { S._pick = b.dataset.pick; S._code = $('#code').value; renderWelcome(); });
    $('#enter').onclick = async () => {
      const code = normCode($('#code').value);
      if (!S._pick) { $('#err').textContent = 'Tocca prima il tuo nome.'; return; }
      if (code.length < 4) { $('#err').textContent = 'Il codice deve avere almeno 4 caratteri.'; return; }
      S.family = await sha256hex('corriamo:' + code);
      S.me = S._pick; S.code = code; store.set('family', S.family); store.set('me', S.me); store.set('code', code);
      S.data = {}; S.queue = []; persist(); render(); sync(); refreshNotifState();
    };
  }

  function tabsHTML() {
    return `<nav class="tabs"><button data-tab="home" class="${S.view === 'home' ? 'on' : ''}"><span>🏠</span>Oggi</button><button data-tab="progress" class="${S.view === 'progress' ? 'on' : ''}"><span>📈</span>Progressi</button></nav>`;
  }

  function bannerHTML() {
    const n = S.notif;
    if (n.state === 'on' || n.state === 'unknown' || n.state === 'unsupported') return '';
    if (n.state === 'needs-install') {
      return `<div class="banner"><p><b>🔔 Per le notifiche serve un passaggio in più</b></p>
        <ol><li>Tocca il pulsante <b>Condividi</b> (il quadrato con la freccia in basso, in Safari).</li>
        <li>Scegli <b>Aggiungi alla schermata Home</b>.</li><li>Apri Corriamo dall’<b>icona sulla Home</b> e tocca qui “Attiva le notifiche”.</li></ol></div>`;
    }
    if (n.state === 'denied') {
      return `<div class="banner"><p>🔕 Le notifiche sono bloccate. Per riattivarle: <b>Impostazioni di iPhone → Notifiche → Corriamo</b> e consenti le notifiche.</p></div>`;
    }
    if (n.state === 'noconfig') return '';
    return `<div class="banner"><p>🔔 Vuoi sapere quando l’altra è uscita, e ricevere un promemoria gentile a mezzogiorno?</p>
      <button class="btn block" id="enable-notif">${n.busy ? 'Un attimo…' : 'Attiva le notifiche'}</button></div>`;
  }

  function homeHTML() {
    const me = S.me, p = PEOPLE[me], other = IDS.find((x) => x !== me), t = todayStr();
    const done = has(me, t), rec = S.data[key(me, t)] || {};
    const hello = new Date().getHours() < 12 ? 'Buongiorno' : new Date().getHours() < 18 ? 'Buon pomeriggio' : 'Buonasera';
    const otherDone = has(other, t);
    return `
      <div class="top ${me}-scope">
        <div><div class="hello">${hello}</div><h1 class="who ${me}">${p.name}</h1></div>
        <div class="switch" role="group" aria-label="Chi sei">
          ${IDS.map((id) => `<button data-me="${id}" class="${id} ${id === me ? 'on' : ''}" aria-pressed="${id === me}">${PEOPLE[id].name}</button>`).join('')}
        </div>
      </div>
      ${bannerHTML()}
      <div class="big-wrap ${me}-scope">
        <button class="big ${me} ${done ? 'done' : ''} ${S.justDone ? 'pop ripple' : ''}" id="big" aria-pressed="${done}">
          ${done ? `<span class="tick">✓</span>Oggi ci sei! <small>${WARM[dayIndex() % WARM.length]}</small>` : `Oggi sono uscita <small>${INVITO[dayIndex() % INVITO.length]}</small>`}
        </button>
      </div>
      <div class="otherline">${otherDone ? `${PEOPLE[other].name} è già uscita oggi ${PEOPLE[other].heart}` : ''}</div>
      ${done ? `
      <div class="card ${me}-scope">
        <div class="row-label">Che uscita è stata? <span class="opt">(se ti va)</span></div>
        <div class="chips">
          <button class="chip ${rec.kind === 'camminata' ? 'on' : ''}" data-kind="camminata">🚶 Camminata</button>
          <button class="chip ${rec.kind === 'corsa' ? 'on' : ''}" data-kind="corsa">🏃 Corsa</button>
        </div>
        <div class="row-label">Quanti minuti? <span class="opt">(se ti va)</span></div>
        <div class="chips">
          ${[15, 20, 30, 45].map((m) => `<button class="chip ${rec.minutes === m ? 'on' : ''}" data-min="${m}">${m}</button>`).join('')}
          <input class="minutes-input" id="min" type="number" inputmode="numeric" min="1" max="600" placeholder="altro" value="${rec.minutes && ![15, 20, 30, 45].includes(rec.minutes) ? rec.minutes : ''}" aria-label="Minuti">
        </div>
      </div>` : ''}
      ${calendarHTML()}
      ${statsHTML()}
      <button class="sync" data-tab="progress" data-goto="info">${syncLabel()}</button>`;
  }

  const isSynced = () => configured() && !S.err && !!S.lastSync && !S.queue.length;
  function syncLabel() {
    if (isSynced()) return 'Sincronizzato ✓ · Info';
    if (!configured()) return 'Non sincronizzato: solo su questo telefono · tocca per i dettagli';
    if (S.queue.length && !S.err) return 'Da inviare appena torna la connessione · Info';
    if (S.err && /connessione/.test(S.err)) return 'Offline: i dati sono al sicuro sul telefono · Info';
    return 'Non sincronizzato · tocca per i dettagli';
  }
  function fmtTime(ts) {
    if (!ts) return 'mai';
    const d = new Date(ts), hm = pad(d.getHours()) + ':' + pad(d.getMinutes());
    return ymd(d) === todayStr() ? 'oggi alle ' + hm : d.getDate() + ' ' + MESI[d.getMonth()] + ' alle ' + hm;
  }
  function infoHTML() {
    const ok = isSynced();
    let host = 'NON configurato';
    if (configured()) { try { host = new URL(C.SUPABASE_URL).host; } catch (e) { host = 'indirizzo non valido'; } }
    const row = (a, b) => `<div class="irow"><span>${a}</span><b>${b}</b></div>`;
    return `<div class="card" id="info"><h2>Info</h2>
      <div class="pill ${ok ? 'good' : 'bad'}">${ok ? '● Sincronizzato' : '● Non sincronizzato'}</div>
      ${ok ? '' : `<p class="note" style="margin:10px 0 4px">${S.err || (S.queue.length ? 'Ci sono uscite in attesa di essere inviate.' : 'Non è ancora avvenuta nessuna sincronizzazione.')}</p>`}
      <div class="info">
        ${row('Ultimo aggiornamento', fmtTime(S.lastSync))}
        ${row('Codice di famiglia', S.code ? S.code : '— (inserito con una versione precedente)')}
        ${row('Impronta del codice', S.family ? S.family.slice(0, 8) : '—')}
        ${row('Chi sei su questo telefono', PEOPLE[S.me].name)}
        ${row('Uscite da inviare', S.queue.length)}
        ${row('Database', host)}
        ${row('Notifiche configurate', pushConfigured() ? 'sì' : 'no')}
        ${row('Versione app', APP_VERSION)}
      </div>
      ${S.pushErr ? `<p class="note" style="margin-top:12px;color:#C2410C"><b>Ultimo problema con le notifiche:</b> ${S.pushErr}</p>` : ''}
      <p class="note" style="font-size:14px;margin:10px 0 14px">Sui due telefoni l’<b>impronta del codice</b> deve essere <b>identica</b>: se è diversa, i codici non coincidono.</p>
      <button class="btn ghost block" id="sync-now">Sincronizza adesso</button></div>`;
  }

  function calendarHTML() {
    const { y, m } = S.month, t = todayStr();
    const first = new Date(y, m, 1, 12), lead = (first.getDay() + 6) % 7, count = new Date(y, m + 1, 0).getDate();
    let cells = '';
    for (let i = 0; i < lead; i++) cells += '<div class="day empty"></div>';
    for (let d = 1; d <= count; d++) {
      const ds = y + '-' + pad(m + 1) + '-' + pad(d), future = ds > t;
      const n = has('nicole', ds), e = has('elisa', ds);
      cells += `<button class="day ${ds === t ? 'today' : ''} ${future ? 'future' : ''}" data-day="${ds}" ${future ? 'disabled' : ''} aria-label="${d} ${MESI[m]}: Nicole ${n ? 'uscita' : 'no'}, Elisa ${e ? 'uscita' : 'no'}">
        <span>${d}</span><span class="dots"><i class="dot n ${n ? 'full' : ''}"></i><i class="dot e ${e ? 'full' : ''}"></i></span></button>`;
    }
    const now = new Date(), atNow = y === now.getFullYear() && m === now.getMonth();
    return `<div class="card cal-card">
      <div class="cal-head"><button class="arrow" data-m="-1" aria-label="Mese precedente">‹</button><h2>${MESI[m]} ${y}</h2><button class="arrow" data-m="1" aria-label="Mese successivo" ${atNow ? 'disabled' : ''}>›</button></div>
      <div class="grid">${['L', 'M', 'M', 'G', 'V', 'S', 'D'].map((x) => `<div class="dow">${x}</div>`).join('')}${cells}</div>
      <div class="legend"><span><i style="background:var(--nicole)"></i>Nicole</span><span><i style="background:var(--elisa)"></i>Elisa</span></div>
    </div>`;
  }

  function statsHTML() {
    const now = new Date();
    return `<div class="card"><h2>I nostri numeri</h2>${IDS.map((id) => {
      const w = weekActive(id), col = id === 'nicole' ? 'var(--nicole)' : 'var(--elisa)';
      return `<div class="stat"><div class="stat-name c-${id}">${PEOPLE[id].name}</div>
        <div class="nums"><div class="num"><b>${streak(id)}</b><span>giorni di fila</span></div><div class="num"><b>${monthCount(id, now.getFullYear(), now.getMonth())}</b><span>uscite questo mese</span></div></div>
        <div class="bar" role="img" aria-label="${w} giorni su 7"><i style="width:${(w / 7) * 100}%;background:${col}"></i></div>
        <div class="barlabel">Giorni attivi questa settimana: <b>${w} su 7</b></div></div>`;
    }).join('')}</div>`;
  }

  function progressHTML() {
    const weeks = 10, ws0 = weekStart(new Date()), starts = [];
    for (let i = weeks - 1; i >= 0; i--) starts.push(addDays(ws0, -7 * i));
    const agg = (id, s) => { let min = 0, days = 0; for (let i = 0; i < 7; i++) { const r = S.data[key(id, ymd(addDays(s, i)))]; if (r) { days++; min += r.minutes || 0; } } return { min, days }; };
    const series = IDS.map((id) => starts.map((s) => agg(id, s)));
    const anyMin = series.some((a) => a.some((x) => x.min > 0));
    const val = (x) => (anyMin ? x.min : x.days);
    const max = Math.max(anyMin ? 40 : 7, ...series.flat().map(val));
    const top = anyMin ? Math.ceil(max / 40) * 40 : 8;
    const W = 340, H = 200, L = 30, B = 26, T = 10, gw = (W - L - 4) / weeks, bw = Math.min(12, gw / 2 - 2), ph = H - B - T;
    let g = '';
    for (let i = 0; i <= 4; i++) {
      const v = (top / 4) * i, yy = T + ph - (v / top) * ph;
      g += `<line x1="${L}" x2="${W}" y1="${yy}" y2="${yy}"></line><text x="${L - 5}" y="${yy + 4}" font-size="11" text-anchor="end">${Number.isInteger(v) ? v : v.toFixed(1)}</text>`;
    }
    starts.forEach((s, i) => {
      const cx = L + gw * i + gw / 2;
      IDS.forEach((id, k) => {
        const v = val(series[k][i]), h = (v / top) * ph, x = cx + (k ? 1 : -bw - 1);
        if (v > 0) g += `<rect class="${k ? 'be' : 'bn'}" x="${x}" y="${T + ph - h}" width="${bw}" height="${h}" rx="3"></rect>`;
      });
      if (i % 2 === (weeks - 1) % 2) g += `<text x="${cx}" y="${H - 8}" font-size="11" text-anchor="middle">${s.getDate()}/${s.getMonth() + 1}</text>`;
    });
    const blocks = IDS.map((id) => {
      const days = allDays(id).length;
      return `<div class="who-block"><div class="who-title c-${id}">${PEOPLE[id].name}</div>
        <div class="sum"><div><b>${days}</b><span>uscite totali</span></div><div><b>${totalMinutes(id)}</b><span>minuti totali</span></div><div><b>${longest(id)}</b><span>serie più lunga</span></div></div></div>`;
    }).join('');
    return `
      <div class="top"><div><div class="hello">Il nostro cammino</div><h1 class="who">Progressi</h1></div></div>
      <div class="card" style="margin-top:0"><h2>${anyMin ? 'Minuti per settimana' : 'Giorni attivi per settimana'}</h2>
        <div class="legend" style="margin:0 0 8px"><span><i style="background:var(--nicole)"></i>Nicole</span><span><i style="background:var(--elisa)"></i>Elisa</span></div>
        <svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Grafico delle ultime ${weeks} settimane">${g}</svg>
        <p class="note" style="font-size:14px;margin-top:6px">Ogni gruppo è una settimana (la data è il lunedì).${anyMin ? '' : ' Quando segnerete anche i minuti, qui vedrete i minuti.'}</p></div>
      <div class="card"><h2>In tutto</h2>${blocks}</div>
      ${infoHTML()}
      ${settingsHTML()}`;
  }

  function settingsHTML() {
    const n = S.notif;
    let notif = '';
    if (n.state === 'on') {
      notif = `<p class="note" style="margin-bottom:12px">🔔 Notifiche attive su questo telefono (come <b>${PEOPLE[S.me].name}</b>).</p>
        <div class="stack"><button class="btn ghost block" id="test-notif">Invia una notifica di prova</button><button class="btn warn block" id="disable-notif">Disattiva le notifiche</button></div>`;
    } else if (n.state === 'needs-install') {
      notif = `<p class="note">Per le notifiche, aggiungi prima Corriamo alla schermata Home: Condividi → Aggiungi alla schermata Home, poi aprila da lì.</p>`;
    } else if (n.state === 'denied') {
      notif = `<p class="note">Le notifiche sono bloccate. Riattivale da Impostazioni di iPhone → Notifiche → Corriamo.</p>`;
    } else if (n.state === 'unsupported') {
      notif = `<p class="note">Questo dispositivo non supporta le notifiche (serve iOS 16.4 o successivo).</p>`;
    } else if (n.state === 'noconfig') {
      notif = `<p class="note">Le notifiche non sono ancora configurate (vedi la guida).</p>`;
    } else {
      notif = `<button class="btn block" id="enable-notif">${n.busy ? 'Un attimo…' : 'Attiva le notifiche'}</button>`;
    }
    return `<div class="card"><h2>Notifiche</h2>${notif}</div>
      <div class="card"><h2>Impostazioni</h2><p class="note" style="margin-bottom:12px">Telefono di <b>${PEOPLE[S.me].name}</b>.</p>
        <button class="btn warn block" id="reset">Cambia codice di famiglia</button></div>`;
  }

  function sheetHTML() {
    const d = S.sheetDay, dt = parse(d), title = `${GIORNI[dt.getDay()]} ${dt.getDate()} ${MESI[dt.getMonth()]}`;
    return `<div class="overlay" id="ov"><div class="sheet" role="dialog" aria-label="${title}">
      <h3>${title}</h3><p class="sub">Tocca per aggiungere o togliere un’uscita.</p>
      ${IDS.map((id) => { const on = has(id, d); return `<div class="prow"><b class="c-${id}">${PEOPLE[id].name}</b><button class="toggle ${id} ${on ? 'on' : ''}" data-tg="${id}">${on ? '✓ Uscita' : 'Non uscita'}</button></div>`; }).join('')}
      <button class="btn ghost block" id="close" style="margin-top:14px">Fatto</button></div></div>`;
  }
  function confirmHTML() {
    return `<div class="overlay" id="ov"><div class="sheet" role="dialog"><h3 style="text-transform:none">Togliere l’uscita di oggi?</h3>
      <p class="sub">Nessun problema, puoi segnarla di nuovo quando vuoi.</p>
      <div class="stack"><button class="btn block" id="undo-yes">Sì, toglila</button><button class="btn ghost block" id="undo-no">No, lascia così</button></div></div></div>`;
  }

  /* ---------- Collegamenti ai tocchi ---------- */
  function bind() {
    app.querySelectorAll('[data-tab]').forEach((b) => b.onclick = () => { S.view = b.dataset.tab; render(); if (b.dataset.goto === 'info') { const i = $('#info'); if (i) i.scrollIntoView(); } else window.scrollTo(0, 0); });
    app.querySelectorAll('[data-me]').forEach((b) => b.onclick = () => { S.me = b.dataset.me; store.set('me', S.me); render(); if (S.notif.state === 'on') saveSubscription().catch(() => {}); });
    const big = $('#big');
    if (big) big.onclick = () => {
      const t = todayStr();
      if (has(S.me, t)) { S.confirmUndo = true; render(); return; }
      S.justDone = true; setOuting(S.me, t, true, { notify: true });
    };
    app.querySelectorAll('[data-kind]').forEach((b) => b.onclick = () => {
      const t = todayStr(), cur = (S.data[key(S.me, t)] || {}).kind;
      setOuting(S.me, t, true, { kind: cur === b.dataset.kind ? null : b.dataset.kind });
    });
    app.querySelectorAll('[data-min]').forEach((b) => b.onclick = () => {
      const t = todayStr(), cur = (S.data[key(S.me, t)] || {}).minutes, v = Number(b.dataset.min);
      setOuting(S.me, t, true, { minutes: cur === v ? null : v });
    });
    const min = $('#min');
    if (min) min.onchange = () => {
      let v = parseInt(min.value, 10); if (!(v > 0)) v = null; else if (v > 600) v = 600;
      setOuting(S.me, todayStr(), true, { minutes: v });
    };
    app.querySelectorAll('[data-m]').forEach((b) => b.onclick = () => {
      let { y, m } = S.month; m += Number(b.dataset.m); if (m < 0) { m = 11; y--; } if (m > 11) { m = 0; y++; } S.month = { y, m }; render();
    });
    app.querySelectorAll('[data-day]').forEach((b) => b.onclick = () => { S.sheetDay = b.dataset.day; render(); });
    app.querySelectorAll('[data-tg]').forEach((b) => b.onclick = () => {
      const id = b.dataset.tg, d = S.sheetDay, on = !has(id, d);
      setOuting(id, d, on, id === S.me && d === todayStr() ? { notify: true } : {});
    });
    const close = () => { S.sheetDay = null; S.confirmUndo = false; render(); };
    ['#close', '#undo-no'].forEach((s) => { const e = $(s); if (e) e.onclick = close; });
    const ov = $('#ov'); if (ov) ov.onclick = (ev) => { if (ev.target === ov) close(); };
    const yes = $('#undo-yes'); if (yes) yes.onclick = () => { S.confirmUndo = false; setOuting(S.me, todayStr(), false); };
    const sn = $('#sync-now'); if (sn) sn.onclick = async () => { sn.textContent = 'Un attimo…'; S.err = null; await sync(); toast(isSynced() ? 'Tutto sincronizzato ✓' : 'Non sincronizzato: guarda il motivo qui sopra'); };
    const en = $('#enable-notif'); if (en) en.onclick = enableNotifications;
    const di = $('#disable-notif'); if (di) di.onclick = disableNotifications;
    const te = $('#test-notif'); if (te) te.onclick = testNotification;
    const rs = $('#reset'); if (rs) rs.onclick = () => {
      if (confirm('Vuoi cambiare il codice di famiglia su questo telefono? Le uscite restano salvate online.')) {
        disableNotifications(true).finally(() => { ['family', 'me', 'code', 'data', 'queue', 'lastsync'].forEach(store.del); location.reload(); });
      }
    };
  }

  /* ---------- Notifiche push ---------- */
  const isStandalone = () => window.navigator.standalone === true || (window.matchMedia && matchMedia('(display-mode: standalone)').matches);
  const b64ToBytes = (s) => { const p = '='.repeat((4 - s.length % 4) % 4), b = atob((s + p).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from(b, (c) => c.charCodeAt(0)); };
  const bytesToB64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)));

  async function refreshNotifState() {
    let st;
    if (!pushConfigured()) st = 'noconfig';
    else if (!('serviceWorker' in navigator) || !('PushManager' in window)) st = isStandalone() ? 'unsupported' : 'needs-install';
    else if (!isStandalone()) st = 'needs-install';
    else if (typeof Notification === 'undefined') st = 'unsupported';
    else if (Notification.permission === 'denied') st = 'denied';
    else if (Notification.permission === 'granted') {
      try {
        const reg = await navigator.serviceWorker.ready; let sub = await reg.pushManager.getSubscription();
        if (!sub) { sub = await subscribe(reg); }
        st = sub ? 'on' : 'off';
        if (sub) saveSubscription().catch(() => {});   // tiene aggiornato il server (anche dopo un cambio persona)
      } catch (e) { st = 'off'; }
    } else st = 'off';
    S.notif.state = st; render();
  }
  const subscribe = (reg) => reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(C.VAPID_PUBLIC_KEY) });
  async function saveSubscription() {
    const reg = await navigator.serviceWorker.ready, sub = await reg.pushManager.getSubscription();
    if (!sub) return;
    const j = sub.toJSON();
    await rpc('save_sub', { p_family: S.family, p_person: S.me, p_endpoint: sub.endpoint, p_p256dh: j.keys.p256dh, p_auth: j.keys.auth });
  }
  async function enableNotifications() {
    if (S.notif.busy) return;
    S.notif.busy = true; render();
    try {
      const perm = await Notification.requestPermission();      // si chiede solo dopo il tocco
      if (perm !== 'granted') { S.notif.busy = false; S.notif.state = perm === 'denied' ? 'denied' : 'off'; toast('Nessun problema, potrai attivarle quando vuoi'); render(); return; }
      const reg = await navigator.serviceWorker.ready;
      const sub = (await reg.pushManager.getSubscription()) || (await subscribe(reg));
      if (!sub) throw new Error('nosub');
      await saveSubscription();
      S.notif.state = 'on'; toast('Notifiche attivate 🔔');
    } catch (e) { toast('Non sono riuscita ad attivarle. Riprova tra poco.'); S.notif.state = 'off'; }
    S.notif.busy = false; render();
  }
  async function disableNotifications(silent) {
    try {
      const reg = await navigator.serviceWorker.ready, sub = await reg.pushManager.getSubscription();
      if (sub) { const ep = sub.endpoint; await sub.unsubscribe(); await rpc('delete_sub', { p_family: S.family, p_endpoint: ep }).catch(() => {}); }
      S.notif.state = 'off'; if (silent !== true) { toast('Notifiche disattivate'); render(); }
    } catch (e) { if (silent !== true) toast('Non sono riuscita a disattivarle'); }
  }
  async function testNotification() {
    try {
      const reg = await navigator.serviceWorker.ready, sub = await reg.pushManager.getSubscription();
      if (!sub) throw new Error('nosub');
      await saveSubscription();
      const r = await callPush({ action: 'test', endpoint: sub.endpoint });
      if (r && r.sent === 0) { S.pushErr = 'Il servizio notifiche ha rifiutato l’invio: ' + ((r.errors && r.errors[0]) || (r.removed ? 'iscrizione scaduta, riattiva le notifiche' : 'motivo sconosciuto')); toast('Invio non riuscito, vedi Info'); }
      else { S.pushErr = null; toast('Inviata! Arriva tra qualche secondo'); }
    } catch (e) {
      S.pushErr = e.status === 410 ? 'Il server non trova questo telefono tra quelli registrati.' : 'La funzione di invio ha risposto con un errore' + (e.status ? ' (' + e.status + ')' : '') + ': ' + (e.detail || e.message);
      toast(e.status === 410 ? 'Telefono non registrato: riattiva le notifiche' : 'Invio non riuscito, vedi Info');
    }
    render();
  }

  /* ---------- Avvio ---------- */
  if ('serviceWorker' in navigator) {
    // Aggiornamento automatico: quando c'è una versione nuova dell'app, il telefono la scarica e ricarica da solo
    let hadController = !!navigator.serviceWorker.controller, reloading = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!hadController) { hadController = true; return; }          // primissima installazione: niente ricarica
      if (reloading) return;
      const a = document.activeElement;
      if (a && a.tagName === 'INPUT') return;                        // non interrompere chi sta scrivendo
      reloading = true; location.reload();
    });
    navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then((reg) => {
      const check = () => reg.update().catch(() => {});
      document.addEventListener('visibilitychange', () => { if (!document.hidden) check(); });
      setInterval(check, 30 * 60 * 1000);
    }).catch(() => {});
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden) sync(); });
  window.addEventListener('online', sync);
  setInterval(() => { if (!document.hidden) sync(); }, 60000);
  render(); sync(); if (S.family) refreshNotifState();
  window.__corriamo = S;   // solo per i collaudi
})();
