const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

// Khi có người truy cập trang chủ, gửi file index.html cho họ
app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

// Lắng nghe kết nối thời gian thực
io.on('connection', (socket) => {
  console.log('Một người dùng đã vào phòng chat:', socket.id);

  // Khi nhận tin nhắn từ 1 người dùng
  socket.on('chat message', (data) => {
    const msgData = {
      id: socket.id,
      user: data.user,
      text: data.text,
      time: new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })
    };
    // Phát tin nhắn đó đến TẤT CẢ mọi người đang mở web
    io.emit('chat message', msgData);
  });

  socket.on('disconnect', () => {
    console.log('Người dùng đã thoát:', socket.id);
  });
});

// Cổng chạy server (3000 khi chạy trên máy tính, hoặc cổng tự động khi lên mạng)
const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`Server đang chạy tại: http://localhost:${PORT}`);
});