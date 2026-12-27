// ============================================================================
// MÀN HÌNH QUẢN LÝ NHÂN SỰ, ĐƠN VỊ & QUẢN TRỊ HỆ THỐNG (src/components/PersonnelView.jsx)
// - Danh bạ Lãnh đạo & Chuyên viên cùng mảng chuyên môn phụ trách
// - Đổi tên Phòng/Cơ quan, thêm mới hoặc cập nhật tài khoản cán bộ
// - Tải gói cài đặt đóng gói (.ZIP), Sao lưu dữ liệu (.DB) & Làm sạch dữ liệu mẫu
// ============================================================================

import { useState, useEffect } from 'react';
import {
  UserPlus,
  Edit3,
  Building2,
  Check,
  X,
  PackageCheck,
  Download,
  DatabaseBackup,
  Trash2,
  Wifi,
} from 'lucide-react';
import { apiRequest, getStoredToken } from '../utils/api.js';
import { getInitials, ROLE_LABELS, formatFileSize } from '../utils/formatters.js';

const AVATAR_PALETTE = [
  '#163a66',
  '#1e6091',
  '#2a6f68',
  '#2d5a88',
  '#8c4a27',
  '#3b6e52',
  '#6b4c7a',
  '#7c2d12',
];

export default function PersonnelView({
  currentUser,
  users,
  settings,
  onRefreshUsers,
  onSettingsUpdated,
  onShowToast,
}) {
  const isHead = currentUser.role === 'department_head';

  // Trạng thái chỉnh sửa tên Phòng / Đơn vị
  const [deptName, setDeptName] = useState(settings?.department_name || '');
  const [agencyName, setAgencyName] = useState(settings?.agency_name || '');
  const [savingSettings, setSavingSettings] = useState(false);

  // Thông tin hệ thống (gói cài đặt .ZIP & địa chỉ mạng LAN)
  const [sysInfo, setSysInfo] = useState(null);
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);
  const [clearingTasks, setClearingTasks] = useState(false);

  // Trạng thái hộp thoại thêm/sửa cán bộ
  const [modalOpen, setModalOpen] = useState(false);
  const [editingUser, setEditingUser] = useState(null);
  const [formError, setFormError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const [formData, setFormData] = useState({
    username: '',
    password: '',
    full_name: '',
    role: 'staff',
    title: 'Chuyên viên',
    specialty: '',
    avatar_color: '#1e6091',
    is_active: 1,
  });

  useEffect(() => {
    let active = true;
    async function fetchSysInfo() {
      try {
        const info = await apiRequest('/api/system-info');
        if (active) setSysInfo(info);
      } catch {
        // Bỏ qua nếu không lấy được thông tin mạng
      }
    }
    fetchSysInfo();
    return () => {
      active = false;
    };
  }, []);

  function openCreateModal() {
    setEditingUser(null);
    setFormError('');
    setFormData({
      username: '',
      password: '',
      full_name: '',
      role: 'staff',
      title: 'Chuyên viên',
      specialty: '',
      avatar_color: AVATAR_PALETTE[users.length % AVATAR_PALETTE.length],
      is_active: 1,
    });
    setModalOpen(true);
  }

  function openEditModal(u) {
    setEditingUser(u);
    setFormError('');
    setFormData({
      username: u.username,
      password: '',
      full_name: u.full_name,
      role: u.role,
      title: u.title,
      specialty: u.specialty || '',
      avatar_color: u.avatar_color || '#1e6091',
      is_active: u.is_active ?? 1,
    });
    setModalOpen(true);
  }

  async function handleSaveSettings(e) {
    e.preventDefault();
    setSavingSettings(true);
    try {
      const res = await apiRequest('/api/settings', {
        method: 'PUT',
        body: { department_name: deptName, agency_name: agencyName },
      });
      onSettingsUpdated(res.settings);
      onShowToast('Đã lưu thông tin tên Phòng / Đơn vị.');
    } catch (err) {
      onShowToast(err.message);
    } finally {
      setSavingSettings(false);
    }
  }

  async function handleDownloadBackupDb() {
    try {
      const token = getStoredToken();
      const resp = await fetch('/api/backup-db', {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!resp.ok) {
        throw new Error('Không thể tải bản sao lưu cơ sở dữ liệu.');
      }
      const blob = await resp.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `Sao_luu_Quan_Ly_Cong_Viec_${new Date()
        .toISOString()
        .slice(0, 10)}.db`;
      a.click();
      URL.revokeObjectURL(url);
      onShowToast('Đã tải tệp sao lưu cơ sở dữ liệu về máy tính.');
    } catch (err) {
      onShowToast(err.message);
    }
  }

  async function handleClearAllSampleTasks() {
    setClearingTasks(true);
    try {
      const res = await apiRequest('/api/settings/clear-tasks', {
        method: 'POST',
      });
      setConfirmClearOpen(false);
      onShowToast(res.message);
      onRefreshUsers();
    } catch (err) {
      onShowToast(err.message);
    } finally {
      setClearingTasks(false);
    }
  }

  async function handleSaveUser(e) {
    e.preventDefault();
    setFormError('');
    setSubmitting(true);
    try {
      if (editingUser) {
        await apiRequest(`/api/users/${editingUser.id}`, {
          method: 'PUT',
          body: {
            full_name: formData.full_name,
            role: formData.role,
            title: formData.title,
            specialty: formData.specialty,
            avatar_color: formData.avatar_color,
            is_active: formData.is_active,
            reset_password: formData.password || undefined,
          },
        });
        onShowToast(`Đã cập nhật thông tin đ/c ${formData.full_name}.`);
      } else {
        await apiRequest('/api/users', {
          method: 'POST',
          body: formData,
        });
        onShowToast(`Đã thêm tài khoản đ/c ${formData.full_name}.`);
      }
      setModalOpen(false);
      onRefreshUsers();
    } catch (err) {
      setFormError(err.message);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div>
      {/* Khung Quản trị đóng gói, Sao lưu & Chuyển sang dùng chính thức (chỉ Trưởng phòng) */}
      {isHead && (
        <div className="panel-card" style={{ padding: '18px 22px', marginBottom: '18px' }}>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: '12px',
            }}
          >
            <div>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px',
                  fontWeight: 700,
                  marginBottom: '4px',
                }}
              >
                <PackageCheck size={18} color="var(--primary)" />
                <span>Bộ cài đặt đóng gói, Sao lưu dữ liệu &amp; Vận hành chính thức</span>
              </div>
              <div style={{ fontSize: '13px', color: 'var(--text-secondary)' }}>
                Tải trọn bộ ứng dụng về cài trên máy tính cơ quan, sao lưu dữ liệu định kỳ hoặc xóa các đầu việc mẫu khi bắt đầu giao việc thật.
              </div>
              {sysInfo?.lan_urls?.length > 0 && (
                <div
                  style={{
                    marginTop: '8px',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px',
                    fontSize: '12.5px',
                    padding: '4px 10px',
                    borderRadius: '6px',
                    background: 'var(--bg-subtle)',
                    border: '1px solid var(--border-light)',
                  }}
                >
                  <Wifi size={14} color="var(--success)" />
                  <span>
                    Địa chỉ mạng nội bộ (LAN) khi chạy tại phòng:{' '}
                    <strong style={{ fontFamily: 'var(--font-mono)' }}>
                      {sysInfo.lan_urls[0]}
                    </strong>
                  </span>
                </div>
              )}
            </div>

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
              {sysInfo?.package_ready && (
                <a
                  id="download-package-btn"
                  href="/api/package-download"
                  download="Quan_Ly_Cong_Viec_Phong_v1.0.zip"
                  className="btn btn-primary"
                  style={{ textDecoration: 'none' }}
                >
                  <Download size={15} />
                  Tải bộ cài đặt (.ZIP · {formatFileSize(sysInfo.package_size)})
                </a>
              )}

              <button
                id="backup-database-btn"
                type="button"
                className="btn btn-secondary"
                onClick={handleDownloadBackupDb}
              >
                <DatabaseBackup size={15} />
                Sao lưu dữ liệu (.DB)
              </button>

              <button
                id="clear-sample-tasks-btn"
                type="button"
                className="btn btn-danger-ghost"
                onClick={() => setConfirmClearOpen(true)}
              >
                <Trash2 size={15} />
                Xóa công việc mẫu
              </button>
            </div>
          </div>

          {confirmClearOpen && (
            <div
              style={{
                marginTop: '14px',
                padding: '12px 14px',
                borderRadius: '8px',
                background: 'var(--danger-bg)',
                border: '1px solid var(--danger-border)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
                gap: '10px',
              }}
            >
              <span style={{ fontSize: '13px', color: 'var(--danger)', fontWeight: 600 }}>
                Xác nhận xóa toàn bộ các đầu việc mẫu hiện tại (giữ nguyên tên Phòng và danh sách tài khoản cán bộ) để bắt đầu dùng chính thức từ mã CV-001?
              </span>
              <div style={{ display: 'flex', gap: '8px' }}>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => setConfirmClearOpen(false)}
                >
                  Hủy
                </button>
                <button
                  id="confirm-clear-tasks-btn"
                  type="button"
                  className="btn btn-primary btn-sm"
                  style={{ background: 'var(--danger)' }}
                  disabled={clearingTasks}
                  onClick={handleClearAllSampleTasks}
                >
                  {clearingTasks ? 'Đang làm sạch...' : 'Đồng ý xóa việc mẫu'}
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Khung tùy chỉnh tên Phòng / Cơ quan (chỉ hiển thị cho Trưởng phòng) */}
      {isHead && (
        <div className="panel-card" style={{ padding: '18px 22px', marginBottom: '22px' }}>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
              fontWeight: 700,
              marginBottom: '12px',
            }}
          >
            <Building2 size={18} color="var(--primary)" />
            <span>Thông tin hiển thị của Phòng / Đơn vị</span>
          </div>
          <form
            onSubmit={handleSaveSettings}
            className="form-row-3"
            style={{ alignItems: 'end' }}
          >
            <div>
              <label className="form-label" htmlFor="setting-dept-name">
                Tên Phòng chuyên môn
              </label>
              <input
                id="setting-dept-name"
                type="text"
                className="form-control"
                value={deptName}
                onChange={(e) => setDeptName(e.target.value)}
                required
              />
            </div>
            <div>
              <label className="form-label" htmlFor="setting-agency-name">
                Tên Cơ quan / Tiêu đề phụ
              </label>
              <input
                id="setting-agency-name"
                type="text"
                className="form-control"
                value={agencyName}
                onChange={(e) => setAgencyName(e.target.value)}
                required
              />
            </div>
            <div>
              <button
                id="save-dept-settings-btn"
                type="submit"
                className="btn btn-secondary"
                disabled={savingSettings}
              >
                <Check size={16} />
                {savingSettings ? 'Đang lưu...' : 'Lưu tên đơn vị'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Danh sách nhân sự trong phòng */}
      <div className="section-header-bar">
        <div>
          <strong style={{ fontSize: '15.5px' }}>
            Danh sách Lãnh đạo &amp; Cán bộ trong phòng ({users.length} nhân sự)
          </strong>
          <div style={{ fontSize: '13px', color: 'var(--text-muted)' }}>
            Phân công rõ chức vụ và mảng chuyên môn để giao đúng người, đúng việc.
          </div>
        </div>

        {isHead && (
          <button
            id="add-personnel-btn"
            type="button"
            className="btn btn-primary"
            onClick={openCreateModal}
          >
            <UserPlus size={16} />
            Thêm cán bộ / lãnh đạo
          </button>
        )}
      </div>

      <div className="personnel-grid">
        {users.map((u) => (
          <div
            key={u.id}
            className="personnel-card"
            style={{ opacity: u.is_active === 0 ? 0.6 : 1 }}
          >
            <div>
              <div className="personnel-top">
                <div
                  className="avatar-circle"
                  style={{
                    backgroundColor: u.avatar_color,
                    width: '42px',
                    height: '42px',
                    fontSize: '14px',
                  }}
                >
                  {getInitials(u.full_name)}
                </div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontWeight: 700, fontSize: '15px' }}>{u.full_name}</div>
                  <div style={{ fontSize: '12.5px', color: 'var(--text-muted)' }}>
                    {u.title} ·{' '}
                    <span style={{ fontFamily: 'var(--font-mono)' }}>@{u.username}</span>
                  </div>
                  <div
                    style={{
                      marginTop: '6px',
                      display: 'flex',
                      gap: '6px',
                      flexWrap: 'wrap',
                    }}
                  >
                    <span
                      className={`badge ${
                        u.role === 'department_head'
                          ? 'badge-review'
                          : u.role === 'deputy_head'
                          ? 'badge-info'
                          : 'badge-neutral'
                      }`}
                    >
                      {ROLE_LABELS[u.role]}
                    </span>
                    {u.is_active === 0 && (
                      <span className="badge badge-muted">Đã ngừng kích hoạt</span>
                    )}
                  </div>
                </div>

                {isHead && (
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => openEditModal(u)}
                    title="Chỉnh sửa nhân sự"
                  >
                    <Edit3 size={14} />
                    Sửa
                  </button>
                )}
              </div>

              <div className="personnel-specialty" style={{ marginTop: '12px' }}>
                <div
                  style={{
                    fontSize: '11px',
                    fontWeight: 700,
                    textTransform: 'uppercase',
                    color: 'var(--text-muted)',
                    marginBottom: '3px',
                  }}
                >
                  Mảng công tác phụ trách
                </div>
                {u.specialty || 'Chưa cập nhật mô tả mảng chuyên môn.'}
              </div>
            </div>
          </div>
        ))}
      </div>

      {/* Hộp thoại Thêm / Chỉnh sửa nhân sự */}
      {modalOpen && (
        <div className="modal-backdrop" onClick={() => setModalOpen(false)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h2>
                {editingUser
                  ? `Cập nhật nhân sự: ${editingUser.full_name}`
                  : 'Thêm Lãnh đạo / Cán bộ mới vào phòng'}
              </h2>
              <button
                type="button"
                className="icon-close-btn"
                onClick={() => setModalOpen(false)}
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleSaveUser}>
              <div className="modal-body">
                {formError && <div className="error-banner">{formError}</div>}

                <div className="form-row-2">
                  <div className="form-group">
                    <label className="form-label">Họ và tên đầy đủ *</label>
                    <input
                      type="text"
                      className="form-control"
                      placeholder="Ví dụ: Nguyễn Minh Quân"
                      value={formData.full_name}
                      onChange={(e) =>
                        setFormData({ ...formData, full_name: e.target.value })
                      }
                      required
                    />
                  </div>

                  <div className="form-group">
                    <label className="form-label">Vai trò phân quyền *</label>
                    <select
                      className="form-control"
                      value={formData.role}
                      onChange={(e) => {
                        const nextRole = e.target.value;
                        setFormData({
                          ...formData,
                          role: nextRole,
                          title: ROLE_LABELS[nextRole],
                        });
                      }}
                    >
                      <option value="staff">Chuyên viên / Cán bộ thực hiện</option>
                      <option value="deputy_head">Phó Trưởng phòng</option>
                      <option value="department_head">Trưởng phòng</option>
                    </select>
                  </div>
                </div>

                <div className="form-row-2">
                  <div className="form-group">
                    <label className="form-label">Chức danh hiển thị *</label>
                    <input
                      type="text"
                      className="form-control"
                      placeholder="Chuyên viên chính, Chuyên viên..."
                      value={formData.title}
                      onChange={(e) =>
                        setFormData({ ...formData, title: e.target.value })
                      }
                      required
                    />
                  </div>

                  <div className="form-group">
                    <label className="form-label">Tên đăng nhập *</label>
                    <input
                      type="text"
                      className="form-control"
                      placeholder="Ví dụ: canbo5 (viết liền không dấu)"
                      value={formData.username}
                      disabled={Boolean(editingUser)}
                      onChange={(e) =>
                        setFormData({ ...formData, username: e.target.value })
                      }
                      required
                    />
                  </div>
                </div>

                <div className="form-group">
                  <label className="form-label">
                    {editingUser
                      ? 'Đặt lại mật khẩu mới (để trống nếu giữ nguyên)'
                      : 'Mật khẩu đăng nhập ban đầu *'}
                  </label>
                  <input
                    type="password"
                    className="form-control"
                    placeholder="Tối thiểu 6 ký tự (ví dụ: 123456)"
                    value={formData.password}
                    onChange={(e) =>
                      setFormData({ ...formData, password: e.target.value })
                    }
                    required={!editingUser}
                  />
                </div>

                <div className="form-group">
                  <label className="form-label">Mảng chuyên môn phụ trách</label>
                  <textarea
                    className="form-control"
                    rows={2}
                    placeholder="Ví dụ: Tham mưu tổng hợp, theo dõi văn bản đến, công tác lưu trữ..."
                    value={formData.specialty}
                    onChange={(e) =>
                      setFormData({ ...formData, specialty: e.target.value })
                    }
                  />
                </div>

                {editingUser && editingUser.id !== currentUser.id && (
                  <div className="form-group">
                    <label className="form-label">Trạng thái công tác</label>
                    <select
                      className="form-control"
                      value={formData.is_active}
                      onChange={(e) =>
                        setFormData({ ...formData, is_active: Number(e.target.value) })
                      }
                    >
                      <option value={1}>Đang công tác (Hoạt động bình thường)</option>
                      <option value={0}>Chuyển công tác / Tạm khóa đăng nhập</option>
                    </select>
                  </div>
                )}
              </div>

              <div className="modal-footer">
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => setModalOpen(false)}
                >
                  Hủy bỏ
                </button>
                <button type="submit" className="btn btn-primary" disabled={submitting}>
                  {submitting
                    ? 'Đang lưu...'
                    : editingUser
                    ? 'Lưu cập nhật'
                    : 'Tạo tài khoản cán bộ'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
