#!/usr/bin/env bash
set -e
cd "$(dirname "$0")"

echo "===================================================================="
echo "  KHỞI ĐỘNG HỆ THỐNG QUẢN LÝ & ĐIỀU HÀNH CÔNG VIỆC CẤP PHÒNG"
echo "===================================================================="

if ! command -v node >/dev/null 2>&1; then
  echo "[Hướng dẫn] Máy tính chưa cài đặt Node.js (cần phiên bản 22 trở lên)."
  echo "Vui lòng tải và cài đặt miễn phí tại: https://nodejs.org"
  exit 1
fi

NODE_MAJOR=$(node -e "console.log(process.versions.node.split('.')[0])")
if [ "$NODE_MAJOR" -lt 22 ]; then
  echo "[Thông báo] Ứng dụng cần Node.js phiên bản 22 trở lên (hiện tại: v$NODE_MAJOR)."
  echo "Vui lòng cập nhật Node.js LTS tại https://nodejs.org"
  exit 1
fi

if [ ! -f "node_modules/express/package.json" ]; then
  echo "[Lần chạy đầu tiên] Đang tự động cài đặt thư viện máy chủ gọn nhẹ..."
  npm install --omit=dev --no-audit --no-fund
fi

(sleep 2 && (command -v open >/dev/null 2>&1 && open "http://localhost:3001" || (command -v xdg-open >/dev/null 2>&1 && xdg-open "http://localhost:3001" || true))) &

node --no-warnings server/index.js
