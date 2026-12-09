import { MigrationInterface, QueryRunner } from 'typeorm';

export class AdminAgentActivityReads1700000018000 implements MigrationInterface {
  name = 'AdminAgentActivityReads1700000018000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "admin_activity_reads" (
        "id" SERIAL NOT NULL,
        "admin_id" integer NOT NULL,
        "audit_log_id" integer NOT NULL,
        "read_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_ADMIN_ACTIVITY_READS" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_ADMIN_ACTIVITY_READ_ADMIN_LOG" UNIQUE ("admin_id", "audit_log_id"),
        CONSTRAINT "FK_ADMIN_ACTIVITY_READ_ADMIN" FOREIGN KEY ("admin_id") REFERENCES "users"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_ADMIN_ACTIVITY_READ_AUDIT_LOG" FOREIGN KEY ("audit_log_id") REFERENCES "audit_logs"("id") ON DELETE CASCADE
      )
    `);
    await queryRunner.query(`CREATE INDEX "IDX_ADMIN_ACTIVITY_READ_ADMIN" ON "admin_activity_reads" ("admin_id")`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    const [{ count }] = await queryRunner.query(`SELECT COUNT(*)::int AS count FROM "admin_activity_reads"`);
    if (count > 0) {
      throw new Error('Cannot revert while admin activity read states exist.');
    }
    await queryRunner.query(`DROP TABLE "admin_activity_reads"`);
  }
}
