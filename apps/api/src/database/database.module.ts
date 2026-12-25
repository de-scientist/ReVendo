import { Module } from '@nestjs/common';
import { PrismaService } from './prisma.service';

/**
 * Provides a single shared PrismaService instance for feature modules.
 * Modules that need database access should import DatabaseModule explicitly.
 */
@Module({
  providers: [PrismaService],
  exports: [PrismaService],
})
export class DatabaseModule {}
