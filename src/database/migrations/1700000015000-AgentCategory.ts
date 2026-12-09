import { MigrationInterface, QueryRunner } from 'typeorm';

export class AgentCategory1700000015000 implements MigrationInterface {
  name = 'AgentCategory1700000015000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "users" ADD COLUMN "agent_category" varchar(1)`);
    await queryRunner.query(`UPDATE "users" SET "agent_category" = 'B' WHERE "agent_category" IS NULL AND "role_id" IN (SELECT "id" FROM "roles" WHERE "name" IN ('AGENT', 'STAR'))`);
    await queryRunner.query(`ALTER TABLE "users" ADD CONSTRAINT "CHK_USERS_AGENT_CATEGORY" CHECK ("agent_category" IS NULL OR "agent_category" IN ('A', 'B'))`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "users" DROP CONSTRAINT "CHK_USERS_AGENT_CATEGORY"`);
    await queryRunner.query(`ALTER TABLE "users" DROP COLUMN "agent_category"`);
  }
}
