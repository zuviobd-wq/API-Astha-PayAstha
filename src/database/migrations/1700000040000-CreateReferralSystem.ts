import { randomBytes } from 'node:crypto';
import type { MigrationInterface, QueryRunner } from 'typeorm';

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function generateCandidateCode(): string {
  const bytes = randomBytes(6);
  let suffix = '';
  for (let i = 0; i < 6; i += 1) {
    suffix += CODE_ALPHABET[bytes[i]! % CODE_ALPHABET.length];
  }
  return `SP${suffix}`;
}

export class CreateReferralSystem1700000040000 implements MigrationInterface {
  name = 'CreateReferralSystem1700000040000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "users"
      ADD COLUMN IF NOT EXISTS "referral_code" character varying(20),
      ADD COLUMN IF NOT EXISTS "referred_by_agent_id" integer,
      ADD COLUMN IF NOT EXISTS "referral_created_at" timestamptz
    `);

    await queryRunner.query(`
      DO $$
      BEGIN
        IF NOT EXISTS (
          SELECT 1 FROM pg_constraint WHERE conname = 'FK_USERS_REFERRED_BY_AGENT'
        ) THEN
          ALTER TABLE "users"
          ADD CONSTRAINT "FK_USERS_REFERRED_BY_AGENT"
          FOREIGN KEY ("referred_by_agent_id")
          REFERENCES "users"("id")
          ON DELETE SET NULL;
        END IF;
      END $$;
    `);

    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "UQ_USERS_REFERRAL_CODE"
      ON "users" ("referral_code")
      WHERE "referral_code" IS NOT NULL
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_USERS_REFERRED_BY_AGENT_ID"
      ON "users" ("referred_by_agent_id")
    `);

    // Backfill unique referral codes for existing AGENT and STAR users without overwriting any valid code
    const existingCodesResult = (await queryRunner.query(
      `SELECT "referral_code" FROM "users" WHERE "referral_code" IS NOT NULL`,
    )) as Array<{ referral_code: string }>;
    const usedCodes = new Set(existingCodesResult.map((r) => r.referral_code));

    const eligibleAgents = (await queryRunner.query(`
      SELECT u."id"
      FROM "users" u
      INNER JOIN "roles" r ON r."id" = u."role_id"
      WHERE u."referral_code" IS NULL
        AND r."name" IN ('AGENT', 'STAR')
      ORDER BY u."id" ASC
    `)) as Array<{ id: number }>;

    for (const agent of eligibleAgents) {
      let code = generateCandidateCode();
      while (usedCodes.has(code)) {
        code = generateCandidateCode();
      }
      usedCodes.add(code);
      await queryRunner.query(
        `UPDATE "users" SET "referral_code" = $1 WHERE "id" = $2 AND "referral_code" IS NULL`,
        [code, agent.id],
      );
    }

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "referral_rewards" (
        "id" SERIAL PRIMARY KEY,
        "beneficiary_agent_id" integer NOT NULL REFERENCES "users"("id") ON DELETE RESTRICT,
        "referred_agent_id" integer NOT NULL REFERENCES "users"("id") ON DELETE RESTRICT,
        "referral_level" smallint NOT NULL,
        "bonus_amount" numeric(14,2) NOT NULL,
        "status" character varying(20) NOT NULL DEFAULT 'PENDING',
        "security_deposit_payment_id" integer REFERENCES "security_deposit_payments"("id") ON DELETE SET NULL,
        "approved_at" timestamptz,
        "cancelled_at" timestamptz,
        "rejection_reason" text,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "CHK_REFERRAL_REWARDS_LEVEL" CHECK ("referral_level" IN (1, 2)),
        CONSTRAINT "CHK_REFERRAL_REWARDS_AMOUNT_NONNEG" CHECK ("bonus_amount" >= 0),
        CONSTRAINT "CHK_REFERRAL_REWARDS_NO_SELF" CHECK ("beneficiary_agent_id" <> "referred_agent_id")
      )
    `);

    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "UQ_REFERRAL_REWARDS_REFERRED_LEVEL"
      ON "referral_rewards" ("referred_agent_id", "referral_level")
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_REFERRAL_REWARDS_BENEFICIARY_STATUS"
      ON "referral_rewards" ("beneficiary_agent_id", "status")
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_REFERRAL_REWARDS_STATUS_CREATED"
      ON "referral_rewards" ("status", "created_at")
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_REFERRAL_REWARDS_DEPOSIT_ID"
      ON "referral_rewards" ("security_deposit_payment_id")
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "referral_wallets" (
        "agent_id" integer PRIMARY KEY REFERENCES "users"("id") ON DELETE CASCADE,
        "available_balance" numeric(14,2) NOT NULL DEFAULT 0.00,
        "reserved_balance" numeric(14,2) NOT NULL DEFAULT 0.00,
        "total_earned" numeric(14,2) NOT NULL DEFAULT 0.00,
        "total_withdrawn" numeric(14,2) NOT NULL DEFAULT 0.00,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "CHK_REFERRAL_WALLETS_AVAILABLE_NONNEG" CHECK ("available_balance" >= 0),
        CONSTRAINT "CHK_REFERRAL_WALLETS_RESERVED_NONNEG" CHECK ("reserved_balance" >= 0)
      )
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "referral_withdrawals" (
        "id" SERIAL PRIMARY KEY,
        "agent_id" integer NOT NULL REFERENCES "users"("id") ON DELETE RESTRICT,
        "payment_account_id" integer REFERENCES "agent_payment_accounts"("id") ON DELETE SET NULL,
        "amount" numeric(14,2) NOT NULL,
        "payment_method" character varying(50) NOT NULL,
        "account_details" text NOT NULL,
        "payment_account_snapshot" jsonb NOT NULL,
        "status" character varying(30) NOT NULL DEFAULT 'PENDING',
        "idempotency_key" character varying(150) UNIQUE,
        "payment_reference" character varying(150),
        "proof_image_url" character varying(500),
        "admin_id" integer REFERENCES "users"("id") ON DELETE SET NULL,
        "admin_remarks" text,
        "request_date" timestamptz NOT NULL,
        "processed_date" timestamptz,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "CHK_REFERRAL_WITHDRAWALS_AMOUNT_POS" CHECK ("amount" > 0)
      )
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_REFERRAL_WITHDRAWALS_AGENT_STATUS"
      ON "referral_withdrawals" ("agent_id", "status")
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_REFERRAL_WITHDRAWALS_STATUS_CREATED"
      ON "referral_withdrawals" ("status", "created_at")
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "referral_wallet_ledger" (
        "id" SERIAL PRIMARY KEY,
        "agent_id" integer NOT NULL REFERENCES "users"("id") ON DELETE RESTRICT,
        "entry_type" character varying(40) NOT NULL,
        "referral_reward_id" integer REFERENCES "referral_rewards"("id") ON DELETE RESTRICT,
        "referral_withdrawal_id" integer REFERENCES "referral_withdrawals"("id") ON DELETE RESTRICT,
        "amount" numeric(14,2) NOT NULL,
        "available_before" numeric(14,2) NOT NULL,
        "available_after" numeric(14,2) NOT NULL,
        "reserved_before" numeric(14,2) NOT NULL,
        "reserved_after" numeric(14,2) NOT NULL,
        "description" text,
        "performed_by_id" integer REFERENCES "users"("id") ON DELETE SET NULL,
        "idempotency_key" character varying(150) UNIQUE,
        "created_at" timestamptz NOT NULL DEFAULT now()
      )
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_REFERRAL_LEDGER_AGENT_CREATED"
      ON "referral_wallet_ledger" ("agent_id", "created_at")
    `);

    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "UQ_REFERRAL_LEDGER_REWARD_CREDIT"
      ON "referral_wallet_ledger" ("referral_reward_id", "entry_type")
      WHERE "referral_reward_id" IS NOT NULL
    `);

    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "UQ_REFERRAL_LEDGER_WITHDRAWAL_TYPE"
      ON "referral_wallet_ledger" ("referral_withdrawal_id", "entry_type")
      WHERE "referral_withdrawal_id" IS NOT NULL
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "referral_wallet_ledger"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "referral_withdrawals"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "referral_wallets"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "referral_rewards"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_USERS_REFERRED_BY_AGENT_ID"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "UQ_USERS_REFERRAL_CODE"`);
    await queryRunner.query(`ALTER TABLE "users" DROP CONSTRAINT IF EXISTS "FK_USERS_REFERRED_BY_AGENT"`);
    await queryRunner.query(`
      ALTER TABLE "users"
      DROP COLUMN IF EXISTS "referral_created_at",
      DROP COLUMN IF EXISTS "referred_by_agent_id",
      DROP COLUMN IF EXISTS "referral_code"
    `);
  }
}
