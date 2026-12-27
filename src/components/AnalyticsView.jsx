// ============================================================================
// MÀN HÌNH THỐNG KÊ HỌP GIAO BAN & ĐÁNH GIÁ CÁN BỘ (src/components/AnalyticsView.jsx)
// Tự động tổng hợp khối lượng công việc, số việc đúng hạn / trễ hạn / đang quá hạn
// và tỷ lệ chấp hành kỷ luật thời hạn của từng cán bộ phục vụ họp giao ban & xếp loại.
// ============================================================================

import { useEffect, useState } from 'react';
import {
  Download,
  Award,
  AlertTriangle,
  CheckCircle2,
  ClipboardList,
  Clock,
  ExternalLink,
} from 'lucide-react';
import { apiRequest } from '../utils/api.js';
import { getInitials } from '../utils/formatters.js';

export default function AnalyticsView({
  users,
  settings,
  onInspectStaffTasks,
  onShowToast,
}) {
  const [period, setPeriod] = useState('all');
  const [assignerId, setAssignerId] = useState('all');
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);

  const leaders = users.filter((u) =>
    ['department_head', 'deputy_head'].includes(u.role)
  );

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const res = await apiRequest(
          `/api/analytics?period=${encodeURIComponent(
            period
          )}&assigner_id=${encodeURIComponent(assignerId)}`
        );
        if (active) setData(res);
      } catch (err) {
        if (active) onShowToast(err.message);
      } finally {
        if (active) setLoading(false);
      }
    }
    load();
    return () => {
      active = false;
    };
  }, [period, assignerId, onShowToast]);

  // Xuất bảng thống kê ra tệp CSV chuẩn tiếng Việt (có BOM UTF-8 mở trực tiếp bằng Excel không lỗi dấu)
  function handleExportExcelCsv() {
    if (!data?.staff_stats) return;
    const headers = [
      'STT',
      'Họ và tên',
      'Chức vụ',
      'Việc chủ trì',
      'Việc phối hợp',
      'Đang thực hiện',
      'Chờ duyệt',
      'Xong đúng hạn',
      'Xong trễ hạn',
      'Đang quá hạn',
      'Đánh giá Hoàn thành tốt',
      'Tỷ lệ đúng hạn (%)',
    ];

    const rows = data.staff_stats.map((s, idx) => [
      idx + 1,
      `"${s.full_name}"`,
      `"${s.title}"`,
      s.lead_total,
      s.collab_total,
      s.active_count,
      s.pending_review_count,
      s.completed_on_time,
      s.completed_late,
      s.overdue_count,
      s.excellent_count,
      `${s.on_time_rate}%`,
    ]);

    const csvContent =
      '\uFEFF' + [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `Thong_ke_cong_viec_${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
    onShowToast('Đã tải tệp bảng tổng hợp (mở trực tiếp bằng Microsoft Excel).');
  }

  const ov = data?.overview || {
    total: 0,
    completed: 0,
    completed_on_time: 0,
    completed_late: 0,
    pending_review: 0,
    overdue: 0,
    due_soon: 0,
    on_time_rate: 100,
  };
  const staffStats = data?.staff_stats || [];

  function getRateClass(rate) {
    if (rate >= 80) return 'rate-high';
    if (rate >= 60) return 'rate-mid';
    return 'rate-low';
  }

  return (
    <div>
      {/* Thanh điều khiển kỳ báo cáo giao ban & Xuất tệp */}
      <div className="section-header-bar">
        <div>
          <strong style={{ fontSize: '15.5px' }}>
            Báo cáo tổng hợp tiến độ &amp; Đánh giá cán bộ —{' '}
            {settings?.department_name || 'Phòng chuyên môn'}
          </strong>
          <div style={{ fontSize: '13px', color: 'var(--text-muted)' }}>
            Số liệu tự động đối chiếu giữa thời điểm trình duyệt thực tế và hạn hoàn thành được giao.
          </div>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px', alignItems: 'center' }}>
          <select
            id="analytics-period-select"
            className="filter-select"
            value={period}
            onChange={(e) => setPeriod(e.target.value)}
          >
            <option value="all">Kỳ thống kê: Toàn bộ dữ liệu</option>
            <option value="week">7 ngày gần nhất (Giao ban tuần)</option>
            <option value="month">30 ngày gần nhất (Báo cáo tháng)</option>
            <option value="quarter">90 ngày gần nhất (Báo cáo quý)</option>
          </select>

          <select
            id="analytics-assigner-select"
            className="filter-select"
            value={assignerId}
            onChange={(e) => setAssignerId(e.target.value)}
          >
            <option value="all">Nguồn giao: Toàn bộ Lãnh đạo phòng</option>
            {leaders.map((l) => (
              <option key={l.id} value={l.id}>
                Do {l.title} {l.full_name} giao
              </option>
            ))}
          </select>

          <button
            id="export-csv-btn"
            type="button"
            className="btn btn-secondary"
            onClick={handleExportExcelCsv}
          >
            <Download size={15} />
            Xuất bảng Excel (.CSV)
          </button>
        </div>
      </div>

      {/* 5 Thẻ tổng hợp kết quả chung của cả phòng */}
      <div className="kpi-strip">
        <div className="kpi-card" style={{ cursor: 'default' }}>
          <div className="kpi-top">
            <span>Tổng số đầu việc</span>
            <ClipboardList size={16} />
          </div>
          <div className="kpi-value">{ov.total}</div>
          <div className="kpi-foot">Trong kỳ báo cáo đã chọn</div>
        </div>

        <div className="kpi-card" style={{ cursor: 'default' }}>
          <div className="kpi-top">
            <span>Hoàn thành đúng hạn</span>
            <CheckCircle2 size={16} color="var(--success)" />
          </div>
          <div className="kpi-value success">{ov.completed_on_time}</div>
          <div className="kpi-foot">
            Trên tổng số {ov.completed} việc đã nghiệm thu ({ov.completed_late} việc trễ)
          </div>
        </div>

        <div className="kpi-card" style={{ cursor: 'default' }}>
          <div className="kpi-top">
            <span>Đang quá hạn chưa xong</span>
            <AlertTriangle size={16} color="var(--danger)" />
          </div>
          <div className="kpi-value danger">{ov.overdue}</div>
          <div className="kpi-foot">Cần nhắc nhở tại cuộc họp giao ban</div>
        </div>

        <div className="kpi-card" style={{ cursor: 'default' }}>
          <div className="kpi-top">
            <span>Sắp đến hạn / Chờ duyệt</span>
            <Clock size={16} color="var(--warning)" />
          </div>
          <div className="kpi-value warning">
            {ov.due_soon} / {ov.pending_review}
          </div>
          <div className="kpi-foot">
            {ov.due_soon} việc hạn 48h · {ov.pending_review} việc chờ duyệt
          </div>
        </div>

        <div className="kpi-card" style={{ cursor: 'default' }}>
          <div className="kpi-top">
            <span>Tỷ lệ đúng hạn toàn phòng</span>
            <Award size={16} color="var(--primary)" />
          </div>
          <div className="kpi-value">{ov.on_time_rate}%</div>
          <div className="kpi-foot">Chỉ số kỷ luật tiến độ chung</div>
        </div>
      </div>

      {/* Bảng thống kê chi tiết từng cán bộ thực hiện */}
      <div className="panel-card">
        <div
          style={{
            padding: '15px 20px',
            borderBottom: '1px solid var(--border-light)',
            background: 'var(--bg-subtle)',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: '8px',
          }}
        >
          <strong>Bảng theo dõi khối lượng &amp; chất lượng thực hiện theo từng cán bộ</strong>
          <span style={{ fontSize: '12.5px', color: 'var(--text-muted)' }}>
            Nhấp vào tên cán bộ để lọc xem ngay các đầu việc do cán bộ đó chủ trì
          </span>
        </div>

        <div className="table-responsive">
          {loading ? (
            <div style={{ padding: '36px', textAlign: 'center', color: 'var(--text-muted)' }}>
              Đang tổng hợp số liệu thống kê...
            </div>
          ) : (
            <table className="data-table">
              <thead>
                <tr>
                  <th>Cán bộ thực hiện</th>
                  <th>Chủ trì</th>
                  <th>Phối hợp</th>
                  <th>Đang làm</th>
                  <th>Chờ duyệt</th>
                  <th>Xong đúng hạn</th>
                  <th>Xong trễ hạn</th>
                  <th>Đang quá hạn</th>
                  <th>Hoàn thành tốt</th>
                  <th>Tỷ lệ đúng hạn</th>
                  <th>Chi tiết</th>
                </tr>
              </thead>
              <tbody>
                {staffStats.map((s) => (
                  <tr
                    key={s.id}
                    className="clickable-row"
                    onClick={() => onInspectStaffTasks(s.id)}
                  >
                    <td>
                      <div className="person-chip">
                        <span
                          className="avatar-circle"
                          style={{ backgroundColor: s.avatar_color }}
                        >
                          {getInitials(s.full_name)}
                        </span>
                        <div>
                          <div className="person-chip-name">{s.full_name}</div>
                          <div className="person-chip-sub">{s.title}</div>
                        </div>
                      </div>
                    </td>
                    <td style={{ fontWeight: 700, fontFamily: 'var(--font-mono)' }}>
                      {s.lead_total}
                    </td>
                    <td style={{ fontFamily: 'var(--font-mono)', color: 'var(--text-secondary)' }}>
                      {s.collab_total}
                    </td>
                    <td style={{ fontFamily: 'var(--font-mono)' }}>{s.active_count}</td>
                    <td style={{ fontFamily: 'var(--font-mono)', color: 'var(--review)', fontWeight: 600 }}>
                      {s.pending_review_count}
                    </td>
                    <td style={{ fontFamily: 'var(--font-mono)', color: 'var(--success)', fontWeight: 700 }}>
                      {s.completed_on_time}
                    </td>
                    <td style={{ fontFamily: 'var(--font-mono)', color: 'var(--revision)' }}>
                      {s.completed_late}
                    </td>
                    <td>
                      {s.overdue_count > 0 ? (
                        <span className="deadline-pill deadline-overdue">
                          {s.overdue_count} việc trễ
                        </span>
                      ) : (
                        <span style={{ color: 'var(--text-muted)', fontSize: '12.5px' }}>0</span>
                      )}
                    </td>
                    <td style={{ fontFamily: 'var(--font-mono)', fontWeight: 600 }}>
                      {s.excellent_count > 0 ? `${s.excellent_count} việc` : '—'}
                    </td>
                    <td>
                      <span className={`rate-pill ${getRateClass(s.on_time_rate)}`}>
                        {s.on_time_rate}%
                      </span>
                    </td>
                    <td>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={(e) => {
                          e.stopPropagation();
                          onInspectStaffTasks(s.id);
                        }}
                      >
                        <ExternalLink size={13} />
                        Xem việc
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
}
