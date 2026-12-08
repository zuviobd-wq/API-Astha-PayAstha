import { MigrationInterface, QueryRunner } from 'typeorm';

export class BackfillInvestmentPlansAsCategories1700000009000 implements MigrationInterface {
  name = 'BackfillInvestmentPlansAsCategories1700000009000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      UPDATE "investment_plans"
      SET "slug" = concat(
        COALESCE(NULLIF(trim(both '-' from regexp_replace(lower("name"), '[^a-z0-9]+', '-', 'g')), ''), 'category'),
        '-', "id"
      ),
      "short_description" = left(COALESCE(NULLIF("short_description", ''), "description"), 500),
      "full_description" = COALESCE(NULLIF("full_description", ''), "description"),
      "cash_in_rate" = COALESCE("cash_in_rate", 1.00),
      "cash_out_rate" = COALESCE("cash_out_rate", 0.50),
      "is_homepage_visible" = ("status" = 'ACTIVE')
      WHERE "slug" IS NULL OR "short_description" IS NULL OR "full_description" IS NULL
    `);
    await queryRunner.query(`ALTER TABLE "investment_plans" ALTER COLUMN "slug" SET NOT NULL`);
    await queryRunner.query(`ALTER TABLE "investment_plans" ALTER COLUMN "short_description" SET NOT NULL`);
    await queryRunner.query(`ALTER TABLE "investment_plans" ALTER COLUMN "full_description" SET NOT NULL`);
    await queryRunner.query(`CREATE UNIQUE INDEX "UQ_INVESTMENT_PLANS_SLUG" ON "investment_plans" ("slug")`);
    await queryRunner.query(`CREATE INDEX "IDX_INVESTMENT_PLANS_HOME_ORDER" ON "investment_plans" ("status", "is_homepage_visible", "display_order")`);

    await queryRunner.query(`
      INSERT INTO "permissions" ("name", "permission_key", "module", "page_name", "action", "description")
      VALUES
        ('View Categories', 'categories.view', 'categories', 'Category Management', 'VIEW', 'View category configuration'),
        ('Create Categories', 'categories.create', 'categories', 'Category Management', 'CREATE', 'Create service categories'),
        ('Update Categories', 'categories.update', 'categories', 'Category Management', 'UPDATE', 'Update and publish service categories'),
        ('Archive Categories', 'categories.delete', 'categories', 'Category Management', 'DELETE', 'Archive service categories')
      ON CONFLICT ("permission_key") DO NOTHING
    `);
    await queryRunner.query(`
      INSERT INTO "role_permissions" ("role_id", "permission_id")
      SELECT r."id", p."id"
      FROM "roles" r CROSS JOIN "permissions" p
      WHERE r."name" = 'ADMIN' AND p."permission_key" LIKE 'categories.%'
      ON CONFLICT ("role_id", "permission_id") DO NOTHING
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DELETE FROM "role_permissions" WHERE "permission_id" IN (SELECT "id" FROM "permissions" WHERE "permission_key" LIKE 'categories.%')`);
    await queryRunner.query(`DELETE FROM "permissions" WHERE "permission_key" LIKE 'categories.%'`);
    await queryRunner.query(`DROP INDEX "IDX_INVESTMENT_PLANS_HOME_ORDER"`);
    await queryRunner.query(`DROP INDEX "UQ_INVESTMENT_PLANS_SLUG"`);
    await queryRunner.query(`ALTER TABLE "investment_plans" ALTER COLUMN "full_description" DROP NOT NULL`);
    await queryRunner.query(`ALTER TABLE "investment_plans" ALTER COLUMN "short_description" DROP NOT NULL`);
    await queryRunner.query(`ALTER TABLE "investment_plans" ALTER COLUMN "slug" DROP NOT NULL`);
    await queryRunner.query(`UPDATE "investment_plans" SET "slug" = NULL, "short_description" = NULL, "full_description" = NULL`);
  }
}
