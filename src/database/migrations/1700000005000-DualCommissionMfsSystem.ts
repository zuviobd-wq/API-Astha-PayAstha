import { MigrationInterface, QueryRunner } from 'typeorm';

export class DualCommissionMfsSystem1700000005000 implements MigrationInterface {
  name = 'DualCommissionMfsSystem1700000005000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // 1. Separate Fixed vs Transaction-Based Commission balances in ledger & withdrawals
    await queryRunner.query(`
      ALTER TABLE "commission_ledger"
      ADD COLUMN IF NOT EXISTS "commission_model" varchar(20) NOT NULL DEFAULT 'FIXED'
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_COMMISSION_LEDGER_AGENT_MODEL"
      ON "commission_ledger" ("agent_id", "commission_model", "id")
    `);

    await queryRunner.query(`
      ALTER TABLE "withdrawals"
      ADD COLUMN IF NOT EXISTS "commission_model" varchar(20) NOT NULL DEFAULT 'FIXED'
    `);

    // 2. Payment Channels (bKash Merchant, Nagad Merchant, Rocket Merchant)
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "payment_channels" (
        "id" SERIAL PRIMARY KEY,
        "code" varchar(30) NOT NULL UNIQUE,
        "name" varchar(120) NOT NULL,
        "provider" varchar(60) NOT NULL,
        "merchant_account_number" varchar(80),
        "verification_mode" varchar(40) NOT NULL DEFAULT 'RECONCILIATION',
        "is_active" boolean NOT NULL DEFAULT true,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now()
      )
    `);

    // 3. MFS Commission Settings (Global default + per-agent overrides)
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "mfs_commission_settings" (
        "id" SERIAL PRIMARY KEY,
        "agent_id" integer UNIQUE REFERENCES "users"("id") ON DELETE CASCADE,
        "cash_in_rate" numeric(5,2) NOT NULL,
        "cash_out_rate" numeric(5,2) NOT NULL,
        "min_transaction_amount" numeric(14,2) NOT NULL DEFAULT 100.00,
        "max_transaction_amount" numeric(14,2) NOT NULL DEFAULT 50000.00,
        "daily_combined_limit" numeric(14,2) NOT NULL DEFAULT 100000.00,
        "daily_cash_in_limit" numeric(14,2),
        "daily_cash_out_limit" numeric(14,2),
        "limit_mode" varchar(20) NOT NULL DEFAULT 'COMBINED',
        "reset_policy" varchar(20) NOT NULL DEFAULT 'CALENDAR_DAY',
        "is_active" boolean NOT NULL DEFAULT true,
        "set_by" integer REFERENCES "users"("id") ON DELETE SET NULL,
        "notes" text,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now()
      )
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_MFS_SETTINGS_AGENT_ACTIVE"
      ON "mfs_commission_settings" ("agent_id", "is_active")
    `);

    // 4. MFS Transactions (Cash-In & Cash-Out)
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "mfs_transactions" (
        "id" SERIAL PRIMARY KEY,
        "transaction_code" varchar(60) NOT NULL UNIQUE,
        "agent_id" integer NOT NULL REFERENCES "users"("id") ON DELETE RESTRICT,
        "payment_channel_id" integer NOT NULL REFERENCES "payment_channels"("id") ON DELETE RESTRICT,
        "channel_code" varchar(30) NOT NULL,
        "transaction_type" varchar(20) NOT NULL,
        "amount" numeric(14,2) NOT NULL,
        "external_reference_id" varchar(150) NOT NULL UNIQUE,
        "customer_reference" varchar(150),
        "transaction_date" timestamptz NOT NULL,
        "verification_status" varchar(30) NOT NULL DEFAULT 'UNVERIFIED',
        "status" varchar(30) NOT NULL DEFAULT 'PENDING',
        "commission_rate" numeric(5,2) NOT NULL DEFAULT 0.00,
        "commission_amount" numeric(14,2) NOT NULL DEFAULT 0.00,
        "commission_generated" boolean NOT NULL DEFAULT false,
        "verified_by" integer REFERENCES "users"("id") ON DELETE SET NULL,
        "verified_at" timestamptz,
        "notes" text,
        "idempotency_key" varchar(150) UNIQUE,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now()
      )
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_MFS_TX_AGENT_DATE_TYPE"
      ON "mfs_transactions" ("agent_id", "transaction_date", "transaction_type")
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_MFS_TX_STATUS_VERIFICATION"
      ON "mfs_transactions" ("status", "verification_status")
    `);

    // 5. Transaction Verifications
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "transaction_verifications" (
        "id" SERIAL PRIMARY KEY,
        "mfs_transaction_id" integer NOT NULL REFERENCES "mfs_transactions"("id") ON DELETE CASCADE,
        "verification_method" varchar(40) NOT NULL,
        "provider_reference" varchar(150) NOT NULL,
        "verification_status" varchar(30) NOT NULL,
        "payload" jsonb,
        "verified_by" integer REFERENCES "users"("id") ON DELETE SET NULL,
        "remarks" text,
        "created_at" timestamptz NOT NULL DEFAULT now()
      )
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_TX_VERIFICATION_TX_ID"
      ON "transaction_verifications" ("mfs_transaction_id")
    `);

    // 6. Transaction Commissions (UNIQUE mfs_transaction_id prevents duplicate commissions)
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "transaction_commissions" (
        "id" SERIAL PRIMARY KEY,
        "agent_id" integer NOT NULL REFERENCES "users"("id") ON DELETE RESTRICT,
        "mfs_transaction_id" integer NOT NULL UNIQUE REFERENCES "mfs_transactions"("id") ON DELETE RESTRICT,
        "transaction_type" varchar(20) NOT NULL,
        "channel_code" varchar(30) NOT NULL,
        "transaction_amount" numeric(14,2) NOT NULL,
        "commission_rate" numeric(5,2) NOT NULL,
        "commission_amount" numeric(14,2) NOT NULL,
        "commission_date" date NOT NULL,
        "status" varchar(20) NOT NULL DEFAULT 'AVAILABLE',
        "created_at" timestamptz NOT NULL DEFAULT now()
      )
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_TX_COMM_AGENT_DATE"
      ON "transaction_commissions" ("agent_id", "commission_date")
    `);

    // 7. Seed Default Authorized MFS Payment Channels
    await queryRunner.query(`
      INSERT INTO "payment_channels" ("code", "name", "provider", "merchant_account_number", "verification_mode", "is_active")
      VALUES
        ('BKASH', 'bKash Merchant', 'bKash', '01700-000001', 'RECONCILIATION', true),
        ('NAGAD', 'Nagad Merchant', 'Nagad', '01800-000002', 'RECONCILIATION', true),
        ('ROCKET', 'Rocket Merchant', 'Rocket', '01900-000003', 'RECONCILIATION', true)
      ON CONFLICT ("code") DO NOTHING
    `);

    // 8. Seed Global Default MFS Commission Setting (agent_id IS NULL)
    await queryRunner.query(`
      INSERT INTO "mfs_commission_settings" (
        "agent_id", "cash_in_rate", "cash_out_rate",
        "min_transaction_amount", "max_transaction_amount",
        "daily_combined_limit", "limit_mode", "reset_policy", "is_active",
        "notes"
      )
      SELECT NULL, 0.50, 1.00, 100.00, 50000.00, 100000.00, 'COMBINED', 'CALENDAR_DAY', true,
             'Default platform MFS transaction commission and limit configuration'
      WHERE NOT EXISTS (
        SELECT 1 FROM "mfs_commission_settings" WHERE "agent_id" IS NULL
      )
    `);

    // 9. Seed MFS Transaction Permissions
    const perms: Array<[string, string, string, string, string, string]> = [
      ['View MFS Transactions', 'mfs_transactions.view', 'mfs_transactions', 'MFS Transactions', 'VIEW', 'View MFS Cash-In/Cash-Out transactions and commissions'],
      ['Create MFS Transactions', 'mfs_transactions.create', 'mfs_transactions', 'MFS Transactions', 'CREATE', 'Submit MFS Cash-In and Cash-Out transactions'],
      ['Verify MFS Transactions', 'mfs_transactions.verify', 'mfs_transactions', 'MFS Transactions', 'APPROVE', 'Verify, complete, reject, or reverse MFS transactions'],
      ['Manage MFS Commissions', 'mfs_transactions.manage', 'mfs_transactions', 'MFS Transactions', 'MANAGE', 'Manage MFS channels, rates, limits, and reports'],
    ];

    for (const [name, permissionKey, module, pageName, action, description] of perms) {
      await queryRunner.query(
        `
        INSERT INTO "permissions" ("name", "permission_key", "module", "page_name", "action", "description")
        VALUES ($1, $2, $3, $4, $5, $6)
        ON CONFLICT ("permission_key") DO NOTHING
        `,
        [name, permissionKey, module, pageName, action, description],
      );
    }

    await queryRunner.query(`
      INSERT INTO "role_permissions" ("role_id", "permission_id")
      SELECT r."id", p."id"
      FROM "roles" r
      CROSS JOIN "permissions" p
      WHERE r."name" = 'ADMIN'
      ON CONFLICT ("role_id", "permission_id") DO NOTHING
    `);

    await queryRunner.query(`
      INSERT INTO "role_permissions" ("role_id", "permission_id")
      SELECT r."id", p."id"
      FROM "roles" r
      CROSS JOIN "permissions" p
      WHERE r."name" = 'AGENT'
        AND p."permission_key" = ANY(ARRAY['mfs_transactions.view', 'mfs_transactions.create'])
      ON CONFLICT ("role_id", "permission_id") DO NOTHING
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "transaction_commissions"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "transaction_verifications"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "mfs_transactions"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "mfs_commission_settings"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "payment_channels"`);
    await queryRunner.query(`ALTER TABLE "withdrawals" DROP COLUMN IF EXISTS "commission_model"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_COMMISSION_LEDGER_AGENT_MODEL"`);
    await queryRunner.query(`ALTER TABLE "commission_ledger" DROP COLUMN IF EXISTS "commission_model"`);
  }
}
