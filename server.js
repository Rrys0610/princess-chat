require('dotenv').config();
const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');
const crypto = require('crypto');
const mongoose = require('mongoose');

const app = express();
const server = http.createServer(app);
const io = new Server(server, { maxHttpBufferSize: 2e6 });

app.use(express.json({ limit: '1mb' }));

if (!process.env.MONGO_URI) {
  console.error('❌ CHƯA CÓ MONGO_URI! Kiểm tra lại .env hoặc mục Environment trên Render.');
} else {
  mongoose.connect(process.env.MONGO_URI)
    .then(() => console.log('✅ Đã kết nối MongoDB thành công!'))
    .catch((err) => console.error('❌ Lỗi kết nối MongoDB:', err.message));
}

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
  } catch { return null; }
}

function getAuthUser(req) {
  const authHeader = req.headers.authorization || '';
  return verifyToken(authHeader.replace(/^Bearer\s+/i, ''));
}

function isValidImageStr(val) {
  if (!val) return true;
  if (/^https?:\/\//i.test(val) && val.length <= 500) return true;
  if (/^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(val) && val.length <= 450000) return true;
  return false;
}

// ===== DATABASE SCHEMAS =====
const userSchema = new mongoose.Schema({
  memberId: { type: Number, required: true, unique: true },
  username: { type: String, required: true },
  usernameLower: { type: String, required: true, unique: true },
  nickname: { type: String, default: '' },
  email: { type: String, required: true },
  emailLower: { type: String, required: true, unique: true },
  passwordHash: { type: String, required: true },
  gender: { type: String, default: 'Nữ' },
  province: { type: String, default: '...' },
  birthDay: { type: Number, default: 1 },
  birthMonth: { type: Number, default: 1 },
  birthYear: { type: Number, default: 2000 },
  mood: { type: String, default: '' },
  xu: { type: Number, default: 10000 },
  gold: { type: Number, default: 0 },
  ctop: { type: Number, default: 0 },
  onlineMinutes: { type: Number, default: 1 },
  lastActiveAt: { type: Date, default: Date.now },
  status: { type: String, default: 'Chúc mọi người online vui vẻ!' },
  avatar: { type: String, default: '' },
  cover: { type: String, default: '' },
  role: { type: String, default: 'Thành viên' },
  banned: { type: Boolean, default: false },
  privacyMessage: { type: String, default: 'all' },
  privacyOnline: { type: String, default: 'visible' },
  spouseId: { type: Number, default: null },
  spouseName: { type: String, default: '' },
  marriageRequestFrom: { type: Number, default: null },
  friends: { type: [Number], default: [] },
  friendRequests: { type: [Number], default: [] },
  following: { type: [Number], default: [] },
  followers: { type: [Number], default: [] },
  gifts: {
    type: [{ id: String, icon: String, name: String, count: { type: Number, default: 1 } }],
    default: [{ id: 'cake', icon: '🎂', name: 'Bánh sinh nhật', count: 1 }]
  },
  createdAt: { type: Date, default: Date.now }
});
const User = mongoose.model('User', userSchema);

const wallPostSchema = new mongoose.Schema({
  ownerId: { type: Number, required: true },
  authorId: { type: Number, required: true },
  authorName: { type: String, required: true },
  authorAvatar: { type: String, default: '' },
  authorGender: { type: String, default: 'Nữ' },
  text: { type: String, default: '' },
  image: { type: String, default: '' },
  likes: { type: [Number], default: [] },
  comments: [{ authorId: Number, authorName: String, authorGender: String, text: String, createdAt: { type: Date, default: Date.now } }],
  createdAt: { type: Date, default: Date.now }
});
const WallPost = mongoose.model('WallPost', wallPostSchema);

const storySchema = new mongoose.Schema({
  authorId: { type: Number, required: true },
  authorName: { type: String, required: true },
  authorAvatar: { type: String, default: '' },
  image: { type: String, default: '' },
  text: { type: String, default: '' },
  bg: { type: String, default: 'linear-gradient(135deg, #4f46e5, #db2777)' },
  createdAt: { type: Date, default: Date.now }
});
const Story = mongoose.model('Story', storySchema);

const forumThreadSchema = new mongoose.Schema({
  title: { type: String, required: true },
  category: { type: String, default: 'Cuộc sống' },
  authorId: { type: Number, required: true },
  authorName: { type: String, required: true },
  authorAvatar: { type: String, default: '' },
  authorGender: { type: String, default: 'Nữ' },
  content: { type: String, default: '' },
  image: { type: String, default: '' },
  replies: [{ authorId: Number, authorName: String, authorAvatar: String, authorGender: String, text: String, createdAt: { type: Date, default: Date.now } }],
  lastReplyAuthor: { type: String, default: '' },
  lastReplyAt: { type: Date, default: Date.now },
  createdAt: { type: Date, default: Date.now }
});
const ForumThread = mongoose.model('ForumThread', forumThreadSchema);

const messageSchema = new mongoose.Schema({
  room: { type: String, default: 'Chat room' },
  user: { type: String, required: true },
  memberId: { type: Number },
  text: { type: String, default: '' },
  color: { type: String, default: '#22c55e' },
  sticker: { type: String, default: '' },
  image: { type: String, default: '' },
  userStatus: { type: String, default: '' },
  userXu: { type: Number, default: 0 },
  userCtop: { type: Number, default: 0 },
  userAvatar: { type: String, default: '' },
  userGender: { type: String, default: 'Nữ' },
  userRole: { type: String, default: 'Thành viên' },
  time: { type: String, default: '' },
  createdAt: { type: Date, default: Date.now }
});
const Message = mongoose.model('Message', messageSchema);

const privateMessageSchema = new mongoose.Schema({
  fromId: { type: Number, required: true },
  toId: { type: Number, required: true },
  text: { type: String, required: true },
  read: { type: Boolean, default: false },
  recalled: { type: Boolean, default: false },
  deletedFor: { type: [Number], default: [] },
  createdAt: { type: Date, default: Date.now }
});
const PrivateMessage = mongoose.model('PrivateMessage', privateMessageSchema);

const notificationSchema = new mongoose.Schema({
  toId: { type: Number, required: true },
  fromId: { type: Number, required: true },
  fromName: { type: String, required: true },
  fromAvatar: { type: String, default: '' },
  fromGender: { type: String, default: 'Nữ' },
  fromRole: { type: String, default: 'Thành viên' },
  text: { type: String, required: true },
  read: { type: Boolean, default: false },
  createdAt: { type: Date, default: Date.now }
});
const Notification = mongoose.model('Notification', notificationSchema);

const VALID_ROOMS = ['Bữa tiệc', 'Trò chơi', 'Giao lưu', 'Chat room'];
const VALID_COLORS = ['#22c55e', '#facc15', '#38bdf8', '#f472b6', '#f8fafc', '#fb923c', '#c084fc'];
const VALID_ROLES = ['Thành viên', 'VIP', 'Mod', 'Admin'];
const VALID_CATEGORIES = ['Tình yêu', 'Cuộc sống', 'Truyện', 'Tâm sự', 'Giải trí'];
const STORY_BGS = [
  'linear-gradient(135deg, #4f46e5, #db2777)',
  'linear-gradient(135deg, #059669, #0284c7)',
  'linear-gradient(135deg, #d97706, #dc2626)',
  'linear-gradient(135deg, #7c3aed, #2563eb)'
];
const GIFT_CATALOG = [
  { id: 'cake', icon: '🎂', name: 'Bánh kem', price: 500 },
  { id: 'rose', icon: '🌹', name: 'Hoa hồng', price: 300 },
  { id: 'bear', icon: '🧸', name: 'Gấu bông', price: 1000 },
  { id: 'ring', icon: '💍', name: 'Nhẫn kim cương', price: 5000 },
  { id: 'crown', icon: '👑', name: 'Vương miện', price: 3000 }
];

function sanitizeUser(u) {
  const ctop = u.ctop ?? 0;
  return {
    memberId: u.memberId, username: u.username, nickname: u.nickname || u.username, email: u.email,
    gender: u.gender || 'Nữ', province: u.province || '...', birthDay: u.birthDay || 1, birthMonth: u.birthMonth || 1, birthYear: u.birthYear || 2000,
    mood: u.mood || '', xu: u.xu ?? 10000, gold: u.gold ?? 0, ctop, level: Math.floor(ctop / 10) + 1,
    onlineMinutes: u.onlineMinutes ?? 1, status: u.status || '', avatar: u.avatar || '', cover: u.cover || '',
    role: u.role || 'Thành viên', privacyMessage: u.privacyMessage || 'all', privacyOnline: u.privacyOnline || 'visible',
    spouseId: u.spouseId || null, spouseName: u.spouseName || '', marriageRequestFrom: u.marriageRequestFrom || null,
    friends: u.friends || [], friendRequests: u.friendRequests || [], following: u.following || [], followers: u.followers || [],
    gifts: u.gifts || [], createdAt: u.createdAt
  };
}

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
  } catch { res.status(500).json({ error: 'Lỗi xác thực Admin.' }); }
}

const onlineUsers = new Map();

function buildOnlinePayload() {
  const roomCounts = { 'Bữa tiệc': 0, 'Trò chơi': 0, 'Giao lưu': 0, 'Chat room': 0 };
  const uniqueMap = new Map();
  for (const info of onlineUsers.values()) {
    if (info.hideOnline) continue;
    const rm = info.room;
    if (roomCounts[rm] !== undefined) roomCounts[rm]++;
    uniqueMap.set(info.memberId, {
      memberId: info.memberId, username: info.username, avatar: info.avatar || '',
      gender: info.gender || 'Nữ', role: info.role || 'Thành viên', mood: info.mood || '',
      room: rm, location: info.location || 'Trang chủ'
    });
  }
  const uniqueList = Array.from(uniqueMap.values());
  return { totalOnline: uniqueList.length, roomCounts, users: uniqueList };
}

function broadcastOnlineStats() { io.emit('online update', buildOnlinePayload()); }
function emitToMember(memberId, event, data) {
  for (const [sockId, info] of onlineUsers.entries()) {
    if (info.memberId === memberId) io.to(sockId).emit(event, data);
  }
}
function isMemberVisiblyOnline(memberId) {
  for (const info of onlineUsers.values()) {
    if (info.memberId === memberId && !info.hideOnline) return true;
  }
  return false;
}
async function createAndPushNotif({ toId, fromUser, text }) {
  if (!toId || toId === fromUser.memberId) return;
  try {
    const notif = await Notification.create({
      toId, fromId: fromUser.memberId, fromName: fromUser.nickname || fromUser.username,
      fromAvatar: fromUser.avatar || '', fromGender: fromUser.gender || 'Nữ',
      fromRole: fromUser.role || 'Thành viên', text
    });
    emitToMember(toId, 'new notification', notif);
  } catch (e) { console.error('Lỗi tạo thông báo:', e.message); }
}

// ===== ĐĂNG KÝ & ĐĂNG NHẬP =====
app.post('/api/register', async (req, res) => {
  try {
    const username = String(req.body.username || '').trim();
    const email = String(req.body.email || '').trim();
    const password = String(req.body.password || '');
    const gender = req.body.gender === 'Nam' ? 'Nam' : 'Nữ';
    if (username.length < 3 || username.length > 20) return res.status(400).json({ error: 'Tên tài khoản phải từ 3 đến 20 ký tự.' });
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({ error: 'Địa chỉ Gmail không hợp lệ.' });
    if (password.length < 6) return res.status(400).json({ error: 'Mật khẩu phải có ít nhất 6 ký tự.' });
    if (await User.findOne({ usernameLower: username.toLowerCase() }).lean()) return res.status(400).json({ error: 'Tên tài khoản này đã có người sử dụng.' });
    if (await User.findOne({ emailLower: email.toLowerCase() }).lean()) return res.status(400).json({ error: 'Gmail này đã được đăng ký tài khoản khác.' });
    const lastUser = await User.findOne().sort({ memberId: -1 }).lean();
    const nextMemberId = lastUser ? lastUser.memberId + 1 : 1;
    const newUser = await User.create({
      memberId: nextMemberId, username, usernameLower: username.toLowerCase(), nickname: username,
      email, emailLower: email.toLowerCase(), passwordHash: hashPassword(password),
      gender, role: nextMemberId === 1 ? 'Admin' : 'Thành viên'
    });
    const token = signToken({ username: newUser.username, memberId: newUser.memberId });
    res.json({ token, user: sanitizeUser(newUser) });
  } catch { res.status(500).json({ error: 'Lỗi máy chủ khi đăng ký.' }); }
});

app.post('/api/login', async (req, res) => {
  try {
    const method = String(req.body.method || 'account');
    const identifier = String(req.body.identifier || '').trim();
    const password = String(req.body.password || '');
    if (!identifier || !password) return res.status(400).json({ error: 'Vui lòng nhập đầy đủ thông tin.' });
    let user = null;
    if (method === 'id') {
      const idNum = Number(identifier);
      if (!Number.isInteger(idNum)) return res.status(400).json({ error: 'ID thành viên phải là số.' });
      user = await User.findOne({ memberId: idNum });
    } else if (method === 'gmail') {
      user = await User.findOne({ emailLower: identifier.toLowerCase() });
    } else {
      user = await User.findOne({ usernameLower: identifier.toLowerCase() });
    }
    if (!user || !verifyPassword(password, user.passwordHash)) return res.status(401).json({ error: 'Thông tin đăng nhập hoặc mật khẩu không chính xác!' });
    if (user.banned) return res.status(403).json({ error: 'Tài khoản của bạn đã bị Quản trị viên khóa!' });
    const token = signToken({ username: user.username, memberId: user.memberId });
    res.json({ token, user: sanitizeUser(user) });
  } catch { res.status(500).json({ error: 'Lỗi máy chủ khi đăng nhập.' }); }
});

// ===== HỒ SƠ, MẬT KHẨU, RIÊNG TƯ, TRỰC TUYẾN =====
app.get('/api/me', async (req, res) => {
  const payload = getAuthUser(req);
  if (!payload) return res.status(401).json({ error: 'Chưa đăng nhập.' });
  try {
    const user = await User.findOne({ memberId: payload.memberId }).lean();
    if (!user) return res.status(401).json({ error: 'Tài khoản không tồn tại.' });
    if (user.banned) return res.status(403).json({ error: 'Tài khoản đã bị khóa.' });
    const [totalMembers, unreadNotifs, unreadMails] = await Promise.all([
      User.countDocuments(),
      Notification.countDocuments({ toId: user.memberId, read: false }),
      PrivateMessage.countDocuments({ toId: user.memberId, read: false, deletedFor: { $ne: user.memberId } })
    ]);
    res.json({ user: sanitizeUser(user), totalMembers, unreadNotifs, unreadMails });
  } catch { res.status(500).json({ error: 'Lỗi tải thông tin.' }); }
});

app.get('/api/online', (req, res) => {
  if (!getAuthUser(req)) return res.status(401).json({ error: 'Chưa đăng nhập.' });
  res.json(buildOnlinePayload());
});

app.post('/api/profile/change-password', async (req, res) => {
  const payload = getAuthUser(req);
  if (!payload) return res.status(401).json({ error: 'Chưa đăng nhập.' });
  const currentPassword = String(req.body.currentPassword || '');
  const newPassword = String(req.body.newPassword || '');
  if (!currentPassword || newPassword.length < 6) return res.status(400).json({ error: 'Vui lòng nhập đúng mật khẩu cũ và mật khẩu mới >= 6 ký tự.' });
  try {
    const user = await User.findOne({ memberId: payload.memberId });
    if (!user) return res.status(404).json({ error: 'Tài khoản không tồn tại.' });
    if (!verifyPassword(currentPassword, user.passwordHash)) return res.status(400).json({ error: 'Mật khẩu hiện tại không chính xác!' });
    user.passwordHash = hashPassword(newPassword);
    await user.save();
    res.json({ message: '✅ Đã đổi mật khẩu thành công!' });
  } catch { res.status(500).json({ error: 'Lỗi khi đổi mật khẩu.' }); }
});

app.put('/api/profile', async (req, res) => {
  const payload = getAuthUser(req);
  if (!payload) return res.status(401).json({ error: 'Chưa đăng nhập.' });
  try {
    const updateData = {};
    if (req.body.status !== undefined) updateData.status = String(req.body.status).trim().slice(0, 120);
    if (req.body.mood !== undefined) updateData.mood = String(req.body.mood).trim().slice(0, 40);
    if (req.body.gender === 'Nam' || req.body.gender === 'Nữ') updateData.gender = req.body.gender;
    if (req.body.province !== undefined) updateData.province = String(req.body.province).trim().slice(0, 60) || '...';
    if (req.body.birthDay !== undefined) updateData.birthDay = Math.min(31, Math.max(1, parseInt(req.body.birthDay, 10) || 1));
    if (req.body.birthMonth !== undefined) updateData.birthMonth = Math.min(12, Math.max(1, parseInt(req.body.birthMonth, 10) || 1));
    if (req.body.birthYear !== undefined) updateData.birthYear = Math.min(2020, Math.max(1950, parseInt(req.body.birthYear, 10) || 2000));
    if (['all', 'contacts', 'friends'].includes(req.body.privacyMessage)) updateData.privacyMessage = req.body.privacyMessage;
    if (['visible', 'hidden'].includes(req.body.privacyOnline)) updateData.privacyOnline = req.body.privacyOnline;
    if (req.body.nickname !== undefined) {
      const nick = String(req.body.nickname).trim().slice(0, 25);
      if (nick.length < 2) return res.status(400).json({ error: 'Tên nick name phải từ 2 đến 25 ký tự.' });
      updateData.nickname = nick;
    }
    if (req.body.username !== undefined) {
      const uname = String(req.body.username).trim();
      if (uname.length < 3 || uname.length > 20) return res.status(400).json({ error: 'Tên đăng nhập phải từ 3 đến 20 ký tự.' });
      const exists = await User.findOne({ usernameLower: uname.toLowerCase(), memberId: { $ne: payload.memberId } }).lean();
      if (exists) return res.status(400).json({ error: 'Tên đăng nhập này đã có người sử dụng.' });
      updateData.username = uname; updateData.usernameLower = uname.toLowerCase();
    }
    if (req.body.email !== undefined) {
      const em = String(req.body.email).trim();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(em)) return res.status(400).json({ error: 'Địa chỉ E-mail không hợp lệ.' });
      const exists = await User.findOne({ emailLower: em.toLowerCase(), memberId: { $ne: payload.memberId } }).lean();
      if (exists) return res.status(400).json({ error: 'E-mail này đã được tài khoản khác sử dụng.' });
      updateData.email = em; updateData.emailLower = em.toLowerCase();
    }
    if (req.body.avatar !== undefined) {
      const av = String(req.body.avatar).trim();
      if (!isValidImageStr(av)) return res.status(400).json({ error: 'Ảnh Avatar không hợp lệ hoặc quá lớn.' });
      updateData.avatar = av;
    }
    if (req.body.cover !== undefined) {
      const cv = String(req.body.cover).trim();
      if (!isValidImageStr(cv)) return res.status(400).json({ error: 'Ảnh bìa không hợp lệ hoặc quá lớn.' });
      updateData.cover = cv;
    }
    const updated = await User.findOneAndUpdate({ memberId: payload.memberId }, updateData, { new: true }).lean();
    for (const info of onlineUsers.values()) {
      if (info.memberId === payload.memberId) {
        info.username = updated.nickname || updated.username; info.gender = updated.gender || 'Nữ';
        info.mood = updated.mood || ''; info.avatar = updated.avatar || '';
        info.hideOnline = updated.privacyOnline === 'hidden';
      }
    }
    broadcastOnlineStats();
    res.json({ user: sanitizeUser(updated) });
  } catch { res.status(500).json({ error: 'Không thể cập nhật hồ sơ.' }); }
});

app.get('/api/user/:id', async (req, res) => {
  const payload = getAuthUser(req);
  if (!payload) return res.status(401).json({ error: 'Chưa đăng nhập.' });
  const idNum = Number(req.params.id);
  if (!Number.isInteger(idNum)) return res.status(400).json({ error: 'ID không hợp lệ.' });
  try {
    const user = await User.findOne({ memberId: idNum }).lean();
    if (!user) return res.status(404).json({ error: `Không tìm thấy thành viên có ID ${idNum}.` });
    let location = 'Ngoại tuyến', isOnline = false, liveMins = 0;
    const hideFromOthers = user.privacyOnline === 'hidden' && payload.memberId !== idNum;
    if (!hideFromOthers) {
      for (const info of onlineUsers.values()) {
        if (info.memberId === idNum) {
          isOnline = true; location = info.location || 'Trang chủ';
          if (info.connectedAt) liveMins = Math.floor((Date.now() - info.connectedAt) / 60000);
          break;
        }
      }
    }
    const data = sanitizeUser(user);
    data.onlineMinutes = (user.onlineMinutes || 1) + liveMins;
    res.json({ ...data, email: undefined, isOnline, location });
  } catch { res.status(500).json({ error: 'Lỗi tìm kiếm.' }); }
});

// ===== HÔN NHÂN =====
app.post('/api/user/:id/marry', async (req, res) => {
  const payload = getAuthUser(req);
  if (!payload) return res.status(401).json({ error: 'Chưa đăng nhập.' });
  const targetId = Number(req.params.id);
  if (!Number.isInteger(targetId) || targetId === payload.memberId) return res.status(400).json({ error: 'ID không hợp lệ.' });
  try {
    const [me, target] = await Promise.all([User.findOne({ memberId: payload.memberId }), User.findOne({ memberId: targetId })]);
    if (!me || !target) return res.status(404).json({ error: 'Không tìm thấy người dùng.' });
    if (me.spouseId || target.spouseId) return res.status(400).json({ error: 'Một trong hai người đã kết hôn rồi!' });
    if (me.marriageRequestFrom === targetId) {
      me.spouseId = target.memberId; me.spouseName = target.nickname || target.username; me.marriageRequestFrom = null;
      target.spouseId = me.memberId; target.spouseName = me.nickname || me.username; target.marriageRequestFrom = null;
      await Promise.all([me.save(), target.save()]);
      await createAndPushNotif({ toId: targetId, fromUser: me, text: '💍 Đã đồng ý lời cầu hôn của bạn! Hai bạn đã chính thức kết hôn!' });
      return res.json({ status: 'married', message: `💖 Chúc mừng! Bạn và ${target.username} đã chính thức kết hôn!`, me: sanitizeUser(me) });
    }
    target.marriageRequestFrom = me.memberId;
    await target.save();
    await createAndPushNotif({ toId: targetId, fromUser: me, text: '💍 Đã gửi lời cầu hôn đến bạn! Hãy vào hồ sơ người ấy để đồng ý.' });
    res.json({ status: 'proposed', message: `💍 Đã gửi lời cầu hôn tới ${target.username}!` });
  } catch { res.status(500).json({ error: 'Lỗi xử lý kết hôn.' }); }
});

app.post('/api/user/:id/cancel-marry', async (req, res) => {
  const payload = getAuthUser(req);
  if (!payload) return res.status(401).json({ error: 'Chưa đăng nhập.' });
  const targetId = Number(req.params.id);
  if (!Number.isInteger(targetId)) return res.status(400).json({ error: 'ID không hợp lệ.' });
  try {
    const target = await User.findOne({ memberId: targetId });
    if (!target) return res.status(404).json({ error: 'Không tìm thấy người dùng.' });
    if (target.marriageRequestFrom === payload.memberId) { target.marriageRequestFrom = null; await target.save(); }
    res.json({ status: 'cancelled', message: '💔 Đã hủy lời mời cầu hôn.' });
  } catch { res.status(500).json({ error: 'Lỗi hủy lời mời cầu hôn.' }); }
});

app.post('/api/marry/divorce', async (req, res) => {
  const payload = getAuthUser(req);
  if (!payload) return res.status(401).json({ error: 'Chưa đăng nhập.' });
  try {
    const me = await User.findOne({ memberId: payload.memberId });
    if (!me || !me.spouseId) return res.status(400).json({ error: 'Bạn hiện đang độc thân!' });
    const oldSpouseId = me.spouseId;
    me.spouseId = null; me.spouseName = ''; await me.save();
    const spouse = await User.findOne({ memberId: oldSpouseId });
    if (spouse && spouse.spouseId === me.memberId) {
      spouse.spouseId = null; spouse.spouseName = ''; await spouse.save();
      await createAndPushNotif({ toId: oldSpouseId, fromUser: me, text: '💔 Đã hủy kết hôn với bạn.' });
    }
    res.json({ message: '💔 Đã hủy kết hôn thành công.', me: sanitizeUser(me) });
  } catch { res.status(500).json({ error: 'Lỗi xử lý hủy kết hôn.' }); }
});

// ===== TƯỜNG NHÀ, STORY, BẢNG TIN, DIỄN ĐÀN =====
app.get('/api/wall/:ownerId', async (req, res) => {
  if (!getAuthUser(req)) return res.status(401).json({ error: 'Chưa đăng nhập.' });
  const ownerId = Number(req.params.ownerId);
  if (!Number.isInteger(ownerId)) return res.status(400).json({ error: 'ID không hợp lệ.' });
  try { res.json({ posts: await WallPost.find({ ownerId }).sort({ createdAt: -1 }).limit(30).lean() }); }
  catch { res.status(500).json({ error: 'Lỗi tải tường nhà.' }); }
});

app.post('/api/wall/:ownerId', async (req, res) => {
  const payload = getAuthUser(req);
  if (!payload) return res.status(401).json({ error: 'Chưa đăng nhập.' });
  const ownerId = Number(req.params.ownerId), text = String(req.body.text || '').trim().slice(0, 500), image = String(req.body.image || '').trim();
  if (!isValidImageStr(image)) return res.status(400).json({ error: 'Ảnh không hợp lệ hoặc quá lớn.' });
  if (!text && !image) return res.status(400).json({ error: 'Vui lòng nhập nội dung hoặc chọn ảnh.' });
  try {
    const author = await User.findOne({ memberId: payload.memberId }).lean();
    if (!author) return res.status(404).json({ error: 'Không tìm thấy tài khoản.' });
    const post = await WallPost.create({
      ownerId, authorId: author.memberId, authorName: author.nickname || author.username,
      authorAvatar: author.avatar || '', authorGender: author.gender || 'Nữ', text, image
    });
    if (ownerId !== author.memberId) await createAndPushNotif({ toId: ownerId, fromUser: author, text: 'Đã viết lên tường nhà của bạn.' });
    res.json({ post });
  } catch { res.status(500).json({ error: 'Lỗi đăng bài.' }); }
});

app.post('/api/wall/post/:postId/like', async (req, res) => {
  const payload = getAuthUser(req);
  if (!payload) return res.status(401).json({ error: 'Chưa đăng nhập.' });
  try {
    const post = await WallPost.findById(req.params.postId);
    if (!post) return res.status(404).json({ error: 'Bài viết không tồn tại.' });
    const idx = post.likes.indexOf(payload.memberId);
    if (idx === -1) post.likes.push(payload.memberId); else post.likes.splice(idx, 1);
    await post.save(); res.json({ likes: post.likes });
  } catch { res.status(500).json({ error: 'Lỗi thích bài viết.' }); }
});

app.post('/api/wall/post/:postId/comment', async (req, res) => {
  const payload = getAuthUser(req);
  if (!payload) return res.status(401).json({ error: 'Chưa đăng nhập.' });
  const text = String(req.body.text || '').trim().slice(0, 300);
  if (!text) return res.status(400).json({ error: 'Vui lòng nhập bình luận.' });
  try {
    const [post, author] = await Promise.all([WallPost.findById(req.params.postId), User.findOne({ memberId: payload.memberId }).lean()]);
    if (!post || !author) return res.status(404).json({ error: 'Không tìm thấy bài viết.' });
    post.comments.push({ authorId: author.memberId, authorName: author.nickname || author.username, authorGender: author.gender || 'Nữ', text });
    await post.save();
    if (post.authorId !== author.memberId) await createAndPushNotif({ toId: post.authorId, fromUser: author, text: 'Đã bình luận vào bài viết của bạn.' });
    res.json({ comments: post.comments });
  } catch { res.status(500).json({ error: 'Lỗi bình luận.' }); }
});

app.delete('/api/wall/post/:postId', async (req, res) => {
  const payload = getAuthUser(req);
  if (!payload) return res.status(401).json({ error: 'Chưa đăng nhập.' });
  try {
    const [post, me] = await Promise.all([WallPost.findById(req.params.postId), User.findOne({ memberId: payload.memberId }).lean()]);
    if (!post) return res.status(404).json({ error: 'Bài viết không tồn tại.' });
    const isAdmin = me && String(me.role).toLowerCase() === 'admin';
    if (post.ownerId !== payload.memberId && post.authorId !== payload.memberId && !isAdmin) return res.status(403).json({ error: 'Không có quyền xóa.' });
    await WallPost.findByIdAndDelete(req.params.postId); res.json({ message: 'Đã xóa bài viết.' });
  } catch { res.status(500).json({ error: 'Lỗi xóa bài viết.' }); }
});

app.get('/api/stories', async (req, res) => {
  if (!getAuthUser(req)) return res.status(401).json({ error: 'Chưa đăng nhập.' });
  try {
    const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
    res.json({ stories: await Story.find({ createdAt: { $gte: since } }).sort({ createdAt: -1 }).limit(20).lean() });
  } catch { res.status(500).json({ error: 'Lỗi tải Story.' }); }
});

app.post('/api/stories', async (req, res) => {
  const payload = getAuthUser(req);
  if (!payload) return res.status(401).json({ error: 'Chưa đăng nhập.' });
  const text = String(req.body.text || '').trim().slice(0, 150), image = String(req.body.image || '').trim();
  if (!isValidImageStr(image)) return res.status(400).json({ error: 'Ảnh Story không hợp lệ hoặc quá lớn.' });
  if (!text && !image) return res.status(400).json({ error: 'Hãy nhập chữ hoặc chọn ảnh!' });
  try {
    const author = await User.findOne({ memberId: payload.memberId }).lean();
    if (!author) return res.status(404).json({ error: 'Không tìm thấy tài khoản.' });
    const bg = STORY_BGS[Math.floor(Math.random() * STORY_BGS.length)];
    res.json({ story: await Story.create({ authorId: author.memberId, authorName: author.nickname || author.username, authorAvatar: author.avatar || '', image, text, bg }) });
  } catch { res.status(500).json({ error: 'Lỗi đăng Story.' }); }
});

app.delete('/api/stories/:id', async (req, res) => {
  const payload = getAuthUser(req);
  if (!payload) return res.status(401).json({ error: 'Chưa đăng nhập.' });
  try {
    const [st, me] = await Promise.all([Story.findById(req.params.id), User.findOne({ memberId: payload.memberId }).lean()]);
    if (!st) return res.status(404).json({ error: 'Story không tồn tại.' });
    const isAdmin = me && String(me.role).toLowerCase() === 'admin';
    if (st.authorId !== payload.memberId && !isAdmin) return res.status(403).json({ error: 'Không có quyền xóa.' });
    await Story.findByIdAndDelete(req.params.id); res.json({ message: 'Đã xóa Story.' });
  } catch { res.status(500).json({ error: 'Lỗi xóa Story.' }); }
});

app.get('/api/feed', async (req, res) => {
  const payload = getAuthUser(req);
  if (!payload) return res.status(401).json({ error: 'Chưa đăng nhập.' });
  const sort = String(req.query.sort || 'featured'), filter = String(req.query.filter || 'all');
  if (filter === 'video' || filter === 'voice' || filter === 'audio') return res.json({ posts: [] });
  try {
    const query = {};
    if (filter === 'album') query.image = { $ne: '' };
    if (sort === 'following') {
      const me = await User.findOne({ memberId: payload.memberId }).lean();
      query.authorId = { $in: [...(me?.following || []), payload.memberId] };
    }
    let posts = await WallPost.find(query).sort({ createdAt: -1 }).limit(40).lean();
    if (sort === 'featured') posts.sort((a, b) => (b.likes?.length || 0) - (a.likes?.length || 0) || new Date(b.createdAt) - new Date(a.createdAt));
    res.json({ posts });
  } catch { res.status(500).json({ error: 'Lỗi tải bảng tin.' }); }
});

app.get('/api/forum', async (req, res) => {
  if (!getAuthUser(req)) return res.status(401).json({ error: 'Chưa đăng nhập.' });
  try {
    const category = String(req.query.category || 'all'), q = String(req.query.q || '').trim(), filter = {};
    if (VALID_CATEGORIES.includes(category)) filter.category = category;
    if (q) filter.title = { $regex: q, $options: 'i' };
    const [threads, allCount, replyAgg] = await Promise.all([
      ForumThread.find(filter).sort({ lastReplyAt: -1 }).limit(40).lean(),
      ForumThread.countDocuments(),
      ForumThread.aggregate([{ $project: { c: { $size: '$replies' } } }, { $group: { _id: null, total: { $sum: '$c' } } }])
    ]);
    res.json({
      threads: threads.map(t => ({ ...t, replyCount: t.replies ? t.replies.length : 0, replies: undefined })),
      totalThreads: allCount, totalReplies: replyAgg[0] ? replyAgg[0].total : 0, onlineCount: buildOnlinePayload().totalOnline
    });
  } catch { res.status(500).json({ error: 'Lỗi tải diễn đàn.' }); }
});

app.post('/api/forum', async (req, res) => {
  const payload = getAuthUser(req);
  if (!payload) return res.status(401).json({ error: 'Chưa đăng nhập.' });
  const title = String(req.body.title || '').trim().slice(0, 120), content = String(req.body.content || '').trim().slice(0, 3000);
  const category = VALID_CATEGORIES.includes(req.body.category) ? req.body.category : 'Cuộc sống', image = String(req.body.image || '').trim();
  if (title.length < 3) return res.status(400).json({ error: 'Tiêu đề bài viết phải từ 3 ký tự trở lên.' });
  if (!content && !image) return res.status(400).json({ error: 'Vui lòng nhập nội dung bài viết.' });
  if (!isValidImageStr(image)) return res.status(400).json({ error: 'Ảnh không hợp lệ hoặc quá lớn.' });
  try {
    const author = await User.findOne({ memberId: payload.memberId }).lean();
    if (!author) return res.status(404).json({ error: 'Không tìm thấy tài khoản.' });
    const thread = await ForumThread.create({
      title, category, content, image, authorId: author.memberId, authorName: author.nickname || author.username,
      authorAvatar: author.avatar || '', authorGender: author.gender || 'Nữ',
      lastReplyAuthor: author.nickname || author.username, lastReplyAt: new Date()
    });
    res.json({ thread });
  } catch { res.status(500).json({ error: 'Lỗi tạo chủ đề mới.' }); }
});

app.get('/api/forum/:id', async (req, res) => {
  if (!getAuthUser(req)) return res.status(401).json({ error: 'Chưa đăng nhập.' });
  if (!mongoose.Types.ObjectId.isValid(req.params.id)) return res.status(400).json({ error: 'ID không hợp lệ.' });
  try {
    const thread = await ForumThread.findById(req.params.id).lean();
    if (!thread) return res.status(404).json({ error: 'Chủ đề không tồn tại.' });
    res.json({ thread });
  } catch { res.status(500).json({ error: 'Lỗi tải chủ đề.' }); }
});

app.post('/api/forum/:id/reply', async (req, res) => {
  const payload = getAuthUser(req);
  if (!payload) return res.status(401).json({ error: 'Chưa đăng nhập.' });
  const text = String(req.body.text || '').trim().slice(0, 1000);
  if (!text) return res.status(400).json({ error: 'Vui lòng nhập nội dung trả lời.' });
  try {
    const [thread, author] = await Promise.all([ForumThread.findById(req.params.id), User.findOne({ memberId: payload.memberId }).lean()]);
    if (!thread || !author) return res.status(404).json({ error: 'Chủ đề không tồn tại.' });
    const name = author.nickname || author.username;
    thread.replies.push({ authorId: author.memberId, authorName: name, authorAvatar: author.avatar || '', authorGender: author.gender || 'Nữ', text });
    thread.lastReplyAuthor = name; thread.lastReplyAt = new Date(); await thread.save();
    if (thread.authorId !== author.memberId) await createAndPushNotif({ toId: thread.authorId, fromUser: author, text: `Đã trả lời trong chủ đề "${thread.title}".` });
    res.json({ thread });
  } catch { res.status(500).json({ error: 'Lỗi gửi trả lời.' }); }
});

app.delete('/api/forum/:id', async (req, res) => {
  const payload = getAuthUser(req);
  if (!payload) return res.status(401).json({ error: 'Chưa đăng nhập.' });
  try {
    const [thread, me] = await Promise.all([ForumThread.findById(req.params.id), User.findOne({ memberId: payload.memberId }).lean()]);
    if (!thread) return res.status(404).json({ error: 'Chủ đề không tồn tại.' });
    const isAdmin = me && String(me.role).toLowerCase() === 'admin';
    if (thread.authorId !== payload.memberId && !isAdmin) return res.status(403).json({ error: 'Bạn không có quyền xóa chủ đề này.' });
    await ForumThread.findByIdAndDelete(req.params.id); res.json({ message: 'Đã xóa chủ đề.' });
  } catch { res.status(500).json({ error: 'Lỗi xóa chủ đề.' }); }
});

// ===== BẠN BÈ, FOLLOW, QUÀ TẶNG =====
app.post('/api/user/:id/friend', async (req, res) => {
  const payload = getAuthUser(req);
  if (!payload) return res.status(401).json({ error: 'Chưa đăng nhập.' });
  const targetId = Number(req.params.id);
  if (!Number.isInteger(targetId) || targetId === payload.memberId) return res.status(400).json({ error: 'ID không hợp lệ.' });
  try {
    const [me, target] = await Promise.all([User.findOne({ memberId: payload.memberId }), User.findOne({ memberId: targetId })]);
    if (!me || !target) return res.status(404).json({ error: 'Không tìm thấy người dùng.' });
    if (me.friends.includes(targetId)) return res.json({ status: 'friends', message: 'Hai bạn đã là bạn bè!' });
    if (me.friendRequests.includes(targetId)) {
      me.friendRequests = me.friendRequests.filter(id => id !== targetId); me.friends.push(targetId);
      if (!target.friends.includes(me.memberId)) target.friends.push(me.memberId);
      await Promise.all([me.save(), target.save()]);
      await createAndPushNotif({ toId: targetId, fromUser: me, text: 'Đã chấp nhận lời mời kết bạn.' });
      return res.json({ status: 'friends', message: 'Đã chấp nhận kết bạn!', me: sanitizeUser(me) });
    }
    if (!target.friendRequests.includes(me.memberId)) {
      target.friendRequests.push(me.memberId); await target.save();
      await createAndPushNotif({ toId: targetId, fromUser: me, text: 'Đã gửi cho bạn một lời mời kết bạn.' });
    }
    res.json({ status: 'requested', message: 'Đã gửi lời mời kết bạn!', me: sanitizeUser(me) });
  } catch { res.status(500).json({ error: 'Lỗi xử lý kết bạn.' }); }
});

app.post('/api/user/:id/accept-friend', async (req, res) => {
  const payload = getAuthUser(req);
  if (!payload) return res.status(401).json({ error: 'Chưa đăng nhập.' });
  const targetId = Number(req.params.id);
  try {
    const [me, target] = await Promise.all([User.findOne({ memberId: payload.memberId }), User.findOne({ memberId: targetId })]);
    if (!me || !target) return res.status(404).json({ error: 'Không tìm thấy người dùng.' });
    me.friendRequests = me.friendRequests.filter(id => id !== targetId);
    if (!me.friends.includes(targetId)) me.friends.push(targetId);
    if (!target.friends.includes(me.memberId)) target.friends.push(me.memberId);
    await Promise.all([me.save(), target.save()]);
    await createAndPushNotif({ toId: targetId, fromUser: me, text: 'Đã chấp nhận lời mời kết bạn.' });
    res.json({ message: 'Đã trở thành bạn bè!', me: sanitizeUser(me) });
  } catch { res.status(500).json({ error: 'Lỗi chấp nhận kết bạn.' }); }
});

app.post('/api/user/:id/unfriend', async (req, res) => {
  const payload = getAuthUser(req);
  if (!payload) return res.status(401).json({ error: 'Chưa đăng nhập.' });
  const targetId = Number(req.params.id);
  try {
    const [me, target] = await Promise.all([User.findOne({ memberId: payload.memberId }), User.findOne({ memberId: targetId })]);
    if (!me) return res.status(404).json({ error: 'Không tìm thấy tài khoản.' });
    me.friends = me.friends.filter(id => id !== targetId); await me.save();
    if (target) { target.friends = target.friends.filter(id => id !== me.memberId); await target.save(); }
    res.json({ message: 'Đã hủy kết bạn.', me: sanitizeUser(me) });
  } catch { res.status(500).json({ error: 'Lỗi hủy kết bạn.' }); }
});

app.post('/api/user/:id/cancel-friend', async (req, res) => {
  const payload = getAuthUser(req);
  if (!payload) return res.status(401).json({ error: 'Chưa đăng nhập.' });
  const targetId = Number(req.params.id);
  try {
    const [me, target] = await Promise.all([User.findOne({ memberId: payload.memberId }), User.findOne({ memberId: targetId })]);
    if (me) { me.friendRequests = me.friendRequests.filter(id => id !== targetId); await me.save(); }
    if (target) { target.friendRequests = target.friendRequests.filter(id => id !== payload.memberId); await target.save(); }
    res.json({ message: 'Đã hủy lời mời kết bạn.' });
  } catch { res.status(500).json({ error: 'Lỗi hủy lời mời.' }); }
});

app.post('/api/user/:id/follow', async (req, res) => {
  const payload = getAuthUser(req);
  if (!payload) return res.status(401).json({ error: 'Chưa đăng nhập.' });
  const targetId = Number(req.params.id);
  if (!Number.isInteger(targetId) || targetId === payload.memberId) return res.status(400).json({ error: 'ID không hợp lệ.' });
  try {
    const [me, target] = await Promise.all([User.findOne({ memberId: payload.memberId }), User.findOne({ memberId: targetId })]);
    if (!me || !target) return res.status(404).json({ error: 'Không tìm thấy người dùng.' });
    const already = me.following.includes(targetId);
    if (already) { me.following = me.following.filter(id => id !== targetId); target.followers = target.followers.filter(id => id !== me.memberId); }
    else { me.following.push(targetId); if (!target.followers.includes(me.memberId)) target.followers.push(me.memberId); await createAndPushNotif({ toId: targetId, fromUser: me, text: 'Đã bắt đầu theo dõi (Follow) bạn.' }); }
    await Promise.all([me.save(), target.save()]);
    res.json({ following: !already, targetFollowers: target.followers.length, me: sanitizeUser(me) });
  } catch { res.status(500).json({ error: 'Lỗi follow.' }); }
});

app.post('/api/user/:id/gift', async (req, res) => {
  const payload = getAuthUser(req);
  if (!payload) return res.status(401).json({ error: 'Chưa đăng nhập.' });
  const targetId = Number(req.params.id), gift = GIFT_CATALOG.find(g => g.id === req.body.giftId);
  if (!gift) return res.status(400).json({ error: 'Quà tặng không hợp lệ.' });
  try {
    const [me, target] = await Promise.all([User.findOne({ memberId: payload.memberId }), User.findOne({ memberId: targetId })]);
    if (!me || !target) return res.status(404).json({ error: 'Không tìm thấy người dùng.' });
    if ((me.xu || 0) < gift.price) return res.status(400).json({ error: `Bạn không đủ ${gift.price} Xu để tặng món quà này.` });
    me.xu -= gift.price;
    const existingGift = target.gifts.find(g => g.id === gift.id);
    if (existingGift) existingGift.count += 1; else target.gifts.push({ id: gift.id, icon: gift.icon, name: gift.name, count: 1 });
    await Promise.all([me.save(), target.save()]);
    await createAndPushNotif({ toId: targetId, fromUser: me, text: `Đã tặng bạn món quà ${gift.icon} ${gift.name}!` });
    res.json({ message: `Đã tặng ${gift.icon} ${gift.name} thành công!`, me: sanitizeUser(me), targetGifts: target.gifts });
  } catch { res.status(500).json({ error: 'Lỗi tặng quà.' }); }
});

app.get('/api/friends', async (req, res) => {
  const payload = getAuthUser(req);
  if (!payload) return res.status(401).json({ error: 'Chưa đăng nhập.' });
  try {
    const me = await User.findOne({ memberId: payload.memberId }).lean();
    const [friendsRaw, requestsRaw, sentRaw] = await Promise.all([
      User.find({ memberId: { $in: me.friends || [] } }).select('memberId username nickname avatar gender role mood lastActiveAt').lean(),
      User.find({ memberId: { $in: me.friendRequests || [] } }).select('memberId username nickname avatar gender role mood lastActiveAt').lean(),
      User.find({ friendRequests: payload.memberId }).select('memberId username nickname avatar gender role mood lastActiveAt').lean()
    ]);
    const decorate = (list) => list.map(u => ({ ...u, username: u.nickname || u.username, isOnline: isMemberVisiblyOnline(u.memberId) }));
    res.json({ friends: decorate(friendsRaw), requests: decorate(requestsRaw), sent: decorate(sentRaw) });
  } catch { res.status(500).json({ error: 'Lỗi tải bạn bè.' }); }
});

// ===== THÔNG BÁO & TIN NHẮN RIÊNG =====
app.get('/api/notifications', async (req, res) => {
  const payload = getAuthUser(req);
  if (!payload) return res.status(401).json({ error: 'Chưa đăng nhập.' });
  try {
    const list = await Notification.find({ toId: payload.memberId }).sort({ createdAt: -1 }).limit(30).lean();
    await Notification.updateMany({ toId: payload.memberId, read: false }, { read: true });
    res.json({ notifications: list });
  } catch { res.status(500).json({ error: 'Lỗi tải thông báo.' }); }
});

app.get('/api/mail/conversations', async (req, res) => {
  const payload = getAuthUser(req);
  if (!payload) return res.status(401).json({ error: 'Chưa đăng nhập.' });
  const myId = payload.memberId;
  try {
    const msgs = await PrivateMessage.find({
      $or: [{ fromId: myId }, { toId: myId }],
      deletedFor: { $ne: myId }
    }).sort({ createdAt: -1 }).limit(300).lean();
    const partnerMap = new Map();
    for (const m of msgs) {
      const partnerId = m.fromId === myId ? m.toId : m.fromId;
      if (!partnerMap.has(partnerId)) {
        partnerMap.set(partnerId, {
          partnerId,
          lastText: m.recalled ? '🚫 Tin nhắn đã được thu hồi' : m.text,
          lastRecalled: !!m.recalled,
          isFromMe: m.fromId === myId,
          createdAt: m.createdAt,
          unread: (!m.read && m.toId === myId) ? 1 : 0
        });
      } else if (!m.read && m.toId === myId) {
        partnerMap.get(partnerId).unread++;
      }
    }
    const partnerIds = Array.from(partnerMap.keys());
    const users = await User.find({ memberId: { $in: partnerIds } }).select('memberId username nickname avatar gender role').lean();
    const userById = new Map(users.map(u => [u.memberId, u]));
    const conversations = partnerIds.map(pid => {
      const u = userById.get(pid) || { memberId: pid, username: `ID ${pid}`, avatar: '', gender: 'Nữ', role: 'Thành viên' };
      return { ...partnerMap.get(pid), username: u.nickname || u.username, avatar: u.avatar, gender: u.gender, role: u.role, isOnline: isMemberVisiblyOnline(pid) };
    });
    res.json({ conversations });
  } catch { res.status(500).json({ error: 'Lỗi tải hộp thoại.' }); }
});

app.get('/api/mail/thread/:partnerId', async (req, res) => {
  const payload = getAuthUser(req);
  if (!payload) return res.status(401).json({ error: 'Chưa đăng nhập.' });
  const myId = payload.memberId, partnerId = Number(req.params.partnerId);
  if (!Number.isInteger(partnerId)) return res.status(400).json({ error: 'ID không hợp lệ.' });
  try {
    const [partner, messages] = await Promise.all([
      User.findOne({ memberId: partnerId }).select('memberId username nickname avatar gender role').lean(),
      PrivateMessage.find({
        $or: [{ fromId: myId, toId: partnerId }, { fromId: partnerId, toId: myId }],
        deletedFor: { $ne: myId }
      }).sort({ createdAt: 1 }).limit(80).lean()
    ]);
    if (!partner) return res.status(404).json({ error: 'Người dùng không tồn tại.' });
    await PrivateMessage.updateMany({ fromId: partnerId, toId: myId, read: false }, { read: true });
    res.json({ partner: { ...partner, username: partner.nickname || partner.username }, messages });
  } catch { res.status(500).json({ error: 'Lỗi tải cuộc trò chuyện.' }); }
});

app.post('/api/mail/send', async (req, res) => {
  const payload = getAuthUser(req);
  if (!payload) return res.status(401).json({ error: 'Chưa đăng nhập.' });
  const toId = Number(req.body.toId), text = String(req.body.text || '').trim().slice(0, 500);
  if (!Number.isInteger(toId) || toId === payload.memberId || !text) return res.status(400).json({ error: 'Thông tin không hợp lệ.' });
  try {
    const [me, target] = await Promise.all([User.findOne({ memberId: payload.memberId }).lean(), User.findOne({ memberId: toId }).lean()]);
    if (!me || !target) return res.status(404).json({ error: 'Không tìm thấy người nhận.' });
    const isAdmin = String(me.role || '').toLowerCase() === 'admin';
    if (!isAdmin) {
      const rule = target.privacyMessage || 'all';
      if (rule === 'friends' && !(target.friends || []).includes(me.memberId)) return res.status(403).json({ error: 'Người dùng này cài đặt chỉ cho phép bạn bè mới có thể nhắn tin!' });
      if (rule === 'contacts') {
        const isContact = (target.friends || []).includes(me.memberId) || (target.following || []).includes(me.memberId) || !!(await PrivateMessage.exists({ fromId: target.memberId, toId: me.memberId }));
        if (!isContact) return res.status(403).json({ error: 'Người dùng này cài đặt chỉ nhận tin nhắn từ người trong danh bạ!' });
      }
    }
    const msg = await PrivateMessage.create({ fromId: me.memberId, toId, text });
    emitToMember(toId, 'new mail', { ...msg.toObject(), fromName: me.nickname || me.username });
    res.json({ message: msg });
  } catch { res.status(500).json({ error: 'Lỗi gửi tin nhắn riêng.' }); }
});

app.delete('/api/mail/conversation/:partnerId', async (req, res) => {
  const payload = getAuthUser(req);
  if (!payload) return res.status(401).json({ error: 'Chưa đăng nhập.' });
  const myId = payload.memberId, partnerId = Number(req.params.partnerId);
  if (!Number.isInteger(partnerId)) return res.status(400).json({ error: 'ID không hợp lệ.' });
  try {
    await PrivateMessage.updateMany(
      { $or: [{ fromId: myId, toId: partnerId }, { fromId: partnerId, toId: myId }] },
      { $addToSet: { deletedFor: myId } }
    );
    await PrivateMessage.updateMany({ fromId: partnerId, toId: myId, read: false }, { read: true });
    res.json({ message: 'Đã xóa cuộc trò chuyện.' });
  } catch { res.status(500).json({ error: 'Lỗi xóa cuộc trò chuyện.' }); }
});

app.delete('/api/mail/message/:msgId', async (req, res) => {
  const payload = getAuthUser(req);
  if (!payload) return res.status(401).json({ error: 'Chưa đăng nhập.' });
  if (!mongoose.Types.ObjectId.isValid(req.params.msgId)) return res.status(400).json({ error: 'ID tin nhắn không hợp lệ.' });
  const myId = payload.memberId;
  try {
    const msg = await PrivateMessage.findOne({ _id: req.params.msgId, $or: [{ fromId: myId }, { toId: myId }] });
    if (!msg) return res.status(404).json({ error: 'Không tìm thấy tin nhắn.' });
    await PrivateMessage.updateOne(
      { _id: msg._id },
      { $addToSet: { deletedFor: myId }, ...(msg.toId === myId ? { $set: { read: true } } : {}) }
    );
    res.json({ message: 'Đã xóa tin nhắn phía bạn.' });
  } catch { res.status(500).json({ error: 'Lỗi xóa tin nhắn.' }); }
});

app.post('/api/mail/message/:msgId/recall', async (req, res) => {
  const payload = getAuthUser(req);
  if (!payload) return res.status(401).json({ error: 'Chưa đăng nhập.' });
  if (!mongoose.Types.ObjectId.isValid(req.params.msgId)) return res.status(400).json({ error: 'ID tin nhắn không hợp lệ.' });
  const myId = payload.memberId;
  try {
    const msg = await PrivateMessage.findOne({ _id: req.params.msgId, fromId: myId });
    if (!msg) return res.status(404).json({ error: 'Không tìm thấy tin nhắn của bạn.' });
    msg.recalled = true;
    msg.text = 'Tin nhắn đã được thu hồi';
    await msg.save();
    const ev = { msgId: String(msg._id), fromId: msg.fromId, toId: msg.toId };
    emitToMember(msg.toId, 'mail recalled', ev);
    emitToMember(myId, 'mail recalled', ev);
    res.json({ message: msg });
  } catch { res.status(500).json({ error: 'Lỗi thu hồi tin nhắn.' }); }
});

// ===== BXH, SHOUTBOX & ADMIN =====
app.get('/api/leaderboard', async (req, res) => {
  if (!getAuthUser(req)) return res.status(401).json({ error: 'Chưa đăng nhập.' });
  try {
    const topUsers = await User.find({ banned: { $ne: true } }).sort({ ctop: -1, xu: -1 }).limit(15).select('memberId username nickname ctop xu role gender').lean();
    res.json({ users: topUsers.map(u => ({ ...u, username: u.nickname || u.username })) });
  } catch { res.status(500).json({ error: 'Lỗi tải BXH.' }); }
});

app.get('/api/messages', async (req, res) => {
  if (!getAuthUser(req)) return res.status(401).json({ error: 'Chưa đăng nhập.' });
  const room = VALID_ROOMS.includes(req.query.room) ? req.query.room : 'Chat room';
  const page = Math.max(1, parseInt(req.query.page, 10) || 1), limit = Math.min(99, Math.max(5, parseInt(req.query.limit, 10) || 15));
  const query = room === 'Chat room' ? { $or: [{ room: 'Chat room' }, { room: { $exists: false } }] } : { room };
  try {
    const total = await Message.countDocuments(query);
    const messages = await Message.find(query).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).lean();
    res.json({ messages, total, page, totalPages: Math.max(1, Math.ceil(total / limit)) });
  } catch { res.status(500).json({ error: 'Lỗi tải tin nhắn.' }); }
});

function disconnectUserSockets(memberId) {
  for (const [sockId, info] of onlineUsers.entries()) {
    if (info.memberId === memberId) { const s = io.sockets.sockets.get(sockId); if (s) s.disconnect(true); }
  }
}

app.get('/api/admin/stats', requireAdmin, async (req, res) => {
  try {
    const [totalUsers, totalMessages, xuAgg] = await Promise.all([User.countDocuments(), Message.countDocuments(), User.aggregate([{ $group: { _id: null, totalXu: { $sum: '$xu' } } }])]);
    res.json({ totalUsers, totalMessages, totalOnline: onlineUsers.size, totalXu: xuAgg[0] ? xuAgg[0].totalXu : 0, admin: { username: req.adminUser.username, memberId: req.adminUser.memberId } });
  } catch { res.status(500).json({ error: 'Lỗi tải thống kê.' }); }
});

app.get('/api/admin/users', requireAdmin, async (req, res) => {
  try {
    const q = String(req.query.q || '').trim(); let filter = {};
    if (q) {
      const orConds = [{ username: { $regex: q, $options: 'i' } }, { email: { $regex: q, $options: 'i' } }];
      if (/^\d+$/.test(q)) orConds.push({ memberId: Number(q) });
      filter = { $or: orConds };
    }
    res.json({ users: await User.find(filter).select('-passwordHash').sort({ memberId: 1 }).limit(100).lean() });
  } catch { res.status(500).json({ error: 'Lỗi tải danh sách thành viên.' }); }
});

app.post('/api/admin/users/:memberId/reset-password', requireAdmin, async (req, res) => {
  const memberId = Number(req.params.memberId), newPassword = String(req.body.newPassword || '');
  if (!Number.isInteger(memberId) || newPassword.length < 6) return res.status(400).json({ error: 'Mật khẩu >= 6 ký tự.' });
  try {
    const updated = await User.findOneAndUpdate({ memberId }, { passwordHash: hashPassword(newPassword) }, { new: true }).lean();
    if (!updated) return res.status(404).json({ error: 'Không tìm thấy thành viên.' });
    res.json({ message: `Đã đặt lại mật khẩu cho ${updated.username} (ID: ${memberId}) thành công!` });
  } catch { res.status(500).json({ error: 'Lỗi đặt lại mật khẩu.' }); }
});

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
      if (memberId === req.adminUser.memberId && req.body.role !== 'Admin') return res.status(400).json({ error: 'Không thể tự hạ quyền Admin!' });
      updateData.role = req.body.role;
    }
    if (typeof req.body.banned === 'boolean') {
      if (memberId === req.adminUser.memberId && req.body.banned) return res.status(400).json({ error: 'Không thể tự khóa chính mình!' });
      updateData.banned = req.body.banned;
    }
    const updated = await User.findOneAndUpdate({ memberId }, updateData, { new: true }).select('-passwordHash').lean();
    if (!updated) return res.status(404).json({ error: 'Không tìm thấy thành viên.' });
    if (updated.banned) disconnectUserSockets(memberId);
    res.json({ user: updated });
  } catch { res.status(500).json({ error: 'Lỗi cập nhật.' }); }
});

app.delete('/api/admin/users/:memberId', requireAdmin, async (req, res) => {
  const memberId = Number(req.params.memberId);
  if (memberId === req.adminUser.memberId) return res.status(400).json({ error: 'Không thể tự xóa chính mình!' });
  try {
    const deleted = await User.findOneAndDelete({ memberId });
    if (!deleted) return res.status(404).json({ error: 'Không tìm thấy thành viên.' });
    disconnectUserSockets(memberId);
    res.json({ message: `Đã xóa tài khoản ${deleted.username} (ID: ${memberId}).` });
  } catch { res.status(500).json({ error: 'Lỗi xóa tài khoản.' }); }
});

app.get('/api/admin/messages', requireAdmin, async (req, res) => {
  try {
    const room = String(req.query.room || 'all'); let query = {};
    if (VALID_ROOMS.includes(room)) query = room === 'Chat room' ? { $or: [{ room: 'Chat room' }, { room: { $exists: false } }] } : { room };
    res.json({ messages: await Message.find(query).sort({ createdAt: -1 }).limit(60).lean() });
  } catch { res.status(500).json({ error: 'Lỗi tải tin nhắn.' }); }
});

app.delete('/api/admin/messages/:id', requireAdmin, async (req, res) => {
  if (!mongoose.Types.ObjectId.isValid(req.params.id)) return res.status(400).json({ error: 'ID không hợp lệ.' });
  try { await Message.findByIdAndDelete(req.params.id); io.emit('delete message', req.params.id); res.json({ message: 'Đã xóa tin nhắn.' }); }
  catch { res.status(500).json({ error: 'Lỗi xóa tin nhắn.' }); }
});

app.delete('/api/admin/messages-room/:room', requireAdmin, async (req, res) => {
  const room = decodeURIComponent(req.params.room || '');
  if (!VALID_ROOMS.includes(room)) return res.status(400).json({ error: 'Tên phòng không hợp lệ.' });
  try {
    const query = room === 'Chat room' ? { $or: [{ room: 'Chat room' }, { room: { $exists: false } }] } : { room };
    const result = await Message.deleteMany(query);
    res.json({ message: `Đã dọn sạch ${result.deletedCount} tin nhắn trong phòng ${room}.` });
  } catch { res.status(500).json({ error: 'Lỗi dọn phòng.' }); }
});

// ===== ĐIỀU HƯỚNG CÁC TRANG =====
app.get('/common.css', (req, res) => { res.set('Cache-Control', 'no-store'); res.sendFile(path.join(__dirname, 'common.css')); });
app.get('/common.js', (req, res) => { res.set('Cache-Control', 'no-store'); res.sendFile(path.join(__dirname, 'common.js')); });

app.get('/', (req, res) => res.sendFile(path.join(__dirname, 'login.html')));
app.get('/login', (req, res) => res.sendFile(path.join(__dirname, 'login.html')));
app.get('/home', (req, res) => res.sendFile(path.join(__dirname, 'home.html')));
app.get('/phong-ngam-sao', (req, res) => res.sendFile(path.join(__dirname, 'phong-ngam-sao.html')));
app.get('/troi-den-long', (req, res) => res.sendFile(path.join(__dirname, 'troi-den-long.html')));
app.get('/bien-dem', (req, res) => res.sendFile(path.join(__dirname, 'bien-dem.html')));
app.get('/cuc-quang', (req, res) => res.sendFile(path.join(__dirname, 'cuc-quang.html')));
app.get('/thao-nguyen-xanh', (req, res) => res.sendFile(path.join(__dirname, 'thao-nguyen-xanh.html')));
app.get('/dinh-doi-thao-nguyen', (req, res) => res.sendFile(path.join(__dirname, 'dinh-doi-thao-nguyen.html')));
app.get('/lung-chung-thien-ha', (req, res) => res.sendFile(path.join(__dirname, 'lung-chung-thien-ha.html')));
app.get('/online', (req, res) => res.sendFile(path.join(__dirname, 'online.html')));
app.get('/feed', (req, res) => res.sendFile(path.join(__dirname, 'feed.html')));
app.get('/users/feed', (req, res) => res.sendFile(path.join(__dirname, 'feed.html')));
app.get('/diendan', (req, res) => res.sendFile(path.join(__dirname, 'forum.html')));
app.get('/forum', (req, res) => res.sendFile(path.join(__dirname, 'forum.html')));
app.get('/friends', (req, res) => res.sendFile(path.join(__dirname, 'friends.html')));
app.get('/notifications', (req, res) => res.sendFile(path.join(__dirname, 'notifications.html')));
app.get('/mail', (req, res) => res.sendFile(path.join(__dirname, 'mail.html')));
app.get('/mail/box', (req, res) => res.sendFile(path.join(__dirname, 'mail.html')));
app.get('/profile', (req, res) => res.sendFile(path.join(__dirname, 'profile.html')));
app.get('/profile/edit', (req, res) => res.sendFile(path.join(__dirname, 'edit-profile.html')));
app.get('/profile/settings', (req, res) => res.sendFile(path.join(__dirname, 'settings.html')));
app.get('/profile/settings/privacy', (req, res) => res.sendFile(path.join(__dirname, 'settings.html')));
app.get('/settings', (req, res) => res.sendFile(path.join(__dirname, 'settings.html')));
app.get('/admin', (req, res) => res.sendFile(path.join(__dirname, 'admin.html')));

// ===== SOCKET.IO REAL-TIME (DÙNG MIDDLEWARE XÁC THỰC TRƯỚC KHI CONNECT) =====
const chillHistory = { 'phong-ngam-sao': [], 'troi-den-long': [], 'bien-dem': [] };
const auroraRoomState = { presetIdx: 0, waveEnabled: false, wishes: [], fireworkCycle: 0 };
const meadowRoomState = { skyIdx: 0, animalEnabled: true, musicTrack: 'sunflower', wishes: [] };
const seaRoomState = { sceneKey: 'cyan', moonPhase: 'full', wishes: [] };
const hilltopRoomState = { themeMode: 'auto', rainLevel: 'light', thunderOn: true, fogOn: false, waveOn: true, wishes: [] };
const GALAXY_FW_TYPES = ['chrysanthemum', 'peony', 'willow', 'palm', 'pistil', 'strobe', 'horsetail', 'comet_mine', 'pattern', 'crackle'];
const galaxyRoomState = { letters: [], autoShow: false, autoFwType: 'random' };

io.use(async (socket, next) => {
  const token = socket.handshake.auth && socket.handshake.auth.token;
  const user = verifyToken(token);
  if (!user) return next(new Error('Unauthorized'));
  try {
    const dbUser = await User.findOne({ memberId: user.memberId }).lean();
    if (!dbUser || dbUser.banned) return next(new Error('Forbidden'));
    socket.user = user;
    socket.dbUser = dbUser;
    next();
  } catch {
    next(new Error('ServerError'));
  }
});

io.on('connection', (socket) => {
  const user = socket.user;
  const dbUser = socket.dbUser;
  const connectedAt = Date.now();
  const initialRoom = 'Chat room';
  socket.join(initialRoom);
  onlineUsers.set(socket.id, {
    memberId: dbUser.memberId, username: dbUser.nickname || dbUser.username, avatar: dbUser.avatar || '',
    gender: dbUser.gender || 'Nữ', role: dbUser.role || 'Thành viên', mood: dbUser.mood || '',
    hideOnline: dbUser.privacyOnline === 'hidden',
    room: initialRoom, location: 'Trang chủ', connectedAt
  });
  broadcastOnlineStats();

  socket.on('join room', (roomName) => {
    if (!VALID_ROOMS.includes(roomName)) return;
    const cleanRoom = roomName;
    const info = onlineUsers.get(socket.id);
    if (!info) return;
    if (info.room) socket.leave(info.room);
    socket.join(cleanRoom);
    info.room = cleanRoom;
    info.location = cleanRoom === 'Trò chơi' ? 'Khu giải trí' : `Phòng: ${cleanRoom}`;
    broadcastOnlineStats();
  });

  socket.on('set location', (loc) => {
    const info = onlineUsers.get(socket.id);
    if (!info) return;
    info.location = String(loc || 'Trang chủ').slice(0, 40);
    broadcastOnlineStats();
  });

  socket.on('join chill', (roomKey) => {
    const locNames = {
      'phong-ngam-sao': 'Phòng ngắm sao',
      'troi-den-long': 'Bầu trời đèn lồng',
      'bien-dem': 'Ngắm biển đêm',
      'cuc-quang': 'Ngắm cực quang',
      'thao-nguyen-xanh': 'Thảo nguyên xanh',
      'dinh-doi-thao-nguyen': 'Đỉnh đồi thảo nguyên',
      'lung-chung-thien-ha': 'Lưng chừng thiên hà'
    };
    if (!locNames[roomKey]) return;
    const info = onlineUsers.get(socket.id);
    if (info) {
      if (info.room) socket.leave(info.room);
      socket.join('chill:' + roomKey);
      info.room = 'chill:' + roomKey;
      info.location = locNames[roomKey];
      broadcastOnlineStats();
    } else {
      socket.join('chill:' + roomKey);
    }
    if (chillHistory[roomKey]) socket.emit('chill history', chillHistory[roomKey]);
    if (roomKey === 'cuc-quang') socket.emit('aurora init', auroraRoomState);
    if (roomKey === 'thao-nguyen-xanh') socket.emit('meadow init', meadowRoomState);
    if (roomKey === 'bien-dem') socket.emit('sea init', seaRoomState);
    if (roomKey === 'dinh-doi-thao-nguyen') socket.emit('hilltop init', hilltopRoomState);
    if (roomKey === 'lung-chung-thien-ha') socket.emit('galaxy init', galaxyRoomState);
  });

  socket.on('chill message', (payload) => {
    const roomKey = payload && payload.room;
    if (!chillHistory[roomKey]) return;
    const targetRoom = 'chill:' + roomKey;
    if (!socket.rooms.has(targetRoom)) socket.join(targetRoom);
    const text = String((payload && payload.text) || '').trim().slice(0, 120);
    if (!text) return;
    chillHistory[roomKey].push(text);
    if (chillHistory[roomKey].length > 5) chillHistory[roomKey].shift();
    io.to(targetRoom).emit('chill message', { text });
  });

  socket.on('aurora action', (payload) => {
    if (!payload || !payload.action) return;
    const roomName = 'chill:cuc-quang';
    if (!socket.rooms.has(roomName)) socket.join(roomName);
    const act = payload.action;
    if (act === 'wish-star' || act === 'wish-lantern') {
      const text = String(payload.text || '').trim().slice(0, 68);
      if (!text) return;
      if (act === 'wish-star') { auroraRoomState.wishes.push(text); if (auroraRoomState.wishes.length > 5) auroraRoomState.wishes.shift(); }
      io.to(roomName).emit('aurora action', { action: act, text });
    } else if (act === 'wave') {
      auroraRoomState.waveEnabled = !!payload.enabled;
      io.to(roomName).emit('aurora action', { action: 'wave', enabled: auroraRoomState.waveEnabled });
    } else if (act === 'preset') {
      auroraRoomState.presetIdx = Math.abs(parseInt(payload.idx, 10) || 0) % 5;
      io.to(roomName).emit('aurora action', { action: 'preset', idx: auroraRoomState.presetIdx });
    } else if (act === 'firework') {
      const cycle = auroraRoomState.fireworkCycle++;
      io.to(roomName).emit('aurora action', { action: 'firework', cycle });
    } else if (act === 'sparkle' || act === 'dandelion-touch') {
      const nx = Math.max(0, Math.min(1, Number(payload.nx) || 0.5)), ny = Math.max(0, Math.min(1, Number(payload.ny) || 0.5));
      io.to(roomName).emit('aurora action', { action: act, nx, ny });
    } else if (['meteor', 'firefly', 'lantern', 'dandelion'].includes(act)) {
      io.to(roomName).emit('aurora action', { action: act });
    }
  });

  socket.on('meadow action', (payload) => {
    if (!payload || !payload.action) return;
    const roomName = 'chill:thao-nguyen-xanh';
    if (!socket.rooms.has(roomName)) socket.join(roomName);
    const act = payload.action;
    if (act === 'chat') {
      const text = String(payload.text || '').trim().slice(0, 60);
      if (!text) return;
      meadowRoomState.wishes.push(text); if (meadowRoomState.wishes.length > 5) meadowRoomState.wishes.shift();
      io.to(roomName).emit('meadow action', { action: 'chat', text });
    } else if (act === 'sky') {
      meadowRoomState.skyIdx = Math.abs(parseInt(payload.idx, 10) || 0) % 4;
      io.to(roomName).emit('meadow action', { action: 'sky', idx: meadowRoomState.skyIdx });
    } else if (act === 'animal-toggle') {
      meadowRoomState.animalEnabled = !!payload.enabled;
      io.to(roomName).emit('meadow action', { action: 'animal-toggle', enabled: meadowRoomState.animalEnabled });
    } else if (act === 'music') {
      const allowed = ['sunflower', 'sunset', 'calm', 'box', 'none'];
      if (!allowed.includes(payload.trackId)) return;
      meadowRoomState.musicTrack = payload.trackId;
      io.to(roomName).emit('meadow action', { action: 'music', trackId: payload.trackId });
    } else if (act === 'music-url') {
      const url = String(payload.url || '').trim().slice(0, 400);
      if (/^https?:\/\//i.test(url)) io.to(roomName).emit('meadow action', { action: 'music-url', url });
    } else if (act === 'kite-start' || act === 'kite-move' || act === 'kite-end') {
      socket.broadcast.to(roomName).emit('meadow action', { ...payload, senderId: socket.id });
    }
  });

  socket.on('sea action', (payload) => {
    if (!payload || !payload.action) return;
    const roomName = 'chill:bien-dem';
    if (!socket.rooms.has(roomName)) socket.join(roomName);
    const act = payload.action;
    const validScenes = ['cyan', 'purple', 'pink', 'aurora', 'golden'];
    const validMoons = ['full', 'gibbous', 'half', 'crescent'];
    const validFwTypes = ['heart', 'petal', 'ring', 'peony', 'willow', 'star'];

    if (act === 'message') {
      const text = String(payload.text || '').trim().slice(0, 120);
      if (!text) return;
      seaRoomState.wishes.push(text);
      if (seaRoomState.wishes.length > 3) seaRoomState.wishes.shift();
      io.to(roomName).emit('sea action', { action: 'message', text });
    } else if (act === 'scene') {
      if (validScenes.includes(payload.sceneKey)) seaRoomState.sceneKey = payload.sceneKey;
      if (validMoons.includes(payload.moonPhase)) seaRoomState.moonPhase = payload.moonPhase;
      io.to(roomName).emit('sea action', {
        action: 'scene',
        sceneKey: seaRoomState.sceneKey,
        moonPhase: seaRoomState.moonPhase
      });
    } else if (act === 'lantern') {
      const nx = Math.max(0.05, Math.min(0.95, Number(payload.nx) || 0.5));
      const ny = Math.max(0.1, Math.min(0.92, Number(payload.ny) || 0.6));
      const count = payload.count === 2 ? 2 : 1;
      io.to(roomName).emit('sea action', { action: 'lantern', nx, ny, count });
    } else if (act === 'lotus') {
      const nx = Math.max(0.15, Math.min(0.85, Number(payload.nx) || 0.5));
      const palIdx = Math.abs(parseInt(payload.palIdx, 10) || 0) % 4;
      io.to(roomName).emit('sea action', { action: 'lotus', nx, palIdx });
    } else if (act === 'firework' && Array.isArray(payload.rockets)) {
      const rockets = payload.rockets.slice(0, 5).map(r => ({
        nx: Math.max(0.1, Math.min(0.9, Number(r.nx) || 0.5)),
        nty: Math.max(0.08, Math.min(0.45, Number(r.nty) || 0.2)),
        type: validFwTypes.includes(r.type) ? r.type : 'heart',
        delay: Math.max(0, Math.min(1500, parseInt(r.delay, 10) || 0))
      }));
      if (rockets.length) io.to(roomName).emit('sea action', { action: 'firework', rockets });
    }
  });

  socket.on('hilltop action', (payload) => {
    if (!payload || !payload.action) return;
    const roomName = 'chill:dinh-doi-thao-nguyen';
    if (!socket.rooms.has(roomName)) socket.join(roomName);
    const act = payload.action;
    const validThemes = ['auto', 'morning', 'noon', 'evening', 'night', 'rain', 'snow'];

    if (act === 'chat') {
      const text = String(payload.text || '').trim().slice(0, 60);
      if (!text) return;
      hilltopRoomState.wishes.push(text);
      if (hilltopRoomState.wishes.length > 5) hilltopRoomState.wishes.shift();
      io.to(roomName).emit('hilltop action', { action: 'chat', text });
    } else if (act === 'theme' && validThemes.includes(payload.themeMode)) {
      hilltopRoomState.themeMode = payload.themeMode;
      io.to(roomName).emit('hilltop action', { action: 'theme', themeMode: hilltopRoomState.themeMode });
    } else if (act === 'rain-level' && (payload.rainLevel === 'light' || payload.rainLevel === 'heavy')) {
      hilltopRoomState.rainLevel = payload.rainLevel;
      io.to(roomName).emit('hilltop action', { action: 'rain-level', rainLevel: hilltopRoomState.rainLevel });
    } else if (act === 'thunder-toggle') {
      hilltopRoomState.thunderOn = !!payload.thunderOn;
      io.to(roomName).emit('hilltop action', { action: 'thunder-toggle', thunderOn: hilltopRoomState.thunderOn });
    } else if (act === 'thunder-strike') {
      io.to(roomName).emit('hilltop action', {
        action: 'thunder-strike',
        xRatio: Math.max(0.12, Math.min(0.88, Number(payload.xRatio) || (0.14 + Math.random() * 0.72))),
        immediate: !!payload.immediate
      });
    } else if (act === 'fog-toggle') {
      hilltopRoomState.fogOn = !!payload.fogOn;
      io.to(roomName).emit('hilltop action', { action: 'fog-toggle', fogOn: hilltopRoomState.fogOn });
    } else if (act === 'wave-toggle') {
      hilltopRoomState.waveOn = !!payload.waveOn;
      io.to(roomName).emit('hilltop action', { action: 'wave-toggle', waveOn: hilltopRoomState.waveOn });
    } else if (act === 'bird-chirp') {
      io.to(roomName).emit('hilltop action', {
        action: 'bird-chirp',
        sp: Math.random(),
        pan: Math.random() * 1.7 - 0.85,
        force: true
      });
    } else if (act === 'rooster-crow') {
      io.to(roomName).emit('hilltop action', {
        action: 'rooster-crow',
        base: 490 + Math.random() * 70,
        pan: Math.random() * 1.3 - 0.65,
        force: true
      });
    }
  });

  socket.on('galaxy action', (payload) => {
    if (!payload || !payload.type) return;
    const roomName = 'chill:lung-chung-thien-ha';
    if (!socket.rooms.has(roomName)) socket.join(roomName);
    const act = payload.type;

    if (act === 'letter') {
      const text = String(payload.text || '').trim().slice(0, 85);
      if (!text) return;
      galaxyRoomState.letters.push(text);
      if (galaxyRoomState.letters.length > 9) galaxyRoomState.letters.shift();
      io.to(roomName).emit('galaxy action', {
        type: 'letter',
        text,
        senderId: socket.id
      });
    } else if (act === 'firework') {
      const validFw = ['chrysanthemum', 'peony', 'willow', 'palm', 'pistil', 'strobe', 'horsetail', 'comet_mine', 'pattern', 'crackle'];
      const fwType = validFw.includes(payload.fwType)
        ? payload.fwType
        : validFw[Math.floor(Math.random() * validFw.length)];
      io.to(roomName).emit('galaxy action', {
        type: 'firework',
        fwType,
        senderId: socket.id
      });
    } else if (act === 'lantern') {
      io.to(roomName).emit('galaxy action', {
        type: 'lantern',
        senderId: socket.id
      });
      } else if (act === 'auto-toggle') {
      galaxyRoomState.autoShow = !!payload.enabled;
      if (typeof payload.fwType === 'string') galaxyRoomState.autoFwType = payload.fwType;
      io.to(roomName).emit('galaxy action', {
        type: 'auto-toggle',
        enabled: galaxyRoomState.autoShow
      });
      if (galaxyRoomState.autoShow) {
        const fwType = GALAXY_FW_TYPES.includes(galaxyRoomState.autoFwType)
          ? galaxyRoomState.autoFwType
          : GALAXY_FW_TYPES[Math.floor(Math.random() * GALAXY_FW_TYPES.length)];
        io.to(roomName).emit('galaxy action', { type: 'firework', fwType, auto: true });
        io.to(roomName).emit('galaxy action', { type: 'lantern', auto: true });
      }
    }
  });

  socket.on('chat message', async (payload) => {
    const room = VALID_ROOMS.includes(payload.room) ? payload.room : 'Chat room';
    const text = String(payload.text || '').trim().slice(0, 500);
    const sticker = String(payload.sticker || '').trim().slice(0, 20);
    const image = String(payload.image || '').trim();
    const color = VALID_COLORS.includes(payload.color) ? payload.color : '#22c55e';
    if (image && !isValidImageStr(image)) return;
    if (!text && !sticker && !image) return;
    try {
      const updatedUser = await User.findOneAndUpdate(
        { memberId: socket.user.memberId, banned: { $ne: true } },
        { $inc: { ctop: 1, xu: 100 }, $set: { lastActiveAt: new Date() } },
        { new: true }
      ).lean();
      if (!updatedUser) { socket.disconnect(); return; }
      const time = new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Ho_Chi_Minh' });
      const saved = await Message.create({
        room, user: updatedUser.nickname || updatedUser.username, memberId: socket.user.memberId,
        text, color, sticker, image,
        userStatus: updatedUser.status || '', userXu: updatedUser.xu, userCtop: updatedUser.ctop,
        userAvatar: updatedUser.avatar || '', userGender: updatedUser.gender || 'Nữ', userRole: updatedUser.role || 'Thành viên', time
      });
      io.to(room).emit('new message', saved);
      socket.emit('profile update', { xu: updatedUser.xu, ctop: updatedUser.ctop, gold: updatedUser.gold ?? 0 });
      const mentionMatch = text.match(/@([\p{L}\p{N}_.-]+)/u);
      if (mentionMatch) {
        const target = await User.findOne({ usernameLower: mentionMatch[1].toLowerCase() }).lean();
        if (target && target.memberId !== updatedUser.memberId) await createAndPushNotif({ toId: target.memberId, fromUser: updatedUser, text: `Đã nhắc đến bạn trong phòng ${room}.` });
      }
    } catch (err) { console.error('Lỗi gửi tin nhắn:', err.message); }
  });

  socket.on('disconnect', async () => {
    onlineUsers.delete(socket.id);
    socket.broadcast.to('chill:thao-nguyen-xanh').emit('meadow action', { action: 'kite-end', senderId: socket.id });
    broadcastOnlineStats();
    const mins = Math.floor((Date.now() - connectedAt) / 60000);
    try {
      await User.updateOne(
        { memberId: dbUser.memberId },
        { ...(mins > 0 ? { $inc: { onlineMinutes: mins } } : {}), $set: { lastActiveAt: new Date() } }
      );
    } catch {}
  });
});

// Đồng bộ tiếng sấm, chim hót, gà gáy cho phòng Đỉnh đồi thảo nguyên (chỉ chạy khi có người trong phòng)
let lastHilltopThunder = 0, lastHilltopBird = 0, lastHilltopRooster = 0;
function getVietnamHilltopTheme() {
  const d = new Date();
  const h = ((d.getUTCHours() + 7) % 24) + d.getUTCMinutes() / 60;
  return h >= 5 && h < 9 ? 'morning' : h >= 9 && h < 15 ? 'noon' : h >= 15 && h < 18.5 ? 'evening' : 'night';
}
setInterval(() => {
  const roomName = 'chill:dinh-doi-thao-nguyen';
  const roomClients = io.sockets.adapter.rooms.get(roomName);
  if (!roomClients || roomClients.size === 0) return;

  const now = Date.now();
  const effTheme = hilltopRoomState.themeMode === 'auto' ? getVietnamHilltopTheme() : hilltopRoomState.themeMode;

  if (effTheme === 'rain' && hilltopRoomState.thunderOn) {
    const waitMs = hilltopRoomState.rainLevel === 'heavy' ? 6200 : 11500;
    if (now - lastHilltopThunder >= waitMs && Math.random() < 0.62) {
      lastHilltopThunder = now;
      io.to(roomName).emit('hilltop action', {
        action: 'thunder-strike',
        xRatio: 0.14 + Math.random() * 0.72,
        immediate: false
      });
    }
  }

  if (effTheme !== 'rain' || hilltopRoomState.rainLevel !== 'heavy') {
    const birdChance = (effTheme === 'morning') ? 0.48 : (effTheme === 'noon' || effTheme === 'evening') ? 0.34 : 0.16;
    if (now - lastHilltopBird >= 5000 && Math.random() < birdChance) {
      lastHilltopBird = now;
      io.to(roomName).emit('hilltop action', {
        action: 'bird-chirp',
        sp: Math.random(),
        pan: Math.random() * 1.7 - 0.85,
        force: false
      });
    }

    const roosterChance = (effTheme === 'morning') ? 0.32 : (effTheme === 'night') ? 0.08 : 0.14;
    if (now - lastHilltopRooster >= 18000 && Math.random() < roosterChance) {
      lastHilltopRooster = now;
      io.to(roomName).emit('hilltop action', {
        action: 'rooster-crow',
        base: 490 + Math.random() * 70,
        pan: Math.random() * 1.3 - 0.65,
        force: false
      });
    }
  }
}, 2500);
// Tự động bắn pháo hoa & thả đèn trời đồng bộ cho phòng Lưng chừng thiên hà
let galaxyAutoTick = 0;
setInterval(() => {
  if (!galaxyRoomState.autoShow) return;
  const roomName = 'chill:lung-chung-thien-ha';
  const roomClients = io.sockets.adapter.rooms.get(roomName);
  if (!roomClients || roomClients.size === 0) return;

  galaxyAutoTick++;
  const fwType = GALAXY_FW_TYPES.includes(galaxyRoomState.autoFwType)
    ? galaxyRoomState.autoFwType
    : GALAXY_FW_TYPES[Math.floor(Math.random() * GALAXY_FW_TYPES.length)];
  io.to(roomName).emit('galaxy action', { type: 'firework', fwType, auto: true });

  if (galaxyAutoTick % 2 === 1) {
    io.to(roomName).emit('galaxy action', { type: 'lantern', auto: true });
  }
}, 3200);
const PORT = process.env.PORT || 3000;
app.get('/ping', (req, res) => {
  res.status(200).send('ok');
});
server.listen(PORT, () => console.log(`Server đang chạy tại: http://localhost:${PORT}`));