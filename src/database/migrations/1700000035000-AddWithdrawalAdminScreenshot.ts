import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddWithdrawalAdminScreenshot1700000035000
  implements MigrationInterface
{
  name = 'AddWithdrawalAdminScreenshot1700000035000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "withdrawals"
        ADD COLUMN IF NOT EXISTS "admin_screenshot_data" bytea,
        ADD COLUMN IF NOT EXISTS "admin_screenshot_mime_type" varchar(50),
        ADD COLUMN IF NOT EXISTS "admin_screenshot_file_name" varchar(255)
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "withdrawals"
        DROP COLUMN IF EXISTS "admin_screenshot_file_name",
        DROP COLUMN IF EXISTS "admin_screenshot_mime_type",
        DROP COLUMN IF EXISTS "admin_screenshot_data"
    `);
  }
}
