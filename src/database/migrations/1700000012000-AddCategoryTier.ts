import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddCategoryTier1700000012000 implements MigrationInterface {
  name = 'AddCategoryTier1700000012000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "investment_plans"
      ADD COLUMN "category_tier" varchar(1) NOT NULL DEFAULT 'A'
    `);
    await queryRunner.query(`
      ALTER TABLE "investment_plans"
      ADD CONSTRAINT "CHK_INVESTMENT_PLANS_CATEGORY_TIER"
      CHECK ("category_tier" IN ('A', 'B', 'C'))
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "investment_plans" DROP CONSTRAINT "CHK_INVESTMENT_PLANS_CATEGORY_TIER"`);
    await queryRunner.query(`ALTER TABLE "investment_plans" DROP COLUMN "category_tier"`);
  }
}
