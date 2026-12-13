import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateAboutPages1700000032000 implements MigrationInterface {
  name = 'CreateAboutPages1700000032000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "about_pages" (
        "id" SERIAL PRIMARY KEY,
        "slug" varchar(50) NOT NULL UNIQUE DEFAULT 'about',
        "hero_badge" varchar(120) NOT NULL,
        "hero_title_lead" varchar(180) NOT NULL,
        "hero_title_highlight" varchar(180) NOT NULL,
        "hero_title_end" varchar(180) NOT NULL,
        "hero_description" text NOT NULL,
        "hero_primary_cta_label" varchar(80) NOT NULL,
        "hero_primary_cta_href" varchar(255) NOT NULL,
        "hero_secondary_cta_label" varchar(80) NOT NULL,
        "hero_secondary_cta_href" varchar(255) NOT NULL,
        "ledger_title" varchar(80) NOT NULL,
        "ledger_badge" varchar(50) NOT NULL,
        "ledger_balance_label" varchar(80) NOT NULL,
        "ledger_currency" varchar(20) NOT NULL,
        "ledger_balance_amount" integer NOT NULL DEFAULT 84250,
        "ledger_items" jsonb NOT NULL,
        "stats" jsonb NOT NULL,
        "pillars_lead" varchar(120) NOT NULL,
        "pillars_highlight" varchar(120) NOT NULL,
        "pillars_subtitle" text NOT NULL,
        "pillars" jsonb NOT NULL,
        "workflow_lead" varchar(120) NOT NULL,
        "workflow_highlight" varchar(120) NOT NULL,
        "workflow_subtitle" text NOT NULL,
        "workflow_steps" jsonb NOT NULL,
        "governance_badge" varchar(120) NOT NULL,
        "governance_title" varchar(200) NOT NULL,
        "governance_description" text NOT NULL,
        "governance_checklist" jsonb NOT NULL,
        "cta_title" varchar(120) NOT NULL,
        "cta_description" text NOT NULL,
        "cta_primary_label" varchar(80) NOT NULL,
        "cta_primary_href" varchar(255) NOT NULL,
        "cta_secondary_label" varchar(80) NOT NULL,
        "cta_secondary_href" varchar(255) NOT NULL,
        "updated_by_id" integer NULL,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now()
      )
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "about_pages"`);
  }
}
