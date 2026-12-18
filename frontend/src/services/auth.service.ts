import { apiClient } from './apiClient';
import type { MeResponse, SessionItem, UserProfile } from '@/types/auth.types';

export interface AuthTokenPayload {
  accessToken: string;
  user: UserProfile;
}

export async function registerUser(input: {
  fullName: string;
  email: string;
  phone?: string;
  password: string;
}): Promise<AuthTokenPayload> {
  const res = await apiClient.post<AuthTokenPayload>('/auth/register', input);
  return res.data;
}

export async function loginUser(input: {
  email: string;
  password: string;
}): Promise<AuthTokenPayload> {
  const res = await apiClient.post<AuthTokenPayload>('/auth/login', input);
  return res.data;
}

export async function refreshSession(): Promise<AuthTokenPayload> {
  const res = await apiClient.post<AuthTokenPayload>('/auth/refresh');
  return res.data;
}

export async function logoutUser(): Promise<void> {
  await apiClient.post('/auth/logout');
}

export async function logoutAllSessions(): Promise<{ revokedCount: number }> {
  const res = await apiClient.post<{ revokedCount: number }>('/auth/logout-all');
  return res.data;
}

export async function fetchMe(): Promise<MeResponse> {
  const res = await apiClient.get<MeResponse>('/auth/me');
  return res.data;
}

export async function forgotPassword(email: string): Promise<{
  message: string;
  emailDeliveryConfigured: boolean;
}> {
  const res = await apiClient.post<{ message: string; emailDeliveryConfigured: boolean }>(
    '/auth/forgot-password',
    { email },
  );
  return res.data;
}

export async function resetPassword(input: {
  token: string;
  newPassword: string;
}): Promise<{ message: string }> {
  const res = await apiClient.post<{ message: string }>('/auth/reset-password', input);
  return res.data;
}

export async function listSessions(): Promise<SessionItem[]> {
  const res = await apiClient.get<SessionItem[]>('/auth/sessions');
  return res.data;
}

export async function revokeSession(sessionId: string): Promise<void> {
  await apiClient.delete(`/auth/sessions/${sessionId}`);
}
