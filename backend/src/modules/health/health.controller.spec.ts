import { Test, TestingModule } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { Response } from 'express';
import { HealthController } from './health.controller';
import { PrismaService } from '../../common/database/prisma.service';
import { RedisService } from '../../common/redis/redis.service';

describe('HealthController', () => {
  let controller: HealthController;
  let prismaMock: { ping: jest.Mock };
  let redisMock: { ping: jest.Mock };

  beforeEach(async () => {
    prismaMock = { ping: jest.fn().mockResolvedValue(true) };
    redisMock = { ping: jest.fn().mockResolvedValue('PONG') };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [HealthController],
      providers: [
        { provide: PrismaService, useValue: prismaMock },
        { provide: RedisService, useValue: redisMock },
        {
          provide: ConfigService,
          useValue: { get: jest.fn().mockReturnValue('http://127.0.0.1:59999') },
        },
      ],
    }).compile();

    controller = module.get<HealthController>(HealthController);
  });

  it('returns ok on /health/live', () => {
    const result = controller.live();
    expect(result.status).toBe('ok');
    expect(result.service).toBe('everwise-backend');
  });

  it('returns ok when Postgres and Redis succeed even if AI sidecar is unavailable', async () => {
    const resMock = { status: jest.fn() } as unknown as Response;
    const result = await controller.ready(resMock);
    expect(result.status).toBe('ok');
    expect(result.dependencies.postgres.status).toBe('ok');
    expect(result.dependencies.redis.status).toBe('ok');
    expect(result.dependencies.aiService.status).toBe('unavailable');
    expect(resMock.status).not.toHaveBeenCalled();
  });

  it('sets 503 status when Postgres fails', async () => {
    prismaMock.ping.mockRejectedValueOnce(new Error('DB connection refused'));
    const resMock = { status: jest.fn() } as unknown as Response;
    const result = await controller.ready(resMock);
    expect(result.status).toBe('degraded');
    expect(result.dependencies.postgres.status).toBe('error');
    expect(resMock.status).toHaveBeenCalledWith(503);
  });
});
