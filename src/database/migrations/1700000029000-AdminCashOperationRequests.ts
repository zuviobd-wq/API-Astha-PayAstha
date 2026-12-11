import { MigrationInterface, QueryRunner } from 'typeorm';

export class AdminCashOperationRequests1700000029000 implements MigrationInterface {
  name = 'AdminCashOperationRequests1700000029000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "mfs_transactions"
        ADD COLUMN IF NOT EXISTS "is_admin_cash_operation_request" boolean NOT NULL DEFAULT false,
        ADD COLUMN IF NOT EXISTS "destination_payment_number" varchar(80),
        ADD COLUMN IF NOT EXISTS "commission_note" text,
        ADD COLUMN IF NOT EXISTS "deadline_at" timestamptz,
        ADD COLUMN IF NOT EXISTS "proof_submitted_at" timestamptz,
        ADD COLUMN IF NOT EXISTS "proof_message_id" integer
    `);
    await queryRunner.query(`
      DO $$
      BEGIN
        IF NOT EXISTS (
          SELECT 1 FROM pg_constraint
          WHERE conname = 'FK_MFS_TX_PROOF_MESSAGE'
        ) THEN
          ALTER TABLE "mfs_transactions"
          ADD CONSTRAINT "FK_MFS_TX_PROOF_MESSAGE"
          FOREIGN KEY ("proof_message_id")
          REFERENCES "mfs_transaction_messages"("id")
          ON DELETE SET NULL;
        END IF;
      END $$;
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_MFS_TX_ADMIN_CASH_REQUEST"
      ON "mfs_transactions" ("is_admin_cash_operation_request", "status", "deadline_at", "agent_id")
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP INDEX IF EXISTS "IDX_MFS_TX_ADMIN_CASH_REQUEST"');
    await queryRunner.query(`
      ALTER TABLE "mfs_transactions"
        DROP CONSTRAINT IF EXISTS "FK_MFS_TX_PROOF_MESSAGE",
        DROP COLUMN IF EXISTS "proof_message_id",
        DROP COLUMN IF EXISTS "proof_submitted_at",
        DROP COLUMN IF EXISTS "deadline_at",
        DROP COLUMN IF EXISTS "commission_note",
        DROP COLUMN IF EXISTS "destination_payment_number",
        DROP COLUMN IF EXISTS "is_admin_cash_operation_request"
    `);
  }
}
