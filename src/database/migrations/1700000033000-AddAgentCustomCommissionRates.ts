import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddAgentCustomCommissionRates1700000033000
  implements MigrationInterface
{
  name = 'AddAgentCustomCommissionRates1700000033000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "users"
        ADD COLUMN IF NOT EXISTS "custom_daily_commission_rate" numeric(5,2),
        ADD COLUMN IF NOT EXISTS "custom_cash_in_rate" numeric(5,2),
        ADD COLUMN IF NOT EXISTS "custom_cash_out_rate" numeric(5,2)
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "users"
        DROP COLUMN IF EXISTS "custom_cash_out_rate",
        DROP COLUMN IF EXISTS "custom_cash_in_rate",
        DROP COLUMN IF EXISTS "custom_daily_commission_rate"
    `);
  }
}
