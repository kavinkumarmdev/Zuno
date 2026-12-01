import { Injectable, OnModuleInit, OnModuleDestroy, Logger } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { ConfigService } from '@nestjs/config';
import * as fs from 'fs';
import * as path from 'path';

@Injectable()
export class NeonPrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(NeonPrismaService.name);
  private isDbConnected = false;

  constructor(configService: ConfigService) {
    const dbUrl =
      configService.get<string>('DATABASE_URL') ||
      configService.get<string>('NEON_DATABASE_URL') ||
      process.env.DATABASE_URL ||
      process.env.NEON_DATABASE_URL ||
      'postgresql://postgres:postgres@localhost:5432/zuno_erp?schema=public';

    super({
      datasources: {
        db: {
          url: dbUrl,
        },
      },
      log: ['warn'],
    });
  }

  get isConnected(): boolean {
    return this.isDbConnected;
  }

  async onModuleInit() {
    try {
      await this.$connect();
      this.isDbConnected = true;
      this.logger.log('Connected to Neon Operational PostgreSQL database successfully');

      // Auto-migrate: verify clean V2 schema tables/columns exist (handles fresh DBs and legacy 243-table DBs)
      try {
        const tenantCodeCheck: any = await this.$queryRawUnsafe(`
          SELECT 1 FROM information_schema.columns
          WHERE table_schema = 'public' AND table_name = 'tb_tenant' AND column_name = 'code'
          LIMIT 1;
        `);
        const payrollCheck: any = await this.$queryRawUnsafe(`
          SELECT 1 FROM information_schema.tables
          WHERE table_schema = 'public' AND table_name = 'tb_payroll_record'
          LIMIT 1;
        `);
        const aiTrainerCheck: any = await this.$queryRawUnsafe(`
          SELECT 1 FROM information_schema.tables
          WHERE table_schema = 'public' AND table_name = 'tb_ai_training_example'
          LIMIT 1;
        `);

        const hasLegacySchema =
          (!tenantCodeCheck || tenantCodeCheck.length === 0) ||
          (!payrollCheck || payrollCheck.length === 0) ||
          (!aiTrainerCheck || aiTrainerCheck.length === 0);

        if (hasLegacySchema) {
          this.logger.log('Database tables missing or outdated. Auto-applying clean AI-driven ERP & HR schema...');
          const legacyTenant: any = await this.$queryRawUnsafe(`
            SELECT 1 FROM information_schema.tables
            WHERE table_schema = 'public' AND table_name = 'tb_tenant'
            LIMIT 1;
          `);
          if (legacyTenant && legacyTenant.length > 0 && (!tenantCodeCheck || tenantCodeCheck.length === 0)) {
            this.logger.warn('Detected legacy 243-table schema; resetting public schema to clean AI ERP tables...');
            await this.$executeRawUnsafe(`DROP SCHEMA public CASCADE`);
            await this.$executeRawUnsafe(`CREATE SCHEMA public`);
          }
          await this.applyInitialSchema();
        } else {
          this.logger.log('Verified clean AI ERP PostgreSQL database tables.');
        }
      } catch (checkErr: any) {
        this.logger.debug(`Table check notice: ${checkErr.message}`);
      }
    } catch (err: any) {
      this.isDbConnected = false;
      this.logger.warn(`Neon DB connection deferred or offline for local build: ${err.message}`);
    }
  }

  private async applyInitialSchema() {
    const candidatePaths = [
      path.resolve(process.cwd(), 'database/main/migrations/001_initial_ai_erp_schema.sql'),
      path.resolve(process.cwd(), '../../database/main/migrations/001_initial_ai_erp_schema.sql'),
      path.resolve(__dirname, '../../../../database/main/migrations/001_initial_ai_erp_schema.sql'),
    ];
    const sqlPath = candidatePaths.find((p) => fs.existsSync(p));
    if (sqlPath) {
      try {
        const rawSql = fs.readFileSync(sqlPath, 'utf-8');
        const cleaned = rawSql
          .split(/\r?\n/)
          .filter((line) => !line.trim().startsWith('--'))
          .join('\n');
        const statements = cleaned
          .split(';')
          .map((s) => s.trim())
          .filter((s) => s.length > 0);
        for (const stmt of statements) {
          await this.$executeRawUnsafe(stmt);
        }
        this.logger.log(`✅ Successfully applied ${statements.length} SQL statements for clean AI ERP & HR tables!`);
      } catch (err: any) {
        this.logger.error(`Failed to apply initial database schema: ${err.message}`);
      }
    } else {
      this.logger.warn('001_initial_ai_erp_schema.sql migration file not found in search paths.');
    }
  }

  async onModuleDestroy() {
    await this.$disconnect();
    this.logger.log('Disconnected from Neon Operational database');
  }

  /**
   * Health verification check for Neon DB
   */
  async checkHealth(): Promise<{ status: string; latencyMs: number }> {
    const start = Date.now();
    try {
      await this.$queryRaw`SELECT 1`;
      return { status: 'HEALTHY', latencyMs: Date.now() - start };
    } catch (err: any) {
      return { status: 'UNHEALTHY', latencyMs: Date.now() - start };
    }
  }
}

