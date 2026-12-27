// ============================================================================
// TỆP ĐIỀU PHỐI TRUNG TÂM CỦA ỨNG DỤNG (src/App.jsx)
// Quản lý trạng thái đăng nhập, thanh điều hướng thông minh, bộ chuyển đổi
// nhanh vai trò dùng thử, danh sách công việc, ngăn xử lý và thống kê giao ban.
// ============================================================================

import { useEffect, useState, useCallback, useMemo } from 'react';
import {
  Briefcase,
  LayoutList,
  ClipboardCheck,
  AlertTriangle,
  BarChart3,
  Users,
  Plus,
  LogOut,
  Menu,
  CheckCircle2,
  Download,
} from 'lucide-react';
import { apiRequest, getStoredToken, setStoredToken } from './utils/api.js';
import { getInitials } from './utils/formatters.js';
import LoginPage from './components/LoginPage.jsx';
import TaskBoardView from './components/TaskBoardView.jsx';
import TaskFormModal from './components/TaskFormModal.jsx';
import TaskDetailDrawer from './components/TaskDetailDrawer.jsx';
import AnalyticsView from './components/AnalyticsView.jsx';
import PersonnelView from './components/PersonnelView.jsx';

const DEFAULT_FILTERS = {
  quickCard: 'all',
  search: '',
  scope: 'all',
  status: 'all',
  priority: 'all',
  assigneeId: 'all',
};

export default function App() {
  const [publicInfo, setPublicInfo] = useState(null);
  const [currentUser, setCurrentUser] = useState(null);
  const [settings, setSettings] = useState({});
  const [bootstrapping, setBootstrapping] = useState(true);

  // Dữ liệu nghiệp vụ
  const [tasks, setTasks] = useState([]);
  const [users, setUsers] = useState([]);

  // Điều hướng màn hình: 'board' | 'analytics' | 'personnel'
  const [activeTab, setActiveTab] = useState('board');
  const [filters, setFilters] = useState(DEFAULT_FILTERS);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Hộp thoại Giao việc / Sửa việc & Ngăn chi tiết đầu việc
  const [taskModalOpen, setTaskModalOpen] = useState(false);
  const [editingTask, setEditingTask] = useState(null);
  const [selectedTaskId, setSelectedTaskId] = useState(null);

  // Thông báo nhanh góc dưới màn hình (Toast)
  const [toastMessage, setToastMessage] = useState('');

  const showToast = useCallback((msg) => {
    setToastMessage(msg);
  }, []);

  useEffect(() => {
    if (!toastMessage) return undefined;
    const timer = setTimeout(() => setToastMessage(''), 3600);
    return () => clearTimeout(timer);
  }, [toastMessage]);

  // Nạp danh sách tài khoản mẫu & tên đơn vị công khai
  const loadPublicInfo = useCallback(async () => {
    try {
      const info = await apiRequest('/api/public-info');
      setPublicInfo(info);
      if (info.settings) setSettings(info.settings);
    } catch {
      // Bỏ qua nếu đang khởi động
    }
  }, []);

  // Nạp danh sách công việc & nhân sự sau khi đã đăng nhập
  const loadWorkspaceData = useCallback(async (roleHint) => {
    try {
      const allFlag = roleHint === 'department_head' ? '?all=1' : '';
      const [tasksRes, usersRes] = await Promise.all([
        apiRequest('/api/tasks'),
        apiRequest(`/api/users${allFlag}`),
      ]);
      setTasks(tasksRes.tasks || []);
      setUsers(usersRes.users || []);
    } catch (err) {
      showToast(err.message);
    }
  }, [showToast]);

  // Kiểm tra phiên đăng nhập đã lưu trong trình duyệt khi vừa mở trang
  useEffect(() => {
    async function bootstrap() {
      await loadPublicInfo();
      const token = getStoredToken();
      if (!token) {
        setBootstrapping(false);
        return;
      }
      try {
        const me = await apiRequest('/api/auth/me');
        setCurrentUser(me.user);
        setSettings(me.settings || {});
        await loadWorkspaceData(me.user.role);
      } catch {
        setStoredToken(null);
      } finally {
        setBootstrapping(false);
      }
    }
    bootstrap();
  }, [loadPublicInfo, loadWorkspaceData]);

  function handleLoginSuccess(loginData) {
    setStoredToken(loginData.token);
    setCurrentUser(loginData.user);
    if (loginData.settings) setSettings(loginData.settings);
    setFilters(DEFAULT_FILTERS);
    setActiveTab('board');
    setSelectedTaskId(null);
    loadWorkspaceData(loginData.user.role);
    showToast(`Xin chào ${loginData.user.title} ${loginData.user.full_name}!`);
  }

  function handleLogout() {
    setStoredToken(null);
    setCurrentUser(null);
    setTasks([]);
    setSelectedTaskId(null);
    loadPublicInfo();
  }

  // Chuyển nhanh góc nhìn giữa các tài khoản mẫu ngay trên thanh công cụ để dễ kiểm thử
  async function handleQuickRoleSwitch(targetUsername) {
    if (!targetUsername || targetUsername === currentUser?.username) return;
    try {
      const data = await apiRequest('/api/auth/login', {
        method: 'POST',
        body: { username: targetUsername, password: '123456' },
      });
      handleLoginSuccess(data);
    } catch (err) {
      showToast(err.message);
    }
  }

  // Các con số báo hiệu trên thanh menu bên trái
  const navBadges = useMemo(() => {
    const active = tasks.filter((t) => t.status !== 'cancelled');
    return {
      all: active.length,
      review: active.filter((t) => t.status === 'pending_review').length,
      urgentAlerts: active.filter(
        (t) =>
          t.deadline_state === 'overdue' ||
          t.deadline_state === 'due_soon' ||
          t.status === 'revision_requested'
      ).length,
    };
  }, [tasks]);

  if (bootstrapping) {
    return (
      <div
        style={{
          minHeight: '100vh',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          color: 'var(--text-secondary)',
          fontWeight: 500,
        }}
      >
        Đang khởi động không gian điều hành công việc...
      </div>
    );
  }

  if (!currentUser) {
    return (
      <>
        <LoginPage
          publicInfo={publicInfo}
          onLoginSuccess={handleLoginSuccess}
        />
        {toastMessage && (
          <div className="toast-banner">
            <CheckCircle2 size={16} color="#34d399" />
            <span>{toastMessage}</span>
          </div>
        )}
      </>
    );
  }

  const isLeader = ['department_head', 'deputy_head'].includes(currentUser.role);
  const departmentName = settings?.department_name || 'Phòng Tổng hợp - Nghiệp vụ';
  const agencyName = settings?.agency_name || 'Hệ thống Quản lý & Điều hành Công việc';

  const pageHeading =
    activeTab === 'analytics'
      ? 'Thống kê họp giao ban & Đánh giá cán bộ'
      : activeTab === 'personnel'
      ? 'Quản lý nhân sự & Thông tin đơn vị'
      : isLeader
      ? 'Bảng điều hành & Theo dõi công việc phòng'
      : 'Danh sách công việc được giao của tôi';

  return (
    <div className="app-layout">
      {/* Lớp nền mờ khi mở menu trên điện thoại */}
      {mobileMenuOpen && (
        <div
          className="mobile-sidebar-backdrop"
          onClick={() => setMobileMenuOpen(false)}
        />
      )}

      {/* Thanh điều hướng bên trái (Sidebar) */}
      <aside className={`sidebar ${mobileMenuOpen ? 'mobile-open' : ''}`}>
        <div className="sidebar-brand">
          <div className="brand-emblem">
            <Briefcase size={20} />
          </div>
          <div className="sidebar-brand-text">
            <div className="sidebar-agency">{agencyName}</div>
            <div className="sidebar-dept">{departmentName}</div>
          </div>
        </div>

        <nav className="sidebar-nav">
          <div className="nav-section-label">Điều hành công việc</div>

          <button
            id="nav-all-tasks"
            type="button"
            className={`nav-btn ${
              activeTab === 'board' && filters.quickCard === 'all' ? 'active' : ''
            }`}
            onClick={() => {
              setActiveTab('board');
              setFilters(DEFAULT_FILTERS);
              setMobileMenuOpen(false);
            }}
          >
            <span className="nav-btn-left">
              <LayoutList size={17} />
              <span>Toàn bộ công việc</span>
            </span>
            <span className="nav-count">{navBadges.all}</span>
          </button>

          <button
            id="nav-pending-review"
            type="button"
            className={`nav-btn ${
              activeTab === 'board' && filters.quickCard === 'pending_review'
                ? 'active'
                : ''
            }`}
            onClick={() => {
              setActiveTab('board');
              setFilters({ ...DEFAULT_FILTERS, quickCard: 'pending_review' });
              setMobileMenuOpen(false);
            }}
          >
            <span className="nav-btn-left">
              <ClipboardCheck size={17} />
              <span>{isLeader ? 'Chờ Lãnh đạo duyệt' : 'Đang trình chờ duyệt'}</span>
            </span>
            {navBadges.review > 0 && (
              <span className="nav-count review">{navBadges.review}</span>
            )}
          </button>

          <button
            id="nav-overdue-alerts"
            type="button"
            className={`nav-btn ${
              activeTab === 'board' &&
              ['overdue', 'attention_staff'].includes(filters.quickCard)
                ? 'active'
                : ''
            }`}
            onClick={() => {
              setActiveTab('board');
              setFilters({
                ...DEFAULT_FILTERS,
                quickCard: isLeader ? 'overdue' : 'attention_staff',
              });
              setMobileMenuOpen(false);
            }}
          >
            <span className="nav-btn-left">
              <AlertTriangle size={17} />
              <span>{isLeader ? 'Việc quá hạn cần đôn đốc' : 'Cần sửa / Quá hạn'}</span>
            </span>
            {navBadges.urgentAlerts > 0 && (
              <span className="nav-count alert">{navBadges.urgentAlerts}</span>
            )}
          </button>

          <div className="nav-section-label" style={{ marginTop: '10px' }}>
            Tổng hợp &amp; Tổ chức
          </div>

          <button
            id="nav-analytics"
            type="button"
            className={`nav-btn ${activeTab === 'analytics' ? 'active' : ''}`}
            onClick={() => {
              setActiveTab('analytics');
              setMobileMenuOpen(false);
            }}
          >
            <span className="nav-btn-left">
              <BarChart3 size={17} />
              <span>Thống kê họp giao ban</span>
            </span>
          </button>

          <button
            id="nav-personnel"
            type="button"
            className={`nav-btn ${activeTab === 'personnel' ? 'active' : ''}`}
            onClick={() => {
              setActiveTab('personnel');
              setMobileMenuOpen(false);
            }}
          >
            <span className="nav-btn-left">
              <Users size={17} />
              <span>Nhân sự &amp; Đơn vị</span>
            </span>
            <span className="nav-count">{users.filter((u) => u.is_active !== 0).length}</span>
          </button>
        </nav>

        {/* Thông tin người đang đăng nhập */}
        <div className="sidebar-user-box">
          <div className="sidebar-user-row">
            <div
              className="avatar-circle"
              style={{ backgroundColor: currentUser.avatar_color || '#1e6091' }}
            >
              {getInitials(currentUser.full_name)}
            </div>
            <div className="sidebar-user-meta">
              <div className="sidebar-user-name">{currentUser.full_name}</div>
              <div className="sidebar-user-role">{currentUser.title}</div>
            </div>
          </div>
          <button
            id="logout-btn"
            type="button"
            className="sidebar-logout-btn"
            onClick={handleLogout}
          >
            <LogOut size={14} />
            Đăng xuất tài khoản
          </button>
        </div>
      </aside>

      {/* Vùng làm việc chính bên phải */}
      <div className="workspace-area">
        <header className="topbar">
          <div className="topbar-left">
            <button
              type="button"
              className="mobile-menu-btn"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Mở trình đơn"
            >
              <Menu size={20} />
            </button>
            <div className="topbar-title-group">
              <h1>{pageHeading}</h1>
              <div className="topbar-subtitle">
                {departmentName} · Xin chào {currentUser.title}{' '}
                <strong>{currentUser.full_name}</strong>
              </div>
            </div>
          </div>

          <div className="topbar-actions">
            {/* Bộ chuyển nhanh góc nhìn dùng thử giữa Trưởng phòng, Phó phòng và Chuyên viên */}
            {publicInfo?.demoAccounts?.length > 0 && (
              <select
                id="quick-role-switcher"
                className="role-switch-select"
                value={currentUser.username}
                onChange={(e) => handleQuickRoleSwitch(e.target.value)}
                title="Chuyển nhanh vai trò để kiểm thử luồng giao việc và báo cáo"
              >
                {publicInfo.demoAccounts.map((acc) => (
                  <option key={acc.id} value={acc.username}>
                    Góc nhìn: {acc.title} — {acc.full_name}
                  </option>
                ))}
              </select>
            )}

            {currentUser.role === 'department_head' && publicInfo?.package_ready && (
              <a
                id="topbar-download-zip-btn"
                href="/api/package-download"
                download="Quan_Ly_Cong_Viec_Phong_v1.0.zip"
                className="btn btn-secondary"
                style={{ textDecoration: 'none' }}
                title="Tải trọn bộ gói ứng dụng đóng gói (.ZIP) về máy tính của bạn"
              >
                <Download size={16} />
                Tải gói (.ZIP)
              </a>
            )}

            {isLeader && (
              <button
                id="create-task-btn"
                type="button"
                className="btn btn-primary"
                onClick={() => {
                  setEditingTask(null);
                  setTaskModalOpen(true);
                }}
              >
                <Plus size={17} />
                Giao việc mới
              </button>
            )}
          </div>
        </header>

        <main className="main-content">
          {activeTab === 'board' && (
            <TaskBoardView
              currentUser={currentUser}
              tasks={tasks}
              users={users}
              filters={filters}
              onChangeFilters={setFilters}
              onSelectTask={(id) => setSelectedTaskId(id)}
            />
          )}

          {activeTab === 'analytics' && (
            <AnalyticsView
              users={users}
              settings={settings}
              onShowToast={showToast}
              onInspectStaffTasks={(staffId) => {
                setActiveTab('board');
                setFilters({
                  ...DEFAULT_FILTERS,
                  assigneeId: String(staffId),
                });
              }}
            />
          )}

          {activeTab === 'personnel' && (
            <PersonnelView
              currentUser={currentUser}
              users={users}
              settings={settings}
              onShowToast={showToast}
              onSettingsUpdated={(nextSettings) => {
                setSettings(nextSettings);
                loadPublicInfo();
              }}
              onRefreshUsers={() => {
                loadWorkspaceData(currentUser.role);
                loadPublicInfo();
              }}
            />
          )}
        </main>
      </div>

      {/* Hộp thoại Giao việc mới / Chỉnh sửa đầu việc */}
      {taskModalOpen && (
        <TaskFormModal
          currentUser={currentUser}
          users={users}
          editingTask={editingTask}
          onClose={() => {
            setTaskModalOpen(false);
            setEditingTask(null);
          }}
          onSaved={(saved) => {
            setTaskModalOpen(false);
            setEditingTask(null);
            loadWorkspaceData(currentUser.role);
            showToast(
              editingTask
                ? `Đã cập nhật đầu việc ${saved.code}.`
                : `Đã giao công việc mới ${saved.code} thành công!`
            );
          }}
        />
      )}

      {/* Ngăn trượt Xem chi tiết, Báo cáo tiến độ & Phê duyệt công việc */}
      {selectedTaskId && (
        <TaskDetailDrawer
          taskId={selectedTaskId}
          currentUser={currentUser}
          onClose={() => setSelectedTaskId(null)}
          onEditTask={(taskObj) => {
            setEditingTask(taskObj);
            setTaskModalOpen(true);
          }}
          onTaskUpdated={() => loadWorkspaceData(currentUser.role)}
          onShowToast={showToast}
        />
      )}

      {/* Thông báo nhanh góc phải dưới */}
      {toastMessage && (
        <div className="toast-banner">
          <CheckCircle2 size={16} color="#34d399" />
          <span>{toastMessage}</span>
        </div>
      )}
    </div>
  );
}
