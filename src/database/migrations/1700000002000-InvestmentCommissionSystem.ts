import { MigrationInterface, QueryRunner } from 'typeorm';

export class InvestmentCommissionSystem1700000002000 implements MigrationInterface {
  name = 'InvestmentCommissionSystem1700000002000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "investment_plans" (
        "id" SERIAL NOT NULL,
        "name" varchar(150) NOT NULL,
        "investment_amount" numeric(14,2) NOT NULL,
        "min_amount" numeric(14,2) NOT NULL,
        "max_amount" numeric(14,2) NOT NULL,
        "daily_commission_rate" numeric(5,2) NOT NULL,
        "duration_days" integer NOT NULL,
        "description" text NOT NULL,
        "terms_and_conditions" text NOT NULL,
        "status" varchar(30) NOT NULL DEFAULT 'ACTIVE',
        "created_by" integer,
        "updated_by" integer,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        "deleted_at" timestamptz,
        CONSTRAINT "PK_investment_plans_id" PRIMARY KEY ("id"),
        CONSTRAINT "FK_investment_plans_created_by" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE SET NULL,
        CONSTRAINT "FK_investment_plans_updated_by" FOREIGN KEY ("updated_by") REFERENCES "users"("id") ON DELETE SET NULL
      )
    `);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "IDX_INVESTMENT_PLANS_STATUS" ON "investment_plans" ("status")`);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "payment_methods" (
        "id" SERIAL NOT NULL,
        "method_name" varchar(50) NOT NULL,
        "account_holder_name" varchar(150) NOT NULL,
        "account_number" varchar(100) NOT NULL,
        "account_type" varchar(50) NOT NULL,
        "bank_name" varchar(150),
        "branch_name" varchar(150),
        "instructions" text NOT NULL,
        "qr_code_url" varchar(500),
        "status" varchar(30) NOT NULL DEFAULT 'ACTIVE',
        "created_by" integer,
        "updated_by" integer,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        "deleted_at" timestamptz,
        CONSTRAINT "PK_payment_methods_id" PRIMARY KEY ("id"),
        CONSTRAINT "FK_payment_methods_created_by" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE SET NULL,
        CONSTRAINT "FK_payment_methods_updated_by" FOREIGN KEY ("updated_by") REFERENCES "users"("id") ON DELETE SET NULL
      )
    `);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "IDX_PAYMENT_METHODS_STATUS" ON "payment_methods" ("status")`);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "investments" (
        "id" SERIAL NOT NULL,
        "agent_id" integer NOT NULL,
        "plan_id" integer NOT NULL,
        "payment_method_id" integer NOT NULL,
        "amount" numeric(14,2) NOT NULL,
        "daily_commission_rate" numeric(5,2) NOT NULL,
        "transaction_id" varchar(150) NOT NULL,
        "payment_screenshot_url" varchar(500),
        "status" varchar(30) NOT NULL DEFAULT 'PENDING',
        "approved_by" integer,
        "approved_at" timestamptz,
        "commission_start_at" timestamptz,
        "expires_at" timestamptz,
        "rejection_reason" text,
        "notes" text,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_investments_id" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_investments_transaction_id" UNIQUE ("transaction_id"),
        CONSTRAINT "FK_investments_agent_id" FOREIGN KEY ("agent_id") REFERENCES "users"("id") ON DELETE RESTRICT,
        CONSTRAINT "FK_investments_plan_id" FOREIGN KEY ("plan_id") REFERENCES "investment_plans"("id") ON DELETE RESTRICT,
        CONSTRAINT "FK_investments_payment_method_id" FOREIGN KEY ("payment_method_id") REFERENCES "payment_methods"("id") ON DELETE RESTRICT,
        CONSTRAINT "FK_investments_approved_by" FOREIGN KEY ("approved_by") REFERENCES "users"("id") ON DELETE SET NULL
      )
    `);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "IDX_INVESTMENTS_AGENT_STATUS" ON "investments" ("agent_id", "status")`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "IDX_INVESTMENTS_STATUS" ON "investments" ("status")`);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "commission_settings" (
        "id" SERIAL NOT NULL,
        "agent_id" integer NOT NULL,
        "daily_commission_rate" numeric(5,2) NOT NULL,
        "effective_from" date NOT NULL,
        "set_by" integer,
        "notes" text,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_commission_settings_id" PRIMARY KEY ("id"),
        CONSTRAINT "FK_commission_settings_agent_id" FOREIGN KEY ("agent_id") REFERENCES "users"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_commission_settings_set_by" FOREIGN KEY ("set_by") REFERENCES "users"("id") ON DELETE SET NULL
      )
    `);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "IDX_COMMISSION_SETTINGS_AGENT_EFFECTIVE" ON "commission_settings" ("agent_id", "effective_from")`);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "commissions" (
        "id" SERIAL NOT NULL,
        "agent_id" integer NOT NULL,
        "investment_id" integer NOT NULL,
        "investment_amount" numeric(14,2) NOT NULL,
        "commission_percentage" numeric(5,2) NOT NULL,
        "commission_amount" numeric(14,2) NOT NULL,
        "commission_date" date NOT NULL,
        "status" varchar(30) NOT NULL DEFAULT 'AVAILABLE',
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_commissions_id" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_COMMISSIONS_INVESTMENT_DATE" UNIQUE ("investment_id", "commission_date"),
        CONSTRAINT "FK_commissions_agent_id" FOREIGN KEY ("agent_id") REFERENCES "users"("id") ON DELETE RESTRICT,
        CONSTRAINT "FK_commissions_investment_id" FOREIGN KEY ("investment_id") REFERENCES "investments"("id") ON DELETE RESTRICT
      )
    `);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "IDX_COMMISSIONS_AGENT_DATE" ON "commissions" ("agent_id", "commission_date")`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "IDX_COMMISSIONS_STATUS" ON "commissions" ("status")`);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "commission_ledger" (
        "id" SERIAL NOT NULL,
        "agent_id" integer NOT NULL,
        "entry_type" varchar(40) NOT NULL,
        "amount" numeric(14,2) NOT NULL,
        "balance_after" numeric(14,2) NOT NULL,
        "reference_type" varchar(40) NOT NULL,
        "reference_id" integer NOT NULL,
        "description" text NOT NULL,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_commission_ledger_id" PRIMARY KEY ("id"),
        CONSTRAINT "FK_commission_ledger_agent_id" FOREIGN KEY ("agent_id") REFERENCES "users"("id") ON DELETE RESTRICT
      )
    `);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "IDX_COMMISSION_LEDGER_AGENT_CREATED" ON "commission_ledger" ("agent_id", "created_at")`);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "withdrawals" (
        "id" SERIAL NOT NULL,
        "agent_id" integer NOT NULL,
        "amount" numeric(14,2) NOT NULL,
        "payment_method" varchar(50) NOT NULL,
        "account_details" text NOT NULL,
        "idempotency_key" varchar(150),
        "request_date" timestamptz NOT NULL,
        "processed_date" timestamptz,
        "admin_id" integer,
        "status" varchar(30) NOT NULL DEFAULT 'PENDING',
        "admin_remarks" text,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_withdrawals_id" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_withdrawals_idempotency_key" UNIQUE ("idempotency_key"),
        CONSTRAINT "FK_withdrawals_agent_id" FOREIGN KEY ("agent_id") REFERENCES "users"("id") ON DELETE RESTRICT,
        CONSTRAINT "FK_withdrawals_admin_id" FOREIGN KEY ("admin_id") REFERENCES "users"("id") ON DELETE SET NULL
      )
    `);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "IDX_WITHDRAWALS_AGENT_STATUS" ON "withdrawals" ("agent_id", "status")`);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "agent_transactions" (
        "id" SERIAL NOT NULL,
        "agent_id" integer NOT NULL,
        "amount" numeric(14,2) NOT NULL,
        "transaction_type" varchar(50) NOT NULL,
        "reference_number" varchar(150) NOT NULL,
        "idempotency_key" varchar(150),
        "recipient_info" varchar(255),
        "notes" text,
        "status" varchar(30) NOT NULL DEFAULT 'COMPLETED',
        "created_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_agent_transactions_id" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_agent_transactions_reference_number" UNIQUE ("reference_number"),
        CONSTRAINT "UQ_agent_transactions_idempotency_key" UNIQUE ("idempotency_key"),
        CONSTRAINT "FK_agent_transactions_agent_id" FOREIGN KEY ("agent_id") REFERENCES "users"("id") ON DELETE RESTRICT
      )
    `);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "IDX_AGENT_TRANSACTIONS_AGENT_CREATED" ON "agent_transactions" ("agent_id", "created_at")`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE IF EXISTS "agent_transactions"');
    await queryRunner.query('DROP TABLE IF EXISTS "withdrawals"');
    await queryRunner.query('DROP TABLE IF EXISTS "commission_ledger"');
    await queryRunner.query('DROP TABLE IF EXISTS "commissions"');
    await queryRunner.query('DROP TABLE IF EXISTS "commission_settings"');
    await queryRunner.query('DROP TABLE IF EXISTS "investments"');
    await queryRunner.query('DROP TABLE IF EXISTS "payment_methods"');
    await queryRunner.query('DROP TABLE IF EXISTS "investment_plans"');
  }
}
