import { MigrationInterface, QueryRunner } from 'typeorm';

export class AgentSecurityDepositPayments1700000019000 implements MigrationInterface {
  name = 'AgentSecurityDepositPayments1700000019000';
  async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "investment_plans" ADD COLUMN "min_security_deposit" numeric(14,2) NOT NULL DEFAULT 0, ADD COLUMN "max_security_deposit" numeric(14,2) NOT NULL DEFAULT 0`);
    await q.query(`ALTER TABLE "users" ADD COLUMN "agent_category_id" integer, ADD COLUMN "security_deposit_amount" numeric(14,2), ADD COLUMN "security_deposit_approved_at" timestamptz`);
    await q.query(`CREATE TABLE "security_deposit_payments" (
      "id" SERIAL PRIMARY KEY, "agent_id" integer NOT NULL REFERENCES "users"("id") ON DELETE RESTRICT,
      "category_id" integer NOT NULL REFERENCES "investment_plans"("id") ON DELETE RESTRICT,
      "category_name" varchar(150) NOT NULL, "category_tier" varchar(1) NOT NULL,
      "deposit_min_snapshot" numeric(14,2) NOT NULL, "deposit_max_snapshot" numeric(14,2) NOT NULL,
      "amount" numeric(14,2) NOT NULL CHECK ("amount" > 0), "payment_method_id" integer NOT NULL,
      "payment_method_name" varchar(50) NOT NULL, "receiver_holder_name" varchar(150) NOT NULL,
      "receiver_account_number" varchar(100) NOT NULL, "receiver_account_type" varchar(50) NOT NULL,
      "receiver_bank_name" varchar(150), "receiver_branch_name" varchar(150), "receiver_instructions" text NOT NULL,
      "receiver_qr_code_url" varchar(500), "sender_account_number" varchar(100) NOT NULL,
      "transaction_id" varchar(120) NOT NULL UNIQUE, "payment_date" timestamptz NOT NULL,
      "proof_image_url" varchar(500) NOT NULL, "notes" text, "status" varchar(20) NOT NULL DEFAULT 'PENDING',
      "reviewed_by" integer REFERENCES "users"("id") ON DELETE SET NULL, "reviewed_at" timestamptz,
      "rejection_reason" text, "created_at" timestamptz NOT NULL DEFAULT now()
    )`);
    await q.query(`CREATE INDEX "IDX_SECURITY_DEPOSIT_AGENT_CREATED" ON "security_deposit_payments" ("agent_id", "created_at" DESC)`);
    await q.query(`CREATE INDEX "IDX_SECURITY_DEPOSIT_STATUS" ON "security_deposit_payments" ("status")`);
    await q.query(`ALTER TABLE "agent_notifications" ALTER COLUMN "mfs_transaction_id" DROP NOT NULL, ADD COLUMN "security_deposit_payment_id" integer REFERENCES "security_deposit_payments"("id") ON DELETE RESTRICT`);
    await q.query(`CREATE UNIQUE INDEX "UQ_AGENT_NOTIFICATION_DEPOSIT_TYPE" ON "agent_notifications" ("security_deposit_payment_id", "notification_type")`);
  }
  async down(q: QueryRunner): Promise<void> {
    const [{ count }] = await q.query(`SELECT COUNT(*)::int AS count FROM "security_deposit_payments"`);
    if (count > 0) throw new Error('Cannot revert while security deposit payment history exists.');
    await q.query(`DROP INDEX "UQ_AGENT_NOTIFICATION_DEPOSIT_TYPE"`);
    await q.query(`ALTER TABLE "agent_notifications" DROP COLUMN "security_deposit_payment_id", ALTER COLUMN "mfs_transaction_id" SET NOT NULL`);
    await q.query(`DROP TABLE "security_deposit_payments"`);
    await q.query(`ALTER TABLE "users" DROP COLUMN "security_deposit_approved_at", DROP COLUMN "security_deposit_amount", DROP COLUMN "agent_category_id"`);
    await q.query(`ALTER TABLE "investment_plans" DROP COLUMN "max_security_deposit", DROP COLUMN "min_security_deposit"`);
  }
}
