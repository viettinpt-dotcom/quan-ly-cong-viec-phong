# Cấu hình đóng gói Docker dành cho máy chủ cơ quan / VPS chạy 24/7
FROM node:22-alpine

WORKDIR /app

COPY package*.json ./
RUN npm install --omit=dev --no-audit --no-fund

COPY server ./server
COPY dist ./dist

RUN mkdir -p /app/data /app/uploads

EXPOSE 3001
ENV PORT=3001

CMD ["node", "--no-warnings", "server/index.js"]
