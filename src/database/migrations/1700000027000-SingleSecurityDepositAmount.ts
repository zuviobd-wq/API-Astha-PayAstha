import { MigrationInterface, QueryRunner } from 'typeorm';

export class SingleSecurityDepositAmount1700000027000
  implements MigrationInterface
{
  name = 'SingleSecurityDepositAmount1700000027000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "investment_plans"
        ADD COLUMN IF NOT EXISTS "security_deposit_amount" numeric(14,2) NOT NULL DEFAULT 0,
        DROP COLUMN IF EXISTS "min_security_deposit",
        DROP COLUMN IF EXISTS "max_security_deposit"
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "investment_plans"
        ADD COLUMN IF NOT EXISTS "min_security_deposit" numeric(14,2) NOT NULL DEFAULT 0,
        ADD COLUMN IF NOT EXISTS "max_security_deposit" numeric(14,2) NOT NULL DEFAULT 0
    `);
    await queryRunner.query(`
      UPDATE "investment_plans"
      SET
        "min_security_deposit" = "security_deposit_amount",
        "max_security_deposit" = "security_deposit_amount"
    `);
    await queryRunner.query(`
      ALTER TABLE "investment_plans"
        DROP COLUMN "security_deposit_amount"
    `);
  }
}
