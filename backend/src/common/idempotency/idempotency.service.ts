import {
  BadRequestException,
  ConflictException,
  Injectable,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../database/prisma.service';
import { sha256Hex } from '../utils/crypto.utils';

export interface IdempotentResult<T> {
  status: number;
  body: T;
  replayed: boolean;
}

const IDEMPOTENCY_TTL_HOURS = 48;

function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalJson(item)).join(',')}]`;
  }
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  return `{${keys
    .map((key) => `${JSON.stringify(key)}:${canonicalJson(obj[key])}`)
    .join(',')}}`;
}

@Injectable()
export class IdempotencyService {
  constructor(private readonly prisma: PrismaService) {}

  requireKey(rawHeader: string | string[] | undefined): string {
    const key = Array.isArray(rawHeader) ? rawHeader[0] : rawHeader;
    const trimmed = key?.trim() ?? '';
    if (!trimmed) {
      throw new BadRequestException({
        errorCode: 'IDEMPOTENCY_KEY_REQUIRED',
        message: 'Idempotency-Key header is required for posting endpoints.',
      });
    }
    if (trimmed.length < 8 || trimmed.length > 128) {
      throw new BadRequestException({
        errorCode: 'INVALID_IDEMPOTENCY_KEY',
        message: 'Idempotency-Key must be between 8 and 128 characters.',
      });
    }
    return trimmed;
  }

  async execute<T>(params: {
    businessId: string;
    endpoint: string;
    key: string;
    payload: unknown;
    successStatus: number;
    handler: () => Promise<T>;
  }): Promise<IdempotentResult<T>> {
    const requestHash = sha256Hex(canonicalJson(params.payload));

    const existing = await this.prisma.idempotencyKey.findUnique({
      where: {
        businessId_endpoint_key: {
          businessId: params.businessId,
          endpoint: params.endpoint,
          key: params.key,
        },
      },
    });

    if (existing) {
      if (existing.requestHash !== requestHash) {
        throw new ConflictException({
          errorCode: 'IDEMPOTENCY_KEY_CONFLICT',
          message:
            'This Idempotency-Key was already used with a different request payload.',
        });
      }
      return {
        status: existing.responseStatus,
        body: existing.responseBody as unknown as T,
        replayed: true,
      };
    }

    const result = await params.handler();
    const expiresAt = new Date(
      Date.now() + IDEMPOTENCY_TTL_HOURS * 60 * 60 * 1000,
    );

    try {
      await this.prisma.idempotencyKey.create({
        data: {
          businessId: params.businessId,
          endpoint: params.endpoint,
          key: params.key,
          requestHash,
          responseStatus: params.successStatus,
          responseBody: JSON.parse(JSON.stringify(result)) as Prisma.InputJsonValue,
          expiresAt,
        },
      });
    } catch (error) {
      // Handle rare concurrent race where another request finished storing the same key first
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        const stored = await this.prisma.idempotencyKey.findUnique({
          where: {
            businessId_endpoint_key: {
              businessId: params.businessId,
              endpoint: params.endpoint,
              key: params.key,
            },
          },
        });
        if (stored && stored.requestHash === requestHash) {
          return {
            status: stored.responseStatus,
            body: stored.responseBody as unknown as T,
            replayed: true,
          };
        }
        throw new ConflictException({
          errorCode: 'IDEMPOTENCY_KEY_CONFLICT',
          message:
            'This Idempotency-Key was already used with a different request payload.',
        });
      }
      throw error;
    }

    return {
      status: params.successStatus,
      body: result,
      replayed: false,
    };
  }
}
