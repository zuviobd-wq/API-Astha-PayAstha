import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateContactPages1700000037000 implements MigrationInterface {
  name = 'CreateContactPages1700000037000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "contact_pages" (
        "id" SERIAL PRIMARY KEY,
        "slug" varchar(50) NOT NULL UNIQUE DEFAULT 'contact',
        "hero_badge" varchar(120) NOT NULL,
        "hero_title_lead" varchar(180) NOT NULL,
        "hero_title_highlight" varchar(180) NOT NULL,
        "hero_description" text NOT NULL,
        "support_email" varchar(150) NOT NULL,
        "support_email_note" varchar(200) NOT NULL,
        "support_phone" varchar(80) NOT NULL,
        "support_phone_note" varchar(200) NOT NULL,
        "support_hours_primary" varchar(180) NOT NULL,
        "support_hours_secondary" varchar(180) NOT NULL,
        "office_address" varchar(220) NOT NULL,
        "office_note" varchar(200) NOT NULL,
        "topics" jsonb NOT NULL,
        "updated_by_id" integer NULL,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now()
      )
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "contact_pages"`);
  }
}
