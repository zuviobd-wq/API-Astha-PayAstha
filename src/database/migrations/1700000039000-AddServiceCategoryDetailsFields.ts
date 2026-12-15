import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AddServiceCategoryDetailsFields1700000039000
  implements MigrationInterface
{
  name = 'AddServiceCategoryDetailsFields1700000039000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "investment_plans"
      ADD COLUMN IF NOT EXISTS "badge_text" character varying(60),
      ADD COLUMN IF NOT EXISTS "daily_limit_label" character varying(120),
      ADD COLUMN IF NOT EXISTS "processing_time" character varying(100),
      ADD COLUMN IF NOT EXISTS "payout_schedule" character varying(120),
      ADD COLUMN IF NOT EXISTS "supported_channels" jsonb NOT NULL DEFAULT '[]',
      ADD COLUMN IF NOT EXISTS "highlights" jsonb NOT NULL DEFAULT '[]',
      ADD COLUMN IF NOT EXISTS "eligibility_note" text
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "investment_plans"
      DROP COLUMN IF EXISTS "eligibility_note",
      DROP COLUMN IF EXISTS "highlights",
      DROP COLUMN IF EXISTS "supported_channels",
      DROP COLUMN IF EXISTS "payout_schedule",
      DROP COLUMN IF EXISTS "processing_time",
      DROP COLUMN IF EXISTS "daily_limit_label",
      DROP COLUMN IF EXISTS "badge_text"
    `);
  }
}
