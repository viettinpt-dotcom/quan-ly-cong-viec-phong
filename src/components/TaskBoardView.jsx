// ============================================================================
// BẢNG ĐIỀU HÀNH & DANH SÁCH CÔNG VIỆC TRUNG TÂM (src/components/TaskBoardView.jsx)
// Hiển thị 5 thẻ chỉ số ưu tiên theo vai trò (Chờ duyệt, Quá hạn, Sắp đến hạn...)
// cùng bộ lọc đa chiều và bảng danh sách đầu việc trực quan.
// ============================================================================

import { useMemo } from 'react';
import {
  Search,
  AlertTriangle,
  Clock,
  ClipboardCheck,
  CheckCircle2,
  Layers,
  Paperclip,
  MessageSquare,
  RotateCcw,
} from 'lucide-react';
import {
  STATUS_CONFIG,
  PRIORITY_CONFIG,
  SOURCE_LABELS,
  formatShortDate,
  getDeadlineBadge,
  getInitials,
} from '../utils/formatters.js';

export default function TaskBoardView({
  currentUser,
  tasks,
  users,
  filters,
  onChangeFilters,
  onSelectTask,
}) {
  const isLeader = ['department_head', 'deputy_head'].includes(currentUser.role);

  // Tính số liệu nhanh cho 5 thẻ điều hành ở đầu trang
  const quickCounts = useMemo(() => {
    const active = tasks.filter((t) => t.status !== 'cancelled');
    return {
      total: active.length,
      pendingReview: active.filter((t) => t.status === 'pending_review').length,
      overdue: active.filter((t) => t.deadline_state === 'overdue').length,
      dueSoon: active.filter((t) => t.deadline_state === 'due_soon').length,
      revision: active.filter((t) => t.status === 'revision_requested').length,
      myLeadActive: active.filter(
        (t) =>
          t.assignee_id === currentUser.id &&
          !['completed', 'pending_review'].includes(t.status)
      ).length,
      completed: active.filter((t) => t.status === 'completed').length,
    };
  }, [tasks, currentUser.id]);

  // Áp dụng các tiêu chí tìm kiếm & lọc trên danh sách đầu việc
  const filteredTasks = useMemo(() => {
    const q = (filters.search || '').trim().toLowerCase();

    return tasks.filter((t) => {
      // 1. Lọc theo thẻ nhanh (Quick Card Filter)
      if (filters.quickCard === 'pending_review' && t.status !== 'pending_review') {
        return false;
      }
      if (filters.quickCard === 'overdue' && t.deadline_state !== 'overdue') {
        return false;
      }
      if (filters.quickCard === 'due_soon' && t.deadline_state !== 'due_soon') {
        return false;
      }
      if (filters.quickCard === 'completed' && t.status !== 'completed') {
        return false;
      }
      if (
        filters.quickCard === 'my_lead_active' &&
        !(
          t.assignee_id === currentUser.id &&
          !['completed', 'pending_review', 'cancelled'].includes(t.status)
        )
      ) {
        return false;
      }
      if (
        filters.quickCard === 'attention_staff' &&
        !(t.status === 'revision_requested' || t.deadline_state === 'overdue')
      ) {
        return false;
      }

      // 2. Lọc theo phạm vi vai trò liên quan
      if (filters.scope === 'assigned_by_me' && t.assigner_id !== currentUser.id) {
        return false;
      }
      if (filters.scope === 'Wait_my_approval' && !t.permissions?.can_review) {
        return false;
      }
      if (filters.scope === 'my_lead' && t.assignee_id !== currentUser.id) {
        return false;
      }
      if (
        filters.scope === 'my_collab' &&
        !t.collaborators?.some((c) => c.id === currentUser.id)
      ) {
        return false;
      }

      // 3. Lọc theo Trạng thái
      if (filters.status !== 'all' && t.status !== filters.status) {
        return false;
      }

      // 4. Lọc theo Độ khẩn
      if (filters.priority !== 'all' && t.priority !== filters.priority) {
        return false;
      }

      // 5. Lọc theo Cán bộ chủ trì
      if (
        filters.assigneeId !== 'all' &&
        t.assignee_id !== Number(filters.assigneeId)
      ) {
        return false;
      }

      // 6. Tìm kiếm từ khóa theo mã CV, tên việc, số hiệu văn bản hoặc tên người chủ trì
      if (q) {
        const haystack = [
          t.code,
          t.title,
          t.document_ref,
          t.assignee?.full_name,
          t.assigner?.full_name,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }

      return true;
    });
  }, [tasks, filters, currentUser.id]);

  function setQuickCard(cardKey) {
    onChangeFilters({
      ...filters,
      quickCard: filters.quickCard === cardKey ? 'all' : cardKey,
    });
  }

  function resetAllFilters() {
    onChangeFilters({
      quickCard: 'all',
      search: '',
      scope: 'all',
      status: 'all',
      priority: 'all',
      assigneeId: 'all',
    });
  }

  const staffOptions = users.filter((u) => u.role !== 'department_head');

  return (
    <div>
      {/* 5 Thẻ chỉ số điều hành (Bấm vào để lọc nhanh) */}
      {isLeader ? (
        <div className="kpi-strip">
          <button
            type="button"
            className={`kpi-card ${filters.quickCard === 'all' ? 'active-filter' : ''}`}
            onClick={() => setQuickCard('all')}
          >
            <div className="kpi-top">
              <span>Tổng đầu việc phòng</span>
              <Layers size={16} />
            </div>
            <div className="kpi-value">{quickCounts.total}</div>
            <div className="kpi-foot">Toàn bộ đầu việc đang quản lý</div>
          </button>

          <button
            type="button"
            className={`kpi-card ${
              filters.quickCard === 'pending_review' ? 'active-filter' : ''
            }`}
            onClick={() => setQuickCard('pending_review')}
          >
            <div className="kpi-top">
              <span>Chờ Lãnh đạo duyệt</span>
              <ClipboardCheck size={16} color="var(--review)" />
            </div>
            <div className="kpi-value review">{quickCounts.pendingReview}</div>
            <div className="kpi-foot">Cán bộ đã nộp sản phẩm trình duyệt</div>
          </button>

          <button
            type="button"
            className={`kpi-card ${
              filters.quickCard === 'overdue' ? 'active-filter' : ''
            }`}
            onClick={() => setQuickCard('overdue')}
          >
            <div className="kpi-top">
              <span>Đang quá hạn</span>
              <AlertTriangle size={16} color="var(--danger)" />
            </div>
            <div className="kpi-value danger">{quickCounts.overdue}</div>
            <div className="kpi-foot">Cần ưu tiên kiểm tra, đôn đốc ngay</div>
          </button>

          <button
            type="button"
            className={`kpi-card ${
              filters.quickCard === 'due_soon' ? 'active-filter' : ''
            }`}
            onClick={() => setQuickCard('due_soon')}
          >
            <div className="kpi-top">
              <span>Sắp đến hạn (48h)</span>
              <Clock size={16} color="var(--warning)" />
            </div>
            <div className="kpi-value warning">{quickCounts.dueSoon}</div>
            <div className="kpi-foot">Hạn hoàn thành trong 2 ngày tới</div>
          </button>

          <button
            type="button"
            className={`kpi-card ${
              filters.quickCard === 'completed' ? 'active-filter' : ''
            }`}
            onClick={() => setQuickCard('completed')}
          >
            <div className="kpi-top">
              <span>Đã hoàn thành</span>
              <CheckCircle2 size={16} color="var(--success)" />
            </div>
            <div className="kpi-value success">{quickCounts.completed}</div>
            <div className="kpi-foot">Đã được Lãnh đạo nghiệm thu</div>
          </button>
        </div>
      ) : (
        <div className="kpi-strip">
          <button
            type="button"
            className={`kpi-card ${filters.quickCard === 'all' ? 'active-filter' : ''}`}
            onClick={() => setQuickCard('all')}
          >
            <div className="kpi-top">
              <span>Tổng việc liên quan</span>
              <Layers size={16} />
            </div>
            <div className="kpi-value">{quickCounts.total}</div>
            <div className="kpi-foot">Việc tôi chủ trì &amp; phối hợp</div>
          </button>

          <button
            type="button"
            className={`kpi-card ${
              filters.quickCard === 'my_lead_active' ? 'active-filter' : ''
            }`}
            onClick={() => setQuickCard('my_lead_active')}
          >
            <div className="kpi-top">
              <span>Tôi chủ trì cần xử lý</span>
              <Clock size={16} color="var(--primary)" />
            </div>
            <div className="kpi-value">{quickCounts.myLeadActive}</div>
            <div className="kpi-foot">Đang thực hiện hoặc mới giao</div>
          </button>

          <button
            type="button"
            className={`kpi-card ${
              filters.quickCard === 'attention_staff' ? 'active-filter' : ''
            }`}
            onClick={() => setQuickCard('attention_staff')}
          >
            <div className="kpi-top">
              <span>Cần sửa / Quá hạn</span>
              <AlertTriangle size={16} color="var(--danger)" />
            </div>
            <div className="kpi-value danger">
              {quickCounts.revision + quickCounts.overdue}
            </div>
            <div className="kpi-foot">Có ý kiến Lãnh đạo hoặc trễ hạn</div>
          </button>

          <button
            type="button"
            className={`kpi-card ${
              filters.quickCard === 'pending_review' ? 'active-filter' : ''
            }`}
            onClick={() => setQuickCard('pending_review')}
          >
            <div className="kpi-top">
              <span>Đang trình chờ duyệt</span>
              <ClipboardCheck size={16} color="var(--review)" />
            </div>
            <div className="kpi-value review">{quickCounts.pendingReview}</div>
            <div className="kpi-foot">Chờ Lãnh đạo xem xét kết quả</div>
          </button>

          <button
            type="button"
            className={`kpi-card ${
              filters.quickCard === 'completed' ? 'active-filter' : ''
            }`}
            onClick={() => setQuickCard('completed')}
          >
            <div className="kpi-top">
              <span>Đã hoàn thành</span>
              <CheckCircle2 size={16} color="var(--success)" />
            </div>
            <div className="kpi-value success">{quickCounts.completed}</div>
            <div className="kpi-foot">Đã nghiệm thu kết quả</div>
          </button>
        </div>
      )}

      {/* Bảng danh sách & Thanh lọc công việc */}
      <div className="panel-card">
        <div className="filter-toolbar">
          <div className="search-box">
            <Search size={16} className="search-box-icon" />
            <input
              id="task-search-input"
              type="text"
              placeholder="Tìm mã việc, nội dung, số ký hiệu văn bản, tên cán bộ..."
              value={filters.search}
              onChange={(e) =>
                onChangeFilters({ ...filters, search: e.target.value })
              }
            />
          </div>

          <select
            id="filter-scope-select"
            className="filter-select"
            value={filters.scope}
            onChange={(e) =>
              onChangeFilters({ ...filters, scope: e.target.value })
            }
          >
            <option value="all">Phạm vi: Tất cả</option>
            {isLeader && (
              <option value="Wait_my_approval">Việc đang chờ tôi duyệt</option>
            )}
            {isLeader && (
              <option value="assigned_by_me">Việc trực tiếp tôi giao</option>
            )}
            <option value="my_lead">Việc tôi chủ trì</option>
            <option value="my_collab">Việc tôi phối hợp</option>
          </select>

          <select
            id="filter-status-select"
            className="filter-select"
            value={filters.status}
            onChange={(e) =>
              onChangeFilters({ ...filters, status: e.target.value })
            }
          >
            <option value="all">Trạng thái: Tất cả</option>
            <option value="assigned">Mới giao</option>
            <option value="in_progress">Đang thực hiện</option>
            <option value="pending_review">Chờ Lãnh đạo duyệt</option>
            <option value="revision_requested">Yêu cầu bổ sung</option>
            <option value="completed">Đã hoàn thành</option>
            <option value="cancelled">Tạm dừng / Hủy</option>
          </select>

          <select
            id="filter-priority-select"
            className="filter-select"
            value={filters.priority}
            onChange={(e) =>
              onChangeFilters({ ...filters, priority: e.target.value })
            }
          >
            <option value="all">Độ khẩn: Tất cả</option>
            <option value="critical">Hỏa tốc</option>
            <option value="urgent">Khẩn</option>
            <option value="normal">Thường</option>
          </select>

          {isLeader && (
            <select
              id="filter-assignee-select"
              className="filter-select"
              value={filters.assigneeId}
              onChange={(e) =>
                onChangeFilters({ ...filters, assigneeId: e.target.value })
              }
            >
              <option value="all">Cán bộ chủ trì: Tất cả</option>
              {staffOptions.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.full_name} ({u.title})
                </option>
              ))}
            </select>
          )}

          {(filters.quickCard !== 'all' ||
            filters.search ||
            filters.scope !== 'all' ||
            filters.status !== 'all' ||
            filters.priority !== 'all' ||
            filters.assigneeId !== 'all') && (
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={resetAllFilters}
            >
              <RotateCcw size={13} />
              Xóa lọc
            </button>
          )}
        </div>

        <div className="table-responsive">
          {filteredTasks.length === 0 ? (
            <div className="empty-state">
              <ClipboardCheck size={34} />
              <h3>Không có công việc nào khớp với bộ lọc hiện tại</h3>
              <div>
                Bạn có thể bấm &ldquo;Xóa lọc&rdquo; để xem lại toàn bộ danh sách đầu việc.
              </div>
            </div>
          ) : (
            <table className="data-table">
              <thead>
                <tr>
                  <th>Đầu việc &amp; Nguồn văn bản</th>
                  <th>Lãnh đạo giao</th>
                  <th>Chủ trì &amp; Phối hợp</th>
                  <th>Tiến độ</th>
                  <th>Hạn xử lý</th>
                  <th>Trạng thái</th>
                </tr>
              </thead>
              <tbody>
                {filteredTasks.map((t) => {
                  const dl = getDeadlineBadge(t);
                  const isOverdueRow = t.deadline_state === 'overdue';

                  return (
                    <tr
                      key={t.id}
                      id={`task-row-${t.code}`}
                      className={`clickable-row ${isOverdueRow ? 'row-overdue' : ''}`}
                      onClick={() => onSelectTask(t.id)}
                    >
                      <td className="task-title-cell">
                        <div
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: '7px',
                            marginBottom: '5px',
                            flexWrap: 'wrap',
                          }}
                        >
                          <span className="task-code-chip">{t.code}</span>
                          <span
                            className={`priority-tag ${
                              PRIORITY_CONFIG[t.priority]?.badgeClass
                            }`}
                          >
                            {PRIORITY_CONFIG[t.priority]?.label}
                          </span>
                          {t.document_ref && (
                            <span
                              style={{
                                fontSize: '11.5px',
                                fontWeight: 600,
                                color: 'var(--text-secondary)',
                              }}
                            >
                              {t.document_ref}
                            </span>
                          )}
                        </div>
                        <div className="task-title-line">{t.title}</div>
                        <div className="task-meta-line">
                          <span>{SOURCE_LABELS[t.source_type]}</span>
                          {t.attachments_count > 0 && (
                            <span
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '3px',
                              }}
                            >
                              <Paperclip size={12} /> {t.attachments_count} tài liệu
                            </span>
                          )}
                          {t.comments_count > 0 && (
                            <span
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '3px',
                              }}
                            >
                              <MessageSquare size={12} /> {t.comments_count} ý kiến
                            </span>
                          )}
                        </div>
                      </td>

                      <td>
                        <div className="person-chip">
                          <span
                            className="avatar-circle sm"
                            style={{
                              backgroundColor: t.assigner?.avatar_color || '#163a66',
                            }}
                          >
                            {getInitials(t.assigner?.full_name)}
                          </span>
                          <div>
                            <div className="person-chip-name">
                              {t.assigner?.full_name}
                            </div>
                            <div className="person-chip-sub">
                              {t.assigner?.title}
                            </div>
                          </div>
                        </div>
                      </td>

                      <td>
                        <div className="person-chip">
                          <span
                            className="avatar-circle sm"
                            style={{
                              backgroundColor: t.assignee?.avatar_color || '#1e6091',
                            }}
                          >
                            {getInitials(t.assignee?.full_name)}
                          </span>
                          <div>
                            <div className="person-chip-name">
                              {t.assignee?.full_name}
                            </div>
                            <div className="person-chip-sub">
                              Chủ trì
                              {t.collaborators?.length > 0
                                ? ` · +${t.collaborators.length} phối hợp`
                                : ''}
                            </div>
                          </div>
                        </div>
                      </td>

                      <td className="progress-cell">
                        <div className="progress-label-row">
                          <span>{t.progress}%</span>
                        </div>
                        <div className="progress-bar-track">
                          <div
                            className={`progress-bar-fill ${
                              t.status === 'completed'
                                ? 'done'
                                : isOverdueRow
                                ? 'overdue'
                                : ''
                            }`}
                            style={{ width: `${t.progress}%` }}
                          />
                        </div>
                      </td>

                      <td>
                        <div
                          style={{
                            fontWeight: 600,
                            fontSize: '13px',
                            marginBottom: '4px',
                          }}
                        >
                          {formatShortDate(t.due_date)}
                        </div>
                        <span className={`deadline-pill ${dl.className}`}>
                          {dl.text}
                        </span>
                      </td>

                      <td>
                        <span
                          className={`badge ${
                            STATUS_CONFIG[t.status]?.badgeClass || 'badge-neutral'
                          }`}
                        >
                          {STATUS_CONFIG[t.status]?.label}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
}
