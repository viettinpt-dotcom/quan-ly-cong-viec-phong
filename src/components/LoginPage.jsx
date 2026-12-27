// ============================================================================
// MÀN HÌNH ĐĂNG NHẬP HỆ THỐNG (src/components/LoginPage.jsx)
// Hỗ trợ cả đăng nhập tài khoản/mật khẩu thực tế lẫn khay "Chọn nhanh vai trò"
// để Lãnh đạo dễ dàng trải nghiệm góc nhìn của Trưởng phòng, Phó phòng, Cán bộ.
// ============================================================================

import { useState } from 'react';
import {
  Briefcase,
  CheckCircle2,
  ClipboardCheck,
  BarChart3,
  LogIn,
} from 'lucide-react';
import { apiRequest } from '../utils/api.js';
import { getInitials } from '../utils/formatters.js';

export default function LoginPage({ publicInfo, onLoginSuccess }) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const departmentName =
    publicInfo?.settings?.department_name || 'Phòng Tổng hợp - Nghiệp vụ';
  const agencyName =
    publicInfo?.settings?.agency_name || 'Hệ thống Quản lý & Điều hành Công việc';
  const demoAccounts = publicInfo?.demoAccounts || [];

  async function performLogin(targetUser, targetPass) {
    setError('');
    setLoading(true);
    try {
      const data = await apiRequest('/api/auth/login', {
        method: 'POST',
        body: { username: targetUser, password: targetPass },
      });
      onLoginSuccess(data);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  function handleFormSubmit(e) {
    e.preventDefault();
    performLogin(username, password);
  }

  return (
    <div className="login-shell">
      {/* Cột trái: Giới thiệu nghiệp vụ & Chọn nhanh tài khoản dùng thử */}
      <section className="login-showcase">
        <div>
          <div className="brand-mark">
            <div className="brand-emblem">
              <Briefcase size={22} />
            </div>
            <div>
              <div className="brand-agency">{agencyName}</div>
              <div className="brand-dept">{departmentName}</div>
            </div>
          </div>

          <div className="login-hero-box">
            <h1>Điều hành công việc cấp phòng rõ đầu mối, sát tiến độ</h1>
            <p>
              Nền tảng tập trung giúp Lãnh đạo phòng giao việc gắn nguồn văn bản,
              theo dõi cảnh báo hạn xử lý và phê duyệt kết quả của cán bộ trên một
              không gian thống nhất.
            </p>

            <div className="pillar-list">
              <div className="pillar-item">
                <ClipboardCheck size={19} className="pillar-icon" />
                <div>
                  <div className="pillar-title">
                    Phân công rõ Chủ trì &amp; Phối hợp
                  </div>
                  <div className="pillar-desc">
                    Gắn số hiệu văn bản đến, mức độ khẩn (Thường, Khẩn, Hỏa tốc)
                    và tự động cảnh báo việc sắp đến hạn hoặc quá hạn.
                  </div>
                </div>
              </div>

              <div className="pillar-item">
                <CheckCircle2 size={19} className="pillar-icon" />
                <div>
                  <div className="pillar-title">
                    Báo cáo tiến độ, đính kèm tệp &amp; duyệt trực tuyến
                  </div>
                  <div className="pillar-desc">
                    Cán bộ cập nhật % thực hiện, tải tệp/link dự thảo trình duyệt;
                    Lãnh đạo nghiệm thu hoặc góp ý yêu cầu bổ sung ngay trong việc.
                  </div>
                </div>
              </div>

              <div className="pillar-item">
                <BarChart3 size={19} className="pillar-icon" />
                <div>
                  <div className="pillar-title">
                    Tổng hợp số liệu họp giao ban &amp; đánh giá cán bộ
                  </div>
                  <div className="pillar-desc">
                    Tự động thống kê số việc đúng hạn, trễ hạn và tỷ lệ hoàn thành
                    của từng chuyên viên theo tuần, tháng, quý.
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Khay đăng nhập nhanh 1 chạm để kiểm thử các vai trò */}
        {demoAccounts.length > 0 && (
          <div className="demo-switcher-card">
            <div className="demo-switcher-header">
              <span className="demo-switcher-title">
                Đăng nhập nhanh để trải nghiệm từng vai trò
              </span>
              <span className="demo-switcher-hint">Mật khẩu mẫu: 123456</span>
            </div>
            <div className="demo-accounts-grid">
              {demoAccounts.map((acc) => (
                <button
                  key={acc.id}
                  id={`demo-login-${acc.username}`}
                  type="button"
                  className="demo-account-btn"
                  disabled={loading}
                  onClick={() => performLogin(acc.username, '123456')}
                >
                  <span
                    className="avatar-circle sm"
                    style={{ backgroundColor: acc.avatar_color }}
                  >
                    {getInitials(acc.full_name)}
                  </span>
                  <span className="demo-acc-info">
                    <div className="demo-acc-name">{acc.full_name}</div>
                    <div className="demo-acc-role">
                      {acc.title} · @{acc.username}
                    </div>
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* Cột phải: Biểu mẫu đăng nhập chính thức */}
      <section className="login-form-pane">
        <div className="login-form-card">
          <h2>Đăng nhập hệ thống</h2>
          <p className="login-subtitle">
            Nhập tài khoản cán bộ được cấp hoặc chọn nhanh vai trò ở khung bên trái.
          </p>

          {error && <div className="error-banner">{error}</div>}

          <form onSubmit={handleFormSubmit}>
            <div className="form-group">
              <label className="form-label" htmlFor="login-username">
                Tên đăng nhập
              </label>
              <input
                id="login-username"
                type="text"
                className="form-control"
                placeholder="Ví dụ: truongphong, phophong1, canbo1..."
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                autoComplete="username"
                required
              />
            </div>

            <div className="form-group">
              <label className="form-label" htmlFor="login-password">
                Mật khẩu
              </label>
              <input
                id="login-password"
                type="password"
                className="form-control"
                placeholder="Nhập mật khẩu (mặc định mẫu: 123456)"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete="current-password"
                required
              />
            </div>

            <button
              id="login-submit-btn"
              type="submit"
              className="btn btn-primary"
              style={{ width: '100%', marginTop: '6px', padding: '11px' }}
              disabled={loading}
            >
              <LogIn size={17} />
              {loading ? 'Đang xác thực...' : 'Đăng nhập vào phòng làm việc'}
            </button>
          </form>
        </div>
      </section>
    </div>
  );
}
