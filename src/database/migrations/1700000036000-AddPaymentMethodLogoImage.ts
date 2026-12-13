import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddPaymentMethodLogoImage1700000036000
  implements MigrationInterface
{
  name = 'AddPaymentMethodLogoImage1700000036000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "payment_methods"
        ADD COLUMN IF NOT EXISTS "logo_image_url" varchar(500)
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "payment_methods"
        DROP COLUMN IF EXISTS "logo_image_url"
    `);
  }
}
