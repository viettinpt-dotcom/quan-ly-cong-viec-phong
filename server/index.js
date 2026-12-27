// ============================================================================
// TỆP MÁY CHỦ XỬ LÝ NGHIỆP VỤ (server/index.js)
// Cung cấp toàn bộ các cổng giao tiếp dữ liệu (API) cho ứng dụng:
// - Đăng nhập & Phân quyền (Trưởng phòng, Phó Trưởng phòng, Chuyên viên)
// - Giao việc, nhận việc, cập nhật % tiến độ, tải tệp / gắn link kết quả
// - Trình duyệt, Lãnh đạo phê duyệt / đánh giá hoặc trả lại yêu cầu sửa
// - Tự động tính cảnh báo sắp đến hạn / quá hạn & Thống kê họp giao ban
// ============================================================================

import express from 'express';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import jwt from 'jsonwebtoken';
import bcrypt from 'bcryptjs';
import multer from 'multer';
import { db, initDatabase, UPLOADS_DIR } from './db.js';
import { analyzeVietnameseDocument } from './docParser.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Khởi tạo bảng dữ liệu và nạp dữ liệu mẫu nếu chạy lần đầu
initDatabase();

const app = express();
const PORT = Number(process.env.PORT) || 3001;
const JWT_SECRET = process.env.JWT_SECRET || 'phong-quan-ly-cong-viec-secret-2026';

// Hỗ trợ đọc dữ liệu JSON từ giao diện gửi lên
app.use(express.json({ limit: '10mb' }));

// Mở đường dẫn tĩnh /uploads để người dùng xem hoặc tải về các tệp đính kèm
app.use('/uploads', express.static(UPLOADS_DIR));

/**
 * Giải mã chính xác tên tệp tiếng Việt có dấu (UTF-8) từ trình duyệt gửi lên,
 * tránh lỗi vỡ phông chữ dù trình duyệt gửi dạng latin1 hay UTF-8 thuần.
 */
function decodeFilenameUtf8(rawName = '') {
  if (!rawName) return 'tai_lieu';
  // Nếu chuỗi đã chứa ký tự Unicode > 0xFF (ví dụ dấu tiếng Việt ă, ệ, ố...) thì đã là UTF-8 chuẩn
  for (let i = 0; i < rawName.length; i += 1) {
    if (rawName.charCodeAt(i) > 0xff) {
      return rawName;
    }
  }
  try {
    const bytes = Buffer.from(rawName, 'latin1');
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return rawName;
  }
}

// Cấu hình lưu trữ tệp tải lên (Word, PDF, Excel, Hình ảnh...) bằng thư viện Multer
const storage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    cb(null, UPLOADS_DIR);
  },
  filename: (_req, file, cb) => {
    const decodedOriginal = decodeFilenameUtf8(file.originalname);
    const safeExt = path.extname(decodedOriginal);
    const baseName = path
      .basename(decodedOriginal, safeExt)
      .replace(/[^a-zA-Z0-9-_]/g, '_')
      .slice(0, 40);
    const uniqueSuffix = `${Date.now()}-${Math.round(Math.random() * 1e6)}`;
    cb(null, `${uniqueSuffix}-${baseName || 'tai_lieu'}${safeExt}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 25 * 1024 * 1024 }, // Cho phép mỗi tệp tối đa 25MB
});

// Bộ đọc tạm trên RAM phục vụ trích xuất tự động Số ký hiệu & Trích yếu ngay khi vừa kéo thả tệp
const memoryUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 25 * 1024 * 1024 },
});

// ============================================================================
// CÁC HÀM HỖ TRỢ DÙNG CHUNG
// ============================================================================

/**
 * Lấy cài đặt tên Phòng / Đơn vị hiện tại
 */
function getSettingsObject() {
  const rows = db.prepare('SELECT key, value FROM app_settings').all();
  const settings = {};
  for (const r of rows) {
    settings[r.key] = r.value;
  }
  return settings;
}

/**
 * Tính toán trạng thái thời hạn (Quá hạn / Sắp đến hạn 48h / Trong hạn)
 */
function computeDeadlineInfo(task) {
  if (task.status === 'cancelled') {
    return { deadline_state: 'cancelled', hours_remaining: null };
  }
  if (task.status === 'completed') {
    return {
      deadline_state: task.completed_on_time === 0 ? 'completed_late' : 'completed_on_time',
      hours_remaining: null,
    };
  }
  const dueMs = new Date(task.due_date).getTime();
  const diffHours = Math.round((dueMs - Date.now()) / (3600 * 1000));
  if (diffHours < 0) {
    return { deadline_state: 'overdue', hours_remaining: diffHours };
  }
  if (diffHours <= 48) {
    return { deadline_state: 'due_soon', hours_remaining: diffHours };
  }
  return { deadline_state: 'on_track', hours_remaining: diffHours };
}

/**
 * Bổ sung thông tin người giao, người chủ trì, người phối hợp và quyền thao tác cho 1 đầu việc
 */
function enrichTask(task, currentUser) {
  const userSelect = db.prepare(
    'SELECT id, username, full_name, role, title, specialty, avatar_color FROM users WHERE id = ?'
  );
  const assigner = userSelect.get(task.assigner_id);
  const assignee = userSelect.get(task.assignee_id);

  const collaborators = db
    .prepare(
      `SELECT u.id, u.username, u.full_name, u.role, u.title, u.avatar_color
       FROM task_collaborators tc
       JOIN users u ON u.id = tc.user_id
       WHERE tc.task_id = ?
       ORDER BY u.id ASC`
    )
    .all(task.id);

  const attachmentsCount = db
    .prepare('SELECT COUNT(*) as c FROM task_attachments WHERE task_id = ?')
    .get(task.id).c;

  const commentsCount = db
    .prepare("SELECT COUNT(*) as c FROM task_activities WHERE task_id = ? AND activity_type = 'comment'")
    .get(task.id).c;

  const deadlineInfo = computeDeadlineInfo(task);

  const isHead = currentUser.role === 'department_head';
  const isAssigner = task.assigner_id === currentUser.id;
  const isAssignee = task.assignee_id === currentUser.id;
  const isCollaborator = collaborators.some((c) => c.id === currentUser.id);
  const isClosed = task.status === 'completed' || task.status === 'cancelled';

  return {
    ...task,
    ...deadlineInfo,
    assigner,
    assignee,
    collaborators,
    attachments_count: attachmentsCount,
    comments_count: commentsCount,
    permissions: {
      // Trưởng phòng sửa được mọi việc; Phó phòng sửa được việc do mình giao
      can_edit: isHead || (currentUser.role === 'deputy_head' && isAssigner),
      // Trưởng phòng duyệt được mọi việc; Phó phòng duyệt được việc do mình giao
      can_review:
        task.status === 'pending_review' &&
        (isHead || (currentUser.role === 'deputy_head' && isAssigner)),
      // Người chủ trì, người phối hợp hoặc Lãnh đạo giao việc có thể cập nhật tiến độ
      can_update_progress: !isClosed && (isAssignee || isCollaborator || isHead || isAssigner),
      // Người chủ trì (hoặc Trưởng phòng) bấm Trình Lãnh đạo duyệt
      can_submit:
        (isAssignee || isHead) &&
        ['assigned', 'in_progress', 'revision_requested'].includes(task.status),
      // Tiếp nhận việc mới giao
      can_accept: isAssignee && task.status === 'assigned',
      // Lãnh đạo gửi thông báo đôn đốc nhanh
      can_remind: !isClosed && (isHead || isAssigner),
    },
  };
}

/**
 * Sinh mã công việc tự động theo thứ tự (ví dụ: CV-2026-008)
 */
function generateNextTaskCode() {
  const year = new Date().getFullYear();
  const count = db.prepare('SELECT COUNT(*) as total FROM tasks').get().total;
  let seq = count + 1;
  while (true) {
    const candidate = `CV-${year}-${String(seq).padStart(3, '0')}`;
    const exists = db.prepare('SELECT id FROM tasks WHERE code = ?').get(candidate);
    if (!exists) return candidate;
    seq += 1;
  }
}

/**
 * Lớp kiểm tra đăng nhập (Middleware xác thực mã JWT)
 */
function requireAuth(req, res, next) {
  const authHeader = req.headers.authorization || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : null;
  if (!token) {
    return res.status(401).json({ error: 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.' });
  }
  try {
    const payload = jwt.verify(token, JWT_SECRET);
    const user = db
      .prepare(
        'SELECT id, username, full_name, role, title, specialty, avatar_color, is_active FROM users WHERE id = ?'
      )
      .get(payload.userId);

    if (!user || !user.is_active) {
      return res.status(401).json({ error: 'Tài khoản không tồn tại hoặc đã ngừng kích hoạt.' });
    }
    req.user = user;
    next();
  } catch {
    return res.status(401).json({ error: 'Phiên đăng nhập không hợp lệ. Vui lòng đăng nhập lại.' });
  }
}

/**
 * Kiểm tra quyền Lãnh đạo phòng (Trưởng phòng hoặc Phó Trưởng phòng)
 */
function requireLeader(req, res, next) {
  if (!['department_head', 'deputy_head'].includes(req.user.role)) {
    return res.status(403).json({ error: 'Chỉ Lãnh đạo phòng mới có quyền thực hiện thao tác này.' });
  }
  next();
}

/**
 * Kiểm tra quyền Trưởng phòng
 */
function requireDepartmentHead(req, res, next) {
  if (req.user.role !== 'department_head') {
    return res.status(403).json({ error: 'Chỉ Trưởng phòng mới có quyền thực hiện thao tác này.' });
  }
  next();
}

// ============================================================================
// 1. NHÓM API KIỂM TRA HỆ THỐNG & ĐĂNG NHẬP
// ============================================================================

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, timestamp: new Date().toISOString() });
});

// Tự động đọc Số ký hiệu, Trích yếu, Độ khẩn, Nguồn giao và Hạn hoàn thành từ tệp hoặc đoạn chữ
app.post(
  '/api/documents/extract-metadata',
  requireAuth,
  memoryUpload.single('file'),
  (req, res) => {
    try {
      if (req.file) {
        const filename = decodeFilenameUtf8(req.file.originalname);
        const extracted = analyzeVietnameseDocument({
          buffer: req.file.buffer,
          filename,
        });
        return res.json({
          filename,
          extracted,
        });
      }

      const { text, filename } = req.body || {};
      const extracted = analyzeVietnameseDocument({
        rawTextInput: String(text || ''),
        filename: String(filename || ''),
      });
      return res.json({
        filename: String(filename || ''),
        extracted,
      });
    } catch {
      return res.status(400).json({
        error: 'Không đọc được tự động thông tin từ tệp này. Bạn vẫn có thể đính kèm và nhập tay bình thường.',
      });
    }
  }
);

// Lấy thông tin tên phòng và danh sách tài khoản mẫu để thuận tiện chuyển đổi vai trò dùng thử
app.get('/api/public-info', (_req, res) => {
  const settings = getSettingsObject();
  const demoAccounts = db
    .prepare(
      `SELECT id, username, full_name, role, title, specialty, avatar_color
       FROM users
       WHERE is_active = 1
       ORDER BY CASE role
         WHEN 'department_head' THEN 1
         WHEN 'deputy_head' THEN 2
         ELSE 3
       END, id ASC`
    )
    .all();
  const zipPath = resolvePackageZipPath();
  res.json({
    settings,
    demoAccounts,
    package_ready: Boolean(zipPath),
  });
});

// Đăng nhập bằng tên tài khoản & mật khẩu
app.post('/api/auth/login', (req, res) => {
  const { username, password } = req.body || {};
  if (!username || !password) {
    return res.status(400).json({ error: 'Vui lòng nhập đầy đủ tên đăng nhập và mật khẩu.' });
  }

  const userRow = db
    .prepare('SELECT * FROM users WHERE username = ?')
    .get(String(username).trim().toLowerCase());

  if (!userRow || !userRow.is_active) {
    return res.status(401).json({ error: 'Tên đăng nhập không đúng hoặc tài khoản đã bị khóa.' });
  }

  const passwordValid = bcrypt.compareSync(String(password), userRow.password_hash);
  if (!passwordValid) {
    return res.status(401).json({ error: 'Mật khẩu chưa chính xác. Vui lòng kiểm tra lại.' });
  }

  const token = jwt.sign({ userId: userRow.id, role: userRow.role }, JWT_SECRET, {
    expiresIn: '7d',
  });

  const { password_hash: _passwordHash, ...safeUser } = userRow;
  res.json({
    token,
    user: safeUser,
    settings: getSettingsObject(),
  });
});

// Lấy thông tin người dùng hiện tại khi tải lại trang
app.get('/api/auth/me', requireAuth, (req, res) => {
  res.json({
    user: req.user,
    settings: getSettingsObject(),
  });
});

// Đổi mật khẩu cá nhân
app.put('/api/auth/password', requireAuth, (req, res) => {
  const { currentPassword, newPassword } = req.body || {};
  if (!currentPassword || !newPassword || String(newPassword).length < 6) {
    return res.status(400).json({ error: 'Mật khẩu mới cần có ít nhất 6 ký tự.' });
  }
  const fullUser = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
  if (!bcrypt.compareSync(String(currentPassword), fullUser.password_hash)) {
    return res.status(400).json({ error: 'Mật khẩu hiện tại không đúng.' });
  }
  const newHash = bcrypt.hashSync(String(newPassword), 10);
  db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(newHash, req.user.id);
  res.json({ message: 'Đã cập nhật mật khẩu thành công.' });
});

// ============================================================================
// 2. NHÓM API QUẢN LÝ CÀI ĐẶT PHÒNG & DANH SÁCH NHÂN SỰ
// ============================================================================

/**
 * Tìm danh sách địa chỉ IPv4 mạng nội bộ (LAN) để các máy tính/điện thoại cùng phòng truy cập
 */
function getLocalLanUrls(port) {
  const nets = os.networkInterfaces();
  const urls = [];
  for (const list of Object.values(nets)) {
    for (const net of list || []) {
      if (net.family === 'IPv4' && !net.internal) {
        urls.push(`http://${net.address}:${port}`);
      }
    }
  }
  return urls;
}

/**
 * Tìm đường dẫn tệp gói cài đặt .ZIP (nếu đã đóng gói)
 */
function resolvePackageZipPath() {
  const candidates = [
    path.join(__dirname, '..', '..', 'Quan_Ly_Cong_Viec_Phong_v1.0.zip'),
    path.join(__dirname, '..', 'Quan_Ly_Cong_Viec_Phong_v1.0.zip'),
  ];
  return candidates.find((p) => fs.existsSync(p)) || null;
}

app.get('/api/system-info', requireAuth, (_req, res) => {
  const zipPath = resolvePackageZipPath();
  res.json({
    port: PORT,
    lan_urls: getLocalLanUrls(PORT),
    package_ready: Boolean(zipPath),
    package_size: zipPath ? fs.statSync(zipPath).size : 0,
  });
});

// Tải trọn bộ gói cài đặt ứng dụng (.ZIP) về máy tính cá nhân
app.get('/api/package-download', (_req, res) => {
  const zipPath = resolvePackageZipPath();
  if (!zipPath) {
    return res.status(404).json({ error: 'Chưa tìm thấy tệp gói cài đặt .ZIP trên máy chủ.' });
  }
  res.download(zipPath, 'Quan_Ly_Cong_Viec_Phong_v1.0.zip');
});

// Trưởng phòng tải bản sao lưu cơ sở dữ liệu SQLite (.db) về máy tính
app.get('/api/backup-db', requireAuth, requireDepartmentHead, (_req, res) => {
  try {
    db.exec('PRAGMA wal_checkpoint(PASSIVE);');
  } catch {
    // Bỏ qua nếu đang đọc
  }
  const dbFilePath = path.join(__dirname, '..', 'data', 'quan_ly_cong_viec.db');
  if (!fs.existsSync(dbFilePath)) {
    return res.status(404).json({ error: 'Không tìm thấy tệp cơ sở dữ liệu.' });
  }
  const stamp = new Date().toISOString().slice(0, 10);
  res.download(dbFilePath, `Sao_luu_Quan_Ly_Cong_Viec_${stamp}.db`);
});

// Trưởng phòng làm sạch danh sách công việc mẫu để bắt đầu sử dụng chính thức tại phòng
app.post('/api/settings/clear-tasks', requireAuth, requireDepartmentHead, (_req, res) => {
  db.exec(`
    DELETE FROM task_activities;
    DELETE FROM task_attachments;
    DELETE FROM task_collaborators;
    DELETE FROM tasks;
    DELETE FROM sqlite_sequence WHERE name IN ('tasks', 'task_activities', 'task_attachments');
  `);

  // Dọn sạch các tệp tải thử trong thư mục uploads/
  if (fs.existsSync(UPLOADS_DIR)) {
    for (const f of fs.readdirSync(UPLOADS_DIR)) {
      const fp = path.join(UPLOADS_DIR, f);
      try {
        if (fs.statSync(fp).isFile()) fs.unlinkSync(fp);
      } catch {
        // Bỏ qua nếu tệp đang mở
      }
    }
  }

  res.json({ message: 'Đã làm sạch toàn bộ đầu việc mẫu. Phòng có thể bắt đầu giao việc chính thức từ CV-001!' });
});

app.put('/api/settings', requireAuth, requireDepartmentHead, (req, res) => {
  const { department_name, agency_name } = req.body || {};
  const upsert = db.prepare('INSERT OR REPLACE INTO app_settings (key, value) VALUES (?, ?)');
  if (department_name && String(department_name).trim()) {
    upsert.run('department_name', String(department_name).trim());
  }
  if (agency_name && String(agency_name).trim()) {
    upsert.run('agency_name', String(agency_name).trim());
  }
  res.json({ settings: getSettingsObject(), message: 'Đã cập nhật thông tin đơn vị.' });
});

// Lấy danh sách nhân sự trong phòng
app.get('/api/users', requireAuth, (req, res) => {
  const includeInactive = req.user.role === 'department_head' && req.query.all === '1';
  const sql = `
    SELECT id, username, full_name, role, title, specialty, avatar_color, is_active, created_at
    FROM users
    ${includeInactive ? '' : 'WHERE is_active = 1'}
    ORDER BY CASE role
      WHEN 'department_head' THEN 1
      WHEN 'deputy_head' THEN 2
      ELSE 3
    END, id ASC
  `;
  res.json({ users: db.prepare(sql).all() });
});

// Trưởng phòng thêm cán bộ / lãnh đạo mới vào phòng
app.post('/api/users', requireAuth, requireDepartmentHead, (req, res) => {
  const { username, password, full_name, role, title, specialty, avatar_color } = req.body || {};
  if (!username || !password || !full_name || !role) {
    return res.status(400).json({ error: 'Vui lòng nhập đủ tên đăng nhập, mật khẩu, họ tên và vai trò.' });
  }
  const cleanUsername = String(username).trim().toLowerCase();
  if (!/^[a-z0-9._-]{3,30}$/.test(cleanUsername)) {
    return res.status(400).json({ error: 'Tên đăng nhập gồm 3-30 ký tự chữ thường hoặc số, không dấu.' });
  }
  const existing = db.prepare('SELECT id FROM users WHERE username = ?').get(cleanUsername);
  if (existing) {
    return res.status(400).json({ error: 'Tên đăng nhập này đã tồn tại trong hệ thống.' });
  }
  if (!['department_head', 'deputy_head', 'staff'].includes(role)) {
    return res.status(400).json({ error: 'Vai trò không hợp lệ.' });
  }

  const defaultTitles = {
    department_head: 'Trưởng phòng',
    deputy_head: 'Phó Trưởng phòng',
    staff: 'Chuyên viên',
  };

  const hash = bcrypt.hashSync(String(password), 10);
  const info = db
    .prepare(
      `INSERT INTO users (username, password_hash, full_name, role, title, specialty, avatar_color, is_active, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?)`
    )
    .run(
      cleanUsername,
      hash,
      String(full_name).trim(),
      role,
      String(title || defaultTitles[role]).trim(),
      String(specialty || '').trim(),
      avatar_color || '#1d5b9b',
      new Date().toISOString()
    );

  const created = db
    .prepare('SELECT id, username, full_name, role, title, specialty, avatar_color, is_active FROM users WHERE id = ?')
    .get(info.lastInsertRowid);

  res.status(201).json({ user: created, message: 'Đã thêm nhân sự mới thành công.' });
});

// Trưởng phòng cập nhật thông tin nhân sự hoặc đặt lại mật khẩu
app.put('/api/users/:id', requireAuth, requireDepartmentHead, (req, res) => {
  const targetId = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM users WHERE id = ?').get(targetId);
  if (!existing) {
    return res.status(404).json({ error: 'Không tìm thấy nhân sự này.' });
  }

  const { full_name, role, title, specialty, avatar_color, is_active, reset_password } = req.body || {};

  // Không cho phép Trưởng phòng tự khóa chính tài khoản đang đăng nhập của mình
  if (targetId === req.user.id && is_active === 0) {
    return res.status(400).json({ error: 'Không thể tự khóa tài khoản Trưởng phòng đang đăng nhập.' });
  }

  const updatedRole = ['department_head', 'deputy_head', 'staff'].includes(role) ? role : existing.role;
  db.prepare(
    `UPDATE users
     SET full_name = ?, role = ?, title = ?, specialty = ?, avatar_color = ?, is_active = ?
     WHERE id = ?`
  ).run(
    full_name ? String(full_name).trim() : existing.full_name,
    updatedRole,
    title ? String(title).trim() : existing.title,
    specialty !== undefined ? String(specialty).trim() : existing.specialty,
    avatar_color || existing.avatar_color,
    is_active !== undefined ? (is_active ? 1 : 0) : existing.is_active,
    targetId
  );

  if (reset_password && String(reset_password).trim().length >= 6) {
    const hash = bcrypt.hashSync(String(reset_password).trim(), 10);
    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hash, targetId);
  }

  const updated = db
    .prepare('SELECT id, username, full_name, role, title, specialty, avatar_color, is_active FROM users WHERE id = ?')
    .get(targetId);

  res.json({ user: updated, message: 'Đã cập nhật thông tin nhân sự.' });
});

// ============================================================================
// 3. NHÓM API QUẢN LÝ CÔNG VIỆC (GIAO VIỆC, TIẾN ĐỘ, TRÌNH DUYỆT, PHÊ DUYỆT)
// ============================================================================

// Lấy danh sách công việc (tự động phân quyền góc nhìn giữa Lãnh đạo và Cán bộ)
app.get('/api/tasks', requireAuth, (req, res) => {
  let rows;
  if (req.user.role === 'staff') {
    // Chuyên viên xem các đầu việc mình Chủ trì hoặc được phân công Phối hợp
    rows = db
      .prepare(
        `SELECT DISTINCT t.*
         FROM tasks t
         LEFT JOIN task_collaborators tc ON tc.task_id = t.id
         WHERE t.assignee_id = ? OR tc.user_id = ?
         ORDER BY
           CASE t.status
             WHEN 'revision_requested' THEN 1
             WHEN 'assigned' THEN 2
             WHEN 'in_progress' THEN 3
             WHEN 'pending_review' THEN 4
             WHEN 'completed' THEN 5
             ELSE 6
           END,
           t.due_date ASC`
      )
      .all(req.user.id, req.user.id);
  } else {
    // Trưởng phòng & Phó Trưởng phòng xem toàn cảnh công việc của phòng
    rows = db
      .prepare(
        `SELECT * FROM tasks
         ORDER BY
           CASE status
             WHEN 'pending_review' THEN 1
             WHEN 'revision_requested' THEN 2
             WHEN 'in_progress' THEN 3
             WHEN 'assigned' THEN 4
             WHEN 'completed' THEN 5
             ELSE 6
           END,
           due_date ASC`
      )
      .all();
  }

  const tasks = rows.map((r) => enrichTask(r, req.user));
  res.json({ tasks });
});

// Xem chi tiết 1 đầu việc kèm tệp đính kèm và dòng thời gian trao đổi chỉ đạo
app.get('/api/tasks/:id', requireAuth, (req, res) => {
  const taskId = Number(req.params.id);
  const taskRow = db.prepare('SELECT * FROM tasks WHERE id = ?').get(taskId);
  if (!taskRow) {
    return res.status(404).json({ error: 'Không tìm thấy đầu việc này.' });
  }

  // Kiểm tra quyền xem của chuyên viên
  if (req.user.role === 'staff') {
    const isCollab = db
      .prepare('SELECT 1 FROM task_collaborators WHERE task_id = ? AND user_id = ?')
      .get(taskId, req.user.id);
    if (taskRow.assignee_id !== req.user.id && !isCollab) {
      return res.status(403).json({ error: 'Bạn không thuộc nhóm thực hiện đầu việc này.' });
    }
  }

  const task = enrichTask(taskRow, req.user);

  const attachments = db
    .prepare(
      `SELECT a.*, u.full_name as uploader_name, u.title as uploader_title
       FROM task_attachments a
       JOIN users u ON u.id = a.uploaded_by
       WHERE a.task_id = ?
       ORDER BY a.created_at DESC`
    )
    .all(taskId);

  const activities = db
    .prepare(
      `SELECT act.*, u.full_name as user_name, u.title as user_title, u.role as user_role, u.avatar_color
       FROM task_activities act
       JOIN users u ON u.id = act.user_id
       WHERE act.task_id = ?
       ORDER BY act.created_at ASC, act.id ASC`
    )
    .all(taskId);

  res.json({ task, attachments, activities });
});

// Lãnh đạo giao việc mới
app.post('/api/tasks', requireAuth, requireLeader, (req, res) => {
  const {
    title,
    description,
    source_type,
    document_ref,
    priority,
    assignee_id,
    collaborator_ids,
    due_date,
    directive_link_title,
    directive_link_url,
  } = req.body || {};

  if (!title || !String(title).trim()) {
    return res.status(400).json({ error: 'Vui lòng nhập tên / nội dung công việc cần giao.' });
  }
  if (!assignee_id) {
    return res.status(400).json({ error: 'Vui lòng chọn 1 Cán bộ chủ trì thực hiện.' });
  }
  if (!due_date) {
    return res.status(400).json({ error: 'Vui lòng chọn hạn hoàn thành cho công việc.' });
  }

  const assigneeUser = db.prepare('SELECT id, full_name FROM users WHERE id = ? AND is_active = 1').get(Number(assignee_id));
  if (!assigneeUser) {
    return res.status(400).json({ error: 'Cán bộ chủ trì được chọn không hợp lệ.' });
  }

  const code = generateNextTaskCode();
  const nowIso = new Date().toISOString();
  const validPriority = ['normal', 'urgent', 'critical'].includes(priority) ? priority : 'normal';
  const validSource = ['incoming_doc', 'meeting', 'plan', 'directive'].includes(source_type)
    ? source_type
    : 'directive';

  const result = db
    .prepare(
      `INSERT INTO tasks (
        code, title, description, source_type, document_ref, priority,
        assigner_id, assignee_id, status, progress,
        created_at, due_date, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'assigned', 0, ?, ?, ?)`
    )
    .run(
      code,
      String(title).trim(),
      String(description || '').trim(),
      validSource,
      String(document_ref || '').trim(),
      validPriority,
      req.user.id,
      Number(assignee_id),
      nowIso,
      new Date(due_date).toISOString(),
      nowIso
    );

  const newTaskId = Number(result.lastInsertRowid);

  // Ghi danh sách cán bộ phối hợp (loại bỏ trùng với người chủ trì)
  if (Array.isArray(collaborator_ids)) {
    const insertCollab = db.prepare('INSERT OR IGNORE INTO task_collaborators (task_id, user_id) VALUES (?, ?)');
    for (const cid of collaborator_ids) {
      const numericCid = Number(cid);
      if (numericCid && numericCid !== Number(assignee_id)) {
        insertCollab.run(newTaskId, numericCid);
      }
    }
  }

  // Nếu Lãnh đạo đính kèm sẵn đường dẫn văn bản gốc khi giao việc
  if (directive_link_url && String(directive_link_url).trim()) {
    db.prepare(
      `INSERT INTO task_attachments (task_id, uploaded_by, category, attachment_type, title, url, file_size, created_at)
       VALUES (?, ?, 'directive', 'link', ?, ?, 0, ?)`
    ).run(
      newTaskId,
      req.user.id,
      String(directive_link_title || document_ref || 'Tài liệu chỉ đạo đính kèm').trim(),
      String(directive_link_url).trim(),
      nowIso
    );
  }

  // Lưu nhật ký giao việc
  db.prepare(
    `INSERT INTO task_activities (task_id, user_id, activity_type, content, created_at)
     VALUES (?, ?, 'created', ?, ?)`
  ).run(
    newTaskId,
    req.user.id,
    `Đã giao việc cho đồng chí ${assigneeUser.full_name} chủ trì thực hiện.`,
    nowIso
  );

  const createdRow = db.prepare('SELECT * FROM tasks WHERE id = ?').get(newTaskId);
  res.status(201).json({
    task: enrichTask(createdRow, req.user),
    message: `Đã giao công việc ${code} thành công.`,
  });
});

// Lãnh đạo chỉnh sửa thông tin công việc / gia hạn / đổi người chủ trì hoặc tạm dừng
app.put('/api/tasks/:id', requireAuth, requireLeader, (req, res) => {
  const taskId = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM tasks WHERE id = ?').get(taskId);
  if (!existing) {
    return res.status(404).json({ error: 'Không tìm thấy đầu việc này.' });
  }

  if (req.user.role === 'deputy_head' && existing.assigner_id !== req.user.id) {
    return res.status(403).json({ error: 'Phó Trưởng phòng chỉ chỉnh sửa các đầu việc do mình giao.' });
  }

  const {
    title,
    description,
    source_type,
    document_ref,
    priority,
    assignee_id,
    collaborator_ids,
    due_date,
    status,
  } = req.body || {};

  const nowIso = new Date().toISOString();
  const nextDueDate = due_date ? new Date(due_date).toISOString() : existing.due_date;
  const nextAssigneeId = assignee_id ? Number(assignee_id) : existing.assignee_id;
  const nextStatus =
    status && ['assigned', 'in_progress', 'pending_review', 'revision_requested', 'completed', 'cancelled'].includes(status)
      ? status
      : existing.status;

  db.prepare(
    `UPDATE tasks
     SET title = ?, description = ?, source_type = ?, document_ref = ?, priority = ?,
         assignee_id = ?, due_date = ?, status = ?, updated_at = ?
     WHERE id = ?`
  ).run(
    title ? String(title).trim() : existing.title,
    description !== undefined ? String(description).trim() : existing.description,
    source_type || existing.source_type,
    document_ref !== undefined ? String(document_ref).trim() : existing.document_ref,
    priority || existing.priority,
    nextAssigneeId,
    nextDueDate,
    nextStatus,
    nowIso,
    taskId
  );

  if (Array.isArray(collaborator_ids)) {
    db.prepare('DELETE FROM task_collaborators WHERE task_id = ?').run(taskId);
    const insertCollab = db.prepare('INSERT OR IGNORE INTO task_collaborators (task_id, user_id) VALUES (?, ?)');
    for (const cid of collaborator_ids) {
      const numericCid = Number(cid);
      if (numericCid && numericCid !== nextAssigneeId) {
        insertCollab.run(taskId, numericCid);
      }
    }
  }

  const changes = [];
  if (nextDueDate !== existing.due_date) {
    changes.push(`điều chỉnh hạn hoàn thành sang ${new Date(nextDueDate).toLocaleString('vi-VN')}`);
  }
  if (nextAssigneeId !== existing.assignee_id) {
    const newAssignee = db.prepare('SELECT full_name FROM users WHERE id = ?').get(nextAssigneeId);
    if (newAssignee) changes.push(`chuyển người chủ trì sang đ/c ${newAssignee.full_name}`);
  }
  if (nextStatus === 'cancelled' && existing.status !== 'cancelled') {
    changes.push('chuyển trạng thái sang Tạm dừng / Hủy');
  }

  db.prepare(
    `INSERT INTO task_activities (task_id, user_id, activity_type, content, created_at)
     VALUES (?, ?, 'updated', ?, ?)`
  ).run(
    taskId,
    req.user.id,
    changes.length > 0
      ? `Đã cập nhật công việc: ${changes.join(', ')}.`
      : 'Đã cập nhật thông tin chi tiết của đầu việc.',
    nowIso
  );

  const updated = db.prepare('SELECT * FROM tasks WHERE id = ?').get(taskId);
  res.json({ task: enrichTask(updated, req.user), message: 'Đã lưu thay đổi công việc.' });
});

// Cán bộ bấm Tiếp nhận công việc mới giao
app.post('/api/tasks/:id/accept', requireAuth, (req, res) => {
  const taskId = Number(req.params.id);
  const taskRow = db.prepare('SELECT * FROM tasks WHERE id = ?').get(taskId);
  if (!taskRow) return res.status(404).json({ error: 'Không tìm thấy đầu việc.' });

  if (taskRow.assignee_id !== req.user.id && req.user.role !== 'department_head') {
    return res.status(403).json({ error: 'Chỉ Cán bộ chủ trì mới thực hiện tiếp nhận công việc này.' });
  }

  const nowIso = new Date().toISOString();
  const nextProgress = Math.max(taskRow.progress, 10);
  db.prepare(
    `UPDATE tasks SET status = 'in_progress', progress = ?, updated_at = ? WHERE id = ?`
  ).run(nextProgress, nowIso, taskId);

  db.prepare(
    `INSERT INTO task_activities (task_id, user_id, activity_type, content, created_at)
     VALUES (?, ?, 'accepted', 'Đã tiếp nhận công việc và bắt đầu triển khai thực hiện.', ?)`
  ).run(taskId, req.user.id, nowIso);

  const updated = db.prepare('SELECT * FROM tasks WHERE id = ?').get(taskId);
  res.json({ task: enrichTask(updated, req.user), message: 'Đã tiếp nhận công việc.' });
});

// Cán bộ cập nhật phần trăm tiến độ (%) và ghi chú báo cáo nhanh
app.post('/api/tasks/:id/progress', requireAuth, (req, res) => {
  const taskId = Number(req.params.id);
  const taskRow = db.prepare('SELECT * FROM tasks WHERE id = ?').get(taskId);
  if (!taskRow) return res.status(404).json({ error: 'Không tìm thấy đầu việc.' });

  const enriched = enrichTask(taskRow, req.user);
  if (!enriched.permissions.can_update_progress) {
    return res.status(403).json({ error: 'Bạn không có quyền cập nhật tiến độ cho đầu việc này.' });
  }

  const { progress, note } = req.body || {};
  const numericProgress = Math.max(0, Math.min(100, Number(progress ?? taskRow.progress)));
  const nextStatus = taskRow.status === 'assigned' ? 'in_progress' : taskRow.status;
  const nowIso = new Date().toISOString();

  db.prepare(
    `UPDATE tasks SET progress = ?, status = ?, updated_at = ? WHERE id = ?`
  ).run(numericProgress, nextStatus, nowIso, taskId);

  const cleanNote = String(note || '').trim();
  const logText = cleanNote
    ? `Cập nhật tiến độ ${numericProgress}%: ${cleanNote}`
    : `Đã cập nhật tiến độ thực hiện lên ${numericProgress}%.`;

  db.prepare(
    `INSERT INTO task_activities (task_id, user_id, activity_type, content, created_at)
     VALUES (?, ?, 'progress', ?, ?)`
  ).run(taskId, req.user.id, logText, nowIso);

  const updated = db.prepare('SELECT * FROM tasks WHERE id = ?').get(taskId);
  res.json({ task: enrichTask(updated, req.user), message: `Đã cập nhật tiến độ ${numericProgress}%.` });
});

// Cán bộ nộp kết quả và Trình Lãnh đạo phê duyệt
app.post('/api/tasks/:id/submit', requireAuth, (req, res) => {
  const taskId = Number(req.params.id);
  const taskRow = db.prepare('SELECT * FROM tasks WHERE id = ?').get(taskId);
  if (!taskRow) return res.status(404).json({ error: 'Không tìm thấy đầu việc.' });

  const enriched = enrichTask(taskRow, req.user);
  if (!enriched.permissions.can_submit) {
    return res.status(403).json({ error: 'Chỉ Cán bộ chủ trì mới có quyền trình duyệt đầu việc này.' });
  }

  const { result_summary, link_title, link_url } = req.body || {};
  if (!result_summary || !String(result_summary).trim()) {
    return res.status(400).json({ error: 'Vui lòng nhập tóm tắt kết quả thực hiện trước khi trình Lãnh đạo duyệt.' });
  }

  const nowIso = new Date().toISOString();

  // Nếu cán bộ dán kèm đường dẫn tài liệu báo cáo ngay trong lúc trình duyệt
  if (link_url && String(link_url).trim()) {
    db.prepare(
      `INSERT INTO task_attachments (task_id, uploaded_by, category, attachment_type, title, url, file_size, created_at)
       VALUES (?, ?, 'result', 'link', ?, ?, 0, ?)`
    ).run(
      taskId,
      req.user.id,
      String(link_title || 'Tài liệu báo cáo kết quả trình duyệt').trim(),
      String(link_url).trim(),
      nowIso
    );
  }

  db.prepare(
    `UPDATE tasks
     SET status = 'pending_review', progress = 100, submitted_at = ?, result_summary = ?, updated_at = ?
     WHERE id = ?`
  ).run(nowIso, String(result_summary).trim(), nowIso, taskId);

  db.prepare(
    `INSERT INTO task_activities (task_id, user_id, activity_type, content, created_at)
     VALUES (?, ?, 'submitted', ?, ?)`
  ).run(
    taskId,
    req.user.id,
    `Trình Lãnh đạo phê duyệt kết quả: ${String(result_summary).trim()}`,
    nowIso
  );

  const updated = db.prepare('SELECT * FROM tasks WHERE id = ?').get(taskId);
  res.json({
    task: enrichTask(updated, req.user),
    message: 'Đã trình kết quả lên Lãnh đạo phòng chờ phê duyệt.',
  });
});

// Lãnh đạo Phê duyệt hoàn thành hoặc Trả lại yêu cầu sửa / bổ sung
app.post('/api/tasks/:id/review', requireAuth, requireLeader, (req, res) => {
  const taskId = Number(req.params.id);
  const taskRow = db.prepare('SELECT * FROM tasks WHERE id = ?').get(taskId);
  if (!taskRow) return res.status(404).json({ error: 'Không tìm thấy đầu việc.' });

  const enriched = enrichTask(taskRow, req.user);
  if (!enriched.permissions.can_review) {
    return res.status(403).json({ error: 'Bạn không có quyền duyệt đầu việc này hoặc việc chưa ở trạng thái chờ duyệt.' });
  }

  const { decision, rating, review_note } = req.body || {};
  const nowIso = new Date().toISOString();

  if (decision === 'approve') {
    const validRating = ['excellent', 'good', 'needs_improvement'].includes(rating) ? rating : 'good';
    const ratingLabels = {
      excellent: 'Hoàn thành tốt',
      good: 'Đạt yêu cầu',
      needs_improvement: 'Cần rút kinh nghiệm',
    };

    // Tính đúng hạn dựa trên thời điểm cán bộ trình duyệt (công bằng khi Lãnh đạo duyệt vào hôm sau)
    const referenceFinishTime = taskRow.submitted_at || nowIso;
    const isOnTime = new Date(referenceFinishTime).getTime() <= new Date(taskRow.due_date).getTime() ? 1 : 0;

    db.prepare(
      `UPDATE tasks
       SET status = 'completed', progress = 100, completed_at = ?, completed_on_time = ?,
           rating = ?, review_note = ?, updated_at = ?
       WHERE id = ?`
    ).run(nowIso, isOnTime, validRating, String(review_note || '').trim(), nowIso, taskId);

    const noteSuffix = review_note && String(review_note).trim() ? ` — Nhận xét: ${String(review_note).trim()}` : '';
    db.prepare(
      `INSERT INTO task_activities (task_id, user_id, activity_type, content, created_at)
       VALUES (?, ?, 'approved', ?, ?)`
    ).run(
      taskId,
      req.user.id,
      `Đã phê duyệt hoàn thành (${ratingLabels[validRating]})${noteSuffix}`,
      nowIso
    );

    const updated = db.prepare('SELECT * FROM tasks WHERE id = ?').get(taskId);
    return res.json({
      task: enrichTask(updated, req.user),
      message: 'Đã phê duyệt hoàn thành công việc.',
    });
  }

  if (decision === 'revision') {
    if (!review_note || !String(review_note).trim()) {
      return res.status(400).json({ error: 'Vui lòng nhập ý kiến chỉ đạo cần chỉnh sửa / bổ sung trước khi trả lại.' });
    }

    const rollbackProgress = Math.min(taskRow.progress, 85);
    db.prepare(
      `UPDATE tasks
       SET status = 'revision_requested', progress = ?, review_note = ?, updated_at = ?
       WHERE id = ?`
    ).run(rollbackProgress, String(review_note).trim(), nowIso, taskId);

    db.prepare(
      `INSERT INTO task_activities (task_id, user_id, activity_type, content, created_at)
       VALUES (?, ?, 'revision', ?, ?)`
    ).run(
      taskId,
      req.user.id,
      `Yêu cầu chỉnh sửa / bổ sung: ${String(review_note).trim()}`,
      nowIso
    );

    const updated = db.prepare('SELECT * FROM tasks WHERE id = ?').get(taskId);
    return res.json({
      task: enrichTask(updated, req.user),
      message: 'Đã gửi yêu cầu bổ sung / chỉnh sửa cho cán bộ.',
    });
  }

  return res.status(400).json({ error: 'Quyết định phê duyệt không hợp lệ.' });
});

// Lãnh đạo gửi thông báo đôn đốc tiến độ nhanh
app.post('/api/tasks/:id/remind', requireAuth, requireLeader, (req, res) => {
  const taskId = Number(req.params.id);
  const taskRow = db.prepare('SELECT * FROM tasks WHERE id = ?').get(taskId);
  if (!taskRow) return res.status(404).json({ error: 'Không tìm thấy đầu việc.' });

  const { message } = req.body || {};
  const nowIso = new Date().toISOString();
  const content =
    message && String(message).trim()
      ? `Đôn đốc chỉ đạo: ${String(message).trim()}`
      : 'Đôn đốc tiến độ: Đề nghị đồng chí chủ trì khẩn trương rà soát, cập nhật tiến độ và hoàn thành đúng hạn giao.';

  db.prepare('UPDATE tasks SET updated_at = ? WHERE id = ?').run(nowIso, taskId);
  db.prepare(
    `INSERT INTO task_activities (task_id, user_id, activity_type, content, created_at)
     VALUES (?, ?, 'remind', ?, ?)`
  ).run(taskId, req.user.id, content, nowIso);

  res.json({ message: 'Đã gửi ý kiến đôn đốc tới cán bộ thực hiện.' });
});

// Thêm ý kiến trao đổi / báo cáo vướng mắc trong đầu việc
app.post('/api/tasks/:id/comments', requireAuth, (req, res) => {
  const taskId = Number(req.params.id);
  const taskRow = db.prepare('SELECT * FROM tasks WHERE id = ?').get(taskId);
  if (!taskRow) return res.status(404).json({ error: 'Không tìm thấy đầu việc.' });

  const { content } = req.body || {};
  if (!content || !String(content).trim()) {
    return res.status(400).json({ error: 'Nội dung ý kiến trao đổi không được để trống.' });
  }

  const nowIso = new Date().toISOString();
  const result = db
    .prepare(
      `INSERT INTO task_activities (task_id, user_id, activity_type, content, created_at)
       VALUES (?, ?, 'comment', ?, ?)`
    )
    .run(taskId, req.user.id, String(content).trim(), nowIso);

  const createdComment = db
    .prepare(
      `SELECT act.*, u.full_name as user_name, u.title as user_title, u.role as user_role, u.avatar_color
       FROM task_activities act
       JOIN users u ON u.id = act.user_id
       WHERE act.id = ?`
    )
    .get(result.lastInsertRowid);

  res.status(201).json({ activity: createdComment });
});

// Đính kèm 1 hoặc nhiều tệp từ máy tính (Kéo thả / Chọn tệp) hoặc gắn đường dẫn tài liệu
app.post('/api/tasks/:id/attachments', requireAuth, upload.any(), (req, res) => {
  const taskId = Number(req.params.id);
  const taskRow = db.prepare('SELECT * FROM tasks WHERE id = ?').get(taskId);
  if (!taskRow) return res.status(404).json({ error: 'Không tìm thấy đầu việc.' });

  const nowIso = new Date().toISOString();
  const defaultCategory =
    ['department_head', 'deputy_head'].includes(req.user.role) && taskRow.assigner_id === req.user.id
      ? 'directive'
      : 'result';
  const category = ['directive', 'result'].includes(req.body?.category)
    ? req.body.category
    : defaultCategory;

  const uploadedFiles = Array.isArray(req.files) ? req.files : req.file ? [req.file] : [];

  if (uploadedFiles.length > 0) {
    const insertAttachment = db.prepare(
      `INSERT INTO task_attachments (task_id, uploaded_by, category, attachment_type, title, url, file_size, created_at)
       VALUES (?, ?, ?, 'file', ?, ?, ?, ?)`
    );
    const insertActivity = db.prepare(
      `INSERT INTO task_activities (task_id, user_id, activity_type, content, created_at)
       VALUES (?, ?, 'attachment', ?, ?)`
    );

    const createdList = [];
    for (const fileObj of uploadedFiles) {
      const decodedOriginal = decodeFilenameUtf8(fileObj.originalname);
      const customTitle =
        uploadedFiles.length === 1 && req.body?.title && String(req.body.title).trim()
          ? String(req.body.title).trim()
          : decodedOriginal;
      const fileUrl = `/uploads/${fileObj.filename}`;

      const info = insertAttachment.run(
        taskId,
        req.user.id,
        category,
        customTitle,
        fileUrl,
        fileObj.size,
        nowIso
      );
      insertActivity.run(taskId, req.user.id, `Đã đính kèm văn bản: ${customTitle}`, nowIso);
      const created = db.prepare('SELECT * FROM task_attachments WHERE id = ?').get(info.lastInsertRowid);
      createdList.push(created);
    }

    return res.status(201).json({
      attachment: createdList[0],
      attachments: createdList,
      message: `Đã đính kèm ${createdList.length} tệp văn bản thành công.`,
    });
  }

  // Trường hợp gắn đường dẫn (Link tài liệu)
  const { title, url } = req.body || {};
  if (!url || !String(url).trim()) {
    return res.status(400).json({ error: 'Vui lòng kéo thả tệp từ máy tính hoặc nhập đường dẫn tài liệu.' });
  }

  const cleanTitle = title && String(title).trim() ? String(title).trim() : String(url).trim();
  const info = db
    .prepare(
      `INSERT INTO task_attachments (task_id, uploaded_by, category, attachment_type, title, url, file_size, created_at)
       VALUES (?, ?, ?, 'link', ?, ?, 0, ?)`
    )
    .run(taskId, req.user.id, category, cleanTitle, String(url).trim(), nowIso);

  db.prepare(
    `INSERT INTO task_activities (task_id, user_id, activity_type, content, created_at)
     VALUES (?, ?, 'attachment', ?, ?)`
  ).run(taskId, req.user.id, `Đã đính kèm đường dẫn tài liệu: ${cleanTitle}`, nowIso);

  const created = db.prepare('SELECT * FROM task_attachments WHERE id = ?').get(info.lastInsertRowid);
  return res.status(201).json({ attachment: created, message: 'Đã thêm đường dẫn tài liệu.' });
});

// Xóa tệp/link đính kèm nếu đính kèm nhầm
app.delete('/api/tasks/:id/attachments/:attachmentId', requireAuth, (req, res) => {
  const attachmentId = Number(req.params.attachmentId);
  const att = db.prepare('SELECT * FROM task_attachments WHERE id = ? AND task_id = ?').get(
    attachmentId,
    Number(req.params.id)
  );
  if (!att) return res.status(404).json({ error: 'Không tìm thấy tài liệu đính kèm.' });

  if (att.uploaded_by !== req.user.id && req.user.role !== 'department_head') {
    return res.status(403).json({ error: 'Bạn chỉ có thể xóa tài liệu do chính mình tải lên.' });
  }

  if (att.attachment_type === 'file' && att.url.startsWith('/uploads/')) {
    const diskPath = path.join(UPLOADS_DIR, path.basename(att.url));
    if (fs.existsSync(diskPath)) {
      fs.unlinkSync(diskPath);
    }
  }

  db.prepare('DELETE FROM task_attachments WHERE id = ?').run(attachmentId);
  res.json({ message: 'Đã xóa tài liệu đính kèm.' });
});

// ============================================================================
// 4. NHÓM API THỐNG KÊ HỌP GIAO BAN & ĐÁNH GIÁ CÁN BỘ
// ============================================================================

app.get('/api/analytics', requireAuth, (req, res) => {
  const { period = 'all', assigner_id = 'all' } = req.query;

  let sinceMs = 0;
  const now = new Date();
  if (period === 'week') {
    sinceMs = now.getTime() - 7 * 24 * 3600 * 1000;
  } else if (period === 'month') {
    sinceMs = now.getTime() - 30 * 24 * 3600 * 1000;
  } else if (period === 'quarter') {
    sinceMs = now.getTime() - 90 * 24 * 3600 * 1000;
  }

  const allTasksRaw = db.prepare("SELECT * FROM tasks WHERE status != 'cancelled'").all();
  const filteredTasks = allTasksRaw.filter((t) => {
    const passDate = sinceMs === 0 || new Date(t.created_at).getTime() >= sinceMs;
    const passAssigner = assigner_id === 'all' || Number(assigner_id) === t.assigner_id;
    return passDate && passAssigner;
  });

  const overview = {
    total: filteredTasks.length,
    assigned: 0,
    in_progress: 0,
    pending_review: 0,
    revision_requested: 0,
    completed: 0,
    completed_on_time: 0,
    completed_late: 0,
    overdue: 0,
    due_soon: 0,
    on_time_rate: 100,
  };

  for (const t of filteredTasks) {
    const dl = computeDeadlineInfo(t);
    if (t.status === 'assigned') overview.assigned += 1;
    if (t.status === 'in_progress') overview.in_progress += 1;
    if (t.status === 'pending_review') overview.pending_review += 1;
    if (t.status === 'revision_requested') overview.revision_requested += 1;
    if (t.status === 'completed') {
      overview.completed += 1;
      if (t.completed_on_time === 0) overview.completed_late += 1;
      else overview.completed_on_time += 1;
    }
    if (dl.deadline_state === 'overdue') overview.overdue += 1;
    if (dl.deadline_state === 'due_soon') overview.due_soon += 1;
  }

  // Công thức tỷ lệ đúng hạn trung thực: Hoàn thành đúng hạn / (Tổng việc đã xong + Việc đang để quá hạn)
  const disciplineDenominator = overview.completed + overview.overdue;
  overview.on_time_rate =
    disciplineDenominator > 0
      ? Math.round((overview.completed_on_time / disciplineDenominator) * 100)
      : 100;

  // Tổng hợp chi tiết theo từng Cán bộ / Phó phòng thực hiện
  const activeUsers = db
    .prepare(
      `SELECT id, username, full_name, role, title, specialty, avatar_color
       FROM users
       WHERE is_active = 1
       ORDER BY CASE role
         WHEN 'department_head' THEN 1
         WHEN 'deputy_head' THEN 2
         ELSE 3
       END, id ASC`
    )
    .all();

  const collabRows = db.prepare('SELECT task_id, user_id FROM task_collaborators').all();
  const filteredIds = new Set(filteredTasks.map((t) => t.id));

  const staffStats = activeUsers
    .filter((u) => u.role !== 'department_head') // Bảng đánh giá thực hiện tập trung vào Phó phòng & Chuyên viên
    .map((u) => {
      const leadTasks = filteredTasks.filter((t) => t.assignee_id === u.id);
      const collabCount = collabRows.filter(
        (c) => c.user_id === u.id && filteredIds.has(c.task_id)
      ).length;

      let activeCount = 0;
      let pendingReviewCount = 0;
      let overdueCount = 0;
      let dueSoonCount = 0;
      let completedOnTime = 0;
      let completedLate = 0;
      let excellentCount = 0;

      for (const t of leadTasks) {
        const dl = computeDeadlineInfo(t);
        if (t.status === 'completed') {
          if (t.completed_on_time === 0) completedLate += 1;
          else completedOnTime += 1;
          if (t.rating === 'excellent') excellentCount += 1;
        } else {
          if (t.status === 'pending_review') pendingReviewCount += 1;
          else activeCount += 1;

          if (dl.deadline_state === 'overdue') overdueCount += 1;
          if (dl.deadline_state === 'due_soon') dueSoonCount += 1;
        }
      }

      const denom = completedOnTime + completedLate + overdueCount;
      const onTimeRate = denom > 0 ? Math.round((completedOnTime / denom) * 100) : 100;
      const completionRate =
        leadTasks.length > 0
          ? Math.round(((completedOnTime + completedLate) / leadTasks.length) * 100)
          : 0;

      return {
        ...u,
        lead_total: leadTasks.length,
        collab_total: collabCount,
        active_count: activeCount,
        pending_review_count: pendingReviewCount,
        overdue_count: overdueCount,
        due_soon_count: dueSoonCount,
        completed_on_time: completedOnTime,
        completed_late: completedLate,
        excellent_count: excellentCount,
        on_time_rate: onTimeRate,
        completion_rate: completionRate,
      };
    });

  res.json({ overview, staff_stats: staffStats });
});

// Phục vụ giao diện tĩnh đã đóng gói (dist/) khi chạy ở chế độ triển khai chính thức (Production)
const DIST_DIR = path.join(__dirname, '..', 'dist');
if (fs.existsSync(DIST_DIR)) {
  app.use(express.static(DIST_DIR));
  app.get('/{*splat}', (req, res, next) => {
    if (req.path.startsWith('/api') || req.path.startsWith('/uploads')) return next();
    res.sendFile(path.join(DIST_DIR, 'index.html'));
  });
}

app.listen(PORT, '0.0.0.0', () => {
  const lanUrls = getLocalLanUrls(PORT);
  console.log('====================================================================');
  console.log(' HỆ THỐNG QUẢN LÝ & ĐIỀU HÀNH CÔNG VIỆC CẤP PHÒNG ĐANG HOẠT ĐỘNG');
  console.log('--------------------------------------------------------------------');
  console.log(` 1. Mở trên máy tính này:       http://localhost:${PORT}`);
  if (lanUrls.length > 0) {
    console.log(` 2. Địa chỉ mạng LAN cho phòng: ${lanUrls[0]}`);
  }
  console.log(' (Giữ cửa sổ này mở trong suốt thời gian phòng làm việc)');
  console.log('====================================================================');
});
