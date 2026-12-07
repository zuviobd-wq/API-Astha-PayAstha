import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddAgentProfileFields1700000004000 implements MigrationInterface {
  name = 'AddAgentProfileFields1700000004000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "users"
        ADD COLUMN IF NOT EXISTS "nid_number" varchar(50),
        ADD COLUMN IF NOT EXISTS "business_name" varchar(150),
        ADD COLUMN IF NOT EXISTS "address" text
    `);
    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "UQ_users_nid_number"
      ON "users" ("nid_number")
      WHERE "nid_number" IS NOT NULL
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP INDEX IF EXISTS "UQ_users_nid_number"');
    await queryRunner.query(`
      ALTER TABLE "users"
        DROP COLUMN IF EXISTS "address",
        DROP COLUMN IF EXISTS "business_name",
        DROP COLUMN IF EXISTS "nid_number"
    `);
  }
}
