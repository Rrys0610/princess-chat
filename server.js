require('dotenv').config();
const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');
const mongoose = require('mongoose');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

// 1. Kết nối tới MongoDB Atlas
mongoose.connect(process.env.MONGO_URI)
  .then(() => console.log('✅ Đã kết nối MongoDB thành công!'))
  .catch((err) => console.error('❌ Lỗi kết nối MongoDB:', err.message));

// 2. Tạo khuôn mẫu lưu tin nhắn trong Database
const messageSchema = new mongoose.Schema({
  user: { type: String, required: true },
  text: { type: String, required: true },
  time: { type: String, required: true },
  createdAt: { type: Date, default: Date.now }
});
const Message = mongoose.model('Message', messageSchema);

app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

let onlineCount = 0;

io.on('connection', async (socket) => {
  onlineCount++;
  io.emit('online count', onlineCount);
  console.log(`Có người vào (${socket.id}) | Đang online: ${onlineCount}`);

  // Gửi 50 tin nhắn cũ nhất từ Database cho người mới vào
  try {
    const recentMessages = await Message.find()
      .sort({ createdAt: -1 })
      .limit(50)
      .lean();
    socket.emit('chat history', recentMessages.reverse());
  } catch (err) {
    console.error('Lỗi tải lịch sử tin nhắn:', err.message);
  }

  // Khi có tin nhắn mới -> Lưu vào MongoDB -> Phát cho mọi người
  socket.on('chat message', async (data) => {
    const user = String(data.user || '').trim();
    const text = String(data.text || '').trim();
    if (!user || !text) return;

    const time = new Date().toLocaleTimeString('vi-VN', {
      hour: '2-digit',
      minute: '2-digit',
      timeZone: 'Asia/Ho_Chi_Minh'
    });

    try {
      const saved = await Message.create({ user, text, time });
      io.emit('chat message', {
        senderId: socket.id,
        user: saved.user,
        text: saved.text,
        time: saved.time
      });
    } catch (err) {
      console.error('Lỗi lưu tin nhắn:', err.message);
    }
  });

  // Sự kiện hiển thị "Đang nhập..."
  socket.on('typing', (username) => {
    socket.broadcast.emit('user typing', username);
  });

  socket.on('stop typing', () => {
    socket.broadcast.emit('user stop typing');
  });

  // Khi có người thoát
  socket.on('disconnect', () => {
    onlineCount = Math.max(0, onlineCount - 1);
    io.emit('online count', onlineCount);
    socket.broadcast.emit('user stop typing');
    console.log(`Có người thoát (${socket.id}) | Đang online: ${onlineCount}`);
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`Server đang chạy tại: http://localhost:${PORT}`);
});