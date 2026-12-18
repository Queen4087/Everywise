import { Module } from '@nestjs/common';
import { RbacBootstrapService } from '../../common/services/rbac-bootstrap.service';
import { BusinessesController } from './businesses.controller';
import { BusinessesService } from './businesses.service';

@Module({
  controllers: [BusinessesController],
  providers: [BusinessesService, RbacBootstrapService],
  exports: [BusinessesService, RbacBootstrapService],
})
export class BusinessesModule {}
