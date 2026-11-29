const token = localStorage.getItem('wap_token') || sessionStorage.getItem('wap_token');
let currentUser = null;
let totalMembers = 0;
let socket = null;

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
  document.getElementById('my-username').textContent = currentUser.username;
  document.getElementById('my-gender-ico').textContent = genderIcon(currentUser.gender);
  document.getElementById('my-xu').textContent = fmt(currentUser.xu);
  document.getElementById('my-gold').textContent = fmt(currentUser.gold);
  document.getElementById('my-role').textContent = currentUser.role || 'Thành viên';
  document.getElementById('my-admin-badge').classList.toggle('hidden', currentUser.role !== 'Admin');
  document.getElementById('top-profile-link').href = '/profile?user=' + currentUser.memberId;
  renderAvatarEl(document.getElementById('my-avatar'), currentUser.username, currentUser.avatar);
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

// Nén ảnh tải từ máy / camera để lưu nhanh và nhẹ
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

      let dataUrl = canvas.toDataURL('image/jpeg', 0.8);
      if (dataUrl.length > 350000) {
        dataUrl = canvas.toDataURL('image/jpeg', 0.6);
      }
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

// Hộp thoại tải ảnh dùng chung (Chọn từ máy / Chụp ảnh / Dán link)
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
      <label style="color:#22c55e;font-weight:600;font-size:0.84rem;">Hoặc dán link ảnh (nếu có):</label>
      <input class="m-input" id="pick-url" placeholder="https://..." />
      ${showCaption ? '<label style="color:#22c55e;font-weight:600;font-size:0.84rem;">Lời nhắn kèm ảnh (tùy chọn):</label><input class="m-input" id="pick-caption" placeholder="Nhập nội dung..." />' : ''}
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

    if (chosenImage && /^https?:\/\//i.test(chosenImage)) {
      urlInput.value = chosenImage;
    }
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
      if (!chosenImage) {
        errEl.textContent = 'Vui lòng chọn ảnh từ máy, chụp ảnh hoặc dán link!';
        return;
      }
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

function renderSharedLayout(activeTab) {
  const headerEl = document.getElementById('wap-header');
  if (headerEl) {
    headerEl.innerHTML = `
      <div class="box">
        <div class="banner">
          <a href="/home" class="site-logo">PRINCESS</a>
          <div class="site-slogan">
            <span class="c-pink">Wap</span> <span class="c-green">chat</span> -
            <span class="c-blue">Kết</span> <span class="c-orange">bạn</span> -
            <span class="c-pink">Giải</span> <span class="c-cyan">trí</span>
          </div>
        </div>
        <div class="icon-nav">
          <a href="/home" class="icon-nav-item ${activeTab === 'home' ? 'active' : ''}">
            <span class="ico">🏠</span><span class="lbl">Home</span>
          </a>
          <a href="/online" class="icon-nav-item ${activeTab === 'online' ? 'active' : ''}">
            <span class="ico">👥<span class="badge-red" id="badge-online">1</span></span><span class="lbl">Trực tuyến</span>
          </a>
          <a href="/home#chat-section" class="icon-nav-item ${activeTab === 'feed' ? 'active' : ''}">
            <span class="ico">📋</span><span class="lbl">Bảng tin</span>
          </a>
          <a href="/notifications" class="icon-nav-item ${activeTab === 'notifs' ? 'active' : ''}">
            <span class="ico">🔔<span class="badge-red hidden" id="badge-notifs">0</span></span><span class="lbl">Thông báo</span>
          </a>
          <a href="/mail" class="icon-nav-item ${activeTab === 'mail' ? 'active' : ''}">
            <span class="ico">✉️<span class="badge-red hidden" id="badge-mails">0</span></span><span class="lbl">Tin nhắn</span>
          </a>
          <a href="/home#menu-section" class="icon-nav-item ${activeTab === 'menu' ? 'active' : ''}">
            <span class="ico">☰</span><span class="lbl">Menu</span>
          </a>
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
                <span style="color:#94a3b8;cursor:pointer;" onclick="event.preventDefault();openInfoModal('Kiếm Xu miễn phí','Mỗi lần nhắn tin trong Phòng chat sẽ tự động được thưởng +100 Xu và +1 điểm C.top!')">+</span>
              </div>
            </div>
          </a>
          <div class="user-role" id="my-role">Thành viên</div>
        </div>
      </div>
    `;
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
                <option value="dark">Dark</option>
                <option value="light">Light</option>
              </select>
            </div>
            <div style="color:var(--text-sub);font-size:0.8rem;">Version: 3.2.0</div>
          </div>
          <button class="top-scroll-btn" onclick="window.scrollTo({top:0,behavior:'smooth'})" title="Lên đầu trang">↑</button>
        </div>
      </div>
      <div class="modal-overlay" id="modal-overlay">
        <div class="modal-box">
          <div class="modal-head">
            <span id="modal-title">Thông tin</span>
            <button style="background:none;border:none;color:#9ca3af;font-size:1.2rem;cursor:pointer;" id="modal-close">✕</button>
          </div>
          <div class="modal-body" id="modal-body"></div>
        </div>
      </div>
    `;

    const themeSelect = document.getElementById('theme-select');
    if (localStorage.getItem('wap_theme') === 'light') {
      document.body.classList.add('light');
      themeSelect.value = 'light';
    }
    themeSelect.addEventListener('change', () => {
      document.body.classList.toggle('light', themeSelect.value === 'light');
      localStorage.setItem('wap_theme', themeSelect.value);
    });

    document.getElementById('modal-close').onclick = closeModal;
    document.getElementById('modal-overlay').onclick = (e) => { if (e.target.id === 'modal-overlay') closeModal(); };
    document.getElementById('btn-logout').onclick = () => {
      localStorage.removeItem('wap_token');
      sessionStorage.removeItem('wap_token');
      if (socket) socket.disconnect();
      window.location.href = '/';
    };
  }
}

async function initWapPage({ activeTab = 'home', locationName = 'Trang chủ', onReady }) {
  if (!token) { window.location.href = '/'; return; }
  renderSharedLayout(activeTab);

  try {
    const res = await fetch('/api/me', { headers: { Authorization: 'Bearer ' + token } });
    if (!res.ok) {
      localStorage.removeItem('wap_token');
      sessionStorage.removeItem('wap_token');
      window.location.href = '/';
      return;
    }
    const data = await res.json();
    currentUser = data.user;
    totalMembers = data.totalMembers || 1;

    document.body.style.visibility = 'visible';
    updateMyBar();
    updateBadge('badge-notifs', data.unreadNotifs || 0);
    updateBadge('badge-mails', data.unreadMails || 0);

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

    socket.on('new mail', () => {
      if (activeTab !== 'mail') {
        const b = document.getElementById('badge-mails');
        const cur = b.classList.contains('hidden') ? 0 : (parseInt(b.textContent, 10) || 0);
        updateBadge('badge-mails', cur + 1);
      }
    });

    if (onReady) onReady({ user: currentUser, totalMembers, socket });
  } catch {
    window.location.href = '/';
  }
}