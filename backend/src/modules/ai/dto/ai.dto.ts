import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { AiFeedbackType, AnomalyStatus, ForecastType } from '@prisma/client';
import { IsEnum, IsInt, IsNumber, IsOptional, IsString, IsUUID, Max, MaxLength, Min, MinLength } from 'class-validator';

export class CreateConversationDto {
  @ApiPropertyOptional({ example: 'Profit & Cash Flow Analysis' })
  @IsOptional()
  @IsString()
  @MaxLength(180)
  title?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  branchId?: string;
}

export class SendAiMessageDto {
  @ApiProperty({ example: 'How is my profit margin and cash balance this month?' })
  @IsString()
  @MinLength(2)
  @MaxLength(2000)
  message!: string;
}

export class MessageFeedbackDto {
  @ApiProperty({ enum: AiFeedbackType })
  @IsEnum(AiFeedbackType)
  feedback!: AiFeedbackType;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}

export class RefreshForecastDto {
  @ApiProperty({ enum: ForecastType })
  @IsEnum(ForecastType)
  forecastType!: ForecastType;

  @ApiPropertyOptional({ default: 30 })
  @IsOptional()
  @IsInt()
  @Min(7)
  @Max(180)
  horizonDays?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  branchId?: string;
}

export class UpdateAnomalyStatusDto {
  @ApiProperty({ enum: AnomalyStatus })
  @IsEnum(AnomalyStatus)
  status!: AnomalyStatus;
}

export class ScanAnomaliesDto {
  @ApiPropertyOptional({ default: 3.0 })
  @IsOptional()
  @IsNumber()
  @Min(1.5)
  @Max(10.0)
  zThreshold?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  branchId?: string;
}
