import { MigrationInterface, QueryRunner } from 'typeorm';

export class AgentBalancesAndCategoryTransactions1700000010000 implements MigrationInterface {
  name = 'AgentBalancesAndCategoryTransactions1700000010000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "mfs_transactions" ADD COLUMN "category_id" integer`);
    await queryRunner.query(`ALTER TABLE "mfs_transactions" ADD CONSTRAINT "FK_MFS_TX_CATEGORY" FOREIGN KEY ("category_id") REFERENCES "investment_plans"("id") ON DELETE SET NULL`);
    await queryRunner.query(`CREATE INDEX "IDX_MFS_TX_CATEGORY_CREATED" ON "mfs_transactions" ("category_id", "created_at")`);

    await queryRunner.query(`CREATE TABLE "agent_balances" (
      "agent_id" integer NOT NULL,
      "balance" numeric(14,2) NOT NULL DEFAULT 0.00,
      "reserved_balance" numeric(14,2) NOT NULL DEFAULT 0.00,
      "updated_at" timestamptz NOT NULL DEFAULT now(),
      "created_at" timestamptz NOT NULL DEFAULT now(),
      CONSTRAINT "PK_AGENT_BALANCES" PRIMARY KEY ("agent_id"),
      CONSTRAINT "FK_AGENT_BALANCES_AGENT" FOREIGN KEY ("agent_id") REFERENCES "users"("id") ON DELETE CASCADE,
      CONSTRAINT "CHK_AGENT_BALANCE_NONNEGATIVE" CHECK ("balance" >= 0),
      CONSTRAINT "CHK_AGENT_RESERVED_BALANCE_NONNEGATIVE" CHECK ("reserved_balance" >= 0)
    )`);

    await queryRunner.query(`CREATE TABLE "agent_balance_ledger" (
      "id" SERIAL NOT NULL,
      "agent_id" integer NOT NULL,
      "mfs_transaction_id" integer NOT NULL,
      "entry_type" varchar(40) NOT NULL,
      "amount" numeric(14,2) NOT NULL,
      "balance_before" numeric(14,2) NOT NULL,
      "balance_after" numeric(14,2) NOT NULL,
      "reserved_before" numeric(14,2) NOT NULL,
      "reserved_after" numeric(14,2) NOT NULL,
      "description" text,
      "created_at" timestamptz NOT NULL DEFAULT now(),
      CONSTRAINT "PK_AGENT_BALANCE_LEDGER" PRIMARY KEY ("id"),
      CONSTRAINT "FK_AGENT_BALANCE_LEDGER_AGENT" FOREIGN KEY ("agent_id") REFERENCES "users"("id") ON DELETE RESTRICT,
      CONSTRAINT "FK_AGENT_BALANCE_LEDGER_TX" FOREIGN KEY ("mfs_transaction_id") REFERENCES "mfs_transactions"("id") ON DELETE RESTRICT,
      CONSTRAINT "UQ_AGENT_BALANCE_LEDGER_TRANSACTION_TYPE" UNIQUE ("mfs_transaction_id", "entry_type")
    )`);
    await queryRunner.query(`CREATE INDEX "IDX_AGENT_BALANCE_LEDGER_AGENT_CREATED" ON "agent_balance_ledger" ("agent_id", "created_at")`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    throw new Error(
      'Agent balance and transaction ledger data is financial history; use a forward migration to repair this schema.',
    );
  }
}
