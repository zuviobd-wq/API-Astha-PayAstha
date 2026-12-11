import { MigrationInterface, QueryRunner } from 'typeorm';

export class ManualAdminCashOperationPaymentDetails1700000030000
  implements MigrationInterface
{
  name = 'ManualAdminCashOperationPaymentDetails1700000030000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "mfs_transactions"
        ADD COLUMN IF NOT EXISTS "destination_payment_method_name" varchar(120),
        ADD COLUMN IF NOT EXISTS "destination_account_holder" varchar(150),
        ADD COLUMN IF NOT EXISTS "payment_instructions" text
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "mfs_transactions"
        DROP COLUMN IF EXISTS "payment_instructions",
        DROP COLUMN IF EXISTS "destination_account_holder",
        DROP COLUMN IF EXISTS "destination_payment_method_name"
    `);
  }
}
