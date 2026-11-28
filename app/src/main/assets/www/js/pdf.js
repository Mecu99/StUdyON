'use strict';
/* Extragere text cu formatare din PDF (cu pdf.js, inclus local în lib/).
   PDF-ul nu are paragrafe – are doar bucăți de text poziționate pe pagină, fiecare cu un font.
   Refacem: bucăți → rânduri → (coloane / tabele) → paragrafe, titluri, liste, rânduri centrate;
   bold/italic vin din numele fonturilor (ex. „TimesNewRoman-BoldItalic”). */
const PdfImport = (() => {
  let loading = null;
  function lib() {
    if (window.pdfjsLib) return Promise.resolve(window.pdfjsLib);
    if (!loading) loading = new Promise((res, rej) => {
      const s = document.createElement('script');
      s.src = 'lib/pdf.min.js';
      s.onload = () => { window.pdfjsLib.GlobalWorkerOptions.workerSrc = 'lib/pdf.worker.min.js'; res(window.pdfjsLib); };
      s.onerror = () => { loading = null; rej(new Error('nu am putut încărca cititorul de PDF')); };
      document.head.appendChild(s);
    });
    return loading;
  }
  const median = a => { if (!a.length) return 0; const s = a.slice().sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };
  const norm = s => s.toLowerCase().replace(/[^a-z0-9ăâîșşțţ]+/gi, '');
  const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

  // ---------- rânduri ----------
  function makeLine(parts) {
    parts.sort((a, b) => a.x - b.x);
    let t = '', html = '', end = null, run = '', st = null;
    const close = () => { if (!run) return; let r = run; if (st && st.i) r = '<i>' + r + '</i>'; if (st && st.b) r = '<b>' + r + '</b>'; html += r; run = ''; };
    for (const p of parts) {
      const sp = end !== null && p.x - end > p.h * 0.15 && !/\s$/.test(t) && !/^\s/.test(p.s) ? ' ' : '';
      t += sp + p.s;
      const k = (p.b ? 'b' : '') + (p.i ? 'i' : '');
      if (!st || st.k !== k) { close(); html += sp; st = { k, b: p.b, i: p.i }; run = esc(p.s); }
      else run += sp + esc(p.s);
      end = p.x + p.w;
    }
    close();
    const len = parts.reduce((a, p) => a + p.s.trim().length, 0) || 1;
    const bold = parts.reduce((a, p) => a + (p.b ? p.s.trim().length : 0), 0) / len;
    return {
      y: median(parts.map(p => p.y)), h: median(parts.map(p => p.h)), x0: parts[0].x, x1: end, parts,
      t: t.replace(/\s+/g, ' ').trim(), html: html.replace(/\s+/g, ' ').trim(), bold: bold > 0.85,
    };
  }
  function toLines(items, fonts) {
    const parts = [];
    for (const it of items) {
      if (!it.str || !it.str.trim()) continue;
      const tr = it.transform, h = Math.hypot(tr[2], tr[3]) || it.height || 10;
      if (Math.abs(tr[1]) > Math.abs(tr[0]) * 0.3) continue;            // text rotit (ștampile laterale)
      const f = fonts[it.fontName] || {};
      parts.push({ x: tr[4], y: tr[5], w: it.width || 0, h, s: it.str, b: !!f.b, i: !!f.i });
    }
    parts.sort((a, b) => b.y - a.y || a.x - b.x);
    const groups = [];
    for (const p of parts) {
      const g = groups.length ? groups[groups.length - 1] : null;
      if (g && Math.abs(g.y - p.y) < Math.min(g.h, p.h) * 0.5) g.parts.push(p);
      else groups.push({ y: p.y, h: p.h, parts: [p] });
    }
    return groups.map(g => makeLine(g.parts)).filter(l => l.t);
  }
  // celulele unui rând = bucăți despărțite de spații mari
  function cells(line, body) {
    const out = [];
    let cur = null, end = null;
    // rând lung (≥6 cuvinte): o celulă nouă doar la un spațiu mult mai mare decât spațiile obișnuite din rând
    // (altfel rândurile justificate, cu spații mari peste tot, ar arăta ca tabele)
    const gaps = [];
    for (let i = 1; i < line.parts.length; i++) gaps.push(line.parts[i].x - (line.parts[i - 1].x + line.parts[i - 1].w));
    // (doar când rândul vine pe cuvinte separate, ca la scanare; în PDF o celulă întreagă e de obicei o singură bucată)
    const thr = line.parts.length >= 6 ? Math.max(body * 1.0, median(gaps) * 2.2) : body * 1.0;
    for (const p of line.parts) {
      if (cur && p.x - end > thr) { out.push(cur); cur = null; }
      if (!cur) cur = [];
      cur.push(p); end = p.x + p.w;
    }
    if (cur) out.push(cur);
    return out;
  }

  // ---------- pagini pe două coloane → le citim pe rând ----------
  function splitColumns(lines, body, pageW) {
    if (lines.length < 8) return lines;
    const mid = pageW / 2;
    const two = lines.filter(l => {
      const c = cells(l, body);
      if (c.length !== 2) return false;
      const e = c[0][c[0].length - 1];
      return e.x + e.w < mid + body * 2 && c[1][0].x > mid - body * 2;
    });
    if (two.length < lines.length * 0.5) return lines;
    if (two.reduce((a, l) => a + l.t.length, 0) / two.length < 40) return lines;   // probabil tabel, nu coloane
    const left = [], right = [];
    for (const l of lines) {
      const lp = l.parts.filter(p => p.x < mid - body), rp = l.parts.filter(p => p.x >= mid - body);
      if (lp.length) left.push(makeLine(lp));
      if (rp.length) right.push(makeLine(rp));
    }
    return left.concat(right);
  }

  // ---------- tabele: ≥2 rânduri cu ≥2 celule aliniate pe aceleași coloane ----------
  function findTables(lines, body, lead) {
    const res = {};
    let i = 0;
    while (i < lines.length) {
      if (cells(lines[i], body).length < 2) { i++; continue; }
      let j = i + 1;
      // rând cu celule lipite (spațiu mic între ele) = tot rând de tabel, dacă bucățile lui încep pe coloanele rândului de sus
      const aligned = (l, prev) => {
        const starts = cells(prev, body).map(c => c[0].x);
        return l.parts.filter(p => starts.some(x => Math.abs(p.x - x) < body * 1.5)).length >= 2;
      };
      while (j < lines.length && lines[j - 1].y - lines[j].y < lead * 2.6) {
        if (cells(lines[j], body).length < 2 && lines[j].parts.length >= 2 && aligned(lines[j], lines[j - 1])) { j++; continue; }
        const cj = cells(lines[j], body);
        const cont = cj.length === 1 && lines[j - 1].y - lines[j].y < lead * 1.3 && j + 1 < lines.length && cells(lines[j + 1], body).length >= 2;
        if (cj.length < 2 && !cont) break;
        j++;
      }
      if (j - i >= 2) {
        const rowsC = lines.slice(i, j).map(l => cells(l, body));
        const xs = [];
        rowsC.forEach(r => r.forEach(c => xs.push(c[0].x)));
        xs.sort((a, b) => a - b);
        const cols = [];
        for (const x of xs) {
          const c = cols.find(k => Math.abs(k.x - x) < body * 1.5);
          if (c) { c.n++; c.x = (c.x * (c.n - 1) + x) / c.n; } else cols.push({ x, n: 1 });
        }
        const good = cols.filter(c => c.n >= Math.max(2, rowsC.length * 0.5)).sort((a, b) => a.x - b.x);
        const proseLike = rowsC.every(r => r.length <= 2) && lines.slice(i, j).every(l => l.t.length > 60);
        if (good.length >= 2 && !proseLike) {
          const rows = [];
          rowsC.forEach((r, ri) => {
            // fiecare bucată de text merge în coloana în care începe (chiar dacă celulele sunt lipite)
            const byCol = good.map(() => []);
            for (const p of r.flat()) {
              let k = 0;
              for (let q = 0; q < good.length; q++) if (p.x >= good[q].x - body * 0.6) k = q;
              byCol[k].push(p);
            }
            const row = byCol.map(ps => ps.length ? makeLine(ps).html : '');
            const filled = row.filter(Boolean).length;
            // rând cu o singură celulă, lipit de cel de sus = continuarea unei celule
            if (rows.length && filled === 1 && lines[i + ri - 1].y - lines[i + ri].y < lead * 1.3) {
              row.forEach((v, k) => { if (v) rows[rows.length - 1][k] += (rows[rows.length - 1][k] ? ' ' : '') + v; });
            } else rows.push(row);
          });
          if (rows.length >= 2) {
            res[i] = { len: j - i, block: { k: 'tb', r: rows, hd: lines[i].bold || rows[0].every(c => !c || /^<b>/.test(c)) } };
            i = j; continue;
          }
        }
      }
      i++;
    }
    return res;
  }

  async function outline(pdf) {
    const res = [];
    try {
      const ol = await pdf.getOutline();
      if (!ol) return res;
      const walk = async (items, depth) => {
        for (const it of items) {
          try {
            let dest = it.dest;
            if (typeof dest === 'string') dest = await pdf.getDestination(dest);
            if (Array.isArray(dest) && dest[0]) {
              const page = typeof dest[0] === 'number' ? dest[0] : await pdf.getPageIndex(dest[0]);
              res.push({ page, title: String(it.title || '').replace(/\s+/g, ' ').trim(), depth });
            }
          } catch (e) { /* intrare stricată în cuprins */ }
          if (depth < 1 && it.items && it.items.length) await walk(it.items, depth + 1);
        }
      };
      await walk(ol, 0);
    } catch (e) { /* PDF fără cuprins */ }
    const top = res.filter(r => r.depth === 0);
    return (top.length >= 3 ? top : res).filter(r => r.title).sort((a, b) => a.page - b.page);
  }

  async function extract(buf, onProgress) {
    const pdfjs = await lib();
    // copie: pdf.js „consumă” bufferul trimis
    const pdf = await pdfjs.getDocument({ data: new Uint8Array(buf).slice(), disableFontFace: true, isEvalSupported: false, useSystemFonts: false }).promise;
    let title = '', author = '';
    try { const md = await pdf.getMetadata(); title = (md.info && md.info.Title) || ''; author = (md.info && md.info.Author) || ''; } catch (e) { /* opțional */ }
    const pages = [];
    for (let i = 1; i <= pdf.numPages; i++) {
      const page = await pdf.getPage(i);
      const tc = await page.getTextContent();
      const fonts = {};
      try {
        await page.getOperatorList();                 // încarcă fonturile ca să le aflăm numele (Bold/Italic)
        for (const fn of Object.keys(tc.styles)) {
          if (!page.commonObjs.has(fn)) continue;
          const f = page.commonObjs.get(fn) || {}, nm = String(f.name || '') + ' ' + String(f.fallbackName || '');
          fonts[fn] = { b: !!f.bold || !!f.black || /bold|black|heavy|semibold|demi/i.test(nm), i: !!f.italic || /italic|oblique|kursiv/i.test(nm) };
        }
      } catch (e) { /* fără stiluri pe pagina asta */ }
      pages.push({ lines: toLines(tc.items, fonts), w: page.getViewport({ scale: 1 }).width });
      page.cleanup();
      if (onProgress && (i % 3 === 0 || i === pdf.numPages)) onProgress(i, pdf.numPages);
    }
    const chapters = await outline(pdf);
    const n = pdf.numPages;
    let cover = '';
    try {                                             // coperta = prima pagină, micșorată
      const p1 = await pdf.getPage(1), vp0 = p1.getViewport({ scale: 1 }), vp = p1.getViewport({ scale: 360 / vp0.width });
      const c = document.createElement('canvas'); c.width = Math.round(vp.width); c.height = Math.round(vp.height);
      const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
      await p1.render({ canvasContext: g, viewport: vp }).promise;
      cover = c.toDataURL('image/jpeg', 0.8);
      p1.cleanup();
    } catch (e) { /* fără copertă */ }
    pdf.destroy();
    const total = pages.reduce((a, p) => a + p.lines.reduce((b, l) => b + l.t.length, 0), 0);
    if (total < n * 40) throw new Error('PDF-ul pare scanat (pagini-imagine, fără text). Ar fi nevoie de OCR – încearcă să găsești varianta EPUB a cărții.');
    const p1 = pages[0] ? pages[0].lines : [];
    const coverLike = p1.length <= 14 && p1.reduce((a, l) => a + l.t.length, 0) <= 350;
    return { items: toItems(pages, chapters), title: title.trim(), author: author.trim(), cover, coverLike };
  }

  function toItems(pages, chapters) {
    // 1. anteturi/subsoluri care se repetă + numere de pagină
    // doar numerele de la capetele rândului devin „#” (ex. „Titlul cărții 23”); „Capitolul 1. X” rămâne distinct
    const key = t => t.toLowerCase().replace(/\s+/g, ' ').trim().replace(/^\d+\s*|\s*\d+$/g, '#');
    const body0 = median(pages.flatMap(p => p.lines).filter(l => l.t.length > 30).map(l => l.h)) || 10;
    const freq = {};
    for (const p of pages) {
      const edge = new Set([...p.lines.slice(0, 1), ...p.lines.slice(-1)].map(l => key(l.t)));
      edge.forEach(k => { freq[k] = (freq[k] || 0) + 1; });
    }
    const minRep = Math.max(3, pages.length * 0.25);
    const isPageNum = t => /^[-–—\s]*(\d{1,4}|[ivxlcdm]{1,7})[-–—\s]*$/i.test(t) || /^(pagina|page|pag\.)\s*\d+(\s*(din|of|\/)\s*\d+)?$/i.test(t);
    pages.forEach(p => {
      p.lines = p.lines.filter((l, i) => {
        if (!(i < 2 || i >= p.lines.length - 2)) return true;
        if (isPageNum(l.t)) return false;
        if (l.h >= body0 * 1.25) return true;   // literă mare = titlu, nu antet
        if (!(i === 0 || i === p.lines.length - 1)) return true;   // antetul/subsolul e chiar primul/ultimul rând
        // antet mic, sus, despărțit de text printr-un spațiu mare (titlul cărții/capitolului repetat) – chiar dacă apare pe puține pagini
        if (i === 0 && p.lines.length > 3 && l.h <= body0 * 0.85 && l.t.length < 70 && (l.y - p.lines[1].y) > p.lines[1].h * 2.2) return false;
        return !(freq[key(l.t)] >= minRep && l.t.length < 120);
      });
      p.lines = splitColumns(p.lines, body0, p.w);
    });

    // 2. măsuri tipice
    const all = pages.flatMap(p => p.lines);
    const bodyLines = all.filter(l => l.t.length > 30);
    const body = median(bodyLines.map(l => l.h)) || body0;
    const gaps = [];
    for (const p of pages) for (let i = 1; i < p.lines.length; i++) {
      const g = p.lines[i - 1].y - p.lines[i].y;
      if (g > 0 && Math.abs(p.lines[i].h - body) < body * 0.2) gaps.push(g);
    }
    const lead = median(gaps) || body * 1.2;
    const right = median(bodyLines.map(l => l.x1)) || 0;
    const left = median(bodyLines.map(l => l.x0)) || 0;
    // titlurile cu literă mult mai mare au prioritate față de cuprinsul intern al PDF-ului (uneori incomplet)
    const fontChaps = all.filter(l => l.h >= body * 1.5 && l.t.length < 120).length;
    const useOutline = chapters.length >= 2 && fontChaps < 2;
    if (!useOutline) chapters = [];
    const byPage = {};
    for (const c of chapters) (byPage[c.page] = byPage[c.page] || []).push(c.title);
    // mărimea de la care un rând mare = titlu de capitol (restul = subtitluri)
    const big = all.filter(l => l.h >= body * 1.15 && l.t.length < 120).map(l => l.h / body);
    const chapThr = useOutline ? Infinity : (fontChaps >= 2 ? 1.5 : 1.15);

    // 3. rânduri → elemente
    const items = [];
    let para = null, prev = null;
    const ends = t => /[.!?…:;"”»)]$/.test(t);
    const unB = h => h.replace(/^<b>((?:(?!<\/?b>).)*)<\/b>$/, '$1');
    const flush = () => {
      if (!para) return;
      const x = para.x.replace(/<\/(b|i)>(\s?)<\1>/g, '$2').trim();
      if (para.k === 'li') items.push({ k: 'li', x, m: para.m, d: 0 });
      else if (para.a) items.push({ k: 'p', x, a: para.a });
      else if (!/[<&]/.test(x)) items.push(x);
      else items.push({ k: 'p', x });
      para = null;
    };
    const centered = l => right > 0 && Math.abs((l.x0 + l.x1) / 2 - (left + right) / 2) < body * 1.2 && (l.x1 - l.x0) < (right - left) * 0.8 && l.x0 > left + body * 1.5;
    const LIST = /^([•●▪◦·■□➢➤►*]|\d{1,3}[.)]|[a-z][)])\s+/;
    const LIST_H = /^((?:<[bi]>)*)\s*([•●▪◦·■□➢➤►*]|\d{1,3}[.)]|[a-z][)])\s+/;

    pages.forEach((pg, pi) => {
      const lines = pg.lines;
      const titles = byPage[pi] || [];
      if (titles.length) { flush(); prev = null; titles.forEach(t => items.push({ h: 1, t })); }
      const tables = findTables(lines, body, lead);
      for (let li = 0; li < lines.length; li++) {
        if (tables[li]) { flush(); items.push(tables[li].block); li += tables[li].len - 1; prev = null; continue; }
        const l = lines[li];
        // titlul din cuprins apare de obicei și ca text pe pagină – nu-l dublăm
        if (titles.length && li < 6 && titles.some(t => { const a = norm(t), b = norm(l.t); return b && (a.includes(b) || b.includes(a)); })) continue;
        const ratio = l.h / body;
        if (ratio >= 1.15 && l.t.length < 120) {                     // titluri (literă mare)
          flush();
          const last = items[items.length - 1];
          const sameHead = prev && prev.head && prev.page === pi && Math.abs(prev.h - l.h) < body * 0.15 && prev.y - l.y < l.h * 2.2;
          if (sameHead && last && last.h && last.t !== undefined) last.t += ' ' + l.t;
          else if (sameHead && last && last.k === 'h') last.x += ' ' + unB(l.html);
          else if (ratio >= chapThr) items.push({ h: 1, t: l.t });
          else items.push({ k: 'h', l: ratio >= 1.35 ? 3 : 4, x: unB(l.html) });
          prev = Object.assign({ head: true, page: pi }, l);
          continue;
        }
        let brk = !para;
        if (para && prev) {
          if (prev.page === pi) {
            const gap = prev.y - l.y;
            if (gap > lead * 1.5) brk = true;                                                         // rând liber
            else if (!para.a && l.x0 > left + body * 0.8 && l.x0 > prev.x0 + body * 0.5) brk = true;    // retragere (indent)
            else if (!para.a && right && prev.x1 < right - body * 2.5 && ends(prev.t)) brk = true;      // final de frază
          } else if (right && prev.x1 < right - body * 2.5 && ends(prev.t)) brk = true;
          if (prev.head) brk = true;
          if (!!para.a !== centered(l)) brk = true;
        }
        const isLi = LIST.test(l.t) && l.x0 < left + body * 3;
        if (isLi) brk = true;
        if (brk) {
          flush();
          // rând scurt, integral bold, la început de bloc = subtitlu
          if (l.bold && l.t.length < 90 && !ends(l.t) && !isLi && (centered(l) || l.x1 < right - body * 3)) {
            items.push({ k: 'h', l: 4, x: unB(l.html) });
            prev = Object.assign({ head: true, page: pi }, l);
            continue;
          }
          if (isLi) {
            const m = LIST.exec(l.t)[1];
            para = { k: 'li', m: /^[•●▪◦·■□➢➤►*]$/.test(m) ? '•' : m, x: l.html.replace(LIST_H, '$1') };
          } else para = { k: 'p', a: centered(l) ? 'c' : null, x: l.html };
        } else if (/[a-zăâîșțA-ZĂÂÎȘȚ]-(<\/[bi]>)*$/.test(para.x) && /^[a-zăâîșț]/.test(l.t)) {
          para.x = para.x.replace(/-((?:<\/[bi]>)*)$/, '$1') + l.html;                              // cuvânt despărțit
        } else para.x += (para.a ? '<br>' : ' ') + l.html;
        prev = Object.assign({ head: false, page: pi }, l);
      }
    });
    flush();
    return items;
  }

  // Pagini scanate (rezultat OCR: rânduri + cuvinte cu poziții, y în jos) → elemente de carte.
  // Le transformăm în „bucăți de text” ca la PDF (y în sus) și folosim același motor.
  function fromOcr(pages) {
    const MARK = '\u0001IMG';
    const pg = pages.map((p, pi) => {
      const items = [];
      for (const ln of p.lines || []) {
        const fs = Math.max(4, ln.h * 0.78);
        const yb = p.h - (ln.y + ln.h);            // toate cuvintele unui rând primesc aceeași linie de bază
        const words = ln.words && ln.words.length ? ln.words : [{ t: ln.t, x: ln.x, w: ln.w }];
        for (const w of words) if (w.t) items.push({ str: w.t, transform: [fs, 0, 0, fs, w.x, yb], width: w.w, height: fs, fontName: '' });
      }
      const lines = toLines(items, {});
      // poza paginii (schemă/desen): un rând-marcaj la final, înlocuit apoi cu imaginea
      if (p.img) lines.push({ y: -1e5, h: 10, x0: 0, x1: 1, parts: [], t: MARK + pi + '.', html: MARK + pi + '.', bold: false });
      return { lines, w: p.w };
    });
    const out = [];
    for (const b of toItems(pg, [])) {
      const s = typeof b === 'string' ? b : (b && b.x) || '';
      const m = /\u0001IMG(\d+)\./.exec(s);
      if (!m) { out.push(b); continue; }
      const rest = s.replace(/\s*\u0001IMG\d+\.\s*/, ' ').trim();
      if (rest) out.push(typeof b === 'string' ? rest : Object.assign({}, b, { x: rest }));
      const im = pages[+m[1]].img || '';
      const [src, wh] = im.split('|');
      const [iw, ih] = (wh || '').split('x').map(Number);
      if (src) out.push({ k: 'img', src, w: iw || 0, h: ih || 0, alt: 'Pagina ' + (+m[1] + 1) });
    }
    return out;
  }

  return { extract, fromOcr };
})();
