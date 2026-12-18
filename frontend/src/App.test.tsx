import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { App } from './App';
import { formatCurrency } from './lib/format';
import * as healthService from './services/health.service';

describe('Everwise Frontend Foundation', () => {
  it('formats ETB currency accurately without float rounding issues', () => {
    expect(formatCurrency('450000.0000', 'ETB')).toBe('ETB 450,000.00');
    expect(formatCurrency('85000.125', 'ETB')).toBe('ETB 85,000.13');
  });

  it('renders Everwise foundation shell and live health status', async () => {
    vi.spyOn(healthService, 'fetchBackendReadiness').mockResolvedValue({
      status: 'ok',
      service: 'everwise-backend',
      version: '0.1.0',
      dependencies: {
        postgres: { status: 'ok', latencyMs: 4 },
        redis: { status: 'ok', latencyMs: 2 },
        aiService: { status: 'ok', latencyMs: 9 },
      },
      timestamp: '2026-12-18T00:00:00.000Z',
    });

    render(<App />);
    expect(screen.getByText('Make every business decision smarter.')).toBeInTheDocument();
    expect(await screen.findByText('NestJS Core API')).toBeInTheDocument();
    expect(screen.getByText('PostgreSQL')).toBeInTheDocument();
  });
});
