import axios from 'axios';

const DEFAULT_API_BASE =
  typeof window !== 'undefined' &&
  !window.electronAPI &&
  window.location.protocol.startsWith('http')
    ? '/api'
    : 'http://127.0.0.1:5050/api';

let resolvedBaseUrl = DEFAULT_API_BASE;
let inMemoryToken = null;

export const api = axios.create({
  baseURL: DEFAULT_API_BASE,
  timeout: 30000,
});

export async function initializeApiClient() {
  if (window.electronAPI && typeof window.electronAPI.getAppInfo === 'function') {
    try {
      const info = await window.electronAPI.getAppInfo();
      if (info?.apiBaseUrl) {
        resolvedBaseUrl = info.apiBaseUrl;
        api.defaults.baseURL = resolvedBaseUrl;
      }
      const storedToken = await window.electronAPI.getAuthToken();
      if (storedToken) {
        inMemoryToken = storedToken;
      }
    } catch {
      // Fallback to default URL
    }
  } else {
    const localToken = localStorage.getItem('ledgerpro_token');
    if (localToken) {
      inMemoryToken = localToken;
    }
  }
  return { baseURL: resolvedBaseUrl, token: inMemoryToken };
}

export async function persistToken(token) {
  inMemoryToken = token || null;
  if (window.electronAPI && typeof window.electronAPI.setAuthToken === 'function') {
    if (token) {
      await window.electronAPI.setAuthToken(token);
    } else {
      await window.electronAPI.clearAuthToken();
    }
  } else {
    if (token) {
      localStorage.setItem('ledgerpro_token', token);
    } else {
      localStorage.removeItem('ledgerpro_token');
    }
  }
}

export function getStoredTokenSync() {
  return inMemoryToken;
}

api.interceptors.request.use((config) => {
  if (inMemoryToken) {
    config.headers.Authorization = `Bearer ${inMemoryToken}`;
  }
  return config;
});

api.interceptors.response.use(
  (response) => response,
  async (error) => {
    const status = error?.response?.status;
    if (status === 401 && inMemoryToken) {
      // Let AuthContext handle 401 session expiration cleanly
      window.dispatchEvent(new CustomEvent('ledgerpro:unauthorized'));
    }
    return Promise.reject(error);
  }
);

export function getApiErrorMessage(err, fallback = 'An unexpected error occurred.') {
  return (
    err?.response?.data?.message ||
    err?.message ||
    fallback
  );
}

export async function downloadAuthenticatedFile(url, params = {}, fallbackFilename = 'export.xlsx') {
  const response = await api.get(url, {
    params,
    responseType: 'blob',
  });
  const disposition = response.headers['content-disposition'] || '';
  const match = disposition.match(/filename="?([^"]+)"?/i);
  const filename = match ? match[1] : fallbackFilename;

  const blobUrl = window.URL.createObjectURL(new Blob([response.data]));
  const link = document.createElement('a');
  link.href = blobUrl;
  link.setAttribute('download', filename);
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.URL.revokeObjectURL(blobUrl);
}
