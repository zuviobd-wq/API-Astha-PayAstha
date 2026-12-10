import { MigrationInterface, QueryRunner } from 'typeorm';

export class RestoreAgentRole1700000022000 implements MigrationInterface {
  name = 'RestoreAgentRole1700000022000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      INSERT INTO "roles" ("name", "description", "is_system_role")
      VALUES ('AGENT', 'Authorized agent with access to assigned service categories', true)
      ON CONFLICT ("name") DO NOTHING
    `);

    await queryRunner.query(`
      INSERT INTO "role_permissions" ("role_id", "permission_id")
      SELECT r."id", p."id"
      FROM "roles" r
      CROSS JOIN "permissions" p
      WHERE r."name" = 'AGENT'
        AND p."permission_key" = ANY(ARRAY[
          'dashboard.view',
          'investment_plans.view',
          'investments.view',
          'investments.create',
          'payment_methods.view',
          'commissions.view',
          'withdrawals.view',
          'withdrawals.create',
          'transactions.view',
          'transactions.create',
          'mfs_transactions.view',
          'mfs_transactions.create'
        ])
      ON CONFLICT ("role_id", "permission_id") DO NOTHING
    `);
  }

  public async down(): Promise<void> {
    // Keep the built-in role and its permission assignments to protect users
    // created after this repair migration has been applied.
  }
}
