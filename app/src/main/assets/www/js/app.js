'use strict';
/* Interfața: biblioteca, crearea cărților, meniurile cititorului, setările. */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const NATIVE = window.Android || null;
function nat(fn, ...a) {
  try { if (NATIVE && typeof NATIVE[fn] === 'function') return NATIVE[fn](...a); } catch (e) { console.warn('native', fn, e); }
  return undefined;
}
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
const fmtN = n => n.toLocaleString('ro-RO');
function hex6(h) { h = (h || '#000').replace('#', ''); if (h.length === 3) h = h.split('').map(c => c + c).join(''); return h.slice(0, 6); }
function shade(hex, amt) {
  const n = parseInt(hex6(hex), 16), t = amt < 0 ? 0 : 255, p = Math.abs(amt);
  const m = v => Math.round(v + (t - v) * p);
  return '#' + ((1 << 24) | (m(n >> 16 & 255) << 16) | (m(n >> 8 & 255) << 8) | m(n & 255)).toString(16).slice(1);
}
const lum = hex => { const n = parseInt(hex6(hex), 16); return (0.299 * (n >> 16 & 255) + 0.587 * (n >> 8 & 255) + 0.114 * (n & 255)) / 255; };

// ================= Setări =================
const DEF = {
  font: 'serif', fs: 20, lh: 1.55, ls: 0, fw: 400, align: 'justify', hyph: true, ind: 1.2, psp: 0.3, marginX: 22, marginY: 8,
  theme: 'cream', bg: '', fg: '', texture: true, spine: true,
  sysBright: true, bright: 0.6, warm: 0, dim: 0,
  anim: 'curl', speed: 500, spread: 'auto', dropcap: true, ttsRate: 1, ttsLang: 'auto', ttsVoiceRo: '', ttsVoiceEn: '', libView: 'shelf', libFilter: 'all', libGenre: '', libGroup: false, lockApp: false,
  uiTheme: 'auto', accent: '', showContinue: true, tapZones: true, volKeys: true, keepOn: true, fullscreen: true, showHead: true, showFoot: true,
  libSort: 'recent',
};
let S = Object.assign({}, DEF);
try { Object.assign(S, JSON.parse(localStorage.getItem('settings') || '{}')); } catch (e) { /* setări corupte → implicite */ }
const saveS = () => { try { localStorage.setItem('settings', JSON.stringify(S)); } catch (e) { /* ignor */ } };

const THEMES = [
  ['white', 'Alb', '#ffffff', '#1d1d1d'], ['cream', 'Crem', '#f8f1e3', '#2b2620'], ['sepia', 'Sepia', '#f0dfbf', '#4a3826'],
  ['old', 'Pergament', '#e6d3ab', '#3b2f1e'], ['gray', 'Gri', '#dcdcd8', '#232323'], ['mint', 'Mentă', '#dcebdc', '#1f2d20'],
  ['sky', 'Cer', '#dfe8f1', '#1c2733'], ['dusk', 'Amurg', '#2e3440', '#d8d2c4'], ['night', 'Noapte', '#1c1b1d', '#bab4a8'],
  ['amoled', 'AMOLED', '#000000', '#9a958b'],
];
const FONTS = [
  ['serif', 'Serif clasic'], ['sans-serif', 'Sans modern'], ['"sans-serif-light", sans-serif', 'Sans subțire'],
  ['"sans-serif-condensed", sans-serif', 'Sans îngust'], ['"sans-serif-medium", sans-serif', 'Sans mediu'],
  ['"serif-monospace", monospace', 'Mașină de scris'], ['monospace', 'Monospace'], ['"casual", cursive', 'Casual'],
  ['cursive', 'Caligrafic'],
];
const COLORS = ['#8b3a2e', '#2e5b8b', '#2f6b4f', '#6b4f8b', '#9a6b22', '#3b3b40', '#a0522d', '#1f4e5f', '#7a2e4f', '#556b2f', '#b03a48', '#24496b'];
const NOISE = `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='220' height='220'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='.85' numOctaves='3' stitchTiles='stitch'/%3E%3CfeColorMatrix values='0 0 0 0 .35 0 0 0 0 .28 0 0 0 0 .18 0 0 0 .09 0'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)'/%3E%3C/svg%3E")`;
const SPINE = 'linear-gradient(90deg,rgba(0,0,0,.11) 0,rgba(0,0,0,.035) 2.5%,rgba(0,0,0,0) 7%,rgba(0,0,0,0) 97%,rgba(0,0,0,.05) 100%)';
const SPINE_L = 'linear-gradient(270deg,rgba(0,0,0,.13) 0,rgba(0,0,0,.04) 3%,rgba(0,0,0,0) 8%,rgba(0,0,0,0) 97%,rgba(0,0,0,.05) 100%)';
let customFonts = [];
// categorii de cărți (se poate scrie și una proprie)
const GENRES = ['Roman', 'Poezie', 'Teatru', 'Povești și copii', 'SF și fantasy', 'Polițist și thriller', 'Istorie', 'Biografii și memorii',
  'Dezvoltare personală', 'Știință', 'Religie și spiritualitate', 'Școală și manuale', 'Business și bani', 'Hobby și ghiduri', 'Altele'];
const NO_GENRE = 'Fără categorie';
// categoria sugerată din metadatele EPUB (dc:subject)
function guessGenre(subject) {
  const s = String(subject || '').toLowerCase();
  if (!s) return '';
  const rules = [[/poe|poez|vers/, 'Poezie'], [/fantas|science fiction|sf\b|sci-fi|științifico/, 'SF și fantasy'], [/myster|thrill|crime|detect|polițist|politist/, 'Polițist și thriller'],
    [/child|juvenil|copii|basm|povest/, 'Povești și copii'], [/biograph|memoir|memori|biografi/, 'Biografii și memorii'], [/histor|istori/, 'Istorie'],
    [/self-help|personal|motiva|psiholog/, 'Dezvoltare personală'], [/relig|spirit|teolog|bibli/, 'Religie și spiritualitate'], [/business|econom|financ|bani/, 'Business și bani'],
    [/drama|teatr|play/, 'Teatru'], [/scien|știin|stiint|math|fizic/, 'Știință'], [/fiction|roman|novel|literat/, 'Roman']];
  for (const [re, g] of rules) if (re.test(s)) return g;
  return '';
}
   // {id, name}

// ================= Utilitare UI =================
function toast(msg, ms = 2200) {
  const t = $('#toast');
  t.textContent = msg; t.classList.add('show');
  clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.remove('show'), ms);
}
function modal(html) {
  const m = $('#modal');
  m.innerHTML = '<div class="mbox">' + html + '</div>';
  m.classList.add('open');
  m.onclick = e => { if (e.target === m) closeModal(); };
  return m.firstChild;
}
function closeModal() { const m = $('#modal'); m.classList.remove('open'); m.innerHTML = ''; }
function confirmBox(title, msg, okLabel = 'Da', danger = false) {
  return new Promise(res => {
    const b = modal(`<h3>${esc(title)}</h3><p>${esc(msg)}</p><div class="row2"><button class="no">Renunță</button><button class="ok ${danger ? 'danger' : ''}">${esc(okLabel)}</button></div>`);
    b.querySelector('.no').onclick = () => { closeModal(); res(false); };
    b.querySelector('.ok').onclick = () => { closeModal(); res(true); };
  });
}
function actionSheet(title, acts) {
  const b = modal(`<h3>${esc(title)}</h3><div class="acts">${acts.map((a, i) => `<button data-i="${i}" class="${a.danger ? 'danger' : ''}">${a.label}</button>`).join('')}</div>`);
  b.querySelectorAll('button').forEach(btn => { btn.onclick = () => { closeModal(); acts[+btn.dataset.i].fn(); }; });
}
let screen = 'library';
function show(id) {
  $$('.screen').forEach(s => s.classList.toggle('active', s.id === id));
  screen = id;
}
const coverHTML = b => b.cover && /^data:image\/[\w+.-]+;base64,[A-Za-z0-9+/=]+$/.test(b.cover)
  ? `<div class="cover has-img" style="background-image:url('${b.cover}')"></div>`
  : (c => `<div class="cover${lum(c) > 0.62 ? ' light' : ''}" style="--c:${c};--c2:${shade(c, lum(c) > 0.62 ? -0.12 : -0.38)}"><div class="cv-title">${esc(b.title)}</div><div class="cv-author">${esc(b.author || '')}</div></div>`)(Book.safeColor(b.color));

// ================= Biblioteca =================
let libBooks = new Map();
const libFold = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
async function renderLibrary() {
  if (screen !== 'library') return;
  let all = await DB.all('books');
  libBooks = new Map(all.map(b => [b.id, b]));
  // căutare (titlu, autor, format, fișier) + filtru
  const qy = libFold($('#libSearch').value.trim());
  const F = { all: () => true, reading: b => b.lastRead && (b.pct || 0) > 0 && (b.pct || 0) < 99, unread: b => !b.lastRead, done: b => (b.pct || 0) >= 99, ms: b => !!b.writer };
  let books = all.filter(F[S.libFilter] || F.all);
  if (S.libGenre) books = books.filter(b => (b.genre || NO_GENRE) === S.libGenre);
  if (qy) books = books.filter(b => libFold([b.title, b.author, b.genre, b.from, b.fmt, b.src && b.src.name, b.writer ? 'manuscris' : ''].join(' ')).includes(qy));
  const hasGenres = all.some(b => b.genre);
  $('#libView').innerHTML = S.libView === 'shelf' ? '<svg class="ico" viewBox="0 0 24 24"><rect x="4" y="4" width="7" height="7" rx="1"/><rect x="13" y="4" width="7" height="7" rx="1"/><rect x="4" y="13" width="7" height="7" rx="1"/><rect x="13" y="13" width="7" height="7" rx="1"/></svg>' : '<svg class="ico" viewBox="0 0 24 24"><path d="M5 4v16M9 6v14M13 4v16M17.5 6.5l3 13"/><path d="M3 20h18"/></svg>';
  // filtrele active: insignă pe buton + etichete care se pot șterge cu o atingere
  const act = [];
  if (S.libFilter !== 'all') act.push(['f', (STATES.find(x => x[0] === S.libFilter) || ['', ''])[1]]);
  if (S.libGenre) act.push(['g', S.libGenre]);
  if (S.libSort !== 'recent') act.push(['s', (SORTS.find(x => x[0] === S.libSort) || ['', ''])[1]]);
  if (S.libGroup) act.push(['grp', 'Pe categorii']);
  $('#fCount').textContent = act.length; $('#fCount').classList.toggle('hidden', !act.length);
  $('#libFilterBtn').classList.toggle('on', act.length > 0);
  $('#activeFilters').innerHTML = act.map(([k, n]) => `<button data-clear="${k}">${esc(n)}</button>`).join('');
  $('#noMatch').classList.toggle('hidden', !(all.length && !books.length));
  const sorts = {
    recent: (a, b) => (b.lastRead || b.added) - (a.lastRead || a.added),
    added: (a, b) => b.added - a.added,
    title: (a, b) => a.title.localeCompare(b.title, 'ro'),
    author: (a, b) => (a.author || '').localeCompare(b.author || '', 'ro') || a.title.localeCompare(b.title, 'ro'),
  };
  books.sort(sorts[S.libSort] || sorts.recent);
  $('#emptyLib').classList.toggle('hidden', all.length > 0);
  const shelf = S.libView === 'shelf';
  $('#bookGrid').classList.toggle('hidden', shelf);
  $('#shelfView').classList.toggle('hidden', !shelf);
  if (shelf) Shelf.render(books, S.libGroup && hasGenres ? (b => b.genre || NO_GENRE) : null);
  $('#bookGrid').innerHTML = shelf ? '' : books.map(b => {
    const p = Math.round(b.pct || 0);
    const sub = b.lastRead ? (p >= 99 ? 'Terminată' : p + '% citit') : 'Necitită';
    return `<div class="book" data-id="${b.id}">${coverHTML(b)}<button class="bmore" aria-label="Opțiuni">⋮</button>
      <div class="bmeta"><div class="btitle">${esc(b.title)}</div><div class="bsub">${esc(b.author || '')}${b.author ? ' · ' : ''}${sub}</div>
      <div class="bar"><i style="width:${p}%"></i></div></div></div>`;
  }).join('');
  const last = qy || S.libFilter !== 'all' || S.libGenre || !S.showContinue ? null : all.filter(b => b.lastRead && (b.pct || 0) < 99 && !b.writer).sort((a, b) => b.lastRead - a.lastRead)[0];
  $('#continueBox').innerHTML = last ? `<div class="continue" data-id="${last.id}">${coverHTML(last)}<div class="ct"><small>Continuă lectura</small><b>${esc(last.title)}</b><span>${[last.chap ? esc(last.chap) : '', Math.round(last.pct || 0) + '%'].filter(Boolean).join(' · ')}</span><div class="bar"><i style="width:${Math.round(last.pct || 0)}%"></i></div></div></div>` : '';
}
function bookActions(id) {
  DB.get('books', id).then(b => {
    if (!b) return;
    actionSheet(b.title, [
      { label: '📖 Citește', fn: () => openBook(id) },
      { label: '✏️ Editează (titlu, autor, categorie, copertă)', fn: () => editBook(b) },
      ...(b.fmt === 'Scanare' ? [{ label: '📷 Adaugă pagini scanate', fn: () => addScanPages(b) }] : []),
      { label: '📤 Trimite unui prieten (criptat)', fn: () => sendBookToFriend(id) },
      { label: '✍️ Editează textul (mod scriitor)', fn: () => openWriter(id) },
      { label: '📦 Exportă ca EPUB', fn: () => exportEpub(b) },
      { label: '♻️ Reprocesează (aplică formatarea nouă)', fn: () => reprocess(b) },
      { label: '📄 Exportă ca TXT', fn: () => exportTxt(b) },
      { label: '↺ Ia de la început', fn: async () => { b.pos = { s: 0, f: 0 }; b.pct = 0; b.lastRead = 0; await DB.put('books', b); renderLibrary(); } },
      { label: '🗑 Șterge cartea', danger: true, fn: async () => {
        if (await confirmBox('Ștergi cartea?', `„${b.title}” va fi ștearsă de pe acest dispozitiv. Nu se poate recupera.`, 'Șterge', true)) {
          await DB.del('texts', id); await DB.del('files', id); await DB.del('books', id); toast('Carte ștearsă'); renderLibrary();
        } } },
    ]);
  });
}
// ================= Selector de categorie (fără liste-pop-up de sistem) =================
// st = { genre, touched } ; afișează categoriile folosite (după frecvență), apoi cele standard, + „Categorie nouă”
function genrePicker(el, st, all) {
  const counts = new Map();
  (all || []).forEach(b => { if (b.genre) counts.set(b.genre, (counts.get(b.genre) || 0) + 1); });
  const draw = adding => {
    const used = [...counts.keys()].sort((a, b) => counts.get(b) - counts.get(a) || a.localeCompare(b, 'ro'));
    const list = used.concat(GENRES.filter(g => !counts.has(g)));
    if (st.genre && !list.includes(st.genre)) list.unshift(st.genre);
    el.innerHTML = `<div class="gpick"><div class="chips">
      <button type="button" data-g="" class="${!st.genre ? 'on' : ''}">Fără categorie</button>
      ${list.map(g => `<button type="button" data-g="${esc(g)}" class="${st.genre === g ? 'on' : ''}">${esc(g)}</button>`).join('')}
      <button type="button" class="add" data-new="1">＋ Categorie nouă</button></div>
      ${adding ? '<div class="newg"><input id="gNew" maxlength="60" placeholder="Numele categoriei" autocomplete="off" enterkeyhint="done"><button type="button" class="smallbtn" id="gAdd">Adaugă</button></div>' : ''}</div>`;
    if (adding) {
      const inp = el.querySelector('#gNew');
      setTimeout(() => { inp.focus(); inp.scrollIntoView({ block: 'center' }); }, 60);
      const add = () => { const v = inp.value.trim().replace(/\s+/g, ' '); if (v) { st.genre = v; st.touched = true; } draw(false); };
      el.querySelector('#gAdd').onclick = add;
      inp.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); add(); } };
    }
  };
  el.onclick = e => {
    const b = e.target.closest('button'); if (!b || b.id === 'gAdd') return;
    if (b.dataset.new) { draw(true); return; }
    if (b.dataset.g !== undefined) { st.genre = b.dataset.g; st.touched = true; draw(false); }
  };
  draw(false);
  return () => draw(false);
}

// ================= Editează cartea (ecran complet) =================
// Lucrăm pe o copie; nimic nu se scrie până la „Salvează”. Ieșirea cu modificări nesalvate cere confirmare.
let BE = null;
async function editBook(b) {
  if (!b) return;
  const all = await DB.all('books');
  const cst = { mode: !b.cover ? 'gen' : (b.cover === b.coverSrc ? 'file' : 'img'), file: b.coverSrc || '', img: b.cover && b.cover !== b.coverSrc ? b.cover : '' };
  if (b.cover && !b.coverSrc) { cst.mode = 'file'; cst.file = b.cover; }   // cărți vechi
  const gst = { genre: b.genre || '' };
  BE = { b, from: screen, cst, gst, color: Book.safeColor(b.color, COLORS[0]), lang: b.lang || '' };
  const fmtD = t => t ? new Date(t).toLocaleDateString('ro-RO', { day: 'numeric', month: 'long', year: 'numeric' }) : '—';
  $('#beBody').innerHTML = `
    <label class="fld">Titlu<input id="beTitle" maxlength="300" autocomplete="off" enterkeyhint="next"></label>
    <label class="fld">Autor<input id="beAuthor" maxlength="200" autocomplete="off" enterkeyhint="done"></label>
    <div class="fld">Categorie<div id="beGenre"></div></div>
    <div class="fld">Copertă<div id="beCover"></div></div>
    <div class="fld" id="beColorFld">Culoare copertă<div class="swatches" id="beColors"></div><small class="muted hidden" id="beColorNote">Culoarea se vede pe coperta generată și pe cotor.</small></div>
    <div class="fld">Limba cărții (pentru citirea cu voce)
      <div class="seg" id="beLang"><button type="button" data-l="">Automat</button><button type="button" data-l="ro">Română</button><button type="button" data-l="en">Engleză</button></div></div>
    <p class="beinfo">${[b.fmt || '', pl(Number(b.nch) || 1, '1 capitol', 'capitole'), '~' + pl(Number(b.words) || 0, '1 cuvânt', 'cuvinte'), 'adăugată ' + fmtD(b.added)].filter(Boolean).join(' · ')}</p>`;
  $('#beTitle').value = b.title || '';
  $('#beAuthor').value = b.author || '';
  const meta = () => ({ title: $('#beTitle').value.trim() || b.title, author: $('#beAuthor').value.trim(), color: BE.color });
  const syncColor = () => {
    const gen = BE.cst.mode === 'gen';
    $('#beColorFld').classList.toggle('dim', !gen);
    $('#beColorNote').classList.toggle('hidden', gen);
  };
  const drawCover = coverPicker($('#beCover'), cst, meta, syncColor);
  genrePicker($('#beGenre'), gst, all);
  swatches($('#beColors'), () => BE.color, c => { BE.color = c; drawCover(); });
  const drawLang = () => $$('#beLang button').forEach(x => x.classList.toggle('on', x.dataset.l === BE.lang));
  $('#beLang').onclick = e => { const x = e.target.closest('[data-l]'); if (x) { BE.lang = x.dataset.l; drawLang(); } };
  drawLang(); syncColor();
  $('#beTitle').oninput = drawCover;
  $('#beAuthor').oninput = drawCover;
  $('#beTitle').onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); $('#beAuthor').focus(); } };
  $('#beAuthor').onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); e.target.blur(); } };
  BE.orig = beSnapshot();
  show('bookEdit');
  $('#beBody').scrollTop = 0;
}
function beSnapshot() {
  return JSON.stringify([$('#beTitle').value.trim(), $('#beAuthor').value.trim(), BE.gst.genre, BE.color, BE.lang, BE.cst.mode, BE.cst.img]);
}
async function beSave() {
  if (!BE) return;
  const title = $('#beTitle').value.trim();
  if (!title) { toast('Titlul nu poate fi gol'); $('#beTitle').focus(); return; }
  const b = BE.b;
  b.title = title;
  b.author = $('#beAuthor').value.trim();
  b.genre = BE.gst.genre;
  b.color = BE.color;
  if (BE.lang) b.lang = BE.lang; else delete b.lang;           // automat = se detectează din text
  const nc = coverOf(BE.cst);
  if (nc !== (b.cover || '')) { b.cover = nc; delete b.spineColor; }
  if (BE.cst.file && !b.coverSrc) b.coverSrc = BE.cst.file;
  try { await DB.put('books', b); } catch (e) { toast('Nu am putut salva: ' + e.message, 4000); return; }
  toast('Salvat ✓');
  beClose();
}
async function beLeave() {
  if (!BE) return;
  if (beSnapshot() !== BE.orig && !await confirmBox('Renunți la modificări?', 'Modificările făcute nu au fost salvate.', 'Renunță la ele', true)) return;
  beClose();
}
function beClose() {
  const from = BE ? BE.from : 'library', b = BE && BE.b;
  BE = null;
  if (from === 'writer' && b) { show('writer'); $('#wBookTitle').value = b.title; }
  else { show('library'); renderLibrary(); }
  applyBars();
}
// câmpul cu tastatura deschisă rămâne vizibil
document.addEventListener('focusin', e => {
  if (screen === 'bookEdit' && e.target.matches('#beBody input')) setTimeout(() => e.target.scrollIntoView({ block: 'center', behavior: 'smooth' }), 280);
});

function swatches(el, get, set, list) {
  const draw = () => {
    el.innerHTML = (list || COLORS).map(c => `<button style="--c:${c}" data-c="${c}" class="${c === get() ? 'on' : ''}" aria-label="culoare"></button>`).join('');
    el.querySelectorAll('button').forEach(b => { b.onclick = () => { set(b.dataset.c); draw(); }; });
  };
  draw();
}

// ================= Export =================
const safeName = s => (s || 'carte').replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) || 'carte';
let saveResolve = null;
function saveBlob(name, mime, blob) {
  return new Promise(res => {
    if (NATIVE && NATIVE.saveFile) {
      const fr = new FileReader();
      fr.onload = () => { saveResolve = res; NATIVE.saveFile(name, mime, String(fr.result).split(',')[1] || ''); };
      fr.onerror = () => { toast('Eroare la pregătirea fișierului'); res(false); };
      fr.readAsDataURL(blob);
    } else {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob); a.download = name;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 8000);
      toast('Fișier descărcat'); res(true);
    }
  });
}
function wrapLines(g, text, maxW) {
  const words = String(text).split(/\s+/), lines = [];
  let line = '';
  for (const w of words) {
    const t = line ? line + ' ' + w : w;
    if (g.measureText(t).width > maxW && line) { lines.push(line); line = w; } else line = t;
  }
  if (line) lines.push(line);
  return lines;
}
function coverPng(b) {
  const c = document.createElement('canvas'); c.width = 600; c.height = 900;
  const g = c.getContext('2d');
  const grd = g.createLinearGradient(0, 0, 600, 900);
  grd.addColorStop(0, b.color); grd.addColorStop(1, shade(b.color, -0.4));
  g.fillStyle = grd; g.fillRect(0, 0, 600, 900);
  g.fillStyle = 'rgba(0,0,0,.18)'; g.fillRect(0, 0, 26, 900);
  g.strokeStyle = 'rgba(255,255,255,.5)'; g.lineWidth = 3; g.strokeRect(56, 46, 500, 808);
  g.fillStyle = '#fff'; g.textAlign = 'center';
  let size = 60, lines;
  do { g.font = `bold ${size}px serif`; lines = wrapLines(g, b.title, 430); size -= 4; } while (lines.length > 6 && size > 30);
  const lh = size * 1.25, y0 = 380 - (lines.length * lh) / 2;
  lines.forEach((l, i) => g.fillText(l, 306, y0 + i * lh));
  g.font = '48px serif'; g.fillText('❦', 306, y0 + lines.length * lh + 40);
  if (b.author) { g.font = 'italic 34px serif'; g.fillText(b.author, 306, 770); }
  return new Promise(r => c.toBlob(r, 'image/png'));
}
async function exportEpub(b, data) {
  toast('Pregătesc EPUB-ul…');
  try {
    data = data || await DB.get('texts', b.id);
    const blob = await Book.epub(b, data, (b.cover && Book.dataUrlBlob(b.cover)) || await coverPng(b));
    return await saveBlob(safeName(b.title) + '.epub', 'application/epub+zip', blob);
  } catch (e) { toast('Eroare EPUB: ' + e.message); return false; }
}
async function exportTxt(b) {
  const data = await DB.get('texts', b.id);
  return saveBlob(safeName(b.title) + '.txt', 'text/plain', new Blob([Book.toTxt(b, data)], { type: 'text/plain;charset=utf-8' }));
}

// ================= Mod scriitor =================
async function newManuscript() {
  const meta = {
    id: uid(), title: 'Carte nouă', author: '', color: COLORS[Math.floor(Math.random() * COLORS.length)],
    added: Date.now(), lastRead: 0, pos: { s: 0, f: 0 }, pct: 0, nch: 1, words: 0, chars: 0, writer: true, fmt: 'Manuscris',
  };
  await DB.put('texts', { id: meta.id, chapters: [{ t: 'Capitolul 1', p: [] }] });
  await DB.put('books', meta);
  await openWriter(meta.id);
  setTimeout(() => { const t = $('#wBookTitle'); t.focus(); t.select(); }, 300);
}
async function openWriter(id, ci) {
  const meta = await DB.get('books', id), data = await DB.get('texts', id);
  if (!meta || !data) { toast('Cartea nu a fost găsită'); return; }
  Shelf.closePeek();
  show('writer');
  // manuscris → ultimul capitol; carte importată → capitolul unde ai rămas cu cititul
  let start = meta.writer ? data.chapters.length - 1 : 0;
  if (!meta.writer && meta.chap) { const k = data.chapters.findIndex((c, i) => Book.chapTitle(c, i) === meta.chap); if (k >= 0) start = k; }
  Writer.open(meta, data, ci != null ? ci : start);
}
async function closeWriter() {
  await Writer.flush();
  Writer.closeChapters();
  show('library'); renderLibrary();
}
function writerMenu(meta) {
  actionSheet(meta.title, [
    { label: '📖 Citește cartea', fn: async () => { await Writer.flush(); openBook(meta.id); } },
    { label: '✏️ Detalii: autor, categorie, copertă', fn: async () => { await Writer.flush(); editBook(meta); } },
    { label: '📦 Exportă ca EPUB', fn: async () => { await Writer.flush(); exportEpub(meta); } },
    { label: '📄 Exportă ca TXT', fn: async () => { await Writer.flush(); exportTxt(meta); } },
    { label: '🗑 Șterge cartea', danger: true, fn: async () => {
      if (await confirmBox('Ștergi cartea?', `„${meta.title}” va fi ștearsă definitiv de pe acest dispozitiv.`, 'Șterge', true)) {
        await DB.del('texts', meta.id); await DB.del('files', meta.id); await DB.del('books', meta.id);
        show('library'); renderLibrary(); toast('Carte ștearsă');
      } } },
  ]);
}

// ================= Scanare pagini (cameră + recunoaștere text pe telefon) =================
let scanResolve = null;
function scanPages() {
  return new Promise(res => {
    if (!NATIVE || !NATIVE.scanPages) { toast('Scanarea funcționează în aplicația Android'); res(null); return; }
    scanResolve = res;
    NATIVE.scanPages(!!$('#scanImg').checked);
  });
}
async function doScan() {
  const pages = await scanPages();
  if (!pages || !pages.length) return;
  C.scan = C.scan.concat(pages);
  analyzed.clear();
  if (C.titleAuto && !$('#cTitle').value) $('#cTitle').value = '';
  syncCreate(); updatePreview();
  toast(`Am recunoscut textul din ${pages.length} ${pages.length === 1 ? 'pagină' : 'pagini'} ✓`);
}
async function addScanPages(b) {
  const f = await DB.get('files', b.id);
  let old = [];
  try { old = JSON.parse(new TextDecoder().decode(f.buf)).pages || []; } catch (e) { toast('Nu găsesc paginile scanate inițial'); return; }
  const pages = await scanPages();
  if (!pages || !pages.length) return;
  const all = old.concat(pages);
  const buf = new TextEncoder().encode(JSON.stringify({ olscan: 1, pages: all })).buffer;
  const r = await Book.load('scanare.olscan', buf, Object.assign({ enc: 'utf-8', para: 'auto', chap: 'auto', diac: true }, (b.src && b.src.opts) || {}));
  await DB.put('files', { id: b.id, name: 'scanare.olscan', buf });
  await DB.put('texts', { id: b.id, chapters: r.chapters });
  Object.assign(b, { nch: r.chapters.length, words: r.stats.words, chars: r.stats.chars, pos: { pct: (b.pct || 0) / 100 } });
  await DB.put('books', b);
  toast(`Adăugat: ${pages.length} pagini (total ${all.length}) ✓`);
  renderLibrary();
}

// ================= Alegerea copertei (generată / din fișier / imagine) =================
// st = { mode: 'gen'|'file'|'img', file, img } ; meta = { title, author, color } pentru previzualizare
function coverPicker(el, st, metaFn, onChange) {
  const draw = () => {
    const m = metaFn();
    const src = st.mode === 'file' ? st.file : st.mode === 'img' ? st.img : '';
    el.innerHTML = `<div class="coverpick">${coverHTML({ title: m.title || 'Titlu', author: m.author, color: m.color, cover: src })}
      <div class="chips">
        <button data-cm="gen" class="${st.mode === 'gen' ? 'on' : ''}">Generată (titlu + autor)</button>
        ${st.file ? `<button data-cm="file" class="${st.mode === 'file' ? 'on' : ''}">Din fișier</button>` : ''}
        <button data-cm="img" class="${st.mode === 'img' ? 'on' : ''}">${st.img ? 'Imaginea mea' : 'Alege o imagine…'}</button>
      </div></div>`;
  };
  el.onclick = async e => {
    const b = e.target.closest('[data-cm]'); if (!b) return;
    if (b.dataset.cm === 'img') {
      const f = await pickImage(); if (!f) return;
      const t = await imgThumb(f); if (!t) { toast('Imaginea nu a putut fi citită'); return; }
      st.img = t;
    }
    st.mode = b.dataset.cm; draw(); onChange && onChange();
  };
  draw();
  return draw;
}
function pickImage() {
  return new Promise(res => {
    const inp = $('#coverInput');
    inp.value = '';
    inp.onchange = () => res(inp.files[0] || null);
    inp.click();
  });
}
async function imgThumb(file) {
  try {
    const bmp = await createImageBitmap(file);
    const k = Math.min(1, 360 / bmp.width), c = document.createElement('canvas');
    c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', 0.85);
  } catch (e) { return ''; }
}
const coverOf = st => st.mode === 'file' ? (st.file || '') : st.mode === 'img' ? (st.img || '') : '';

// ================= Reprocesare (după actualizări ale aplicației) =================
async function reprocess(b) {
  const f = await DB.get('files', b.id);
  if (!f) { toast('Cartea a fost importată înainte să păstrez originalul – importă fișierul din nou.', 4500); return; }
  toast('Reprocesez…', 8000);
  try {
    const o = Object.assign({ enc: 'auto', para: 'auto', chap: 'auto', diac: true }, (b.src && b.src.opts) || {});
    const r = await Book.load(f.name, f.buf, o);
    await DB.put('texts', { id: b.id, chapters: r.chapters });
    Object.assign(b, { nch: r.chapters.length, words: r.stats.words, chars: r.stats.chars, fmt: r.format, pos: { pct: (b.pct || 0) / 100 } });
    if (r.cover) b.coverSrc = r.cover;
    await DB.put('books', b);
    toast('Gata – formatare actualizată ✓');
    renderLibrary();
  } catch (e) { toast('Eroare: ' + e.message, 4500); }
}

// ================= Backup / restaurare bibliotecă =================
const bufToB64 = buf => new Promise(res => { const fr = new FileReader(); fr.onload = () => res(String(fr.result).split(',')[1] || ''); fr.readAsDataURL(new Blob([buf])); });
async function backup(withFiles) {
  toast('Pregătesc backup-ul…', 8000);
  const books = await DB.all('books'), texts = await DB.all('texts');
  const out = { app: 'StUdyON', v: 1, date: new Date().toISOString(), settings: S, books, texts, files: [] };
  if (withFiles) for (const f of await DB.all('files')) out.files.push({ id: f.id, name: f.name, b64: await bufToB64(f.buf) });
  out.account = await Social.exportAccount();   // contul e salvat criptat (parolă / cod de recuperare), plus prietenii
  const d = new Date(), stamp = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  await saveBlob(`StUdyON-backup-${stamp}.json`, 'application/json', new Blob([JSON.stringify(out)], { type: 'application/json' }));
}
async function restore(file) {
  let o;
  try { o = JSON.parse(await file.text()); } catch (e) { toast('Fișierul nu e un backup valid'); return; }
  if (!o || (o.app !== 'StUdyON' && o.app !== 'OpenLibrary') || !Array.isArray(o.books)) { toast('Fișierul nu e un backup StUdyON'); return; }
  const have = new Set((await DB.all('books')).map(b => b.id));
  const nNew = o.books.filter(b => !have.has(b.id)).length;
  if (!await confirmBox('Restaurez biblioteca?', `${o.books.length} cărți în backup (${nNew} noi). Cărțile existente cu același id vor fi înlocuite cu varianta din backup, cu tot cu progresul.`, 'Restaurează')) return;
  for (const t of o.texts || []) if (t && /^[\w-]{1,64}$/.test(String(t.id))) await DB.put('texts', { id: t.id, chapters: Book.cleanChapters(t.chapters) });
  for (const b of o.books) { const m = Book.cleanMeta(b); if (m.id) await DB.put('books', m); }
  for (const f of o.files || []) await DB.put('files', { id: f.id, name: f.name, buf: b64ToBuf(f.b64) });
  let accMsg = '';
  if (o.account) {
    const r = await Social.importAccount(o.account);
    if (r === 'ok') accMsg = ` + contul „${o.account.me.u}” și ${(n => n === 1 ? 'un prieten' : n + ' prieteni')((o.account.friends || []).length)} (deblochează-l cu parola sau codul de recuperare)`;
    else if (r === 'other') accMsg = ' (contul din backup e diferit de cel de pe telefon – l-am lăsat pe cel actual)';
  }
  toast(`Restaurat: ${o.books.length} cărți${accMsg} ✓`, 5000);
  renderLibrary();
}

// ================= Carte nouă =================
const C = { src: 'file', files: [], color: COLORS[0], titleAuto: true, scan: [] };
function openCreate(files, text) {
  C.files = files || []; C.src = text != null ? 'paste' : 'file'; C.titleAuto = true; analyzed.clear(); C.scan = [];
  C.cover = { mode: 'gen', file: '', img: '', auto: true };
  C.drawCover = coverPicker($('#cCoverBox'), C.cover, () => ({ title: $('#cTitle').value.trim() || 'Carte nouă', author: $('#cAuthor').value.trim(), color: C.color }), () => { C.cover.auto = false; });
  C.color = COLORS[Math.floor(Math.random() * COLORS.length)];
  $('#pasteText').value = text || '';
  $('#cTitle').value = ''; $('#cAuthor').value = '';
  C.genre = { genre: '', touched: false };
  DB.all('books').then(all => { C.drawGenre = genrePicker($('#cGenreBox'), C.genre, all); });
  $('#cEpub').checked = false;
  if (C.files.length === 1) $('#cTitle').value = titleFromName(C.files[0].name);
  if (text) $('#cTitle').value = guessTitle(text);
  swatches($('#cColors'), () => C.color, c => { C.color = c; C.drawCover && C.drawCover(); });
  C.drawCover();
  syncCreate();
  show('create');
  updatePreview();
}
const titleFromName = n => n.replace(/\.[^.]+$/, '').replace(/[_]+/g, ' ').replace(/\s+/g, ' ').trim();
function guessTitle(t) { const l = t.split('\n').map(s => s.trim()).find(Boolean) || ''; return l.length < 70 ? l : ''; }
function syncCreate() {
  $$('#cSrc button').forEach(b => b.classList.toggle('on', b.dataset.src === C.src));
  $('#srcFile').classList.toggle('hidden', C.src !== 'file');
  $('#srcPaste').classList.toggle('hidden', C.src !== 'paste');
  $('#srcScan').classList.toggle('hidden', C.src !== 'scan');
  $('#scanInfo').textContent = C.scan.length ? `✔ ${C.scan.length} ${C.scan.length === 1 ? 'pagină scanată' : 'pagini scanate'} – poți continua cu încă un set` : '';
  $('#scanGo').textContent = C.scan.length ? '➕ Mai scanez pagini' : '📷 Scanează pagini';
  const multi = C.src === 'file' && C.files.length > 1;
  $('#singleFields').classList.toggle('hidden', multi);
  $('#fileInfo').innerHTML = C.files.length
    ? (multi ? `<b>${C.files.length} fișiere</b> – vor deveni ${C.files.length} cărți (titlul = numele fișierului).<br>` : '') +
      C.files.map(f => `📄 ${esc(f.name)} <span>(${fmtN(Math.round(f.buf.byteLength / 1024))} KB)</span>`).join('<br>')
    : 'Niciun fișier ales';
  $('#cChapReBox').classList.toggle('hidden', $('#cChap').value !== 'custom');
  $('#cSave').textContent = multi ? `Creează ${C.files.length} cărți` : 'Creează cartea';
}
const procOpts = () => ({ para: $('#cPara').value, chap: $('#cChap').value, custom: $('#cChapRe').value, diac: $('#cDiac').checked });
const analyzed = new Map();
// Citește și analizează un fișier (orice format suportat). Rezultatul se ține minte.
async function analyze(f) {
  const o = Object.assign({ enc: $('#cEnc').value }, procOpts());
  if (C.src === 'paste') return Object.assign(Book.process($('#pasteText').value, o), { enc: '—', format: 'text', title: '', author: '' });
  if (C.src === 'scan') {
    const k = 'scan|' + C.scan.length + '|' + JSON.stringify(o);
    if (!analyzed.has(k)) analyzed.set(k, Promise.resolve(Book.fromItems(PdfImport.fromOcr(C.scan), o)));
    return analyzed.get(k);
  }
  const key = f.name + '|' + f.buf.byteLength + '|' + JSON.stringify(o);
  o.onProgress = (i, n) => { const pv = $('#cPreview'); if (pv.dataset.busy) pv.innerHTML = `<span class="muted">Citesc PDF-ul: pagina ${i} din ${n}…</span>`; };
  if (!analyzed.has(key)) analyzed.set(key, Book.load(f.name, f.buf, o));
  return analyzed.get(key);
}
let previewSeq = 0;
const updatePreview = debounce(async () => {
  const pv = $('#cPreview'), btn = $('#cSave'), seq = ++previewSeq;
  if (screen !== 'create') return;
  btn.disabled = false;
  if (C.src === 'file' && !C.files.length) { pv.innerHTML = ''; return; }
  if (C.src === 'scan' && !C.scan.length) { pv.innerHTML = ''; return; }
  if (C.src === 'paste' && !$('#pasteText').value.trim()) { pv.innerHTML = '<span class="muted">Textul e gol.</span>'; return; }
  pv.innerHTML = '<span class="muted">Analizez fișierul…</span>';
  pv.dataset.busy = '1'; btn.disabled = true;
  let r;
  try { r = await analyze(C.files[0]); btn.disabled = false; }
  catch (e) {
    delete pv.dataset.busy;
    if (seq !== previewSeq) return;
    pv.innerHTML = `<div class="stat err">⚠ ${esc(C.files[0] ? C.files[0].name : '')}</div><div>${esc(e.message)}</div>`;
    btn.disabled = C.files.length <= 1;
    return;
  }
  delete pv.dataset.busy;
  if (seq !== previewSeq) return;
  if (C.files.length === 1) {
    // titlul: din metadatele fișierului; altfel primul titlu din document (mai bun decât numele fișierului)
    const firstT = (r.chapters.find(c => c.t) || {}).t || '';
    const seg = firstT.split(' · ');                    // pagina de titlu: „Titlu · Autor”
    if (C.titleAuto && r.title) $('#cTitle').value = r.title;
    else if (C.titleAuto && seg[0] && seg[0].length < 120 && !/^(capitolul|chapter|partea|cap\.)\s/i.test(seg[0])) {
      $('#cTitle').value = seg[0];
      if (!$('#cAuthor').value && !r.author && seg[1] && seg[1].length < 60) $('#cAuthor').value = seg[1];
    }
    if (!$('#cAuthor').value && r.author) $('#cAuthor').value = r.author;
  }
  if (C.files.length === 1 && C.genre && !C.genre.touched && !C.genre.genre && guessGenre(r.subject)) { C.genre.genre = guessGenre(r.subject); C.drawGenre && C.drawGenre(); }
  // coperta: din fișier doar dacă arată a copertă adevărată; altfel generată din titlu + autor
  C.cover.file = r.cover || '';
  if (C.cover.auto) C.cover.mode = r.cover && r.coverLike ? 'file' : 'gen';
  if (C.cover.mode === 'file' && !C.cover.file) C.cover.mode = 'gen';
  C.drawCover && C.drawCover();
  const ch = r.chapters.filter(c => c.t);
  // ce formatare s-a găsit + o mostră randată
  const fc = { tb: 0, h: 0, li: 0, q: 0, v: 0, st: 0 };
  for (const c of r.chapters) for (const b of c.p) if (b && typeof b === 'object') { if (fc[b.k] !== undefined) fc[b.k]++; if (/<[bi]>/.test(b.x || '')) fc.st++; }
  const fmtBits = [[fc.h, 'subtitluri'], [fc.tb, 'tabele'], [fc.li, 'elemente de listă'], [fc.q, 'citate'], [fc.v, 'versuri'], [fc.st, 'paragrafe cu bold/italic']]
    .filter(a => a[0]).map(a => `${a[0]} ${a[1]}`).join(' · ');
  const firstC = r.chapters.find(c => c.p.length) || { p: [] };
  const sample = firstC.p.slice(0, 6).map(b => Book.blockHtml(b)).join('');
  const modeNames = { blank: 'separate de rând gol', line: 'un rând = un paragraf', indent: 'cu indent' };
  const how = r.format === 'TXT' || r.format === 'text' ? `Codificare: ${esc(r.enc)} · paragrafe ${modeNames[r.stats.mode] || ''}` : `Format: ${esc(r.format)}`;
  pv.innerHTML = `<div class="stat">✔ ${pl(ch.length, '1 capitol', 'capitole')} · ${pl(r.stats.paras, '1 paragraf', 'paragrafe')} · ~${pl(r.stats.words, '1 cuvânt', 'cuvinte')}</div>
    <div class="muted">${how}${C.files.length > 1 ? ' · (previzualizare pentru primul fișier)' : ''}</div>
    ${ch.length ? `<ol>${ch.slice(0, 40).map(c => `<li>${esc(c.t)}</li>`).join('')}${ch.length > 40 ? `<li>… încă ${ch.length - 40}</li>` : ''}</ol>` : '<div class="muted" style="margin-top:6px">Nu am găsit capitole – cartea va fi un singur text continuu. Poți alege „Rânduri care încep cu…” mai sus.</div>'}
    ${fmtBits ? `<div class="muted" style="margin-top:6px">Formatare: ${fmtBits}</div>` : ''}
    <div class="sample flow-sample">${sample}</div>`;
}, 250);
async function saveCreate() {
  const btn = $('#cSave');
  const list = C.src === 'paste' ? [null] : C.src === 'scan' ? [{ name: 'scanare.olscan', buf: new TextEncoder().encode(JSON.stringify({ olscan: 1, pages: C.scan })).buffer, scan: true }] : C.files;
  if (C.src === 'scan' && !C.scan.length) { toast('Scanează întâi paginile'); return; }
  if (C.src === 'file' && !list.length) { toast('Alege întâi un fișier'); return; }
  if (C.src === 'paste' && !$('#pasteText').value.trim()) { toast('Lipește textul cărții'); return; }
  btn.disabled = true;
  const made = [], failed = [];
  try {
    for (let i = 0; i < list.length; i++) {
      const f = list[i];
      let r;
      try { r = f && f.scan ? await analyze(null) : await analyze(f); }
      catch (e) { failed.push((f ? f.name : 'text') + ': ' + e.message); continue; }
      const single = list.length === 1;
      const meta = {
        id: uid(),
        title: (single ? $('#cTitle').value.trim() : '') || r.title || (f && !f.scan ? titleFromName(f.name) : '') || (f && f.scan ? 'Carte scanată' : '') || 'Carte fără titlu',
        author: single ? $('#cAuthor').value.trim() : (r.author || ''),
        color: single ? C.color : COLORS[(i + COLORS.indexOf(C.color) + 1) % COLORS.length],
        added: Date.now() + i, lastRead: 0, pos: { s: 0, f: 0 }, pct: 0,
        nch: r.chapters.length, words: r.stats.words, chars: r.stats.chars,
        cover: single ? coverOf(C.cover) : (r.cover && r.coverLike ? r.cover : ''), coverSrc: r.cover || '', fmt: r.format, genre: C.genre.genre || (C.genre.touched ? '' : guessGenre(r.subject)), lang: detectLang(r.chapters),
        src: { name: f ? f.name : 'text.txt', opts: Object.assign({ enc: $('#cEnc').value }, procOpts()) },
      };
      const data = { id: meta.id, chapters: r.chapters };
      // păstrăm fișierul original → „Reprocesează” după actualizări, fără să-l mai cauți
      try { await DB.put('files', { id: meta.id, name: meta.src.name, buf: f ? f.buf : new TextEncoder().encode($('#pasteText').value).buffer }); } catch (e) { /* spațiu insuficient – cartea merge oricum */ }
      await DB.put('texts', data);
      await DB.put('books', meta);
      made.push([meta, data]);
    }
    if (failed.length) {
      const b = modal(`<h3>Nu am putut importa ${failed.length === 1 ? 'un fișier' : failed.length + ' fișiere'}</h3>${failed.map(f => `<p>${esc(f)}</p>`).join('')}<div class="row2"><button class="ok">Am înțeles</button></div>`);
      b.querySelector('.ok').onclick = closeModal;
      if (!made.length) return;
    }
    toast(made.length > 1 ? `${made.length} cărți create ✓` : 'Carte creată ✓');
    if ($('#cEpub').checked) for (const [m, d] of made) await exportEpub(m, d);
    show('library'); renderLibrary();
  } catch (e) {
    toast('Eroare: ' + e.message, 4000);
  } finally { btn.disabled = false; }
}
function readFiles(fileList) {
  return Promise.all(Array.from(fileList).map(f => f.arrayBuffer().then(buf => ({ name: f.name, buf }))));
}
function b64ToBuf(b64) {
  const s = atob(b64), u = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i);
  return u.buffer;
}

// ================= Cititor =================
let curBook = null, menuOpen = false;
const saveProgress = debounce(async () => {
  if (!curBook || !Reader.isOpen()) return;
  const st = Reader.state(), inf = Reader.info();
  curBook.pos = st; curBook.pct = inf.pct; curBook.chap = inf.chapTitle; curBook.lastRead = Date.now();
  try { await DB.put('books', curBook); } catch (e) { /* încercăm la următoarea pagină */ }
}, 600);

async function openBook(id) {
  const meta = await DB.get('books', id), data = await DB.get('texts', id);
  if (!meta || !data) { toast('Cartea nu a fost găsită'); return; }
  curBook = meta; _data = data;
  applyTypo(); applyLook();
  show('reader');
  hideMenus();
  deviceReader(true);
  await waitFont();
  // dacă intrăm în ecran complet, dimensiunea se schimbă – mai așteptăm puțin
  await new Promise(r => setTimeout(r, NATIVE && S.fullscreen ? 250 : 30));
  Reader.setMode(S.anim, S.speed);
  Reader.open(meta, data);
  $('#rBookTitle').textContent = meta.title;
  meta.lastRead = Date.now(); DB.put('books', meta);
}
function closeReader() {
  saveProgress();
  if (curBook && Reader.isOpen()) { const st = Reader.state(), inf = Reader.info(); Object.assign(curBook, { pos: st, pct: inf.pct, chap: inf.chapTitle, lastRead: Date.now() }); DB.put('books', curBook); }
  ttsStop();
  Reader.close(); curBook = null; _data = null; findTerm = ''; Reader.highlight('');
  $('#findInput').value = ''; $('#findList').innerHTML = ''; $('#findInfo').textContent = ''; $('#ribbon').classList.add('hidden');
  hideMenus();
  deviceReader(false);
  show('library'); renderLibrary();
  setTimeout(applyBars, 120);
}
function deviceReader(on) {
  nat('setFullscreen', on && S.fullscreen);
  nat('setKeepScreenOn', on && S.keepOn);
  nat('setVolumeKeys', on && S.volKeys);
  nat('setBrightness', on && !S.sysBright ? S.bright : -1);
}
function onPos(inf) {
  $('#rChapTitle').textContent = inf.chapTitle;
  $('#rPctLbl').textContent = (inf.pct < 10 ? inf.pct.toFixed(1) : Math.round(inf.pct)) + '%';
  $('#rPageLbl').textContent = inf.page + '/' + inf.total;
  if (!sliderDrag) $('#rSlider').value = Math.round(inf.pct * 10);
  $$('#tocList li').forEach(li => li.classList.toggle('cur', +li.dataset.i === inf.ci));
  updateRibbon();
  if (findTerm) setTimeout(() => Reader.highlight(findTerm), 0);
  saveProgress();
}
const uiOpen = () => menuOpen || $('#rSheet').classList.contains('open') || $('#tocPanel').classList.contains('open');
function hideMenus() {
  menuOpen = false;
  $('#rMenu').classList.add('hidden');
  $('#rSheet').classList.remove('open');
  $('#tocPanel').classList.remove('open');
}
function toggleMenu() {
  if (uiOpen()) { hideMenus(); return; }
  menuOpen = true;
  $('#rMenu').classList.remove('hidden');
}
function openSheet(tab) {
  menuOpen = false;
  $('#rMenu').classList.add('hidden');
  $('#rSheet').classList.add('open');
  selectTab(tab);
}
function selectTab(tab) {
  $$('.sheet-tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === tab));
  $$('.sheet-body').forEach(b => b.classList.toggle('on', b.id === 'tab-' + tab));
}
// ================= Semne de carte & căutare =================
function panelTab(t) {
  $$('.toc-tabs button').forEach(b => b.classList.toggle('on', b.dataset.pt === t));
  $$('#tocPanel .pt').forEach(e => e.classList.toggle('hidden', e.dataset.pt !== t));
  if (t === 'marks') renderMarks();
  if (t === 'find') setTimeout(() => $('#findInput').focus(), 250);
}
function openPanel(t) {
  if (t === 'toc') { openToc(); return; }
  menuOpen = false; $('#rMenu').classList.add('hidden');
  $('#tocPanel').classList.add('open');
  panelTab(t);
}
const markShown = m => Reader.isShown(Reader.locate(m.ci, m.ii, 0));
function updateRibbon() {
  const on = !!(curBook && Reader.isOpen() && (curBook.marks || []).some(markShown));
  $('#ribbon').classList.toggle('hidden', !on);
  $('#rMarkBtn').style.opacity = on ? '1' : '.6';
}
function toggleMark() {
  if (!curBook || !Reader.isOpen()) return;
  curBook.marks = curBook.marks || [];
  const i = curBook.marks.findIndex(markShown);
  if (i >= 0) { curBook.marks.splice(i, 1); toast('Semn de carte scos'); }
  else {
    const at = Reader.itemAt(), ch = _data.chapters[at.ci], inf = Reader.info();
    const snip = Book.plain(ch.p[at.ii] || '').slice(0, 110);
    curBook.marks.push({ ci: at.ci, ii: at.ii, pct: inf.pct, label: Book.chapTitle(ch, at.ci), snip, t: Date.now() });
    curBook.marks.sort((a, b) => a.pct - b.pct);
    toast('Semn de carte adăugat 🔖');
  }
  DB.put('books', curBook);
  updateRibbon();
}
function renderMarks() {
  const ms = (curBook && curBook.marks) || [];
  $('#markList').innerHTML = ms.length ? ms.map((m, i) => `<li data-i="${i}"><small>${Math.round(m.pct)}% · ${esc(m.label)}</small><span>${esc(m.snip || '')}…</span><button class="del" data-del="${i}">Scoate</button></li>`).join('')
    : '<li class="empty-m">Niciun semn de carte. Apasă 🔖 în meniul de sus ca să marchezi pagina curentă.</li>';
}
// caută ignorând majusculele și diacriticele; păstrăm poziția în textul original
function foldMap(s) {
  let out = '';
  const map = [];
  for (let i = 0; i < s.length; i++) {
    const f = s[i].normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
    for (let k = 0; k < f.length; k++) { out += f[k]; map.push(i); }
  }
  return { out, map };
}
const fold = s => foldMap(s).out;
let findTerm = '';
const runFind = debounce(() => {
  const q = $('#findInput').value.trim();
  const list = $('#findList'), info = $('#findInfo');
  findTerm = '';
  if (q.length < 2 || !_data) { list.innerHTML = ''; info.textContent = q ? 'Scrie cel puțin 2 litere' : ''; Reader.highlight(''); return; }
  const fq = fold(q), res = [];
  outer: for (let ci = 0; ci < _data.chapters.length; ci++) {
    const c = _data.chapters[ci];
    for (let ii = 0; ii < c.p.length; ii++) {
      const t = Book.plain(c.p[ii]);
      if (!t) continue;
      const { out, map } = foldMap(t);
      let k = out.indexOf(fq);
      while (k >= 0) {
        const a = map[k], b = map[Math.min(map.length - 1, k + fq.length - 1)] + 1;
        res.push({ ci, ii, co: a, hit: t.slice(a, b), pre: t.slice(Math.max(0, a - 50), a), post: t.slice(b, b + 60) });
        if (res.length >= 300) break outer;
        k = out.indexOf(fq, k + fq.length);
      }
    }
  }
  info.textContent = res.length ? (res.length >= 300 ? 'Primele 300 de rezultate' : res.length + ' rezultate') : 'Niciun rezultat';
  list.innerHTML = res.map((r, i) => `<li data-r="${i}"><small>${esc(Book.chapTitle(_data.chapters[r.ci], r.ci))}</small><span>…${esc(r.pre)}<mark>${esc(r.hit)}</mark>${esc(r.post)}…</span></li>`).join('');
  list._res = res;
}, 250);

function openToc() {
  menuOpen = false; $('#rMenu').classList.add('hidden');
  panelTab('toc');
  const chs = Reader.isOpen() && _data ? _data.chapters : [];
  const cur = Reader.info().ci;
  $('#tocList').innerHTML = chs.map((c, i) => `<li data-i="${i}" class="${i === cur ? 'cur' : ''}"><small>${i + 1}</small><span>${esc(Book.chapTitle(c, i))}</span></li>`).join('');
  $('#tocPanel').classList.add('open');
  const el = $('#tocList li.cur'); if (el) el.scrollIntoView({ block: 'center' });
}
let _data = null;
let sliderDrag = false;

// ================= Aspect (fonturi, culori) =================
function themeColors() {
  const t = THEMES.find(x => x[0] === S.theme) || THEMES[1];
  return { bg: S.bg || t[2], fg: S.fg || t[3] };
}
function applyLook() {
  const { bg, fg } = themeColors(), dark = lum(bg) < 0.45, r = $('#reader').style;
  r.setProperty('--bg', bg); r.setProperty('--fg', fg);
  r.setProperty('--back', shade(bg, dark ? 0.07 : -0.05));
  r.setProperty('--tex', S.texture ? NOISE : 'none');
  r.setProperty('--spine', S.spine ? SPINE : 'none');
  r.setProperty('--spineL', S.spine ? SPINE_L : 'none');
  $('#warmLayer').style.opacity = S.warm / 100;
  // în browser (fără Android) simulăm luminozitatea cu un strat întunecat
  const fakeDim = !NATIVE && !S.sysBright ? (1 - S.bright) * 0.8 : 0;
  $('#dimLayer').style.opacity = Math.min(0.92, S.dim / 100 + fakeDim);
}
function applyTypo() {
  const r = $('#reader').style;
  r.setProperty('--font', S.font);
  r.setProperty('--fs', S.fs + 'px'); r.setProperty('--lh', S.lh); r.setProperty('--ls', S.ls + 'em');
  r.setProperty('--fw', S.fw); r.setProperty('--align', S.align); r.setProperty('--hyph', S.hyph ? 'auto' : 'manual');
  r.setProperty('--ind', S.ind + 'em'); r.setProperty('--psp', S.psp + 'em');
  $('#reader').classList.toggle('dropcap', !!S.dropcap);
}
async function waitFont() {
  try {
    const m = /"(U_[^"]+)"/.exec(S.font);
    if (m) await document.fonts.load(`${S.fs}px "${m[1]}"`);
    await document.fonts.ready;
  } catch (e) { /* font indisponibil → se folosește cel implicit */ }
}
const relayoutSoon = debounce(async () => { await waitFont(); Reader.relayout(true); }, 140);

async function loadCustomFonts() {
  const list = await DB.all('fonts');
  customFonts = [];
  for (const f of list) {
    try { const ff = new FontFace('U_' + f.id, f.data); await ff.load(); document.fonts.add(ff); customFonts.push({ id: f.id, name: f.name }); }
    catch (e) { console.warn('font', f.name, e); }
  }
}

// ================= Panoul de setări =================
function rowRange(key, label, min, max, step, fmt, kind) {
  return `<div class="row"><label>${label}</label><input type="range" data-k="${key}" data-kind="${kind}" min="${min}" max="${max}" step="${step}" value="${S[key]}"><span class="val" data-v="${key}">${fmt(S[key])}</span></div>`;
}
function rowToggle(key, label, kind) {
  return `<div class="row"><span class="lbl">${label}</span><input type="checkbox" class="switch" data-k="${key}" data-kind="${kind}" ${S[key] ? 'checked' : ''}></div>`;
}
function rowSelect(key, label, opts, kind) {
  return `<div class="row"><label>${label}</label><select data-k="${key}" data-kind="${kind}">${opts.map(([v, n]) => `<option value="${v}" ${String(S[key]) === String(v) ? 'selected' : ''}>${n}</option>`).join('')}</select></div>`;
}
const FMT = {
  px: v => v + ' px', x: v => (+v).toFixed(2), em: v => (+v).toFixed(2), pct: v => Math.round(v) + '%',
  w: v => ({ 300: 'subțire', 400: 'normal', 500: 'mediu', 600: 'gros', 700: 'bold' }[v] || v), ms: v => v + ' ms',
  br: v => Math.round(v * 100) + '%',
};
function buildSheet() {
  const fontChips = FONTS.map(([v, n]) => `<button data-font='${esc(v)}' style="font-family:${esc(v)}" class="${S.font === v ? 'on' : ''}">${n}</button>`).join('') +
    customFonts.map(f => { const v = `"U_${f.id}", serif`; return `<button data-font='${esc(v)}' style='font-family:${esc(v)}' class="${S.font === v ? 'on' : ''}">${esc(f.name)}<span class="x" data-delfont="${f.id}">✕</span></button>`; }).join('') +
    '<button id="addFont">＋ Font propriu</button>';
  $('#tab-text').innerHTML =
    `<div class="row col"><span class="lbl">Font</span><div class="chips" id="fontChips">${fontChips}</div></div>` +
    rowRange('fs', 'Mărime text', 12, 44, 1, FMT.px, 'layout') +
    rowRange('lh', 'Spațiu între rânduri', 1, 2.4, 0.05, FMT.x, 'layout') +
    rowRange('fw', 'Grosime literă', 300, 700, 100, FMT.w, 'layout') +
    rowRange('ls', 'Spațiu între litere', -0.05, 0.2, 0.01, FMT.em, 'layout') +
    rowSelect('align', 'Aliniere', [['justify', 'Justificat (ca în carte)'], ['left', 'La stânga']], 'layout') +
    rowToggle('hyph', 'Despărțire în silabe', 'layout') +
    rowRange('ind', 'Retragere paragraf', 0, 3, 0.1, FMT.em, 'layout') +
    rowRange('psp', 'Spațiu între paragrafe', 0, 1.5, 0.05, FMT.em, 'layout') +
    rowToggle('dropcap', 'Literă inițială decorativă', 'layout') +
    rowRange('marginX', 'Margini laterale', 4, 70, 1, FMT.px, 'layout') +
    rowRange('marginY', 'Margini sus/jos', 0, 70, 1, FMT.px, 'layout') +
    `<div class="row"><span class="lbl"></span><button class="smallbtn" id="resetText" style="margin-left:auto">Resetează textul</button></div>`;

  const { bg, fg } = themeColors();
  $('#tab-light').innerHTML =
    rowToggle('sysBright', 'Luminozitate automată (sistem)', 'device') +
    `<div class="row ${S.sysBright ? 'hidden' : ''}" id="brightRow"><label>Luminozitate</label><input type="range" data-k="bright" data-kind="device" min="0.01" max="1" step="0.01" value="${S.bright}"><span class="val" data-v="bright">${FMT.br(S.bright)}</span></div>` +
    rowRange('warm', 'Lumină caldă (filtru noapte)', 0, 70, 1, FMT.pct, 'look') +
    rowRange('dim', 'Întunecare suplimentară', 0, 85, 1, FMT.pct, 'look') +
    `<div class="row col"><span class="lbl">Temă pagină</span><div class="themes" id="themeGrid">${THEMES.map(t => `<button data-theme="${t[0]}" style="--tb:${t[2]};--tf:${t[3]}" class="${S.theme === t[0] && !S.bg && !S.fg ? 'on' : ''}"><b>Aa</b><small>${t[1]}</small></button>`).join('')}</div></div>` +
    `<div class="row"><span class="lbl">Culori proprii</span><div class="colors"><label>Fundal <input type="color" id="cBg" value="${bg}"></label><label>Text <input type="color" id="cFg" value="${fg}"></label></div></div>` +
    rowToggle('texture', 'Textură de hârtie', 'look') +
    rowToggle('spine', 'Umbră de cotor (ca în carte)', 'look');

  $('#tab-page').innerHTML =
    rowSelect('anim', 'Întoarcerea paginii', [['curl', 'Realistă (îndoire)'], ['slide', 'Glisare / foaie plată'], ['none', 'Instant']], 'anim') +
    rowSelect('spread', 'Două pagini (carte deschisă)', [['auto', 'Automat – Fold desfăcut, tabletă, landscape'], ['on', 'Mereu'], ['off', 'Niciodată']], 'layout') +
    rowRange('speed', 'Viteză animație', 200, 1000, 50, FMT.ms, 'anim') +
    rowRange('ttsRate', 'Viteză voce (Ascultă)', 0.5, 2, 0.05, v => (+v).toFixed(2) + '×', 'tts') +
    rowToggle('tapZones', 'Atinge marginile pentru a întoarce', 'none') +
    rowToggle('volKeys', 'Butoanele de volum întorc pagina', 'device') +
    rowToggle('keepOn', 'Ecranul rămâne aprins', 'device') +
    rowToggle('fullscreen', 'Ecran complet', 'device') +
    rowToggle('showHead', 'Antet (titlul capitolului)', 'layout') +
    rowToggle('showFoot', 'Subsol (pagină, oră, procent)', 'layout');
}
function onSetting(e) {
  const t = e.target, k = t.dataset.k;
  if (!k) return;
  let v = t.type === 'checkbox' ? t.checked : t.type === 'range' ? parseFloat(t.value) : t.value;
  S[k] = v; saveS();
  const lbl = t.closest('.row') && t.closest('.row').querySelector('[data-v]');
  if (lbl) { const f = { fs: FMT.px, lh: FMT.x, fw: FMT.w, ls: FMT.em, ind: FMT.em, psp: FMT.em, marginX: FMT.px, marginY: FMT.px, warm: FMT.pct, dim: FMT.pct, speed: FMT.ms, bright: FMT.br, ttsRate: v => (+v).toFixed(2) + '×' }[k]; if (f) lbl.textContent = f(v); }
  applySettingKind(t.dataset.kind, k);
}
function applySettingKind(kind, k) {
  if (kind === 'layout') { applyTypo(); relayoutSoon(); }
  else if (kind === 'look') applyLook();
  else if (kind === 'anim') Reader.setMode(S.anim, S.speed);
  else if (kind === 'tts') nat('ttsSetRate', S.ttsRate);
  else if (kind === 'ui') applyUiTheme();
  else if (kind === 'device') {
    if (k === 'sysBright') $('#brightRow').classList.toggle('hidden', S.sysBright);
    deviceReader(screen === 'reader');
    applyLook();
    if (k === 'fullscreen') setTimeout(() => Reader.relayout(true), 300);
  }
}
function onSheetClick(e) {
  const del = e.target.closest('[data-delfont]');
  if (del) { e.stopPropagation(); deleteFont(del.dataset.delfont); return; }
  const fb = e.target.closest('[data-font]');
  if (fb) { S.font = fb.dataset.font; saveS(); $$('#fontChips [data-font]').forEach(b => b.classList.toggle('on', b === fb)); applyTypo(); relayoutSoon(); return; }
  if (e.target.closest('#addFont')) { $('#fontInput').click(); return; }
  if (e.target.closest('#resetText')) {
    ['font', 'fs', 'lh', 'ls', 'fw', 'align', 'hyph', 'ind', 'psp', 'marginX', 'marginY', 'dropcap'].forEach(k => { S[k] = DEF[k]; });
    saveS(); buildSheet(); selectTab('text'); applyTypo(); relayoutSoon(); return;
  }
  const th = e.target.closest('[data-theme]');
  if (th) {
    S.theme = th.dataset.theme; S.bg = ''; S.fg = ''; saveS(); applyLook();
    $$('#themeGrid button').forEach(b => b.classList.toggle('on', b === th));
    const { bg, fg } = themeColors(); $('#cBg').value = bg; $('#cFg').value = fg;
  }
}
async function addFont(file) {
  try {
    const buf = await file.arrayBuffer();
    const id = uid(), name = titleFromName(file.name).slice(0, 30);
    const ff = new FontFace('U_' + id, buf); await ff.load(); document.fonts.add(ff);
    await DB.put('fonts', { id, name, data: buf });
    customFonts.push({ id, name });
    S.font = `"U_${id}", serif`; saveS();
    buildSheet(); selectTab('text'); applyTypo(); relayoutSoon();
    toast('Font adăugat: ' + name);
  } catch (e) { toast('Fișierul nu e un font valid (.ttf/.otf/.woff)'); }
}
async function deleteFont(id) {
  if (!await confirmBox('Ștergi fontul?', 'Fontul propriu va fi eliminat din aplicație.', 'Șterge', true)) return;
  await DB.del('fonts', id);
  customFonts = customFonts.filter(f => f.id !== id);
  if (S.font.includes('U_' + id)) S.font = DEF.font;
  saveS(); buildSheet(); selectTab('text'); applyTypo(); relayoutSoon();
}

// ================= Vocea de citire: limbă + voce =================
// limba unei cărți, ghicită din text (cuvinte și diacritice românești vs. cuvinte englezești frecvente)
function detectLang(chapters) {
  let s = '';
  outer: for (const c of chapters || []) for (const b of c.p) { s += ' ' + Book.plain(b); if (s.length > 20000) break outer; }
  s = ' ' + s.toLowerCase() + ' ';
  const cnt = re => (s.match(re) || []).length;
  const ro = cnt(/[ăâîșțşţ]/g) + 3 * cnt(/ (și|este|care|nu|să|pentru|într|cu|mai|sunt) /g);
  const en = 3 * cnt(/ (the|and|of|to|is|that|with|for|you|this) /g);
  return en > ro * 1.2 ? 'en' : 'ro';
}
async function bookLang() {
  if (!curBook) return 'ro';
  if (S.ttsLang === 'ro' || S.ttsLang === 'en') return S.ttsLang;
  if (!curBook.lang) { curBook.lang = detectLang(_data && _data.chapters); DB.put('books', curBook); }
  return curBook.lang;
}
const REGION = { US: 'SUA', GB: 'Marea Britanie', AU: 'Australia', IN: 'India', CA: 'Canada', IE: 'Irlanda', ZA: 'Africa de Sud', NG: 'Nigeria', RO: 'România', MD: 'Moldova' };
function voiceList(lang) {
  let vs = [];
  if (NATIVE && NATIVE.ttsVoices) { try { vs = JSON.parse(NATIVE.ttsVoices() || '[]'); } catch (e) { vs = []; } }
  else if (window.speechSynthesis) vs = speechSynthesis.getVoices().map(v => ({ name: v.name, lang: v.lang, q: 300, net: !v.localService }));
  vs = vs.filter(v => String(v.lang).toLowerCase().startsWith(lang));
  // întâi cele offline și de calitate mai bună
  const pri = l => ({ US: 0, GB: 1, RO: 0 }[(String(l).split(/[-_]/)[1] || '').toUpperCase()] ?? 5);
  vs.sort((a, b) => (a.net - b.net) || (pri(a.lang) - pri(b.lang)) || (b.q - a.q) || String(a.lang).localeCompare(String(b.lang)) || String(a.name).localeCompare(String(b.name)));
  const perRegion = {};
  return vs.map(v => {
    const reg = (String(v.lang).split(/[-_]/)[1] || '').toUpperCase();
    perRegion[reg] = (perRegion[reg] || 0) + 1;
    const label = `${lang === 'en' ? 'Engleză' : 'Română'}${reg && reg !== 'RO' ? ' (' + (REGION[reg] || reg) + ')' : ''} · vocea ${perRegion[reg]}`;
    return { name: v.name, lang: v.lang, label, note: [v.net ? 'online' : 'offline', v.q >= 400 ? 'calitate înaltă' : ''].filter(Boolean).join(' · ') };
  });
}
function applyVoice(lang) {
  const name = lang === 'en' ? S.ttsVoiceEn : S.ttsVoiceRo;
  nat('ttsSetVoice', name || '', lang === 'en' ? 'en-US' : 'ro-RO');
}
const SAMPLE = { ro: 'Bună! Eu sunt vocea care îți citește cărțile.', en: 'Hello! I am the voice that reads your books.' };
function previewVoice(lang, name) {
  if (NATIVE && NATIVE.ttsPreview) { nat('ttsSetVoice', name || '', lang === 'en' ? 'en-US' : 'ro-RO'); NATIVE.ttsPreview(SAMPLE[lang]); return; }
  if (window.speechSynthesis) { speechSynthesis.cancel(); const u = new SpeechSynthesisUtterance(SAMPLE[lang]); u.lang = lang === 'en' ? 'en-US' : 'ro-RO'; const v = speechSynthesis.getVoices().find(x => x.name === name); if (v) try { u.voice = v; } catch (e) { /* ignorăm */ } u.rate = S.ttsRate; speechSynthesis.speak(u); }
}
function voicePicker() {
  const sec = lang => {
    const vs = voiceList(lang), key = lang === 'en' ? 'ttsVoiceEn' : 'ttsVoiceRo';
    const rows = vs.length ? [`<label><input type="radio" name="v-${lang}" value="" ${!S[key] ? 'checked' : ''}><span>Implicită</span><button class="play" data-play="${lang}" data-name="">▶</button></label>`]
      .concat(vs.map(v => `<label><input type="radio" name="v-${lang}" value="${esc(v.name)}" ${S[key] === v.name ? 'checked' : ''}><span>${esc(v.label)}<br><small>${esc(v.note)}</small></span><button class="play" data-play="${lang}" data-name="${esc(v.name)}">▶</button></label>`)).join('')
      : `<div class="none">Nicio voce ${lang === 'en' ? 'englezească' : 'românească'} instalată. Apasă „Instalează alte voci”.</div>`;
    return `<div class="fsec"><h4>Voce ${lang === 'en' ? 'engleză' : 'română'}</h4><div class="vlist" data-lang="${lang}">${rows}</div></div>`;
  };
  const chip = (v, n) => `<button data-tl="${v}" class="${S.ttsLang === v ? 'on' : ''}">${n}</button>`;
  const box = modal(`<h3>Vocea de citire</h3>
    <div class="fsec"><h4>Limba</h4><div class="chips">${chip('auto', 'După carte (automat)')}${chip('ro', 'Română')}${chip('en', 'Engleză')}</div></div>
    ${sec('ro')}${sec('en')}
    <div class="btns"><button id="vInstall">Instalează alte voci</button></div>
    <div class="row2"><button class="ok">Gata</button></div>`);
  box.onclick = e => {
    const play = e.target.closest('[data-play]');
    if (play) { e.preventDefault(); previewVoice(play.dataset.play, play.dataset.name); return; }
    const tl = e.target.closest('[data-tl]');
    if (tl) { S.ttsLang = tl.dataset.tl; saveS(); box.querySelectorAll('[data-tl]').forEach(b => b.classList.toggle('on', b === tl)); return; }
    if (e.target.id === 'vInstall') { nat('openTtsSettings'); return; }
    if (e.target.classList.contains('ok')) { closeModal(); if (TTS.on) { ttsStop(); ttsBegin(); } }
  };
  box.onchange = e => {
    const r = e.target; if (r.type !== 'radio') return;
    const lang = r.closest('.vlist').dataset.lang;
    S[lang === 'en' ? 'ttsVoiceEn' : 'ttsVoiceRo'] = r.value; saveS();
  };
}

// ================= Citire cu voce =================
// Trimitem motorului de voce câte ~15 paragrafe înainte, ca citirea să continue și cu ecranul stins.
const TTS = { on: false, next: null, last: null };
const hasNativeTts = () => !!(NATIVE && NATIVE.ttsSpeak);
function ttsChunks(text) {
  const out = [];
  let t = text;
  while (t.length > 3000) { let k = t.lastIndexOf('. ', 3000); if (k < 1000) k = 3000; out.push(t.slice(0, k + 1)); t = t.slice(k + 1); }
  if (t.trim()) out.push(t);
  return out;
}
function ttsSpeak(text, id, flush) {
  if (hasNativeTts()) return !!NATIVE.ttsSpeak(text, id, flush);
  if (!window.speechSynthesis) return false;
  if (flush) speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.lang = TTS.lang === 'en' ? 'en-US' : 'ro-RO'; u.rate = S.ttsRate;
  const vn = TTS.lang === 'en' ? S.ttsVoiceEn : S.ttsVoiceRo, vv = vn && speechSynthesis.getVoices().find(x => x.name === vn);
  if (vv) try { u.voice = vv; } catch (e) { /* vocea nu mai există – rămâne limba */ }
  u.onstart = () => App.ttsStart(id);
  u.onend = () => App.ttsDone(id);
  speechSynthesis.speak(u);
  return true;
}
function ttsFeed(flush) {
  if (!TTS.on || !_data) return;
  let fed = 0, first = flush;
  while (TTS.next && fed < 15) {
    const { ci, ii } = TTS.next, ch = _data.chapters[ci];
    if (!ch) { TTS.next = null; break; }
    TTS.next = ii + 1 < ch.p.length ? { ci, ii: ii + 1 } : (ci + 1 < _data.chapters.length ? { ci: ci + 1, ii: -1 } : null);
    const text = ii < 0 ? (ch.t || '') : Book.plain(ch.p[ii]);        // ii = -1 → titlul capitolului
    if (!text || !text.trim()) continue;
    for (const [k, c] of ttsChunks(text).entries()) {
      const id = `${ci}:${Math.max(ii, 0)}:${k}`;
      if (!ttsSpeak(c, id, first)) { toast('Motorul de voce nu răspunde'); ttsStop(); return; }
      first = false; TTS.last = id; fed++;
    }
  }
  if (!fed && flush) ttsStop(true);
}
async function ttsBegin() {
  if (!_data || !Reader.isOpen()) return;
  if (hasNativeTts() && !NATIVE.ttsAvailable()) { toast('Motorul de voce se pregătește – mai încearcă în câteva secunde'); return; }
  if (!hasNativeTts() && !window.speechSynthesis) { toast('Citirea cu voce nu e disponibilă aici'); return; }
  TTS.on = true; TTS.next = Reader.itemAt(); TTS.last = null;
  TTS.lang = await bookLang();
  applyVoice(TTS.lang);
  $('#ttsLang').textContent = TTS.lang.toUpperCase();
  hideMenus();
  $('#ttsBar').classList.remove('hidden');
  nat('ttsSetRate', S.ttsRate);
  ttsFeed(true);
}
function ttsStop(finished) {
  const was = TTS.on;
  TTS.on = false; TTS.next = null; TTS.last = null;
  if (hasNativeTts()) nat('ttsStop'); else if (window.speechSynthesis) speechSynthesis.cancel();
  $('#ttsBar').classList.add('hidden');
  if (was && finished) toast('Am terminat de citit 🎉');
}
function ttsRate(d) {
  S.ttsRate = Math.round(Math.max(0.5, Math.min(2, S.ttsRate + d)) * 100) / 100; saveS();
  nat('ttsSetRate', S.ttsRate);
  toast('Viteză voce: ' + S.ttsRate.toFixed(2) + '×', 1200);
  const r = $('[data-k="ttsRate"]'); if (r) { r.value = S.ttsRate; const v = $('[data-v="ttsRate"]'); if (v) v.textContent = S.ttsRate.toFixed(2) + '×'; }
}

// ================= Deblocare cu amprentă / față / codul telefonului =================
const Bio = (() => {
  const pending = {};
  function status() {
    const s = nat('bioStatus');
    if (!s) return { can: false, on: false };
    const [a, b] = String(s).split(':');
    return { can: a === 'ok', on: b === '1' };
  }
  const call = (kind, fn) => new Promise(res => { pending[kind] = res; try { fn(); } catch (e) { delete pending[kind]; res({ ok: false, data: e.message }); } });
  return {
    status,
    enroll: b64 => call('enroll', () => NATIVE.bioEnroll(b64)),
    unlock: () => call('unlock', () => NATIVE.bioUnlock()),
    disable: () => nat('bioDisable'),
    result(kind, ok, data) { const r = pending[kind]; delete pending[kind]; if (r) r({ ok, data }); },
  };
})();
async function enableBio() {
  if (!await Social.ensureUnlocked()) return;
  const r = await Bio.enroll(Social.pk8B64());
  toast(r.ok ? 'Deblocare cu amprenta / PIN activată ✓' : 'Nu s-a activat: ' + r.data, 3500);
  if (screen === 'social') renderSocial();
}
function askText(title, msg, ph) {
  return new Promise(res => {
    const b = modal(`<h3>${esc(title)}</h3><p>${esc(msg)}</p><label class="fld"><input id="txt1" autocomplete="off" autocapitalize="characters" placeholder="${esc(ph || '')}"></label>
      <div class="row2"><button class="no">Renunță</button><button class="ok">OK</button></div>`);
    setTimeout(() => b.querySelector('#txt1').focus(), 100);
    b.querySelector('.ok').onclick = () => { const v = b.querySelector('#txt1').value; closeModal(); res(v); };
    b.querySelector('.no').onclick = () => { closeModal(); res(null); };
  });
}
function showRecoveryCode(code) {
  return new Promise(res => {
    const b = modal(`<h3>🔑 Codul tău de recuperare</h3>
      <p>Dacă uiți parola sau îți schimbi telefonul, cu acest cod îți recuperezi contul și prietenii. Scrie-l pe hârtie sau păstrează-l într-un loc sigur. Nu-l da nimănui – are aceeași putere ca parola.</p>
      <div class="rcode">${esc(code).split('-').map(g => `<span>${g}</span>`).join('<i>-</i>')}</div>
      <div class="btns"><button id="rcCopy">📋 Copiază</button><button id="rcSave">💾 Salvează ca fișier</button></div>
      <label class="chk"><input type="checkbox" id="rcOk"> Am notat codul într-un loc sigur</label>
      <div class="row2"><button class="ok" disabled>Gata</button></div>`);
    const okB = b.querySelector('.ok');
    b.querySelector('#rcOk').onchange = e => { okB.disabled = !e.target.checked; };
    b.querySelector('#rcCopy').onclick = async () => { try { await navigator.clipboard.writeText(code); toast('Copiat ✓'); } catch (e) { toast('Copiază manual codul'); } };
    b.querySelector('#rcSave').onclick = () => saveBlob('StUdyON-cod-recuperare.txt', 'text/plain',
      new Blob([`StUdyON – cod de recuperare pentru contul „${Social.profile().u}”\n\n${code}\n\nPăstrează-l în siguranță. Cine are codul îți poate prelua contul.\n`], { type: 'text/plain;charset=utf-8' }));
    okB.onclick = () => { closeModal(); res(); };
  });
}
async function newPasswordAfterRecovery() {
  const n = await askPassword('Parolă nouă', 'Contul e deblocat. Alege o parolă nouă (minim 6 caractere).', true);
  if (n == null || n.length < 6) { toast('Parola nu a fost schimbată (prea scurtă sau anulat). Contul rămâne deblocat în această sesiune.', 4500); return true; }
  await Social.setPassword(n);
  toast('Parolă nouă setată ✓');
  return true;
}
async function wipeAll() {
  if (!await confirmBox('Ștergi tot?', 'Se șterg contul, prietenii ȘI toată biblioteca de pe acest dispozitiv. Nu se poate anula.', 'Șterge tot', true)) return false;
  for (const st of ['books', 'texts', 'files', 'friends']) for (const x of await DB.all(st)) await DB.del(st, x.id);
  await Social.resetAll(); S.lockApp = false; saveS(); location.reload();
  return false;
}
// „Am uitat parola”: amprentă/PIN telefon → cod de recuperare → (ultima variantă) ștergere
function recoverFlow() {
  return new Promise(res => {
    const acts = [];
    if (Bio.status().on) acts.push({ label: '🖐 Cu amprenta / fața / codul telefonului', fn: async () => {
      const r = await Bio.unlock();
      if (r.ok && await Social.unlockWithPk8B64(r.data)) res(await newPasswordAfterRecovery());
      else { toast('Deblocarea nu a reușit' + (r.data === 'invalidat' ? ' – sistemul a resetat-o; folosește codul de recuperare' : '')); res(false); }
    } });
    if (Social.hasRecovery()) acts.push({ label: '🔑 Cu codul de recuperare', fn: async () => {
      const c = await askText('Codul de recuperare', 'Introdu codul de 24 de caractere (cu sau fără liniuțe).', 'XXXX-XXXX-XXXX-XXXX-XXXX-XXXX');
      if (c == null) { res(false); return; }
      if (await Social.unlockWithRecovery(c)) res(await newPasswordAfterRecovery());
      else { toast('Cod greșit'); res(false); }
    } });
    acts.push({ label: '🗑 Nu am nicio variantă – șterge tot', danger: true, fn: async () => res(await wipeAll()) });
    actionSheet('Recuperare cont', acts);
  });
}

// ================= Prieteni & partajare (fără server, criptat) =================
function askPassword(title, msg, confirmNew) {
  return new Promise(res => {
    const b = modal(`<h3>${esc(title)}</h3><p>${esc(msg)}</p>
      <label class="fld">Parola<input type="password" id="pw1" autocomplete="current-password"></label>
      ${confirmNew ? '<label class="fld">Repetă parola<input type="password" id="pw2" autocomplete="new-password"></label>' : ''}
      <div class="row2"><button class="no">Renunță</button><button class="ok">OK</button></div>`);
    const p1 = b.querySelector('#pw1');
    setTimeout(() => p1.focus(), 100);
    const ok = () => {
      if (confirmNew && p1.value !== b.querySelector('#pw2').value) { toast('Parolele nu coincid'); return; }
      closeModal(); res(p1.value);
    };
    b.querySelector('.ok').onclick = ok;
    p1.onkeydown = e => { if (e.key === 'Enter' && !confirmNew) ok(); };
    b.querySelector('.no').onclick = () => { closeModal(); res(null); };
  });
}
function infoBox(title, msg) {
  return new Promise(res => { const b = modal(`<h3>${esc(title)}</h3><p>${esc(msg)}</p><div class="row2"><button class="ok">Continuă</button></div>`); b.querySelector('.ok').onclick = () => { closeModal(); res(); }; });
}
async function shareBytes(name, u8, text) {
  const blob = new Blob([u8], { type: 'application/octet-stream' });
  if (NATIVE && NATIVE.shareFile) { NATIVE.shareFile(name, 'application/octet-stream', await bufToB64(u8), text); return; }
  try {
    const f = new File([blob], name, { type: 'application/octet-stream' });
    if (navigator.canShare && navigator.canShare({ files: [f] })) { await navigator.share({ files: [f], text }); return; }
  } catch (e) { /* trecem la descărcare */ }
  await saveBlob(name, 'application/octet-stream', blob);
}
function openSocial() { show('social'); renderSocial(); }
const initial = u => esc((u || '?').trim().charAt(0).toUpperCase());
async function renderSocial() {
  const box = $('#socialBody'), me = Social.profile();
  if (!me) {
    box.innerHTML = `<div class="card"><h3>👥 Creează-ți contul</h3>
      <p>Cu un cont poți avea prieteni și vă puteți trimite cărți sau rafturi întregi – <b>fără server</b>: pachetele circulă prin WhatsApp, Telegram, Bluetooth, email… și sunt <b>criptate</b>, încât doar telefonul prietenului le poate deschide.</p>
      <label class="fld">Nume de utilizator<input id="sUser" maxlength="30" autocomplete="username" placeholder="ex: ana"></label>
      <label class="fld">Parolă (minim 6 caractere)<input id="sPw1" type="password" autocomplete="new-password"></label>
      <label class="fld">Repetă parola<input id="sPw2" type="password" autocomplete="new-password"></label>
      <p>⚠️ Parola nu poate fi recuperată (nu există server). Notează-o undeva sigur.</p>
      <div class="btns"><button class="primary" id="sCreate">Creează contul</button></div></div>`;
    $('#sCreate').onclick = async () => {
      const u = $('#sUser').value.trim(), p1 = $('#sPw1').value, p2 = $('#sPw2').value;
      if (u.length < 2) { toast('Alege un nume (minim 2 caractere)'); return; }
      if (p1.length < 6) { toast('Parola trebuie să aibă minim 6 caractere'); return; }
      if (p1 !== p2) { toast('Parolele nu coincid'); return; }
      $('#sCreate').disabled = true;
      const r = await Social.createAccount(u, p1);
      toast('Cont creat ✓');
      await showRecoveryCode(r.code);
      if (Bio.status().can && await confirmBox('Deblocare rapidă', 'Vrei să deblochezi contul cu amprenta, fața sau codul de deblocare al telefonului, fără să mai tastezi parola?', 'Da, activează')) await enableBio();
      renderSocial();
    };
    return;
  }
  const fr = await Social.friends();
  const bio = Bio.status();
  box.innerHTML = `
    ${Social.hasRecovery() ? '' : `<div class="card warn"><h3>⚠️ Nu ai cod de recuperare</h3><p>Fără el, dacă uiți parola și schimbi telefonul, pierzi contul și prieteniile. Durează 10 secunde.</p><div class="btns"><button class="primary" id="sMakeRec">🔑 Generează codul</button></div></div>`}
    <div class="card"><div class="me-card"><div class="avatar">${initial(me.u)}</div>
      <div><h3>${esc(me.u)}</h3><p>Amprenta ta: <span class="fp">${esc(me.fp)}</span></p></div></div>
      <div class="btns"><button class="primary" id="sInvite">📤 Trimite cerere de prietenie</button><button id="sCode">📋 Codul meu (text)</button></div></div>

    <div class="card"><h3>📥 Ai primit ceva?</h3>
      <p>Deschide fișierul <b>.olib</b> primit direct din WhatsApp/Telegram („Deschide cu → StUdyON”) sau alege-l de aici.</p>
      <div class="btns"><button id="sOpenPkg">📂 Deschide un pachet</button><button id="sPaste">⌨️ Lipește un cod</button></div></div>

    <div class="card"><h3>Prieteni (${fr.length})</h3>
      ${fr.length ? fr.map(f => `<div class="fr" data-fp="${esc(f.id)}"><div class="avatar">${initial(f.u)}</div>
        <div class="fr-info"><b>${esc(f.u)}</b><span class="fp">${esc(f.id)}</span></div>
        <div class="fr-acts"><button data-send="book">📖 Carte</button><button data-send="shelf">🗂 Raft</button><button data-del="1" aria-label="Șterge prietenul">✕</button></div></div>`).join('')
        : `<p>Încă nu ai prieteni. Cum adaugi unul:</p><ol class="steps"><li>Apeși „Trimite cerere de prietenie” și alegi WhatsApp/Telegram etc.</li><li>Prietenul deschide fișierul cu StUdyON și apasă <b>Acceptă</b>; aplicația lui îți trimite confirmarea.</li><li>Tu deschizi confirmarea și apeși <b>Confirmă</b>. Gata!</li></ol><p>Comparați amprentele (de ex. la telefon), ca să fiți siguri că e chiar persoana potrivită.</p>`}
    </div>

    <div class="card"><h3>🔒 Securitate</h3>
      ${bio.can ? `<div class="row"><span class="lbl">🖐 Deblocare cu amprentă / față / codul telefonului</span><input type="checkbox" class="switch" id="sBio" ${bio.on ? 'checked' : ''}></div>`
        : (NATIVE ? '<p>Pentru deblocarea cu amprenta sau PIN-ul telefonului, setează întâi o blocare de ecran în setările telefonului.</p>' : '')}
      <div class="row" style="border:0"><span class="lbl">Cere deblocarea la deschiderea aplicației</span><input type="checkbox" class="switch" id="sLock" ${S.lockApp ? 'checked' : ''}></div>
      <div class="btns"><button id="sRecov">🔑 Cod de recuperare nou</button><button id="sForgot">Am uitat parola</button><button id="sChPw">Schimbă parola</button><button id="sReset">Șterge contul</button></div></div>`;
  const mkRec = async () => { if (!await Social.ensureUnlocked()) return; await showRecoveryCode(await Social.makeRecovery()); renderSocial(); };
  if ($('#sMakeRec')) $('#sMakeRec').onclick = mkRec;
  $('#sRecov').onclick = async () => { if (!Social.hasRecovery() || await confirmBox('Cod nou?', 'Se generează un cod de recuperare nou; cel vechi nu va mai funcționa.', 'Generează')) mkRec(); };
  $('#sForgot').onclick = async () => { if (await recoverFlow()) renderSocial(); };
  if ($('#sBio')) $('#sBio').onchange = async e => {
    if (e.target.checked) await enableBio();
    else { Bio.disable(); toast('Deblocarea cu amprenta a fost oprită'); }
    renderSocial();
  };

  $('#sInvite').onclick = () => Social.sendFriendRequest();
  $('#sCode').onclick = async () => {
    const code = Social.myCode();
    const b = modal(`<h3>Codul tău de prietenie</h3><p>Trimite acest text prietenului (orice aplicație de mesaje). El îl lipește în „Lipește un cod”.</p><textarea readonly rows="5" style="width:100%;font-size:12px">${esc(code)}</textarea><div class="row2"><button class="no">Închide</button><button class="ok">Copiază</button></div>`);
    b.querySelector('.no').onclick = closeModal;
    b.querySelector('.ok').onclick = async () => { try { await navigator.clipboard.writeText(code); toast('Copiat ✓'); } catch (e) { b.querySelector('textarea').select(); document.execCommand('copy'); toast('Copiat ✓'); } };
  };
  $('#sOpenPkg').onclick = () => $('#pkgInput').click();
  $('#sPaste').onclick = () => {
    const b = modal(`<h3>Lipește codul primit</h3><textarea id="pasteCode" rows="6" style="width:100%;font-size:12px" placeholder="OLP1:…"></textarea><div class="row2"><button class="no">Renunță</button><button class="ok">Deschide</button></div>`);
    b.querySelector('.no').onclick = closeModal;
    b.querySelector('.ok').onclick = () => { const buf = Social.fromCode(b.querySelector('#pasteCode').value); closeModal(); if (buf) Social.receive(buf); else toast('Codul nu e valid'); };
  };
  $('#socialBody').onclick = async e => {
    const row = e.target.closest('.fr'); if (!row) return;
    const f = (await Social.friends()).find(x => x.id === row.dataset.fp); if (!f) return;
    if (e.target.dataset.del) {
      if (await confirmBox('Ștergi prietenul?', `„${f.u}” nu va mai putea primi cărți de la tine și nici tu de la el, până refaceți prietenia.`, 'Șterge', true)) { await Social.removeFriend(f.id); renderSocial(); }
    } else if (e.target.dataset.send === 'book') pickBooksFor(f);
    else if (e.target.dataset.send === 'shelf') pickShelfFor(f);
  };
  $('#sLock').onchange = e => { S.lockApp = e.target.checked; saveS(); toast(S.lockApp ? 'Aplicația va cere parola la deschidere' : 'Blocarea a fost oprită'); };
  $('#sChPw').onclick = async () => {
    const o = await askPassword('Parola actuală', 'Introdu parola actuală.'); if (o == null) return;
    const n = await askPassword('Parola nouă', 'Minim 6 caractere.', true); if (n == null) return;
    if (n.length < 6) { toast('Parola nouă e prea scurtă'); return; }
    toast(await Social.changePassword(o, n) ? 'Parola a fost schimbată ✓' : 'Parola actuală e greșită');
  };
  $('#sReset').onclick = async () => {
    if (!await confirmBox('Ștergi contul?', 'Se șterg cheile și lista de prieteni (cărțile rămân). Va trebui să refaci prieteniile cu un cont nou.', 'Șterge contul', true)) return;
    await Social.resetAll(); S.lockApp = false; saveS(); renderSocial();
  };
}
async function pickBooksFor(f) {
  const all = (await DB.all('books')).sort((a, b) => a.title.localeCompare(b.title, 'ro'));
  if (!all.length) { toast('Biblioteca e goală'); return; }
  const b = modal(`<h3>Trimite lui ${esc(f.u)}</h3><div class="pick-list">${all.map(x => `<label><input type="checkbox" value="${x.id}">${esc(x.title)}<small>${esc(x.author || '')}</small></label>`).join('')}</div>
    <div class="row2"><button class="no">Renunță</button><button class="ok">Trimite</button></div>`);
  b.querySelector('.no').onclick = closeModal;
  b.querySelector('.ok').onclick = () => {
    const ids = $$('.pick-list input:checked', b).map(i => i.value);
    if (!ids.length) { toast('Alege cel puțin o carte'); return; }
    closeModal(); Social.sendBooks(f, ids);
  };
}
async function pickShelfFor(f) {
  const all = await DB.all('books');
  const g = new Map();
  all.forEach(x => { const k = x.genre || NO_GENRE; if (!g.has(k)) g.set(k, []); g.get(k).push(x.id); });
  if (!g.size) { toast('Biblioteca e goală'); return; }
  const b = modal(`<h3>Trimite un raft lui ${esc(f.u)}</h3><p>Alege categoria; se trimit toate cărțile din ea.</p><div class="acts">${[...g.entries()].map(([k, ids]) => `<button data-g="${esc(k)}">🗂 ${esc(k)} <small>(${ids.length})</small></button>`).join('')}</div>`);
  b.querySelectorAll('[data-g]').forEach(btn => { btn.onclick = () => { closeModal(); Social.sendBooks(f, g.get(btn.dataset.g), btn.dataset.g); }; });
}
async function sendBookToFriend(id) {
  if (!Social.profile()) { toast('Creează-ți întâi contul'); openSocial(); return; }
  const fr = await Social.friends();
  if (!fr.length) { toast('Nu ai încă prieteni – adaugă unul din „Prieteni și partajare”'); openSocial(); return; }
  if (fr.length === 1) { Social.sendBooks(fr[0], [id]); return; }
  actionSheet('Trimite cui?', fr.map(f => ({ label: `👤 ${esc(f.u)}`, fn: () => Social.sendBooks(f, [id]) })));
}
async function lockIfNeeded() {
  const me = Social.profile();
  if (!me || !S.lockApp) return;
  const L = $('#lockScreen');
  L.classList.remove('hidden');
  $('#lockUser').textContent = 'Cont: ' + me.u;
  const done = () => { L.classList.add('hidden'); $('#lockPw').value = ''; };
  const go = async () => {
    if (await Social.unlock($('#lockPw').value)) done();
    else { toast('Parolă greșită'); $('#lockPw').select(); }
  };
  const bioGo = async () => { const r = await Bio.unlock(); if (r.ok && await Social.unlockWithPk8B64(r.data)) done(); };
  const bio = Bio.status();
  $('#lockBio').classList.toggle('hidden', !bio.on);
  $('#lockBio').onclick = bioGo;
  if (bio.on) setTimeout(bioGo, 300);
  $('#lockGo').onclick = go;
  $('#lockPw').onkeydown = e => { if (e.key === 'Enter') go(); };
  $('#lockForgot').onclick = async () => { if (await recoverFlow()) done(); };
  if (!bio.on) setTimeout(() => $('#lockPw').focus(), 200);
}

// ================= Setări (ecran) & temă =================
const ACCENTS = ['#8b3a2e', '#2e5b8b', '#2f6b4f', '#6b4f8b', '#9a6b22', '#3b3b40'];
const pl = (n, one, many) => n === 1 ? one : n.toLocaleString('ro-RO') + ' ' + many;
const isDarkUi = () => S.uiTheme === 'dark' || (S.uiTheme !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches);
function applyUiTheme() {
  const r = document.documentElement;
  if (S.uiTheme === 'light' || S.uiTheme === 'dark') r.dataset.theme = S.uiTheme; else delete r.dataset.theme;
  const a = Book.safeColor(S.accent, ACCENTS[0]), acc = isDarkUi() ? shade(a, 0.35) : a;
  r.style.setProperty('--accent', acc);
  r.style.setProperty('--accent-fg', lum(acc) > 0.55 ? '#1a1210' : '#ffffff');
  applyBars();
}
// bara de sus/jos a telefonului în culoarea aplicației (nu mai e vișinie peste tema întunecată)
function applyBars() {
  if (screen === 'reader') return;
  const m = (getComputedStyle(document.body).backgroundColor.match(/\d+/g) || [246, 243, 238]).slice(0, 3);
  const hex = '#' + m.map(x => (+x).toString(16).padStart(2, '0')).join('');
  nat('setBars', hex, lum(hex) > 0.5);
}
function openSettings() { show('settings'); renderSettings(); applyBars(); }
function renderSettings() {
  const ver = nat('appVersion') || '';
  $('#settingsBody').innerHTML = `
    <div class="card"><h3>Aspect</h3>
      ${rowSelect('uiTheme', 'Temă', [['auto', 'Ca telefonul'], ['light', 'Luminoasă'], ['dark', 'Întunecată']], 'ui')}
      <div class="row col"><span class="lbl">Culoare de accent</span><div class="swatches" id="accentSw"></div></div></div>
    <div class="card"><h3>Bibliotecă</h3>
      ${rowSelect('libView', 'Vizualizare', [['shelf', 'Rafturi'], ['grid', 'Grilă']], 'lib')}
      ${rowSelect('libSort', 'Ordine', [['recent', 'Citite recent'], ['added', 'Adăugate recent'], ['title', 'Titlu A–Z'], ['author', 'Autor A–Z']], 'lib')}
      ${rowToggle('libGroup', 'Câte un dulap pentru fiecare categorie', 'lib')}
      ${rowToggle('showContinue', 'Arată „Continuă lectura”', 'lib')}</div>
    <div class="card"><h3>Citire</h3>
      <p>Fontul, mărimea textului și culorile paginii se reglează direct din carte (Aa).</p>
      ${rowSelect('anim', 'Întoarcerea paginii', [['curl', 'Realistă'], ['slide', 'Glisare'], ['none', 'Instant']], 'anim')}
      ${rowRange('speed', 'Viteză animație', 200, 1000, 50, FMT.ms, 'anim')}
      ${rowSelect('spread', 'Două pagini', [['auto', 'Automat (ecrane late)'], ['on', 'Mereu'], ['off', 'Niciodată']], 'layout')}
      ${rowToggle('tapZones', 'Atinge marginile pentru a întoarce', 'none')}
      ${rowToggle('volKeys', 'Butoanele de volum întorc pagina', 'device')}
      ${rowToggle('keepOn', 'Ecranul rămâne aprins', 'device')}
      ${rowToggle('fullscreen', 'Ecran complet', 'device')}
      ${rowRange('ttsRate', 'Viteză voce', 0.5, 2, 0.05, v => (+v).toFixed(2) + '×', 'tts')}
      <div class="row"><span class="lbl">Vocea și limba (română / engleză)</span><button class="smallbtn" id="stVoice" style="margin-left:auto">Alege…</button></div></div>
    <div class="card"><h3>Cont și partajare</h3>
      <p>${Social.profile() ? 'Cont: <b>' + esc(Social.profile().u) + '</b>' : 'Nu ai încă un cont.'} Prieteni, trimitere de cărți, parolă, amprentă, cod de recuperare.</p>
      <div class="btns"><button id="stSocial">Deschide</button></div></div>
    <div class="card"><h3>Date și backup</h3>
      <p id="stStorage">Spațiu folosit: …</p>
      <div class="btns"><button id="stBk">Backup</button><button id="stBkFull">Backup cu fișierele originale</button><button id="stRestore">Restaurează</button><button id="stReproc">Reprocesează toate cărțile</button></div></div>
    <div class="card about"><h3>Despre</h3>
      <p>StUdyON${ver ? ' V.' + esc(ver) : ''} – cititor personal de cărți. Cărțile stau doar pe acest dispozitiv.</p>
      <p>Componente: pdf.js (Mozilla, Apache-2.0), Google ML Kit (scanare), AndroidX.</p></div>`;
  swatches($('#accentSw'), () => Book.safeColor(S.accent, ACCENTS[0]), c => { S.accent = c; saveS(); applyUiTheme(); }, ACCENTS);
  $('#stSocial').onclick = openSocial;
  $('#stVoice').onclick = voicePicker;
  $('#stBk').onclick = () => backup(false);
  $('#stBkFull').onclick = () => backup(true);
  $('#stRestore').onclick = () => $('#restoreInput').click();
  $('#stReproc').onclick = async () => { for (const b of await DB.all('books')) await reprocess(b); };
  if (navigator.storage && navigator.storage.estimate) navigator.storage.estimate().then(e => {
    const mb = v => (v / 1048576).toLocaleString('ro-RO', { maximumFractionDigits: 1 }) + ' MB';
    const el = $('#stStorage'); if (el) el.textContent = `Spațiu folosit: ${mb(e.usage || 0)}`;
  });
}

// ================= Filtre bibliotecă =================
const SORTS = [['recent', 'Citite recent'], ['added', 'Adăugate recent'], ['title', 'Titlu A–Z'], ['author', 'Autor A–Z']];
const STATES = [['all', 'Toate'], ['reading', 'În curs'], ['unread', 'Necitite'], ['done', 'Terminate'], ['ms', 'Manuscrise']];
async function openFilters() {
  const all = await DB.all('books');
  const gc = new Map();
  all.forEach(b => { const g = b.genre || NO_GENRE; gc.set(g, (gc.get(g) || 0) + 1); });
  const genres = [...gc.entries()].sort((a, b) => a[0] === NO_GENRE ? 1 : b[0] === NO_GENRE ? -1 : a[0].localeCompare(b[0], 'ro'));
  const chip = (attr, v, label, on) => `<button data-${attr}="${esc(v)}" class="${on ? 'on' : ''}">${label}</button>`;
  const box = modal(`<h3>Filtre</h3>
    <div class="fsec"><h4>Stare</h4><div class="chips">${STATES.map(([v, n]) => chip('f', v, n, S.libFilter === v)).join('')}</div></div>
    <div class="fsec"><h4>Categorie</h4><div class="chips">${chip('g', '', 'Toate', !S.libGenre)}${genres.map(([g, n]) => chip('g', g, `${esc(g)}<em>${n}</em>`, S.libGenre === g)).join('')}</div></div>
    <div class="fsec"><h4>Ordine</h4><div class="chips">${SORTS.map(([v, n]) => chip('s', v, n, S.libSort === v)).join('')}</div></div>
    <div class="fsec"><h4>Afișare</h4><div class="chips">${chip('v', 'shelf', 'Rafturi', S.libView === 'shelf')}${chip('v', 'grid', 'Grilă', S.libView === 'grid')}${chip('grp', '1', 'Câte un dulap pe categorie', !!S.libGroup)}</div></div>
    <div class="row2"><button class="no">Resetează</button><button class="ok">Gata</button></div>`);
  box.onclick = e => {
    const x = e.target.closest('button'); if (!x) return;
    if (x.classList.contains('ok')) { closeModal(); return; }
    if (x.classList.contains('no')) { Object.assign(S, { libFilter: 'all', libGenre: '', libSort: 'recent', libGroup: false }); }
    else if (x.dataset.f) S.libFilter = x.dataset.f;
    else if (x.dataset.g !== undefined) S.libGenre = x.dataset.g;
    else if (x.dataset.s) S.libSort = x.dataset.s;
    else if (x.dataset.v) S.libView = x.dataset.v;
    else if (x.dataset.grp) S.libGroup = !S.libGroup;
    saveS();
    closeModal(); renderLibrary(); openFilters();
  };
}

// ================= Ceas & baterie (subsol) =================
function clock() {
  const d = new Date();
  let s = String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
  const b = nat('getBattery');
  if (typeof b === 'number' && b > 0 && b <= 100) s += '  ·  ' + b + '%';
  return s;
}

// ================= Legături cu Android =================
const App = {
  back() {
    if ($('#modal').classList.contains('open')) { closeModal(); return true; }
    if (Shelf.isPeek()) { Shelf.closePeek(); return true; }
    if (screen === 'bookEdit') { beLeave(); return true; }
    if (screen === 'social') { show('library'); renderLibrary(); applyBars(); return true; }
    if (screen === 'settings') { buildSheet(); show('library'); renderLibrary(); applyBars(); return true; }
    if (screen === 'writer') { if (Writer.chaptersOpen()) Writer.closeChapters(); else closeWriter(); return true; }
    if (screen === 'reader') { if (uiOpen()) { hideMenus(); return true; } closeReader(); return true; }
    if (screen === 'create') { show('library'); return true; }
    return false;
  },
  volumeKey(d) { if (screen === 'reader' && !uiOpen()) Reader.turn(d); },
  onSaved(ok) { toast(ok ? 'Fișier salvat ✓' : 'Salvare anulată'); if (saveResolve) { saveResolve(ok); saveResolve = null; } },
  onPause() { if (screen === 'reader') saveProgress(); },
  // motorul de voce a început un paragraf → ținem pagina sincronizată
  ttsStart(id) {
    if (!TTS.on) return;
    const [ci, ii] = String(id).split(':').map(Number);
    if (Reader.isOpen() && !Reader.isBusy() && !uiOpen()) {
      const P = Reader.locate(ci, ii, 0);
      if (P && !Reader.isShown(P)) Reader.goLocate(ci, ii, 0);
    }
    if (id === TTS.last) ttsFeed(false);
  },
  ttsDone(id) { if (TTS.on && id === TTS.last && !TTS.next) ttsStop(true); },
  bioResult(k, ok, d) { Bio.result(k, ok, d); },
  scanProgress(i, n) { toast(`Recunosc textul: pagina ${i} din ${n}…`, 6000); },
  scanReady() {
    const j = nat('getScanResult');
    let pages = null;
    try { pages = JSON.parse(j).pages; } catch (e) { pages = null; }
    const r = scanResolve; scanResolve = null; if (r) r(pages);
  },
  scanFailed(msg) {
    if (msg !== 'anulat') toast('Scanare: ' + msg, 5000);
    const r = scanResolve; scanResolve = null; if (r) r(null);
  },
  ttsInfo(k) { if (k === 'nolang') toast('Vocea română nu e instalată. Setări Android → Text-to-speech → Google → instalează limba română.', 6000); },
  checkPending() {
    const j = nat('getPendingFile');
    if (!j) return;
    try {
      const o = JSON.parse(j);
      if (o.b64) {
        const buf = b64ToBuf(o.b64);
        if (Social.isPackage(buf)) Social.receive(buf); else openCreate([{ name: o.name || 'carte.txt', buf }]);
      } else if (o.text) {
        const pk = Social.fromCode(o.text);
        if (pk) Social.receive(pk); else openCreate([], o.text);
      }
    } catch (e) { toast('Nu am putut deschide fișierul'); }
  },
};
window.app = App;

// ================= Pornire =================
async function start() {
  Reader.init({
    settings: () => S,
    onPos: inf => onPos(inf),
    edge: dir => toast(dir > 0 ? 'Ai ajuns la finalul cărții 🎉' : 'Ești la începutul cărții', 1500),
    uiOpen, closeUI: hideMenus,
    tap: z => { if (S.tapZones && z < 0.28) Reader.turn(-1); else if (S.tapZones && z > 0.72) Reader.turn(1); else toggleMenu(); },
    clock,
  });

  // Biblioteca
  $('#fabNew').onclick = () => actionSheet('Carte nouă', [
    { label: '📄 Importă un fișier (TXT, PDF, EPUB, DOCX, FB2…)', fn: () => openCreate([]) },
    { label: '✍️ Scrie o carte nouă', fn: newManuscript },
  ]);
  $('#sBack').onclick = () => { show('library'); renderLibrary(); };
  $('#pkgInput').onchange = async e => { const f = e.target.files[0]; e.target.value = ''; if (f) Social.receive(await f.arrayBuffer()); };
  $('#libView').onclick = () => { S.libView = S.libView === 'shelf' ? 'grid' : 'shelf'; saveS(); renderLibrary(); };
  $('#libSearch').addEventListener('input', debounce(renderLibrary, 200));
  Shelf.init({
    get: id => libBooks.get(id), coverHTML, save: b => DB.put('books', b),
    action: (a, id) => { const b = libBooks.get(id); if (a === 'read') openBook(id); else if (a === 'write') openWriter(id); else bookActions(id); },
  });
  Writer.init({ close: closeWriter, menu: writerMenu, toast, confirm: (t, m) => confirmBox(t, m, 'Șterge', true) });
  window.addEventListener('resize', debounce(() => { if (screen === 'library' && S.libView === 'shelf') renderLibrary(); }, 250));
  $('#libSettings').onclick = openSettings;
  $('#beBack').onclick = beLeave;
  $('#beSave').onclick = beSave;
  $('#beSaveTop').onclick = beSave;
  $('#libFilterBtn').onclick = openFilters;
  $('#activeFilters').onclick = e => {
    const k = e.target.dataset.clear; if (!k) return;
    if (k === 'f') S.libFilter = 'all'; else if (k === 'g') S.libGenre = ''; else if (k === 's') S.libSort = 'recent'; else if (k === 'grp') S.libGroup = false;
    saveS(); renderLibrary();
  };
  $('#stBack').onclick = () => { buildSheet(); show('library'); renderLibrary(); applyBars(); };
  const st = $('#settingsBody');
  st.addEventListener('input', onSetting);
  $('#restoreInput').onchange = e => { if (e.target.files[0]) restore(e.target.files[0]); e.target.value = ''; };
  $('#bookGrid').addEventListener('click', e => {
    const card = e.target.closest('.book'); if (!card) return;
    if (e.target.closest('.bmore')) bookActions(card.dataset.id);
    else if ((libBooks.get(card.dataset.id) || {}).writer) openWriter(card.dataset.id);
    else openBook(card.dataset.id);
  });
  $('#bookGrid').addEventListener('contextmenu', e => { const card = e.target.closest('.book'); if (card) { e.preventDefault(); bookActions(card.dataset.id); } });
  $('#continueBox').addEventListener('click', e => { const c = e.target.closest('.continue'); if (c) openBook(c.dataset.id); });

  // Carte nouă
  $('#cBack').onclick = () => show('library');
  $$('#cSrc button').forEach(b => { b.onclick = () => { C.src = b.dataset.src; syncCreate(); updatePreview(); }; });
  $('#txtInput').onchange = async e => {
    if (!e.target.files.length) return;
    C.files = await readFiles(e.target.files);
    e.target.value = '';
    const pk = C.files.find(f => Social.isPackage(f.buf));
    if (pk) { show('library'); renderLibrary(); Social.receive(pk.buf); return; }
    if (C.files.length === 1 && (C.titleAuto || !$('#cTitle').value)) { $('#cTitle').value = titleFromName(C.files[0].name); C.titleAuto = true; }
    syncCreate(); updatePreview();
  };
  $('#cTitle').oninput = () => { C.titleAuto = false; C.drawCover && C.drawCover(); };
  $('#cAuthor').addEventListener('input', () => C.drawCover && C.drawCover());
  $('#pasteText').oninput = () => { if (C.titleAuto) $('#cTitle').value = guessTitle($('#pasteText').value); updatePreview(); };
  ['#cEnc', '#cPara', '#cChap', '#cDiac'].forEach(s => { $(s).onchange = () => { syncCreate(); updatePreview(); }; });
  $('#cChapRe').oninput = updatePreview;
  $('#cSave').onclick = saveCreate;
  $('#scanGo').onclick = doScan;

  // Cititor
  $('#rBack').onclick = closeReader;
  $('#rTocBtn').onclick = openToc;
  $('#tocClose').onclick = hideMenus;
  $('#rMarkBtn').onclick = toggleMark;
  $('#rTtsBtn').onclick = ttsBegin;
  $('#ttsStopBtn').onclick = () => ttsStop();
  $('#ttsVoice').onclick = voicePicker;
  $('#ttsLang').onclick = async () => {        // comută limba cărții RO ↔ EN și reia citirea
    if (!curBook) return;
    curBook.lang = (TTS.lang || 'ro') === 'ro' ? 'en' : 'ro'; DB.put('books', curBook);
    if (S.ttsLang !== 'auto') { S.ttsLang = 'auto'; saveS(); }
    ttsStop(); await ttsBegin();
    toast(curBook.lang === 'en' ? 'Citesc în engleză' : 'Citesc în română', 1500);
  };
  $('#ttsSlower').onclick = () => ttsRate(-0.1);
  $('#ttsFaster').onclick = () => ttsRate(0.1);
  $('#rFindBtn').onclick = () => openPanel('find');
  $$('.toc-tabs button').forEach(b => { b.onclick = () => panelTab(b.dataset.pt); });
  $('#findInput').addEventListener('input', runFind);
  $('#findList').onclick = e => {
    const li = e.target.closest('li[data-r]'); if (!li) return;
    const r = $('#findList')._res[+li.dataset.r];
    hideMenus(); findTerm = r.hit;
    Reader.goLocate(r.ci, r.ii, r.co);
  };
  $('#markList').onclick = e => {
    const d = e.target.closest('[data-del]');
    if (d) { curBook.marks.splice(+d.dataset.del, 1); DB.put('books', curBook); renderMarks(); updateRibbon(); return; }
    const li = e.target.closest('li[data-i]'); if (!li) return;
    const m = curBook.marks[+li.dataset.i];
    hideMenus(); Reader.goLocate(m.ci, m.ii, 0);
  };
  $('#tocList').onclick = e => { const li = e.target.closest('li'); if (li) { hideMenus(); Reader.goChapter(+li.dataset.i); } };
  $$('.rbtns button[data-tab]').forEach(b => { b.onclick = () => openSheet(b.dataset.tab); });
  $$('.sheet-tabs button').forEach(b => { b.onclick = () => selectTab(b.dataset.tab); });
  const sl = $('#rSlider'), hint = $('#rSlideHint');
  sl.addEventListener('input', () => { sliderDrag = true; hint.textContent = Reader.peekPct(sl.value / 1000) + ' · ' + (sl.value / 10).toFixed(0) + '%'; hint.classList.remove('hidden'); });
  sl.addEventListener('change', () => { sliderDrag = false; hint.classList.add('hidden'); Reader.goPct(sl.value / 1000); });
  const sheet = $('#rSheet');
  sheet.addEventListener('input', onSetting);
  sheet.addEventListener('click', onSheetClick);
  sheet.addEventListener('input', e => {
    if (e.target.id === 'cBg' || e.target.id === 'cFg') {
      S[e.target.id === 'cBg' ? 'bg' : 'fg'] = e.target.value; saveS(); applyLook();
      $$('#themeGrid button').forEach(b => b.classList.remove('on'));
    }
  });
  $('#fontInput').onchange = e => { if (e.target.files[0]) addFont(e.target.files[0]); e.target.value = ''; };

  // Tastatură / telecomandă TV
  document.addEventListener('keydown', e => {
    if (screen !== 'reader' || $('#modal').classList.contains('open')) return;
    if (uiOpen()) { if (e.key === 'Escape') hideMenus(); return; }
    if (['ArrowRight', 'PageDown', ' ', 'ArrowDown'].includes(e.key)) { e.preventDefault(); Reader.turn(1); }
    else if (['ArrowLeft', 'PageUp', 'ArrowUp'].includes(e.key)) { e.preventDefault(); Reader.turn(-1); }
    else if (e.key === 'Enter') { e.preventDefault(); toggleMenu(); }
    else if (e.key === 'Escape') closeReader();
  });
  // Fold pliat/desfăcut, rotire, ecran complet: reașezăm paginile când se schimbă mărimea zonei de citire
  const onResize = debounce(() => { if (screen === 'reader') Reader.relayout(); }, 200);
  window.addEventListener('resize', onResize);
  if (window.ResizeObserver) new ResizeObserver(onResize).observe($('#stage'));
  document.addEventListener('visibilitychange', () => { if (document.hidden && screen === 'reader') saveProgress(); });
  setInterval(() => { if (screen === 'reader') Reader.refreshFoot(); }, 30000);

  applyUiTheme();
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyUiTheme);
  await Social.init({
    toast, askPassword, info: infoBox, shareFile: shareBytes, openSocial,
    bioEnrolled: () => Bio.status().on,
    bioUnlock: async () => { const r = await Bio.unlock(); if (!r.ok && r.data === 'invalidat') toast('Deblocarea cu amprenta a fost resetată de sistem – activeaz-o din nou'); return r.ok ? r.data : null; },
    bioDisable: () => Bio.disable(),
    confirm: (t, m, ok) => confirmBox(t, m, ok || 'Da'),
    refresh: () => { if (screen === 'social') renderSocial(); else if (screen === 'library') renderLibrary(); },
  });
  await lockIfNeeded();
  await loadCustomFonts();
  buildSheet();
  renderLibrary();
  App.checkPending();
}

start();
