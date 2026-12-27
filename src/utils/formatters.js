// ============================================================================
// TỆP ĐỊNH DẠNG NHÃN TIẾNG VIỆT & THỜI GIAN (src/utils/formatters.js)
// Chứa các bảng quy đổi trạng thái, độ khẩn, nguồn văn bản và hàm tính thời hạn
// hiển thị thân thiện với ngôn ngữ hành chính công vụ Việt Nam.
// ============================================================================

export const ROLE_LABELS = {
  department_head: 'Trưởng phòng',
  deputy_head: 'Phó Trưởng phòng',
  staff: 'Chuyên viên',
};

export const STATUS_CONFIG = {
  assigned: { label: 'Mới giao', badgeClass: 'badge-neutral' },
  in_progress: { label: 'Đang thực hiện', badgeClass: 'badge-info' },
  pending_review: { label: 'Chờ Lãnh đạo duyệt', badgeClass: 'badge-review' },
  revision_requested: { label: 'Yêu cầu bổ sung', badgeClass: 'badge-warning' },
  completed: { label: 'Đã hoàn thành', badgeClass: 'badge-success' },
  cancelled: { label: 'Tạm dừng / Hủy', badgeClass: 'badge-muted' },
};

export const PRIORITY_CONFIG = {
  normal: { label: 'Thường', badgeClass: 'priority-normal' },
  urgent: { label: 'Khẩn', badgeClass: 'priority-urgent' },
  critical: { label: 'Hỏa tốc', badgeClass: 'priority-critical' },
};

export const SOURCE_LABELS = {
  incoming_doc: 'Văn bản đến',
  meeting: 'Kết luận họp giao ban',
  plan: 'Kế hoạch công tác',
  directive: 'Chỉ đạo trực tiếp',
};

export const RATING_LABELS = {
  excellent: 'Hoàn thành tốt',
  good: 'Đạt yêu cầu',
  needs_improvement: 'Cần rút kinh nghiệm',
};

/**
 * Định dạng ngày giờ kiểu Việt Nam: 15:30 - 25/12/2026
 */
export function formatDateTime(isoString) {
  if (!isoString) return '—';
  const d = new Date(isoString);
  if (Number.isNaN(d.getTime())) return '—';
  const pad = (n) => String(n).padStart(2, '0');
  return `${pad(d.getHours())}:${pad(d.getMinutes())} · ${pad(d.getDate())}/${pad(
    d.getMonth() + 1
  )}/${d.getFullYear()}`;
}

/**
 * Định dạng ngày ngắn gọn: 25/12/2026
 */
export function formatShortDate(isoString) {
  if (!isoString) return '—';
  const d = new Date(isoString);
  if (Number.isNaN(d.getTime())) return '—';
  const pad = (n) => String(n).padStart(2, '0');
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`;
}

/**
 * Đổi ngày ISO sang định dạng thẻ input datetime-local (YYYY-MM-DDTHH:mm)
 */
export function toDateTimeLocalValue(isoString) {
  const d = isoString ? new Date(isoString) : new Date(Date.now() + 3 * 24 * 3600 * 1000);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(
    d.getHours()
  )}:${pad(d.getMinutes())}`;
}

/**
 * Tạo dòng mô tả tình trạng hạn xử lý dễ đọc (ví dụ: "Quá hạn 1 ngày 2 giờ", "Còn 18 giờ")
 */
export function getDeadlineBadge(task) {
  if (task.status === 'cancelled') {
    return { text: 'Đã tạm dừng', className: 'deadline-muted' };
  }
  if (task.status === 'completed') {
    return task.completed_on_time === 0
      ? { text: 'Hoàn thành trễ hạn', className: 'deadline-warning' }
      : { text: 'Hoàn thành đúng hạn', className: 'deadline-ok' };
  }

  const hours = task.hours_remaining ?? 0;
  if (task.deadline_state === 'overdue') {
    const absH = Math.abs(hours);
    const label =
      absH >= 24
        ? `Quá hạn ${Math.floor(absH / 24)} ngày ${absH % 24 ? `${absH % 24}h` : ''}`.trim()
        : `Quá hạn ${Math.max(1, absH)} giờ`;
    return { text: label, className: 'deadline-overdue' };
  }

  if (task.deadline_state === 'due_soon') {
    return {
      text: hours <= 1 ? 'Sắp hết hạn (< 1 giờ)' : `Sắp đến hạn (còn ${hours} giờ)`,
      className: 'deadline-soon',
    };
  }

  const days = Math.floor(hours / 24);
  return {
    text: days >= 1 ? `Còn ${days} ngày` : `Còn ${hours} giờ`,
    className: 'deadline-normal',
  };
}

/**
 * Lấy 2 chữ cái viết tắt của Họ và Tên để làm biểu tượng đại diện (ví dụ: Nguyễn Văn Minh -> NM)
 */
export function getInitials(fullName = '') {
  const parts = String(fullName).trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'CB';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

/**
 * Định dạng dung lượng tệp đính kèm (KB / MB)
 */
export function formatFileSize(bytes) {
  if (!bytes || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}
