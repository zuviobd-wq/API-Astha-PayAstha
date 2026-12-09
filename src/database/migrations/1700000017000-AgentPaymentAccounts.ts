import { MigrationInterface, QueryRunner } from 'typeorm';

export class AgentPaymentAccounts1700000017000 implements MigrationInterface {
  name = 'AgentPaymentAccounts1700000017000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "agent_payment_accounts" (
        "id" SERIAL NOT NULL,
        "agent_id" integer NOT NULL,
        "method_type" varchar(30) NOT NULL,
        "provider_name" varchar(100),
        "account_holder_name" varchar(150) NOT NULL,
        "account_number" varchar(100) NOT NULL,
        "account_ownership" varchar(20) NOT NULL,
        "bank_name" varchar(150),
        "bank_account_type" varchar(50),
        "branch_name" varchar(150),
        "routing_number" varchar(50),
        "swift_code" varchar(20),
        "notes" text,
        "is_active" boolean NOT NULL DEFAULT true,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        "deleted_at" timestamptz,
        CONSTRAINT "PK_AGENT_PAYMENT_ACCOUNTS" PRIMARY KEY ("id"),
        CONSTRAINT "FK_AGENT_PAYMENT_ACCOUNTS_AGENT" FOREIGN KEY ("agent_id") REFERENCES "users"("id") ON DELETE RESTRICT
      )
    `);
    await queryRunner.query(`CREATE INDEX "IDX_AGENT_PAYMENT_ACCOUNTS_AGENT" ON "agent_payment_accounts" ("agent_id")`);
    await queryRunner.query(`ALTER TABLE "agent_payment_accounts" ADD CONSTRAINT "CHK_AGENT_PAYMENT_ACCOUNTS_METHOD" CHECK ("method_type" IN ('MOBILE_BANKING', 'BANK'))`);
    await queryRunner.query(`ALTER TABLE "agent_payment_accounts" ADD CONSTRAINT "CHK_AGENT_PAYMENT_ACCOUNTS_OWNERSHIP" CHECK ("account_ownership" IN ('PERSONAL', 'AGENT'))`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    const [{ count }] = await queryRunner.query(`SELECT COUNT(*)::int AS count FROM "agent_payment_accounts"`);
    if (count > 0) {
      throw new Error('Cannot revert while agent payment account data exists; preserve these account records.');
    }
    await queryRunner.query(`DROP TABLE "agent_payment_accounts"`);
  }
}
