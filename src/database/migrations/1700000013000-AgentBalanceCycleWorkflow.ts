import { MigrationInterface, QueryRunner } from 'typeorm';

export class AgentBalanceCycleWorkflow1700000013000 implements MigrationInterface {
  name = 'AgentBalanceCycleWorkflow1700000013000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "mfs_transactions" ALTER COLUMN "payment_channel_id" DROP NOT NULL`);
    await queryRunner.query(`ALTER TABLE "mfs_transactions" ADD COLUMN "payment_method_id" integer`);
    await queryRunner.query(`ALTER TABLE "mfs_transactions" ADD CONSTRAINT "FK_MFS_TX_PAYMENT_METHOD" FOREIGN KEY ("payment_method_id") REFERENCES "payment_methods"("id") ON DELETE RESTRICT`);
    await queryRunner.query(`ALTER TABLE "mfs_transactions" ADD COLUMN "category_tier_snapshot" varchar(1)`);
    await queryRunner.query(`ALTER TABLE "mfs_transactions" ADD COLUMN "sender_account_number" varchar(80)`);
    await queryRunner.query(`ALTER TABLE "mfs_transactions" ADD COLUMN "payment_screenshot_url" varchar(500)`);
    await queryRunner.query(`ALTER TABLE "mfs_transactions" ADD COLUMN "performed_by_id" integer REFERENCES "users"("id") ON DELETE SET NULL`);
    await queryRunner.query(`ALTER TABLE "mfs_transactions" ADD COLUMN "cycle_number" integer NOT NULL DEFAULT 0`);
    await queryRunner.query(`ALTER TABLE "mfs_transactions" ADD COLUMN "balance_before" numeric(14,2)`);
    await queryRunner.query(`ALTER TABLE "mfs_transactions" ADD COLUMN "balance_after" numeric(14,2)`);
    await queryRunner.query(`ALTER TABLE "mfs_transactions" ADD COLUMN "rejection_reason" text`);
    await queryRunner.query(`CREATE INDEX "IDX_MFS_TX_CASHIN_REQUESTS" ON "mfs_transactions" ("status", "transaction_date") WHERE "payment_method_id" IS NOT NULL`);
    await queryRunner.query(`CREATE INDEX "IDX_MFS_TX_AGENT_CYCLE" ON "mfs_transactions" ("agent_id", "cycle_number", "created_at")`);

    await queryRunner.query(`
      CREATE TABLE "agent_notifications" (
        "id" SERIAL PRIMARY KEY,
        "agent_id" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
        "mfs_transaction_id" integer NOT NULL REFERENCES "mfs_transactions"("id") ON DELETE RESTRICT,
        "notification_type" varchar(40) NOT NULL,
        "title" varchar(150) NOT NULL,
        "message" text NOT NULL,
        "is_read" boolean NOT NULL DEFAULT false,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "UQ_AGENT_NOTIFICATION_TRANSACTION_TYPE" UNIQUE ("mfs_transaction_id", "notification_type")
      )
    `);
    await queryRunner.query(`CREATE INDEX "IDX_AGENT_NOTIFICATIONS_AGENT_UNREAD" ON "agent_notifications" ("agent_id", "is_read", "created_at")`);
  }

  public async down(): Promise<void> {
    throw new Error('Agent financial transactions and notifications are durable records; use a forward migration to change this schema.');
  }
}
