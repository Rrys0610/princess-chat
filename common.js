const token = localStorage.getItem('wap_token') || sessionStorage.getItem('wap_token');
let currentUser = null;
let totalMembers = 0;
let socket = null;

const THEME_LABELS = {
  aurora: 'Cực quang',
  noel: 'Noel',
  tet: 'Tết',
  dark: 'Dark',
  light: 'Light'
};

const CROWN_SVG_FAVICON = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64'%3E%3Cdefs%3E%3ClinearGradient id='g' x1='0' y1='0' x2='1' y2='1'%3E%3Cstop offset='0%25' stop-color='%23ffe680'/%3E%3Cstop offset='50%25' stop-color='%23ffb830'/%3E%3Cstop offset='100%25' stop-color='%23ff6b9d'/%3E%3C/linearGradient%3E%3C/defs%3E%3Cpath fill='url(%23g)' stroke='%23fff6cc' stroke-width='2' stroke-linejoin='round' d='M10 46L6 20l15 11 11-17 11 17 15-11-4 26z'/%3E%3Crect x='10' y='48' width='44' height='7' rx='3.5' fill='%23ffb830' stroke='%23fff6cc' stroke-width='1.5'/%3E%3Ccircle cx='32' cy='11' r='3.5' fill='%23ff7eb6'/%3E%3Ccircle cx='6' cy='18' r='2.8' fill='%23ffe680'/%3E%3Ccircle cx='58' cy='18' r='2.8' fill='%23ffe680'/%3E%3Ccircle cx='32' cy='38' r='3.5' fill='%23ff5c93'/%3E%3C/svg%3E";

function ensureCrownFavicon() {
  let link = document.querySelector('link[rel="icon"]');
  if (!link) {
    link = document.createElement('link');
    link.rel = 'icon';
    link.type = 'image/svg+xml';
    document.head.appendChild(link);
  }
  link.href = CROWN_SVG_FAVICON;
}

function initThemeFxLayer() {
  if (document.getElementById('theme-fx-layer')) return;
  const layer = document.createElement('div');
  layer.id = 'theme-fx-layer';
  layer.className = 'theme-fx-layer';
  layer.setAttribute('aria-hidden', 'true');

  const starWrap = document.createElement('div');
  starWrap.className = 'theme-fx-star';
  starWrap.innerHTML = `
    <svg width="100%" height="100%" style="position:fixed;inset:0;">
      <circle cx="8%" cy="14%" r="1.6" fill="#fff" opacity="0.7"/>
      <circle cx="22%" cy="9%" r="1.3" fill="#8df7ff" opacity="0.8"/>
      <circle cx="72%" cy="13%" r="1.8" fill="#ffd1ef" opacity="0.75"/>
      <circle cx="91%" cy="22%" r="1.5" fill="#fff" opacity="0.65"/>
      <circle cx="14%" cy="68%" r="1.4" fill="#8df7ff" opacity="0.55"/>
      <circle cx="88%" cy="76%" r="1.7" fill="#fff" opacity="0.6"/>
    </svg>
  `;

  const snowWrap = document.createElement('div');
  snowWrap.className = 'theme-fx-snow';
  for (let i = 0; i < 14; i++) {
    const d = document.createElement('span');
    d.className = 'fx-drop';
    d.textContent = i % 2 === 0 ? '❄' : '•';
    d.style.left = (i * 7 + Math.random() * 5) + '%';
    d.style.color = '#ffffff';
    d.style.fontSize = (10 + (i % 4) * 3) + 'px';
    d.style.animationDuration = (7 + (i % 5) * 2) + 's';
    d.style.animationDelay = (-i * 0.9) + 's';
    snowWrap.appendChild(d);
  }

  const blossomWrap = document.createElement('div');
  blossomWrap.className = 'theme-fx-blossom';
  const petals = ['🌸', '🌼', '💮'];
  for (let i = 0; i < 12; i++) {
    const d = document.createElement('span');
    d.className = 'fx-drop';
    d.textContent = petals[i % petals.length];
    d.style.left = (i * 8 + Math.random() * 5) + '%';
    d.style.fontSize = (12 + (i % 3) * 3) + 'px';
    d.style.animationDuration = (8 + (i % 4) * 2) + 's';
    d.style.animationDelay = (-i * 1.1) + 's';
    blossomWrap.appendChild(d);
  }

  layer.append(starWrap, snowWrap, blossomWrap);
  document.body.prepend(layer);
}

function getSavedTheme() {
  const saved = localStorage.getItem('wap_theme');
  if (saved && THEME_LABELS[saved]) return saved;
  return 'aurora';
}

function applyTheme(theme) {
  if (!THEME_LABELS[theme]) theme = 'aurora';
  document.body.classList.remove('theme-aurora', 'theme-noel', 'theme-tet', 'theme-dark', 'light');
  if (theme === 'light') {
    document.body.classList.add('light');
  } else {
    document.body.classList.add('theme-' + theme);
  }
  localStorage.setItem('wap_theme', theme);
  const sel = document.getElementById('theme-select');
  if (sel) sel.value = theme;
  const ver = document.getElementById('theme-ver-label');
  if (ver) ver.textContent = `Version: 3.5.0 | ${THEME_LABELS[theme]}`;
}

function fmt(n) { return Number(n || 0).toLocaleString('vi-VN'); }
function genderIcon(g) { return g === 'Nam' ? '👨' : '👩'; }

function timeAgo(dateStr) {
  if (!dateStr) return 'Vừa xong';
  const sec = Math.max(0, Math.floor((Date.now() - new Date(dateStr).getTime()) / 1000));
  if (sec < 60) return 'Vừa xong';
  const mins = Math.floor(sec / 60);
  if (mins < 60) return `${mins} Phút Trước`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs} Giờ Trước`;
  return `${Math.floor(hrs / 24)} Ngày Trước`;
}

function renderAvatarEl(el, username, avatarUrl) {
  el.innerHTML = '';
  if (avatarUrl) {
    const img = document.createElement('img');
    img.src = avatarUrl;
    img.alt = username;
    img.onerror = () => { el.textContent = (username || '?').charAt(0).toUpperCase(); };
    el.appendChild(img);
  } else {
    el.textContent = (username || '?').charAt(0).toUpperCase();
  }
}

function updateBadge(id, count) {
  const el = document.getElementById(id);
  if (!el) return;
  if (count > 0) { el.textContent = count; el.classList.remove('hidden'); }
  else el.classList.add('hidden');
}

function updateMyBar() {
  if (!currentUser) return;
  document.getElementById('my-username').textContent = currentUser.nickname || currentUser.username;
  document.getElementById('my-gender-ico').textContent = genderIcon(currentUser.gender);
  document.getElementById('my-xu').textContent = fmt(currentUser.xu);
  document.getElementById('my-gold').textContent = fmt(currentUser.gold);
  document.getElementById('my-role').textContent = currentUser.role || 'Thành viên';
  document.getElementById('my-admin-badge').classList.toggle('hidden', currentUser.role !== 'Admin');
  document.getElementById('top-profile-link').href = '/profile?user=' + currentUser.memberId;
  renderAvatarEl(document.getElementById('my-avatar'), currentUser.username, currentUser.avatar);

  const adminLink = document.getElementById('sm-admin-link');
  if (adminLink) adminLink.classList.toggle('hidden', currentUser.role !== 'Admin');
}

function openModal(title, fn) {
  document.getElementById('modal-title').textContent = title;
  const body = document.getElementById('modal-body');
  body.innerHTML = '';
  if (typeof fn === 'string') body.innerHTML = fn; else fn(body);
  document.getElementById('modal-overlay').classList.add('open');
}

function closeModal() {
  document.getElementById('modal-overlay').classList.remove('open');
}

function openInfoModal(title, text) {
  openModal(title, (b) => {
    const p = document.createElement('p');
    p.style.lineHeight = '1.6';
    p.textContent = text;
    b.appendChild(p);
  });
}

function openSearchNickModal() {
  openModal('🔍 Tìm kiếm thành viên', (body) => {
    body.innerHTML = `
      <label style="color:var(--green);font-weight:600;">Nhập ID hoặc Tên nick đang online:</label>
      <input class="m-input" id="sm-search-val" placeholder="Ví dụ: 1 hoặc tên thành viên..." />
      <div id="sm-search-res" style="margin-bottom:10px;font-size:0.86rem;"></div>
      <button class="m-btn" id="sm-search-go" style="width:100%;">Tìm kiếm</button>
    `;
    const inp = document.getElementById('sm-search-val');
    const resBox = document.getElementById('sm-search-res');

    async function doSearch() {
      const q = inp.value.trim();
      if (!q) return;
      if (/^\d+$/.test(q)) {
        window.location.href = '/profile?user=' + encodeURIComponent(q);
        return;
      }
      resBox.textContent = 'Đang tìm...';
      try {
        const r = await fetch('/api/online', { headers: { Authorization: 'Bearer ' + token } });
        const d = await r.json();
        const matches = (d.users || []).filter(u => u.username.toLowerCase().includes(q.toLowerCase()));
        resBox.innerHTML = '';
        if (!matches.length) {
          resBox.style.color = '#f87171';
          resBox.textContent = 'Không tìm thấy nick này đang online. Thử nhập số ID để tìm kể cả khi offline!';
          return;
        }
        matches.forEach(u => {
          const row = document.createElement('div');
          row.className = 'list-row';
          row.style.cursor = 'pointer';
          row.textContent = `${genderIcon(u.gender)} ${u.username} [ID:${u.memberId}]`;
          row.onclick = () => { window.location.href = '/profile?user=' + u.memberId; };
          resBox.appendChild(row);
        });
      } catch {
        resBox.textContent = 'Lỗi tìm kiếm!';
      }
    }
    document.getElementById('sm-search-go').onclick = doSearch;
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') doSearch(); });
    setTimeout(() => inp.focus(), 50);
  });
}

function openShopModal() {
  openModal('🛒 Cửa hàng Quà tặng', (body) => {
    const items = [
      { icon: '🌹', name: 'Hoa hồng', price: 300 },
      { icon: '🎂', name: 'Bánh kem', price: 500 },
      { icon: '🧸', name: 'Gấu bông', price: 1000 },
      { icon: '👑', name: 'Vương miện', price: 3000 },
      { icon: '💍', name: 'Nhẫn kim cương', price: 5000 }
    ];
    body.innerHTML = `<div style="margin-bottom:10px;color:var(--text-sub);">Số dư hiện tại: <strong style="color:#facc15;">${fmt(currentUser ? currentUser.xu : 0)} Xu</strong></div>`;
    items.forEach(it => {
      const row = document.createElement('div');
      row.className = 'list-row';
      row.innerHTML = `<span>${it.icon} <strong>${it.name}</strong></span><span style="color:#facc15;font-weight:700;">${fmt(it.price)} Xu</span>`;
      body.appendChild(row);
    });
    const note = document.createElement('div');
    note.style.cssText = 'margin-top:12px;font-size:0.83rem;color:var(--green);';
    note.textContent = '💡 Vào Trang cá nhân của bạn bè bấm nút "🎁 Tặng quà" để mua và gửi tặng ngay!';
    body.appendChild(note);
  });
}

function compressImageFile(file, maxW = 800, maxH = 800) {
  return new Promise((resolve, reject) => {
    if (!file || !file.type.startsWith('image/')) {
      reject(new Error('Vui lòng chọn đúng định dạng file hình ảnh!'));
      return;
    }
    const objUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(objUrl);
      let w = img.width;
      let h = img.height;
      const ratio = Math.min(maxW / w, maxH / h, 1);
      w = Math.max(1, Math.round(w * ratio));
      h = Math.max(1, Math.round(h * ratio));

      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(img, 0, 0, w, h);

      let dataUrl = canvas.toDataURL('image/jpeg', 0.92);
      if (dataUrl.length > 420000) dataUrl = canvas.toDataURL('image/jpeg', 0.8);
      if (dataUrl.length > 420000) dataUrl = canvas.toDataURL('image/jpeg', 0.65);
      if (dataUrl.length > 440000) {
        reject(new Error('Ảnh quá lớn, vui lòng chọn ảnh khác nhẹ hơn.'));
        return;
      }
      resolve(dataUrl);
    };
    img.onerror = () => {
      URL.revokeObjectURL(objUrl);
      reject(new Error('Không thể đọc file ảnh này!'));
    };
    img.src = objUrl;
  });
}

function openImagePickerModal({ title = '📷 Tải ảnh lên', maxW = 800, maxH = 800, currentUrl = '', showCaption = false, onConfirm }) {
  let chosenImage = currentUrl || '';
  openModal(title, (body) => {
    body.innerHTML = `
      <div class="upload-actions">
        <label class="upload-btn">
          📁 Chọn từ máy
          <input type="file" id="pick-file" accept="image/*" style="display:none;" />
        </label>
        <label class="upload-btn">
          📸 Chụp ảnh ngay
          <input type="file" id="pick-cam" accept="image/*" capture="environment" style="display:none;" />
        </label>
      </div>
      <label style="color:var(--green);font-weight:600;font-size:0.84rem;">Hoặc dán link ảnh (nếu có):</label>
      <input class="m-input" id="pick-url" placeholder="https://..." />
      ${showCaption ? '<label style="color:var(--green);font-weight:600;font-size:0.84rem;">Lời nhắn kèm ảnh (tùy chọn):</label><input class="m-input" id="pick-caption" placeholder="Nhập nội dung..." />' : ''}
      <div class="img-preview-box" id="pick-preview-box"><img id="pick-preview-img" alt="Xem trước" /></div>
      <div id="pick-err" style="color:#f87171;font-size:0.84rem;margin-bottom:8px;"></div>
      <button class="m-btn" id="pick-ok" style="width:100%;">Xác nhận</button>
    `;

    const previewBox = document.getElementById('pick-preview-box');
    const previewImg = document.getElementById('pick-preview-img');
    const urlInput = document.getElementById('pick-url');
    const errEl = document.getElementById('pick-err');

    function showPreview(src) {
      if (src && (/^https?:\/\//i.test(src) || /^data:image\//i.test(src))) {
        previewImg.src = src;
        previewBox.style.display = 'block';
      } else {
        previewBox.style.display = 'none';
      }
    }

    if (chosenImage && /^https?:\/\//i.test(chosenImage)) urlInput.value = chosenImage;
    showPreview(chosenImage);

    async function handleFileSelect(e) {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      errEl.textContent = 'Đang xử lý ảnh...';
      try {
        chosenImage = await compressImageFile(file, maxW, maxH);
        urlInput.value = '';
        errEl.textContent = '';
        showPreview(chosenImage);
      } catch (err) {
        errEl.textContent = err.message;
      }
    }

    document.getElementById('pick-file').addEventListener('change', handleFileSelect);
    document.getElementById('pick-cam').addEventListener('change', handleFileSelect);
    urlInput.addEventListener('input', () => {
      chosenImage = urlInput.value.trim();
      errEl.textContent = '';
      showPreview(chosenImage);
    });

    document.getElementById('pick-ok').onclick = () => {
      if (!chosenImage) { errEl.textContent = 'Vui lòng chọn ảnh từ máy, chụp ảnh hoặc dán link!'; return; }
      if (!/^https?:\/\//i.test(chosenImage) && !/^data:image\//i.test(chosenImage)) {
        errEl.textContent = 'Đường dẫn ảnh không hợp lệ!';
        return;
      }
      const caption = showCaption ? document.getElementById('pick-caption').value.trim() : '';
      closeModal();
      if (onConfirm) onConfirm(chosenImage, caption);
    };
  });
}

function doLogout() {
  localStorage.removeItem('wap_token');
  sessionStorage.removeItem('wap_token');
  sessionStorage.removeItem('wap_bubble_dismissed');
  if (socket) socket.disconnect();
  window.location.replace('/');
}

let angelNavTimer = null;

function spawnAngelEffect(x, y) {
  if (!document.body) return;

  const root = document.createElement('div');
  root.className = 'angel-fx-root';
  root.style.left = x + 'px';
  root.style.top = y + 'px';

  const ring = document.createElement('div');
  ring.className = 'angel-halo-ring';

  const flyer = document.createElement('div');
  flyer.className = 'angel-flyer';
  flyer.innerHTML = `
    <svg width="48" height="48" viewBox="0 0 64 64" xmlns="http://www.w3.org/2000/svg">
      <ellipse cx="32" cy="11" rx="10" ry="3.2" fill="none" stroke="#fde047" stroke-width="2.6"/>
      <g class="angel-wing-l">
        <path d="M27 29 C14 17, 4 21, 7 32 C9 37, 17 38, 26 34 Z" fill="#ffffff" stroke="#bae6fd" stroke-width="1.2"/>
        <path d="M24 33 C14 33, 9 38, 13 42 C17 44, 22 40, 26 36 Z" fill="#f0f9ff" stroke="#bae6fd" stroke-width="1"/>
      </g>
      <g class="angel-wing-r">
        <path d="M37 29 C50 17, 60 21, 57 32 C55 37, 47 38, 38 34 Z" fill="#ffffff" stroke="#bae6fd" stroke-width="1.2"/>
        <path d="M40 33 C50 33, 55 38, 51 42 C47 44, 42 40, 38 36 Z" fill="#f0f9ff" stroke="#bae6fd" stroke-width="1"/>
      </g>
      <path d="M25 29 Q32 26 39 29 L43 49 Q32 53 21 49 Z" fill="#e0f2fe" stroke="#ffffff" stroke-width="1.3"/>
      <path d="M28 32 Q32 35 36 32" fill="none" stroke="#fde047" stroke-width="1.6" stroke-linecap="round"/>
      <circle cx="32" cy="22" r="8.2" fill="#fde68a"/>
      <circle cx="32" cy="23.5" r="7.2" fill="#fff1e6"/>
      <circle cx="29.3" cy="23.2" r="1.2" fill="#1e293b"/>
      <circle cx="34.7" cy="23.2" r="1.2" fill="#1e293b"/>
      <ellipse cx="27.2" cy="25.5" rx="1.7" ry="1" fill="#f9a8d4"/>
      <ellipse cx="36.8" cy="25.5" rx="1.7" ry="1" fill="#f9a8d4"/>
      <path d="M30 26.2 Q32 28 34 26.2" fill="none" stroke="#be185d" stroke-width="1.1" stroke-linecap="round"/>
    </svg>
  `;

  root.append(ring, flyer);

  const symbols = ['✨', '✦', '🪶', '💫', '🤍', '⭐', '✧'];
  const colors = ['#fde047', '#f9a8d4', '#bae6fd', '#ffffff', '#a7f3d0'];
  for (let i = 0; i < 7; i++) {
    const p = document.createElement('span');
    p.className = 'angel-particle';
    p.textContent = symbols[i % symbols.length];
    p.style.color = colors[i % colors.length];
    const angle = (-Math.PI * 0.9) + (i / 6) * (Math.PI * 0.8) + (Math.random() - 0.5) * 0.35;
    const dist = 26 + Math.random() * 32;
    p.style.setProperty('--tx', Math.round(Math.cos(angle) * dist) + 'px');
    p.style.setProperty('--ty', Math.round(Math.sin(angle) * dist - 14) + 'px');
    p.style.setProperty('--rot', Math.round((Math.random() - 0.5) * 90) + 'deg');
    p.style.animationDelay = (i * 0.025) + 's';
    root.appendChild(p);
  }

  document.body.appendChild(root);
  setTimeout(() => root.remove(), 920);
}

function initAngelClickEffect() {
  if (window.__angelClickBound) return;
  window.__angelClickBound = true;

  document.addEventListener('click', (e) => {
    const target = e.target && e.target.closest ? e.target.closest('a, button, .room-card, .story-card, .conv-row') : null;
    if (!target || target.disabled) return;

    let x = e.clientX;
    let y = e.clientY;
    if (!x && !y) {
      const rect = target.getBoundingClientRect();
      x = rect.left + rect.width / 2;
      y = rect.top + rect.height / 2;
    }
    spawnAngelEffect(x, y);

    if (
      target.tagName === 'A' &&
      !e.defaultPrevented &&
      e.button === 0 &&
      !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey &&
      target.target !== '_blank' &&
      !target.hasAttribute('download')
    ) {
      const rawHref = (target.getAttribute('href') || '').trim();
      if (!rawHref || rawHref.startsWith('#') || /^(javascript|mailto|tel):/i.test(rawHref)) return;
      try {
        const dest = new URL(target.href, window.location.href);
        if (dest.origin !== window.location.origin) return;
        if (dest.pathname === window.location.pathname && dest.search === window.location.search && dest.hash) return;
        e.preventDefault();
        clearTimeout(angelNavTimer);
        angelNavTimer = setTimeout(() => {
          window.location.href = dest.href;
        }, 380);
      } catch {}
    }
  });
}

let bubbleState = { count: 0, partnerId: null, partnerName: '' };
let previewTimer = null;

function initChatBubble() {
  if (document.getElementById('panda-bubble')) return;

  const bubble = document.createElement('div');
  bubble.id = 'panda-bubble';
  bubble.className = 'panda-bubble';
  bubble.title = 'Bấm để mở tin nhắn · Kéo xuống dưới để xóa';
  bubble.innerHTML = `
    <svg width="46" height="46" viewBox="0 0 64 64" xmlns="http://www.w3.org/2000/svg">
      <circle cx="16" cy="17" r="9" fill="#1e293b"/>
      <circle cx="48" cy="17" r="9" fill="#1e293b"/>
      <circle cx="16" cy="17" r="4" fill="#fbcfe8"/>
      <circle cx="48" cy="17" r="4" fill="#fbcfe8"/>
      <ellipse cx="32" cy="35" rx="22" ry="20" fill="#ffffff"/>
      <ellipse cx="22" cy="33" rx="6.5" ry="7.8" transform="rotate(-18 22 33)" fill="#1e293b"/>
      <ellipse cx="42" cy="33" rx="6.5" ry="7.8" transform="rotate(18 42 33)" fill="#1e293b"/>
      <circle cx="23" cy="32" r="2.3" fill="#ffffff"/>
      <circle cx="41" cy="32" r="2.3" fill="#ffffff"/>
      <circle cx="24" cy="31" r="0.9" fill="#38bdf8"/>
      <circle cx="40" cy="31" r="0.9" fill="#38bdf8"/>
      <ellipse cx="15" cy="41" rx="4.2" ry="2.5" fill="#f9a8d4"/>
      <ellipse cx="49" cy="41" rx="4.2" ry="2.5" fill="#f9a8d4"/>
      <ellipse cx="32" cy="39" rx="3.2" ry="2.2" fill="#1e293b"/>
      <path d="M27 43 Q32 47 37 43" fill="none" stroke="#1e293b" stroke-width="2" stroke-linecap="round"/>
    </svg>
    <span class="panda-badge" id="panda-badge">1</span>
  `;

  const preview = document.createElement('div');
  preview.id = 'panda-preview';
  preview.className = 'panda-preview';

  const trash = document.createElement('div');
  trash.id = 'bubble-trash-zone';
  trash.className = 'bubble-trash-zone';
  trash.textContent = '✕';

  document.body.append(preview, trash, bubble);

  let pos = { side: 'right', top: Math.round(window.innerHeight * 0.65) };
  try {
    const saved = JSON.parse(localStorage.getItem('wap_bubble_pos') || 'null');
    if (saved && typeof saved.top === 'number') pos = saved;
  } catch {}

  function applyEdgePosition(side, topVal) {
    const clampedTop = Math.max(58, Math.min(window.innerHeight - 90, topVal));
    const leftVal = side === 'left' ? 10 : Math.max(10, window.innerWidth - 70);
    bubble.style.left = leftVal + 'px';
    bubble.style.top = clampedTop + 'px';
    pos = { side, top: clampedTop };
  }
  applyEdgePosition(pos.side, pos.top);
  window.addEventListener('resize', () => applyEdgePosition(pos.side, pos.top));

  let isDragging = false;
  let hasMoved = false;
  let startX = 0, startY = 0, offsetX = 0, offsetY = 0;

  bubble.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    isDragging = true;
    hasMoved = false;
    startX = e.clientX;
    startY = e.clientY;
    const rect = bubble.getBoundingClientRect();
    offsetX = e.clientX - rect.left;
    offsetY = e.clientY - rect.top;
    bubble.style.transition = 'none';
    try { bubble.setPointerCapture(e.pointerId); } catch {}
  });

  bubble.addEventListener('pointermove', (e) => {
    if (!isDragging) return;
    const dx = e.clientX - startX;
    const dy = e.clientY - startY;
    if (!hasMoved && Math.hypot(dx, dy) > 6) {
      hasMoved = true;
      trash.classList.add('show');
      preview.classList.remove('show');
    }
    if (!hasMoved) return;

    const newLeft = Math.max(4, Math.min(window.innerWidth - 64, e.clientX - offsetX));
    const newTop = Math.max(4, Math.min(window.innerHeight - 64, e.clientY - offsetY));
    bubble.style.left = newLeft + 'px';
    bubble.style.top = newTop + 'px';

    const centerY = newTop + 30;
    const inTrashZone = centerY >= window.innerHeight - 105;
    trash.classList.toggle('active', inTrashZone);
    bubble.classList.toggle('near-trash', inTrashZone);
  });

  function endDrag(e) {
    if (!isDragging) return;
    isDragging = false;
    bubble.style.transition = '';

    if (!hasMoved) {
      if (e && e.clientX) spawnAngelEffect(e.clientX, e.clientY);
      setTimeout(() => {
        window.location.href = bubbleState.partnerId ? ('/mail?user=' + bubbleState.partnerId) : '/mail';
      }, 320);
      return;
    }

    const shouldDelete = trash.classList.contains('active');
    trash.classList.remove('show', 'active');
    bubble.classList.remove('near-trash');

    if (shouldDelete) {
      bubble.classList.remove('visible');
      sessionStorage.setItem('wap_bubble_dismissed', String(bubbleState.count));
    } else {
      const rect = bubble.getBoundingClientRect();
      const side = (rect.left + rect.width / 2) < window.innerWidth / 2 ? 'left' : 'right';
      applyEdgePosition(side, rect.top);
      localStorage.setItem('wap_bubble_pos', JSON.stringify(pos));
    }
  }

  bubble.addEventListener('pointerup', endDrag);
  bubble.addEventListener('pointercancel', endDrag);
}

function showChatBubble({ count, partnerId, partnerName, previewText }) {
  const bubble = document.getElementById('panda-bubble');
  const badge = document.getElementById('panda-badge');
  const preview = document.getElementById('panda-preview');
  if (!bubble || !badge) return;

  bubbleState = { count: count || 1, partnerId, partnerName: partnerName || '' };
  badge.textContent = count > 99 ? '99+' : count;
  bubble.classList.add('visible');
  bubble.classList.remove('pop');
  void bubble.offsetWidth;
  bubble.classList.add('pop');

  if (preview && previewText) {
    const rect = bubble.getBoundingClientRect();
    preview.textContent = `${partnerName ? partnerName + ': ' : ''}${previewText}`;
    preview.style.top = Math.max(10, rect.top + 12) + 'px';
    if (rect.left > window.innerWidth / 2) {
      preview.style.right = (window.innerWidth - rect.left + 8) + 'px';
      preview.style.left = 'auto';
    } else {
      preview.style.left = (rect.right + 8) + 'px';
      preview.style.right = 'auto';
    }
    preview.classList.add('show');
    clearTimeout(previewTimer);
    previewTimer = setTimeout(() => preview.classList.remove('show'), 3200);
  }
}

function hideChatBubble() {
  const bubble = document.getElementById('panda-bubble');
  const preview = document.getElementById('panda-preview');
  if (bubble) bubble.classList.remove('visible');
  if (preview) preview.classList.remove('show');
}

function renderSharedLayout(activeTab) {
  ensureCrownFavicon();
  initThemeFxLayer();

  const headerEl = document.getElementById('wap-header');
  if (headerEl) {
    headerEl.innerHTML = `
      <div class="menu-backdrop" id="menu-backdrop"></div>
      <div class="box">
        <div class="banner">
          <a href="/home" class="site-logo">
            <svg class="crown-logo-ico" viewBox="0 0 64 64" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
              <defs>
                <linearGradient id="crownBrandGrad" x1="0" y1="0" x2="1" y2="1">
                  <stop offset="0%" stop-color="#fff0a6"/>
                  <stop offset="50%" stop-color="#ffbe3b"/>
                  <stop offset="100%" stop-color="#ff6ca3"/>
                </linearGradient>
              </defs>
              <path fill="url(#crownBrandGrad)" stroke="#fff7d6" stroke-width="2.2" stroke-linejoin="round" d="M10 46L6 21l15 11 11-18 11 18 15-11-4 25z"/>
              <rect x="10" y="48" width="44" height="7" rx="3.5" fill="#ffbe3b" stroke="#fff7d6" stroke-width="1.6"/>
              <circle cx="32" cy="10" r="3.8" fill="#ff7eb6"/>
              <circle cx="6" cy="18" r="3" fill="#fff0a6"/>
              <circle cx="58" cy="18" r="3" fill="#fff0a6"/>
              <circle cx="32" cy="38" r="3.6" fill="#ff4d8d"/>
            </svg>
            <span class="site-logo-text">PRINCESS</span>
          </a>
          <div class="site-slogan">
            <span class="c-pink">Wap</span> <span class="c-green">chat</span> -
            <span class="c-blue">Kết</span> <span class="c-orange">bạn</span> -
            <span class="c-pink">Giải</span> <span class="c-cyan">trí</span>
          </div>
        </div>

        <div class="nav-wrap">
          <div class="icon-nav">
            <a href="/home" class="icon-nav-item ${activeTab === 'home' ? 'active' : ''}">
              <span class="ico">🏠</span><span class="lbl">Home</span>
            </a>
            <a href="/online" class="icon-nav-item ${activeTab === 'online' ? 'active' : ''}">
              <span class="ico">👥<span class="badge-red" id="badge-online">1</span></span><span class="lbl">Trực tuyến</span>
            </a>
            <a href="/feed" class="icon-nav-item ${activeTab === 'feed' ? 'active' : ''}">
              <span class="ico">📋</span><span class="lbl">Bảng tin</span>
            </a>
            <a href="/notifications" class="icon-nav-item ${activeTab === 'notifs' ? 'active' : ''}">
              <span class="ico">🔔<span class="badge-red hidden" id="badge-notifs">0</span></span><span class="lbl">Thông báo</span>
            </a>
            <a href="/mail" class="icon-nav-item ${activeTab === 'mail' ? 'active' : ''}">
              <span class="ico">✉️<span class="badge-red hidden" id="badge-mails">0</span></span><span class="lbl">Tin nhắn</span>
            </a>
            <button type="button" class="icon-nav-item ${activeTab === 'menu' ? 'active' : ''}" id="btn-top-menu">
              <span class="ico" id="top-menu-ico">☰</span><span class="lbl">Menu</span>
            </button>
          </div>

          <div class="side-menu-panel" id="side-menu-panel">
            <div class="sm-group">
              <a href="/profile" class="sm-item"><span class="sm-ico">👤</span><span>Trang cá nhân</span></a>
              <button type="button" class="sm-item" id="sm-search-btn"><span class="sm-ico">🔍</span><span>Tìm kiếm nick</span></button>
              <a href="/friends" class="sm-item"><span class="sm-ico">👥</span><span>Bạn bè</span></a>
            </div>
            <div class="sm-spacer"></div>
            <div class="sm-group">
              <button type="button" class="sm-item" id="sm-shop-btn"><span class="sm-ico">🛒</span><span>Cửa hàng</span></button>
              <a href="/diendan" class="sm-item"><span class="sm-ico">💬</span><span>Diễn đàn</span></a>
              <a href="/home#chat-section" class="sm-item" id="sm-game-btn"><span class="sm-ico">🎮</span><span>Khu giải trí</span></a>
            </div>
            <div class="sm-spacer"></div>
            <div class="sm-group">
              <a href="/profile/settings" class="sm-item"><span class="sm-ico">⚙️</span><span>Cài đặt</span></a>
              <a href="/admin" class="sm-item hidden" id="sm-admin-link" style="color:var(--orange);"><span class="sm-ico">🛡️</span><span>Quản trị Admin</span></a>
              <button type="button" class="sm-item" id="sm-logout-btn"><span class="sm-ico">↪️</span><span>Đăng xuất</span></button>
            </div>
          </div>
        </div>

        <div class="user-bar">
          <a href="/profile" class="user-left" id="top-profile-link" title="Xem Trang cá nhân">
            <div class="avatar-circle" id="my-avatar">?</div>
            <div>
              <div class="user-name-row">
                <span id="my-gender-ico">👩</span>
                <span id="my-username">Đang tải...</span>
                <span class="role-badge hidden" id="my-admin-badge">Admin</span>
              </div>
              <div class="user-currency">
                <span class="gold-val">🥇 <span id="my-gold">0</span></span>
                <span class="xu-val">🪙 <span id="my-xu">10.000</span></span>
                <span style="color:var(--text-sub);cursor:pointer;" onclick="event.preventDefault();openInfoModal('Kiếm Xu miễn phí','Mỗi lần nhắn tin trong Phòng chat sẽ tự động được thưởng +100 Xu và +1 điểm C.top!')">+</span>
              </div>
            </div>
          </a>
          <div class="user-role" id="my-role">Thành viên</div>
        </div>
      </div>
    `;

    const menuBtn = document.getElementById('btn-top-menu');
    const menuIco = document.getElementById('top-menu-ico');
    const menuPanel = document.getElementById('side-menu-panel');
    const backdrop = document.getElementById('menu-backdrop');

    function setMenuOpen(open) {
      menuPanel.classList.toggle('open', open);
      backdrop.classList.toggle('open', open);
      menuBtn.classList.toggle('menu-opened', open);
      menuIco.textContent = open ? '✕' : '☰';
    }

    menuBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      setMenuOpen(!menuPanel.classList.contains('open'));
    });
    backdrop.addEventListener('click', () => setMenuOpen(false));

    document.getElementById('sm-search-btn').onclick = () => { setMenuOpen(false); openSearchNickModal(); };
    document.getElementById('sm-shop-btn').onclick = () => { setMenuOpen(false); openShopModal(); };
    document.getElementById('sm-game-btn').onclick = (e) => {
      setMenuOpen(false);
      if (typeof switchRoom === 'function') { e.preventDefault(); switchRoom('Trò chơi'); }
    };
    document.getElementById('sm-logout-btn').onclick = doLogout;
  }

  const footerEl = document.getElementById('wap-footer');
  if (footerEl) {
    footerEl.innerHTML = `
      <div class="box">
        <div class="footer-links">
          <a href="/home">🏠 Home</a><span>·</span>
          <a onclick="openInfoModal('Điều khoản sử dụng','Vui lòng giao lưu lịch sự, văn minh và tôn trọng mọi thành viên trong phòng chat.')">Điều khoản</a><span>·</span>
          <a onclick="openInfoModal('Quyền riêng tư','Mật khẩu của bạn được mã hóa an toàn. Không chia sẻ mật khẩu cho bất kỳ ai.')">Riêng tư</a><span>·</span>
          <a onclick="openInfoModal('Liên hệ Admin','Mọi thắc mắc hoặc góp ý vui lòng nhắn tin cho Admin (ID: 1).')">Liên hệ</a><span>·</span>
          <a id="btn-logout" style="color:var(--red);">Thoát</a>
        </div>
        <div class="footer-info">
          <div>
            <div>Copyright © 2026 - Princess</div>
            <div>Chat kết bạn, Giải trí, Hẹn hò</div>
            <div>Giao diện:
              <select class="theme-select" id="theme-select">
                <option value="aurora">🌌 Cực quang</option>
                <option value="noel">🎄 Noel</option>
                <option value="tet">🧧 Tết</option>
                <option value="dark">🌑 Dark</option>
                <option value="light">☀️ Light</option>
              </select>
            </div>
            <div id="theme-ver-label" style="color:var(--text-sub);font-size:0.8rem;">Version: 3.5.0 | Cực quang</div>
          </div>
          <button class="top-scroll-btn" onclick="window.scrollTo({top:0,behavior:'smooth'})" title="Lên đầu trang">↑</button>
        </div>
      </div>
      <div class="modal-overlay" id="modal-overlay">
        <div class="modal-box">
          <div class="modal-head">
            <span id="modal-title">Thông tin</span>
            <button style="background:none;border:none;color:var(--text-sub);font-size:1.2rem;cursor:pointer;" id="modal-close">✕</button>
          </div>
          <div class="modal-body" id="modal-body"></div>
        </div>
      </div>
    `;

    const themeSelect = document.getElementById('theme-select');
    applyTheme(getSavedTheme());
    themeSelect.addEventListener('change', () => applyTheme(themeSelect.value));

    document.getElementById('modal-close').onclick = closeModal;
    document.getElementById('modal-overlay').onclick = (e) => { if (e.target.id === 'modal-overlay') closeModal(); };
    document.getElementById('btn-logout').onclick = doLogout;
  } else {
    applyTheme(getSavedTheme());
  }

  initChatBubble();
  initAngelClickEffect();
}

async function restoreUnreadBubble(unreadMails) {
  if (!unreadMails || unreadMails <= 0) {
    sessionStorage.removeItem('wap_bubble_dismissed');
    hideChatBubble();
    return;
  }
  const dismissedAt = sessionStorage.getItem('wap_bubble_dismissed');
  if (dismissedAt === String(unreadMails)) return;

  try {
    const r = await fetch('/api/mail/conversations', { headers: { Authorization: 'Bearer ' + token } });
    const d = await r.json();
    const convs = d.conversations || [];
    const unreadConv = convs.find(c => c.unread > 0) || convs[0];
    if (unreadConv) {
      const urlUser = Number(new URLSearchParams(window.location.search).get('user'));
      if (window.location.pathname === '/mail' && urlUser === unreadConv.partnerId) return;
      showChatBubble({
        count: unreadMails,
        partnerId: unreadConv.partnerId,
        partnerName: unreadConv.username
      });
    }
  } catch {}
}

async function initWapPage({ activeTab = 'home', locationName = 'Trang chủ', onReady }) {
  if (!token) { window.location.replace('/'); return; }
  if (!document.getElementById('wap-header')?.innerHTML) {
    renderSharedLayout(activeTab);
  }

  try {
    const res = await fetch('/api/me', { headers: { Authorization: 'Bearer ' + token } });
    if (res.status === 401 || res.status === 403) {
      localStorage.removeItem('wap_token');
      sessionStorage.removeItem('wap_token');
      window.location.replace('/');
      return;
    }
    if (!res.ok) throw new Error('Server waking up');

    const data = await res.json();
    currentUser = data.user;
    totalMembers = data.totalMembers || 1;

    const wakeBanner = document.getElementById('wap-wake-banner');
    if (wakeBanner) wakeBanner.remove();

    document.body.style.visibility = 'visible';
    updateMyBar();
    updateBadge('badge-notifs', data.unreadNotifs || 0);
    updateBadge('badge-mails', data.unreadMails || 0);
    restoreUnreadBubble(data.unreadMails || 0);

    socket = io({ auth: { token } });
    socket.on('connect', () => socket.emit('set location', locationName));

    socket.on('online update', (info) => {
      updateBadge('badge-online', info.totalOnline || 1);
    });

    socket.on('profile update', (p) => {
      currentUser.xu = p.xu; currentUser.ctop = p.ctop; currentUser.gold = p.gold;
      updateMyBar();
    });

    socket.on('new notification', () => {
      const b = document.getElementById('badge-notifs');
      const cur = b.classList.contains('hidden') ? 0 : (parseInt(b.textContent, 10) || 0);
      updateBadge('badge-notifs', cur + 1);
    });

    socket.on('new mail', (msg) => {
      const isViewingSender = activeTab === 'mail' && typeof activePmPartnerId !== 'undefined' && activePmPartnerId === msg.fromId;
      if (isViewingSender) return;

      const b = document.getElementById('badge-mails');
      const nextCount = (b.classList.contains('hidden') ? 0 : (parseInt(b.textContent, 10) || 0)) + 1;
      updateBadge('badge-mails', nextCount);

      sessionStorage.removeItem('wap_bubble_dismissed');
      showChatBubble({
        count: nextCount,
        partnerId: msg.fromId,
        partnerName: msg.fromName,
        previewText: msg.text
      });
    });

    if (onReady) onReady({ user: currentUser, totalMembers, socket });
  } catch {
    document.body.style.visibility = 'visible';
    if (!document.getElementById('wap-wake-banner')) {
      const b = document.createElement('div');
      b.id = 'wap-wake-banner';
      b.style.cssText = 'position:fixed;bottom:14px;left:50%;transform:translateX(-50%);z-index:999;background:rgba(15,23,42,0.94);color:#fde047;border:1px solid #fbbf24;padding:9px 15px;border-radius:10px;font-size:0.85rem;font-weight:600;box-shadow:0 8px 24px rgba(0,0,0,0.6);';
      b.textContent = '⏳ Máy chủ đang thức dậy, đang tự kết nối lại...';
      document.body.appendChild(b);
    }
    setTimeout(() => initWapPage({ activeTab, locationName, onReady }), 2500);
  }
}