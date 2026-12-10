import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddPrivateNidImages1700000026000 implements MigrationInterface {
  name = 'AddPrivateNidImages1700000026000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "users"
        ADD COLUMN IF NOT EXISTS "nid_front_image" bytea,
        ADD COLUMN IF NOT EXISTS "nid_front_image_mime_type" varchar(50),
        ADD COLUMN IF NOT EXISTS "nid_back_image" bytea,
        ADD COLUMN IF NOT EXISTS "nid_back_image_mime_type" varchar(50)
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "users"
        DROP COLUMN IF EXISTS "nid_back_image_mime_type",
        DROP COLUMN IF EXISTS "nid_back_image",
        DROP COLUMN IF EXISTS "nid_front_image_mime_type",
        DROP COLUMN IF EXISTS "nid_front_image"
    `);
  }
}
