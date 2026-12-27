// ============================================================================
// KHUNG ĐÍNH KÈM & KÉO THẢ VĂN BẢN TRỰC TIẾP (src/components/FileDropzone.jsx)
// Cho phép Lãnh đạo và Cán bộ:
// 1. Kéo và thả trực tiếp 1 hoặc nhiều tệp văn bản (Word, PDF, Excel, Ảnh...) vào ô
// 2. Tự động kích hoạt đọc Trích yếu / Số ký hiệu ngay khi tệp vừa được thả vào
// 3. Xem danh sách tệp kèm nhãn định dạng, đọc lại trích yếu từng tệp hoặc xóa tệp
// ============================================================================

import { useRef, useState } from 'react';
import { UploadCloud, Trash2, Sparkles, Plus } from 'lucide-react';
import { formatFileSize } from '../utils/formatters.js';

const MAX_FILE_BYTES = 25 * 1024 * 1024; // 25MB mỗi tệp

/**
 * Xác định nhãn loại văn bản và màu sắc theo phần mở rộng của tệp
 */
function getFileTypeMeta(filename = '') {
  const ext = filename.split('.').pop()?.toLowerCase() || '';
  if (ext === 'pdf') {
    return { label: 'PDF', className: 'filetype-pdf' };
  }
  if (['doc', 'docx', 'rtf', 'odt'].includes(ext)) {
    return { label: 'WORD', className: 'filetype-word' };
  }
  if (['xls', 'xlsx', 'csv', 'ods'].includes(ext)) {
    return { label: 'EXCEL', className: 'filetype-excel' };
  }
  if (['ppt', 'pptx'].includes(ext)) {
    return { label: 'SLIDE', className: 'filetype-slide' };
  }
  if (['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp'].includes(ext)) {
    return { label: 'ẢNH', className: 'filetype-image' };
  }
  return { label: 'VĂN BẢN', className: 'filetype-other' };
}

export default function FileDropzone({
  id = 'file-dropzone-input',
  files = [],
  onChange,
  onNewFilesAdded,
  onExtractFile,
  extracting = false,
  externalDragActive = false,
  compact = false,
  helperText = 'Hỗ trợ Word (.docx), PDF (.pdf), Excel (.xlsx), Văn bản (.txt) & Ảnh... Tự động đọc Trích yếu & Số ký hiệu khi thả tệp!',
}) {
  const inputRef = useRef(null);
  const [isDragging, setIsDragging] = useState(false);
  const [localError, setLocalError] = useState('');

  /**
   * Gộp danh sách tệp mới kéo thả / chọn vào danh sách hiện tại (chống trùng lặp & kiểm tra dung lượng)
   */
  function mergeIncomingFiles(fileList) {
    setLocalError('');
    const incoming = Array.from(fileList || []);
    if (incoming.length === 0) return;

    const oversized = incoming.find((f) => f.size > MAX_FILE_BYTES);
    if (oversized) {
      setLocalError(
        `Tệp "${oversized.name}" vượt quá giới hạn 25MB. Vui lòng nén nhỏ hoặc đính kèm qua đường dẫn.`
      );
    }

    const validIncoming = incoming.filter((f) => f.size <= MAX_FILE_BYTES);
    if (validIncoming.length === 0) return;

    const existingKeys = new Set(
      files.map((f) => `${f.name}-${f.size}-${f.lastModified}`)
    );
    const merged = [...files];
    const newlyAdded = [];

    for (const file of validIncoming) {
      const key = `${file.name}-${file.size}-${file.lastModified}`;
      if (!existingKeys.has(key)) {
        existingKeys.add(key);
        merged.push(file);
        newlyAdded.push(file);
      }
    }

    onChange(merged);
    if (newlyAdded.length > 0 && onNewFilesAdded) {
      onNewFilesAdded(newlyAdded);
    }
  }

  function handleDragEnter(e) {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(true);
  }

  function handleDragOver(e) {
    e.preventDefault();
    e.stopPropagation();
    if (!isDragging) setIsDragging(true);
  }

  function handleDragLeave(e) {
    e.preventDefault();
    e.stopPropagation();
    if (e.currentTarget && !e.currentTarget.contains(e.relatedTarget)) {
      setIsDragging(false);
    }
  }

  function handleDrop(e) {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    if (e.dataTransfer?.files?.length) {
      mergeIncomingFiles(e.dataTransfer.files);
    }
  }

  function handlePaste(e) {
    if (e.clipboardData?.files?.length) {
      e.preventDefault();
      mergeIncomingFiles(e.clipboardData.files);
    }
  }

  function handleFileInputChange(e) {
    if (e.target.files?.length) {
      mergeIncomingFiles(e.target.files);
    }
    e.target.value = '';
  }

  function removeFileAt(index) {
    const next = files.filter((_, idx) => idx !== index);
    onChange(next);
  }

  const highlightActive = isDragging || externalDragActive;

  return (
    <div className="dropzone-wrapper" onPaste={handlePaste}>
      <input
        ref={inputRef}
        id={id}
        type="file"
        multiple
        accept=".pdf,.doc,.docx,.xls,.xlsx,.csv,.ppt,.pptx,.txt,.rtf,.odt,.ods,.zip,.rar,.7z,.png,.jpg,.jpeg,.webp"
        style={{ display: 'none' }}
        onChange={handleFileInputChange}
      />

      <div
        role="button"
        tabIndex={0}
        aria-label="Khu vực kéo thả hoặc chọn tệp văn bản đính kèm"
        className={`dropzone-area ${highlightActive ? 'is-dragging' : ''} ${
          compact ? 'is-compact' : ''
        }`}
        onClick={() => inputRef.current?.click()}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            inputRef.current?.click();
          }
        }}
        onDragEnter={handleDragEnter}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
      >
        <div className="dropzone-icon-circle">
          <UploadCloud size={compact ? 20 : 24} />
        </div>

        <div className="dropzone-text-group">
          <div className="dropzone-headline">
            {highlightActive ? (
              <span>Thả tệp văn bản vào đây để đính kèm &amp; tự động đọc trích yếu</span>
            ) : (
              <>
                <span>Kéo thả trực tiếp văn bản vào đây</span> hoặc{' '}
                <span className="dropzone-browse-link">bấm để chọn tệp từ máy tính</span>
              </>
            )}
          </div>
          <div className="dropzone-subtext">{helperText}</div>
        </div>
      </div>

      {localError && (
        <div className="error-banner" style={{ marginTop: '8px', marginBottom: 0 }}>
          {localError}
        </div>
      )}

      {files.length > 0 && (
        <div className="dropped-files-box">
          <div className="dropped-files-header">
            <span>Đã chọn đính kèm ({files.length} văn bản)</span>
            <div style={{ display: 'flex', gap: '8px' }}>
              <button
                type="button"
                className="dropzone-mini-btn"
                onClick={() => inputRef.current?.click()}
              >
                <Plus size={12} /> Thêm tệp khác
              </button>
              {files.length > 1 && (
                <button
                  type="button"
                  className="dropzone-mini-btn danger"
                  onClick={() => onChange([])}
                >
                  Xóa tất cả
                </button>
              )}
            </div>
          </div>

          <div className="dropped-files-list">
            {files.map((file, idx) => {
              const meta = getFileTypeMeta(file.name);
              return (
                <div
                  key={`${file.name}-${file.size}-${idx}`}
                  className="dropped-file-item"
                >
                  <div className="dropped-file-left">
                    <span className={`filetype-badge ${meta.className}`}>
                      {meta.label}
                    </span>
                    <div style={{ minWidth: 0 }}>
                      <div className="dropped-file-name" title={file.name}>
                        {file.name}
                      </div>
                      <div className="dropped-file-meta">
                        {formatFileSize(file.size) || '0 KB'} · Sẵn sàng đính kèm
                      </div>
                    </div>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                    {onExtractFile && (
                      <button
                        type="button"
                        className="dropzone-mini-btn"
                        disabled={extracting}
                        title="Đọc lại Trích yếu, Số ký hiệu, Độ khẩn và Hạn xử lý từ tệp này"
                        onClick={() => onExtractFile(file, true)}
                      >
                        <Sparkles size={12} /> Đọc trích yếu
                      </button>
                    )}
                    <button
                      type="button"
                      className="dropped-file-remove"
                      onClick={() => removeFileAt(idx)}
                      title="Gỡ bỏ tệp này"
                      aria-label={`Gỡ bỏ tệp ${file.name}`}
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
