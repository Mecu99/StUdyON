'use strict';
/* Modul scriitor: scrii cartea ta pe capitole, cu formatare. Se salvează singur;
   textul e păstrat în același format ca orice carte, deci îl poți citi imediat în aplicație. */
const Writer = (() => {
  let meta = null, data = null, cur = 0, dirty = false, hooks = {}, lastRange = null;
  const q = s => document.querySelector(s);
  const ed = () => q('#wEditor');
  const debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const countWords = t => (t.match(/[\p{L}\p{N}]+(?:[-'’][\p{L}\p{N}]+)*/gu) || []).length;

  function init(h) {
    hooks = h;
    try { document.execCommand('defaultParagraphSeparator', false, 'p'); } catch (e) { /* opțional */ }
    const tools = q('#wTools');
    tools.addEventListener('mousedown', e => { if (e.target.closest('button')) e.preventDefault(); });   // nu pierdem selecția
    tools.addEventListener('click', onTool);
    ed().addEventListener('input', changed);
    ed().addEventListener('paste', onPaste);
    ed().addEventListener('keyup', toolState);
    ed().addEventListener('mouseup', toolState);
    q('#wChapTitle').addEventListener('input', changed);
    q('#wBookTitle').addEventListener('input', changed);
    q('#wChapTitle').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); ed().focus(); } });
    q('#wChapBtn').onclick = openChapters;
    q('#wChapClose').onclick = closeChapters;
    q('#wAddChap').onclick = addChapter;
    q('#wChapList').onclick = onChapClick;
    q('#wMenu').onclick = () => hooks.menu(meta);
    q('#wBack').onclick = () => hooks.close();
    q('#wPrev').onclick = async () => { if (cur > 0) { await flush(); load(cur - 1); } };
    q('#wNext').onclick = async () => { if (cur < data.chapters.length - 1) { await flush(); load(cur + 1); } };
    q('#wChapLbl').onclick = openChapters;
    q('#wImgInput').onchange = async e => { const f = e.target.files[0]; e.target.value = ''; if (f) insertImage(f); };
    document.addEventListener('selectionchange', () => {
      const s = window.getSelection();
      if (s && s.rangeCount && ed().contains(s.anchorNode)) lastRange = s.getRangeAt(0).cloneRange();
    });
  }

  function open(m, d, ci) {
    meta = m; data = d;
    if (!data.chapters || !data.chapters.length) data.chapters = [{ t: 'Capitolul 1', p: [] }];
    q('#wBookTitle').value = meta.title || '';
    load(Math.max(0, Math.min(ci || 0, data.chapters.length - 1)));
    q('#wSaved').textContent = '';
  }
  function load(i) {
    cur = i;
    const c = data.chapters[i];
    q('#wChapTitle').value = c.t || '';
    ed().innerHTML = Book.editorHtml(c.p);
    q('#wChapLbl').textContent = `Capitolul ${i + 1} din ${data.chapters.length}`;
    q('#wPrev').disabled = i === 0;
    q('#wNext').disabled = i >= data.chapters.length - 1;
    stats();
    toolState();
    q('.wpaper').scrollTop = 0;
  }

  function changed() { dirty = true; q('#wSaved').textContent = '…'; stats(); saveSoon(); }
  const saveSoon = debounce(() => save(), 900);
  async function save() {
    if (!meta || !dirty) return;
    dirty = false;
    const i = cur, html = ed().innerHTML, t = q('#wChapTitle').value.trim();
    const items = await Book.editorToItems(html);
    data.chapters[i] = { t, p: items };
    meta.title = q('#wBookTitle').value.trim() || 'Carte fără titlu';
    let words = 0, chars = 0;
    for (const c of data.chapters) for (const b of c.p) { const s = Book.plain(b); chars += s.length; words += countWords(s); }
    Object.assign(meta, { nch: data.chapters.length, words, chars, edited: Date.now() });
    await DB.put('texts', data);
    await DB.put('books', meta);
    if (!dirty) q('#wSaved').textContent = 'Salvat ✓';
  }
  async function flush() { if (dirty) await save(); }

  function stats() {
    const here = countWords(ed().innerText || '');
    let other = 0;
    data.chapters.forEach((c, i) => { if (i !== cur) for (const b of c.p) other += countWords(Book.plain(b)); });
    q('#wStats').textContent = `${here.toLocaleString('ro-RO')} cuvinte în capitol · ${(here + other).toLocaleString('ro-RO')} în carte`;
  }

  // ---------- bara de unelte ----------
  // blocul în care e cursorul (h3, blockquote, p, ul…) – urcăm din nodul selectat până la copilul direct al editorului
  const block = () => {
    const s = window.getSelection();
    let n = s && s.anchorNode;
    while (n && n.parentNode && n.parentNode !== ed()) n = n.parentNode;
    if (n && n.nodeType === 1) {
      const inner = s.anchorNode.nodeType === 1 ? s.anchorNode : s.anchorNode.parentNode;
      const bq = inner.closest && inner.closest('blockquote, h3');
      return bq && ed().contains(bq) ? bq.tagName.toLowerCase() : n.tagName.toLowerCase();
    }
    try { return (document.queryCommandValue('formatBlock') || '').toLowerCase(); } catch (e) { return ''; }
  };
  function onTool(e) {
    const b = e.target.closest('button[data-cmd]');
    if (!b) return;
    const c = b.dataset.cmd;
    if (c === 'img') { q('#wImgInput').click(); return; }
    ed().focus();
    if (lastRange && !ed().contains(window.getSelection().anchorNode)) { const s = window.getSelection(); s.removeAllRanges(); s.addRange(lastRange); }
    const ex = (cmd, v) => document.execCommand(cmd, false, v);
    switch (c) {
      case 'bold': case 'italic': case 'underline': case 'undo': case 'redo': ex(c); break;
      case 'h': setBlock(block() === 'h3' ? 'p' : 'h3'); break;
      case 'quote': setBlock(block() === 'blockquote' ? 'p' : 'blockquote'); break;
      case 'ul': ex('insertUnorderedList'); break;
      case 'ol': ex('insertOrderedList'); break;
      case 'center': ex(document.queryCommandState('justifyCenter') ? 'justifyLeft' : 'justifyCenter'); break;
      case 'hr': ex('insertHorizontalRule'); ex('formatBlock', 'p'); break;
      case 'clear': ex('removeFormat'); ex('formatBlock', 'p'); break;
    }
    changed(); toolState();
  }
  // schimbă tipul blocului curent (p ↔ h3 ↔ citat) direct în DOM – merge și pe rânduri goale
  function setBlock(tag) {
    const s = window.getSelection();
    if (!s || !s.anchorNode) return;
    let el = s.anchorNode.nodeType === 1 ? s.anchorNode : s.anchorNode.parentNode;
    el = el.closest && el.closest('h3, blockquote, p, div, li');
    if (!el || el === ed() || !ed().contains(el) || el.tagName === 'LI') { document.execCommand('formatBlock', false, tag); return; }
    const nw = document.createElement(tag);
    if (el.getAttribute('style') && tag === 'p') nw.setAttribute('style', el.getAttribute('style'));
    while (el.firstChild) nw.appendChild(el.firstChild);
    if (!nw.firstChild) nw.appendChild(document.createElement('br'));
    el.replaceWith(nw);
    const r = document.createRange();
    r.selectNodeContents(nw); r.collapse(false);
    s.removeAllRanges(); s.addRange(r);
  }
  function toolState() {
    const on = { bold: 'bold', italic: 'italic', underline: 'underline' };
    document.querySelectorAll('#wTools button[data-cmd]').forEach(b => {
      const c = b.dataset.cmd;
      let a = false;
      try {
        if (on[c]) a = document.queryCommandState(on[c]);
        else if (c === 'h') a = block() === 'h3';
        else if (c === 'quote') a = block() === 'blockquote';
        else if (c === 'center') a = document.queryCommandState('justifyCenter');
        else if (c === 'ul') a = document.queryCommandState('insertUnorderedList');
        else if (c === 'ol') a = document.queryCommandState('insertOrderedList');
      } catch (e) { a = false; }
      b.classList.toggle('on', !!a);
    });
  }
  // lipire: doar text curat (fără stilurile ciudate din alte aplicații), păstrând paragrafele
  function onPaste(e) {
    const t = e.clipboardData && e.clipboardData.getData('text/plain');
    if (t == null) return;
    e.preventDefault();
    const paras = t.replace(/\r\n?/g, '\n').split(/\n\s*\n|\n/).map(s => s.trim()).filter(Boolean);
    if (paras.length <= 1) document.execCommand('insertText', false, t);
    else document.execCommand('insertHTML', false, paras.map(p => `<p>${esc(p)}</p>`).join(''));
    changed();
  }
  async function insertImage(file) {
    const r = await Book.imageFile(file);
    if (!r) { hooks.toast('Imaginea nu a putut fi citită'); return; }
    ed().focus();
    if (lastRange) { const s = window.getSelection(); s.removeAllRanges(); s.addRange(lastRange); }
    document.execCommand('insertHTML', false, `<p><img src="${r.src}" width="${r.w}" height="${r.h}"></p><p><br></p>`);
    changed();
  }

  // ---------- capitole ----------
  function openChapters() {
    flush();
    renderChapters();
    q('#wChapters').classList.add('open');
  }
  function closeChapters() { q('#wChapters').classList.remove('open'); }
  const chaptersOpen = () => q('#wChapters').classList.contains('open');
  function renderChapters() {
    const n = data.chapters.length;
    q('#wChapList').innerHTML = data.chapters.map((c, i) => {
      const w = c.p.reduce((a, b) => a + countWords(Book.plain(b)), 0);
      return `<li data-i="${i}" class="${i === cur ? 'cur' : ''}"><small>${i + 1}</small><span class="wc-t">${esc(c.t || 'Fără titlu')}<em>${w.toLocaleString('ro-RO')} cuvinte</em></span>
        <span class="wc-btns"><button data-up="${i}" ${i === 0 ? 'disabled' : ''} aria-label="Mută sus">↑</button><button data-down="${i}" ${i === n - 1 ? 'disabled' : ''} aria-label="Mută jos">↓</button><button data-del="${i}" ${n === 1 ? 'disabled' : ''} aria-label="Șterge">🗑</button></span></li>`;
    }).join('');
  }
  async function onChapClick(e) {
    const t = e.target;
    const mv = (a, b) => { const x = data.chapters[a]; data.chapters[a] = data.chapters[b]; data.chapters[b] = x; if (cur === a) cur = b; else if (cur === b) cur = a; };
    if (t.dataset.up) { mv(+t.dataset.up, +t.dataset.up - 1); dirty = true; await save(); load(cur); renderChapters(); return; }
    if (t.dataset.down) { mv(+t.dataset.down, +t.dataset.down + 1); dirty = true; await save(); load(cur); renderChapters(); return; }
    if (t.dataset.del) {
      const i = +t.dataset.del;
      if (!await hooks.confirm('Ștergi capitolul?', `„${data.chapters[i].t || 'Fără titlu'}” va fi șters, cu tot textul lui.`)) return;
      data.chapters.splice(i, 1);
      if (cur >= data.chapters.length) cur = data.chapters.length - 1;
      dirty = true; load(cur); await save(); renderChapters(); return;
    }
    const li = t.closest('li[data-i]');
    if (li) { await flush(); load(+li.dataset.i); closeChapters(); }
  }
  async function addChapter() {
    await flush();
    data.chapters.splice(cur + 1, 0, { t: 'Capitolul ' + (cur + 2), p: [] });
    load(cur + 1);
    dirty = true; await save();
    closeChapters();
    const ti = q('#wChapTitle'); ti.focus(); ti.select();
  }

  return { init, open, flush, chaptersOpen, closeChapters, current: () => meta, chapterIndex: () => cur };
})();
