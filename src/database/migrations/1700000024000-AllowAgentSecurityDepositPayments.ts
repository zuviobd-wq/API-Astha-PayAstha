import { MigrationInterface, QueryRunner } from 'typeorm';

export class AllowAgentSecurityDepositPayments1700000024000 implements MigrationInterface {
  name = 'AllowAgentSecurityDepositPayments1700000024000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      INSERT INTO "permissions" ("name", "permission_key", "module", "page_name", "action", "description")
      VALUES ('Submit Security Deposit Payment', 'security_deposit_payments.create', 'security_deposits', 'Security Deposit', 'CREATE', 'Submit a security deposit payment for administrator review')
      ON CONFLICT ("permission_key") DO NOTHING
    `);

    await queryRunner.query(`
      INSERT INTO "role_permissions" ("role_id", "permission_id")
      SELECT r."id", p."id"
      FROM "roles" r
      CROSS JOIN "permissions" p
      WHERE r."name" = 'AGENT'
        AND p."permission_key" = 'security_deposit_payments.create'
      ON CONFLICT ("role_id", "permission_id") DO NOTHING
    `);
  }

  public async down(): Promise<void> {
    // Keep this narrowly scoped capability for agents with pending deposit flows.
  }
}
