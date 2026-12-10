import { MigrationInterface, QueryRunner } from 'typeorm';

export class RestoreAgentMfsPermissions1700000023000 implements MigrationInterface {
  name = 'RestoreAgentMfsPermissions1700000023000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      INSERT INTO "permissions" ("name", "permission_key", "module", "page_name", "action", "description")
      VALUES ('View MFS Transactions', 'mfs_transactions.view', 'mfs_transactions', 'MFS Transactions', 'VIEW', 'View MFS Cash-In/Cash-Out transactions, security deposit options, and commissions')
      ON CONFLICT ("permission_key") DO NOTHING
    `);

    await queryRunner.query(`
      INSERT INTO "role_permissions" ("role_id", "permission_id")
      SELECT r."id", p."id"
      FROM "roles" r
      CROSS JOIN "permissions" p
      WHERE r."name" = 'AGENT'
        AND p."permission_key" = 'mfs_transactions.view'
      ON CONFLICT ("role_id", "permission_id") DO NOTHING
    `);
  }

  public async down(): Promise<void> {
    // Retain role permissions to avoid locking agents out after deployment.
  }
}
