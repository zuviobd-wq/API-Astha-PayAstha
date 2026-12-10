import { MigrationInterface, QueryRunner } from 'typeorm';

export class SecurityDepositReturns1700000021000 implements MigrationInterface {
  name = 'SecurityDepositReturns1700000021000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "security_deposit_returns" (
        "id" SERIAL NOT NULL,
        "agent_id" integer NOT NULL,
        "amount" numeric(14,2) NOT NULL,
        "payment_method" varchar(50) NOT NULL,
        "account_details" text NOT NULL,
        "status" varchar(20) NOT NULL DEFAULT 'PENDING',
        "idempotency_key" varchar(150),
        "request_date" timestamptz NOT NULL,
        "processed_date" timestamptz,
        "admin_id" integer,
        "admin_remarks" text,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_security_deposit_returns_id" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_security_deposit_returns_idempotency_key" UNIQUE ("idempotency_key"),
        CONSTRAINT "FK_security_deposit_returns_agent" FOREIGN KEY ("agent_id") REFERENCES "users"("id") ON DELETE RESTRICT,
        CONSTRAINT "FK_security_deposit_returns_admin" FOREIGN KEY ("admin_id") REFERENCES "users"("id") ON DELETE SET NULL
      )
    `);
    await queryRunner.query(`CREATE INDEX "IDX_SECURITY_DEPOSIT_RETURNS_AGENT_STATUS" ON "security_deposit_returns" ("agent_id", "status")`);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    const [{ count }] = await queryRunner.query(`SELECT COUNT(*)::int AS count FROM "security_deposit_returns"`);
    if (count > 0) throw new Error('Cannot drop security deposit return records; preserve financial request history.');
    await queryRunner.query(`DROP TABLE "security_deposit_returns"`);
  }
}
