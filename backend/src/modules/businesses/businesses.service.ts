import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AuditService } from '../../common/audit/audit.service';
import { PrismaService } from '../../common/database/prisma.service';
import { RbacBootstrapService } from '../../common/services/rbac-bootstrap.service';
import { AccountingEngineService } from '../accounting/accounting-engine.service';
import { FinanceBootstrapService } from '../cash-flow/finance-bootstrap.service';
import {
  CreateBusinessDto,
  CreateTaxConfigDto,
  OnboardingStepDto,
  OnboardingStepName,
  TaxPreset,
  UpdateBusinessDto,
  UpdateTaxConfigDto,
} from './dto/business.dto';

@Injectable()
export class BusinessesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
    private readonly rbacBootstrap: RbacBootstrapService,
    private readonly accountingEngine: AccountingEngineService,
    private readonly financeBootstrap: FinanceBootstrapService,
  ) {}

  async listForUser(userId: string) {
    const memberships = await this.prisma.businessMember.findMany({
      where: {
        userId,
        status: 'ACTIVE',
        business: { deletedAt: null },
      },
      include: {
        business: {
          include: { settings: true },
        },
        role: { select: { id: true, code: true, name: true } },
      },
      orderBy: { joinedAt: 'asc' },
    });

    return memberships.map((m) => ({
      memberId: m.id,
      role: m.role,
      allBranches: m.allBranches,
      business: m.business,
    }));
  }

  async create(userId: string, dto: CreateBusinessDto) {
    await this.rbacBootstrap.ensureSeeded();
    const ownerRole = await this.prisma.role.findFirst({
      where: { businessId: null, code: 'OWNER', isSystem: true },
    });
    if (!ownerRole) {
      throw new Error('System OWNER role is missing.');
    }

    const created = await this.prisma.$transaction(async (tx) => {
      const business = await tx.business.create({
        data: {
          name: dto.name.trim(),
          businessType: dto.businessType.trim(),
          registrationNo: dto.registrationNo?.trim() || null,
          tinNumber: dto.tinNumber?.trim() || null,
          countryCode: dto.countryCode?.trim().toUpperCase() || 'ET',
          baseCurrency: dto.baseCurrency?.trim().toUpperCase() || 'ETB',
          timezone: dto.timezone?.trim() || 'Africa/Addis_Ababa',
          fiscalYearStartMonth: dto.fiscalYearStartMonth ?? 7,
        },
      });

      const settings = await tx.businessSettings.create({
        data: {
          businessId: business.id,
          defaultLocale: 'en',
          calendarDisplay: 'GREGORIAN',
        },
      });

      const hqBranch = await tx.branch.create({
        data: {
          businessId: business.id,
          code: 'HQ',
          name: dto.hqBranchName?.trim() || 'Main Branch',
          city: dto.city?.trim() || null,
          region: dto.region?.trim() || null,
          address: dto.address?.trim() || null,
          phone: dto.phone?.trim() || null,
          isHeadquarters: true,
          isActive: true,
        },
      });

      await tx.businessMember.create({
        data: {
          businessId: business.id,
          userId,
          roleId: ownerRole.id,
          allBranches: true,
          status: 'ACTIVE',
        },
      });

      if (dto.taxPreset === TaxPreset.VAT_15) {
        await tx.taxConfiguration.create({
          data: {
            businessId: business.id,
            name: 'Standard VAT (15%)',
            taxType: 'VAT',
            ratePercent: new Prisma.Decimal('15.0000'),
            isInclusiveDefault: false,
            effectiveFrom: new Date(),
            appliesToBusinessType: business.businessType,
          },
        });
      } else if (dto.taxPreset === TaxPreset.TOT_2) {
        await tx.taxConfiguration.create({
          data: {
            businessId: business.id,
            name: 'Turnover Tax (2%)',
            taxType: 'TOT',
            ratePercent: new Prisma.Decimal('2.0000'),
            isInclusiveDefault: false,
            effectiveFrom: new Date(),
            appliesToBusinessType: business.businessType,
          },
        });
      }

      // Seed default 30-account Ethiopian SME Chart of Accounts & active fiscal year periods
      await this.accountingEngine.seedDefaultChartOfAccounts(tx, business.id);
      await this.accountingEngine.ensureCurrentFiscalYearPeriods(
        tx,
        business.id,
        business.fiscalYearStartMonth,
      );
      await this.financeBootstrap.seedBusinessFinanceDefaults(
        tx,
        business.id,
        business.baseCurrency,
      );

      return { business, settings, hqBranch };
    });

    await this.auditService.log({
      businessId: created.business.id,
      actorUserId: userId,
      action: 'BUSINESS_CREATED',
      entityType: 'business',
      entityId: created.business.id,
      afterJson: {
        name: created.business.name,
        businessType: created.business.businessType,
        baseCurrency: created.business.baseCurrency,
      },
    });

    return created;
  }

  async getById(businessId: string) {
    const business = await this.prisma.business.findFirst({
      where: { id: businessId, deletedAt: null },
      include: {
        settings: true,
        branches: { where: { deletedAt: null }, orderBy: { createdAt: 'asc' } },
        taxConfigs: { orderBy: { createdAt: 'desc' } },
      },
    });
    if (!business) {
      throw new NotFoundException('Business not found.');
    }
    return business;
  }

  async update(businessId: string, actorUserId: string, dto: UpdateBusinessDto) {
    const existing = await this.prisma.business.findFirst({
      where: { id: businessId, deletedAt: null },
      include: { settings: true },
    });
    if (!existing) {
      throw new NotFoundException('Business not found.');
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      const business = await tx.business.update({
        where: { id: businessId },
        data: {
          name: dto.name?.trim(),
          businessType: dto.businessType?.trim(),
          registrationNo: dto.registrationNo !== undefined ? dto.registrationNo?.trim() || null : undefined,
          tinNumber: dto.tinNumber !== undefined ? dto.tinNumber?.trim() || null : undefined,
          timezone: dto.timezone?.trim(),
          fiscalYearStartMonth: dto.fiscalYearStartMonth,
        },
      });

      const settings = await tx.businessSettings.upsert({
        where: { businessId },
        update: {
          defaultLocale: dto.defaultLocale,
          calendarDisplay: dto.calendarDisplay,
        },
        create: {
          businessId,
          defaultLocale: dto.defaultLocale ?? 'en',
          calendarDisplay: dto.calendarDisplay ?? 'GREGORIAN',
        },
      });

      return { business, settings };
    });

    await this.auditService.log({
      businessId,
      actorUserId,
      action: 'BUSINESS_UPDATED',
      entityType: 'business',
      entityId: businessId,
      beforeJson: { name: existing.name, timezone: existing.timezone },
      afterJson: { name: updated.business.name, timezone: updated.business.timezone },
    });

    return updated;
  }

  async saveOnboardingStep(businessId: string, actorUserId: string, dto: OnboardingStepDto) {
    const business = await this.prisma.business.findFirst({
      where: { id: businessId, deletedAt: null },
      include: { settings: true },
    });
    if (!business) {
      throw new NotFoundException('Business not found.');
    }

    const currentDraft =
      (business.settings?.onboardingDraftJson as Record<string, unknown> | null) ?? {};
    const stepHistory =
      (currentDraft.steps as Record<string, unknown> | undefined) ?? {};

    stepHistory[dto.step] = {
      skipped: Boolean(dto.skip),
      updatedAt: new Date().toISOString(),
      ...(dto.payload ? { data: dto.payload } : {}),
    };

    const nextDraft = {
      ...currentDraft,
      lastStep: dto.step,
      steps: stepHistory,
    };

    await this.prisma.$transaction(async (tx) => {
      if (!dto.skip && dto.payload) {
        if (dto.step === OnboardingStepName.PERSONAL) {
          const fullName =
            typeof dto.payload.fullName === 'string' ? dto.payload.fullName.trim() : undefined;
          const phone = typeof dto.payload.phone === 'string' ? dto.payload.phone.trim() : undefined;
          if (fullName || phone !== undefined) {
            await tx.user.update({
              where: { id: actorUserId },
              data: {
                ...(fullName ? { fullName } : {}),
                ...(phone !== undefined ? { phone: phone || null } : {}),
              },
            });
          }
        }

        if (dto.step === OnboardingStepName.BRANCH) {
          const hq = await tx.branch.findFirst({
            where: { businessId, isHeadquarters: true, deletedAt: null },
          });
          if (hq) {
            await tx.branch.update({
              where: { id: hq.id },
              data: {
                name:
                  typeof dto.payload.name === 'string' && dto.payload.name.trim()
                    ? dto.payload.name.trim()
                    : hq.name,
                city: typeof dto.payload.city === 'string' ? dto.payload.city.trim() || null : hq.city,
                region:
                  typeof dto.payload.region === 'string' ? dto.payload.region.trim() || null : hq.region,
                address:
                  typeof dto.payload.address === 'string'
                    ? dto.payload.address.trim() || null
                    : hq.address,
              },
            });
          }
        }

        if (dto.step === OnboardingStepName.TAX && typeof dto.payload.preset === 'string') {
          const existingCount = await tx.taxConfiguration.count({ where: { businessId } });
          if (existingCount === 0 && dto.payload.preset === TaxPreset.VAT_15) {
            await tx.taxConfiguration.create({
              data: {
                businessId,
                name: 'Standard VAT (15%)',
                taxType: 'VAT',
                ratePercent: new Prisma.Decimal('15.0000'),
                isInclusiveDefault: Boolean(dto.payload.isInclusiveDefault),
                effectiveFrom: new Date(),
                appliesToBusinessType: business.businessType,
              },
            });
          } else if (existingCount === 0 && dto.payload.preset === TaxPreset.TOT_2) {
            await tx.taxConfiguration.create({
              data: {
                businessId,
                name: 'Turnover Tax (2%)',
                taxType: 'TOT',
                ratePercent: new Prisma.Decimal('2.0000'),
                isInclusiveDefault: Boolean(dto.payload.isInclusiveDefault),
                effectiveFrom: new Date(),
                appliesToBusinessType: business.businessType,
              },
            });
          }
        }
      }

      await tx.businessSettings.upsert({
        where: { businessId },
        update: { onboardingDraftJson: nextDraft as Prisma.InputJsonValue },
        create: { businessId, onboardingDraftJson: nextDraft as Prisma.InputJsonValue },
      });

      if (dto.step === OnboardingStepName.COMPLETE) {
        await tx.business.update({
          where: { id: businessId },
          data: { onboardingCompleted: true },
        });
      }
    });

    await this.auditService.log({
      businessId,
      actorUserId,
      action: 'BUSINESS_ONBOARDING_STEP',
      entityType: 'business',
      entityId: businessId,
      afterJson: { step: dto.step, skip: Boolean(dto.skip) },
    });

    return this.getById(businessId);
  }

  async listTaxConfigs(businessId: string) {
    return this.prisma.taxConfiguration.findMany({
      where: { businessId },
      orderBy: [{ isActive: 'desc' }, { effectiveFrom: 'desc' }],
    });
  }

  async createTaxConfig(businessId: string, actorUserId: string, dto: CreateTaxConfigDto) {
    const rate = new Prisma.Decimal(dto.ratePercent);
    if (rate.lessThan(0) || rate.greaterThan(100)) {
      throw new BadRequestException('ratePercent must be between 0 and 100.');
    }

    const created = await this.prisma.taxConfiguration.create({
      data: {
        businessId,
        name: dto.name.trim(),
        taxType: dto.taxType,
        ratePercent: rate,
        isInclusiveDefault: dto.isInclusiveDefault ?? false,
        effectiveFrom: new Date(dto.effectiveFrom),
        effectiveTo: dto.effectiveTo ? new Date(dto.effectiveTo) : null,
        appliesToBusinessType: dto.appliesToBusinessType?.trim() || null,
      },
    });

    await this.auditService.log({
      businessId,
      actorUserId,
      action: 'TAX_CONFIG_CREATED',
      entityType: 'tax_configuration',
      entityId: created.id,
      afterJson: { name: created.name, taxType: created.taxType, ratePercent: created.ratePercent.toString() },
    });

    return created;
  }

  async updateTaxConfig(
    businessId: string,
    taxId: string,
    actorUserId: string,
    dto: UpdateTaxConfigDto,
  ) {
    const existing = await this.prisma.taxConfiguration.findFirst({
      where: { id: taxId, businessId },
    });
    if (!existing) {
      throw new NotFoundException('Tax configuration not found.');
    }

    const updated = await this.prisma.taxConfiguration.update({
      where: { id: taxId },
      data: {
        name: dto.name?.trim(),
        ratePercent: dto.ratePercent ? new Prisma.Decimal(dto.ratePercent) : undefined,
        isInclusiveDefault: dto.isInclusiveDefault,
        isActive: dto.isActive,
      },
    });

    await this.auditService.log({
      businessId,
      actorUserId,
      action: 'TAX_CONFIG_UPDATED',
      entityType: 'tax_configuration',
      entityId: taxId,
      afterJson: { name: updated.name, isActive: updated.isActive },
    });

    return updated;
  }

  async listAuditLogs(businessId: string, page = 1, limit = 25) {
    const take = Math.min(Math.max(limit, 1), 100);
    const skip = (Math.max(page, 1) - 1) * take;
    const [items, totalItems] = await Promise.all([
      this.prisma.auditLog.findMany({
        where: { businessId },
        include: {
          actorUser: { select: { id: true, fullName: true, email: true } },
        },
        orderBy: { createdAt: 'desc' },
        skip,
        take,
      }),
      this.prisma.auditLog.count({ where: { businessId } }),
    ]);

    return {
      data: items,
      meta: {
        page,
        limit: take,
        totalItems,
        totalPages: Math.ceil(totalItems / take) || 1,
      },
    };
  }
}
