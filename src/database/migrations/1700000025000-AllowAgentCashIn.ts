import { MigrationInterface, QueryRunner } from 'typeorm';

export class AllowAgentCashIn1700000025000 implements MigrationInterface {
  name = 'AllowAgentCashIn1700000025000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      INSERT INTO "permissions" ("name", "permission_key", "module", "page_name", "action", "description")
      VALUES
        ('View Company Payment Methods', 'payment_methods.view', 'payment_methods', 'Company Payment Methods', 'VIEW', 'View active company payment methods and payment instructions'),
        ('Submit Cash-In', 'mfs_transactions.cash_in.create', 'mfs_transactions', 'MFS Transactions', 'CREATE', 'Submit Category A or B agent Cash-In requests for review')
      ON CONFLICT ("permission_key") DO NOTHING
    `);

    await queryRunner.query(`
      INSERT INTO "role_permissions" ("role_id", "permission_id")
      SELECT r."id", p."id"
      FROM "roles" r
      CROSS JOIN "permissions" p
      WHERE r."name" = 'AGENT'
        AND p."permission_key" IN ('payment_methods.view', 'mfs_transactions.cash_in.create')
      ON CONFLICT ("role_id", "permission_id") DO NOTHING
    `);
  }

  public async down(): Promise<void> {
    // Preserve active agent Cash-In access after migration rollback.
  }
}
