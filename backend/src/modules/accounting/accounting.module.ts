import { Global, Module } from '@nestjs/common';
import { AccountingController } from './accounting.controller';
import { AccountingEngineService } from './accounting-engine.service';
import { AccountingService } from './accounting.service';

@Global()
@Module({
  controllers: [AccountingController],
  providers: [AccountingEngineService, AccountingService],
  exports: [AccountingEngineService, AccountingService],
})
export class AccountingModule {}
