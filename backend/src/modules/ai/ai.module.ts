import { Module } from '@nestjs/common';
import { DashboardModule } from '../dashboard/dashboard.module';
import { ReportsModule } from '../reports/reports.module';
import { AiController } from './ai.controller';
import { AiService } from './ai.service';

@Module({
  imports: [DashboardModule, ReportsModule],
  controllers: [AiController],
  providers: [AiService],
})
export class AiModule {}
