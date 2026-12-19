import { Global, Module } from '@nestjs/common';
import { CashFlowController } from './cash-flow.controller';
import { CashFlowService } from './cash-flow.service';
import { FinanceBootstrapService } from './finance-bootstrap.service';

@Global()
@Module({
  controllers: [CashFlowController],
  providers: [FinanceBootstrapService, CashFlowService],
  exports: [FinanceBootstrapService, CashFlowService],
})
export class CashFlowModule {}
