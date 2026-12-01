'use strict';

const CHUNK = 64 * 1024;            // 64 KB slices
const HIGH_WATER = 2 * 1024 * 1024; // pause reading above 2 MB buffered
const LOW_WATER = 512 * 1024;       // bufferedamountlow fires below 512 KB
const RX_PAUSE = 16 * 1024 * 1024;  // receiver asks sender to pause if disk writes lag this far behind
const RX_RESUME = 4 * 1024 * 1024;
const BLOB_FLUSH = 32 * 1024 * 1024; // fallback path: fold chunks into Blobs this often
const ICE = { iceServers: [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
] };

const $ = (id) => document.getElementById(id);
let ws, pc, dc, role = null, roomId;
let dcOpen = false, closedByUs = false, fatal = false, retries = 0;
let heartbeat, wakeTimer, sigQueue = Promise.resolve();
let selectedFile = null, tx = null, rx = null, wakeLock = null;

// ---------- helpers ----------
const fmtBytes = (n) => {
  const u = ['B', 'KB', 'MB', 'GB', 'TB']; let i = 0;
  while (n >= 1024 && i < u.length - 1) { n /= 1024; i++; }
  return n.toFixed(i ? 1 : 0) + ' ' + u[i];
};
const fmtTime = (s) => {
  if (!isFinite(s) || s < 0) return '–';
  s = Math.round(s);
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  return (h ? h + 'h ' : '') + (h || m ? m + 'm ' : '') + sec + 's';
};
function setStatus(text, kind = 'secondary', spinner = false) {
  $('status').className = `alert alert-${kind} d-flex align-items-center gap-2`;
  $('status').firstElementChild.classList.toggle('d-none', !spinner);
  $('statusText').textContent = text;
}
const sendCtl = (o) => { if (dc && dc.readyState === 'open') dc.send(JSON.stringify(o)); };
const sendSig = (o) => { if (ws && ws.readyState === 1) ws.send(JSON.stringify(o)); };

// ---------- room id ----------
function getRoomId() {
  const m = location.pathname.match(/^\/([A-Za-z0-9_-]{4,64})$/);
  if (m) return m[1];
  const alphabet = 'abcdefghijkmnpqrstuvwxyz23456789';
  const rnd = crypto.getRandomValues(new Uint8Array(8));
  const id = Array.from(rnd, (b) => alphabet[b % alphabet.length]).join('');
  history.replaceState(null, '', '/' + id);
  return id;
}

// ---------- wake lock ----------
const transferActive = () => !!((tx && tx.streaming) || (rx && rx.active));
async function startWake() {
  if (!$('wakeToggle').checked || !('wakeLock' in navigator) || wakeLock) return;
  try {
    wakeLock = await navigator.wakeLock.request('screen');
    wakeLock.addEventListener('release', () => { wakeLock = null; });
  } catch (e) { console.warn('Wake lock failed', e); }
}
function stopWake() { if (wakeLock) { wakeLock.release().catch(() => {}); wakeLock = null; } }
if (!('wakeLock' in navigator)) {
  $('wakeToggle').disabled = true; $('wakeNote').textContent = '(not supported in this browser)';
}
$('wakeToggle').addEventListener('change', () => {
  if (!$('wakeToggle').checked) stopWake(); else if (transferActive()) startWake();
});
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && transferActive()) startWake();
});

// ---------- progress / speed / ETA ----------
const stats = { timer: null, lastT: 0, lastB: 0, speed: 0, total: 0, getDone: null };
function startStats(total, getDone) {
  stopStats();
  Object.assign(stats, { total, getDone, lastT: performance.now(), lastB: 0, speed: 0 });
  $('transferCard').classList.remove('d-none');
  renderStats(0);
  stats.timer = setInterval(() => {
    const now = performance.now(), done = stats.getDone();
    const inst = (done - stats.lastB) / ((now - stats.lastT) / 1000);
    stats.speed = stats.speed ? stats.speed * 0.7 + inst * 0.3 : inst;
    stats.lastT = now; stats.lastB = done;
    renderStats(done);
  }, 400);
}
function renderStats(done) {
  const pct = stats.total ? Math.min(100, (done / stats.total) * 100) : 100;
  $('bar').style.width = pct + '%';
  $('tPct').textContent = pct.toFixed(1) + '%';
  $('tBytes').textContent = `${fmtBytes(done)} / ${fmtBytes(stats.total)}`;
  $('tSpeed').textContent = (stats.speed / 1048576).toFixed(2) + ' MB/s';
  $('tEta').textContent = 'ETA ' + (stats.speed > 0 ? fmtTime((stats.total - done) / stats.speed) : '–');
}
function stopStats(final) {
  clearInterval(stats.timer); stats.timer = null;
  if (final) renderStats(stats.total);
}

// ---------- signaling ----------
function connect() {
  const proto = location.protocol === 'https:' ? 'wss://' : 'ws://';
  ws = new WebSocket(`${proto}${location.host}/ws/${roomId}`);
  clearTimeout(wakeTimer);
  wakeTimer = setTimeout(() => setStatus(
    'Waking up server… the free tier can take up to a minute after being idle.', 'warning', true), 3000);

  ws.onopen = () => {
    clearTimeout(wakeTimer); retries = 0;
    setStatus('Connected to server. Waiting for the other person…', 'info', true);
    clearInterval(heartbeat);
    heartbeat = setInterval(() => sendSig({ type: 'ping' }), 25000);
  };
  ws.onmessage = (ev) => {
    let m; try { m = JSON.parse(ev.data); } catch { return; }
    sigQueue = sigQueue.then(() => onSignal(m)).catch(console.error); // keep message order
  };
  ws.onclose = () => {
    clearTimeout(wakeTimer); clearInterval(heartbeat);
    if (closedByUs || dcOpen || fatal) return;
    retries++;
    setStatus('Connection to server lost. Retrying…', 'warning', true);
    setTimeout(connect, Math.min(1000 * retries, 5000));
  };
}
function closeSignaling() {
  closedByUs = true; clearInterval(heartbeat); clearTimeout(wakeTimer);
  if (ws) ws.close();
}

async function onSignal(m) {
  switch (m.type) {
    case 'joined': role = m.role; showRole(); break;
    case 'peer-joined': if (role === 'sender') await startOffer(); break;
    case 'offer':
      if (role !== 'receiver') break;
      resetPC(); makePC();
      await pc.setRemoteDescription(m.sdp);
      await pc.setLocalDescription(await pc.createAnswer());
      sendSig({ type: 'answer', sdp: pc.localDescription });
      break;
    case 'answer':
      if (pc && pc.signalingState === 'have-local-offer') await pc.setRemoteDescription(m.sdp);
      break;
    case 'ice-candidate':
      if (pc && m.candidate) { try { await pc.addIceCandidate(m.candidate); } catch (e) { console.warn(e); } }
      break;
    case 'peer-left':
      if (!dcOpen) { resetPC(); setStatus('The other person left. Waiting…', 'info', true); }
      break;
    case 'error': fatal = true; setStatus(m.message, 'danger'); break;
  }
}

// ---------- WebRTC ----------
function makePC() {
  pc = new RTCPeerConnection(ICE);
  pc.onicecandidate = (e) => { if (e.candidate) sendSig({ type: 'ice-candidate', candidate: e.candidate }); };
  pc.onconnectionstatechange = () => {
    if (pc && pc.connectionState === 'failed' && !dcOpen) {
      setStatus('Could not connect directly. A strict firewall or NAT may be blocking peer-to-peer traffic.', 'danger');
    }
  };
  pc.ondatachannel = (e) => setupDC(e.channel);
}
function resetPC() {
  if (dc) { dc.onopen = dc.onclose = dc.onmessage = null; try { dc.close(); } catch {} dc = null; }
  if (pc) { pc.onicecandidate = pc.onconnectionstatechange = pc.ondatachannel = null; try { pc.close(); } catch {} pc = null; }
}
async function startOffer() {
  resetPC(); makePC();
  setStatus('Peer found. Connecting…', 'info', true);
  setupDC(pc.createDataChannel('file', { ordered: true }));
  await pc.setLocalDescription(await pc.createOffer());
  sendSig({ type: 'offer', sdp: pc.localDescription });
}
function setupDC(ch) {
  dc = ch;
  dc.binaryType = 'arraybuffer';
  dc.bufferedAmountLowThreshold = LOW_WATER;
  dc.onopen = () => {
    dcOpen = true;
    closeSignaling(); // free the server as soon as the P2P link is up
    setStatus('Connected directly to the other browser.', 'success');
    maybeSendMeta();
  };
  dc.onclose = () => {
    dcOpen = false;
    if (tx || rx) abortLocal('Connection lost. Reload the page to start over.', 'danger');
    else setStatus('Peer disconnected. Reload the page to start a new session.', 'secondary');
  };
  dc.onmessage = (ev) => {
    if (typeof ev.data === 'string') { try { onControl(JSON.parse(ev.data)); } catch (e) { console.error(e); } }
    else onChunk(ev.data);
  };
}
function onControl(m) {
  switch (m.type) {
    case 'meta': offerIncoming(m); break;                 // receiver
    case 'accept': if (tx && !tx.streaming) streamFile(); break; // sender
    case 'decline': tx = null; setStatus('The receiver declined the file.', 'warning'); break;
    case 'pause': if (tx) tx.paused = true; break;
    case 'resume': if (tx) { tx.paused = false; if (tx.wake) tx.wake(); } break;
    case 'eof': finishReceive(); break;
    case 'done': senderDone(); break;
    case 'cancel': abortLocal('The other person cancelled the transfer.', 'warning'); break;
  }
}

// ---------- sender ----------
const dz = $('dropzone');
dz.addEventListener('click', () => $('fileInput').click());
dz.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); $('fileInput').click(); } });
$('fileInput').addEventListener('change', (e) => pickFile(e.target.files[0]));
['dragenter', 'dragover'].forEach((t) => dz.addEventListener(t, (e) => { e.preventDefault(); dz.classList.add('over'); }));
['dragleave', 'drop'].forEach((t) => dz.addEventListener(t, (e) => { e.preventDefault(); dz.classList.remove('over'); }));
dz.addEventListener('drop', (e) => pickFile(e.dataTransfer.files[0]));

function pickFile(f) {
  if (!f) return;
  if (tx) { setStatus('Finish or cancel the current transfer first.', 'warning'); return; }
  selectedFile = f;
  $('fileInfo').textContent = `Selected: ${f.name} (${fmtBytes(f.size)})`;
  $('fileInput').value = '';
  if (dcOpen) maybeSendMeta();
  else setStatus('File ready. It will be offered as soon as the receiver opens the link.', 'info', true);
}
function maybeSendMeta() {
  if (role !== 'sender' || !selectedFile || !dcOpen || tx) return;
  const file = selectedFile; selectedFile = null;
  tx = { file, sent: 0, paused: false, streaming: false, wake: null };
  sendCtl({ type: 'meta', name: file.name, size: file.size, mime: file.type || 'application/octet-stream' });
  setStatus(`Waiting for the receiver to accept “${file.name}”…`, 'info', true);
}
function waitDrain() {
  return new Promise((resolve) => {
    const done = () => {
      dc && dc.removeEventListener('bufferedamountlow', done);
      dc && dc.removeEventListener('close', done);
      resolve();
    };
    dc.addEventListener('bufferedamountlow', done);
    dc.addEventListener('close', done);
  });
}
async function streamFile() {
  const t = tx; t.streaming = true;
  $('tName').textContent = t.file.name;
  setStatus('Sending…', 'primary', true);
  startWake();
  startStats(t.file.size, () => Math.max(0, t.sent - (dc ? dc.bufferedAmount : 0)));
  try {
    while (t.sent < t.file.size) {
      if (tx !== t) return; // cancelled
      if (!dc || dc.readyState !== 'open') throw new Error('Connection lost');
      if (t.paused) { await new Promise((r) => { t.wake = r; }); continue; }
      if (dc.bufferedAmount > HIGH_WATER) { await waitDrain(); continue; }
      const buf = await t.file.slice(t.sent, t.sent + CHUNK).arrayBuffer();
      dc.send(buf);
      t.sent += buf.byteLength;
    }
    if (tx !== t) return;
    dc.send(JSON.stringify({ type: 'eof' }));
    setStatus('Waiting for the receiver to finish saving…', 'primary', true);
  } catch (e) { if (tx === t) abortLocal('Send failed: ' + e.message, 'danger'); }
}
function senderDone() {
  if (!tx) return;
  const name = tx.file.name;
  stopStats(true); stopWake(); tx = null;
  setStatus(`“${name}” was sent and saved. You can pick another file.`, 'success');
  maybeSendMeta();
}

// ---------- receiver ----------
function offerIncoming(m) {
  if (rx) return;
  rx = { meta: m, received: 0, pending: 0, paused: false, active: false, writable: null,
         chain: Promise.resolve(), chunks: [], chunkBytes: 0, parts: [] };
  $('offerName').textContent = m.name;
  $('offerSize').textContent = fmtBytes(m.size);
  const warn = $('offerWarn');
  if (!window.showSaveFilePicker) {
    warn.textContent = `This browser can't stream to disk, so the whole file (${fmtBytes(m.size)}) is held in memory before saving. ` +
      'Large files (roughly over 1–2 GB) may crash the tab, especially on phones. For 4 GB+ files use Chrome, Edge or Opera on a computer.';
    warn.classList.remove('d-none');
  } else warn.classList.add('d-none');
  $('acceptBtn').textContent = window.showSaveFilePicker ? 'Choose where to save' : 'Accept and download';
  $('offer').classList.remove('d-none');
  setStatus('The sender wants to send you a file.', 'info');
}
$('acceptBtn').addEventListener('click', async () => { // must run inside the click for showSaveFilePicker
  const r = rx; if (!r) return;
  if (window.showSaveFilePicker) {
    try {
      const handle = await window.showSaveFilePicker({ suggestedName: r.meta.name });
      r.writable = await handle.createWritable();
    } catch (e) {
      if (e.name === 'AbortError') return; // user closed the picker; keep the offer open
      console.warn('Save picker unavailable, using in-memory fallback', e);
    }
  }
  r.active = true;
  $('offer').classList.add('d-none');
  $('tName').textContent = r.meta.name;
  setStatus('Receiving…', 'primary', true);
  startWake();
  startStats(r.meta.size, () => r.received);
  sendCtl({ type: 'accept' });
});
$('declineBtn').addEventListener('click', () => {
  sendCtl({ type: 'decline' }); rx = null;
  $('offer').classList.add('d-none');
  setStatus('You declined the file.', 'secondary');
});
function onChunk(buf) {
  const r = rx; if (!r || !r.active) return;
  r.received += buf.byteLength;
  if (r.writable) {
    r.pending += buf.byteLength;
    r.chain = r.chain
      .then(() => (rx === r ? r.writable.write(buf) : null))
      .then(() => {
        r.pending -= buf.byteLength;
        if (r.paused && r.pending < RX_RESUME) { r.paused = false; sendCtl({ type: 'resume' }); }
      })
      .catch((e) => { if (rx === r) { sendCtl({ type: 'cancel' }); abortLocal('Disk write failed: ' + e.message, 'danger'); } });
    if (!r.paused && r.pending > RX_PAUSE) { r.paused = true; sendCtl({ type: 'pause' }); }
  } else {
    r.chunks.push(buf); r.chunkBytes += buf.byteLength;
    if (r.chunkBytes >= BLOB_FLUSH) { r.parts.push(new Blob(r.chunks)); r.chunks = []; r.chunkBytes = 0; }
  }
}
async function finishReceive() {
  const r = rx; if (!r || !r.active) return;
  try {
    await r.chain;
    if (rx !== r) return;
    if (r.received !== r.meta.size) throw new Error(`Size mismatch (${r.received} of ${r.meta.size} bytes)`);
    if (r.writable) await r.writable.close();
    else {
      const blob = new Blob([...r.parts, ...r.chunks], { type: r.meta.mime });
      const url = URL.createObjectURL(blob);
      const a = Object.assign(document.createElement('a'), { href: url, download: r.meta.name });
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    }
    stopStats(true); stopWake(); rx = null;
    sendCtl({ type: 'done' });
    setStatus(`Saved “${r.meta.name}”. Waiting for the next file if the sender picks one.`, 'success');
  } catch (e) { if (rx === r) { sendCtl({ type: 'cancel' }); abortLocal('Receive failed: ' + e.message, 'danger'); } }
}

// ---------- cancel / abort ----------
function abortLocal(msg, kind) {
  const r = rx;
  if (r && r.writable) r.writable.abort().catch(() => {});
  if (tx && tx.wake) tx.wake();
  tx = null; rx = null;
  stopStats(); stopWake();
  $('offer').classList.add('d-none');
  setStatus(msg, kind);
}
$('cancelBtn').addEventListener('click', () => {
  sendCtl({ type: 'cancel' });
  abortLocal('Transfer cancelled.', 'warning');
});

// ---------- UI wiring ----------
function showRole() {
  if (role === 'sender') {
    $('senderPanel').classList.remove('d-none');
    $('receiverPanel').classList.add('d-none');
    const link = `${location.origin}/${roomId}`;
    $('shareLink').value = link;
    if (!$('qr').childElementCount) new QRCode($('qr'), { text: link, width: 168, height: 168 });
    setStatus('Share the link or QR code. Waiting for the receiver…', 'info', true);
  } else {
    $('receiverPanel').classList.remove('d-none');
    $('senderPanel').classList.add('d-none');
    setStatus('Joined. Connecting to the sender…', 'info', true);
  }
}
$('copyBtn').addEventListener('click', async () => {
  const input = $('shareLink');
  try { await navigator.clipboard.writeText(input.value); }
  catch { input.select(); document.execCommand('copy'); }
  $('copyBtn').textContent = 'Copied';
  setTimeout(() => { $('copyBtn').textContent = 'Copy link'; }, 1500);
});
$('themeBtn').addEventListener('click', () => {
  const el = document.documentElement;
  el.setAttribute('data-bs-theme', el.getAttribute('data-bs-theme') === 'dark' ? 'light' : 'dark');
});
window.addEventListener('beforeunload', (e) => { if (transferActive()) { e.preventDefault(); e.returnValue = ''; } });

roomId = getRoomId();
connect();
