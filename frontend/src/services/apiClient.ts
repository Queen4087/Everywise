import axios, { AxiosError, InternalAxiosRequestConfig } from 'axios';

const baseURL = import.meta.env.VITE_API_BASE_URL || '/api/v1';

let accessTokenGetter: () => string | null = () => null;
let businessIdGetter: () => string | null = () => null;
let refreshHandler: (() => Promise<string | null>) | null = null;

export function configureApiAuth(options: {
  getAccessToken: () => string | null;
  getBusinessId: () => string | null;
  onRefreshToken: () => Promise<string | null>;
}) {
  accessTokenGetter = options.getAccessToken;
  businessIdGetter = options.getBusinessId;
  refreshHandler = options.onRefreshToken;
}

export const apiClient = axios.create({
  baseURL,
  withCredentials: true,
  headers: {
    'Content-Type': 'application/json',
  },
  timeout: 15000,
});

apiClient.interceptors.request.use((config) => {
  const token = accessTokenGetter();
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  const businessId = businessIdGetter();
  if (businessId && !config.headers['X-Business-Id']) {
    config.headers['X-Business-Id'] = businessId;
  }
  return config;
});

interface RetryConfig extends InternalAxiosRequestConfig {
  _retry?: boolean;
}

let inFlightRefresh: Promise<string | null> | null = null;

apiClient.interceptors.response.use(
  (response) => response,
  async (error: AxiosError) => {
    const originalRequest = error.config as RetryConfig | undefined;
    if (
      error.response?.status === 401 &&
      originalRequest &&
      !originalRequest._retry &&
      refreshHandler &&
      !originalRequest.url?.includes('/auth/login') &&
      !originalRequest.url?.includes('/auth/register') &&
      !originalRequest.url?.includes('/auth/refresh')
    ) {
      originalRequest._retry = true;
      try {
        if (!inFlightRefresh) {
          inFlightRefresh = refreshHandler().finally(() => {
            inFlightRefresh = null;
          });
        }
        const nextToken = await inFlightRefresh;
        if (nextToken) {
          originalRequest.headers.Authorization = `Bearer ${nextToken}`;
          return apiClient(originalRequest);
        }
      } catch {
        return Promise.reject(error);
      }
    }
    return Promise.reject(error);
  },
);

export function extractApiErrorMessage(error: unknown, fallback = 'Request failed.'): string {
  if (axios.isAxiosError(error)) {
    const data = error.response?.data as { message?: string } | undefined;
    if (data?.message) return data.message;
  }
  if (error instanceof Error) return error.message;
  return fallback;
}
