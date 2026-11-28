'use strict';
/* Motorul de citire:
   - împarte cartea în „secțiuni” (≈ un capitol) și le paginează cu coloane CSS;
   - pe ecrane late (Fold desfăcut, tabletă, landscape) arată DOUĂ pagini, ca o carte deschisă;
   - desenează întoarcerea paginii: îndoire realistă (curl), glisare/foaie plată sau instant.

   Cum funcționează îndoirea: degetul (P) trage colțul paginii (C).
   Linia de îndoire e mediatoarea segmentului C–P. Partea de pagină de dincolo de linie
   e „ridicată”: o ascundem (clip-path) și desenăm spatele ei oglindit față de linie.
   În modul cu două pagini, spatele foii e chiar pagina stângă următoare. */
const Reader = (() => {
  const SEC_MAX = 24000;                // caractere per secțiune (capitolele lungi se împart)
  let reader, stage, side, pgLeft, pgTop, pgUnder, flapPage, flapWrap, flap, bandU, bandT, bandF, meas;
  let hooks = {};
  let meta = null, data = null, sections = [], chapStart = [], totalChars = 1;
  let counts = [], pos = { s: 0, p: 0 };
  let W = 0, H = 0, PW = 0, spread = false, cw = 0, ch = 0, gap = 0;
  let mode = 'curl', speed = 500;
  let busy = false, T = null, ptr = null, dragging = false, samples = [], bgTimer = null;

  const escH = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const KICK = /^(capitolul|capitol|cap\.|chapter|partea|part|cartea|book|volumul)\b|^[IVXLCDM]+\.?$|^\d{1,4}\.?$/i;

  function div(cls, parent) {
    const d = document.createElement('div');
    if (cls) d.className = cls;
    if (parent) parent.appendChild(d);
    return d;
  }
  function makePage(parent) {
    const p = div('page', parent);
    p.innerHTML = '<div class="pg-head"></div><div class="pg-body"><div class="flow"></div></div>' +
      '<div class="pg-foot"><span class="f-l"></span><span class="f-c"></span><span class="f-r"></span></div>';
    return p;
  }

  function init(h) {
    hooks = h;
    reader = document.getElementById('reader');
    stage = document.getElementById('stage');
    pgLeft = makePage(stage); pgLeft.classList.add('left');   // pagina stângă (doar la două pagini)
    side = div('', stage); side.id = 'side';                   // jumătatea dreaptă (sau tot ecranul)
    pgUnder = makePage(side);                                  // pagina de dedesubt
    bandU = div('band', side);                                 // umbra pe pagina de dedesubt
    pgTop = makePage(side);                                    // pagina care se întoarce
    bandT = div('band', side);                                 // umbrirea curburii
    flapWrap = div('', side); flapWrap.id = 'flapWrap';
    flap = div('', flapWrap); flap.id = 'flap';                // spatele foii
    flapPage = makePage(flap);
    bandF = div('band', flap);                                 // luciul/umbra de pe spate
    meas = makePage(reader); meas.classList.add('measure');
    stage.addEventListener('pointerdown', onDown);
    stage.addEventListener('pointermove', onMove);
    stage.addEventListener('pointerup', onUp);
    stage.addEventListener('pointercancel', onCancel);
  }

  // ---------- Secțiuni & paginare ----------
  function chapHead(t) {
    const m = /^(.{1,40}?)\s+—\s+(.+)$/.exec(t) || /^((?:capitolul|capitol|chapter|partea|part|cartea|book)\s+[\wIVXLCDM]{1,8})[.:]\s+(.+)$/i.exec(t);
    if (m && KICK.test(m[1].trim())) return `<h2 class="chap"><small>${escH(m[1])}</small>${escH(m[2])}</h2>`;
    if (KICK.test(t) && t.length < 30) return `<h2 class="chap kick-only">${escH(t)}</h2>`;
    return `<h2 class="chap">${escH(t)}</h2>`;
  }
  function buildSections(chs) {
    sections = []; chapStart = [];
    let total = 0;
    chs.forEach((c, ci) => {
      chapStart.push(sections.length);
      let buf = c.t ? [chapHead(c.t)] : [];
      let len = c.t ? c.t.length : 0, start = total, its = [];
      const flush = () => { sections.push({ ch: ci, html: buf.join(''), start, len, its }); total += len; start = total; buf = []; len = 0; its = []; };
      c.p.forEach((b, ii) => {
        buf.push(Book.blockHtml(b));
        its.push([ii, len]);                         // [index paragraf, poziția lui în secțiune]
        len += (b && b.k === 'img' ? 300 : Book.plain(b).length) + 1;
        if (len >= SEC_MAX) flush();
      });
      if (buf.length || sections.length === chapStart[ci]) flush();
    });
    totalChars = Math.max(1, total);
  }

  function layout() {
    const st = hooks.settings();
    W = stage.clientWidth; H = stage.clientHeight;
    spread = st.spread === 'on' ? W >= 480 : st.spread === 'off' ? false : (W >= 600 && W / H >= 0.8);
    PW = spread ? Math.floor(W / 2) : W;
    const headH = st.showHead ? 30 : 0, footH = st.showFoot ? 28 : 0;
    const mx = Math.round(Math.min(st.marginX, PW * 0.2)), my = Math.round(st.marginY);
    const top = (headH || 10) + my, bottom = (footH || 10) + my;
    cw = Math.max(80, Math.floor(PW - 2 * mx));
    ch = Math.max(80, Math.floor(H - top - bottom));
    gap = Math.max(20, 2 * mx);
    const r = reader.style;
    r.setProperty('--pw', PW + 'px'); r.setProperty('--sideL', (W - PW) + 'px');
    r.setProperty('--mx', mx + 'px'); r.setProperty('--top', top + 'px');
    r.setProperty('--cw', cw + 'px'); r.setProperty('--ch', ch + 'px'); r.setProperty('--gap', gap + 'px');
    r.setProperty('--headH', headH + 'px'); r.setProperty('--footH', footH + 'px');
    reader.classList.toggle('nohead', !st.showHead);
    reader.classList.toggle('nofoot', !st.showFoot);
    reader.classList.toggle('spread', spread);
    flapPage.classList.toggle('ghost', !spread);
    flapPage.classList.toggle('back', spread);
    counts = new Array(sections.length).fill(0);
    [pgLeft, pgTop, pgUnder, flapPage, meas].forEach(p => { p.dataset.s = ''; });
  }

  function measure(s) {
    const body = meas.children[1], flow = body.firstChild;
    flow.innerHTML = sections[s].html + '<span class="eom"></span>';
    const end = flow.lastChild.getBoundingClientRect(), b = body.getBoundingClientRect();
    const n = Math.floor((end.left - b.left + 2) / (cw + gap)) + 1;
    meas.dataset.s = '';
    return Number.isFinite(n) && n > 0 ? n : 1;
  }
  const count = s => counts[s] || (counts[s] = measure(s));

  function estimate(s) {
    let c = 0, p = 0;
    for (let i = 0; i < counts.length; i++) if (counts[i]) { c += sections[i].len; p += counts[i]; }
    const cpp = p ? c / p : 1200;
    return Math.max(1, Math.round(sections[s].len / cpp));
  }
  function chapInfo(P) {
    const ci = sections[P.s].ch;
    let before = 0, total = 0;
    for (let s = chapStart[ci]; s < sections.length && sections[s].ch === ci; s++) {
      const c = counts[s] || estimate(s);
      if (s < P.s) before += c;
      total += c;
    }
    return { ci, page: before + P.p + 1, total: Math.max(total, before + P.p + 1) };
  }
  function pct(P) {
    const sec = sections[P.s];
    return Math.min(100, (sec.start + sec.len * (P.p + 1) / count(P.s)) / totalChars * 100);
  }

  const nextPos = P => !P ? null : P.p + 1 < count(P.s) ? { s: P.s, p: P.p + 1 } : (P.s + 1 < sections.length ? { s: P.s + 1, p: 0 } : null);
  const prevPos = P => !P ? null : P.p > 0 ? { s: P.s, p: P.p - 1 } : (P.s > 0 ? { s: P.s - 1, p: count(P.s - 1) - 1 } : null);

  // side: 'L' = pagina stângă a unei perechi, 'R' = dreapta, undefined = o singură pagină
  function renderPage(pg, P, sideK) {
    const head = pg.children[0], flow = pg.children[1].firstChild;
    if (!P) { flow.innerHTML = ''; pg.dataset.s = ''; head.textContent = ''; fillFoot(pg, null); return; }
    if (pg.dataset.s !== String(P.s)) { flow.innerHTML = sections[P.s].html; pg.dataset.s = String(P.s); }
    flow.style.transform = 'translateX(' + (-P.p * (cw + gap)) + 'px)';
    const ci = sections[P.s].ch;
    const firstOfChapter = P.s === chapStart[ci] && P.p === 0;
    const chapT = data.chapters[ci].t || meta.title;
    head.textContent = firstOfChapter ? '' : sideK === 'L' ? meta.title : chapT;   // ca în cărți: stânga = titlul cărții
    fillFoot(pg, P);
  }
  function fillFoot(pg, P) {
    const f = pg.children[2].children;
    if (!P) { f[0].textContent = f[1].textContent = f[2].textContent = ''; return; }
    const inf = chapInfo(P), pc = pct(P);
    f[0].textContent = inf.page + ' / ' + inf.total;
    f[1].textContent = hooks.clock && (!spread || pg !== pgLeft) ? hooks.clock() : '';
    f[2].textContent = (pc < 10 ? pc.toFixed(1) : Math.round(pc)) + '%';
  }
  function renderIdle() {
    if (spread) { renderPage(pgLeft, pos, 'L'); renderPage(pgTop, nextPos(pos), 'R'); }
    else renderPage(pgTop, pos);
  }

  function info() {
    const P = spread ? (nextPos(pos) || pos) : pos;
    const inf = chapInfo(pos);
    return { pct: pct(P), ci: inf.ci, chapTitle: Book.chapTitle(data.chapters[inf.ci], inf.ci), page: inf.page, total: inf.total, spread };
  }
  function notify() {
    if (!data) return;
    hooks.onPos && hooks.onPos(info());
    bgMeasure();
  }
  // Măsoară în fundal restul secțiunilor din capitol, ca numărul de pagini să fie exact.
  function bgMeasure() {
    clearTimeout(bgTimer);
    if (!data) return;
    const ci = sections[pos.s].ch, list = [];
    for (let s = chapStart[ci]; s < sections.length && sections[s].ch === ci; s++) if (!counts[s]) list.push(s);
    if (!list.length) return;
    let i = 0;
    const step = () => {
      if (!data) return;
      if (busy) { bgTimer = setTimeout(step, 300); return; }
      if (i >= list.length || i >= 12) { refreshFoot(); return; }
      if (list[i] < counts.length) count(list[i]);
      i++;
      bgTimer = setTimeout(step, 40);
    };
    bgTimer = setTimeout(step, 400);
  }

  // ---------- API ----------
  function open(m, d) {
    meta = m; data = d;
    buildSections(d.chapters);
    layout();
    if (m.pos && typeof m.pos.pct === 'number') {            // după reprocesare știm doar procentul
      const a = secAt(m.pos.pct);
      pos = { s: a.s, p: Math.min(count(a.s) - 1, Math.floor(a.frac * count(a.s))) };
    } else {
      const s = Math.max(0, Math.min((m.pos && m.pos.s) || 0, sections.length - 1));
      const c = count(s);
      pos = { s, p: Math.max(0, Math.min(c - 1, Math.round(((m.pos && m.pos.f) || 0) * c))) };
    }
    busy = false; T = null; resetGeom();
    renderPage(pgUnder, null);
    renderIdle();
    notify();
  }
  function close() {
    clearTimeout(bgTimer);
    data = null; meta = null; T = null; busy = false;
    [pgLeft, pgTop, pgUnder, flapPage, meas].forEach(p => { p.children[1].firstChild.innerHTML = ''; p.dataset.s = ''; });
    resetGeom();
  }
  let relayoutPending = false;
  function relayout() {
    if (!data) return;
    if (busy) { if (!relayoutPending) { relayoutPending = true; setTimeout(() => { relayoutPending = false; relayout(); }, 300); } return; }
    if (stage.clientWidth === W && stage.clientHeight === H && arguments[0] !== true) { renderIdle(); return; }
    const f = pos.p / count(pos.s);
    layout();
    const c = count(pos.s);
    pos.p = Math.max(0, Math.min(c - 1, Math.round(f * c)));
    renderPage(pgUnder, null);
    renderIdle();
    notify();
  }
  function goTo(P) {
    if (!data || busy) return;
    pos = P; renderIdle(); notify();
  }
  function secAt(f) {
    const target = Math.max(0, Math.min(1, f)) * totalChars;
    let s = 0;
    while (s + 1 < sections.length && sections[s + 1].start <= target) s++;
    return { s, frac: sections[s].len ? Math.min(0.9999, (target - sections[s].start) / sections[s].len) : 0 };
  }
  function goPct(f) {
    if (!data) return;
    const { s, frac } = secAt(f);
    goTo({ s, p: Math.min(count(s) - 1, Math.floor(frac * count(s))) });
  }
  function peekPct(f) {
    if (!data) return '';
    const ci = sections[secAt(f).s].ch;
    return Book.chapTitle(data.chapters[ci], ci);
  }
  // paragraf (capitol ci, element ii, caracterul co) → pagină
  function locate(ci, ii, co) {
    if (!data || chapStart[ci] == null) return null;
    let s = chapStart[ci];
    for (let k = chapStart[ci]; k < sections.length && sections[k].ch === ci; k++) if (sections[k].its.some(e => e[0] <= ii)) s = k;
    const e = sections[s].its.filter(x => x[0] <= ii).pop();
    const off = (e ? e[1] : 0) + (e && e[0] === ii ? (co || 0) : 0);
    const c = count(s);
    return { s, p: Math.max(0, Math.min(c - 1, Math.floor(off / Math.max(1, sections[s].len) * c))) };
  }
  // pagină → primul paragraf de pe ea
  function itemAt(P) {
    P = P || pos;
    const sec = sections[P.s], off = P.p / count(P.s) * sec.len;
    // primul paragraf care ÎNCEPE pe pagina asta (nu coada celui de pe pagina anterioară)
    const nextOff = (P.p + 1) / count(P.s) * sec.len;
    const e = sec.its.find(x => x[1] >= off - 1 && x[1] < nextOff) || sec.its.filter(x => x[1] <= off + 1).pop() || sec.its[0];
    return { ci: sec.ch, ii: e ? e[0] : 0 };
  }
  const samePage = (a, b) => !!a && !!b && a.s === b.s && a.p === b.p;
  // e afișată acum pagina P? (la două pagini contează și cea din dreapta)
  function isShown(P) { return samePage(P, pos) || (spread && samePage(P, nextPos(pos))); }
  function goLocate(ci, ii, co) { const P = locate(ci, ii, co); if (P) goTo(P); }
  // evidențiază un cuvânt pe paginile vizibile (CSS Highlight API, nu modifică textul)
  function highlight(term) {
    try {
      if (!window.CSS || !CSS.highlights) return;
      CSS.highlights.delete('find');
      if (!term) return;
      const ranges = [], t = term.toLowerCase();
      for (const pg of [pgTop, pgLeft]) {
        const w = document.createTreeWalker(pg.children[1].firstChild, NodeFilter.SHOW_TEXT);
        let n;
        while ((n = w.nextNode())) {
          const v = n.nodeValue.toLowerCase();
          let i = v.indexOf(t);
          while (i >= 0 && ranges.length < 200) { const r = new Range(); r.setStart(n, i); r.setEnd(n, i + t.length); ranges.push(r); i = v.indexOf(t, i + t.length); }
        }
      }
      if (ranges.length) CSS.highlights.set('find', new Highlight(...ranges));
    } catch (e) { /* browser fără suport */ }
  }
  function goChapter(ci) { if (data && chapStart[ci] != null) goTo({ s: chapStart[ci], p: 0 }); }
  function state() { return data ? { s: pos.s, f: pos.p / count(pos.s) } : null; }
  function setMode(m, sp) { mode = m; speed = sp; }
  function refreshFoot() { if (!data || busy) return; if (spread) { fillFoot(pgLeft, pos); fillFoot(pgTop, nextPos(pos)); } else fillFoot(pgTop, pos); }

  // ---------- Geometria întoarcerii (coordonate în jumătatea dreaptă, lățime PW) ----------
  function clipRect(M, n, sign) {      // Sutherland–Hodgman: dreptunghiul paginii tăiat de o semi-plană
    const pts = [[0, 0], [PW, 0], [PW, H], [0, H]], out = [];
    const f = p => sign * ((p[0] - M.x) * n.x + (p[1] - M.y) * n.y);
    for (let i = 0; i < 4; i++) {
      const a = pts[i], b = pts[(i + 1) % 4], fa = f(a), fb = f(b);
      if (fa >= 0) out.push(a);
      if ((fa >= 0) !== (fb >= 0)) { const t = fa / (fa - fb); out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]); }
    }
    return out;
  }
  const poly = pts => pts.length < 3 ? 'polygon(0 0,0 0,0 0)'
    : 'polygon(' + pts.map(p => p[0].toFixed(1) + 'px ' + p[1].toFixed(1) + 'px').join(',') + ')';

  function band(b, M, n, w, sideS, bg) {
    const Lh = 3 * (W + H);
    let ang = Math.atan2(n.y, n.x);
    if (sideS < 0) ang += Math.PI;
    b.style.display = 'block';
    b.style.width = w.toFixed(1) + 'px';
    b.style.height = Lh + 'px';
    b.style.background = bg;
    b.style.transform = `translate(${M.x.toFixed(1)}px,${M.y.toFixed(1)}px) rotate(${ang}rad) translate(0,${-Lh / 2}px)`;
  }

  function applyCurl(P) {
    const C = T.C, dx = C.x - P.x, dy = C.y - P.y, d = Math.hypot(dx, dy);
    if (d < 1) { resetGeom(); return; }
    const n = { x: dx / d, y: dy / d }, M = { x: (C.x + P.x) / 2, y: (C.y + P.y) / 2 };
    pgTop.style.clipPath = poly(clipRect(M, n, -1));
    flapWrap.style.display = 'block';
    flap.style.clipPath = poly(clipRect(M, n, 1));
    // oglindire față de linia de îndoire: X' = X − 2((X−M)·n)n
    const a = 1 - 2 * n.x * n.x, b = -2 * n.x * n.y, e = 1 - 2 * n.y * n.y, k = 2 * (M.x * n.x + M.y * n.y);
    flap.style.transform = `matrix(${a},${b},${b},${e},${k * n.x},${k * n.y})`;
    const pr = Math.min(1, d / (PW * 0.45));
    band(bandU, M, n, Math.max(10, Math.min(90, d * 0.3)), 1, `linear-gradient(90deg,rgba(0,0,0,${(0.4 * pr).toFixed(3)}),rgba(0,0,0,0))`);
    band(bandT, M, n, Math.max(6, Math.min(60, d * 0.22)), -1, `linear-gradient(90deg,rgba(0,0,0,${(0.12 * pr).toFixed(3)}),rgba(0,0,0,0))`);
    band(bandF, M, n, d / 2 + 2, 1, `linear-gradient(90deg,rgba(0,0,0,${(0.22 * pr).toFixed(3)}) 0%,rgba(255,255,255,${(0.2 * pr).toFixed(3)}) 14%,rgba(0,0,0,0) 55%,rgba(0,0,0,${(0.12 * pr).toFixed(3)}) 100%)`);
  }
  function applySlide(P) {
    const fr = Math.max(0, Math.min(1, (PW - P.x) / (2 * PW)));
    pgTop.style.transform = 'translateX(' + (-fr * PW).toFixed(1) + 'px)';
    pgTop.classList.toggle('sliding', fr > 0.001);
  }
  function resetGeom() {
    pgTop.style.clipPath = ''; pgTop.style.transform = ''; pgTop.classList.remove('sliding');
    flapWrap.style.display = 'none';
    bandU.style.display = bandT.style.display = 'none';
  }
  // Pagina e prinsă în cotor (marginea stângă): colțul nu se poate depărta oricât.
  function constrain(P) {
    const C = T.C, S1 = { x: 0, y: C.y }, S2 = { x: 0, y: H - C.y }, D = Math.hypot(PW, H);
    let dx = P.x - S1.x, dy = P.y - S1.y, d = Math.hypot(dx, dy);
    if (d > PW) P = { x: S1.x + dx * PW / d, y: S1.y + dy * PW / d };
    dx = P.x - S2.x; dy = P.y - S2.y; d = Math.hypot(dx, dy);
    if (d > D) P = { x: S2.x + dx * D / d, y: S2.y + dy * D / d };
    return P;
  }
  function setGeom(P) {
    if (!T) return;
    if (spread && mode === 'slide') { P = { x: Math.max(-PW, Math.min(PW, P.x)), y: T.C.y }; T.P = P; applyCurl(P); return; }  // foaie plată
    P = constrain(P);
    T.P = P;
    if (mode === 'curl') applyCurl(P); else applySlide(P);
  }

  function begin(dir, y) {
    const C = { x: PW, y: y > H / 2 ? H : 0 };
    if (!spread) {
      const target = dir > 0 ? nextPos(pos) : prevPos(pos);
      if (!target) { hooks.edge && hooks.edge(dir); return false; }
      T = { dir, target, C, P: { x: C.x, y: C.y } };
      if (dir > 0) {
        renderPage(pgUnder, target);
        if (mode === 'curl') renderPage(flapPage, pos);
      } else {
        renderPage(pgUnder, pos);
        if (mode !== 'none') setGeom({ x: -PW, y: C.y });   // pagina anterioară pornește complet întoarsă
        renderPage(pgTop, target);
        if (mode === 'curl') renderPage(flapPage, target);
      }
      return true;
    }
    // două pagini: foaia [față = A.R | spate = B.L] trece de la perechea A la perechea B
    let A, B;
    if (dir > 0) {
      const R = nextPos(pos), Lb = nextPos(R);
      if (!Lb) { hooks.edge && hooks.edge(dir); return false; }
      A = { L: pos, R }; B = { L: Lb, R: nextPos(Lb) };
    } else {
      const Ra = prevPos(pos);
      if (!Ra) { hooks.edge && hooks.edge(dir); return false; }
      A = { L: prevPos(Ra), R: Ra }; B = { L: pos, R: nextPos(pos) };
    }
    T = { dir, C, P: { x: C.x, y: C.y }, target: dir > 0 ? B.L : (A.L || A.R) };
    if (mode === 'none') return true;
    renderPage(pgUnder, B.R, 'R');
    renderPage(flapPage, B.L, 'L');
    if (dir < 0) setGeom({ x: -PW, y: C.y });
    renderPage(pgLeft, A.L, 'L');
    renderPage(pgTop, A.R, 'R');
    return true;
  }
  function finish(ok) {
    if (ok && T) pos = T.target;
    T = null;
    resetGeom();
    renderIdle();
    busy = false;
    notify();
  }
  function animate(P0, P1, dur, lift, easeOut, done) {
    busy = true;
    const t0 = performance.now();
    const step = now => {
      if (!T) { busy = false; return; }
      const t = Math.min(1, (now - t0) / dur);
      const e = easeOut ? 1 - (1 - t) * (1 - t) : (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);
      setGeom({ x: P0.x + (P1.x - P0.x) * e, y: P0.y + (P1.y - P0.y) * e - lift * Math.sin(Math.PI * e) });
      if (t < 1) requestAnimationFrame(step); else done();
    };
    requestAnimationFrame(step);
  }

  // Întoarcere prin atingere / taste / volum
  function turn(dir) {
    if (!data || busy) return;
    if (!begin(dir, H * 0.85)) return;
    if (mode === 'none') { finish(true); return; }
    const C = T.C, lift = mode === 'curl' ? (C.y > 0 ? 1 : -1) * H * 0.07 : 0;
    if (dir > 0) animate({ x: C.x - 1, y: C.y }, { x: -PW, y: C.y }, speed, lift, false, () => finish(true));
    else animate({ x: -PW, y: C.y }, { x: C.x, y: C.y }, speed, lift, false, () => finish(true));
  }

  // ---------- Degetul ----------
  function dragP(x, y) {
    const C = T.C, s = ptr, k = spread ? 1 : 2;
    const P = T.dir > 0
      ? { x: C.x - k * (s.x - x), y: C.y + (y - s.y) * 0.6 }
      : { x: -PW + k * (x - s.x), y: C.y + (y - s.y) * 0.6 };
    P.x = Math.max(-PW, Math.min(PW - 0.5, P.x));
    P.y = C.y > 0 ? Math.min(P.y, H) : Math.max(P.y, 0);
    return P;
  }
  function onDown(e) {
    if (e.button) return;
    if (hooks.uiOpen && hooks.uiOpen()) { hooks.closeUI(); ptr = null; return; }
    if (busy || !data) return;
    ptr = { id: e.pointerId, x: e.clientX, y: e.clientY, t: performance.now() };
    dragging = false;
    samples = [{ x: e.clientX, t: ptr.t }];
    try { stage.setPointerCapture(e.pointerId); } catch (_) { /* nu contează */ }
  }
  function onMove(e) {
    if (!ptr || e.pointerId !== ptr.id) return;
    const dx = e.clientX - ptr.x, dy = e.clientY - ptr.y, now = performance.now();
    samples.push({ x: e.clientX, t: now });
    while (samples.length > 2 && now - samples[0].t > 100) samples.shift();
    if (!dragging) {
      if (Math.abs(dx) < 10 || Math.abs(dx) < Math.abs(dy) || mode === 'none') return;
      if (busy || !begin(dx < 0 ? 1 : -1, ptr.y)) { ptr = null; return; }
      dragging = true; busy = true;
    }
    setGeom(dragP(e.clientX, e.clientY));
  }
  function release(e, cancel) {
    const dx = e.clientX - ptr.x;
    const s0 = samples[0], s1 = samples[samples.length - 1];
    const v = s1.t > s0.t ? (s1.x - s0.x) / (s1.t - s0.t) : 0;
    const ok = !cancel && (T.dir > 0 ? (dx < -PW * 0.15 || v < -0.3) && v < 0.3 : (dx > PW * 0.15 || v > 0.3) && v > -0.3);
    const C = T.C;
    const end = T.dir > 0 ? (ok ? { x: -PW, y: C.y } : { x: C.x, y: C.y }) : (ok ? { x: C.x, y: C.y } : { x: -PW, y: C.y });
    const dist = Math.abs(end.x - T.P.x) / (2 * PW);
    animate(T.P, end, Math.max(120, speed * dist * 1.2), 0, true, () => finish(ok));
  }
  function onUp(e) {
    if (!ptr || e.pointerId !== ptr.id) return;
    const dx = e.clientX - ptr.x, dy = e.clientY - ptr.y, sx = ptr.x;
    if (dragging) { dragging = false; release(e, false); ptr = null; return; }
    ptr = null;
    if (mode === 'none' && Math.abs(dx) > 30 && Math.abs(dx) > Math.abs(dy)) { turn(dx < 0 ? 1 : -1); return; }
    if (Math.abs(dx) < 12 && Math.abs(dy) < 12) hooks.tap && hooks.tap(sx / W);
  }
  function onCancel(e) {
    if (!ptr) return;
    if (dragging) { dragging = false; release(e, true); }
    ptr = null;
  }

  return { init, open, close, relayout, turn, goPct, peekPct, goChapter, state, setMode, refreshFoot, info,
    locate, itemAt, isShown, goLocate, highlight, pos: () => pos,
    isOpen: () => !!data, isBusy: () => busy, isSpread: () => spread };
})();
