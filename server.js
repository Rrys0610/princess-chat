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
  console.error('❌ CHƯA CÓ MONGO_URI! Hãy kiểm tra file .env hoặc Environment trên Render.');
} else {
  mongoose.connect(process.env.MONGO_URI)
    .then(() => console.log('✅ Đã kết nối MongoDB thành công!'))
    .catch((err) => console.error('❌ Lỗi kết nối MongoDB:', err.message));
}

// 2. Bảo mật: Mã hóa mật khẩu & Tạo phiên đăng nhập (dùng crypto có sẵn của Node.js)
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
  const [salt, key] = storedHash.split(':');
  if (!salt || !key) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const keyBuf = Buffer.from(key, 'hex');
  if (derived.length !== keyBuf.length) return false;
  return crypto.timingSafeEqual(derived, keyBuf);
}

function signToken(payload) {
  const data = Buffer.from(JSON.stringify({
    ...payload,
    exp: Date.now() + 30 * 24 * 60 * 60 * 1000 // Hiệu lực 30 ngày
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

// 3. Cấu trúc Database: Tài khoản (User) & Tin nhắn (Message)
const userSchema = new mongoose.Schema({
  memberId: { type: Number, required: true, unique: true },
  username: { type: String, required: true },
  usernameLower: { type: String, required: true, unique: true },
  email: { type: String, required: true },
  emailLower: { type: String, required: true, unique: true },
  passwordHash: { type: String, required: true },
  createdAt: { type: Date, default: Date.now }
});
const User = mongoose.model('User', userSchema);

const messageSchema = new mongoose.Schema({
  user: { type: String, required: true },
  memberId: { type: Number },
  text: { type: String, required: true },
  time: { type: String, required: true },
  createdAt: { type: Date, default: Date.now }
});
const Message = mongoose.model('Message', messageSchema);

// 4. API Đăng ký tài khoản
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

    const existingUser = await User.findOne({ usernameLower: username.toLowerCase() }).lean();
    if (existingUser) {
      return res.status(400).json({ error: 'Tên tài khoản này đã có người sử dụng.' });
    }

    const existingEmail = await User.findOne({ emailLower: email.toLowerCase() }).lean();
    if (existingEmail) {
      return res.status(400).json({ error: 'Gmail này đã được đăng ký tài khoản khác.' });
    }

    // Tự động tạo ID thành viên (1001, 1002, 1003...)
    const lastUser = await User.findOne().sort({ memberId: -1 }).lean();
    const nextMemberId = lastUser ? lastUser.memberId + 1 : 1001;

    const newUser = await User.create({
      memberId: nextMemberId,
      username,
      usernameLower: username.toLowerCase(),
      email,
      emailLower: email.toLowerCase(),
      passwordHash: hashPassword(password)
    });

    const token = signToken({
      username: newUser.username,
      memberId: newUser.memberId,
      email: newUser.email
    });

    res.json({
      token,
      user: {
        username: newUser.username,
        memberId: newUser.memberId,
        email: newUser.email
      }
    });
  } catch (err) {
    console.error('Lỗi đăng ký:', err.message);
    res.status(500).json({ error: 'Lỗi máy chủ khi đăng ký. Vui lòng thử lại!' });
  }
});

// 5. API Đăng nhập (Hỗ trợ cả 3 kiểu: Tài khoản / ID / Gmail)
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

    const token = signToken({
      username: user.username,
      memberId: user.memberId,
      email: user.email
    });

    res.json({
      token,
      user: {
        username: user.username,
        memberId: user.memberId,
        email: user.email
      }
    });
  } catch (err) {
    console.error('Lỗi đăng nhập:', err.message);
    res.status(500).json({ error: 'Lỗi máy chủ khi đăng nhập. Vui lòng thử lại!' });
  }
});

// 6. API Kiểm tra phiên đăng nhập & Thống kê thành viên
app.get('/api/me', async (req, res) => {
  const authHeader = req.headers.authorization || '';
  const token = authHeader.replace(/^Bearer\s+/i, '');
  const payload = verifyToken(token);
  if (!payload) {
    return res.status(401).json({ error: 'Phiên đăng nhập đã hết hạn.' });
  }
  try {
    const totalMembers = await User.countDocuments();
    res.json({
      user: {
        username: payload.username,
        memberId: payload.memberId,
        email: payload.email
      },
      totalMembers
    });
  } catch {
    res.json({
      user: {
        username: payload.username,
        memberId: payload.memberId,
        email: payload.email
      },
      totalMembers: 0
    });
  }
});

app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'login.html'));
});

app.get('/login', (req, res) => {
  res.sendFile(path.join(__dirname, 'login.html'));
});

app.get('/home', (req, res) => {
  res.sendFile(path.join(__dirname, 'home.html'));
});

// 7. Socket.io Chat Thời Gian Thực (Chỉ dành cho người đã đăng nhập)
const onlineUsers = new Map(); // socket.id -> { username, memberId }

function broadcastOnline() {
  const uniqueNames = [...new Set([...onlineUsers.values()].map(u => u.username))];
  io.emit('online update', {
    count: onlineUsers.size,
    users: uniqueNames
  });
}

io.on('connection', async (socket) => {
  const token = socket.handshake.auth && socket.handshake.auth.token;
  const user = verifyToken(token);
  if (!user) {
    socket.disconnect();
    return;
  }

  socket.user = user;
  onlineUsers.set(socket.id, user);
  broadcastOnline();

  // Gửi 50 tin nhắn cũ nhất
  try {
    const recentMessages = await Message.find()
      .sort({ createdAt: -1 })
      .limit(50)
      .lean();
    socket.emit('chat history', recentMessages.reverse());
  } catch (err) {
    console.error('Lỗi tải lịch sử:', err.message);
  }

  // Nhận tin nhắn mới
  socket.on('chat message', async (textRaw) => {
    const text = String(textRaw || '').trim();
    if (!text) return;

    const time = new Date().toLocaleTimeString('vi-VN', {
      hour: '2-digit',
      minute: '2-digit',
      timeZone: 'Asia/Ho_Chi_Minh'
    });

    const msgObj = {
      user: socket.user.username,
      memberId: socket.user.memberId,
      text,
      time
    };

    try {
      await Message.create(msgObj);
    } catch (err) {
      console.error('Lỗi lưu tin nhắn:', err.message);
    }

    io.emit('chat message', {
      ...msgObj,
      senderId: socket.id
    });
  });

  // Sự kiện "Đang nhập..."
  socket.on('typing', () => {
    socket.broadcast.emit('user typing', socket.user.username);
  });

  socket.on('stop typing', () => {
    socket.broadcast.emit('user stop typing');
  });

  socket.on('disconnect', () => {
    onlineUsers.delete(socket.id);
    broadcastOnline();
    socket.broadcast.emit('user stop typing');
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`Server đang chạy tại: http://localhost:${PORT}`);
});