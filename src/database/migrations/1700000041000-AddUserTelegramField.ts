import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AddUserTelegramField1700000041000 implements MigrationInterface {
  name = 'AddUserTelegramField1700000041000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "users"
      ADD COLUMN IF NOT EXISTS "telegram" character varying(100)
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "users"
      DROP COLUMN IF EXISTS "telegram"
    `);
  }
}
