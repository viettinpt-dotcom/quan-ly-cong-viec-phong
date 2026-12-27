// ============================================================================
// TỆP KẾT NỐI DỮ LIỆU VỚI MÁY CHỦ (src/utils/api.js)
// Đóng gói các hàm gọi API để giao diện gửi và nhận dữ liệu gọn gàng, tự động
// đính kèm mã phiên đăng nhập (JWT Token) và thông báo lỗi tiếng Việt dễ hiểu.
// ============================================================================

const TOKEN_KEY = 'qlcv_auth_token';

export function getStoredToken() {
  return localStorage.getItem(TOKEN_KEY);
}

export function setStoredToken(token) {
  if (token) {
    localStorage.setItem(TOKEN_KEY, token);
  } else {
    localStorage.removeItem(TOKEN_KEY);
  }
}

/**
 * Hàm gọi API chung cho mọi thao tác JSON hoặc FormData (tải tệp)
 */
export async function apiRequest(endpoint, options = {}) {
  const token = getStoredToken();
  const headers = { ...(options.headers || {}) };

  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const isFormData = options.body instanceof FormData;
  if (!isFormData && options.body && typeof options.body === 'object') {
    headers['Content-Type'] = 'application/json';
  }

  const response = await fetch(endpoint, {
    ...options,
    headers,
    body:
      !isFormData && options.body && typeof options.body === 'object'
        ? JSON.stringify(options.body)
        : options.body,
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.error || 'Đã xảy ra lỗi kết nối với máy chủ. Vui lòng thử lại.');
  }
  return data;
}
