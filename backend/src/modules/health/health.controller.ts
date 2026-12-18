import { Controller, Get, HttpStatus, Res } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Response } from 'express';
import { Public } from '../../common/decorators/auth.decorators';
import { PrismaService } from '../../common/database/prisma.service';
import { RedisService } from '../../common/redis/redis.service';

interface DependencyStatus {
  status: 'ok' | 'error' | 'unavailable';
  latencyMs?: number;
  detail?: string;
}

@ApiTags('Health')
@Public()
@Controller('health')
export class HealthController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly configService: ConfigService,
  ) {}

  @Get('live')
  @ApiOperation({ summary: 'Liveness probe for Everwise Core API' })
  live() {
    return {
      status: 'ok',
      service: 'everwise-backend',
      timestamp: new Date().toISOString(),
    };
  }

  @Get('ready')
  @ApiOperation({ summary: 'Readiness probe verifying PostgreSQL, Redis, and AI Service' })
  async ready(@Res({ passthrough: true }) res: Response) {
    const postgres = await this.checkPostgres();
    const redis = await this.checkRedis();
    const aiService = await this.checkAiService();

    const coreHealthy = postgres.status === 'ok' && redis.status === 'ok';
    if (!coreHealthy) {
      res.status(HttpStatus.SERVICE_UNAVAILABLE);
    }

    return {
      status: coreHealthy ? 'ok' : 'degraded',
      service: 'everwise-backend',
      version: '0.1.0',
      dependencies: {
        postgres,
        redis,
        aiService,
      },
      timestamp: new Date().toISOString(),
    };
  }

  private async checkPostgres(): Promise<DependencyStatus> {
    const start = Date.now();
    try {
      await this.prisma.ping();
      return { status: 'ok', latencyMs: Date.now() - start };
    } catch (error) {
      return {
        status: 'error',
        detail: error instanceof Error ? error.message : 'PostgreSQL unreachable',
      };
    }
  }

  private async checkRedis(): Promise<DependencyStatus> {
    const start = Date.now();
    try {
      const pong = await this.redis.ping();
      return { status: pong === 'PONG' ? 'ok' : 'error', latencyMs: Date.now() - start };
    } catch (error) {
      return {
        status: 'error',
        detail: error instanceof Error ? error.message : 'Redis unreachable',
      };
    }
  }

  private async checkAiService(): Promise<DependencyStatus> {
    const baseUrl = this.configService.get<string>('AI_SERVICE_URL', 'http://localhost:8000');
    const start = Date.now();
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 1500);
    try {
      const response = await fetch(`${baseUrl}/health/ready`, { signal: controller.signal });
      if (!response.ok) {
        return { status: 'unavailable', detail: `HTTP ${response.status}` };
      }
      return { status: 'ok', latencyMs: Date.now() - start };
    } catch {
      return { status: 'unavailable', detail: 'AI sidecar not reachable' };
    } finally {
      clearTimeout(timeout);
    }
  }
}
