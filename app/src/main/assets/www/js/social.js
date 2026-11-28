'use strict';
/* Prieteni și partajare FĂRĂ server.
   - Contul e local: nume + parolă. La creare generăm o pereche de chei ECDH (P-256);
     cheia privată se păstrează criptată cu parola (PBKDF2 → AES-GCM).
   - Prietenia: un „pachet” cerere (cheia ta publică) → prietenul acceptă și îți trimite confirmarea.
   - Cărțile/rafturile: comprimate (gzip) și criptate AES-256-GCM cu o cheie obținută prin ECDH între
     cheia ta privată și cheia publică a prietenului → doar telefonul lui le poate deschide.
   - Pachetele circulă prin orice aplicație (WhatsApp, Telegram, Bluetooth, email…) ca fișiere .olib. */
const Social = (() => {
  const MAGIC = 'OLP1', EXT = '.olib';
  const te = new TextEncoder(), td = new TextDecoder();
  let me = null, priv = null, pk8mem = null, hooks = {};

  // ---------- utilitare ----------
  const b64 = u8 => { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); };
  const unb64 = s => { const bin = atob(s), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u; };
  const rnd = n => crypto.getRandomValues(new Uint8Array(n));
  const card = () => ({ u: me.u, pub: me.pub, fp: me.fp });
  const safe = s => String(s || 'carte').replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60) || 'carte';

  async function fingerprint(pub) {
    const h = new Uint8Array(await crypto.subtle.digest('SHA-256', te.encode(pub.x + '.' + pub.y)));
    return Array.from(h.slice(0, 8)).map(b => b.toString(16).padStart(2, '0')).join('').toUpperCase().match(/.{4}/g).join('-');
  }
  async function pwKey(pw, salt) {
    const base = await crypto.subtle.importKey('raw', te.encode(pw), 'PBKDF2', false, ['deriveKey']);
    return crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: 250000, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  }
  async function gz(u8) { return new Uint8Array(await new Response(new Blob([u8]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer()); }
  async function gunz(u8) { return new Uint8Array(await new Response(new Blob([u8]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()); }

  // pachet: "OLP1" + lungime antet (u32) + antet JSON + corp (opțional, criptat)
  function pack(header, body) {
    const h = te.encode(JSON.stringify(header));
    const out = new Uint8Array(8 + h.length + (body ? body.length : 0));
    out.set(te.encode(MAGIC), 0);
    new DataView(out.buffer).setUint32(4, h.length, true);
    out.set(h, 8);
    if (body) out.set(body, 8 + h.length);
    return out;
  }
  function unpack(u8) {
    if (u8.length < 8 || td.decode(u8.subarray(0, 4)) !== MAGIC) return null;
    const n = new DataView(u8.buffer, u8.byteOffset, u8.byteLength).getUint32(4, true);
    return { header: JSON.parse(td.decode(u8.subarray(8, 8 + n))), body: u8.subarray(8 + n) };
  }
  const isPackage = buf => { const u = new Uint8Array(buf); return u.length > 8 && td.decode(u.subarray(0, 4)) === MAGIC; };

  // cheia comună prietenului: ECDH(cheia mea privată, cheia lui publică) → HKDF → AES-256-GCM
  async function sharedKey(pub, salt) {
    const pk = await crypto.subtle.importKey('jwk', { kty: 'EC', crv: 'P-256', x: pub.x, y: pub.y, ext: true }, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
    const bits = await crypto.subtle.deriveBits({ name: 'ECDH', public: pk }, priv, 256);
    const hk = await crypto.subtle.importKey('raw', bits, 'HKDF', false, ['deriveKey']);
    return crypto.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt, info: te.encode('OpenLibrary/carti/v1') /* identificator de protocol – NU se schimbă (compatibilitate) */ }, hk, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  }

  // ---------- cont ----------
  async function init(h) { hooks = h; me = (await DB.get('kv', 'me')) || null; return me; }
  const profile = () => me;
  const unlocked = () => !!priv;
  async function createAccount(u, pw) {
    const kp = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
    const pubJ = await crypto.subtle.exportKey('jwk', kp.publicKey);
    const pk8 = new Uint8Array(await crypto.subtle.exportKey('pkcs8', kp.privateKey));
    const salt = rnd(16), iv = rnd(12);
    const data = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await pwKey(pw, salt), pk8));
    const pub = { x: pubJ.x, y: pubJ.y };
    me = { id: 'me', u, pub, fp: await fingerprint(pub), wrapped: { salt: b64(salt), iv: b64(iv), data: b64(data) }, created: Date.now() };
    await usePk8(pk8);
    const code = await makeRecovery();          // salvează și me
    return { me, code };
  }
  async function usePk8(pk8) {
    pk8mem = new Uint8Array(pk8);
    priv = await crypto.subtle.importKey('pkcs8', pk8mem, { name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveBits']);
  }
  async function wrap(pk8, secret) {
    const salt = rnd(16), iv = rnd(12);
    const data = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await pwKey(secret, salt), pk8));
    return { salt: b64(salt), iv: b64(iv), data: b64(data) };
  }
  async function unwrap(w, secret) {
    return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(w.iv) }, await pwKey(secret, unb64(w.salt)), unb64(w.data)));
  }
  // ---------- cod de recuperare: 24 de caractere ușor de citit (fără 0/O, 1/I/L) ≈ 119 biți ----------
  const ALPH = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  const normCode = c => String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  function genCode() {
    let out = '';
    while (out.length < 24) for (const b of rnd(32)) if (b < 248 && out.length < 24) out += ALPH[b % 31];
    return out.match(/.{4}/g).join('-');
  }
  async function makeRecovery() {
    if (!pk8mem) throw new Error('cont blocat');
    const code = genCode();
    me.recovery = await wrap(pk8mem, normCode(code));
    me.recoveryAt = Date.now();
    await DB.put('kv', me);
    return code;
  }
  async function unlockWithRecovery(code) {
    if (!me || !me.recovery) return false;
    try { await usePk8(await unwrap(me.recovery, normCode(code))); return true; } catch (e) { return false; }
  }
  async function unlockWithPk8B64(s) { try { await usePk8(unb64(s)); return true; } catch (e) { return false; } }
  // parolă nouă (după recuperare): contul trebuie să fie deblocat
  async function setPassword(newPw) {
    if (!pk8mem) return false;
    me.wrapped = await wrap(pk8mem, newPw);
    await DB.put('kv', me);
    return true;
  }
  const pk8B64 = () => pk8mem ? b64(pk8mem) : '';
  const hasRecovery = () => !!(me && me.recovery);
  // pentru backup: doar formele criptate (cheia nu iese niciodată în clar)
  async function exportAccount() { return me ? { me, friends: await DB.all('friends') } : null; }
  async function importAccount(acc) {
    if (!acc || !acc.me || !acc.me.wrapped) return 'none';
    if (me && me.fp !== acc.me.fp) return 'other';
    await DB.put('kv', acc.me); me = acc.me;
    for (const f of acc.friends || []) await DB.put('friends', f);
    return 'ok';
  }
  async function unlock(pw) {
    if (!me) return false;
    try {
      const w = me.wrapped;
      await usePk8(await unwrap(w, pw));
      return true;
    } catch (e) { return false; }
  }
  async function changePassword(oldPw, newPw) {
    const w = me.wrapped;
    let pk8;
    try { pk8 = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(w.iv) }, await pwKey(oldPw, unb64(w.salt)), unb64(w.data)); } catch (e) { return false; }
    const salt = rnd(16), iv = rnd(12);
    const data = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await pwKey(newPw, salt), pk8));
    me.wrapped = { salt: b64(salt), iv: b64(iv), data: b64(data) };
    await DB.put('kv', me);
    return true;
  }
  // cere parola o singură dată pe sesiune
  async function ensureUnlocked() {
    if (priv) return true;
    if (!me) { hooks.toast('Creează întâi contul (Prieteni și partajare)'); return false; }
    if (hooks.bioEnrolled && hooks.bioEnrolled()) {
      const s = await hooks.bioUnlock();
      if (s && await unlockWithPk8B64(s)) return true;
    }
    const pw = await hooks.askPassword('Parola contului', `Introdu parola contului „${me.u}”.`);
    if (pw == null) return false;
    if (await unlock(pw)) return true;
    hooks.toast('Parolă greșită');
    return false;
  }

  // ---------- prieteni ----------
  const friends = async () => (await DB.all('friends')).sort((a, b) => a.u.localeCompare(b.u, 'ro'));
  async function share(name, u8, text) {
    await hooks.shareFile(name, u8, text);
  }
  async function sendFriendRequest() {
    const u8 = pack({ v: 1, t: 'friend-req', from: card() });
    await share(`Cerere prietenie ${safe(me.u)}${EXT}`, u8, `${me.u} te invită să fiți prieteni în StUdyON. Deschide fișierul cu aplicația StUdyON.`);
  }
  function codeOf(u8) { return 'OLP1:' + b64(u8); }
  const myCode = () => codeOf(pack({ v: 1, t: 'friend-req', from: card() }));
  function fromCode(s) {
    const m = /OLP1:([A-Za-z0-9+/=\s]+)/.exec(s || '');
    if (!m) return null;
    try { return unb64(m[1].replace(/\s+/g, '')).buffer; } catch (e) { return null; }
  }

  // ---------- trimitere cărți ----------
  async function sendBooks(friend, ids, shelfName) {
    if (!await ensureUnlocked()) return;
    hooks.toast('Pregătesc și criptez…', 6000);
    const books = [];
    for (const id of ids) {
      const m = await DB.get('books', id), d = await DB.get('texts', id);
      if (!m || !d) continue;
      const meta = {};
      for (const k of ['title', 'author', 'genre', 'color', 'cover', 'nch', 'words', 'chars', 'fmt', 'writer', 'lang']) if (m[k] !== undefined) meta[k] = m[k];
      books.push({ meta, chapters: d.chapters });
    }
    if (!books.length) { hooks.toast('Nimic de trimis'); return; }
    const plain = te.encode(JSON.stringify({ shelf: shelfName || '', books }));
    const salt = rnd(16), iv = rnd(12);
    const key = await sharedKey(friend.pub, salt);
    const body = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, await gz(plain)));
    // antetul NU conține titluri – doar cine trimite, cui și câte cărți
    const header = { v: 1, t: shelfName ? 'shelf' : 'book', from: card(), to: friend.id, n: books.length, salt: b64(salt), iv: b64(iv) };
    // nume generic: titlul NU apare nici în numele fișierului (se vede în aplicațiile de mesaje)
    const name = `${shelfName ? 'Raft' : (books.length === 1 ? 'Carte' : 'Carti')} de la ${safe(me.u)}`;
    await share(`${name}${EXT}`, pack(header, body), `${me.u} ți-a trimis ${books.length === 1 ? 'o carte' : books.length + ' cărți'} prin StUdyON (criptat – se deschide doar în aplicația ta).`);
  }

  // ---------- primire ----------
  async function receive(buf) {
    const p = unpack(new Uint8Array(buf));
    if (!p) { hooks.toast('Fișierul nu e un pachet StUdyON'); return; }
    const h = p.header, from = h.from || {};
    if (!from.pub || !from.u || await fingerprint(from.pub) !== from.fp) { hooks.toast('Pachet deteriorat sau falsificat'); return; }
    if (!me) { hooks.toast('Ca să primești, creează-ți întâi contul.'); hooks.openSocial(); return; }
    if (from.fp === me.fp) { hooks.toast('Acesta e propriul tău pachet 🙂'); return; }
    const fr = await DB.get('friends', from.fp);

    if (h.t === 'friend-req') {
      if (fr) { hooks.toast(`${from.u} e deja prietenul tău`); return; }
      if (!await hooks.confirm('Cerere de prietenie', `„${from.u}” vrea să fiți prieteni.\n\nAmprenta lui: ${from.fp}\n\nDacă accepți, vei trimite înapoi confirmarea ta.`, 'Acceptă')) return;
      await DB.put('friends', { id: from.fp, u: from.u, pub: from.pub, since: Date.now() });
      const ok = pack({ v: 1, t: 'friend-ok', from: card(), to: from.fp });
      hooks.refresh && hooks.refresh();
      await hooks.info('Prieten adăugat ✓', `Ultimul pas: trimite-i lui „${from.u}” confirmarea (se deschide meniul de partajare).`);
      await share(`Confirmare prietenie ${safe(me.u)}${EXT}`, ok, `${me.u} a acceptat prietenia în StUdyON. Deschide fișierul cu aplicația.`);
      return;
    }
    if (h.t === 'friend-ok') {
      if (h.to !== me.fp) { hooks.toast('Confirmarea nu e pentru contul tău'); return; }
      if (fr) { hooks.toast(`${from.u} e deja prietenul tău`); return; }
      if (!await hooks.confirm('Confirmare de prietenie', `„${from.u}” a acceptat cererea ta.\n\nAmprenta lui: ${from.fp}\n\nConfirmi prietenia?`, 'Confirmă')) return;
      await DB.put('friends', { id: from.fp, u: from.u, pub: from.pub, since: Date.now() });
      hooks.toast(`Acum ești prieten cu ${from.u} ✓`);
      hooks.refresh && hooks.refresh();
      return;
    }
    if (h.t === 'book' || h.t === 'shelf') {
      if (h.to !== me.fp) { hooks.toast('Pachetul e criptat pentru alt cont'); return; }
      if (!fr) { hooks.toast(`„${from.u}” nu e în lista ta de prieteni – nu pot deschide pachetul.`); return; }
      if (!await ensureUnlocked()) return;
      let data;
      try {
        const key = await sharedKey(fr.pub, unb64(h.salt));
        const z = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(h.iv) }, key, p.body));
        data = JSON.parse(td.decode(await gunz(z)));
      } catch (e) { hooks.toast('Nu am putut decripta pachetul (deteriorat sau nu e pentru tine)'); return; }
      if (!data || !Array.isArray(data.books)) { hooks.toast('Pachet deteriorat'); return; }
      data.books = data.books.filter(b => b && b.meta && typeof b.meta === 'object');
      const titles = data.books.map(b => '• ' + String(b.meta.title || '').slice(0, 120) + (b.meta.author ? ' — ' + b.meta.author : '')).slice(0, 12).join('\n');
      const what = h.t === 'shelf' ? `raftul „${data.shelf}” (${data.books.length} cărți)` : (data.books.length === 1 ? 'o carte' : data.books.length + ' cărți');
      if (!await hooks.confirm(`${fr.u} ți-a trimis ${what}`, titles + (data.books.length > 12 ? `\n… și încă ${data.books.length - 12}` : '') + '\n\nAdaugi în bibliotecă?', 'Adaugă')) return;
      for (const b of data.books) {
        const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
        const meta = Object.assign(Book.cleanMeta(b.meta), { id, added: Date.now(), lastRead: 0, pos: { s: 0, f: 0 }, pct: 0, from: String(fr.u).slice(0, 60) });
        delete meta.marks; delete meta.src;
        if (h.t === 'shelf' && data.shelf && !meta.genre) meta.genre = String(data.shelf).slice(0, 80);
        await DB.put('texts', { id, chapters: Book.cleanChapters(b.chapters) });
        await DB.put('books', meta);
      }
      hooks.toast(`Adăugat: ${data.books.length} ${data.books.length === 1 ? 'carte' : 'cărți'} de la ${fr.u} ✓`);
      hooks.refresh && hooks.refresh();
      return;
    }
    hooks.toast('Tip de pachet necunoscut (actualizează aplicația)');
  }

  async function removeFriend(fp) { await DB.del('friends', fp); }
  async function resetAll() { await DB.del('kv', 'me'); for (const f of await DB.all('friends')) await DB.del('friends', f.id); me = null; priv = null; pk8mem = null; hooks.bioDisable && hooks.bioDisable(); }

  return { init, profile, unlocked, createAccount, unlock, changePassword, ensureUnlocked, friends, sendFriendRequest, myCode, fromCode,
    sendBooks, receive, isPackage, removeFriend, resetAll,
    makeRecovery, unlockWithRecovery, unlockWithPk8B64, setPassword, pk8B64, hasRecovery, exportAccount, importAccount };
})();
