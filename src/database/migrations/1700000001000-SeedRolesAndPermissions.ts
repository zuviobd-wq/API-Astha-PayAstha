import { MigrationInterface, QueryRunner } from 'typeorm';

export class SeedRolesAndPermissions1700000001000 implements MigrationInterface {
  name = 'SeedRolesAndPermissions1700000001000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      INSERT INTO "roles" ("name", "description", "is_system_role")
      VALUES
        ('ADMIN', 'Super administrator with unrestricted access across all modules and permissions', true),
        ('AGENT', 'Authorized agent with permissions delegated by ADMIN', true),
        ('EMPLOYEE', 'Employee with individually assigned page-level and action-level permissions', true)
      ON CONFLICT ("name") DO NOTHING
    `);

    const permissions: Array<[string, string, string, string, string, string]> = [
      ['View Dashboard', 'dashboard.view', 'dashboard', 'Dashboard', 'VIEW', 'Access main dashboard overview'],
      ['View Employees', 'employees.view', 'employees', 'Employees', 'VIEW', 'View employee accounts and list'],
      ['Create Employees', 'employees.create', 'employees', 'Employees', 'CREATE', 'Create new employee accounts'],
      ['Update Employees', 'employees.update', 'employees', 'Employees', 'UPDATE', 'Update employee account details'],
      ['Delete Employees', 'employees.delete', 'employees', 'Employees', 'DELETE', 'Soft delete or deactivate employee accounts'],
      ['Assign Employee Permissions', 'employees.permissions.assign', 'employees', 'Employees', 'MANAGE', 'Assign or revoke employee permissions'],
      ['View Users', 'users.view', 'users', 'Users', 'VIEW', 'View all user accounts'],
      ['Create Users', 'users.create', 'users', 'Users', 'CREATE', 'Create user accounts'],
      ['Update Users', 'users.update', 'users', 'Users', 'UPDATE', 'Update user accounts and statuses'],
      ['Delete Users', 'users.delete', 'users', 'Users', 'DELETE', 'Delete or deactivate user accounts'],
      ['Manage Roles', 'roles.manage', 'roles', 'Roles', 'MANAGE', 'View and manage role permissions'],
      ['View Permissions', 'permissions.view', 'permissions', 'Permissions', 'VIEW', 'View available system permissions'],
      ['View Donations', 'donations.view', 'donations', 'Donations', 'VIEW', 'View donations page and records'],
      ['Create Donations', 'donations.create', 'donations', 'Donations', 'CREATE', 'Create new donation records'],
      ['Update Donations', 'donations.update', 'donations', 'Donations', 'UPDATE', 'Update donation records'],
      ['Delete Donations', 'donations.delete', 'donations', 'Donations', 'DELETE', 'Delete donation records'],
      ['Approve Donations', 'donations.approve', 'donations', 'Donations', 'APPROVE', 'Approve pending donations'],
      ['Export Donations', 'donations.export', 'donations', 'Donations', 'EXPORT', 'Export donations data'],
      ['View Reports', 'reports.view', 'reports', 'Reports', 'VIEW', 'View analytics and financial reports'],
      ['Export Reports', 'reports.export', 'reports', 'Reports', 'EXPORT', 'Export financial and operational reports'],
      ['View Settings', 'settings.view', 'settings', 'Settings', 'VIEW', 'View system settings'],
      ['Update Settings', 'settings.update', 'settings', 'Settings', 'UPDATE', 'Modify system settings'],
      ['View Audit Logs', 'audit_logs.view', 'audit_logs', 'Audit Logs', 'VIEW', 'View system audit logs and user activity'],
    ];

    for (const [name, permissionKey, module, pageName, action, description] of permissions) {
      await queryRunner.query(
        `
        INSERT INTO "permissions" ("name", "permission_key", "module", "page_name", "action", "description")
        VALUES ($1, $2, $3, $4, $5, $6)
        ON CONFLICT ("permission_key") DO NOTHING
        `,
        [name, permissionKey, module, pageName, action, description],
      );
    }

    // Grant all permissions to ADMIN role in role_permissions as well for consistency
    await queryRunner.query(`
      INSERT INTO "role_permissions" ("role_id", "permission_id")
      SELECT r."id", p."id"
      FROM "roles" r
      CROSS JOIN "permissions" p
      WHERE r."name" = 'ADMIN'
      ON CONFLICT ("role_id", "permission_id") DO NOTHING
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DELETE FROM "role_permissions"`);
    await queryRunner.query(`DELETE FROM "permissions"`);
    await queryRunner.query(`DELETE FROM "roles" WHERE "name" IN ('ADMIN', 'AGENT', 'EMPLOYEE')`);
  }
}
