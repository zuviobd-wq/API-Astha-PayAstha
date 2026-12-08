import { MigrationInterface, QueryRunner } from 'typeorm';

export class CategoryManagementSchema1700000008000 implements MigrationInterface {
  name = 'CategoryManagementSchema1700000008000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "investment_plans" ADD COLUMN "slug" varchar(180)`);
    await queryRunner.query(`ALTER TABLE "investment_plans" ADD COLUMN "short_description" text`);
    await queryRunner.query(`ALTER TABLE "investment_plans" ADD COLUMN "full_description" text`);
    await queryRunner.query(`ALTER TABLE "investment_plans" ADD COLUMN "thumbnail_image" varchar(500)`);
    await queryRunner.query(`ALTER TABLE "investment_plans" ADD COLUMN "banner_image" varchar(500)`);
    await queryRunner.query(`ALTER TABLE "investment_plans" ADD COLUMN "cash_in_rate" numeric(5,2) NOT NULL DEFAULT 1.00`);
    await queryRunner.query(`ALTER TABLE "investment_plans" ADD COLUMN "cash_out_rate" numeric(5,2) NOT NULL DEFAULT 0.50`);
    await queryRunner.query(`ALTER TABLE "investment_plans" ADD COLUMN "display_order" integer NOT NULL DEFAULT 0`);
    await queryRunner.query(`ALTER TABLE "investment_plans" ADD COLUMN "is_homepage_visible" boolean NOT NULL DEFAULT true`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "investment_plans" DROP COLUMN "is_homepage_visible"`);
    await queryRunner.query(`ALTER TABLE "investment_plans" DROP COLUMN "display_order"`);
    await queryRunner.query(`ALTER TABLE "investment_plans" DROP COLUMN "cash_out_rate"`);
    await queryRunner.query(`ALTER TABLE "investment_plans" DROP COLUMN "cash_in_rate"`);
    await queryRunner.query(`ALTER TABLE "investment_plans" DROP COLUMN "banner_image"`);
    await queryRunner.query(`ALTER TABLE "investment_plans" DROP COLUMN "thumbnail_image"`);
    await queryRunner.query(`ALTER TABLE "investment_plans" DROP COLUMN "full_description"`);
    await queryRunner.query(`ALTER TABLE "investment_plans" DROP COLUMN "short_description"`);
    await queryRunner.query(`ALTER TABLE "investment_plans" DROP COLUMN "slug"`);
  }
}
