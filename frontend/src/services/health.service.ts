import { apiClient } from './apiClient';

export interface DependencyHealth {
  status: 'ok' | 'error' | 'unavailable';
  latencyMs?: number;
  detail?: string;
}

export interface ReadinessResponse {
  status: 'ok' | 'degraded';
  service: string;
  version: string;
  dependencies: {
    postgres: DependencyHealth;
    redis: DependencyHealth;
    aiService: DependencyHealth;
  };
  timestamp: string;
}

export async function fetchBackendReadiness(): Promise<ReadinessResponse> {
  const response = await apiClient.get<ReadinessResponse>('/health/ready');
  return response.data;
}
