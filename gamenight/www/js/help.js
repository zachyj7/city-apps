// Sign-ins, and what the helper (Big Z) can do: mute or unmute someone's microphone, set the Number Tiles
// table's width and the statistics lock for everyone, and share their whole screen with everyone (a real screen
// share, through the same video server as the faces, shown nearly full screen on everyone else's device).
// (There used to be a way to look at and take control of another player's game; it was taken out 2026-12-10.)
//
// Signing in turns the username and password into a sign-in key (PBKDF2, slow on purpose), and only that key
// ever leaves this browser: messages that need a sign-in carry it as `key`, never the password, so whoever hosts
// the table can't learn anyone's password. KEYS holds a SHA-256 of each key, so the values in this file can't
// be sent as a sign-in either. Make a new KEYS value with: node gamenight/scripts/signin-key.mjs <user> <password>
// It keeps casual visitors out; it is not strong security (a host could replay a key it saw, within Game Night).
import { cleanBoardW, BOARD_W_MIN, BOARD_W_MAX } from './rules.js';
const SALT = 'gamenight-signin-v2', ROUNDS = 200000;
const KEYS = {
  helper: 'da0f6987b60ea56efabb25661d124d4143f8ebb51f3e26e24bf1d5cd15c42e34',   // bigz
  audrey: 'f1be3251c3359baa696871b931684d60fb45243d0e66549baae85eeb38ebb347',   // a quick peek at Gabe's tiles
  nina: '419e76a9ab9d347d5df3b4995ca153602cba815681f2adb64f1f4b400c6046e6',     // a switch that hides her own tiles
  matt: 'e69123cec9fb34f53520e3fcba537cdc91256b020d4c5c53a1ed8cd7812e6756',     // a switch that numbers the rack's slots
  gabe: 'b2b4877ebbc839094115168f387757d34ac94354c87b60b27db68f60ce567850',     // the "how it was built" blog, from Settings
  josh: 'b56b7e169b47350303a01cf82270742f4b4aaaf817a863a2c4cf293c868974f6',     // a big L over someone's forehead
};
const ROLE_NAMES = { helper: 'Big Z', audrey: 'Audrey', nina: 'Nina', matt: 'Matt', gabe: 'Gabe', josh: 'Josh' };
const SIGNIN_KEY = 'jg-signin';   // the sign-in, kept for this tab so a reload doesn't sign you out

const hexOf = buf => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');

// The sign-in key for a username and password (only ever worked out in the signing-in person's browser).
export async function signinKey(u, p) {
  try {
    const enc = new TextEncoder();
    const k = await crypto.subtle.importKey('raw', enc.encode(String(u).trim().toLowerCase() + '\n' + String(p)), 'PBKDF2', false, ['deriveBits']);
    return hexOf(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: enc.encode(SALT), iterations: ROUNDS }, k, 256));
  } catch (e) { return null; }
}

// Which login a sign-in key is ('helper', 'audrey', 'nina', 'matt', 'gabe', 'josh'), or null.
// The referee uses it too, for messages it checks (coach switch, screen sharing, Josh's L).
export async function roleOf(k) {
  try {
    if (typeof k !== 'string' || !/^[0-9a-f]{64}$/.test(k)) return null;
    const hex = hexOf(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(k)));
    return Object.keys(KEYS).find(r => KEYS[r] === hex) || null;
  } catch (e) { return null; }
}

export function initHelp({ A, pid, send, toast, esc, ic, hooks = {} }) {
  const $ = s => document.querySelector(s);
  const box = $('#helpBox');
  const relay = (to, m) => send({ t: 'relay', to, m });
  const nameOf = id => { const p = A.S && A.S.players.find(q => q.pid === id); return p ? p.name : 'Someone'; };

  let cred = null;                 // { key, role } once signed in (the password itself is not kept)

  /* ---------------- the Settings panel ---------------- */

  let boxKey = null;
  function renderBox() {
    const people = cred && A.S ? A.S.players.filter(p => p.on && !p.cpu && p.pid !== pid) : [];
    const statsOn = !(A.S && A.S.statsOff);
    const sharing = sharingAll;
    const bw = cleanBoardW(A.S && A.S.bw);
    const key = cred ? cred.role + '|' + statsOn + '|' + sharing + '|' + bw + '|' + people.map(p => [p.pid, p.name, p.cam, p.mic].join(',')).join('|') : 'out';
    if (key === boxKey) return;
    boxKey = key;
    if (!cred) {
      box.innerHTML = `<details class="helpin"><summary>${ic('lock')}Sign in</summary>
        <form id="helpForm" autocomplete="off">
          <input id="helpUser" aria-label="Username" placeholder="Username" autocapitalize="none" spellcheck="false" maxlength="40">
          <input id="helpPass" type="password" aria-label="Password" placeholder="Password" maxlength="60">
          <button class="btn" type="submit">Sign in</button>
        </form></details>`;
      return;
    }
    if (cred.role !== 'helper') {
      box.innerHTML = `<span class="setlabel">${ic('lock')}Signed in as ${esc(ROLE_NAMES[cred.role] || cred.role)}<button type="button" class="linkbtn" data-help="out">Sign out</button></span>`;
      return;
    }
    // each person: mute or unmute their microphone
    const micBtn = p => !p.cam ? `<button type="button" class="btn hmic" disabled title="Their camera is off">${ic('micoff')}<span>Camera off</span></button>`
      : `<button type="button" class="btn hmic ${p.mic ? '' : 'muted'}" data-hush="${esc(p.pid)}" data-on="${p.mic ? 1 : 0}" aria-label="${p.mic ? 'Mute' : 'Unmute'} ${esc(p.name)}">${p.mic ? `${ic('mic')}<span>Mute</span>` : `${ic('micoff')}<span>Unmute</span>`}</button>`;
    box.innerHTML = `<span class="setlabel">${ic('users')}Helper: mute someone<button type="button" class="linkbtn" data-help="out">Sign out</button></span>
      <div class="helprows">${people.length
        ? people.map(p => `<div class="helprow"><span class="helpname">${esc(p.name)}</span>${micBtn(p)}</div>`).join('')
        : '<span class="helpnone">Nobody else is at the table yet.</span>'}</div>
      <div class="helpshare"><button type="button" class="btn ${sharing ? 'on' : ''}" data-help="share">${ic(sharing ? 'stop' : 'users')}${sharing ? 'Stop sharing my screen' : 'Share my screen with everyone'}</button></div>
      <label class="setrow helpstats"><span class="setlabel">${ic('trophy')}Statistics and coach for everyone</span>
        <input type="checkbox" class="switch" id="helpStats" ${statsOn ? 'checked' : ''}></label>
      <label class="setrow helpwidth"><span class="setlabel">${ic('fit')}Number Tiles table: <b id="helpBwVal">${bw}</b> tiles wide</span>
        <input type="range" id="helpBw" min="${BOARD_W_MIN}" max="${BOARD_W_MAX}" step="1" value="${bw}" aria-label="How many tiles wide the Number Tiles table is, for everyone"></label>`;
  }

  // The helper can lock the Statistics and coach page for the whole table (and open it again).
  // The referee checks the sign-in too.
  // The helper sets how many tiles wide the Number Tiles table is, for everyone (the referee checks the sign-in).
  // The number follows the slider as it moves; the table changes when it is let go.
  box.addEventListener('input', e => { if (e.target.id === 'helpBw') { const v = $('#helpBwVal'); if (v) v.textContent = e.target.value; } });
  box.addEventListener('change', e => {
    if (e.target.id === 'helpBw' && cred && cred.role === 'helper') {
      send({ t: 'boardw', n: +e.target.value, key: cred.key });
      return toast(`The table is now ${e.target.value} tiles wide for everyone.`);
    }
    if (e.target.id !== 'helpStats' || !cred) return;
    send({ t: 'statslock', off: !e.target.checked, key: cred.key });
    toast(e.target.checked ? 'Statistics and coach are open to everyone again.' : 'Statistics and coach are now locked for everyone.');
  });

  box.addEventListener('submit', async e => {
    e.preventDefault();
    const u = $('#helpUser').value, p = $('#helpPass').value;
    const btn = box.querySelector('button[type=submit]');
    btn.disabled = true;
    const key = await signinKey(u, p);
    const role = await roleOf(key);
    btn.disabled = false;
    if (!role) { $('#helpPass').value = ''; return toast('That username or password is not right.'); }
    signedIn({ key, role });
  });
  function signedIn(c) {
    cred = c;
    try { if (c) sessionStorage.setItem(SIGNIN_KEY, JSON.stringify({ key: c.key })); else sessionStorage.removeItem(SIGNIN_KEY); } catch (e) { /* private window */ }
    boxKey = null; renderBox();
    if (hooks.onRole) hooks.onRole(c ? c.role : null);
  }
  // signed in earlier in this tab: check it again and carry on
  (async () => {
    let c = null;
    try { c = JSON.parse(sessionStorage.getItem(SIGNIN_KEY)); } catch (e) { /* none */ }
    if (!c || !c.key) { try { if (c) sessionStorage.removeItem(SIGNIN_KEY); } catch (e) { /* none */ } return; }   // an older sign-in kept the password: drop it
    const role = await roleOf(c.key);
    if (role && !cred) signedIn({ key: c.key, role });
  })();
  box.addEventListener('click', e => {
    if (e.target.closest('[data-help=share]')) return void (sharingAll ? stopShare() : startShare());
    const h = e.target.closest('[data-hush]');
    if (h && cred && cred.role === 'helper') {
      const on = h.dataset.on === '1';   // their microphone is on now: mute it
      relay(h.dataset.hush, { k: 'hush', mute: on, key: cred.key });
      h.disabled = true;   // until their device answers (the list redraws when their microphone changes)
      setTimeout(() => { h.disabled = false; }, 4000);
      return;
    }
    if (e.target.closest('[data-help=out]')) { stopShare(); signedIn(null); }
  });

  /* ---------------- Big Z muting someone; Audrey's peek ----------------
     Both are asked of the other person's own browser, which checks the sign-in itself before doing anything. */
  async function onHush(from, m) {
    if ((await roleOf(m.key)) !== 'helper') return;
    if (hooks.setMic) hooks.setMic(!m.mute, nameOf(from));
  }
  let peekAsk = null;   // { pid, at } while waiting for a peek to come back
  function peek(to) {
    if (!cred || cred.role !== 'audrey') return false;
    peekAsk = { pid: to, at: Date.now() };
    relay(to, { k: 'peek', key: cred.key });
    return true;
  }
  async function onPeek(from, m) {
    if ((await roleOf(m.key)) !== 'audrey') return;
    const hand = hooks.myHand ? hooks.myHand() : null;
    relay(from, { k: 'peekans', ...(hand || { none: 1 }) });
  }

  /* ---------------- the helper sharing their whole screen with everyone ----------------
     The real screen (or a window or tab, whatever they pick in the browser's own picker), so documents they open
     can be shown. It goes up to the video server as one sharp picture; the referee checks the helper sign-in
     and marks them as sharing, with where the picture is on the server, and everyone else's page pulls it and
     shows it nearly full screen. The browser's own "Stop sharing" bar works too. */
  let sharingAll = false, starting = false, shareAsk = 0, shareTries = 0;
  const vid = () => A.video;
  function sendShare() { shareAsk = Date.now(); shareTries++; send({ t: 'share', on: true, key: cred.key, scr: vid() && vid().screenInfo() }); }
  async function startShare() {
    if (!cred || cred.role !== 'helper' || sharingAll || starting) return;
    if (!vid()) return toast('Join a table first, then share your screen.');
    starting = true;
    try { await vid().screenOn(); }
    catch (e) {
      starting = false;
      if (e && e.name === 'NotAllowedError') return toast('Screen sharing was cancelled.');
      return toast(e && e.message && /browser/.test(e.message) ? e.message : 'Your screen could not be shared.', 5000);
    }
    starting = false;
    sharingAll = true;
    vid().onScreenPub = () => { if (sharingAll && cred) { shareTries = 0; sendShare(); } };
    vid().onScreenEnd = () => stopShare();
    shareTries = 0; sendShare();
    boxKey = null; renderBox(); renderShare();
    if (hooks.closeSettings) hooks.closeSettings();
    toast('Everyone can see your screen now.');
  }
  function stopShare() {
    if (!sharingAll) return;
    sharingAll = false;
    if (vid()) vid().screenOff();
    send({ t: 'share', on: false });
    boxKey = null; renderBox(); renderShare();
  }

  // Everyone else: the shared screen, filling the window (or small in a corner), with a Full screen button.
  const shareEl = document.createElement('div');
  shareEl.id = 'shareView'; shareEl.hidden = true;
  shareEl.innerHTML = `<div class="shhead"><span class="shtitle"></span><button type="button" class="btn" data-sh="full">${ic('fit')}<span>Full screen</span></button><button type="button" class="btn" data-sh="size"></button></div>
    <div class="shstage"><div class="shnote">Connecting to the screen…</div><video class="shvid" autoplay playsinline muted hidden></video></div>`;
  document.body.appendChild(shareEl);
  const sVid = shareEl.querySelector('video'), sNote = shareEl.querySelector('.shnote'), fullBtn = shareEl.querySelector('[data-sh=full]');
  const canFull = !!(shareEl.requestFullscreen || shareEl.webkitRequestFullscreen);
  const isFull = () => (document.fullscreenElement || document.webkitFullscreenElement) === shareEl;
  let shareBig = true, shareFrom = null, shareTo = '';
  shareEl.addEventListener('click', e => {
    if (e.target.closest('[data-sh=full]')) {
      if (isFull()) (document.exitFullscreen || document.webkitExitFullscreen).call(document);
      else { shareBig = true; renderShare(); (shareEl.requestFullscreen || shareEl.webkitRequestFullscreen).call(shareEl); }
      return;
    }
    if (e.target.closest('[data-sh=size]') || (!shareBig && e.target.closest('.shstage'))) {
      if (isFull()) (document.exitFullscreen || document.webkitExitFullscreen).call(document);
      shareBig = !shareBig; renderShare();
    }
  });
  const onFull = () => { fullBtn.querySelector('span').textContent = isFull() ? 'Exit full screen' : 'Full screen'; };
  document.addEventListener('fullscreenchange', onFull);
  document.addEventListener('webkitfullscreenchange', onFull);
  // The helper's own reminder that they are sharing, with a Stop button.
  const mineEl = document.createElement('div');
  mineEl.id = 'shareMine'; mineEl.hidden = true;
  mineEl.innerHTML = `<span>${ic('users')}Everyone can see your screen</span><button type="button" class="btn">Stop</button>`;
  mineEl.querySelector('button').addEventListener('click', () => stopShare());
  document.body.appendChild(mineEl);

  function showStream(stream) {
    if (sVid.srcObject !== stream) sVid.srcObject = stream;
    sVid.hidden = !stream; sNote.hidden = !!stream;
    if (stream) sVid.play().catch(() => {});
  }

  function renderShare() {
    const S = A.S;
    mineEl.hidden = !sharingAll;
    if (sharingAll) {
      // Ours didn't get marked as shared (the referee was busy, or we reconnected), or the referee doesn't have
      // where it is on the server yet: tell it again, a few times.
      const meP = S && S.players.find(p => p.pid === pid), info = vid() && vid().screenInfo();
      const stale = meP && (!meP.share || (info && (meP.share === true || meP.share.s !== info.s || meP.share.v !== info.v)));
      if (!stale) shareTries = 0;
      if (cred && meP && meP.on && stale && Date.now() - shareAsk > 3000 && shareTries < 6) sendShare();
    }
    const who = S && S.players.find(p => p.share && p.on && p.pid !== pid);
    const info = who && typeof who.share === 'object' ? who.share : null;
    const to = info ? info.s + '/' + info.v : '';
    if (vid()) {
      vid().onScreen = showStream;
      if (to !== shareTo) { shareTo = to; vid().watchScreen(info); }
    }
    if (!who) {
      shareFrom = null;
      if (isFull()) (document.exitFullscreen || document.webkitExitFullscreen).call(document);
      shareEl.hidden = true;
      return;
    }
    if (shareFrom !== who.pid) { shareFrom = who.pid; shareBig = true; }
    shareEl.hidden = false;
    shareEl.classList.toggle('small', !shareBig);
    fullBtn.hidden = !canFull || !shareBig;
    shareEl.querySelector('.shtitle').textContent = `${who.name} is sharing their screen`;
    shareEl.querySelector('[data-sh=size]').innerHTML = shareBig ? `${ic('close')}<span>Make small</span>` : `<span>Make big</span>`;
  }

  return {
    rx(from, m) {
      if (!m || typeof from !== 'string') return;
      if (m.k === 'hush') return void onHush(from, m);
      if (m.k === 'peek') return void onPeek(from, m);
      if (m.k === 'peekans') {
        if (!peekAsk || peekAsk.pid !== from || Date.now() - peekAsk.at > 15000) return;
        peekAsk = null;
        if (hooks.showPeek) hooks.showPeek(from, m);
      }
    },
    // The players changed: tidy the list, and follow who is sharing.
    state() {
      renderBox();
      renderShare();
    },
    leave() { stopShare(); shareTo = ''; renderShare(); },
    render: renderBox,
    role: () => (cred ? cred.role : null),
    cred: () => (cred ? { key: cred.key } : null),   // for messages the referee checks the sign-in on
    peek,
  };
}
