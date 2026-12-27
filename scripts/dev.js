// ============================================================================
// TỆP KHỞI CHẠY ĐỒNG THỜI MÁY CHỦ & GIAO DIỆN (scripts/dev.js)
// Giúp lệnh `npm run dev` tự động bật máy chủ Backend (3001) trước, sau đó bật
// giao diện Vite (5173) để đảm bảo không xảy ra lỗi mất kết nối lúc vừa mở.
// ============================================================================

import { spawn } from 'node:child_process';
import http from 'node:http';

const backend = spawn('node', ['--no-warnings', 'server/index.js'], {
  stdio: 'inherit',
  env: { ...process.env, PORT: '3001' },
});

function waitForBackend(retries = 30) {
  return new Promise((resolve, reject) => {
    const check = (left) => {
      const req = http.get('http://127.0.0.1:3001/api/health', (res) => {
        if (res.statusCode === 200) resolve();
        else if (left > 0) setTimeout(() => check(left - 1), 150);
        else reject(new Error('Máy chủ Backend chưa phản hồi.'));
      });
      req.on('error', () => {
        if (left > 0) setTimeout(() => check(left - 1), 150);
        else reject(new Error('Không kết nối được với máy chủ Backend cổng 3001.'));
      });
    };
    check(retries);
  });
}

let frontend = null;

waitForBackend()
  .then(() => {
    frontend = spawn('./node_modules/.bin/vite', ['--host', '0.0.0.0', '--port', '5173'], {
      stdio: 'inherit',
    });
    frontend.on('exit', (code) => {
      backend.kill('SIGTERM');
      process.exit(code ?? 0);
    });
  })
  .catch((err) => {
    console.error(err.message);
    backend.kill('SIGTERM');
    process.exit(1);
  });

function cleanup() {
  if (frontend) frontend.kill('SIGTERM');
  backend.kill('SIGTERM');
  process.exit(0);
}

process.on('SIGINT', cleanup);
process.on('SIGTERM', cleanup);
