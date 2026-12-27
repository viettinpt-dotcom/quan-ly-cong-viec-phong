// ============================================================================
// NGĂN CHI TIẾT & XỬ LÝ ĐẦU VIỆC (src/components/TaskDetailDrawer.jsx)
// Nơi diễn ra toàn bộ tương tác nghiệp vụ trên 1 công việc:
// - Cán bộ: Tiếp nhận, kéo thanh cập nhật % tiến độ, tải tệp/link kết quả, Trình duyệt
// - Lãnh đạo: Đôn đốc, Phê duyệt (kèm đánh giá chất lượng) hoặc Trả lại yêu cầu sửa
// - Cả hai: Trao đổi ý kiến chỉ đạo / báo cáo vướng mắc theo thời gian thực
// ============================================================================

import { useEffect, useState, useCallback } from 'react';
import {
  X,
  Edit3,
  BellRing,
  CheckCircle2,
  RotateCcw,
  Upload,
  Link2,
  FileText,
  ExternalLink,
  Trash2,
  Send,
  Play,
  Award,
} from 'lucide-react';
import { apiRequest } from '../utils/api.js';
import {
  STATUS_CONFIG,
  PRIORITY_CONFIG,
  SOURCE_LABELS,
  RATING_LABELS,
  ROLE_LABELS,
  formatDateTime,
  getDeadlineBadge,
  getInitials,
  formatFileSize,
} from '../utils/formatters.js';
import FileDropzone from './FileDropzone.jsx';

export default function TaskDetailDrawer({
  taskId,
  currentUser,
  onClose,
  onEditTask,
  onTaskUpdated,
  onShowToast,
}) {
  const [detail, setDetail] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busyAction, setBusyAction] = useState(false);

  // Trạng thái cập nhật tiến độ
  const [progressValue, setProgressValue] = useState(0);
  const [progressNote, setProgressNote] = useState('');

  // Trạng thái nộp kết quả trình Lãnh đạo duyệt
  const [showSubmitBox, setShowSubmitBox] = useState(false);
  const [resultSummary, setResultSummary] = useState('');
  const [submitFiles, setSubmitFiles] = useState([]);
  const [submitLinkTitle, setSubmitLinkTitle] = useState('');
  const [submitLinkUrl, setSubmitLinkUrl] = useState('');

  // Trạng thái Lãnh đạo phê duyệt / yêu cầu sửa
  const [rating, setRating] = useState('excellent');
  const [reviewNote, setReviewNote] = useState('');

  // Trạng thái thêm tệp / link rời
  const [showAttachForm, setShowAttachForm] = useState(false);
  const [attachMode, setAttachMode] = useState('file');
  const [extraFiles, setExtraFiles] = useState([]);
  const [extraLinkTitle, setExtraLinkTitle] = useState('');
  const [extraLinkUrl, setExtraLinkUrl] = useState('');

  // Trạng thái bình luận trao đổi
  const [commentText, setCommentText] = useState('');

  const loadDetail = useCallback(async () => {
    try {
      const data = await apiRequest(`/api/tasks/${taskId}`);
      setDetail(data);
      setProgressValue(data.task.progress ?? 0);
      setResultSummary(data.task.result_summary || '');
    } catch (err) {
      onShowToast(err.message);
    } finally {
      setLoading(false);
    }
  }, [taskId, onShowToast]);

  useEffect(() => {
    loadDetail();
  }, [loadDetail]);

  if (!taskId) return null;

  const task = detail?.task;
  const attachments = detail?.attachments || [];
  const activities = detail?.activities || [];

  // 1. Cán bộ bấm Tiếp nhận việc
  async function handleAcceptTask() {
    setBusyAction(true);
    try {
      const res = await apiRequest(`/api/tasks/${taskId}/accept`, {
        method: 'POST',
      });
      onShowToast(res.message);
      await loadDetail();
      onTaskUpdated();
    } catch (err) {
      onShowToast(err.message);
    } finally {
      setBusyAction(false);
    }
  }

  // 2. Cập nhật % tiến độ
  async function handleSaveProgress(e) {
    e.preventDefault();
    setBusyAction(true);
    try {
      const res = await apiRequest(`/api/tasks/${taskId}/progress`, {
        method: 'POST',
        body: { progress: progressValue, note: progressNote },
      });
      setProgressNote('');
      onShowToast(res.message);
      await loadDetail();
      onTaskUpdated();
    } catch (err) {
      onShowToast(err.message);
    } finally {
      setBusyAction(false);
    }
  }

  // 3. Cán bộ nộp kết quả & Trình Lãnh đạo duyệt
  async function handleSubmitForReview(e) {
    e.preventDefault();
    setBusyAction(true);
    try {
      // Nếu có kéo thả / chọn các tệp sản phẩm từ máy tính thì tải lên trước
      if (submitFiles.length > 0) {
        const fd = new FormData();
        for (const f of submitFiles) {
          fd.append('files', f);
        }
        fd.append('category', 'result');
        await apiRequest(`/api/tasks/${taskId}/attachments`, {
          method: 'POST',
          body: fd,
        });
      }

      const res = await apiRequest(`/api/tasks/${taskId}/submit`, {
        method: 'POST',
        body: {
          result_summary: resultSummary,
          link_title: submitLinkTitle,
          link_url: submitLinkUrl,
        },
      });
      setShowSubmitBox(false);
      setSubmitFiles([]);
      setSubmitLinkTitle('');
      setSubmitLinkUrl('');
      onShowToast(res.message);
      await loadDetail();
      onTaskUpdated();
    } catch (err) {
      onShowToast(err.message);
    } finally {
      setBusyAction(false);
    }
  }

  // 4. Lãnh đạo Phê duyệt hoặc Trả lại yêu cầu sửa
  async function handleLeaderReview(decision) {
    if (decision === 'revision' && !reviewNote.trim()) {
      onShowToast('Vui lòng nhập rõ ý kiến cần bổ sung / chỉnh sửa ở ô nhận xét trước khi trả lại.');
      return;
    }
    setBusyAction(true);
    try {
      const res = await apiRequest(`/api/tasks/${taskId}/review`, {
        method: 'POST',
        body: {
          decision,
          rating,
          review_note: reviewNote,
        },
      });
      setReviewNote('');
      onShowToast(res.message);
      await loadDetail();
      onTaskUpdated();
    } catch (err) {
      onShowToast(err.message);
    } finally {
      setBusyAction(false);
    }
  }

  // 5. Lãnh đạo bấm Đôn đốc nhanh
  async function handleSendReminder() {
    setBusyAction(true);
    try {
      const res = await apiRequest(`/api/tasks/${taskId}/remind`, {
        method: 'POST',
      });
      onShowToast(res.message);
      await loadDetail();
      onTaskUpdated();
    } catch (err) {
      onShowToast(err.message);
    } finally {
      setBusyAction(false);
    }
  }

  // 6. Tải thêm tệp (kéo thả nhiều tệp) hoặc đường dẫn tài liệu
  async function handleAddAttachment(e) {
    e.preventDefault();
    setBusyAction(true);
    try {
      if (attachMode === 'file') {
        if (extraFiles.length === 0) {
          onShowToast('Vui lòng kéo thả hoặc chọn ít nhất 1 tệp văn bản.');
          setBusyAction(false);
          return;
        }
        const fd = new FormData();
        for (const f of extraFiles) {
          fd.append('files', f);
        }
        await apiRequest(`/api/tasks/${taskId}/attachments`, {
          method: 'POST',
          body: fd,
        });
      } else {
        await apiRequest(`/api/tasks/${taskId}/attachments`, {
          method: 'POST',
          body: { title: extraLinkTitle, url: extraLinkUrl },
        });
      }
      setExtraFiles([]);
      setExtraLinkTitle('');
      setExtraLinkUrl('');
      setShowAttachForm(false);
      onShowToast('Đã đính kèm tài liệu thành công.');
      await loadDetail();
      onTaskUpdated();
    } catch (err) {
      onShowToast(err.message);
    } finally {
      setBusyAction(false);
    }
  }

  async function handleDeleteAttachment(attId) {
    try {
      await apiRequest(`/api/tasks/${taskId}/attachments/${attId}`, {
        method: 'DELETE',
      });
      onShowToast('Đã xóa tài liệu đính kèm.');
      await loadDetail();
      onTaskUpdated();
    } catch (err) {
      onShowToast(err.message);
    }
  }

  // 7. Gửi ý kiến chỉ đạo / trao đổi
  async function handlePostComment(e) {
    e.preventDefault();
    if (!commentText.trim()) return;
    setBusyAction(true);
    try {
      await apiRequest(`/api/tasks/${taskId}/comments`, {
        method: 'POST',
        body: { content: commentText },
      });
      setCommentText('');
      await loadDetail();
      onTaskUpdated();
    } catch (err) {
      onShowToast(err.message);
    } finally {
      setBusyAction(false);
    }
  }

  return (
    <div className="overlay-backdrop" onClick={onClose}>
      <aside className="detail-drawer" onClick={(e) => e.stopPropagation()}>
        {loading || !task ? (
          <div style={{ padding: '40px', textAlign: 'center', color: 'var(--text-muted)' }}>
            Đang tải chi tiết công việc...
          </div>
        ) : (
          <>
            {/* Phần đầu ngăn chi tiết */}
            <div className="drawer-header">
              <div style={{ flex: 1, minWidth: 0 }}>
                <div className="drawer-header-badges">
                  <span className="task-code-chip">{task.code}</span>
                  <span
                    className={`priority-tag ${
                      PRIORITY_CONFIG[task.priority]?.badgeClass || 'priority-normal'
                    }`}
                  >
                    {PRIORITY_CONFIG[task.priority]?.label}
                  </span>
                  <span
                    className={`badge ${
                      STATUS_CONFIG[task.status]?.badgeClass || 'badge-neutral'
                    }`}
                  >
                    {STATUS_CONFIG[task.status]?.label}
                  </span>
                  <span className={`deadline-pill ${getDeadlineBadge(task).className}`}>
                    {getDeadlineBadge(task).text}
                  </span>
                </div>
                <h2 className="drawer-title">{task.title}</h2>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                {task.permissions?.can_remind && (
                  <button
                    id="drawer-remind-btn"
                    type="button"
                    className="btn btn-warning btn-sm"
                    disabled={busyAction}
                    onClick={handleSendReminder}
                    title="Gửi thông báo đôn đốc tiến độ vào luồng chỉ đạo"
                  >
                    <BellRing size={14} />
                    Đôn đốc
                  </button>
                )}
                {task.permissions?.can_edit && (
                  <button
                    id="drawer-edit-btn"
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => onEditTask(task)}
                  >
                    <Edit3 size={14} />
                    Sửa / Gia hạn
                  </button>
                )}
                <button
                  id="drawer-close-btn"
                  type="button"
                  className="icon-close-btn"
                  onClick={onClose}
                >
                  <X size={18} />
                </button>
              </div>
            </div>

            {/* Nội dung chi tiết cuộn dọc */}
            <div className="drawer-body">
              {/* Khung thông tin phân công */}
              <div className="info-grid">
                <div>
                  <div className="info-item-label">Lãnh đạo giao việc</div>
                  <div className="info-item-value">
                    <strong>{task.assigner?.full_name}</strong> ({task.assigner?.title})
                  </div>
                </div>
                <div>
                  <div className="info-item-label">Cán bộ chủ trì</div>
                  <div className="info-item-value">
                    <strong>{task.assignee?.full_name}</strong> ({task.assignee?.title})
                  </div>
                </div>
                <div>
                  <div className="info-item-label">Nguồn giao &amp; Số văn bản</div>
                  <div className="info-item-value">
                    {SOURCE_LABELS[task.source_type]}
                    {task.document_ref ? ` · ${task.document_ref}` : ''}
                  </div>
                </div>
                <div>
                  <div className="info-item-label">Hạn hoàn thành</div>
                  <div className="info-item-value">{formatDateTime(task.due_date)}</div>
                </div>
                <div style={{ gridColumn: '1 / -1' }}>
                  <div className="info-item-label">Cán bộ phối hợp thực hiện</div>
                  <div className="info-item-value">
                    {task.collaborators?.length > 0
                      ? task.collaborators.map((c) => `${c.full_name} (${c.title})`).join(', ')
                      : 'Không có cán bộ phối hợp'}
                  </div>
                </div>
              </div>

              {/* Nội dung chỉ đạo gốc */}
              {task.description && (
                <div>
                  <div className="info-item-label" style={{ marginBottom: '6px' }}>
                    Nội dung chỉ đạo &amp; Yêu cầu đầu ra
                  </div>
                  <div className="directive-box">{task.description}</div>
                </div>
              )}

              {/* Hộp cảnh báo khi Lãnh đạo yêu cầu bổ sung / làm lại */}
              {task.status === 'revision_requested' && task.review_note && (
                <div className="callout-revision">
                  <div style={{ fontWeight: 700, marginBottom: '4px' }}>
                    Ý kiến Lãnh đạo yêu cầu chỉnh sửa / bổ sung:
                  </div>
                  <div>{task.review_note}</div>
                </div>
              )}

              {/* Hộp hiển thị khi việc Đã hoàn thành */}
              {task.status === 'completed' && (
                <div className="callout-approved">
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: '8px',
                      marginBottom: '6px',
                      flexWrap: 'wrap',
                    }}
                  >
                    <strong style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                      <Award size={17} />
                      Đã nghiệm thu hoàn thành — Xếp loại:{' '}
                      {RATING_LABELS[task.rating] || 'Đạt yêu cầu'}
                    </strong>
                    <span style={{ fontSize: '12px' }}>
                      Duyệt lúc: {formatDateTime(task.completed_at)}
                    </span>
                  </div>
                  {task.result_summary && (
                    <div style={{ fontSize: '13.5px', color: 'var(--text-main)', marginBottom: '4px' }}>
                      <strong>Kết quả cán bộ báo cáo:</strong> {task.result_summary}
                    </div>
                  )}
                  {task.review_note && (
                    <div style={{ fontSize: '13.5px' }}>
                      <strong>Nhận xét của Lãnh đạo:</strong> {task.review_note}
                    </div>
                  )}
                </div>
              )}

              {/* Hộp Phê duyệt dành cho Lãnh đạo khi Cán bộ đã trình kết quả */}
              {task.status === 'pending_review' && (
                <div className="callout-pending">
                  <div
                    style={{
                      fontWeight: 700,
                      color: 'var(--review)',
                      marginBottom: '6px',
                    }}
                  >
                    Báo cáo kết quả trình duyệt của Cán bộ chủ trì (trình lúc{' '}
                    {formatDateTime(task.submitted_at)}):
                  </div>
                  <div
                    style={{
                      background: '#ffffff',
                      padding: '10px 12px',
                      borderRadius: '6px',
                      border: '1px solid var(--review-border)',
                      marginBottom: task.permissions?.can_review ? '14px' : 0,
                      whiteSpace: 'pre-wrap',
                    }}
                  >
                    {task.result_summary || 'Đã hoàn thành 100% và trình Lãnh đạo xem xét.'}
                  </div>

                  {task.permissions?.can_review && (
                    <div>
                      <div className="form-row-2" style={{ marginBottom: '10px' }}>
                        <div>
                          <label className="form-label" htmlFor="review-rating-select">
                            Đánh giá mức độ hoàn thành (khi duyệt)
                          </label>
                          <select
                            id="review-rating-select"
                            className="form-control"
                            value={rating}
                            onChange={(e) => setRating(e.target.value)}
                          >
                            <option value="excellent">Hoàn thành tốt</option>
                            <option value="good">Đạt yêu cầu</option>
                            <option value="needs_improvement">Cần rút kinh nghiệm</option>
                          </select>
                        </div>
                        <div>
                          <label className="form-label" htmlFor="review-note-input">
                            Ý kiến nhận xét / Yêu cầu chỉnh sửa
                          </label>
                          <input
                            id="review-note-input"
                            type="text"
                            className="form-control"
                            placeholder="Nhập nhận xét hoặc nội dung yêu cầu sửa..."
                            value={reviewNote}
                            onChange={(e) => setReviewNote(e.target.value)}
                          />
                        </div>
                      </div>

                      <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
                        <button
                          id="approve-task-btn"
                          type="button"
                          className="btn btn-success"
                          disabled={busyAction}
                          onClick={() => handleLeaderReview('approve')}
                        >
                          <CheckCircle2 size={16} />
                          Phê duyệt hoàn thành
                        </button>
                        <button
                          id="request-revision-btn"
                          type="button"
                          className="btn btn-warning"
                          disabled={busyAction}
                          onClick={() => handleLeaderReview('revision')}
                        >
                          <RotateCcw size={16} />
                          Trả lại yêu cầu bổ sung
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Khu vực thao tác Tiến độ & Trình duyệt dành cho Cán bộ thực hiện */}
              {(task.permissions?.can_accept ||
                task.permissions?.can_update_progress ||
                task.permissions?.can_submit) &&
                task.status !== 'pending_review' && (
                  <div className="action-box">
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '10px',
                        marginBottom: '12px',
                        flexWrap: 'wrap',
                      }}
                    >
                      <strong style={{ fontSize: '14px' }}>
                        Cập nhật tiến độ thực hiện &amp; Trình duyệt
                      </strong>

                      <div style={{ display: 'flex', gap: '8px' }}>
                        {task.permissions?.can_accept && (
                          <button
                            id="accept-task-btn"
                            type="button"
                            className="btn btn-primary btn-sm"
                            disabled={busyAction}
                            onClick={handleAcceptTask}
                          >
                            <Play size={14} />
                            Tiếp nhận công việc
                          </button>
                        )}
                        {task.permissions?.can_submit && !showSubmitBox && (
                          <button
                            id="open-submit-review-btn"
                            type="button"
                            className="btn btn-success btn-sm"
                            onClick={() => setShowSubmitBox(true)}
                          >
                            <CheckCircle2 size={14} />
                            Nộp kết quả &amp; Trình duyệt
                          </button>
                        )}
                      </div>
                    </div>

                    {task.permissions?.can_update_progress && !showSubmitBox && (
                      <form onSubmit={handleSaveProgress}>
                        <div className="range-row">
                          <span style={{ fontSize: '13px', color: 'var(--text-secondary)' }}>
                            Tiến độ:
                          </span>
                          <input
                            id="progress-slider"
                            type="range"
                            min={0}
                            max={100}
                            step={5}
                            value={progressValue}
                            onChange={(e) => setProgressValue(Number(e.target.value))}
                          />
                          <span className="range-value-badge">{progressValue}%</span>
                        </div>
                        <div style={{ display: 'flex', gap: '8px' }}>
                          <input
                            id="progress-note-input"
                            type="text"
                            className="form-control"
                            placeholder="Ghi báo cáo ngắn về tiến độ hoặc vướng mắc (tùy chọn)..."
                            value={progressNote}
                            onChange={(e) => setProgressNote(e.target.value)}
                          />
                          <button
                            id="save-progress-btn"
                            type="submit"
                            className="btn btn-secondary"
                            disabled={busyAction}
                          >
                            Lưu tiến độ
                          </button>
                        </div>
                      </form>
                    )}

                    {/* Khung nhập tóm tắt kết quả trình duyệt */}
                    {showSubmitBox && (
                      <form
                        onSubmit={handleSubmitForReview}
                        style={{
                          marginTop: '8px',
                          paddingTop: '12px',
                          borderTop: '1px solid var(--border-light)',
                        }}
                      >
                        <div className="form-group">
                          <label className="form-label" htmlFor="submit-result-summary">
                            Báo cáo tóm tắt kết quả thực hiện trình Lãnh đạo *
                          </label>
                          <textarea
                            id="submit-result-summary"
                            className="form-control"
                            rows={3}
                            placeholder="Nêu rõ sản phẩm đã hoàn thành, số liệu chính hoặc nội dung xin ý kiến Lãnh đạo..."
                            value={resultSummary}
                            onChange={(e) => setResultSummary(e.target.value)}
                            required
                          />
                        </div>

                        <div className="form-group">
                          <label className="form-label" style={{ fontSize: '12px' }}>
                            Kéo thả hoặc chọn tệp sản phẩm báo cáo (Word, PDF, Excel...)
                          </label>
                          <FileDropzone
                            id="drawer-submit-dropzone"
                            files={submitFiles}
                            onChange={setSubmitFiles}
                            compact
                          />
                        </div>

                        <div className="form-group">
                          <label className="form-label" style={{ fontSize: '12px' }}>
                            Hoặc đường dẫn tài liệu (Google Drive...)
                          </label>
                          <input
                            type="url"
                            className="form-control"
                            style={{ padding: '7px 10px', fontSize: '12.5px' }}
                            placeholder="https://docs.google.com/..."
                            value={submitLinkUrl}
                            onChange={(e) => setSubmitLinkUrl(e.target.value)}
                          />
                        </div>

                        {submitLinkUrl && (
                          <div className="form-group">
                            <input
                              type="text"
                              className="form-control"
                              style={{ padding: '7px 10px', fontSize: '12.5px' }}
                              placeholder="Tên tài liệu đường dẫn (VD: Dự thảo Báo cáo bản sạch)"
                              value={submitLinkTitle}
                              onChange={(e) => setSubmitLinkTitle(e.target.value)}
                            />
                          </div>
                        )}

                        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            onClick={() => setShowSubmitBox(false)}
                          >
                            Quay lại
                          </button>
                          <button
                            id="confirm-submit-review-btn"
                            type="submit"
                            className="btn btn-success btn-sm"
                            disabled={busyAction}
                          >
                            <CheckCircle2 size={14} />
                            Xác nhận trình Lãnh đạo duyệt
                          </button>
                        </div>
                      </form>
                    )}
                  </div>
                )}

              {/* Khu vực Tệp đính kèm & Đường dẫn tài liệu */}
              <div className="drawer-section">
                <div className="drawer-section-title">
                  <span>Tài liệu chỉ đạo &amp; Sản phẩm đính kèm ({attachments.length})</span>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => setShowAttachForm((v) => !v)}
                  >
                    <Upload size={13} />
                    {showAttachForm ? 'Đóng' : 'Thêm tệp / link'}
                  </button>
                </div>

                {showAttachForm && (
                  <form
                    onSubmit={handleAddAttachment}
                    className="action-box"
                    style={{ marginBottom: '12px' }}
                  >
                    <div style={{ display: 'flex', gap: '8px', marginBottom: '10px' }}>
                      <button
                        type="button"
                        className={`btn btn-sm ${
                          attachMode === 'file' ? 'btn-primary' : 'btn-secondary'
                        }`}
                        onClick={() => setAttachMode('file')}
                      >
                        <Upload size={13} /> Kéo thả / Chọn tệp
                      </button>
                      <button
                        type="button"
                        className={`btn btn-sm ${
                          attachMode === 'link' ? 'btn-primary' : 'btn-secondary'
                        }`}
                        onClick={() => setAttachMode('link')}
                      >
                        <Link2 size={13} /> Gắn đường dẫn (Link)
                      </button>
                    </div>

                    {attachMode === 'file' ? (
                      <div>
                        <FileDropzone
                          id="drawer-extra-dropzone"
                          files={extraFiles}
                          onChange={setExtraFiles}
                          compact
                        />
                        {extraFiles.length > 0 && (
                          <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '10px' }}>
                            <button type="submit" className="btn btn-primary btn-sm" disabled={busyAction}>
                              Tải lên ({extraFiles.length} văn bản)
                            </button>
                          </div>
                        )}
                      </div>
                    ) : (
                      <div style={{ display: 'grid', gap: '8px' }}>
                        <input
                          type="text"
                          className="form-control"
                          placeholder="Tên tài liệu (VD: Phụ lục số liệu tổng hợp)"
                          value={extraLinkTitle}
                          onChange={(e) => setExtraLinkTitle(e.target.value)}
                          required
                        />
                        <div style={{ display: 'flex', gap: '8px' }}>
                          <input
                            type="url"
                            className="form-control"
                            placeholder="https://drive.google.com/..."
                            value={extraLinkUrl}
                            onChange={(e) => setExtraLinkUrl(e.target.value)}
                            required
                          />
                          <button
                            type="submit"
                            className="btn btn-primary"
                            disabled={busyAction}
                          >
                            Lưu link
                          </button>
                        </div>
                      </div>
                    )}
                  </form>
                )}

                {attachments.length === 0 ? (
                  <div style={{ fontSize: '13px', color: 'var(--text-muted)' }}>
                    Chưa có tệp văn bản hoặc đường dẫn sản phẩm nào được đính kèm.
                  </div>
                ) : (
                  <div className="attachment-list">
                    {attachments.map((att) => (
                      <div key={att.id} className="attachment-item">
                        <div className="attachment-left">
                          {att.attachment_type === 'file' ? (
                            <FileText size={18} color="var(--primary)" />
                          ) : (
                            <ExternalLink size={18} color="var(--primary)" />
                          )}
                          <div style={{ minWidth: 0 }}>
                            <a
                              href={att.url}
                              target="_blank"
                              rel="noreferrer"
                              className="attachment-title"
                              style={{ display: 'block' }}
                            >
                              {att.title}
                            </a>
                            <div className="attachment-sub">
                              {att.category === 'directive'
                                ? 'Văn bản giao việc'
                                : 'Sản phẩm báo cáo'}{' '}
                              · Đăng bởi {att.uploader_name} · {formatDateTime(att.created_at)}
                              {att.file_size > 0 ? ` · ${formatFileSize(att.file_size)}` : ''}
                            </div>
                          </div>
                        </div>

                        {(att.uploaded_by === currentUser.id ||
                          currentUser.role === 'department_head') && (
                          <button
                            type="button"
                            className="btn btn-danger-ghost btn-sm"
                            onClick={() => handleDeleteAttachment(att.id)}
                            title="Xóa đính kèm"
                          >
                            <Trash2 size={14} />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Luồng trao đổi ý kiến chỉ đạo & Nhật ký tiến độ */}
              <div className="drawer-section">
                <div className="drawer-section-title">
                  <span>Trao đổi ý kiến chỉ đạo &amp; Nhật ký xử lý ({activities.length})</span>
                </div>

                <div className="timeline-list">
                  {activities.map((act) => (
                    <div key={act.id} className="timeline-item">
                      <div
                        className="avatar-circle sm"
                        style={{
                          backgroundColor: act.avatar_color || '#1e6091',
                          marginTop: '3px',
                        }}
                      >
                        {getInitials(act.user_name)}
                      </div>
                      <div
                        className={`timeline-bubble is-${act.activity_type}`}
                      >
                        <div className="timeline-meta">
                          <div>
                            <span className="timeline-author">{act.user_name}</span>
                            <span className="timeline-role">
                              ({act.user_title || ROLE_LABELS[act.user_role]})
                            </span>
                          </div>
                          <span className="timeline-time">
                            {formatDateTime(act.created_at)}
                          </span>
                        </div>
                        <div className="timeline-content">{act.content}</div>
                      </div>
                    </div>
                  ))}
                </div>

                <form onSubmit={handlePostComment} className="comment-composer">
                  <textarea
                    id="task-comment-input"
                    className="form-control"
                    rows={2}
                    placeholder={
                      currentUser.role === 'staff'
                        ? 'Nhập báo cáo tiến độ, xin ý kiến chỉ đạo hoặc trao đổi phối hợp...'
                        : 'Nhập ý kiến chỉ đạo, hướng dẫn nghiệp vụ hoặc đôn đốc cán bộ...'
                    }
                    value={commentText}
                    onChange={(e) => setCommentText(e.target.value)}
                  />
                  <button
                    id="send-comment-btn"
                    type="submit"
                    className="btn btn-primary"
                    disabled={busyAction || !commentText.trim()}
                  >
                    <Send size={15} />
                    Gửi ý kiến
                  </button>
                </form>
              </div>
            </div>
          </>
        )}
      </aside>
    </div>
  );
}
