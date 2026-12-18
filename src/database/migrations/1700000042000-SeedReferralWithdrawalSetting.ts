import type { MigrationInterface, QueryRunner } from 'typeorm';

export class SeedReferralWithdrawalSetting1700000042000
  implements MigrationInterface
{
  name = 'SeedReferralWithdrawalSetting1700000042000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "withdrawal_settings" (
        "id" integer NOT NULL DEFAULT 1,
        "withdrawal_day_index" integer NOT NULL DEFAULT 0,
        "updated_by_user_id" integer,
        "updated_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        CONSTRAINT "PK_withdrawal_settings" PRIMARY KEY ("id")
      )
    `);
    await queryRunner.query(`
      INSERT INTO "withdrawal_settings" ("id", "withdrawal_day_index")
      VALUES (2, 0)
      ON CONFLICT ("id") DO NOTHING
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DELETE FROM "withdrawal_settings" WHERE "id" = 2`);
  }
}
