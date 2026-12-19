import { Injectable } from '@nestjs/common';
import {
  DEFAULT_FINANCIAL_ACCOUNTS,
  DEFAULT_PAYMENT_METHODS,
  DEFAULT_TRANSACTION_CATEGORIES,
} from '../../common/constants/finance.constants';
import { PrismaTx } from '../accounting/accounting-engine.service';

@Injectable()
export class FinanceBootstrapService {
  /**
   * Idempotently seed default Ethiopian SME transaction categories, financial accounts
   * (Cash, CBE Bank, Telebirr, CBE Birr), and payment methods for a business.
   * Requires default Chart of Accounts to already exist in the same transaction.
   */
  async seedBusinessFinanceDefaults(
    tx: PrismaTx,
    businessId: string,
    currency = 'ETB',
  ): Promise<{
    categoriesCreated: number;
    financialAccountsCreated: number;
    paymentMethodsCreated: number;
  }> {
    const accounts = await tx.account.findMany({
      where: { businessId },
      select: { id: true, code: true },
    });
    const acctByCode = new Map(accounts.map((a) => [a.code, a.id]));

    let categoriesCreated = 0;
    for (const tpl of DEFAULT_TRANSACTION_CATEGORIES) {
      const glId = acctByCode.get(tpl.glAccountCode);
      if (!glId) continue;
      const existing = await tx.transactionCategory.findUnique({
        where: {
          businessId_kind_name: { businessId, kind: tpl.kind, name: tpl.name },
        },
        select: { id: true },
      });
      if (!existing) {
        await tx.transactionCategory.create({
          data: {
            businessId,
            name: tpl.name,
            kind: tpl.kind,
            defaultAccountId: glId,
            isSystem: true,
            isActive: true,
          },
        });
        categoriesCreated += 1;
      }
    }

    let financialAccountsCreated = 0;
    const finAccountByName = new Map<string, string>();
    const existingFinAccounts = await tx.financialAccount.findMany({
      where: { businessId },
      select: { id: true, name: true },
    });
    for (const fa of existingFinAccounts) {
      finAccountByName.set(fa.name, fa.id);
    }

    for (const tpl of DEFAULT_FINANCIAL_ACCOUNTS) {
      const existingId = finAccountByName.get(tpl.name);
      if (existingId) continue;
      const glId = acctByCode.get(tpl.glAccountCode);
      if (!glId) continue;
      const created = await tx.financialAccount.create({
        data: {
          businessId,
          name: tpl.name,
          accountType: tpl.accountType,
          providerName: tpl.providerName,
          currency,
          glAccountId: glId,
          isActive: true,
        },
        select: { id: true, name: true },
      });
      finAccountByName.set(created.name, created.id);
      financialAccountsCreated += 1;
    }

    let paymentMethodsCreated = 0;
    for (const tpl of DEFAULT_PAYMENT_METHODS) {
      const existing = await tx.paymentMethod.findUnique({
        where: { businessId_name: { businessId, name: tpl.name } },
        select: { id: true },
      });
      if (!existing) {
        await tx.paymentMethod.create({
          data: {
            businessId,
            name: tpl.name,
            methodType: tpl.methodType,
            defaultFinancialAccountId: finAccountByName.get(tpl.defaultFinancialAccountName) ?? null,
            isActive: true,
          },
        });
        paymentMethodsCreated += 1;
      }
    }

    return { categoriesCreated, financialAccountsCreated, paymentMethodsCreated };
  }
}
