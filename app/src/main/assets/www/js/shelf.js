'use strict';
/* Biblioteca 3D: dulapuri de lemn cu rafturi; cărțile stau cu cotorul în față.
   - swipe stânga/dreapta = dulapul următor (cu rotație 3D, ca un carusel);
   - atingi un cotor → cartea iese de pe raft și se întoarce cu coperta spre tine. */
const Shelf = (() => {
  let wrap, track, dots, peek, hooks = {}, cases = [], raf = 0;

  const hash = s => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const BOOK_MAX = 158;
  const safeColor = c => /^#[0-9a-fA-F]{3,8}$/.test(String(c || '')) ? c : '#5a4a3a';
  const isLight = hex => { const h = hex.replace('#', ''); const f = h.length === 3 ? h.split('').map(x => x + x).join('') : h.slice(0, 6); const n = parseInt(f, 16); return (0.299 * (n >> 16 & 255) + 0.587 * (n >> 8 & 255) + 0.114 * (n & 255)) / 255 > 0.62; };
  const pl = (n, one, many) => n === 1 ? one : n.toLocaleString('ro-RO') + ' ' + many;

  function init(h) {
    hooks = h;
    wrap = document.getElementById('shelfView');
    wrap.innerHTML = '<div class="cases"></div><div class="case-dots"></div>';
    track = wrap.firstChild; dots = wrap.lastChild;
    track.addEventListener('scroll', () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(tilt); }, { passive: true });
    track.addEventListener('click', e => {
      const sp = e.target.closest('.spine');
      if (sp) pull(sp);
    });
    dots.addEventListener('click', e => { const d = e.target.closest('[data-c]'); if (d) track.scrollTo({ left: +d.dataset.c * track.clientWidth, behavior: 'smooth' }); });
    peek = document.getElementById('bookPeek');
    peek.addEventListener('click', e => {
      const act = e.target.closest('[data-act]');
      if (act) { const id = peek.dataset.id, a = act.dataset.act; closePeek(); hooks.action && hooks.action(a, id); return; }
      if (e.target === peek) closePeek();
    });
  }

  // dimensiunile unei cărți: grosimea după numărul de cuvinte, înălțimea puțin variată dar stabilă
  function dims(b) {
    const h = hash(b.id);
    const w = Math.round(Math.max(26, Math.min(44, 24 + Math.sqrt((b.words || 20000) / 1000) * 2.6)));
    return { w, h: Math.round(BOOK_MAX * (0.9 + (h % 9) / 100)) };
  }
  function spineColor(b) { return safeColor(b.spineColor || b.color); }

  function render(list, groupOf) {
    if (!wrap) return;
    const W = wrap.clientWidth || window.innerWidth;
    const top = wrap.getBoundingClientRect().top;
    const SHELF_H = 176;
    const avail = Math.max(SHELF_H * 2, window.innerHeight - Math.max(0, top) - 70);
    const nShelves = Math.max(2, Math.floor(avail / SHELF_H));
    const inner = Math.min(W, 760) - 48;          // lățimea utilă a unui raft
    // grupuri (o categorie = dulapul ei) → rafturi → dulapuri
    const groups = [];
    if (groupOf) {
      const m = new Map();
      for (const b of list) { const g = groupOf(b); if (!m.has(g)) m.set(g, []); m.get(g).push(b); }
      for (const [g, arr] of m) groups.push([g, arr]);
    } else groups.push([null, list]);
    cases = [];
    for (const [g, arr] of groups) {
      let cur = [[]], used = 0, k = 0;
      const push = () => { cases.push({ label: g === null ? null : (k ? `${g} (${k + 1})` : g), shelves: cur }); k++; };
      for (const b of arr) {
        const d = dims(b);
        if (used + d.w + 3 > inner) {
          if (cur.length >= nShelves) { push(); cur = [[]]; } else cur.push([]);
          used = 0;
        }
        cur[cur.length - 1].push([b, d]);
        used += d.w + 3;
      }
      if (arr.length) push();
    }
    track.innerHTML = cases.map((cs, ci) => {
      const shelves = cs.shelves;
      while (shelves.length < nShelves) shelves.push([]);
      const label = cs.label !== null ? cs.label : (ci === 0 ? 'Biblioteca' : 'Dulapul ' + (ci + 1));
      return `<div class="case" data-c="${ci}"><div class="case-box">
        <div class="case-top"><span>${esc(label)}</span></div>
        ${shelves.map(sh => `<div class="shelf"><div class="row">${sh.map(([b, d]) => spine(b, d)).join('')}${sh.length ? '' : '<span class="row-empty"></span>'}</div><div class="plank"></div></div>`).join('')}
      </div></div>`;
    }).join('');
    dots.innerHTML = cases.length > 1 ? cases.map((c, i) => `<button data-c="${i}" aria-label="${esc(c.label || 'Dulapul ' + (i + 1))}"></button>`).join('') : '';
    tilt();
    fitTitles();
    // culoarea cotorului pentru cărțile cu copertă reală = culoarea medie a copertei (o singură dată)
    for (const b of list) if (b.cover && !b.spineColor) avgColor(b.cover).then(c => { if (c) { b.spineColor = c; hooks.save && hooks.save(b); const el = track.querySelector(`.spine[data-id="${b.id}"]`); if (el) el.style.setProperty('--c', c); } });
  }

  function spine(b, d) {
    const c = b.writer && !b.spineColor ? '#efe6d2' : spineColor(b);
    return `<button class="spine${isLight(c) ? ' light' : ''}" data-id="${esc(b.id)}" style="--c:${c};--w:${d.w}px;--h:${d.h}px" title="${esc(b.title)}"><span class="sp-t">${esc(b.title)}</span></button>`;
  }
  // titlul trebuie să încapă întreg pe cotor: micșorăm litera până încape
  function fitTitles() {
    track.querySelectorAll('.sp-t').forEach(el => {
      let fs = 11;
      el.style.fontSize = fs + 'px';
      while ((el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1) && fs > 7.5) { fs -= 0.5; el.style.fontSize = fs + 'px'; }
    });
  }

  // efectul 3D în timpul swipe-ului: dulapurile laterale se rotesc spre interior
  function tilt() {
    const w = track.clientWidth || 1, x = track.scrollLeft;
    const idx = Math.round(x / w);
    track.querySelectorAll('.case').forEach((c, i) => {
      const off = (i * w - x) / w;                                   // -1 … 0 … 1
      const a = Math.max(-1, Math.min(1, off));
      c.firstChild.style.transform = `rotateY(${(-a * 38).toFixed(2)}deg) scale(${(1 - Math.abs(a) * 0.12).toFixed(3)})`;
      c.firstChild.style.opacity = (1 - Math.abs(a) * 0.35).toFixed(2);
    });
    dots.querySelectorAll('button').forEach((d, i) => d.classList.toggle('on', i === idx));
  }

  // cartea iese de pe raft → previzualizare 3D
  function pull(sp) {
    const id = sp.dataset.id;
    sp.classList.add('pulled');
    setTimeout(() => sp.classList.remove('pulled'), 650);
    const b = hooks.get(id);
    if (!b) return;
    const d = dims(b), p = Math.round(b.pct || 0);
    const front = hooks.coverHTML(b);
    peek.dataset.id = id;
    peek.innerHTML = `<div class="peek-box">
      <div class="b3d-stage"><div class="b3d" style="--c:${spineColor(b)};--t:${Math.max(18, d.w * 0.8)}px">
        <div class="b3d-front">${front}</div>
        <div class="b3d-spine"><span>${esc(b.title)}</span></div>
        <div class="b3d-pages"></div>
      </div></div>
      <div class="peek-info">
        <h3>${esc(b.title)}</h3>
        ${b.author ? `<p class="pa">${esc(b.author)}</p>` : ''}
        <p class="pm">${[b.genre ? esc(b.genre) : '', b.writer ? 'Manuscris' : '', b.from ? 'de la ' + esc(b.from) : '', pl(Number(b.nch) || 1, '1 capitol', 'capitole'), '~' + pl(Number(b.words) || 0, '1 cuvânt', 'cuvinte')].filter(Boolean).join(' · ')}</p>
        <div class="bar"><i style="width:${p}%"></i></div><p class="pm">${b.lastRead ? (p >= 99 ? 'Terminată ✓' : p + '% citit') : 'Necitită'}</p>
        <div class="peek-acts">
          <button class="primary" data-act="read">${b.lastRead && p < 99 ? 'Continuă' : 'Citește'}</button>
          <button data-act="write">${b.writer ? 'Scrie' : 'Editează'}</button>
          <button data-act="more">⋮</button>
        </div>
      </div></div>`;
    peek.classList.add('open');
    requestAnimationFrame(() => requestAnimationFrame(() => peek.classList.add('show')));
  }
  function closePeek() { peek.classList.remove('show', 'open'); peek.innerHTML = ''; }
  const isPeek = () => !!peek && peek.classList.contains('open');

  function avgColor(src) {
    return new Promise(res => {
      const im = new Image();
      im.onload = () => {
        try {
          const c = document.createElement('canvas'); c.width = 8; c.height = 12;
          const g = c.getContext('2d'); g.drawImage(im, 0, 0, 8, 12);
          const d = g.getImageData(0, 0, 8, 12).data;
          let r = 0, gg = 0, bb = 0, n = 0;
          for (let i = 0; i < d.length; i += 4) { r += d[i]; gg += d[i + 1]; bb += d[i + 2]; n++; }
          const k = v => Math.round(v / n * 0.85).toString(16).padStart(2, '0');   // puțin mai închis = arată a cotor
          res('#' + k(r) + k(gg) + k(bb));
        } catch (e) { res(null); }
      };
      im.onerror = () => res(null);
      im.src = src;
    });
  }

  return { init, render, closePeek, isPeek };
})();
