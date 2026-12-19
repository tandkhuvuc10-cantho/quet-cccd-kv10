/* Dùng chung cho trang quét cán bộ và trang công dân tự khai – TAND khu vực 10 - Cần Thơ */
const EXEC_URL = 'https://script.google.com/macros/s/AKfycbxG8jD4I4iS5pRX9j9v6CdLsXtpQziJqk2woWNdTcs5lbNuGO6m58oIOHP9TG52jXw/exec';

async function goiMayChu(action, p, token) {
  let r;
  try {
    const res = await fetch(EXEC_URL, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ action, p: p || {}, token: token || '' }) });
    r = await res.json();
  } catch (e) { throw new Error('Không kết nối được máy chủ. Kiểm tra mạng rồi thử lại.'); }
  if (r && r.ok) return r.data;
  const err = new Error(r && r.error ? r.error : 'Máy chủ không phản hồi.');
  err.auth = !!(r && r.auth);
  throw err;
}

/* Mã QR căn cước: số định danh|số CMND cũ|họ tên|ngày sinh ddmmyyyy|giới tính|nơi cư trú|ngày cấp ddmmyyyy */
function docCccd(t) {
  const a = String(t || '').split('|');
  if (a.length < 6 || !/^\d{12}$/.test(a[0])) return null;
  const d8 = s => /^\d{8}$/.test(s || '') ? s.slice(0, 2) + '/' + s.slice(2, 4) + '/' + s.slice(4) : '';
  return { cccd: a[0], cmnd: a[1] || '', hoTen: (a[2] || '').trim(), ngaySinh: d8(a[3]), namSinh: /^\d{8}$/.test(a[3] || '') ? a[3].slice(4) : '',
    gioiTinh: a[4] || '', diaChi: (a[5] || '').trim(), ngayCap: d8(a[6]) };
}

let _jsqr = null;
function taiJsQR() {
  if (window.jsQR) return Promise.resolve();
  if (_jsqr) return _jsqr;
  return _jsqr = new Promise((res, rej) => { const s = document.createElement('script'); s.src = 'https://cdn.jsdelivr.net/npm/jsqr@1.4.0/dist/jsQR.js'; s.onload = res; s.onerror = () => rej(new Error('Không tải được bộ đọc mã QR.')); document.head.appendChild(s); });
}
async function boDocCoSan() {
  try { if ('BarcodeDetector' in window && (await BarcodeDetector.getSupportedFormats()).includes('qr_code')) return new BarcodeDetector({ formats: ['qr_code'] }); } catch (e) {}
  return null;
}

/* Bật camera sau, tự nhận mã QR căn cước liên tục. Gọi onFound(info) khi đọc được. */
class MayQuet {
  constructor(video, onFound) { this.v = video; this.onFound = onFound; this.stream = null; this.bd = null; this.dang = false; this.cv = document.createElement('canvas'); this.cx = this.cv.getContext('2d', { willReadFrequently: true }); }
  async batDau() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) throw new Error('Trình duyệt không hỗ trợ camera. Dùng nút “Chụp ảnh mã QR”.');
    this.bd = await boDocCoSan();
    if (!this.bd) await taiJsQR();
    this.dung();
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false });
    } catch (e) {
      throw new Error(e && e.name === 'NotAllowedError' ? 'Chưa cho phép dùng camera. Bấm biểu tượng ổ khóa trên thanh địa chỉ, cho phép Camera rồi tải lại trang.' : 'Không mở được camera: ' + (e.message || e.name || e));
    }
    try { const tr = this.stream.getVideoTracks()[0], cap = tr.getCapabilities ? tr.getCapabilities() : {}; if (cap.focusMode && cap.focusMode.includes('continuous')) await tr.applyConstraints({ advanced: [{ focusMode: 'continuous' }] }); } catch (e) {}
    this.v.srcObject = this.stream; this.v.setAttribute('playsinline', ''); this.v.muted = true;
    try { await this.v.play(); } catch (e) {}
    this.dang = true; this.vong();
  }
  dung() { this.dang = false; if (this.stream) { this.stream.getTracks().forEach(t => t.stop()); this.stream = null; } }
  async vong() {
    if (!this.dang) return;
    const v = this.v;
    if (v.readyState >= 2 && v.videoWidth) {
      try {
        let txt = '';
        if (this.bd) { const r = await this.bd.detect(v); if (r && r.length) txt = r.map(x => x.rawValue).find(s => docCccd(s)) || ''; }
        else {
          /* jsQR: thử khung hình đầy đủ rồi vùng giữa phóng to (mã QR căn cước khá dày) */
          for (const [k, crop] of [[1100, 0], [900, 0.6]]) {
            const sw = v.videoWidth * (crop || 1), sh = v.videoHeight * (crop || 1), sx = (v.videoWidth - sw) / 2, sy = (v.videoHeight - sh) / 2;
            const z = Math.min(1, k / Math.max(sw, sh));
            this.cv.width = Math.round(sw * z); this.cv.height = Math.round(sh * z);
            this.cx.drawImage(v, sx, sy, sw, sh, 0, 0, this.cv.width, this.cv.height);
            const r = window.jsQR(this.cx.getImageData(0, 0, this.cv.width, this.cv.height).data, this.cv.width, this.cv.height, { inversionAttempts: 'dontInvert' });
            if (r && docCccd(r.data)) { txt = r.data; break; }
          }
        }
        const info = docCccd(txt);
        if (info && this.dang) { this.dung(); bao(); this.onFound(info); return; }
      } catch (e) {}
    }
    setTimeout(() => this.vong(), this.bd ? 120 : 60);
  }
}

/* Dự phòng: đọc mã QR từ ảnh chụp */
async function docAnh(file) {
  const bd = await boDocCoSan();
  const img = await new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = () => rej(new Error('Không mở được ảnh.')); im.src = URL.createObjectURL(file); });
  try {
    if (bd) { const r = await bd.detect(img); const s = (r || []).map(x => x.rawValue).find(x => docCccd(x)); if (s) return docCccd(s); }
    await taiJsQR();
    const cv = document.createElement('canvas'), cx = cv.getContext('2d', { willReadFrequently: true });
    const vung = [[0, 0, 1, 1], [0.4, 0, 0.6, 0.6], [0.5, 0, 0.5, 0.5], [0.25, 0.25, 0.5, 0.5], [0, 0, 0.6, 0.6]];
    for (const m of [1400, 1000, 2000, 700]) for (const [x, y, w, h] of vung) {
      const sw = img.width * w, sh = img.height * h, z = Math.min(1, m / Math.max(sw, sh));
      cv.width = Math.round(sw * z); cv.height = Math.round(sh * z);
      cx.drawImage(img, img.width * x, img.height * y, sw, sh, 0, 0, cv.width, cv.height);
      const r = window.jsQR(cx.getImageData(0, 0, cv.width, cv.height).data, cv.width, cv.height, { inversionAttempts: 'attemptBoth' });
      if (r && docCccd(r.data)) return docCccd(r.data);
    }
    return null;
  } finally { URL.revokeObjectURL(img.src); }
}

function bao() {
  try { navigator.vibrate && navigator.vibrate(120); } catch (e) {}
  try { const a = new (window.AudioContext || window.webkitAudioContext)(), o = a.createOscillator(), g = a.createGain(); o.frequency.value = 1150; g.gain.value = 0.12; o.connect(g); g.connect(a.destination); o.start(); setTimeout(() => { o.stop(); a.close(); }, 140); } catch (e) {}
}
function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
function an(s) { s = String(s || ''); return s.length > 4 ? '•'.repeat(s.length - 4) + s.slice(-4) : s; }
function $(s) { return document.querySelector(s); }
