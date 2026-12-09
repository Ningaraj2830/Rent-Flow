const API_BASE =
  import.meta.env.VITE_API_URL || "http://localhost:5000/api/v1";

let memoryCsrfToken = "";

export function setCsrfToken(token) {
  memoryCsrfToken = token || "";
}

function getCsrfToken() {
  if (memoryCsrfToken) return memoryCsrfToken;
  const match = document.cookie
    .split(";")
    .map((c) => c.trim())
    .find((c) => c.startsWith("rf_csrf="));
  return match ? decodeURIComponent(match.slice("rf_csrf=".length)) : "";
}

export class ApiError extends Error {
  constructor(message, status, code) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export async function apiRequest(path, options = {}) {
  const method = (options.method || "GET").toUpperCase();
  const headers = {
    ...(options.body instanceof FormData
      ? {}
      : { "Content-Type": "application/json" }),
    ...(options.headers || {}),
  };

  if (!["GET", "HEAD", "OPTIONS"].includes(method)) {
    const csrf = getCsrfToken();
    if (csrf) headers["X-CSRF-Token"] = csrf;
  }

  const res = await fetch(`${API_BASE}${path}`, {
    ...options,
    method,
    headers,
    credentials: "include",
  });

  if (options.rawResponse) {
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw new ApiError(data.error || "Request failed", res.status, data.code);
    }
    return res;
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new ApiError(
      data.error || `Request failed (${res.status})`,
      res.status,
      data.code || "ERROR"
    );
  }
  return data;
}

export function getApiBase() {
  return API_BASE;
}
