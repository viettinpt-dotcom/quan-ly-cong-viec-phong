// ============================================================================
// TỆP QUẢN LÝ CƠ SỞ DỮ LIỆU (server/db.js)
// Sử dụng SQLite tích hợp sẵn trong Node.js (node:sqlite) để lưu trữ toàn bộ
// dữ liệu nhân sự, công việc, tệp đính kèm và nhật ký chỉ đạo vào 1 tệp duy nhất.
// ============================================================================

import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import bcrypt from 'bcryptjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Tạo thư mục data/ (chứa cơ sở dữ liệu) và uploads/ (chứa tệp đính kèm) nếu chưa có
const DATA_DIR = path.join(__dirname, '..', 'data');
const UPLOADS_DIR = path.join(__dirname, '..', 'uploads');

if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}
if (!fs.existsSync(UPLOADS_DIR)) {
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
}

const DB_PATH = path.join(DATA_DIR, 'quan_ly_cong_viec.db');
const db = new DatabaseSync(DB_PATH);

// Bật chế độ khóa ngoại (Foreign Keys) và chế độ ghi WAL giúp truy xuất nhanh, an toàn cho nhiều người dùng cùng lúc
db.exec('PRAGMA foreign_keys = ON;');
db.exec('PRAGMA journal_mode = WAL;');

/**
 * Khởi tạo cấu trúc các bảng dữ liệu (Database Schema) nếu chạy lần đầu
 */
export function initDatabase() {
  db.exec(`
    -- 1. Bảng cài đặt thông tin Phòng / Đơn vị
    CREATE TABLE IF NOT EXISTS app_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    -- 2. Bảng danh sách Lãnh đạo và Cán bộ trong phòng
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      full_name TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('department_head', 'deputy_head', 'staff')),
      title TEXT NOT NULL,
      specialty TEXT NOT NULL DEFAULT '',
      avatar_color TEXT NOT NULL DEFAULT '#1d5b9b',
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL
    );

    -- 3. Bảng danh sách Đầu việc được giao
    CREATE TABLE IF NOT EXISTS tasks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT UNIQUE NOT NULL,
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      source_type TEXT NOT NULL DEFAULT 'directive',
      document_ref TEXT NOT NULL DEFAULT '',
      priority TEXT NOT NULL DEFAULT 'normal' CHECK(priority IN ('normal', 'urgent', 'critical')),
      assigner_id INTEGER NOT NULL REFERENCES users(id),
      assignee_id INTEGER NOT NULL REFERENCES users(id),
      status TEXT NOT NULL DEFAULT 'assigned' CHECK(status IN ('assigned', 'in_progress', 'pending_review', 'revision_requested', 'completed', 'cancelled')),
      progress INTEGER NOT NULL DEFAULT 0 CHECK(progress >= 0 AND progress <= 100),
      created_at TEXT NOT NULL,
      due_date TEXT NOT NULL,
      submitted_at TEXT,
      completed_at TEXT,
      completed_on_time INTEGER,
      rating TEXT,
      review_note TEXT NOT NULL DEFAULT '',
      result_summary TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL
    );

    -- 4. Bảng liên kết các Cán bộ phối hợp trong một đầu việc
    CREATE TABLE IF NOT EXISTS task_collaborators (
      task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      PRIMARY KEY (task_id, user_id)
    );

    -- 5. Bảng lưu Tệp đính kèm hoặc Đường dẫn kết quả / văn bản
    CREATE TABLE IF NOT EXISTS task_attachments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
      uploaded_by INTEGER NOT NULL REFERENCES users(id),
      category TEXT NOT NULL DEFAULT 'result' CHECK(category IN ('directive', 'result')),
      attachment_type TEXT NOT NULL DEFAULT 'file' CHECK(attachment_type IN ('file', 'link')),
      title TEXT NOT NULL,
      url TEXT NOT NULL,
      file_size INTEGER DEFAULT 0,
      created_at TEXT NOT NULL
    );

    -- 6. Bảng lưu Luồng trao đổi ý kiến chỉ đạo & Nhật ký tiến độ
    CREATE TABLE IF NOT EXISTS task_activities (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL REFERENCES users(id),
      activity_type TEXT NOT NULL DEFAULT 'comment',
      content TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
  `);

  seedInitialDataIfEmpty();
}

/**
 * Hàm hỗ trợ cộng/trừ ngày giờ so với thời điểm hiện tại để tạo dữ liệu mẫu sống động
 */
function offsetHours(hours) {
  return new Date(Date.now() + hours * 3600 * 1000).toISOString();
}

/**
 * Nạp dữ liệu mẫu ban đầu của một Phòng chuyên môn nếu cơ sở dữ liệu đang trống
 */
function seedInitialDataIfEmpty() {
  const countRow = db.prepare('SELECT COUNT(*) as total FROM users').get();
  if (countRow && countRow.total > 0) {
    return; // Đã có dữ liệu thì không nạp đè lại
  }

  // Thiết lập tên Phòng mặc định (Trưởng phòng có thể đổi tên ngay trên giao diện)
  const insertSetting = db.prepare('INSERT OR REPLACE INTO app_settings (key, value) VALUES (?, ?)');
  insertSetting.run('department_name', 'Phòng Tổng hợp - Nghiệp vụ');
  insertSetting.run('agency_name', 'Hệ thống Quản lý & Điều hành Công việc');

  // Mật khẩu mặc định cho các tài khoản mẫu là: 123456
  const defaultHash = bcrypt.hashSync('123456', 10);
  const nowIso = new Date().toISOString();

  const sampleUsers = [
    {
      username: 'truongphong',
      full_name: 'Nguyễn Văn Minh',
      role: 'department_head',
      title: 'Trưởng phòng',
      specialty: 'Phụ trách chung, công tác tổ chức & tổng hợp trọng tâm',
      avatar_color: '#163a66',
    },
    {
      username: 'phophong1',
      full_name: 'Trần Thị Thu Hà',
      role: 'deputy_head',
      title: 'Phó Trưởng phòng',
      specialty: 'Phụ trách mảng Tổng hợp, Báo cáo định kỳ & Thẩm định văn bản',
      avatar_color: '#1e6091',
    },
    {
      username: 'phophong2',
      full_name: 'Lê Hoàng Nam',
      role: 'deputy_head',
      title: 'Phó Trưởng phòng',
      specialty: 'Phụ trách mảng Hành chính, Cải cách thủ tục & Chuyển đổi số',
      avatar_color: '#2a6f68',
    },
    {
      username: 'canbo1',
      full_name: 'Phạm Quốc Tuấn',
      role: 'staff',
      title: 'Chuyên viên chính',
      specialty: 'Tham mưu báo cáo tổng hợp, theo dõi nghị quyết & kết luận họp',
      avatar_color: '#2d5a88',
    },
    {
      username: 'canbo2',
      full_name: 'Đỗ Mai Phương',
      role: 'staff',
      title: 'Chuyên viên',
      specialty: 'Thẩm định văn bản đến, soạn thảo công văn & tờ trình',
      avatar_color: '#8c4a27',
    },
    {
      username: 'canbo3',
      full_name: 'Vũ Đức Anh',
      role: 'staff',
      title: 'Chuyên viên',
      specialty: 'Chuyển đổi số, quản trị dữ liệu & số hóa hồ sơ',
      avatar_color: '#3b6e52',
    },
    {
      username: 'canbo4',
      full_name: 'Hoàng Ngọc Lan',
      role: 'staff',
      title: 'Chuyên viên',
      specialty: 'Công tác hành chính, hậu cần hội nghị & lưu trữ hồ sơ',
      avatar_color: '#6b4c7a',
    },
  ];

  const insertUser = db.prepare(`
    INSERT INTO users (username, password_hash, full_name, role, title, specialty, avatar_color, is_active, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?)
  `);

  for (const u of sampleUsers) {
    insertUser.run(
      u.username,
      defaultHash,
      u.full_name,
      u.role,
      u.title,
      u.specialty,
      u.avatar_color,
      nowIso
    );
  }

  // Tạo 7 đầu việc mẫu bao phủ đầy đủ các tình huống điều hành thực tế trong phòng:
  // 1) Việc đang CHỜ DUYỆT (Trưởng phòng cần xem xét phê duyệt)
  // 2) Việc ĐANG QUÁ HẠN (Cảnh báo đỏ để Lãnh đạo đôn đốc)
  // 3) Việc SẮP ĐẾN HẠN trong 24h (Cảnh báo cam, độ khẩn Hỏa tốc)
  // 4) Việc YÊU CẦU BỔ SUNG / LÀM LẠI (Lãnh đạo vừa góp ý trả lại cho cán bộ sửa)
  // 5) Việc MỚI GIAO (Chờ cán bộ tiếp nhận)
  // 6) Việc ĐÃ HOÀN THÀNH ĐÚNG HẠN (Có đánh giá Hoàn thành tốt)
  // 7) Việc ĐÃ HOÀN THÀNH TRỄ HẠN (Phục vụ thống kê khách quan cuối kỳ)

  const insertTask = db.prepare(`
    INSERT INTO tasks (
      code, title, description, source_type, document_ref, priority,
      assigner_id, assignee_id, status, progress,
      created_at, due_date, submitted_at, completed_at, completed_on_time,
      rating, review_note, result_summary, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const insertCollab = db.prepare('INSERT INTO task_collaborators (task_id, user_id) VALUES (?, ?)');
  const insertAttachment = db.prepare(`
    INSERT INTO task_attachments (task_id, uploaded_by, category, attachment_type, title, url, file_size, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const insertActivity = db.prepare(`
    INSERT INTO task_activities (task_id, user_id, activity_type, content, created_at)
    VALUES (?, ?, ?, ?, ?)
  `);

  // --- Việc 1: Chờ Trưởng phòng phê duyệt ---
  const t1 = insertTask.run(
    'CV-2026-001',
    'Dự thảo Báo cáo tổng kết công tác năm và phương hướng nhiệm vụ trọng tâm quý I',
    'Tổng hợp số liệu từ các bộ phận chuyên môn, đánh giá rõ kết quả đạt được, tồn tại hạn chế và đề xuất 5 nhóm giải pháp trọng tâm trình Lãnh đạo cơ quan.',
    'plan',
    'KH số 88/KH-TH',
    'urgent',
    1, // Trưởng phòng Nguyễn Văn Minh giao
    4, // Chuyên viên chính Phạm Quốc Tuấn chủ trì
    'pending_review',
    100,
    offsetHours(-96),
    offsetHours(20),
    offsetHours(-3),
    null,
    null,
    null,
    '',
    'Đã tổng hợp đầy đủ số liệu của 4 mảng chuyên môn, hoàn thiện dự thảo Báo cáo (14 trang) và Phụ lục biểu mẫu thống kê kèm theo. Kính trình Trưởng phòng xem xét, cho ý kiến.',
    offsetHours(-3)
  );
  insertCollab.run(t1.lastInsertRowid, 5); // Đỗ Mai Phương phối hợp
  insertCollab.run(t1.lastInsertRowid, 6); // Vũ Đức Anh phối hợp
  insertAttachment.run(
    t1.lastInsertRowid,
    4,
    'result',
    'link',
    'Dự thảo Báo cáo tổng kết công tác năm (Bản trình duyệt v2)',
    'https://docs.google.com/document/d/du-thao-bao-cao-tong-ket',
    0,
    offsetHours(-3)
  );
  insertActivity.run(t1.lastInsertRowid, 1, 'created', 'Giao đồng chí Tuấn chủ trì, phối hợp đồng chí Phương và Đức Anh tổng hợp số liệu thật sát thực tế.', offsetHours(-96));
  insertActivity.run(t1.lastInsertRowid, 4, 'accepted', 'Đã tiếp nhận công việc và gửi đề cương lấy số liệu tới các thành viên.', offsetHours(-90));
  insertActivity.run(t1.lastInsertRowid, 4, 'submitted', 'Đã hoàn thiện dự thảo lần 2 và đính kèm tài liệu, kính trình Trưởng phòng phê duyệt.', offsetHours(-3));

  // --- Việc 2: Đang quá hạn (Cảnh báo đỏ) ---
  const t2 = insertTask.run(
    'CV-2026-002',
    'Rà soát, đối chiếu danh mục hồ sơ lưu trữ điện tử giai đoạn 2024 - 2026',
    'Kiểm tra tính đầy đủ của tệp đính kèm, chuẩn hóa tên tệp và lập biên bản bàn giao lưu trữ theo quy định hiện hành.',
    'incoming_doc',
    'CV số 312/VP-LT',
    'urgent',
    3, // Phó phòng Lê Hoàng Nam giao
    6, // Vũ Đức Anh chủ trì
    'in_progress',
    75,
    offsetHours(-120),
    offsetHours(-26), // Quá hạn 26 giờ
    null,
    null,
    null,
    null,
    '',
    '',
    offsetHours(-5)
  );
  insertCollab.run(t2.lastInsertRowid, 7); // Hoàng Ngọc Lan phối hợp
  insertActivity.run(t2.lastInsertRowid, 3, 'created', 'Đề nghị đồng chí Đức Anh phối hợp đồng chí Lan rà soát kỹ các hồ sơ còn thiếu bản quét PDF.', offsetHours(-120));
  insertActivity.run(t2.lastInsertRowid, 6, 'progress', 'Đã đối chiếu xong 75% danh mục (320/425 hồ sơ). Còn vướng 105 hồ sơ năm 2024 đang chờ bổ sung phụ lục quét.', offsetHours(-10));
  insertActivity.run(t2.lastInsertRowid, 3, 'comment', 'Việc này đã quá hạn báo cáo, đề nghị đồng chí Đức Anh khẩn trương chốt danh sách hồ sơ đã xong và hoàn thành ngay trong hôm nay.', offsetHours(-5));

  // --- Việc 3: Hỏa tốc & Sắp đến hạn trong 18 giờ ---
  const t3 = insertTask.run(
    'CV-2026-003',
    'Tham mưu văn bản trả lời kiến nghị của các đơn vị trực thuộc về quy chế phối hợp',
    'Nghiên cứu kỹ 3 nhóm kiến nghị tại văn bản đến, đối chiếu quy chế hiện hành để dự thảo công văn phúc đáp rõ ràng, chặt chẽ.',
    'incoming_doc',
    'CV số 509/ĐV-KN',
    'critical',
    1, // Trưởng phòng giao
    5, // Đỗ Mai Phương chủ trì
    'in_progress',
    60,
    offsetHours(-30),
    offsetHours(18), // Sắp đến hạn (còn 18 giờ)
    null,
    null,
    null,
    null,
    '',
    '',
    offsetHours(-2)
  );
  insertCollab.run(t3.lastInsertRowid, 2); // Phó phòng Trần Thị Thu Hà phối hợp chỉ đạo chuyên môn
  insertActivity.run(t3.lastInsertRowid, 1, 'created', 'Văn bản hỏa tốc Lãnh đạo cơ quan giao tham mưu gấp, đồng chí Phương tập trung hoàn thành trước hạn.', offsetHours(-30));
  insertActivity.run(t3.lastInsertRowid, 5, 'progress', 'Đã dự thảo xong phần trả lời 2/3 nhóm kiến nghị (60%), đang xin ý kiến chị Hà về mục phân cấp thẩm quyền.', offsetHours(-2));

  // --- Việc 4: Lãnh đạo yêu cầu bổ sung / sửa lại ---
  const t4 = insertTask.run(
    'CV-2026-004',
    'Chuẩn bị tài liệu, chương trình và dự thảo Kết luận cuộc họp giao ban chuyên đề tháng',
    'Xây dựng kịch bản điều hành, tổng hợp danh mục các đầu việc tồn đọng và chuẩn bị khung dự thảo thông báo kết luận họp.',
    'meeting',
    'TB số 45/TB-GB',
    'normal',
    2, // Phó phòng Trần Thị Thu Hà giao
    7, // Hoàng Ngọc Lan chủ trì
    'revision_requested',
    85,
    offsetHours(-72),
    offsetHours(36),
    offsetHours(-12),
    null,
    null,
    null,
    'Cần bổ sung thêm biểu tổng hợp so sánh tiến độ xử lý văn bản so với tháng trước và cập nhật lại danh sách đại biểu dự họp.',
    'Đã dự thảo chương trình họp và bộ tài liệu gửi đại biểu.',
    offsetHours(-6)
  );
  insertCollab.run(t4.lastInsertRowid, 4);
  insertActivity.run(t4.lastInsertRowid, 2, 'created', 'Giao đồng chí Lan chuẩn bị chu đáo bộ tài liệu họp giao ban chuyên đề.', offsetHours(-72));
  insertActivity.run(t4.lastInsertRowid, 7, 'submitted', 'Em đã soạn xong chương trình và bộ tài liệu, kính trình chị Hà duyệt ạ.', offsetHours(-12));
  insertActivity.run(t4.lastInsertRowid, 2, 'revision', 'Yêu cầu bổ sung: Cần bổ sung thêm biểu tổng hợp so sánh tiến độ xử lý văn bản so với tháng trước và cập nhật lại danh sách đại biểu dự họp.', offsetHours(-6));

  // --- Việc 5: Mới giao (Chờ cán bộ tiếp nhận) ---
  const t5 = insertTask.run(
    'CV-2026-005',
    'Xây dựng kế hoạch triển khai chuẩn hóa quy trình xử lý công việc trên môi trường số',
    'Đề xuất lộ trình áp dụng cho 100% cán bộ trong phòng, kèm hướng dẫn thao tác ngắn gọn, dễ thực hiện.',
    'directive',
    '',
    'normal',
    1, // Trưởng phòng giao
    6, // Vũ Đức Anh chủ trì
    'assigned',
    0,
    offsetHours(-4),
    offsetHours(120),
    null,
    null,
    null,
    null,
    '',
    '',
    offsetHours(-4)
  );
  insertCollab.run(t5.lastInsertRowid, 4);
  insertActivity.run(t5.lastInsertRowid, 1, 'created', 'Giao đồng chí Đức Anh nghiên cứu xây dựng kế hoạch gọn, thiết thực, sát thực tế phòng mình.', offsetHours(-4));

  // --- Việc 6: Đã hoàn thành đúng hạn ---
  const t6 = insertTask.run(
    'CV-2026-006',
    'Thẩm định và hoàn thiện Tờ trình ban hành Quy chế làm việc sửa đổi của đơn vị',
    'Rà soát toàn bộ thể thức, căn cứ pháp lý và bảng phân công nhiệm vụ trước khi trình ký ban hành.',
    'incoming_doc',
    'TTr số 79/TTr-TH',
    'urgent',
    2, // Phó phòng Trần Thị Thu Hà giao
    5, // Đỗ Mai Phương chủ trì
    'completed',
    100,
    offsetHours(-168),
    offsetHours(-72),
    offsetHours(-84),
    offsetHours(-76),
    1, // Đúng hạn
    'excellent',
    'Văn bản soạn thảo chặt chẽ, đúng thể thức quy định, hoàn thành vượt tiến độ.',
    'Đã rà soát đầy đủ căn cứ, chỉnh lý thể thức và hoàn thiện hồ sơ trình ký.',
    offsetHours(-76)
  );
  insertActivity.run(t6.lastInsertRowid, 2, 'created', 'Giao đồng chí Phương rà soát kỹ thể thức và các điều khoản sửa đổi.', offsetHours(-168));
  insertActivity.run(t6.lastInsertRowid, 5, 'submitted', 'Đã hoàn thành rà soát và trình bản sạch.', offsetHours(-84));
  insertActivity.run(t6.lastInsertRowid, 2, 'approved', 'Phê duyệt hoàn thành (Hoàn thành tốt): Văn bản soạn thảo chặt chẽ, đúng thể thức quy định, hoàn thành vượt tiến độ.', offsetHours(-76));

  // --- Việc 7: Đã hoàn thành nhưng trễ hạn (để bảng thống kê có đầy đủ số liệu đối chiếu) ---
  const t7 = insertTask.run(
    'CV-2026-007',
    'Tổng hợp báo cáo chuyên đề công tác phối hợp liên phòng quý IV',
    'Thu thập số liệu phối hợp từ 3 phòng liên quan và lập bảng đánh giá kết quả thực hiện.',
    'plan',
    'KH số 64/KH-PH',
    'normal',
    1, // Trưởng phòng giao
    4, // Phạm Quốc Tuấn chủ trì
    'completed',
    100,
    offsetHours(-240),
    offsetHours(-120),
    offsetHours(-98), // Nộp sau hạn 22 giờ
    offsetHours(-95),
    0, // Hoàn thành trễ hạn
    'good',
    'Nội dung báo cáo đạt yêu cầu, tuy nhiên cần chủ động đôn đốc số liệu từ các đơn vị sớm hơn để tránh trễ hạn.',
    'Đã tổng hợp đầy đủ báo cáo chuyên đề sau khi nhận đủ số liệu từ các đơn vị phối hợp.',
    offsetHours(-95)
  );
  insertActivity.run(t7.lastInsertRowid, 1, 'created', 'Giao đồng chí Tuấn tổng hợp báo cáo chuyên đề quý IV.', offsetHours(-240));
  insertActivity.run(t7.lastInsertRowid, 4, 'submitted', 'Đã hoàn thiện báo cáo trình Trưởng phòng (chậm gần 1 ngày do chờ số liệu đối chiếu từ đơn vị bạn).', offsetHours(-98));
  insertActivity.run(t7.lastInsertRowid, 1, 'approved', 'Phê duyệt hoàn thành (Đạt yêu cầu): Nội dung báo cáo đạt yêu cầu, tuy nhiên cần chủ động đôn đốc số liệu sớm hơn.', offsetHours(-95));
}

export { db, UPLOADS_DIR };
