import { MigrationInterface, QueryRunner } from 'typeorm';

export class AgentTransactionPayoutWorkflow1700000006000 implements MigrationInterface {
  name = 'AgentTransactionPayoutWorkflow1700000006000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "agent_transactions" ALTER COLUMN "status" SET DEFAULT 'PENDING'`);
    await queryRunner.query(`ALTER TABLE "agent_transactions" ADD COLUMN "payout_method" varchar(30)`);
    await queryRunner.query(`ALTER TABLE "agent_transactions" ADD COLUMN "account_holder_name" varchar(150)`);
    await queryRunner.query(`ALTER TABLE "agent_transactions" ADD COLUMN "account_number" varchar(80)`);
    await queryRunner.query(`ALTER TABLE "agent_transactions" ADD COLUMN "bank_name" varchar(150)`);
    await queryRunner.query(`ALTER TABLE "agent_transactions" ADD COLUMN "limit_at_request" numeric(14,2)`);
    await queryRunner.query(`ALTER TABLE "agent_transactions" ADD COLUMN "remaining_limit_at_request" numeric(14,2)`);
    await queryRunner.query(`ALTER TABLE "agent_transactions" ADD COLUMN "processed_at" timestamptz`);
    await queryRunner.query(`ALTER TABLE "agent_transactions" ADD COLUMN "processed_by_id" integer`);
    await queryRunner.query(`ALTER TABLE "agent_transactions" ADD COLUMN "payout_reference" varchar(150)`);
    await queryRunner.query(`ALTER TABLE "agent_transactions" ADD COLUMN "admin_remarks" text`);
    await queryRunner.query(`ALTER TABLE "agent_transactions" ADD CONSTRAINT "FK_AGENT_TX_PROCESSED_BY" FOREIGN KEY ("processed_by_id") REFERENCES "users"("id") ON DELETE SET NULL`);
    await queryRunner.query(`CREATE INDEX "IDX_AGENT_TRANSACTIONS_STATUS_CREATED" ON "agent_transactions" ("status", "created_at")`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX "IDX_AGENT_TRANSACTIONS_STATUS_CREATED"`);
    await queryRunner.query(`ALTER TABLE "agent_transactions" DROP CONSTRAINT "FK_AGENT_TX_PROCESSED_BY"`);
    await queryRunner.query(`ALTER TABLE "agent_transactions" DROP COLUMN "admin_remarks"`);
    await queryRunner.query(`ALTER TABLE "agent_transactions" DROP COLUMN "payout_reference"`);
    await queryRunner.query(`ALTER TABLE "agent_transactions" DROP COLUMN "processed_by_id"`);
    await queryRunner.query(`ALTER TABLE "agent_transactions" DROP COLUMN "processed_at"`);
    await queryRunner.query(`ALTER TABLE "agent_transactions" DROP COLUMN "remaining_limit_at_request"`);
    await queryRunner.query(`ALTER TABLE "agent_transactions" DROP COLUMN "limit_at_request"`);
    await queryRunner.query(`ALTER TABLE "agent_transactions" DROP COLUMN "bank_name"`);
    await queryRunner.query(`ALTER TABLE "agent_transactions" DROP COLUMN "account_number"`);
    await queryRunner.query(`ALTER TABLE "agent_transactions" DROP COLUMN "account_holder_name"`);
    await queryRunner.query(`ALTER TABLE "agent_transactions" DROP COLUMN "payout_method"`);
    await queryRunner.query(`ALTER TABLE "agent_transactions" ALTER COLUMN "status" SET DEFAULT 'COMPLETED'`);
  }
}
