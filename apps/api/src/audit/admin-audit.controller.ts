import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { Type } from 'class-transformer';
import { IsInt, IsOptional, IsString, Max, MaxLength, Min, MinLength } from 'class-validator';
import type { AdminAuditLogListResponse } from '@revendo/contracts';
import { SessionAuthGuard } from '../auth/session-auth.guard';
import { RequireCapabilities } from '../authorization/capabilities.decorator';
import { CapabilitiesGuard } from '../authorization/capabilities.guard';
import { AuditService } from './audit.service';

export class AdminListAuditLogsQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  pageSize?: number;

  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  entityType?: string;

  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  action?: string;

  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(30)
  actorId?: string;
}

@Controller('admin/audit')
@UseGuards(SessionAuthGuard, CapabilitiesGuard)
@RequireCapabilities('ADMIN')
export class AdminAuditController {
  constructor(private readonly auditService: AuditService) {}

  @Get()
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  listAuditLogs(@Query() query: AdminListAuditLogsQueryDto): Promise<AdminAuditLogListResponse> {
    return this.auditService.listAuditLogsAdmin(query);
  }
}
