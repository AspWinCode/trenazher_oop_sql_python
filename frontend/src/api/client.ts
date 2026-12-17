import axios from 'axios';
import { taskLoginHref } from '../services/taskAccess';

const BASE_URL = (import.meta.env.VITE_API_URL as string | undefined) || '/api';

const api = axios.create({
  baseURL: BASE_URL,
});

function endLocalSession() {
  localStorage.removeItem('token');
  localStorage.removeItem('refreshToken');
  localStorage.removeItem('user');
  const { pathname, search } = window.location;
  if (pathname !== '/login') {
    window.location.href = taskLoginHref(pathname + search, 'session-ended');
  }
}

let isRefreshing = false;
let failedQueue: Array<{ resolve: (v: any) => void; reject: (e: any) => void }> = [];

const processQueue = (error: any, token: string | null = null) => {
  failedQueue.forEach((p) => {
    if (error) p.reject(error);
    else p.resolve(token);
  });
  failedQueue = [];
};

api.interceptors.request.use((config) => {
  const token = localStorage.getItem('token');
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

api.interceptors.response.use(
  (r) => r,
  async (error) => {
    const originalRequest = error.config;
    if (error.response?.status === 401 && originalRequest) {
      // Don't intercept the login request itself — let LoginPage handle the error
      if (originalRequest.url?.includes('/auth/login')) {
        return Promise.reject(error);
      }
      const accessToken = localStorage.getItem('token');
      if (originalRequest._retry) {
        // A failed retry may belong to a session replaced in another tab.
        if (accessToken && originalRequest.headers?.Authorization === `Bearer ${accessToken}`) {
          endLocalSession();
        }
        return Promise.reject(error);
      }

      const refreshToken = localStorage.getItem('refreshToken');
      if (!refreshToken) {
        endLocalSession();
        return Promise.reject(error);
      }

      originalRequest._retry = true;
      if (isRefreshing) {
        return new Promise((resolve, reject) => {
          failedQueue.push({ resolve, reject });
        }).then((token) => {
          originalRequest.headers.Authorization = `Bearer ${token}`;
          return api(originalRequest);
        });
      }

      isRefreshing = true;

      try {
        const { data } = await axios.post(`${BASE_URL}/auth/refresh`, { refresh_token: refreshToken });
        // Ignore an in-flight refresh after explicit logout or a new login.
        if (localStorage.getItem('refreshToken') !== refreshToken) {
          const stale = new Error('Session changed while refreshing');
          processQueue(stale, null);
          return Promise.reject(stale);
        }
        localStorage.setItem('token', data.token);
        localStorage.setItem('refreshToken', data.refresh_token);
        processQueue(null, data.token);
        originalRequest.headers.Authorization = `Bearer ${data.token}`;
        return api(originalRequest);
      } catch (refreshError) {
        processQueue(refreshError, null);
        if (localStorage.getItem('refreshToken') === refreshToken) {
          endLocalSession();
        }
        return Promise.reject(refreshError);
      } finally {
        isRefreshing = false;
      }
    }
    return Promise.reject(error);
  }
);

export default api;
