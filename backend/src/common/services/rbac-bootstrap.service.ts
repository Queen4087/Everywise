import { Injectable, OnModuleInit } from '@nestjs/common';
import { PrismaService } from '../database/prisma.service';
import { seedRbacBaseline } from '../../../prisma/seed';

@Injectable()
export class RbacBootstrapService implements OnModuleInit {
  constructor(private readonly prisma: PrismaService) {}

  async onModuleInit(): Promise<void> {
    await this.ensureSeeded();
  }

  async ensureSeeded(): Promise<void> {
    const count = await this.prisma.role.count({ where: { businessId: null, isSystem: true } });
    if (count < 5) {
      await seedRbacBaseline(this.prisma);
    }
  }
}
