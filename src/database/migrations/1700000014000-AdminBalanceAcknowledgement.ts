import { MigrationInterface, QueryRunner } from 'typeorm';

export class AdminBalanceAcknowledgement1700000014000 implements MigrationInterface {
  name = 'AdminBalanceAcknowledgement1700000014000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "mfs_transactions" ADD COLUMN "requires_agent_acknowledgement" boolean NOT NULL DEFAULT false`);
    await queryRunner.query(`ALTER TABLE "mfs_transactions" ADD COLUMN "agent_acknowledged_at" timestamptz`);
    await queryRunner.query(`CREATE INDEX "IDX_MFS_TX_PENDING_AGENT_ACK" ON "mfs_transactions" ("agent_id", "created_at") WHERE "requires_agent_acknowledgement" = true AND "agent_acknowledged_at" IS NULL`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX "IDX_MFS_TX_PENDING_AGENT_ACK"`);
    await queryRunner.query(`ALTER TABLE "mfs_transactions" DROP COLUMN "agent_acknowledged_at"`);
    await queryRunner.query(`ALTER TABLE "mfs_transactions" DROP COLUMN "requires_agent_acknowledgement"`);
  }
}
