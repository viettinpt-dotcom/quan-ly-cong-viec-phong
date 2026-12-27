// ============================================================================
// BIỂU MẪU GIAO VIỆC MỚI & CHỈNH SỬA ĐẦU VIỆC (src/components/TaskFormModal.jsx)
// Tính năng thông minh cho Lãnh đạo phòng:
// - Kéo thả trực tiếp tệp văn bản (.docx, .pdf, .xlsx, .txt, bản scan...) vào ô
// - TỰ ĐỘNG ĐỌC Trích yếu, Số/Ký hiệu văn bản, Nguồn giao, Độ khẩn, Hạn hoàn thành
//   và Nội dung chỉ đạo từ nội dung văn bản hoặc tên tệp để điền sẵn vào các trường!
// - Hỗ trợ cả dán đoạn chữ copy từ Hệ thống quản lý văn bản / Zalo / Email để tự tách.
// ============================================================================

import { useState } from 'react';
import {
  X,
  Send,
  Paperclip,
  Clock,
  Link2,
  Sparkles,
  FileSearch,
  RefreshCw,
} from 'lucide-react';
import { apiRequest } from '../utils/api.js';
import {
  toDateTimeLocalValue,
  ROLE_LABELS,
  SOURCE_LABELS,
  PRIORITY_CONFIG,
} from '../utils/formatters.js';
import FileDropzone from './FileDropzone.jsx';

const MAX_FILE_BYTES = 25 * 1024 * 1024;

const READ_SOURCE_LABELS = {
  file_content: 'nội dung bên trong văn bản',
  filename: 'tên tệp văn bản',
  pasted_text: 'đoạn văn bản dán vào',
};

export default function TaskFormModal({
  currentUser,
  users,
  editingTask,
  onClose,
  onSaved,
}) {
  const assignableUsers = users.filter((u) => {
    if (!u.is_active) return false;
    if (currentUser.role === 'department_head') {
      return u.id !== currentUser.id;
    }
    return u.role === 'staff';
  });

  const defaultAssigneeId =
    editingTask?.assignee_id || (assignableUsers[0]?.id ?? '');

  const [title, setTitle] = useState(editingTask?.title || '');
  const [description, setDescription] = useState(editingTask?.description || '');
  const [sourceType, setSourceType] = useState(
    editingTask?.source_type || 'incoming_doc'
  );
  const [documentRef, setDocumentRef] = useState(editingTask?.document_ref || '');
  const [priority, setPriority] = useState(editingTask?.priority || 'normal');
  const [assigneeId, setAssigneeId] = useState(defaultAssigneeId);
  const [collaboratorIds, setCollaboratorIds] = useState(
    editingTask?.collaborators?.map((c) => c.id) || []
  );
  const [dueDate, setDueDate] = useState(
    toDateTimeLocalValue(editingTask?.due_date)
  );
  const [status, setStatus] = useState(editingTask?.status || 'assigned');

  // Theo dõi xem người dùng đã tự chỉnh tay các ô chọn chưa để không ghi đè ngoài ý muốn
  const [userTouchedSource, setUserTouchedSource] = useState(Boolean(editingTask));
  const [userTouchedPriority, setUserTouchedPriority] = useState(
    Boolean(editingTask)
  );
  const [userTouchedDue, setUserTouchedDue] = useState(Boolean(editingTask));

  // Danh sách tệp kéo thả & trạng thái trích xuất tự động
  const [directiveFiles, setDirectiveFiles] = useState([]);
  const [modalDragging, setModalDragging] = useState(false);
  const [extracting, setExtracting] = useState(false);
  const [lastExtracted, setLastExtracted] = useState(null);

  // Tùy chọn dán đoạn chữ copy để tự tách trích yếu / số ký hiệu
  const [showPasteBox, setShowPasteBox] = useState(false);
  const [pastedRawText, setPastedRawText] = useState('');

  // Tùy chọn đính kèm đường dẫn trực tuyến (Google Drive / E-Office)
  const [showLinkInputs, setShowLinkInputs] = useState(false);
  const [directiveLinkTitle, setDirectiveLinkTitle] = useState('');
  const [directiveLinkUrl, setDirectiveLinkUrl] = useState('');

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  function applyQuickDeadline(daysToAdd, hour = 17) {
    const target = new Date();
    target.setDate(target.getDate() + daysToAdd);
    target.setHours(hour, 0, 0, 0);
    if (target.getTime() <= Date.now()) {
      target.setTime(Date.now() + 4 * 3600 * 1000);
    }
    setDueDate(toDateTimeLocalValue(target.toISOString()));
    setUserTouchedDue(true);
  }

  function toggleCollaborator(uid) {
    setCollaboratorIds((prev) =>
      prev.includes(uid) ? prev.filter((id) => id !== uid) : [...prev, uid]
    );
  }

  /**
   * Điền dữ liệu trích xuất được vào các trường của biểu mẫu
   * - Khi vừa kéo thả tệp (overwriteAll = false): chỉ tự động điền các ô đang trống / mặc định
   * - Khi bấm "Điền đè toàn bộ" hoặc "Đọc trích yếu" (overwriteAll = true): cập nhật toàn bộ theo tệp đó
   */
  function applyExtractedFields(ext, sourceFileName = '', overwriteAll = false) {
    if (!ext) return;
    const appliedFields = [];

    if (ext.title && (overwriteAll || !title.trim())) {
      setTitle(ext.title);
      appliedFields.push('Trích yếu → Tên việc');
    }

    if (ext.document_ref && (overwriteAll || !documentRef.trim())) {
      setDocumentRef(ext.document_ref);
      appliedFields.push(`Số KH: ${ext.document_ref}`);
    }

    if (ext.source_type && (overwriteAll || !userTouchedSource)) {
      setSourceType(ext.source_type);
      appliedFields.push(`Nguồn: ${SOURCE_LABELS[ext.source_type]}`);
    }

    if (
      ext.priority &&
      (overwriteAll || (!userTouchedPriority && ext.priority !== 'normal'))
    ) {
      setPriority(ext.priority);
      if (ext.priority !== 'normal') {
        appliedFields.push(`Độ khẩn: ${PRIORITY_CONFIG[ext.priority]?.label}`);
      }
    }

    if (ext.suggested_due_date && (overwriteAll || !userTouchedDue)) {
      setDueDate(toDateTimeLocalValue(ext.suggested_due_date));
      appliedFields.push(
        `Hạn xử lý${ext.deadline_phrase ? ` (${ext.deadline_phrase})` : ''}`
      );
    }

    if (ext.description && (overwriteAll || !description.trim())) {
      setDescription(ext.description);
      appliedFields.push('Nội dung chỉ đạo');
    }

    setLastExtracted({
      ...ext,
      sourceFileName,
      appliedFields,
    });
  }

  /**
   * Gửi tệp lên máy chủ để đọc tự động Trích yếu, Số ký hiệu, Độ khẩn, Thời hạn
   */
  async function extractMetadataFromFile(fileObj, overwriteAll = false) {
    if (!fileObj) return;
    setExtracting(true);
    try {
      const fd = new FormData();
      fd.append('file', fileObj);
      const res = await apiRequest('/api/documents/extract-metadata', {
        method: 'POST',
        body: fd,
      });
      if (res?.extracted) {
        applyExtractedFields(res.extracted, res.filename || fileObj.name, overwriteAll);
      }
    } catch {
      // Nếu tệp đặc biệt không đọc được tự động thì vẫn giữ đính kèm bình thường
    } finally {
      setExtracting(false);
    }
  }

  /**
   * Phân tích từ đoạn chữ copy trực tiếp (từ E-Office / Email / Zalo)
   */
  async function handleExtractFromPastedText() {
    if (!pastedRawText.trim()) return;
    setExtracting(true);
    try {
      const res = await apiRequest('/api/documents/extract-metadata', {
        method: 'POST',
        body: { text: pastedRawText },
      });
      if (res?.extracted) {
        applyExtractedFields(res.extracted, 'Đoạn văn bản dán vào', true);
        setShowPasteBox(false);
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setExtracting(false);
    }
  }

  // Hỗ trợ kéo thả tệp vào bất kỳ đâu trên toàn bộ hộp thoại Giao việc
  function handleModalDragOver(e) {
    if (e.dataTransfer?.types?.includes('Files')) {
      e.preventDefault();
      if (!modalDragging) setModalDragging(true);
    }
  }

  function handleModalDragLeave(e) {
    if (e.currentTarget && !e.currentTarget.contains(e.relatedTarget)) {
      setModalDragging(false);
    }
  }

  function handleModalDrop(e) {
    if (e.dataTransfer?.files?.length) {
      e.preventDefault();
      setModalDragging(false);
      const incoming = Array.from(e.dataTransfer.files).filter(
        (f) => f.size <= MAX_FILE_BYTES
      );
      if (incoming.length > 0) {
        const existingKeys = new Set(
          directiveFiles.map((f) => `${f.name}-${f.size}-${f.lastModified}`)
        );
        const next = [...directiveFiles];
        const newlyAdded = [];
        for (const f of incoming) {
          const k = `${f.name}-${f.size}-${f.lastModified}`;
          if (!existingKeys.has(k)) {
            existingKeys.add(k);
            next.push(f);
            newlyAdded.push(f);
          }
        }
        setDirectiveFiles(next);
        if (newlyAdded.length > 0) {
          extractMetadataFromFile(newlyAdded[0], false);
        }
      }
    } else {
      setModalDragging(false);
    }
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    setSaving(true);

    try {
      let savedTask;
      if (editingTask) {
        const res = await apiRequest(`/api/tasks/${editingTask.id}`, {
          method: 'PUT',
          body: {
            title,
            description,
            source_type: sourceType,
            document_ref: documentRef,
            priority,
            assignee_id: Number(assigneeId),
            collaborator_ids: collaboratorIds.filter(
              (id) => id !== Number(assigneeId)
            ),
            due_date: new Date(dueDate).toISOString(),
            status,
          },
        });
        savedTask = res.task;

        if (directiveLinkUrl.trim() && savedTask?.id) {
          await apiRequest(`/api/tasks/${savedTask.id}/attachments`, {
            method: 'POST',
            body: {
              category: 'directive',
              title:
                directiveLinkTitle.trim() ||
                documentRef.trim() ||
                'Văn bản chỉ đạo bổ sung',
              url: directiveLinkUrl.trim(),
            },
          });
        }
      } else {
        const res = await apiRequest('/api/tasks', {
          method: 'POST',
          body: {
            title,
            description,
            source_type: sourceType,
            document_ref: documentRef,
            priority,
            assignee_id: Number(assigneeId),
            collaborator_ids: collaboratorIds.filter(
              (id) => id !== Number(assigneeId)
            ),
            due_date: new Date(dueDate).toISOString(),
            directive_link_title: directiveLinkTitle,
            directive_link_url: directiveLinkUrl,
          },
        });
        savedTask = res.task;
      }

      if (directiveFiles.length > 0 && savedTask?.id) {
        const formData = new FormData();
        for (const fileObj of directiveFiles) {
          formData.append('files', fileObj);
        }
        formData.append('category', 'directive');
        await apiRequest(`/api/tasks/${savedTask.id}/attachments`, {
          method: 'POST',
          body: formData,
        });
      }

      onSaved(savedTask);
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  const potentialCollaborators = users.filter(
    (u) =>
      u.is_active &&
      u.id !== Number(assigneeId) &&
      u.role !== 'department_head'
  );

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className={`modal-card ${modalDragging ? 'is-modal-dragging' : ''}`}
        style={{ maxWidth: '720px' }}
        onClick={(e) => e.stopPropagation()}
        onDragOver={handleModalDragOver}
        onDragLeave={handleModalDragLeave}
        onDrop={handleModalDrop}
      >
        <div className="modal-header">
          <h2>
            {editingTask
              ? `Điều chỉnh công việc ${editingTask.code}`
              : 'Giao công việc mới cho cán bộ'}
          </h2>
          <button type="button" className="icon-close-btn" onClick={onClose}>
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleSubmit}>
          <div className="modal-body">
            {error && <div className="error-banner">{error}</div>}

            {/* 1. KHU VỰC KÉO THẢ VĂN BẢN ĐẶT NGAY ĐẦU ĐỂ TỰ ĐỘNG ĐIỀN CÁC TRƯỜNG BÊN DƯỚI */}
            <div className="form-group">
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
                <label
                  className="form-label"
                  htmlFor="task-directive-dropzone"
                  style={{
                    marginBottom: 0,
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px',
                  }}
                >
                  <Paperclip size={15} color="var(--primary)" />
                  <span>
                    Kéo thả văn bản giao việc (Tự động đọc Trích yếu &amp; Số ký hiệu)
                  </span>
                </label>

                <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                  <button
                    id="toggle-paste-extract-btn"
                    type="button"
                    className="dropzone-mini-btn"
                    onClick={() => setShowPasteBox((v) => !v)}
                  >
                    <FileSearch size={12} />
                    {showPasteBox
                      ? 'Ẩn ô dán chữ'
                      : 'Tách từ đoạn chữ copy'}
                  </button>

                  <button
                    id="toggle-directive-link-btn"
                    type="button"
                    className="dropzone-mini-btn"
                    onClick={() => setShowLinkInputs((v) => !v)}
                  >
                    <Link2 size={12} />
                    {showLinkInputs
                      ? 'Ẩn ô đường dẫn'
                      : '+ Đường dẫn Google Drive'}
                  </button>
                </div>
              </div>

              <FileDropzone
                id="task-directive-dropzone"
                files={directiveFiles}
                onChange={setDirectiveFiles}
                externalDragActive={modalDragging}
                extracting={extracting}
                onNewFilesAdded={(added) => {
                  if (added.length > 0) {
                    extractMetadataFromFile(added[0], false);
                  }
                }}
                onExtractFile={(fileObj) => extractMetadataFromFile(fileObj, true)}
              />

              {/* Trạng thái đang phân tích tệp */}
              {extracting && (
                <div className="extract-status-bar">
                  <RefreshCw size={14} />
                  <span>
                    Đang đọc tự động Số ký hiệu, Trích yếu và Thời hạn từ văn bản...
                  </span>
                </div>
              )}

              {/* Thẻ tóm tắt kết quả đã tự động đọc & điền */}
              {!extracting && lastExtracted && (
                <div id="extract-result-summary" className="extract-result-banner">
                  <div className="extract-result-top">
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontWeight: 700 }}>
                      <Sparkles size={14} />
                      Đã tự động trích xuất từ{' '}
                      {READ_SOURCE_LABELS[lastExtracted.read_source] || 'văn bản'}
                    </span>

                    <button
                      id="reapply-all-extracted-btn"
                      type="button"
                      className="dropzone-mini-btn"
                      onClick={() =>
                        applyExtractedFields(
                          lastExtracted,
                          lastExtracted.sourceFileName,
                          true
                        )
                      }
                      title="Ghi đè toàn bộ các ô bên dưới theo thông tin vừa đọc từ văn bản này"
                    >
                      Áp dụng lại toàn bộ
                    </button>
                  </div>

                  <div className="extract-tags-row">
                    {lastExtracted.document_ref && (
                      <span className="extract-tag-chip">
                        Số KH: {lastExtracted.document_ref}
                      </span>
                    )}
                    {lastExtracted.title && (
                      <span className="extract-tag-chip">
                        Trích yếu: {lastExtracted.title.slice(0, 58)}
                        {lastExtracted.title.length > 58 ? '...' : ''}
                      </span>
                    )}
                    {lastExtracted.priority && lastExtracted.priority !== 'normal' && (
                      <span className="extract-tag-chip">
                        Độ khẩn: {PRIORITY_CONFIG[lastExtracted.priority]?.label}
                      </span>
                    )}
                    {lastExtracted.deadline_phrase && (
                      <span className="extract-tag-chip">
                        Hạn trong văn bản: {lastExtracted.deadline_phrase}
                      </span>
                    )}
                  </div>
                </div>
              )}

              {/* Ô dán đoạn văn bản copy từ E-Office / Zalo / Email để tự tách thông tin */}
              {showPasteBox && (
                <div
                  style={{
                    marginTop: '10px',
                    padding: '11px 13px',
                    background: 'var(--bg-subtle)',
                    borderRadius: 'var(--radius-sm)',
                    border: '1px solid var(--primary-border)',
                  }}
                >
                  <label className="form-label" style={{ fontSize: '12px' }}>
                    Dán nội dung công văn / tin nhắn chỉ đạo để hệ thống tự tách Số ký hiệu, Trích yếu &amp; Hạn xử lý:
                  </label>
                  <textarea
                    id="paste-extract-textarea"
                    className="form-control"
                    rows={3}
                    style={{ fontSize: '12.5px', marginBottom: '8px' }}
                    placeholder="Ví dụ: Số: 518/UBND-TH ... HỎA TỐC ... V/v rà soát báo cáo công tác năm ... hoàn thành trước 16h30 ngày 30/12/2026..."
                    value={pastedRawText}
                    onChange={(e) => setPastedRawText(e.target.value)}
                  />
                  <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => setShowPasteBox(false)}
                    >
                      Đóng
                    </button>
                    <button
                      id="run-text-extract-btn"
                      type="button"
                      className="btn btn-primary btn-sm"
                      disabled={extracting || !pastedRawText.trim()}
                      onClick={handleExtractFromPastedText}
                    >
                      <Sparkles size={13} />
                      Phân tích &amp; Điền tự động
                    </button>
                  </div>
                </div>
              )}

              {/* Ô đính kèm đường dẫn trực tuyến */}
              {showLinkInputs && (
                <div
                  className="form-row-2"
                  style={{
                    marginTop: '10px',
                    padding: '10px 12px',
                    background: 'var(--bg-subtle)',
                    borderRadius: 'var(--radius-sm)',
                    border: '1px solid var(--border-light)',
                  }}
                >
                  <div>
                    <label className="form-label" style={{ fontSize: '12px' }}>
                      Đường dẫn tài liệu trực tuyến
                    </label>
                    <input
                      id="task-directive-link-url"
                      type="url"
                      className="form-control"
                      style={{ padding: '7px 10px', fontSize: '12.5px' }}
                      placeholder="https://drive.google.com/..."
                      value={directiveLinkUrl}
                      onChange={(e) => setDirectiveLinkUrl(e.target.value)}
                    />
                  </div>
                  <div>
                    <label className="form-label" style={{ fontSize: '12px' }}>
                      Tên hiển thị của đường dẫn
                    </label>
                    <input
                      id="task-directive-link-title"
                      type="text"
                      className="form-control"
                      style={{ padding: '7px 10px', fontSize: '12.5px' }}
                      placeholder="VD: Công văn số 418 bản quét"
                      value={directiveLinkTitle}
                      onChange={(e) => setDirectiveLinkTitle(e.target.value)}
                    />
                  </div>
                </div>
              )}
            </div>

            {/* 2. CÁC TRƯỜNG THÔNG TIN ĐƯỢC ĐIỀN TỰ ĐỘNG (VÀ CHO PHÉP LÃNH ĐẠO CHỈNH LẠI TÙY Ý) */}
            <div className="form-group">
              <label className="form-label" htmlFor="task-input-title">
                Tên công việc / Trích yếu nhiệm vụ giao *
              </label>
              <input
                id="task-input-title"
                type="text"
                className="form-control"
                placeholder="Tự động điền khi thả văn bản hoặc nhập trực tiếp tại đây..."
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                required
              />
            </div>

            <div className="form-row-3">
              <div className="form-group">
                <label className="form-label" htmlFor="task-input-source">
                  Nguồn giao việc
                </label>
                <select
                  id="task-input-source"
                  className="form-control"
                  value={sourceType}
                  onChange={(e) => {
                    setSourceType(e.target.value);
                    setUserTouchedSource(true);
                  }}
                >
                  <option value="incoming_doc">Văn bản đến</option>
                  <option value="meeting">Kết luận họp giao ban</option>
                  <option value="plan">Kế hoạch công tác</option>
                  <option value="directive">Chỉ đạo trực tiếp</option>
                </select>
              </div>

              <div className="form-group">
                <label className="form-label" htmlFor="task-input-docref">
                  Số / Ký hiệu văn bản
                </label>
                <input
                  id="task-input-docref"
                  type="text"
                  className="form-control"
                  placeholder="Tự động đọc (VD: 518/UBND-TH)"
                  value={documentRef}
                  onChange={(e) => setDocumentRef(e.target.value)}
                />
              </div>

              <div className="form-group">
                <label className="form-label" htmlFor="task-input-priority">
                  Mức độ khẩn
                </label>
                <select
                  id="task-input-priority"
                  className="form-control"
                  value={priority}
                  onChange={(e) => {
                    setPriority(e.target.value);
                    setUserTouchedPriority(true);
                  }}
                >
                  <option value="normal">Thường</option>
                  <option value="urgent">Khẩn</option>
                  <option value="critical">Hỏa tốc / Trọng tâm</option>
                </select>
              </div>
            </div>

            <div className="form-row-2">
              <div className="form-group">
                <label className="form-label" htmlFor="task-input-assignee">
                  Cán bộ chủ trì thực hiện *
                </label>
                <select
                  id="task-input-assignee"
                  className="form-control"
                  value={assigneeId}
                  onChange={(e) => setAssigneeId(Number(e.target.value))}
                  required
                >
                  {assignableUsers.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.full_name} ({u.title})
                    </option>
                  ))}
                </select>
                {assigneeId && (
                  <div className="form-hint">
                    Mảng phụ trách:{' '}
                    {users.find((u) => u.id === Number(assigneeId))?.specialty ||
                      'Tổng hợp chung'}
                  </div>
                )}
              </div>

              <div className="form-group">
                <label className="form-label" htmlFor="task-input-duedate">
                  Hạn hoàn thành *
                </label>
                <input
                  id="task-input-duedate"
                  type="datetime-local"
                  className="form-control"
                  value={dueDate}
                  onChange={(e) => {
                    setDueDate(e.target.value);
                    setUserTouchedDue(true);
                  }}
                  required
                />
                <div
                  style={{
                    display: 'flex',
                    flexWrap: 'wrap',
                    gap: '6px',
                    marginTop: '6px',
                  }}
                >
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    style={{ padding: '2px 7px', fontSize: '11.5px' }}
                    onClick={() => applyQuickDeadline(0, 17)}
                  >
                    <Clock size={11} /> Hôm nay
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    style={{ padding: '2px 7px', fontSize: '11.5px' }}
                    onClick={() => applyQuickDeadline(2, 17)}
                  >
                    +2 ngày
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    style={{ padding: '2px 7px', fontSize: '11.5px' }}
                    onClick={() => applyQuickDeadline(5, 17)}
                  >
                    +5 ngày
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    style={{ padding: '2px 7px', fontSize: '11.5px' }}
                    onClick={() => applyQuickDeadline(7, 17)}
                  >
                    +1 tuần
                  </button>
                </div>
              </div>
            </div>

            <div className="form-group">
              <label className="form-label">
                Cán bộ phối hợp (
                {collaboratorIds.filter((id) => id !== Number(assigneeId)).length}{' '}
                người được chọn)
              </label>
              <div className="collab-checkbox-grid">
                {potentialCollaborators.map((u) => (
                  <label key={u.id} className="collab-check-item">
                    <input
                      type="checkbox"
                      checked={collaboratorIds.includes(u.id)}
                      onChange={() => toggleCollaborator(u.id)}
                    />
                    <span>
                      <strong>{u.full_name}</strong>{' '}
                      <span
                        style={{ color: 'var(--text-muted)', fontSize: '11.5px' }}
                      >
                        ({ROLE_LABELS[u.role]})
                      </span>
                    </span>
                  </label>
                ))}
              </div>
            </div>

            <div
              className="form-group"
              style={{ marginBottom: editingTask ? '12px' : 0 }}
            >
              <label className="form-label" htmlFor="task-input-desc">
                Nội dung chỉ đạo chi tiết &amp; Yêu cầu sản phẩm đầu ra
              </label>
              <textarea
                id="task-input-desc"
                className="form-control"
                rows={3}
                placeholder="Tự động trích đoạn yêu cầu từ văn bản hoặc nhập chỉ đạo cụ thể của Lãnh đạo..."
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
            </div>

            {editingTask && (
              <div className="form-group" style={{ marginBottom: 0 }}>
                <label className="form-label">Trạng thái điều hành</label>
                <select
                  className="form-control"
                  value={status}
                  onChange={(e) => setStatus(e.target.value)}
                >
                  <option value="assigned">Mới giao</option>
                  <option value="in_progress">Đang thực hiện</option>
                  <option value="pending_review">Chờ Lãnh đạo duyệt</option>
                  <option value="revision_requested">Yêu cầu bổ sung</option>
                  <option value="completed">Đã hoàn thành</option>
                  <option value="cancelled">Tạm dừng / Hủy đầu việc</option>
                </select>
              </div>
            )}
          </div>

          <div className="modal-footer">
            <button type="button" className="btn btn-secondary" onClick={onClose}>
              Đóng
            </button>
            <button
              id="submit-task-form-btn"
              type="submit"
              className="btn btn-primary"
              disabled={saving || extracting}
            >
              <Send size={15} />
              {saving
                ? 'Đang xử lý...'
                : editingTask
                ? 'Lưu điều chỉnh'
                : directiveFiles.length > 0
                ? `Giao việc & Đính kèm (${directiveFiles.length} văn bản)`
                : 'Giao việc ngay'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
