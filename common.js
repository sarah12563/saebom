// 세 화면이 같이 쓰는 도구: 서버 호출, 반복 확인(폴링), 소리, 화면 꺼짐 방지.
window.SB = (() => {
  const cfg = window.SAEBOM_CONFIG || {};
  const NEAR = 7;            // 내 앞 이 팀 수 이하면 "곧 차례" (schema.sql의 near()와 같게)
  const FAR = 10;            // 내 앞 이 팀 수 초과면 천천히 확인
  const ready = !!(cfg.url && cfg.anonKey);

  async function rpc(name, args) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 8000);
    try {
      const res = await fetch(cfg.url.replace(/\/$/, '') + '/rest/v1/rpc/' + name, {
        method: 'POST',
        headers: { apikey: cfg.anonKey, 'Content-Type': 'application/json' },
        body: JSON.stringify(args || {}),
        signal: ctrl.signal,
        cache: 'no-store'
      });
      const text = await res.text();
      if (!res.ok) {
        const err = new Error(text || res.statusText);
        err.status = res.status;
        err.staffKey = /bad_staff_key/.test(text);
        throw err;
      }
      return JSON.parse(text);
    } finally {
      clearTimeout(timer);
    }
  }

  // 반복 확인. 화면이 숨겨지면 멈추고, 다시 보이면 즉시 확인.
  // tick()은 다음 간격(ms)을 돌려준다. 0이면 멈춤.
  function poller(tick) {
    let timer = null, busy = false, stopped = false;
    async function run() {
      clearTimeout(timer); timer = null;
      if (stopped || busy || document.hidden) return;
      busy = true;
      let next = 5000;
      try { next = await tick(); } catch (e) { next = 5000; }
      busy = false;
      if (!stopped && next > 0 && !document.hidden) timer = setTimeout(run, next);
    }
    document.addEventListener('visibilitychange', () => { if (!document.hidden) run(); });
    addEventListener('online', run);
    addEventListener('pageshow', run);
    return { now: run, stop() { stopped = true; clearTimeout(timer); }, start() { stopped = false; run(); } };
  }

  // 소리: 브라우저는 사용자가 한 번 눌러야 소리를 허락하므로, 탭할 때마다 깨워 둔다.
  // 아이폰(iOS 17+)은 audioSession을 playback으로 두면 무음 스위치와 상관없이 소리가 난다.
  let ac = null;
  function unlockAudio() {
    try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch (e) {}
    try {
      ac = ac || new (window.AudioContext || window.webkitAudioContext)();
      if (ac.state !== 'running') ac.resume();
      const b = ac.createBuffer(1, 1, 22050), s = ac.createBufferSource();
      s.buffer = b; s.connect(ac.destination); s.start(0);
    } catch (e) {}
  }
  ['pointerdown', 'touchend', 'click', 'keydown'].forEach(ev => addEventListener(ev, unlockAudio, { passive: true }));
  function audioOn() { return !!ac && ac.state === 'running'; }
  function ding(times) {
    try {
      unlockAudio();
      if (ac) {
        const t = ac.currentTime;
        const notes = [];
        for (let r = 0; r < (times || 1); r++) notes.push(r * 1.1, r * 1.1 + .3, r * 1.1 + .6);
        notes.forEach((d, i) => {
          const o = ac.createOscillator(), g = ac.createGain();
          o.frequency.value = i % 3 === 1 ? 1046 : 784;
          g.gain.setValueAtTime(.0001, t + d);
          g.gain.exponentialRampToValueAtTime(.35, t + d + .02);
          g.gain.exponentialRampToValueAtTime(.0001, t + d + .25);
          o.connect(g).connect(ac.destination); o.start(t + d); o.stop(t + d + .3);
        });
      }
    } catch (e) {}
    try { navigator.vibrate && navigator.vibrate([400, 200, 400, 200, 400]); } catch (e) {}
  }

  // 화면 꺼짐 방지(지원하는 기기만). 화면을 다시 보면 다시 요청.
  let lock = null, wantLock = false;
  async function keepAwake(on) {
    wantLock = on !== false;
    try {
      if (wantLock && !lock && navigator.wakeLock && !document.hidden) {
        lock = await navigator.wakeLock.request('screen');
        lock.addEventListener('release', () => { lock = null; });
      } else if (!wantLock && lock) { await lock.release(); lock = null; }
    } catch (e) { lock = null; }
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden && wantLock) keepAwake(true); });

  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const store = {
    get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch (e) {} },
    del(k) { try { localStorage.removeItem(k); } catch (e) {} }
  };
  const nums = (list, mine) => (list && list.length)
    ? list.map(n => `<span class="${n === mine ? 'me' : ''}">${esc(n)}</span>`).join('')
    : '<i>—</i>';
  // 현황판: 가게 안으로 들어올 번호(호출됨) / 가게 앞에서 기다릴 번호(곧 차례)
  const board = (b, mine) => `<div class="col"><b>지금 가게 안으로 들어오세요</b><p class="sub2">번호 화면을 직원에게 보여주세요</p><div class="nums">${nums(b && b.called, mine)}</div></div>
    <div class="next"><b>곧 차례! 가게 앞에서 기다려 주세요</b><div class="nums">${nums(b && b.next, mine)}</div></div>`;
  return { cfg, ready, NEAR, FAR, rpc, poller, ding, unlockAudio, audioOn, keepAwake, esc, store, board };
})();
