import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AddPerformanceIndexes1700000034000 implements MigrationInterface {
  name = 'AddPerformanceIndexes1700000034000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_mfs_tx_agent_status_type_created"
      ON "mfs_transactions" ("agent_id", "status", "transaction_type", "created_at" DESC)
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_mfs_tx_admin_req_status_created"
      ON "mfs_transactions" ("is_admin_cash_operation_request", "status", "created_at" DESC)
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_mfs_tx_messages_tx_created"
      ON "mfs_transaction_messages" ("transaction_id", "created_at" ASC)
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_agent_notifications_agent_read_created"
      ON "agent_notifications" ("agent_id", "is_read", "created_at" DESC)
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_tx_commissions_agent_status_created"
      ON "transaction_commissions" ("agent_id", "status", "created_at" DESC)
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_audit_logs_module_created"
      ON "audit_logs" ("module", "created_at" DESC)
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_audit_logs_module_created"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_tx_commissions_agent_status_created"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_agent_notifications_agent_read_created"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_mfs_tx_messages_tx_created"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_mfs_tx_admin_req_status_created"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_mfs_tx_agent_status_type_created"`);
  }
}
