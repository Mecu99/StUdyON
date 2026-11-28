'use strict';
/* Transformă fișiere (TXT, PDF, EPUB, DOCX, FB2, HTML) într-o carte cu formatare și o exportă ca EPUB.

   Modelul unei cărți: { chapters: [ { t: 'Titlu capitol', p: [ elemente ] } ] }
   Un element e fie un șir (paragraf simplu), fie un obiect cu formatare:
     {k:'p', x, a}      paragraf; x = HTML sigur generat de noi (<b>,<i>,<u>,<sup>,<sub>,<s>,<code>,<br>), a = 'c' centrat / 'r' dreapta
     {k:'h', l, x}      subtitlu în interiorul capitolului (l = 3..5)
     {k:'q', x}         citat / motto
     {k:'li', x, m, d}  element de listă (m = marcaj „•” sau „3.”, d = nivel)
     {k:'v', x}         vers (poezie)
     {k:'pre', t}       text preformatat / cod
     {k:'tb', r, hd}    tabel: r = rânduri de celule HTML, hd = primul rând e antet
     {k:'sep'}          pauză de scenă (* * *)
     {k:'img', src, w, h, alt}  imagine (src = data URL, micșorată)
   În timpul importului, {h, t} marchează un titlu de capitol. */
const Book = (() => {

  // ---------- 0. Utilitare ----------
  const escT = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const unesc = s => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
  const stripTags = h => unesc(String(h).replace(/<br>/g, ' ').replace(/<[^>]*>/g, ''));
  const clean = s => String(s).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').replace(/\s+/g, ' ').trim();
  const tidy = h => h.replace(/\s+/g, ' ').replace(/\s*<br>\s*/g, '<br>').replace(/^(\s|<br>)+|(\s|<br>)+$/g, '').replace(/<(b|i|u|s|sup|sub|code)>\s*<\/\1>/g, '');
  const SEP_RE = /^(?:[*\-_~#•·=+]\s*){3,}$|^[*•·#]$/;            // „* * *” = pauză de scenă
  const isSep = p => typeof p === 'string' ? SEP_RE.test(p) : !!p && p.k === 'sep';

  function plain(b) {
    if (typeof b === 'string') return b;
    if (!b) return '';
    if (b.k === 'tb') return b.r.map(r => r.map(stripTags).join(' ')).join(' ');
    if (b.k === 'pre') return b.t;
    if (b.k === 'sep' || b.k === 'img') return '';
    if (b.t !== undefined && b.h) return b.t;
    return clean(stripTags(b.x || ''));
  }
  function mapText(b, fn) {      // aplică fn pe tot textul unui element
    if (typeof b === 'string') return fn(b);
    const o = Object.assign({}, b);
    if (o.x) o.x = fn(o.x);
    if (o.t) o.t = fn(o.t);
    if (o.r) o.r = o.r.map(r => r.map(fn));
    return o;
  }
  const fixDiac = s => s.replace(/ş/g, 'ș').replace(/Ş/g, 'Ș').replace(/ţ/g, 'ț').replace(/Ţ/g, 'Ț');

  // HTML pentru un element (în cititor și în EPUB; xml=true → XHTML valid)
  function blockHtml(b, xml, imgMap) {
    const fx = s => xml ? String(s).replace(/<br>/g, '<br/>') : s;
    if (typeof b === 'string') return SEP_RE.test(b) ? `<p class="sep">${escT(b)}</p>` : `<p>${escT(b)}</p>`;
    switch (b.k) {
      case 'p': return `<p${b.a ? ` class="al-${b.a}"` : ''}>${fx(b.x)}</p>`;
      case 'h': { const l = Math.min(5, Math.max(3, b.l || 3)); return `<h${l} class="sub">${fx(b.x)}</h${l}>`; }
      case 'q': return `<blockquote><p>${fx(b.x)}</p></blockquote>`;
      case 'li': return `<p class="li d${Math.min(3, b.d || 0)}"><span class="mk">${escT(b.m || '•')}</span>${fx(b.x)}</p>`;
      case 'v': return `<p class="v">${fx(b.x)}</p>`;
      case 'pre': return `<pre>${escT(b.t)}</pre>`;
      case 'tb': return '<table>' + b.r.map((r, i) => '<tr>' + r.map(c => {
        const t = i === 0 && b.hd ? 'th' : 'td'; return `<${t}>${fx(c)}</${t}>`;
      }).join('') + '</tr>').join('') + '</table>';
      case 'sep': return '<p class="sep">* * *</p>';
      case 'img': {
        if (!b.src) return '';
        const src = xml && imgMap ? imgMap.get(b.src) : b.src;
        const wh = b.w && b.h ? ` width="${b.w}" height="${b.h}"` : '';
        return `<div class="img"><img src="${escT(src)}"${wh} alt="${escT(b.alt || '')}"${xml ? '/' : ''}></div>`;
      }
      default: return '';
    }
  }

  // ---------- 0b. Imagini: micșorare + data URL ----------
  const MIME = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml', bmp: 'image/bmp' };
  const mimeOf = n => MIME[(String(n).split('.').pop() || '').toLowerCase()] || 'image/jpeg';
  const blobToDataUrl = blob => new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.onerror = rej; fr.readAsDataURL(blob); });
  async function imgFromBlob(blob, maxW) {
    maxW = maxW || 1000;
    try {
      const bmp = await createImageBitmap(blob);
      const w0 = bmp.width, h0 = bmp.height;
      if (w0 < 12 || h0 < 12) { bmp.close && bmp.close(); return null; }           // decorațiuni minuscule
      const k = Math.min(1, maxW / w0);
      if (k === 1 && blob.size < 180000 && /png|jpe?g|gif|webp/.test(blob.type)) { bmp.close && bmp.close(); return { src: await blobToDataUrl(blob), w: w0, h: h0 }; }
      const c = document.createElement('canvas');
      c.width = Math.round(w0 * k); c.height = Math.round(h0 * k);
      const g = c.getContext('2d');
      g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
      g.drawImage(bmp, 0, 0, c.width, c.height);
      bmp.close && bmp.close();
      return { src: c.toDataURL('image/jpeg', 0.82), w: c.width, h: c.height };
    } catch (e) {
      if (/svg/.test(blob.type) && blob.size < 300000) return { src: await blobToDataUrl(blob), w: 0, h: 0 };
      return null;
    }
  }
  // înlocuiește {k:'img', ref} cu imaginea propriu-zisă
  async function resolveImages(items, getBlob) {
    const cache = new Map(), out = [];
    for (const b of items) {
      if (!b || b.k !== 'img') { out.push(b); continue; }
      if (b.src) { out.push(b); continue; }
      if (!getBlob || !b.ref) continue;
      if (!cache.has(b.ref)) {
        let r = null;
        try { const blob = await getBlob(b.ref); if (blob) r = await imgFromBlob(blob); } catch (e) { r = null; }
        cache.set(b.ref, r);
      }
      const r = cache.get(b.ref);
      if (r) out.push({ k: 'img', src: r.src, w: r.w, h: r.h, alt: b.alt || '' });
    }
    return out;
  }
  async function thumb(blob) { const r = blob ? await imgFromBlob(blob, 360) : null; return r ? r.src : ''; }
  function dataUrlBlob(u) {
    const m = /^data:([^;,]+)?(;base64)?,(.*)$/s.exec(u || '');
    if (!m) return null;
    if (!m[2]) return new Blob([decodeURIComponent(m[3])], { type: m[1] || 'text/plain' });
    const bin = atob(m[3]), u8 = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
    return new Blob([u8], { type: m[1] || 'application/octet-stream' });
  }

  // ---------- 1. Citirea fișierului (codificarea caracterelor) ----------
  function decode(buf, enc) {
    const u8 = new Uint8Array(buf);
    if (!enc || enc === 'auto') {
      if (u8[0] === 0xEF && u8[1] === 0xBB && u8[2] === 0xBF) enc = 'utf-8';
      else if (u8[0] === 0xFF && u8[1] === 0xFE) enc = 'utf-16le';
      else if (u8[0] === 0xFE && u8[1] === 0xFF) enc = 'utf-16be';
      else {
        try { return { text: new TextDecoder('utf-8', { fatal: true }).decode(u8), enc: 'utf-8' }; }
        catch (e) { enc = 'windows-1250'; } // fișierele românești vechi sunt de obicei Windows-1250
      }
    }
    try { return { text: new TextDecoder(enc).decode(u8), enc }; }
    catch (e) { return { text: new TextDecoder('utf-8').decode(u8), enc: 'utf-8' }; }
  }

  // ---------- 2. TXT: paragrafe + Markdown + tabele aliniate ----------
  const L = 'a-zA-ZăâîșşțţĂÂÎȘŞȚŢéèêëáàäöüçñ';
  const HEAD_WORDS = new RegExp('^(capitolul|capitol|cap\\.|chapter|partea|part|cartea|book|volumul|prolog(?:ul)?|prologue|epilog(?:ul)?|epilogue|introducere|introduction|prefa[țţt][aă]|preface|postfa[țţt][aă]|cuv[âa]nt\\s+[îi]nainte|[îi]ncheiere|anexa)(?![' + L + '])', 'i');
  const BARE = /^(capitolul|capitol|cap\.|chapter|partea|part|cartea|book)\s+([IVXLCDM]+|\d+|[^\s]+)\.?$/i;
  const ROMAN = /^(?=[IVXLCDM])M{0,3}(CM|CD|D?C{0,3})(XC|XL|L?X{0,3})(IX|IV|V?I{0,3})\.?$/;
  const NUM = /^\d{1,4}\.?$/;
  const isCaps = p => p.length >= 3 && p.length <= 45 && /[A-ZĂÂÎȘȚ]/.test(p) && !/[a-zăâîșț]/.test(p) && !/[.,;:!?]$/.test(p) && !NUM.test(p) && !ROMAN.test(p);
  // Liniuța de dialog („— Da”) NU e listă; doar •, *, + și numerotări.
  const LIST_RE = /^([•●▪◦·*+]|\d{1,3}[.)]|[a-z][)])\s+(\S.*)$/;

  function mdInline(s) {
    return escT(s)
      .replace(/\*\*(?=\S)([^*]+?)\*\*/g, '<b>$1</b>')
      .replace(/__(?=\S)([^_]+?)__/g, '<b>$1</b>')
      .replace(/(^|[^\w*])\*(?=\S)([^*]+?)\*(?!\w)/g, '$1<i>$2</i>')
      .replace(/(^|[^\w_])_(?=\S)([^_]+?)_(?!\w)/g, '$1<i>$2</i>')
      .replace(/`([^`]+)`/g, '<code>$1</code>');
  }
  function richItem(s, a) {
    const x = mdInline(s);
    if (x === escT(s) && !a) return s;
    const o = { k: 'p', x };
    if (a) o.a = a;
    return o;
  }
  // un bloc de rânduri consecutive: tabel? listă? (altfel null = paragraf obișnuit)
  function blockSpecial(raw) {
    const t = raw.map(l => l.trim());
    if (t.length >= 2 && t.every(l => /^\|.*\|$/.test(l))) {
      const isRule = l => /^\|[\s:|-]+\|$/.test(l);
      const rows = t.filter(l => !isRule(l)).map(l => l.slice(1, -1).split('|').map(c => mdInline(c.trim())));
      return [{ k: 'tb', r: rows, hd: t.length > 1 && isRule(t[1]) }];
    }
    if (t.length >= 3) {
      const cells = t.map(l => l.split(/\s{3,}|\t+/));
      const n = cells[0].length;
      if (n >= 2 && n <= 8 && cells.every(c => c.length === n)) return [{ k: 'tb', r: cells.map(r => r.map(mdInline)), hd: false }];
    }
    if (LIST_RE.test(t[0]) && t.filter(l => LIST_RE.test(l)).length >= Math.min(2, t.length)) {
      const out = [];
      raw.forEach((l, i) => {
        const m = LIST_RE.exec(t[i]);
        if (m) out.push({ k: 'li', m: /^[*+]$/.test(m[1]) ? '•' : m[1], x: mdInline(m[2]), d: Math.min(3, Math.floor((l.length - l.trimStart().length) / 2)) });
        else if (out.length) out[out.length - 1].x += ' ' + mdInline(t[i]);
      });
      return out;
    }
    return null;
  }

  function paragraphs(text, mode) {
    text = text.replace(/\r\n?/g, '\n').replace(/ /g, ' ').replace(/\t/g, '    ').replace(/\f/g, '\n')
      .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F﻿]/g, '');
    const lines = text.split('\n');
    let nonEmpty = 0, blank = 0, indented = 0;
    for (const l of lines) {
      if (l.trim()) { nonEmpty++; if (/^\s{2,}\S/.test(l)) indented++; } else blank++;
    }
    if (mode === 'auto') {
      if (blank >= nonEmpty * 0.12) mode = 'blank';
      else if (indented >= nonEmpty * 0.1) mode = 'indent';
      else mode = 'line';
    }
    const out = [];
    let cur = [], fence = null;
    const flush = () => {
      if (!cur.length) return;
      const sp = blockSpecial(cur);
      if (sp) out.push(...sp);
      else {
        const joined = cur.map(l => l.trim()).join(' ').replace(/\s+/g, ' ').trim();
        const lead = cur[0].length - cur[0].trimStart().length;
        out.push(cur.length === 1 && lead >= 8 && joined.length < 70 && mode !== 'indent' ? richItem(joined, 'c') : richItem(joined));
      }
      cur = [];
    };
    for (const l of lines) {
      const t = l.trim();
      if (fence) { if (/^```/.test(t)) { out.push({ k: 'pre', t: fence.join('\n') }); fence = null; } else fence.push(l); continue; }
      if (/^```/.test(t)) { flush(); fence = []; continue; }
      const md = /^(#{1,6})\s+(.+?)\s*#*$/.exec(t);
      if (md) { flush(); const lv = md[1].length; out.push(lv <= 2 ? { h: lv, t: clean(md[2].replace(/[*_`]/g, '')) } : { k: 'h', l: lv, x: mdInline(md[2]) }); continue; }
      if (/^>\s?/.test(t)) { flush(); out.push({ k: 'q', x: mdInline(t.replace(/^>\s?/, '')) }); continue; }
      if (mode === 'line') {
        if (!t) { flush(); continue; }
        // în modul „un rând = un paragraf” grupăm doar rândurile de tabel/listă
        const tableLike = /^\|.*\|$/.test(t) || LIST_RE.test(t);
        if (tableLike) { if (cur.length && !(/^\|.*\|$/.test(cur[0].trim()) || LIST_RE.test(cur[0].trim()))) flush(); cur.push(l); continue; }
        flush(); cur.push(l); flush(); continue;
      }
      if (!t) { flush(); continue; }
      if (SEP_RE.test(t) || ((mode === 'indent' || !cur.length) && (BARE.test(t) || ROMAN.test(t)))) { flush(); out.push(t); continue; }
      if (mode === 'indent' && /^\s{2,}\S/.test(l) && !(cur.length && LIST_RE.test(cur[0].trim()))) flush();
      cur.push(l);
    }
    if (fence) out.push({ k: 'pre', t: fence.join('\n') });
    flush();
    // citatele consecutive („> …”) devin un singur citat
    const merged = [];
    for (const it of out) {
      const last = merged[merged.length - 1];
      if (it && it.k === 'q' && last && last.k === 'q') last.x += '<br>' + it.x; else merged.push(it);
    }
    return { items: merged.filter(Boolean), mode };
  }

  // ---------- 3. Capitole ----------
  function makeTest(mode, custom, paras) {
    if (mode === 'none') return { test: () => false, drop: () => false };
    if (mode === 'custom') {
      const c = (custom || '').trim();
      if (!c) return { test: () => false, drop: () => false };
      if (c.startsWith('/') && c.lastIndexOf('/') > 0) {
        const i = c.lastIndexOf('/');
        let re = null;
        try { re = new RegExp(c.slice(1, i), c.slice(i + 1) || 'i'); } catch (e) { re = null; }
        return { test: p => !!re && p.length < 150 && re.test(p), drop: () => false };
      }
      const low = c.toLowerCase();
      return { test: p => p.length < 150 && p.toLowerCase().startsWith(low), drop: () => false };
    }
    const nums = paras.filter(p => NUM.test(p)).length;
    const dropNums = nums > 3 && nums > paras.length / 60;       // prea multe = numere de pagină → le eliminăm
    const caps = paras.filter(isCaps).length;
    const useCaps = caps >= 2 && caps < paras.length / 25;
    const test = p => {
      if (p.length > 80) return false;
      if (HEAD_WORDS.test(p)) return p.split(/\s+/).length <= 12 && !/[,;]$/.test(p);
      if (ROMAN.test(p)) return true;
      if (!dropNums && NUM.test(p)) return true;
      return useCaps && isCaps(p);
    };
    return { test, drop: p => dropNums && NUM.test(p) };
  }

  // elemente → capitole (titlurile {h,t} pornesc capitol; restul trec prin detectarea automată)
  function chaptersFrom(items, opts) {
    const cand = it => typeof it === 'string' || (it && (it.k === 'p' || it.k === 'h'));
    const plains = items.map(plain);
    const { test, drop } = makeTest(opts.chap || 'auto', opts.custom, plains.filter((p, i) => cand(items[i])));
    const chapters = [];
    let cur = { t: '', p: [] };
    const start = (t, lab) => {
      if (!cur.p.length && cur.t) {                                        // două titluri la rând
        // „Capitolul …” după alte titluri (ex. pagina de titlu a cărții) → pagina de titlu rămâne separată
        if (!cur.lab && (BARE.test(t) || /^(capitolul|chapter|partea|part)\s/i.test(t))) { chapters.push(cur); cur = { t, p: [], lab: !!lab }; return; }
        if (cur.lab && !lab) { cur.t = t; cur.lab = false; }               // titlul real înlocuiește eticheta din cuprins
        else if (cur.t !== t) cur.t += (BARE.test(cur.t) || ROMAN.test(cur.t) || NUM.test(cur.t) ? ' — ' : ' · ') + t;   // „CAPITOLUL 1” + „Titlu”
        return;
      }
      if (cur.p.length || cur.t) chapters.push(cur);
      cur = { t, p: [], lab: !!lab };
    };
    for (let i = 0; i < items.length; i++) {
      const it = items[i], p = plains[i];
      if (it && it.h && it.t !== undefined) { start(it.t, it.lab); continue; }
      if (cand(it) && drop(p)) continue;
      if (cand(it) && opts.chap !== 'none' && test(p)) {
        let t = p.replace(/\s+/g, ' ');
        const nx = plains[i + 1];
        // „CAPITOLUL I” urmat de un subtitlu scurt → „CAPITOLUL I — Subtitlu”
        if (nx && cand(items[i + 1]) && (BARE.test(p) || ROMAN.test(p) || NUM.test(p)) && nx.length < 60 && !/[.!?…:;,"”»]$/.test(nx)
            && !test(nx) && !/^[—–-]/.test(nx) && !SEP_RE.test(nx)) { t = t.replace(/\.$/, '') + ' — ' + nx; i++; }
        start(t);
      } else cur.p.push(it);
    }
    if (cur.p.length || cur.t) chapters.push(cur);
    chapters.forEach(c => delete c.lab);
    return chapters;
  }

  function finish(chapters, mode) {
    chapters = chapters.filter(c => c.t || c.p.length);
    if (!chapters.length) chapters.push({ t: '', p: [] });
    let words = 0, chars = 0, count = 0, paras = 0;
    for (const c of chapters) {
      if (c.t) count++;
      paras += c.p.length;
      for (const b of c.p) { const s = plain(b); chars += s.length; if (s) words += s.split(/\s+/).length; }
    }
    return { chapters, stats: { chapters: count, paras, words, chars, mode } };
  }

  function process(text, opts) {
    opts = opts || {};
    if (opts.diac !== false) text = fixDiac(text);
    const { items, mode } = paragraphs(text, opts.para || 'auto');
    return finish(chaptersFrom(items, opts), mode);
  }

  // ---------- 4. HTML / EPUB / FB2 / DOCX → elemente cu formatare ----------
  const ascii = (u8, a, b) => String.fromCharCode.apply(null, Array.from(u8.subarray(a, b)));
  function sniff(u8) {
    if (ascii(u8, 0, 5) === '%PDF-') return 'pdf';
    if (u8[0] === 0x50 && u8[1] === 0x4B && u8[2] === 3 && u8[3] === 4) return 'zip';
    if (u8[0] === 0xD0 && u8[1] === 0xCF && u8[2] === 0x11 && u8[3] === 0xE0) return 'doc';
    if (u8.length > 68 && /BOOKMOBI|TEXtREAd/.test(ascii(u8, 60, 68))) return 'mobi';
    if (ascii(u8, 0, 5) === '{\\rtf') return 'rtf';
    if (u8[0] === 0x1F && u8[1] === 0x8B) return 'gz';
    return 'text';
  }
  function looksBinary(text) {
    const s = text.slice(0, 60000);
    if (!s.length) return false;
    let bad = 0;
    for (let i = 0; i < s.length; i++) {
      const c = s.charCodeAt(i);
      if (c === 0xFFFD || c < 9 || (c > 13 && c < 32) || (c >= 0x80 && c < 0xA0)) bad++;
    }
    return bad / s.length > 0.01;
  }

  async function unzip(buf) {
    const u8 = new Uint8Array(buf), dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
    let e = -1;
    for (let i = u8.length - 22; i >= Math.max(0, u8.length - 65600); i--) if (dv.getUint32(i, true) === 0x06054b50) { e = i; break; }
    if (e < 0) throw new Error('arhiva ZIP e deteriorată');
    const n = dv.getUint16(e + 10, true), dec = new TextDecoder(), files = {}, lower = {};
    let off = dv.getUint32(e + 16, true);
    for (let k = 0; k < n && dv.getUint32(off, true) === 0x02014b50; k++) {
      const nl = dv.getUint16(off + 28, true), xl = dv.getUint16(off + 30, true), cl = dv.getUint16(off + 32, true);
      const name = dec.decode(u8.subarray(off + 46, off + 46 + nl));
      files[name] = { method: dv.getUint16(off + 10, true), csize: dv.getUint32(off + 20, true), lho: dv.getUint32(off + 42, true) };
      lower[name.toLowerCase()] = name;
      off += 46 + nl + xl + cl;
    }
    const find = name => files[name] ? name : lower[String(name).toLowerCase()];
    async function read(name) {
      const f = files[find(name)];
      if (!f) return null;
      const s = f.lho + 30 + dv.getUint16(f.lho + 26, true) + dv.getUint16(f.lho + 28, true);
      const data = u8.subarray(s, s + f.csize);
      if (f.method === 0) return data.slice();
      if (f.method !== 8) throw new Error('compresie ZIP nesuportată');
      if (typeof DecompressionStream === 'undefined') throw new Error('actualizează „Android System WebView” din Magazin Play');
      const out = await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer();
      return new Uint8Array(out);
    }
    return { names: Object.keys(files), has: n2 => !!find(n2), read, text: async n2 => { const d = await read(n2); return d ? decodeXmlBytes(d) : null; } };
  }
  function decodeXmlBytes(u8) {
    const m = /encoding=["']([\w-]+)["']/i.exec(ascii(u8, 0, Math.min(200, u8.length)));
    try { return new TextDecoder(m ? m[1] : 'utf-8').decode(u8); } catch (e) { return new TextDecoder('utf-8').decode(u8); }
  }
  function parseXml(str) {
    let d = new DOMParser().parseFromString(str, 'application/xml');
    if (d.getElementsByTagName('parsererror').length) d = new DOMParser().parseFromString(str, 'text/html');
    return d;
  }
  function resolvePath(base, href) {
    let h = href.split('#')[0];
    try { h = decodeURIComponent(h); } catch (e) { /* las așa */ }
    const out = [];
    for (const p of (base + h).split('/')) { if (p === '..') out.pop(); else if (p && p !== '.') out.push(p); }
    return out.join('/');
  }

  // stiluri din CSS (clase cu bold / italic / centrat / small-caps)
  function parseDecl(d, r) {
    if (/font-weight\s*:\s*(bold|bolder|[6-9]00)/i.test(d)) r.b = true;
    if (/font-style\s*:\s*(italic|oblique)/i.test(d)) r.i = true;
    if (/font-variant\s*:\s*small-caps/i.test(d)) r.sc = true;
    const a = /text-align\s*:\s*(center|right)/i.exec(d);
    if (a) r.a = a[1][0];
    return r;
  }
  function parseCss(text, css) {
    text = String(text || '').replace(/\/\*[\s\S]*?\*\//g, '');
    const re = /([^{}@]+)\{([^}]*)\}/g;
    let m;
    while ((m = re.exec(text))) {
      const decl = parseDecl(m[2], {});
      if (!Object.keys(decl).length) continue;
      for (const sel of m[1].split(',')) {
        const cm = /\.([\w-]+)\s*$/.exec(sel.trim());
        if (cm) css[cm[1]] = Object.assign(css[cm[1]] || {}, decl);
      }
    }
    return css;
  }
  function styleOf(el, css) {
    const r = {};
    if (!el.getAttribute) return r;
    for (const c of (el.getAttribute('class') || '').split(/\s+/)) if (c && css[c]) Object.assign(r, css[c]);
    parseDecl(el.getAttribute('style') || '', r);
    return r;
  }

  const INL = { b: 'b', strong: 'b', i: 'i', em: 'i', cite: 'i', dfn: 'i', var: 'i', emphasis: 'i', u: 'u', ins: 'u', sup: 'sup', sub: 'sub', s: 's', strike: 's', del: 's', strikethrough: 's', code: 'code', kbd: 'code', tt: 'code' };
  const SKIP = new Set(['script', 'style', 'head', 'nav', 'math', 'object', 'audio', 'video', 'binary']);
  const IMGT = new Set(['img', 'svg', 'image']);
  function inlNode(n, css) {
    if (n.nodeType === 3) return escT(n.nodeValue);
    if (n.nodeType !== 1) return '';
    const t = n.localName.toLowerCase();
    if (t === 'br') return '<br>';
    if (SKIP.has(t) || IMGT.has(t)) return '';
    if ((t === 'a' && /noteref/.test(n.getAttribute('epub:type') || '')) || (t === 'a' && n.getAttribute('type') === 'note')) return '<sup>' + escT(clean(n.textContent)) + '</sup>';
    let inner = '';
    for (const c of n.childNodes) inner += inlNode(c, css);
    const st = styleOf(n, css), tag = INL[t];
    if (st.sc) inner = '<span class="sc">' + inner + '</span>';
    if (st.i && tag !== 'i') inner = '<i>' + inner + '</i>';
    if (st.b && tag !== 'b') inner = '<b>' + inner + '</b>';
    return tag ? `<${tag}>${inner}</${tag}>` : inner;
  }
  const inl = (el, css) => { let s = ''; for (const c of el.childNodes) s += inlNode(c, css); return s; };

  const BLOCK_TAGS = new Set(['img', 'svg', 'image', 'p', 'div', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'li', 'ul', 'ol', 'blockquote', 'pre', 'section', 'article', 'table', 'hr', 'dl', 'dt', 'dd', 'figure', 'figcaption', 'header', 'footer', 'aside', 'main', 'center', 'body',
    'poem', 'stanza', 'v', 'epigraph', 'cite', 'title', 'subtitle', 'text-author', 'empty-line']);
  const isBlockEl = n => n.nodeType === 1 && (BLOCK_TAGS.has(n.localName.toLowerCase()) && !(n.localName === 'cite' && n.namespaceURI && /xhtml/.test(n.namespaceURI)));
  const hasBlockChild = el => Array.from(el.children).some(c => isBlockEl(c) || (!SKIP.has(c.localName.toLowerCase()) && c.children.length && hasBlockChild(c)));
  const XLINK = 'http://www.w3.org/1999/xlink';

  let AUTOHEAD = true;
  // un „paragraf” HTML (x) → elemente; <br><br> desparte în mai multe paragrafe
  function pushLeaf(out, x, st, kind) {
    for (let part of x.split(/(?:\s*<br>\s*){2,}/)) {
      part = tidy(part);
      const pt = clean(stripTags(part));
      if (!pt) continue;
      if (st.i) part = '<i>' + part + '</i>';
      if (st.b) part = '<b>' + part + '</b>';
      if (kind) { out.push({ k: kind, x: part }); continue; }
      if (SEP_RE.test(pt)) { out.push({ k: 'sep' }); continue; }
      // paragraf scurt, integral îngroșat → subtitlu
      if (AUTOHEAD && /^<b>(?:(?!<\/b>).)*<\/b>$/.test(part) && pt.length < 100 && !/[.,;:]$/.test(pt)) { out.push({ k: 'h', l: 4, x: part.slice(3, -4) }); continue; }
      const a = st.a === 'c' || st.a === 'r' ? st.a : null;
      if (!/[<&]/.test(part) && !a) out.push(pt);
      else { const o = { k: 'p', x: part }; if (a) o.a = a; out.push(o); }
    }
  }

  function htmlBlocks(root, out, css, ctx) {
    ctx = ctx || { d: 0 };
    let run = [];
    const flushRun = () => {
      if (!run.length) return;
      const x = run.map(n => inlNode(n, css)).join('');
      run = [];
      pushLeaf(out, x, {}, ctx.kind);
    };
    for (const n of Array.from(root.childNodes)) {
      if (n.nodeType === 3) { run.push(n); continue; }
      if (n.nodeType !== 1) continue;
      const tag = n.localName.toLowerCase();
      if (SKIP.has(tag)) continue;
      if (!isBlockEl(n) && !hasBlockChild(n)) { run.push(n); continue; }
      flushRun();
      handleBlock(n, tag, out, css, ctx);
    }
    flushRun();
    return out;
  }
  function handleBlock(el, tag, out, css, ctx) {
    if (IMGT.has(tag)) {
      let src = tag === 'img' ? el.getAttribute('src') : null;
      if (tag !== 'img') {
        const im = tag === 'image' ? el : el.getElementsByTagName('image')[0];
        if (im) src = im.getAttributeNS(XLINK, 'href') || im.getAttribute('xlink:href') || im.getAttribute('l:href') || im.getAttribute('href');
      }
      if (!src) return;
      const alt = el.getAttribute('alt') || '';
      if (/^data:/.test(src)) out.push({ k: 'img', ref: src, alt });
      else if (src.startsWith('#')) out.push({ k: 'img', ref: src, alt });
      else out.push({ k: 'img', ref: resolvePath(ctx.base || '', src), alt });
      return;
    }
    const st = styleOf(el, css);
    if (/^h[1-6]$/.test(tag)) {
      const t = clean(stripTags(inl(el, css)));
      if (t) out.push(t.length < 150 ? { h: +tag[1], t } : t);
      return;
    }
    if (tag === 'hr' || tag === 'empty-line') { if (tag === 'hr') out.push({ k: 'sep' }); return; }
    if (tag === 'pre') { const t = el.textContent.replace(/\s+$/, ''); if (t.trim()) out.push({ k: 'pre', t }); return; }
    if (tag === 'table') {
      const rows = [];
      let hd = false;
      for (const tr of Array.from(el.getElementsByTagName('tr'))) {
        const cells = Array.from(tr.children).filter(c => /^(td|th)$/i.test(c.localName));
        if (cells.some(c => c.localName.toLowerCase() === 'th') && !rows.length) hd = true;
        const r = cells.map(c => tidy(inl(c, css)));
        if (r.some(c => c)) rows.push(r);
      }
      if (rows.length) out.push({ k: 'tb', r: rows, hd });
      return;
    }
    if (tag === 'ul' || tag === 'ol') {
      let n = parseInt(el.getAttribute('start') || '1', 10) || 1;
      for (const li of Array.from(el.children)) {
        if (li.localName.toLowerCase() !== 'li') continue;
        const clone = li.cloneNode(true);
        Array.from(clone.querySelectorAll ? clone.querySelectorAll('ul,ol') : []).forEach(x => x.parentNode.removeChild(x));
        const x = tidy(inl(clone, css).replace(/<br>/g, ' '));
        if (clean(stripTags(x))) out.push({ k: 'li', x, m: tag === 'ol' ? n + '.' : '•', d: ctx.d || 0 });
        n++;
        for (const sub of Array.from(li.children)) {
          const st2 = sub.localName.toLowerCase();
          if (st2 === 'ul' || st2 === 'ol') handleBlock(sub, st2, out, css, Object.assign({}, ctx, { d: (ctx.d || 0) + 1 }));
        }
      }
      return;
    }
    if (tag === 'blockquote' || tag === 'epigraph' || tag === 'cite') { htmlBlocks(el, out, css, Object.assign({}, ctx, { kind: 'q' })); return; }
    if (tag === 'poem' || tag === 'stanza') {
      htmlBlocks(el, out, css, Object.assign({}, ctx, { kind: 'v' }));
      if (tag === 'stanza') out.push({ k: 'v', x: '&nbsp;' });
      return;
    }
    if (tag === 'v') { pushLeaf(out, inl(el, css), {}, 'v'); return; }
    if (tag === 'title') { const t = clean(Array.from(el.childNodes).map(c => c.textContent).join(' ')); if (t) out.push({ h: 2, t }); return; }
    if (tag === 'subtitle') { const x = tidy(inl(el, css)); if (x) out.push({ k: 'h', l: 4, x }); return; }
    if (tag === 'text-author') { const x = tidy(inl(el, css)); if (x) out.push({ k: 'p', x: '<i>' + x + '</i>', a: 'r' }); return; }
    if (hasBlockChild(el)) { htmlBlocks(el, out, css, st.a ? Object.assign({}, ctx) : ctx); return; }
    if (ctx.kind) { pushLeaf(out, inl(el, css), st, ctx.kind); return; }
    pushLeaf(out, inl(el, css), tag === 'center' ? Object.assign({ a: 'c' }, st) : st);
  }

  // titlurile: nivelul de capitol = cel mai mare nivel folosit de cel puțin 2 ori
  function chapterLevel(docs) {
    const cnt = {};
    for (const d of docs) for (const b of d.blocks) if (b && b.h && b.t !== undefined) cnt[b.h] = (cnt[b.h] || 0) + 1;
    const lv = Object.keys(cnt).map(Number).sort((a, b) => a - b);
    return lv.find(l => cnt[l] >= 2) || lv[0] || 1;
  }
  function assemble(docs) {
    const lvl = chapterLevel(docs);
    const items = [];
    for (const d of docs) {
      const blocks = d.blocks.filter(Boolean);
      if (!blocks.length) continue;
      const f = blocks[0];
      if (d.label && !(f.h && f.t !== undefined && f.h <= lvl)) items.push({ h: lvl, t: d.label, lab: true });
      for (const b of blocks) {
        if (b.h && b.t !== undefined && b.h > lvl) items.push({ k: 'h', l: Math.min(5, 3 + b.h - lvl - 1), x: escT(b.t) });
        else items.push(b);
      }
    }
    return items;
  }

  async function fromEpub(z) {
    const cont = await z.text('META-INF/container.xml');
    const m = cont && /full-path=["']([^"']+)["']/.exec(cont);
    if (!m) throw new Error('EPUB fără container.xml');
    const opfPath = m[1], base = opfPath.includes('/') ? opfPath.slice(0, opfPath.lastIndexOf('/') + 1) : '';
    const opf = parseXml(await z.text(opfPath));
    const DC = 'http://purl.org/dc/elements/1.1/';
    const dc = n => { const e = opf.getElementsByTagNameNS(DC, n)[0]; return e ? clean(e.textContent) : ''; };
    const manifest = {}, css = {};
    let ncxHref = null, navHref = null;
    for (const it of Array.from(opf.getElementsByTagName('item'))) {
      const href = resolvePath(base, it.getAttribute('href') || ''), mt = it.getAttribute('media-type') || '';
      manifest[it.getAttribute('id')] = { href, mt };
      if (mt === 'application/x-dtbncx+xml') ncxHref = href;
      if (/(^|\s)nav(\s|$)/.test(it.getAttribute('properties') || '')) navHref = href;
      if (mt === 'text/css') { try { parseCss(await z.text(href), css); } catch (e) { /* CSS opțional */ } }
    }
    const labels = {};
    try {
      if (ncxHref) {
        const ncx = parseXml(await z.text(ncxHref)), nb = ncxHref.includes('/') ? ncxHref.slice(0, ncxHref.lastIndexOf('/') + 1) : '';
        for (const np of Array.from(ncx.getElementsByTagName('navPoint'))) {
          const c = np.getElementsByTagName('content')[0], t = np.getElementsByTagName('text')[0];
          if (c && t) { const f = resolvePath(nb, c.getAttribute('src') || ''); if (!labels[f]) labels[f] = clean(t.textContent); }
        }
      } else if (navHref) {
        const nav = parseXml(await z.text(navHref)), nb = navHref.includes('/') ? navHref.slice(0, navHref.lastIndexOf('/') + 1) : '';
        for (const a of Array.from(nav.getElementsByTagName('a'))) {
          const f = resolvePath(nb, a.getAttribute('href') || ''); if (!labels[f]) labels[f] = clean(a.textContent);
        }
      }
    } catch (e) { /* cuprinsul e opțional */ }
    const docs = [];
    for (const ir of Array.from(opf.getElementsByTagName('itemref'))) {
      const it = manifest[ir.getAttribute('idref')];
      if (!it || !/html|xml/.test(it.mt) || it.href === navHref) continue;
      const html = await z.text(it.href);
      if (!html) continue;
      const d = parseXml(html);
      for (const s of Array.from(d.getElementsByTagName('style'))) parseCss(s.textContent, css);
      const body = d.getElementsByTagName('body')[0] || d.documentElement;
      const db = it.href.includes('/') ? it.href.slice(0, it.href.lastIndexOf('/') + 1) : '';
      docs.push({ label: labels[it.href] || '', blocks: htmlBlocks(body, [], css, { d: 0, base: db }) });
    }
    // coperta: item cu properties="cover-image" sau <meta name="cover" content="id">
    let coverHref = null;
    for (const it of Array.from(opf.getElementsByTagName('item'))) if (/cover-image/.test(it.getAttribute('properties') || '')) coverHref = resolvePath(base, it.getAttribute('href'));
    if (!coverHref) for (const mt of Array.from(opf.getElementsByTagName('meta'))) if (mt.getAttribute('name') === 'cover' && manifest[mt.getAttribute('content')]) coverHref = manifest[mt.getAttribute('content')].href;
    const getImage = async ref => {
      if (/^data:/.test(ref)) return dataUrlBlob(ref);
      const u8b = await z.read(ref);
      return u8b ? new Blob([u8b], { type: mimeOf(ref) }) : null;
    };
    let cover = '';
    try { if (coverHref) cover = await thumb(await getImage(coverHref)); } catch (e) { /* fără copertă */ }
    return { items: assemble(docs), title: dc('title'), author: dc('creator'), subject: Array.from(opf.getElementsByTagNameNS(DC, 'subject')).map(e => e.textContent).join(', '), format: 'EPUB', getImage, cover };
  }

  async function fromDocx(z) {
    const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
    const doc = parseXml(await z.text('word/document.xml'));
    const val = (el, n) => { const e = el && el.getElementsByTagNameNS(W, n)[0]; if (!e) return null; const v = e.getAttributeNS(W, 'val') || e.getAttribute('w:val'); return v === null ? '' : v; };
    const on = v => v !== null && v !== 'false' && v !== '0' && v !== 'none';
    // stilurile documentului (ex. „Citat”, „Titlu 2”) → bold/italic/aliniere
    const styles = {};
    try {
      const sd = parseXml(await z.text('word/styles.xml') || '<x/>');
      for (const s of Array.from(sd.getElementsByTagNameNS(W, 'style'))) {
        const id = s.getAttributeNS(W, 'styleId') || s.getAttribute('w:styleId'), rpr = s.getElementsByTagNameNS(W, 'rPr')[0], ppr = s.getElementsByTagNameNS(W, 'pPr')[0];
        const nm = val(s, 'name') || '';
        styles[id] = { b: rpr && on(val(rpr, 'b')), i: rpr && on(val(rpr, 'i')), jc: ppr && val(ppr, 'jc'), name: nm, lvl: ppr && val(ppr, 'outlineLvl') };
      }
    } catch (e) { /* opțional */ }
    const runs = p => {
      let s = '';
      for (const r of Array.from(p.childNodes)) {
        if (r.nodeType !== 1) continue;
        if (r.localName === 'hyperlink' || r.localName === 'ins' || r.localName === 'smartTag' || r.localName === 'sdtContent' || r.localName === 'sdt') { s += runs(r); continue; }
        if (r.localName !== 'r') continue;
        const pr = r.getElementsByTagNameNS(W, 'rPr')[0];
        let t = '';
        for (const e of Array.from(r.childNodes)) {
          if (e.nodeType !== 1) continue;
          if (e.localName === 't') t += escT(e.textContent);
          else if (e.localName === 'tab') t += ' ';
          else if (e.localName === 'br' || e.localName === 'cr') t += '<br>';
        }
        if (!t) continue;
        if (pr) {
          const va = val(pr, 'vertAlign');
          if (va === 'superscript') t = '<sup>' + t + '</sup>'; else if (va === 'subscript') t = '<sub>' + t + '</sub>';
          if (on(val(pr, 'strike'))) t = '<s>' + t + '</s>';
          if (val(pr, 'u') !== null && on(val(pr, 'u'))) t = '<u>' + t + '</u>';
          if (on(val(pr, 'i'))) t = '<i>' + t + '</i>';
          if (on(val(pr, 'b'))) t = '<b>' + t + '</b>';
        }
        s += t;
      }
      return s.replace(/<\/(b|i|u)><\1>/g, '');
    };
    const items = [];
    const rels = {};
    try {
      const rd = parseXml(await z.text('word/_rels/document.xml.rels') || '<x/>');
      for (const r of Array.from(rd.getElementsByTagName('Relationship'))) rels[r.getAttribute('Id')] = resolvePath('word/', r.getAttribute('Target') || '');
    } catch (e) { /* fără imagini */ }
    const A = 'http://schemas.openxmlformats.org/drawingml/2006/main', RNS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
    const pics = p => Array.from(p.getElementsByTagNameNS(A, 'blip')).map(bl => rels[bl.getAttributeNS(RNS, 'embed') || bl.getAttribute('r:embed')]).filter(Boolean);
    const para = p => {
      for (const ref of pics(p)) items.push({ k: 'img', ref });
      const ppr = p.getElementsByTagNameNS(W, 'pPr')[0];
      const sid = val(ppr, 'pStyle') || '', sty = styles[sid] || {};
      const name = (sty.name || sid).toLowerCase();
      let x = tidy(runs(p));
      const pt = clean(stripTags(x));
      if (!pt) return;
      if (sty.b) x = '<b>' + x + '</b>';
      if (sty.i) x = '<i>' + x + '</i>';
      const hm = /^(heading|titlu|berschrift|titre|überschrift)\s*([1-6])$/i.exec(name.replace(/\s+/g, ' ')) || /^(heading|titlu)([1-6])$/i.exec(sid);
      const lvl = hm ? +hm[2] : (sty.lvl !== null && sty.lvl !== undefined && sty.lvl !== '' ? +sty.lvl + 1 : (/^title$|^titlu$/.test(name) ? 1 : 0));
      if (lvl) { items.push({ h: lvl, t: pt }); return; }
      if (/subtitle|subtitlu/.test(name)) { items.push({ k: 'h', l: 4, x }); return; }
      if (/quote|citat/.test(name)) { items.push({ k: 'q', x }); return; }
      const num = ppr && ppr.getElementsByTagNameNS(W, 'numPr')[0];
      if (num || /list/.test(name)) { items.push({ k: 'li', x, m: '•', d: Math.min(3, parseInt(val(num, 'ilvl') || '0', 10) || 0) }); return; }
      const jc = val(ppr, 'jc') || sty.jc;
      const a = jc === 'center' ? 'c' : (jc === 'right' || jc === 'end') ? 'r' : null;
      pushLeaf(items, x, a ? { a } : {});
    };
    const body = doc.getElementsByTagNameNS(W, 'body')[0];
    const walk = el => {
      for (const c of Array.from(el.children)) {
        if (c.localName === 'p') para(c);
        else if (c.localName === 'tbl') {
          const rows = [];
          for (const tr of Array.from(c.children).filter(e => e.localName === 'tr')) {
            const r = Array.from(tr.children).filter(e => e.localName === 'tc').map(tc =>
              Array.from(tc.getElementsByTagNameNS(W, 'p')).map(p => tidy(runs(p))).filter(Boolean).join('<br>'));
            if (r.some(Boolean)) rows.push(r);
          }
          if (rows.length) items.push({ k: 'tb', r: rows, hd: rows.length > 1 && rows[0].every(cell => /^<b>/.test(cell)) });
        } else if (c.localName === 'sdt' || c.localName === 'sdtContent') walk(c);
      }
    };
    if (body) walk(body);
    let title = '', author = '';
    try {
      const core = parseXml(await z.text('docProps/core.xml') || '<x/>');
      const g = n => { const e = core.getElementsByTagNameNS(DC_NS, n)[0]; return e ? clean(e.textContent) : ''; };
      title = g('title'); author = g('creator');
    } catch (e) { /* opțional */ }
    const getImage = async ref => { const u8b = await z.read(ref); return u8b ? new Blob([u8b], { type: mimeOf(ref) }) : null; };
    return { items: assemble([{ label: '', blocks: items }]), title, author, format: 'DOCX', getImage };
  }
  const DC_NS = 'http://purl.org/dc/elements/1.1/';

  async function fromFb2(text) {
    const d = parseXml(text);
    const first = (root, n) => root.getElementsByTagName(n)[0];
    const ti = first(d, 'title-info') || d;
    const bt = first(ti, 'book-title'), au = first(ti, 'author');
    const author = au ? clean(['first-name', 'middle-name', 'last-name'].map(n => (first(au, n) || { textContent: '' }).textContent).join(' ')) : '';
    const bodies = Array.from(d.getElementsByTagName('body')).filter(b => !/notes|comments/i.test(b.getAttribute('name') || ''));
    const blocks = [];
    for (const b of bodies) htmlBlocks(b, blocks, {});
    const bins = {};
    for (const bn of Array.from(d.getElementsByTagName('binary'))) bins['#' + bn.getAttribute('id')] = 'data:' + (bn.getAttribute('content-type') || 'image/jpeg') + ';base64,' + bn.textContent.replace(/\s+/g, '');
    const getImage = async ref => dataUrlBlob(/^data:/.test(ref) ? ref : bins[ref]);
    let cover = '';
    try {
      const cp = first(ti, 'coverpage'), im = cp && first(cp, 'image');
      const href = im && (im.getAttributeNS(XLINK, 'href') || im.getAttribute('l:href') || im.getAttribute('xlink:href'));
      if (href) cover = await thumb(await getImage(href));
    } catch (e) { /* fără copertă */ }
    return { items: assemble([{ label: '', blocks }]), title: bt ? clean(bt.textContent) : '', author, format: 'FB2', getImage, cover };
  }

  function fromHtml(text) {
    const d = new DOMParser().parseFromString(text, 'text/html');
    const css = {};
    for (const s of Array.from(d.querySelectorAll('style'))) parseCss(s.textContent, css);
    const t = d.querySelector('title');
    return { items: assemble([{ label: '', blocks: htmlBlocks(d.body || d.documentElement, [], css) }]), title: t ? clean(t.textContent) : '', author: '', format: 'HTML', getImage: async ref => /^data:/.test(ref) ? dataUrlBlob(ref) : null };
  }

  const UNSUPPORTED = {
    doc: 'Este un document Word vechi (.doc). Deschide-l în Word/Google Docs și salvează-l ca .docx sau .txt.',
    mobi: 'Este o carte Kindle (MOBI/AZW). Convertește-o în EPUB (ex. cu Calibre) și importă-o din nou.',
    rtf: 'Este un fișier RTF. Salvează-l ca .docx sau .txt și importă-l din nou.',
    gz: 'Este o arhivă comprimată. Dezarhiveaz-o întâi.',
  };

  // elemente deja extrase (ex. scanare) → carte
  function fromItems(items, opts) {
    opts = opts || {};
    if (opts.diac !== false) items = items.map(b => b && b.k === 'img' ? b : mapText(b, fixDiac));
    return Object.assign(finish(chaptersFrom(items, opts), 'scan'), { enc: '—', format: 'Scanare', title: '', author: '', cover: '' });
  }

  // Punctul de intrare: orice fișier → { chapters, stats, enc, format, title, author }
  async function load(name, buf, opts) {
    opts = opts || {};
    const u8 = new Uint8Array(buf);
    const kind = sniff(u8);
    if (UNSUPPORTED[kind]) throw new Error(UNSUPPORTED[kind]);
    let res = null, enc = '—';
    if (kind === 'pdf') {
      const r = await PdfImport.extract(buf, opts.onProgress);
      res = { items: r.items, title: r.title, author: r.author, format: 'PDF', cover: r.cover || '', coverLike: !!r.coverLike };
    } else if (kind === 'zip') {
      const z = await unzip(buf);
      if (z.has('META-INF/container.xml')) res = await fromEpub(z);
      else if (z.has('word/document.xml')) res = await fromDocx(z);
      else {
        const inner = z.names.find(n => /\.(fb2|txt|html?|md)$/i.test(n));
        if (!inner) throw new Error('Arhivă ZIP necunoscută (nu e EPUB/DOCX și nu conține .txt/.fb2).');
        return load(inner, (await z.read(inner)).buffer, opts);
      }
    } else {
      const d = decode(buf, opts.enc);
      enc = d.enc;
      if (looksBinary(d.text)) throw new Error('Fișierul nu este text (pare binar sau într-un format necunoscut). Folosește .txt, .pdf, .epub, .docx, .fb2 sau .html.');
      const head = d.text.slice(0, 2000);
      if (/^\{"olscan":1/.test(head)) {                  // pagini scanate salvate (pentru reprocesare / pagini noi)
        const o = JSON.parse(d.text);
        return fromItems(PdfImport.fromOcr(o.pages), opts);
      }
      if (/<FictionBook/i.test(head)) res = await fromFb2(d.text.replace(/^﻿/, ''));
      else if (/\.(x?html?)$/i.test(name) || /^\s*(<!doctype html|<html)/i.test(head)) res = fromHtml(d.text);
      else return Object.assign(process(d.text, opts), { enc, format: 'TXT', title: '', author: '' });
    }
    let items = await resolveImages(res.items, res.getImage);
    if (opts.diac !== false) items = items.map(b => b && b.k === 'img' ? b : mapText(b, fixDiac));
    // titlurile din fișier au prioritate; dacă lipsesc, încercăm detectarea automată pe text
    const hasHeads = items.filter(b => b && b.h && b.t !== undefined).length >= 2;
    const o = hasHeads && opts.chap !== 'custom' ? Object.assign({}, opts, { chap: 'none' }) : opts;
    const fx = t => opts.diac !== false ? fixDiac(t || '') : (t || '');
    return Object.assign(finish(chaptersFrom(items, o), 'struct'), { enc, format: res.format, title: fx(res.title), author: fx(res.author), subject: res.subject || '', cover: res.cover || '', coverLike: res.format === 'PDF' ? !!res.coverLike : !!res.cover });
  }


  // ---------- 5b. Conținut venit din afară (prieteni, backup): îl trecem prin filtrul nostru ----------
  // Nimic din fișier nu ajunge ca HTML „brut” în aplicație: refacem formatarea doar din etichete permise.
  const SAFE_IMG = /^data:image\/(png|jpe?g|gif|webp|bmp|svg\+xml);base64,[A-Za-z0-9+/=]+$/;
  const SAFE_COLOR = /^#[0-9a-fA-F]{3,8}$/;
  const num = (v, lo, hi, d) => { v = Number(v); return Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : d; };
  const str = (v, n) => String(v == null ? '' : v).slice(0, n || 500);
  function cleanHtml(h) {
    const d = new DOMParser().parseFromString('<!doctype html><body>' + String(h == null ? '' : h), 'text/html');
    return tidy(inl(d.body, {}));
  }
  function cleanItem(b) {
    if (typeof b === 'string') return b;
    if (!b || typeof b !== 'object') return null;
    switch (b.k) {
      case 'p': { const o = { k: 'p', x: cleanHtml(b.x) }; if (b.a === 'c' || b.a === 'r') o.a = b.a; return o; }
      case 'h': return { k: 'h', l: Math.round(num(b.l, 3, 5, 3)), x: cleanHtml(b.x) };
      case 'q': case 'v': return { k: b.k, x: cleanHtml(b.x) };
      case 'li': return { k: 'li', x: cleanHtml(b.x), m: str(b.m || '•', 6), d: Math.round(num(b.d, 0, 3, 0)) };
      case 'pre': return { k: 'pre', t: str(b.t, 200000) };
      case 'tb': return Array.isArray(b.r) ? { k: 'tb', r: b.r.slice(0, 1000).map(r => (Array.isArray(r) ? r : []).slice(0, 40).map(cleanHtml)), hd: !!b.hd } : null;
      case 'sep': return { k: 'sep' };
      case 'img': return SAFE_IMG.test(String(b.src || '')) ? { k: 'img', src: b.src, w: Math.round(num(b.w, 0, 20000, 0)), h: Math.round(num(b.h, 0, 20000, 0)), alt: str(b.alt, 200) } : null;
      default: return null;
    }
  }
  function cleanChapters(chs) {
    return (Array.isArray(chs) ? chs : []).slice(0, 5000).map(c => ({ t: str(c && c.t, 300), p: (Array.isArray(c && c.p) ? c.p : []).map(cleanItem).filter(x => x != null) }));
  }
  const safeColor = (c, d) => SAFE_COLOR.test(String(c || '')) ? c : (d || '#7a4b2a');
  function cleanMeta(m) {
    m = m && typeof m === 'object' ? m : {};
    const o = {
      id: /^[\w-]{1,64}$/.test(String(m.id || '')) ? m.id : '',
      title: str(m.title, 300) || 'Carte fără titlu', author: str(m.author, 200), genre: str(m.genre, 80), fmt: str(m.fmt, 40),
      color: safeColor(m.color), cover: SAFE_IMG.test(String(m.cover || '')) ? m.cover : '',
      nch: Math.round(num(m.nch, 0, 1e5, 1)), words: Math.round(num(m.words, 0, 1e9, 0)), chars: Math.round(num(m.chars, 0, 1e10, 0)),
      pct: num(m.pct, 0, 100, 0), added: num(m.added, 0, 1e14, Date.now()), lastRead: num(m.lastRead, 0, 1e14, 0), writer: !!m.writer,
    };
    if (m.from) o.from = str(m.from, 60);
    if (m.lang === 'ro' || m.lang === 'en') o.lang = m.lang;
    if (m.chap) o.chap = str(m.chap, 300);
    if (m.spineColor && SAFE_COLOR.test(m.spineColor)) o.spineColor = m.spineColor;
    if (SAFE_IMG.test(String(m.coverSrc || ''))) o.coverSrc = m.coverSrc;
    const p = m.pos || {};
    o.pos = typeof p.pct === 'number' ? { pct: num(p.pct, 0, 1, 0) } : { s: Math.round(num(p.s, 0, 1e6, 0)), f: num(p.f, 0, 1, 0) };
    if (Array.isArray(m.marks)) o.marks = m.marks.slice(0, 500).map(k => ({ ci: Math.round(num(k.ci, 0, 1e5, 0)), ii: Math.round(num(k.ii, 0, 1e7, 0)), pct: num(k.pct, 0, 100, 0), label: str(k.label, 200), snip: str(k.snip, 200), t: num(k.t, 0, 1e14, 0) }));
    if (m.src && typeof m.src === 'object') o.src = { name: str(m.src.name, 200), opts: m.src.opts && typeof m.src.opts === 'object' ? { enc: str(m.src.opts.enc, 20), para: str(m.src.opts.para, 10), chap: str(m.src.opts.chap, 10), custom: str(m.src.opts.custom, 100), diac: m.src.opts.diac !== false } : undefined };
    return o;
  }

  // ---------- 6. Modul scriitor: elemente ↔ HTML editabil ----------
  function editorHtml(items) {
    let out = '', list = null;
    const close = () => { if (list) { out += `</${list}>`; list = null; } };
    for (const b of items || []) {
      if (b && b.k === 'li') {
        const tag = /^\d/.test(b.m || '') ? 'ol' : 'ul';
        if (list !== tag) { close(); out += `<${tag}>`; list = tag; }
        out += `<li>${b.x}</li>`;
        continue;
      }
      close();
      if (typeof b === 'string') { out += SEP_RE.test(b) ? '<hr>' : `<p>${escT(b)}</p>`; continue; }
      switch (b.k) {
        case 'p': out += `<p${b.a === 'c' ? ' style="text-align:center"' : b.a === 'r' ? ' style="text-align:right"' : ''}>${b.x}</p>`; break;
        case 'h': out += `<h3>${b.x}</h3>`; break;
        case 'q': out += `<blockquote>${b.x}</blockquote>`; break;
        case 'v': out += `<p>${b.x}</p>`; break;
        case 'pre': out += `<pre>${escT(b.t)}</pre>`; break;
        case 'sep': out += '<hr>'; break;
        case 'img': out += b.src ? `<p><img src="${escT(b.src)}"${b.w ? ` width="${b.w}" height="${b.h}"` : ''}></p>` : ''; break;
        case 'tb': out += blockHtml(b); break;
        default: break;
      }
    }
    close();
    return out || '<p><br></p>';
  }
  const imgCache = new Map();
  async function editorToItems(html) {
    const d = new DOMParser().parseFromString('<!doctype html><body>' + html + '</body>', 'text/html');
    AUTOHEAD = false;
    let items;
    try { items = htmlBlocks(d.body, [], {}, { d: 0 }); } finally { AUTOHEAD = true; }
    // în editor capitolele sunt explicite: orice titlu din text = subtitlu
    items = items.map(b => b && b.h && b.t !== undefined ? { k: 'h', l: 3, x: escT(b.t) } : b);
    const out = [];
    for (const b of items) {
      if (!b || b.k !== 'img') { out.push(b); continue; }
      if (!imgCache.has(b.ref)) {
        const bl = /^data:/.test(b.ref) ? dataUrlBlob(b.ref) : null;
        imgCache.set(b.ref, bl ? await imgFromBlob(bl) : null);
      }
      const r = imgCache.get(b.ref);
      if (r) { imgCache.set(r.src, r); out.push({ k: 'img', src: r.src, w: r.w, h: r.h, alt: b.alt || '' }); }
    }
    return out;
  }
  async function imageFile(file) { const r = await imgFromBlob(file, 1000); if (r) imgCache.set(r.src, r); return r; }

  // ---------- 5. EPUB (o arhivă ZIP cu fișiere XHTML) ----------
  const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  function crc32(u8) { let c = 0xFFFFFFFF; for (let i = 0; i < u8.length; i++) c = CRC[(c ^ u8[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }

  function zip(files) { // fără compresie („store”) – suficient și obligatoriu pentru „mimetype”
    const enc = new TextEncoder(), parts = [], central = [];
    let offset = 0;
    for (const f of files) {
      const name = enc.encode(f.name), crc = crc32(f.data), size = f.data.length;
      const lh = new DataView(new ArrayBuffer(30));
      lh.setUint32(0, 0x04034b50, true); lh.setUint16(4, 20, true); lh.setUint16(6, 0x0800, true);
      lh.setUint16(8, 0, true); lh.setUint16(10, 0, true); lh.setUint16(12, 0x21, true);
      lh.setUint32(14, crc, true); lh.setUint32(18, size, true); lh.setUint32(22, size, true);
      lh.setUint16(26, name.length, true); lh.setUint16(28, 0, true);
      parts.push(new Uint8Array(lh.buffer), name, f.data);
      const ch = new DataView(new ArrayBuffer(46));
      ch.setUint32(0, 0x02014b50, true); ch.setUint16(4, 20, true); ch.setUint16(6, 20, true); ch.setUint16(8, 0x0800, true);
      ch.setUint16(10, 0, true); ch.setUint16(12, 0, true); ch.setUint16(14, 0x21, true);
      ch.setUint32(16, crc, true); ch.setUint32(20, size, true); ch.setUint32(24, size, true);
      ch.setUint16(28, name.length, true); ch.setUint32(42, offset, true);
      central.push(new Uint8Array(ch.buffer), name);
      offset += 30 + name.length + size;
    }
    const cdSize = central.reduce((a, b) => a + b.length, 0);
    const end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true);
    end.setUint32(12, cdSize, true); end.setUint32(16, offset, true);
    return new Blob([...parts, ...central, new Uint8Array(end.buffer)], { type: 'application/epub+zip' });
  }

  const x = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const xhtml = (title, body) => `<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE html>\n<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="ro" lang="ro">\n<head><meta charset="UTF-8"/><title>${x(title)}</title><link rel="stylesheet" type="text/css" href="style.css"/></head>\n<body>\n${body}\n</body>\n</html>`;
  const chapTitle = (c, i) => c.t || (i === 0 ? 'Început' : 'Capitolul ' + (i + 1));
  const EPUB_CSS = 'body{font-family:serif;line-height:1.5;margin:0 4%}p{text-indent:1.2em;margin:0 0 .3em;text-align:justify}' +
    'h2{text-align:center;margin:2em 0 1.2em;page-break-before:always}h3,h4,h5{margin:1em 0 .5em;page-break-after:avoid}' +
    'h2+p,h3+p,h4+p,h5+p,.sep+p{text-indent:0}.sep{text-align:center;text-indent:0;margin:1em 0}.al-c{text-align:center;text-indent:0}.al-r{text-align:right;text-indent:0}' +
    'blockquote{margin:.6em 1.5em;font-style:italic}blockquote p{text-indent:0}.li{text-indent:0;padding-left:1.4em}.li .mk{display:inline-block;width:1.4em;margin-left:-1.4em}' +
    '.d1{padding-left:2.8em}.d2{padding-left:4.2em}.d3{padding-left:5.6em}.v{text-indent:0;text-align:left;margin:0 0 0 1.5em}pre{white-space:pre-wrap;font-size:.85em}' +
    'table{border-collapse:collapse;width:100%;font-size:.9em;margin:.6em 0}td,th{border:1px solid #999;padding:.2em .4em;vertical-align:top}th{background:#eee}.sc{font-variant:small-caps}' +
    '.cover{text-align:center;margin:0;padding:0}.cover img{max-width:100%;max-height:100vh}.img{text-align:center;margin:.8em 0;text-indent:0}.img img{max-width:100%;height:auto}';

  async function epub(meta, data, coverBlob) {
    const enc = new TextEncoder(), files = [];
    const add = (name, v) => files.push({ name, data: typeof v === 'string' ? enc.encode(v) : v });
    const id = 'urn:uuid:' + (meta.uuid || meta.id);
    add('mimetype', 'application/epub+zip');
    add('META-INF/container.xml', '<?xml version="1.0" encoding="UTF-8"?>\n<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>');
    add('OEBPS/style.css', EPUB_CSS);
    const items = [], spine = [], nav = [], ncx = [];
    if (coverBlob) {
      const ext = /jpe?g/.test(coverBlob.type) ? 'jpg' : 'png';
      add('OEBPS/cover.' + ext, new Uint8Array(await coverBlob.arrayBuffer()));
      add('OEBPS/cover.xhtml', xhtml('Copertă', `<div class="cover"><img src="cover.${ext}" alt="Copertă"/></div>`));
      items.push(`<item id="cover-img" href="cover.${ext}" media-type="${ext === 'jpg' ? 'image/jpeg' : 'image/png'}" properties="cover-image"/>`, '<item id="cover" href="cover.xhtml" media-type="application/xhtml+xml"/>');
      spine.push('<itemref idref="cover" linear="no"/>');
    }
    // imaginile din carte → fișiere separate în EPUB
    const imgMap = new Map();
    let ni = 0;
    for (const c of data.chapters) for (const b of c.p) {
      if (!b || b.k !== 'img' || !b.src || imgMap.has(b.src)) continue;
      const bl = dataUrlBlob(b.src);
      if (!bl) continue;
      const ext = /png/.test(bl.type) ? 'png' : /svg/.test(bl.type) ? 'svg' : /gif/.test(bl.type) ? 'gif' : 'jpg';
      const href = `img/i${++ni}.${ext}`;
      imgMap.set(b.src, href);
      add('OEBPS/' + href, new Uint8Array(await bl.arrayBuffer()));
      items.push(`<item id="img${ni}" href="${href}" media-type="${MIME[ext]}"/>`);
    }
    data.chapters.forEach((c, i) => {
      const cid = 'c' + (i + 1), title = chapTitle(c, i);
      const body = (c.t ? `<h2>${x(c.t)}</h2>\n` : '') + c.p.map(b => blockHtml(b, true, imgMap).replace(/&nbsp;/g, '&#160;')).join('\n');
      add(`OEBPS/${cid}.xhtml`, xhtml(title, body));
      items.push(`<item id="${cid}" href="${cid}.xhtml" media-type="application/xhtml+xml"/>`);
      spine.push(`<itemref idref="${cid}"/>`);
      nav.push(`<li><a href="${cid}.xhtml">${x(title)}</a></li>`);
      ncx.push(`<navPoint id="n${i + 1}" playOrder="${i + 1}"><navLabel><text>${x(title)}</text></navLabel><content src="${cid}.xhtml"/></navPoint>`);
    });
    add('OEBPS/nav.xhtml', xhtml('Cuprins', `<nav epub:type="toc" id="toc"><h1>Cuprins</h1><ol>${nav.join('')}</ol></nav>`));
    items.push('<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>',
      '<item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>',
      '<item id="css" href="style.css" media-type="text/css"/>');
    add('OEBPS/toc.ncx', `<?xml version="1.0" encoding="UTF-8"?>\n<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1"><head><meta name="dtb:uid" content="${x(id)}"/></head><docTitle><text>${x(meta.title)}</text></docTitle><navMap>${ncx.join('')}</navMap></ncx>`);
    const mod = new Date().toISOString().replace(/\.\d+Z$/, 'Z');
    add('OEBPS/content.opf', `<?xml version="1.0" encoding="UTF-8"?>\n<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="bookid" xml:lang="ro"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="bookid">${x(id)}</dc:identifier><dc:title>${x(meta.title)}</dc:title>${meta.author ? `<dc:creator>${x(meta.author)}</dc:creator>` : ''}<dc:language>ro</dc:language><meta property="dcterms:modified">${mod}</meta>${coverBlob ? '<meta name="cover" content="cover-img"/>' : ''}</metadata><manifest>${items.join('')}</manifest><spine toc="ncx">${spine.join('')}</spine></package>`);
    return zip(files);
  }

  function toTxt(meta, data) {
    const out = [meta.title];
    if (meta.author) out.push(meta.author);
    for (const c of data.chapters) {
      if (c.t) out.push('', '', c.t, '');
      for (const b of c.p) {
        if (b && b.k === 'tb') out.push(b.r.map(r => '| ' + r.map(stripTags).join(' | ') + ' |').join('\n'), '');
        else if (b && b.k === 'li') out.push('  '.repeat(b.d || 0) + (b.m || '•') + ' ' + plain(b));
        else if (b && b.k === 'sep') out.push('* * *', '');
        else out.push(plain(b), '');
      }
    }
    return out.join('\n');
  }

  return { cleanChapters, cleanMeta, safeColor, decode, process, load, fromItems, isSep, plain, blockHtml, epub, toTxt, chapTitle, escT, stripTags, dataUrlBlob, editorHtml, editorToItems, imageFile };
})();
