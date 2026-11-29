require('dotenv').config();
const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');
const crypto = require('crypto');
const mongoose = require('mongoose');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.json());

// 1. Kết nối MongoDB Atlas
if (!process.env.MONGO_URI) {
  console.error('❌ CHƯA CÓ MONGO_URI! Kiểm tra lại .env hoặc mục Environment trên Render.');
} else {
  mongoose.connect(process.env.MONGO_URI)
    .then(() => console.log('✅ Đã kết nối MongoDB thành công!'))
    .catch((err) => console.error('❌ Lỗi kết nối MongoDB:', err.message));
}

// 2. Mã hóa mật khẩu & Token đăng nhập
const TOKEN_SECRET = crypto
  .createHash('sha256')
  .update(process.env.SESSION_SECRET || process.env.MONGO_URI || 'princess-chat-secret-key')
  .digest('hex');

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

function verifyPassword(password, storedHash) {
  const [salt, key] = String(storedHash || '').split(':');
  if (!salt || !key) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const keyBuf = Buffer.from(key, 'hex');
  if (derived.length !== keyBuf.length) return false;
  return crypto.timingSafeEqual(derived, keyBuf);
}

function signToken(payload) {
  const data = Buffer.from(JSON.stringify({
    ...payload,
    exp: Date.now() + 30 * 24 * 60 * 60 * 1000
  })).toString('base64url');
  const sig = crypto.createHmac('sha256', TOKEN_SECRET).update(data).digest('hex');
  return `${data}.${sig}`;
}

function verifyToken(token) {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [data, sig] = parts;
  const expectedSig = crypto.createHmac('sha256', TOKEN_SECRET).update(data).digest('hex');
  if (sig.length !== expectedSig.length) return null;
  if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expectedSig))) return null;
  try {
    const payload = JSON.parse(Buffer.from(data, 'base64url').toString('utf8'));
    if (!payload.exp || payload.exp < Date.now()) return null;
    return payload;
  } catch {
    return null;
  }
}

function getAuthUser(req) {
  const authHeader = req.headers.authorization || '';
  const token = authHeader.replace(/^Bearer\s+/i, '');
  return verifyToken(token);
}

// 3. Cấu trúc Database
const userSchema = new mongoose.Schema({
  memberId: { type: Number, required: true, unique: true },
  username: { type: String, required: true },
  usernameLower: { type: String, required: true, unique: true },
  email: { type: String, required: true },
  emailLower: { type: String, required: true, unique: true },
  passwordHash: { type: String, required: true },
  xu: { type: Number, default: 10000 },
  gold: { type: Number, default: 0 },
  ctop: { type: Number, default: 0 },
  status: { type: String, default: 'Chúc mọi người online vui vẻ!' },
  avatar: { type: String, default: '' },
  role: { type: String, default: 'Thành viên' },
  banned: { type: Boolean, default: false },
  createdAt: { type: Date, default: Date.now }
});
const User = mongoose.model('User', userSchema);

const messageSchema = new mongoose.Schema({
  room: { type: String, default: 'Chát room' },
  user: { type: String, required: true },
  memberId: { type: Number },
  text: { type: String, default: '' },
  color: { type: String, default: '#22c55e' },
  sticker: { type: String, default: '' },
  userStatus: { type: String, default: '' },
  userXu: { type: Number, default: 0 },
  userCtop: { type: Number, default: 0 },
  userAvatar: { type: String, default: '' },
  time: { type: String, default: '' },
  createdAt: { type: Date, default: Date.now }
});
const Message = mongoose.model('Message', messageSchema);

const VALID_ROOMS = ['Bữa tiệc', 'Trò chơi', 'Giao lưu', 'Chát room'];
const VALID_COLORS = ['#22c55e', '#facc15', '#38bdf8', '#f472b6', '#f8fafc', '#fb923c', '#c084fc'];
const VALID_ROLES = ['Thành viên', 'VIP', 'Mod', 'Admin'];

// Middleware kiểm tra quyền Admin
async function requireAdmin(req, res, next) {
  const payload = getAuthUser(req);
  if (!payload) return res.status(401).json({ error: 'Chưa đăng nhập.' });
  try {
    const user = await User.findOne({ memberId: payload.memberId }).lean();
    if (!user || user.banned || String(user.role || '').toLowerCase() !== 'admin') {
      return res.status(403).json({ error: 'Bạn không có quyền Quản trị viên (Admin).' });
    }
    req.adminUser = user;
    next();
  } catch {
    res.status(500).json({ error: 'Lỗi xác thực quyền Admin.' });
  }
}

// 4. API Đăng ký
app.post('/api/register', async (req, res) => {
  try {
    const username = String(req.body.username || '').trim();
    const email = String(req.body.email || '').trim();
    const password = String(req.body.password || '');

    if (username.length < 3 || username.length > 20) {
      return res.status(400).json({ error: 'Tên tài khoản phải từ 3 đến 20 ký tự.' });
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ error: 'Địa chỉ Gmail không hợp lệ.' });
    }
    if (password.length < 6) {
      return res.status(400).json({ error: 'Mật khẩu phải có ít nhất 6 ký tự.' });
    }

    if (await User.findOne({ usernameLower: username.toLowerCase() }).lean()) {
      return res.status(400).json({ error: 'Tên tài khoản này đã có người sử dụng.' });
    }
    if (await User.findOne({ emailLower: email.toLowerCase() }).lean()) {
      return res.status(400).json({ error: 'Gmail này đã được đăng ký tài khoản khác.' });
    }

    const lastUser = await User.findOne().sort({ memberId: -1 }).lean();
    const nextMemberId = lastUser ? lastUser.memberId + 1 : 1001;

    const newUser = await User.create({
      memberId: nextMemberId,
      username,
      usernameLower: username.toLowerCase(),
      email,
      emailLower: email.toLowerCase(),
      passwordHash: hashPassword(password),
      role: nextMemberId === 1001 ? 'Admin' : 'Thành viên'
    });

    const token = signToken({ username: newUser.username, memberId: newUser.memberId });
    res.json({
      token,
      user: {
        username: newUser.username,
        memberId: newUser.memberId,
        xu: newUser.xu,
        gold: newUser.gold,
        ctop: newUser.ctop,
        status: newUser.status,
        avatar: newUser.avatar,
        role: newUser.role
      }
    });
  } catch (err) {
    console.error('Lỗi đăng ký:', err.message);
    res.status(500).json({ error: 'Lỗi máy chủ khi đăng ký. Vui lòng thử lại!' });
  }
});

// 5. API Đăng nhập (Tài khoản / ID / Gmail)
app.post('/api/login', async (req, res) => {
  try {
    const method = String(req.body.method || 'account');
    const identifier = String(req.body.identifier || '').trim();
    const password = String(req.body.password || '');

    if (!identifier || !password) {
      return res.status(400).json({ error: 'Vui lòng nhập đầy đủ thông tin đăng nhập.' });
    }

    let user = null;
    if (method === 'id') {
      const idNum = Number(identifier);
      if (!Number.isInteger(idNum)) {
        return res.status(400).json({ error: 'ID thành viên phải là số (ví dụ: 1001).' });
      }
      user = await User.findOne({ memberId: idNum });
    } else if (method === 'gmail') {
      user = await User.findOne({ emailLower: identifier.toLowerCase() });
    } else {
      user = await User.findOne({ usernameLower: identifier.toLowerCase() });
    }

    if (!user || !verifyPassword(password, user.passwordHash)) {
      return res.status(401).json({ error: 'Thông tin đăng nhập hoặc mật khẩu không chính xác!' });
    }
    if (user.banned) {
      return res.status(403).json({ error: 'Tài khoản của bạn đã bị Quản trị viên khóa!' });
    }

    const token = signToken({ username: user.username, memberId: user.memberId });
    res.json({
      token,
      user: {
        username: user.username,
        memberId: user.memberId,
        xu: user.xu ?? 10000,
        gold: user.gold ?? 0,
        ctop: user.ctop ?? 0,
        status: user.status || '',
        avatar: user.avatar || '',
        role: user.role || 'Thành viên'
      }
    });
  } catch (err) {
    console.error('Lỗi đăng nhập:', err.message);
    res.status(500).json({ error: 'Lỗi máy chủ khi đăng nhập.' });
  }
});

// 6. API Lấy thông tin tài khoản hiện tại
app.get('/api/me', async (req, res) => {
  const payload = getAuthUser(req);
  if (!payload) return res.status(401).json({ error: 'Chưa đăng nhập.' });
  try {
    const user = await User.findOne({ memberId: payload.memberId }).lean();
    if (!user) return res.status(401).json({ error: 'Tài khoản không tồn tại.' });
    if (user.banned) return res.status(403).json({ error: 'Tài khoản đã bị khóa.' });
    const totalMembers = await User.countDocuments();
    res.json({
      user: {
        username: user.username,
        memberId: user.memberId,
        email: user.email,
        xu: user.xu ?? 10000,
        gold: user.gold ?? 0,
        ctop: user.ctop ?? 0,
        status: user.status || '',
        avatar: user.avatar || '',
        role: user.role || 'Thành viên'
      },
      totalMembers
    });
  } catch {
    res.status(500).json({ error: 'Lỗi tải thông tin.' });
  }
});

// 7. API Cập nhật Trang cá nhân
app.put('/api/profile', async (req, res) => {
  const payload = getAuthUser(req);
  if (!payload) return res.status(401).json({ error: 'Chưa đăng nhập.' });
  try {
    const status = String(req.body.status || '').trim().slice(0, 120);
    const avatar = String(req.body.avatar || '').trim().slice(0, 300);
    if (avatar && !/^https?:\/\//i.test(avatar)) {
      return res.status(400).json({ error: 'Link ảnh Avatar phải bắt đầu bằng http:// hoặc https://' });
    }
    const updated = await User.findOneAndUpdate(
      { memberId: payload.memberId },
      { status, avatar },
      { new: true }
    ).lean();
    res.json({
      user: {
        username: updated.username,
        memberId: updated.memberId,
        xu: updated.xu ?? 10000,
        gold: updated.gold ?? 0,
        ctop: updated.ctop ?? 0,
        status: updated.status || '',
        avatar: updated.avatar || '',
        role: updated.role || 'Thành viên'
      }
    });
  } catch {
    res.status(500).json({ error: 'Không thể cập nhật hồ sơ.' });
  }
});

// 8. API Tìm kiếm thành viên theo ID
app.get('/api/user/:id', async (req, res) => {
  if (!getAuthUser(req)) return res.status(401).json({ error: 'Chưa đăng nhập.' });
  const idNum = Number(req.params.id);
  if (!Number.isInteger(idNum)) return res.status(400).json({ error: 'ID không hợp lệ.' });
  try {
    const user = await User.findOne({ memberId: idNum }).lean();
    if (!user) return res.status(404).json({ error: `Không tìm thấy thành viên có ID ${idNum}.` });
    res.json({
      memberId: user.memberId,
      username: user.username,
      xu: user.xu ?? 10000,
      ctop: user.ctop ?? 0,
      status: user.status || '',
      avatar: user.avatar || '',
      role: user.role || 'Thành viên'
    });
  } catch {
    res.status(500).json({ error: 'Lỗi tìm kiếm.' });
  }
});

// 9. API Bảng xếp hạng
app.get('/api/leaderboard', async (req, res) => {
  if (!getAuthUser(req)) return res.status(401).json({ error: 'Chưa đăng nhập.' });
  try {
    const topUsers = await User.find({ banned: { $ne: true } })
      .sort({ ctop: -1, xu: -1 })
      .limit(15)
      .select('memberId username ctop xu role')
      .lean();
    res.json({ users: topUsers });
  } catch {
    res.status(500).json({ error: 'Lỗi tải bảng xếp hạng.' });
  }
});

// 10. API Lấy danh sách tin nhắn phân trang
app.get('/api/messages', async (req, res) => {
  if (!getAuthUser(req)) return res.status(401).json({ error: 'Chưa đăng nhập.' });
  const room = VALID_ROOMS.includes(req.query.room) ? req.query.room : 'Chát room';
  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const limit = 15;
  const query = room === 'Chát room'
    ? { $or: [{ room: 'Chát room' }, { room: { $exists: false } }] }
    : { room };

  try {
    const total = await Message.countDocuments(query);
    const messages = await Message.find(query)
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean();
    res.json({
      messages,
      total,
      page,
      totalPages: Math.max(1, Math.ceil(total / limit))
    });
  } catch {
    res.status(500).json({ error: 'Lỗi tải tin nhắn.' });
  }
});

// ======================================================
// 11. CÁC API QUẢN TRỊ VIÊN (ADMIN PANEL)
// ======================================================

function disconnectUserSockets(memberId) {
  for (const [sockId, info] of onlineUsers.entries()) {
    if (info.memberId === memberId) {
      const s = io.sockets.sockets.get(sockId);
      if (s) s.disconnect(true);
    }
  }
}

// Thống kê tổng quan
app.get('/api/admin/stats', requireAdmin, async (req, res) => {
  try {
    const [totalUsers, totalMessages, xuAgg] = await Promise.all([
      User.countDocuments(),
      Message.countDocuments(),
      User.aggregate([{ $group: { _id: null, totalXu: { $sum: '$xu' } } }])
    ]);
    res.json({
      totalUsers,
      totalMessages,
      totalOnline: onlineUsers.size,
      totalXu: xuAgg[0] ? xuAgg[0].totalXu : 0,
      admin: { username: req.adminUser.username, memberId: req.adminUser.memberId }
    });
  } catch {
    res.status(500).json({ error: 'Lỗi tải thống kê.' });
  }
});

// Danh sách & tìm kiếm thành viên
app.get('/api/admin/users', requireAdmin, async (req, res) => {
  try {
    const q = String(req.query.q || '').trim();
    let filter = {};
    if (q) {
      const orConds = [
        { username: { $regex: q, $options: 'i' } },
        { email: { $regex: q, $options: 'i' } }
      ];
      if (/^\d+$/.test(q)) orConds.push({ memberId: Number(q) });
      filter = { $or: orConds };
    }
    const users = await User.find(filter)
      .select('-passwordHash')
      .sort({ memberId: 1 })
      .limit(100)
      .lean();
    res.json({ users });
  } catch {
    res.status(500).json({ error: 'Lỗi tải danh sách thành viên.' });
  }
});

// Reset mật khẩu thành viên (Tự động mã hóa!)
app.post('/api/admin/users/:memberId/reset-password', requireAdmin, async (req, res) => {
  const memberId = Number(req.params.memberId);
  const newPassword = String(req.body.newPassword || '');
  if (!Number.isInteger(memberId)) return res.status(400).json({ error: 'ID không hợp lệ.' });
  if (newPassword.length < 6) return res.status(400).json({ error: 'Mật khẩu mới phải từ 6 ký tự trở lên.' });

  try {
    const updated = await User.findOneAndUpdate(
      { memberId },
      { passwordHash: hashPassword(newPassword) },
      { new: true }
    ).lean();
    if (!updated) return res.status(404).json({ error: 'Không tìm thấy thành viên.' });
    res.json({ message: `Đã đặt lại mật khẩu cho ${updated.username} (ID: ${memberId}) thành công!` });
  } catch {
    res.status(500).json({ error: 'Lỗi đặt lại mật khẩu.' });
  }
});

// Sửa thông tin thành viên (Xu, Vàng, C.top, Chức vụ, Khóa/Mở khóa)
app.put('/api/admin/users/:memberId', requireAdmin, async (req, res) => {
  const memberId = Number(req.params.memberId);
  if (!Number.isInteger(memberId)) return res.status(400).json({ error: 'ID không hợp lệ.' });

  try {
    const updateData = {};
    if (req.body.xu !== undefined && Number.isFinite(Number(req.body.xu))) updateData.xu = Math.max(0, Math.floor(Number(req.body.xu)));
    if (req.body.gold !== undefined && Number.isFinite(Number(req.body.gold))) updateData.gold = Math.max(0, Math.floor(Number(req.body.gold)));
    if (req.body.ctop !== undefined && Number.isFinite(Number(req.body.ctop))) updateData.ctop = Math.max(0, Math.floor(Number(req.body.ctop)));
    if (req.body.status !== undefined) updateData.status = String(req.body.status).trim().slice(0, 120);

    if (req.body.role !== undefined && VALID_ROLES.includes(req.body.role)) {
      if (memberId === req.adminUser.memberId && req.body.role !== 'Admin') {
        return res.status(400).json({ error: 'Không thể tự hạ quyền Admin của chính mình!' });
      }
      updateData.role = req.body.role;
    }

    if (typeof req.body.banned === 'boolean') {
      if (memberId === req.adminUser.memberId && req.body.banned) {
        return res.status(400).json({ error: 'Không thể tự khóa chính mình!' });
      }
      updateData.banned = req.body.banned;
    }

    const updated = await User.findOneAndUpdate({ memberId }, updateData, { new: true }).select('-passwordHash').lean();
    if (!updated) return res.status(404).json({ error: 'Không tìm thấy thành viên.' });

    if (updated.banned) disconnectUserSockets(memberId);
    res.json({ user: updated });
  } catch {
    res.status(500).json({ error: 'Lỗi cập nhật thành viên.' });
  }
});

// Xóa thành viên
app.delete('/api/admin/users/:memberId', requireAdmin, async (req, res) => {
  const memberId = Number(req.params.memberId);
  if (!Number.isInteger(memberId)) return res.status(400).json({ error: 'ID không hợp lệ.' });
  if (memberId === req.adminUser.memberId) {
    return res.status(400).json({ error: 'Không thể tự xóa tài khoản Admin của chính mình!' });
  }
  try {
    const deleted = await User.findOneAndDelete({ memberId });
    if (!deleted) return res.status(404).json({ error: 'Không tìm thấy thành viên.' });
    disconnectUserSockets(memberId);
    res.json({ message: `Đã xóa tài khoản ${deleted.username} (ID: ${memberId}).` });
  } catch {
    res.status(500).json({ error: 'Lỗi xóa tài khoản.' });
  }
});

// Danh sách tin nhắn cho Admin
app.get('/api/admin/messages', requireAdmin, async (req, res) => {
  try {
    const room = String(req.query.room || 'all');
    let query = {};
    if (VALID_ROOMS.includes(room)) {
      query = room === 'Chát room'
        ? { $or: [{ room: 'Chát room' }, { room: { $exists: false } }] }
        : { room };
    }
    const messages = await Message.find(query).sort({ createdAt: -1 }).limit(60).lean();
    res.json({ messages });
  } catch {
    res.status(500).json({ error: 'Lỗi tải tin nhắn.' });
  }
});

// Xóa 1 tin nhắn
app.delete('/api/admin/messages/:id', requireAdmin, async (req, res) => {
  if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
    return res.status(400).json({ error: 'ID tin nhắn không hợp lệ.' });
  }
  try {
    await Message.findByIdAndDelete(req.params.id);
    res.json({ message: 'Đã xóa tin nhắn.' });
  } catch {
    res.status(500).json({ error: 'Lỗi xóa tin nhắn.' });
  }
});

// Xóa toàn bộ tin nhắn trong 1 phòng
app.delete('/api/admin/messages-room/:room', requireAdmin, async (req, res) => {
  const room = decodeURIComponent(req.params.room || '');
  if (!VALID_ROOMS.includes(room)) return res.status(400).json({ error: 'Tên phòng không hợp lệ.' });
  try {
    const query = room === 'Chát room'
      ? { $or: [{ room: 'Chát room' }, { room: { $exists: false } }] }
      : { room };
    const result = await Message.deleteMany(query);
    res.json({ message: `Đã dọn sạch ${result.deletedCount} tin nhắn trong phòng ${room}.` });
  } catch {
    res.status(500).json({ error: 'Lỗi dọn phòng.' });
  }
});

// Điều hướng 3 trang HTML: login.html, home.html, admin.html
app.get('/', (req, res) => res.sendFile(path.join(__dirname, 'login.html')));
app.get('/login', (req, res) => res.sendFile(path.join(__dirname, 'login.html')));
app.get('/home', (req, res) => res.sendFile(path.join(__dirname, 'home.html')));
app.get('/admin', (req, res) => res.sendFile(path.join(__dirname, 'admin.html')));

// 12. Socket.io Real-time
const onlineUsers = new Map();

function broadcastOnlineStats() {
  const roomCounts = { 'Bữa tiệc': 0, 'Trò chơi': 0, 'Giao lưu': 0, 'Chát room': 0 };
  const uniqueMap = new Map();
  for (const info of onlineUsers.values()) {
    if (roomCounts[info.room] !== undefined) roomCounts[info.room]++;
    uniqueMap.set(info.memberId, { username: info.username, memberId: info.memberId, room: info.room });
  }
  io.emit('online update', {
    totalOnline: onlineUsers.size,
    roomCounts,
    users: Array.from(uniqueMap.values())
  });
}

io.on('connection', async (socket) => {
  const token = socket.handshake.auth && socket.handshake.auth.token;
  const user = verifyToken(token);
  if (!user) {
    socket.disconnect();
    return;
  }

  try {
    const dbUser = await User.findOne({ memberId: user.memberId }).lean();
    if (!dbUser || dbUser.banned) {
      socket.disconnect();
      return;
    }
  } catch {
    socket.disconnect();
    return;
  }

  socket.user = user;
  const initialRoom = 'Chát room';
  socket.join(initialRoom);
  onlineUsers.set(socket.id, { username: user.username, memberId: user.memberId, room: initialRoom });
  broadcastOnlineStats();

  socket.on('join room', (roomName) => {
    if (!VALID_ROOMS.includes(roomName)) return;
    const prev = onlineUsers.get(socket.id);
    if (prev && prev.room) socket.leave(prev.room);
    socket.join(roomName);
    onlineUsers.set(socket.id, { username: user.username, memberId: user.memberId, room: roomName });
    broadcastOnlineStats();
  });

  socket.on('chat message', async (payload) => {
    const room = VALID_ROOMS.includes(payload.room) ? payload.room : 'Chát room';
    const text = String(payload.text || '').trim().slice(0, 500);
    const sticker = String(payload.sticker || '').trim().slice(0, 20);
    const color = VALID_COLORS.includes(payload.color) ? payload.color : '#22c55e';
    if (!text && !sticker) return;

    try {
      const updatedUser = await User.findOneAndUpdate(
        { memberId: socket.user.memberId, banned: { $ne: true } },
        { $inc: { ctop: 1, xu: 100 } },
        { new: true }
      ).lean();
      if (!updatedUser) {
        socket.disconnect();
        return;
      }

      const time = new Date().toLocaleTimeString('vi-VN', {
        hour: '2-digit',
        minute: '2-digit',
        timeZone: 'Asia/Ho_Chi_Minh'
      });

      const saved = await Message.create({
        room,
        user: updatedUser.username,
        memberId: socket.user.memberId,
        text,
        color,
        sticker,
        userStatus: updatedUser.status || '',
        userXu: updatedUser.xu,
        userCtop: updatedUser.ctop,
        userAvatar: updatedUser.avatar || '',
        time
      });

      io.to(room).emit('new message', saved);
      socket.emit('profile update', {
        xu: updatedUser.xu,
        ctop: updatedUser.ctop,
        gold: updatedUser.gold ?? 0
      });
    } catch (err) {
      console.error('Lỗi gửi tin nhắn:', err.message);
    }
  });

  socket.on('disconnect', () => {
    onlineUsers.delete(socket.id);
    broadcastOnlineStats();
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`Server đang chạy tại: http://localhost:${PORT}`);
});