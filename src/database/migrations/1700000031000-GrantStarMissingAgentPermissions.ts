import { MigrationInterface, QueryRunner } from 'typeorm';

export class GrantStarMissingAgentPermissions1700000031000 implements MigrationInterface {
  name = 'GrantStarMissingAgentPermissions1700000031000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      INSERT INTO "role_permissions" ("role_id", "permission_id")
      SELECT r."id", p."id"
      FROM "roles" r
      CROSS JOIN "permissions" p
      WHERE r."name" = 'STAR'
        AND p."permission_key" IN (
          'security_deposit_payments.create',
          'mfs_transactions.cash_in.create'
        )
      ON CONFLICT ("role_id", "permission_id") DO NOTHING
    `);
  }

  public async down(): Promise<void> {
    // Keep STAR permissions aligned with AGENT capabilities.
  }
}
