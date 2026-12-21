/* 잠금 화면. 앱 본체는 BUNDLE 파일 안에 AES-GCM 으로 잠겨 있고 개통 코드로만 풀린다.
   개인 데이터는 이 기기에만, 사용자가 정한 암호로 잠가 저장한다. 서버로 보내는 것은 없다. */
'use strict';
(() => {
  const $ = id => document.getElementById(id), S = crypto.subtle, enc = new TextEncoder(), dec = new TextDecoder(), ITER = 600000;
  const V = 'tw.lock.vault', D = 'tw.lock.data';
  const b64 = u => { let s = ''; u = new Uint8Array(u); for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode(...u.subarray(i, i + 32768)); return btoa(s); };
  const un = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
  const rnd = n => crypto.getRandomValues(new Uint8Array(n));
  const aes = raw => S.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
  const seal = async (k, data) => { const iv = rnd(12), c = new Uint8Array(await S.encrypt({ name: 'AES-GCM', iv }, k, data)), o = new Uint8Array(12 + c.length); o.set(iv); o.set(c, 12); return o; };
  const unseal = (k, u) => S.decrypt({ name: 'AES-GCM', iv: u.subarray(0, 12) }, k, u.subarray(12));
  const pwKey = async (pw, salt, iter) => S.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: iter }, await S.importKey('raw', enc.encode(pw.normalize('NFC')), 'PBKDF2', false, ['deriveKey']), { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  const codeKey = async c => new Uint8Array(await S.digest('SHA-256', enc.encode('tw-bundle:' + c.toUpperCase().replace(/[^A-Z0-9]/g, ''))));

  /* 암호 기억: 꺼낼 수 없는 키로 이 기기에만 */
  const idb = (mode, f) => new Promise((ok, no) => { const r = indexedDB.open('tw-lock', 1); r.onupgradeneeded = () => r.result.createObjectStore('k'); r.onerror = () => no(r.error); r.onsuccess = () => { const t = r.result.transaction('k', mode), q = f(t.objectStore('k')); t.oncomplete = () => { r.result.close(); ok(q.result); }; t.onerror = () => { r.result.close(); no(t.error); }; }; });
  const keepKey = k => idb('readwrite', s => s.put(k, 'pw')), dropKey = () => idb('readwrite', s => s.delete('pw')).catch(() => {}), kept = () => idb('readonly', s => s.get('pw')).catch(() => null);

  const vault = () => { try { return JSON.parse(localStorage.getItem(V)); } catch (_) { return null; } };
  let key = null, dataKey = null, mem = {}, dirty = false, writing = null, rem = false, opened = false; const urls = {};
  async function flush() { if (writing) return writing; writing = (async () => { while (dirty) { dirty = false; const c = await seal(dataKey, enc.encode(JSON.stringify(mem))); localStorage.setItem(D, b64(c)); } })(); try { await writing; } finally { writing = null; } }
  window.TWLock = {
    store: { get: (k, d) => mem[k] === undefined ? d : JSON.parse(JSON.stringify(mem[k])), set(k, v) { mem[k] = JSON.parse(JSON.stringify(v)); dirty = true; flush().catch(() => { const t = $('toast'); if (t) { t.textContent = '저장 공간이 부족합니다.'; t.classList.add('on'); } }); return true; } },
    asset: p => urls[p], remembered: () => rem,
    async remember(on) { try { if (on) await keepKey(key); else await dropKey(); rem = on; } catch (_) {} },
    /* 백업: 잠긴 채로 내보낸다. 여는 데는 그때 쓰던 암호가 필요하다 */
    async backup() {
      await flush(); const text = JSON.stringify({ app: 'my-desk', vault: vault(), data: localStorage.getItem(D) }), f = new File([text], 'my-desk-backup.json', { type: 'application/json' });
      if (navigator.canShare && navigator.canShare({ files: [f] })) { try { await navigator.share({ files: [f] }); return true; } catch (e) { if (e.name === 'AbortError') return false; } }
      const a = document.createElement('a'), u = URL.createObjectURL(f); a.href = u; a.download = f.name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 9000); return true;
    },
    async lock() { try { await flush(); } catch (_) {} await dropKey(); location.reload(); }
  };

  /* 본체: [머리 길이 4바이트][머리 JSON][파일들], gzip 뒤 암호화 */
  async function openBundle(k) {
    const r = await fetch(window.TW_BUNDLE); if (!r.ok) throw new Error('net');
    let gz; const raw = new Uint8Array(await r.arrayBuffer());
    try { gz = await unseal(await aes(k), raw); } catch (_) { throw new Error('code'); }
    const u = new Uint8Array(await new Response(new Blob([gz]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
    const n = new DataView(u.buffer).getUint32(0), files = {}; let at = 4 + n;
    for (const [p, len] of JSON.parse(dec.decode(u.subarray(4, 4 + n)))) { files[p] = u.subarray(at, at + len); at += len; }
    return files;
  }
  const MIME = { js: 'text/javascript', mp3: 'audio/mpeg', woff2: 'font/woff2' };
  async function boot(files) {
    if (opened) return; opened = true;
    for (const p in files) { const m = MIME[p.split('.').pop()]; if (m) urls[p] = URL.createObjectURL(new Blob([files[p]], { type: m })); }
    const doc = new DOMParser().parseFromString(dec.decode(files['index.html']).replace(/url\((assets\/[^)]+)\)/g, (_, p) => 'url(' + urls[p] + ')'), 'text/html');
    const list = [...doc.querySelectorAll('script[src]')].map(s => s.getAttribute('src')); doc.querySelectorAll('script').forEach(s => s.remove());
    doc.head.querySelectorAll('style').forEach(s => document.head.append(document.importNode(s, true)));
    document.body.replaceChildren(...[...doc.body.childNodes].map(n => document.importNode(n, true)));
    for (const p of list) await new Promise((ok, no) => { const s = document.createElement('script'); s.src = urls[p]; s.onload = ok; s.onerror = no; document.body.append(s); });
  }
  async function unlock(v, k) { key = k; const j = JSON.parse(dec.decode(await unseal(k, un(v.box)))); dataKey = await aes(un(j.d)); const s = localStorage.getItem(D); mem = s ? JSON.parse(dec.decode(await unseal(dataKey, un(s)))) : {}; return un(j.b); }

  const msg = t => { $('gm').textContent = t; };
  function form() { const v = vault(), first = !v || !!v.stale; $('gate').hidden = false; $('gcL').hidden = !first; $('gqL').hidden = !!v; $('gx').hidden = !v; $('gi').hidden = !!v; $('gpT').textContent = v ? '암호' : '새 암호'; $('gp').autocomplete = v ? 'current-password' : 'new-password'; }
  $('gf').onsubmit = async e => {
    e.preventDefault(); const v = vault(), pw = $('gp').value, code = $('gc').value; msg('');
    if (!$('gcL').hidden && !code.trim()) return msg('개통 코드를 입력해 주세요.');
    if (!v && pw.length < 8) return msg('암호는 8자 이상으로 정해 주세요.');
    if (!v && pw !== $('gq').value) return msg('암호가 서로 다릅니다.');
    if (!pw) return msg('암호를 입력해 주세요.');
    const b = $('gb'); b.disabled = true; b.textContent = '여는 중입니다';
    try {
      let files, k;
      if (!v) {
        const bk = await codeKey(code); files = await openBundle(bk);
        const salt = rnd(16), d = rnd(32); k = await pwKey(pw, salt, ITER); const box = await seal(k, enc.encode(JSON.stringify({ b: b64(bk), d: b64(d) })));
        localStorage.setItem(V, JSON.stringify({ v: 1, salt: b64(salt), iter: ITER, box: b64(box) })); localStorage.removeItem(D);
        key = k; dataKey = await aes(d); mem = {}; navigator.storage?.persist?.().catch(() => {});
      } else {
        k = await pwKey(pw, un(v.salt), v.iter); let bk; try { bk = await unlock(v, k); } catch (_) { throw new Error('pw'); }
        files = await openBundle(bk);
      }
      if ($('gr').checked) await TWLock.remember(true);
      await boot(files);
    } catch (x) { console.error(x.message); if (opened) return; msg(x.message === 'code' ? '개통 코드가 맞지 않습니다.' : x.message === 'pw' ? '암호가 맞지 않습니다.' : '열지 못했습니다. 인터넷 연결을 확인해 주세요.'); b.disabled = false; b.textContent = '열기'; }
  };
  $('gi').onclick = () => $('gf2').click();
  $('gf2').onchange = async () => {
    const f = $('gf2').files[0]; $('gf2').value = ''; if (!f || vault()) return;
    try { const j = JSON.parse(await f.text()), v = j.vault; if (j.app !== 'my-desk' || !v || typeof v.salt !== 'string' || typeof v.box !== 'string' || !(v.iter >= 100000 && v.iter <= 5000000) || (j.data && typeof j.data !== 'string')) throw 0;
      un(v.salt); un(v.box); localStorage.setItem(V, JSON.stringify({ v: 1, salt: v.salt, iter: v.iter, box: v.box })); if (j.data) localStorage.setItem(D, j.data); form(); msg('백업을 불러왔습니다. 암호를 입력해 주세요.');
    } catch (_) { localStorage.removeItem(V); localStorage.removeItem(D); msg('백업 파일이 아닙니다.'); }
  };
  $('gx').onclick = () => { $('gf').hidden = true; $('rf').hidden = false; }; $('rn').onclick = () => { $('gf').hidden = false; $('rf').hidden = true; };
  $('rf').onsubmit = async e => { e.preventDefault(); localStorage.removeItem(V); localStorage.removeItem(D); await dropKey(); location.reload(); };

  (async () => {
    if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
    const v = vault(), k = v && await kept();
    if (k) try { const bk = await unlock(v, k); rem = true; await boot(await openBundle(bk)); return; } catch (_) { if (opened) return; rem = false; }
    form();
  })();
})();
