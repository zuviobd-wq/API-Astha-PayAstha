import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddStarRole1700000011000 implements MigrationInterface {
  name = 'AddStarRole1700000011000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      INSERT INTO "roles" ("name", "description", "is_system_role")
      VALUES ('STAR', 'Agent-style role for category cash-in, cash-out, and transaction commissions', true)
      ON CONFLICT ("name") DO NOTHING
    `);

    await queryRunner.query(`
      INSERT INTO "role_permissions" ("role_id", "permission_id")
      SELECT star_role."id", role_permission."permission_id"
      FROM "roles" star_role
      JOIN "roles" agent_role ON agent_role."name" = 'AGENT'
      JOIN "role_permissions" role_permission ON role_permission."role_id" = agent_role."id"
      WHERE star_role."name" = 'STAR'
      ON CONFLICT ("role_id", "permission_id") DO NOTHING
    `);
  }

  public async down(): Promise<void> {
    throw new Error(
      'STAR role assignments and permissions are operational data; use a forward migration to change this role.',
    );
  }
}
