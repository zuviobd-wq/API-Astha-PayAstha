import { MigrationInterface, QueryRunner } from 'typeorm';

export class MfsTransactionMessages1700000028000 implements MigrationInterface {
  name = 'MfsTransactionMessages1700000028000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "mfs_transaction_messages" (
        "id" SERIAL PRIMARY KEY,
        "transaction_id" integer NOT NULL REFERENCES "mfs_transactions"("id") ON DELETE CASCADE,
        "sender_id" integer REFERENCES "users"("id") ON DELETE SET NULL,
        "sender_name" varchar(150) NOT NULL,
        "sender_role" varchar(20) NOT NULL,
        "content" text,
        "attachment_data" bytea,
        "attachment_mime_type" varchar(50),
        "attachment_file_name" varchar(255),
        "read_at" timestamptz,
        "created_at" timestamptz NOT NULL DEFAULT now()
      )
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_MFS_TX_MESSAGES_TRANSACTION_CREATED"
      ON "mfs_transaction_messages" ("transaction_id", "created_at")
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE IF EXISTS "mfs_transaction_messages"');
  }
}
