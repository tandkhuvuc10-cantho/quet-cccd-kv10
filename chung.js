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

/* Bộ đọc ZXing (WebAssembly): nhanh và nhạy hơn jsQR, đọc được mã nghiêng, xoay ngang, mã nhỏ. jsQR chỉ là dự phòng. */
let _zx = null, _jsqr = null;
function taiZX() {
  return _zx = _zx || import('https://cdn.jsdelivr.net/npm/zxing-wasm@3.1.9/dist/es/reader/index.js')
    .then(async m => { await m.prepareZXingModule({ fireImmediately: true }); return m; })
    .catch(() => { _zx = null; return null; });
}
function taiJsQR() {
  if (window.jsQR) return Promise.resolve();
  if (_jsqr) return _jsqr;
  return _jsqr = new Promise((res, rej) => { const s = document.createElement('script'); s.src = 'https://cdn.jsdelivr.net/npm/jsqr@1.4.0/dist/jsQR.js'; s.onload = res; s.onerror = () => { _jsqr = null; rej(new Error('Không tải được bộ đọc mã QR.')); }; document.head.appendChild(s); });
}
async function boDocCoSan() {
  try { if ('BarcodeDetector' in window && (await BarcodeDetector.getSupportedFormats()).includes('qr_code')) return new BarcodeDetector({ formats: ['qr_code'] }); } catch (e) {}
  return null;
}
/* Đọc 1 khung ảnh (ImageData), trả về thông tin căn cước hoặc null */
async function giaiMa(zx, im, dao) {
  if (zx) {
    const rs = await zx.readBarcodes(im, { formats: ['QRCode'], tryHarder: true, tryRotate: true, tryDownscale: true, tryInvert: !!dao, maxNumberOfSymbols: 4 });
    for (const r of rs) { const i = docCccd(r.text); if (i) return i; }
    return null;
  }
  const r = window.jsQR && window.jsQR(im.data, im.width, im.height, { inversionAttempts: dao ? 'attemptBoth' : 'dontInvert' });
  return r ? docCccd(r.data) : null;
}
/* Nạp sẵn bộ đọc ngay khi mở trang để bật camera là quét được liền */
taiZX();

/* Bật camera sau, tự nhận mã QR căn cước liên tục. Gọi onFound(info) khi đọc được. */
class MayQuet {
  constructor(video, onFound) { this.v = video; this.onFound = onFound; this.stream = null; this.bd = null; this.zx = null; this.dang = false; this.luot = 0; this.n = 0; this.cv = document.createElement('canvas'); this.cx = this.cv.getContext('2d', { willReadFrequently: true }); }
  async batDau() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) throw new Error('Trình duyệt không hỗ trợ camera. Dùng nút “Chụp ảnh mã QR”.');
    this.dung();
    const luot = this.luot;
    let st;
    try {
      st = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { ideal: 30 } }, audio: false });
    } catch (e) {
      throw new Error(e && e.name === 'NotAllowedError' ? 'Chưa cho phép dùng camera. Bấm biểu tượng ổ khóa trên thanh địa chỉ, cho phép Camera rồi tải lại trang.' : 'Không mở được camera: ' + (e.message || e.name || e));
    }
    if (luot !== this.luot) { st.getTracks().forEach(t => t.stop()); return; }
    this.stream = st;
    this.v.srcObject = st; this.v.setAttribute('playsinline', ''); this.v.muted = true;
    try { await this.v.play(); } catch (e) {}
    await this.chinhCamera(st.getVideoTracks()[0]);
    [this.bd, this.zx] = await Promise.all([boDocCoSan(), taiZX()]);
    if (!this.bd && !this.zx) await taiJsQR();
    if (luot !== this.luot) return;
    this.dang = true; this.vong(luot);
  }
  /* Lấy nét liên tục; phóng nhẹ để không phải đưa thẻ quá sát (quá sát thì camera không lấy nét được); đèn nếu máy có */
  async chinhCamera(tr) {
    let cap = {}; try { cap = tr.getCapabilities ? tr.getCapabilities() : {}; } catch (e) {}
    const dat = async o => { try { await tr.applyConstraints({ advanced: [o] }); } catch (e) {} };
    if (cap.focusMode && cap.focusMode.includes('continuous')) await dat({ focusMode: 'continuous' });
    if (cap.zoom && cap.zoom.max >= 1.5) await dat({ zoom: Math.max(cap.zoom.min || 1, 1.5) });
    const box = this.v.parentElement;
    box.classList.toggle('ngang', this.v.videoWidth > this.v.videoHeight);
    let den = box.querySelector('.den'); if (den) den.remove();
    if (cap.torch) {
      den = document.createElement('button'); den.type = 'button'; den.className = 'btn den'; den.textContent = 'Bật đèn';
      let sang = false; den.onclick = async () => { sang = !sang; await dat({ torch: sang }); den.textContent = sang ? 'Tắt đèn' : 'Bật đèn'; };
      box.appendChild(den);
    }
  }
  dung() { this.luot++; this.dang = false; if (this.stream) { this.stream.getTracks().forEach(t => t.stop()); this.stream = null; } }
  /* Khung chẵn: vùng khung ngắm, giữ nguyên độ nét. Khung lẻ: toàn bộ hình, để thẻ đưa ngang qua ngoài khung vẫn bắt được. */
  layKhung(toanBo) {
    const v = this.v, W = v.videoWidth, H = v.videoHeight, doc = H > W;
    const sw = toanBo ? W : Math.round(W * (doc ? 1 : 0.7)), sh = toanBo ? H : Math.round(H * (doc ? 0.5 : 0.9));
    const z = Math.min(1, (this.zx ? 1920 : 1100) / Math.max(sw, sh)), w = Math.round(sw * z), h = Math.round(sh * z);
    if (this.cv.width !== w || this.cv.height !== h) { this.cv.width = w; this.cv.height = h; }
    this.cx.drawImage(v, (W - sw) / 2, (H - sh) / 2, sw, sh, 0, 0, w, h);
    return this.cx.getImageData(0, 0, w, h);
  }
  async vong(luot) {
    if (!this.dang || luot !== this.luot) return;
    const v = this.v;
    if (v.readyState >= 2 && v.videoWidth) {
      let info = null;
      try { if (this.zx || window.jsQR) info = await giaiMa(this.zx, this.layKhung(this.n++ % 2 === 1), false); } catch (e) {}
      if (!info && this.bd) { try { for (const x of await this.bd.detect(v)) { info = docCccd(x.rawValue); if (info) break; } } catch (e) {} }
      if (info && this.dang && luot === this.luot) { this.dung(); bao(); this.onFound(info); return; }
    }
    /* Chờ đúng khung hình mới của camera rồi đọc ngay, không nghỉ cố định như trước */
    if (v.requestVideoFrameCallback) v.requestVideoFrameCallback(() => this.vong(luot)); else setTimeout(() => this.vong(luot), 15);
  }
}

/* Dự phòng: đọc mã QR từ ảnh chụp */
async function docAnh(file) {
  const [bd, zx] = await Promise.all([boDocCoSan(), taiZX()]);
  const img = await new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = () => rej(new Error('Không mở được ảnh.')); im.src = URL.createObjectURL(file); });
  try {
    if (bd) { try { for (const x of await bd.detect(img)) { const i = docCccd(x.rawValue); if (i) return i; } } catch (e) {} }
    if (!zx) await taiJsQR();
    const cv = document.createElement('canvas'), cx = cv.getContext('2d', { willReadFrequently: true });
    const vung = [[0, 0, 1, 1], [0.4, 0, 0.6, 0.6], [0.5, 0, 0.5, 0.5], [0.25, 0.25, 0.5, 0.5], [0, 0, 0.6, 0.6]];
    for (const m of [1400, 2000, 1000, 700]) for (const [x, y, w, h] of vung) {
      const sw = img.width * w, sh = img.height * h, z = Math.min(1, m / Math.max(sw, sh));
      cv.width = Math.round(sw * z); cv.height = Math.round(sh * z);
      cx.drawImage(img, img.width * x, img.height * y, sw, sh, 0, 0, cv.width, cv.height);
      const i = await giaiMa(zx, cx.getImageData(0, 0, cv.width, cv.height), true);
      if (i) return i;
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
