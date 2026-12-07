import { MigrationInterface, QueryRunner } from 'typeorm';

export class SeedInvestmentPermissions1700000003000 implements MigrationInterface {
  name = 'SeedInvestmentPermissions1700000003000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const permissions: Array<[string, string, string, string, string, string]> = [
      ['View Investment Plans', 'investment_plans.view', 'investment_plans', 'Investment Plans', 'VIEW', 'View investment plans'],
      ['Create Investment Plans', 'investment_plans.create', 'investment_plans', 'Investment Plans', 'CREATE', 'Create investment plans'],
      ['Update Investment Plans', 'investment_plans.update', 'investment_plans', 'Investment Plans', 'UPDATE', 'Edit or toggle investment plans'],
      ['Delete Investment Plans', 'investment_plans.delete', 'investment_plans', 'Investment Plans', 'DELETE', 'Delete investment plans'],

      ['View Investments', 'investments.view', 'investments', 'Investments', 'VIEW', 'View investment requests'],
      ['Create Investments', 'investments.create', 'investments', 'Investments', 'CREATE', 'Submit investment requests'],
      ['Approve Investments', 'investments.approve', 'investments', 'Investments', 'APPROVE', 'Approve or reject investment requests'],
      ['Manage Investments', 'investments.manage', 'investments', 'Investments', 'MANAGE', 'Full admin management of investments'],

      ['View Payment Methods', 'payment_methods.view', 'payment_methods', 'Payment Methods', 'VIEW', 'View payment methods'],
      ['Create Payment Methods', 'payment_methods.create', 'payment_methods', 'Payment Methods', 'CREATE', 'Create payment methods'],
      ['Update Payment Methods', 'payment_methods.update', 'payment_methods', 'Payment Methods', 'UPDATE', 'Edit or toggle payment methods'],
      ['Delete Payment Methods', 'payment_methods.delete', 'payment_methods', 'Payment Methods', 'DELETE', 'Delete payment methods'],

      ['View Commissions', 'commissions.view', 'commissions', 'Commissions', 'VIEW', 'View commission history and summary'],
      ['Manage Commissions', 'commissions.manage', 'commissions', 'Commissions', 'MANAGE', 'Configure agent commission rates and generate commissions'],

      ['View Withdrawals', 'withdrawals.view', 'withdrawals', 'Withdrawals', 'VIEW', 'View withdrawal requests'],
      ['Create Withdrawals', 'withdrawals.create', 'withdrawals', 'Withdrawals', 'CREATE', 'Submit weekly withdrawal requests'],
      ['Approve Withdrawals', 'withdrawals.approve', 'withdrawals', 'Withdrawals', 'APPROVE', 'Approve or reject withdrawal requests'],

      ['View Transactions', 'transactions.view', 'transactions', 'Transactions', 'VIEW', 'View daily transactions and limits'],
      ['Create Transactions', 'transactions.create', 'transactions', 'Transactions', 'CREATE', 'Submit transactions within daily limit'],
      ['Manage Transactions', 'transactions.manage', 'transactions', 'Transactions', 'MANAGE', 'Admin monitoring of all agent transactions'],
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

    // Grant all permissions to ADMIN
    await queryRunner.query(`
      INSERT INTO "role_permissions" ("role_id", "permission_id")
      SELECT r."id", p."id"
      FROM "roles" r
      CROSS JOIN "permissions" p
      WHERE r."name" = 'ADMIN'
      ON CONFLICT ("role_id", "permission_id") DO NOTHING
    `);

    // Grant default Agent permissions
    const agentKeys = [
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
    ];
    await queryRunner.query(
      `
      INSERT INTO "role_permissions" ("role_id", "permission_id")
      SELECT r."id", p."id"
      FROM "roles" r
      CROSS JOIN "permissions" p
      WHERE r."name" = 'AGENT' AND p."permission_key" = ANY($1)
      ON CONFLICT ("role_id", "permission_id") DO NOTHING
      `,
      [agentKeys],
    );

    // Seed 2 initial active investment plans so homepage and tests have real plans
    await queryRunner.query(`
      INSERT INTO "investment_plans" (
        "name", "investment_amount", "min_amount", "max_amount",
        "daily_commission_rate", "duration_days", "description", "terms_and_conditions", "status"
      )
      VALUES
        (
          'Grow Plan',
          50000.00,
          20000.00,
          200000.00,
          1.70,
          90,
          'Structured 90-day growth plan with daily commission settlements and full transaction limit coverage.',
          'Commissions begin after admin payment verification. Weekly withdrawals are open every Sunday.',
          'ACTIVE'
        ),
        (
          'Secure Plus',
          100000.00,
          50000.00,
          500000.00,
          2.10,
          120,
          'High-capacity agent plan offering elevated daily transaction limits and steady daily returns.',
          'Commissions accrue daily once approved. Duplicate or unverified payment proofs will be rejected.',
          'ACTIVE'
        )
      ON CONFLICT DO NOTHING
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DELETE FROM "investment_plans" WHERE "name" IN ('Grow Plan', 'Secure Plus')`);
    await queryRunner.query(`
      DELETE FROM "permissions"
      WHERE "module" IN (
        'investment_plans', 'investments', 'payment_methods',
        'commissions', 'withdrawals', 'transactions'
      )
    `);
  }
}
