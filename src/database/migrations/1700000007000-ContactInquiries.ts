import { MigrationInterface, QueryRunner } from 'typeorm';

export class ContactInquiries1700000007000 implements MigrationInterface {
  name = 'ContactInquiries1700000007000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`CREATE TABLE "contact_inquiries" (
      "id" SERIAL NOT NULL,
      "name" character varying(150) NOT NULL,
      "email" character varying(254) NOT NULL,
      "subject" character varying(100) NOT NULL,
      "message" text NOT NULL,
      "created_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
      CONSTRAINT "PK_CONTACT_INQUIRIES" PRIMARY KEY ("id")
    )`);
    await queryRunner.query(`CREATE INDEX "IDX_CONTACT_INQUIRIES_CREATED_AT" ON "contact_inquiries" ("created_at")`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX "IDX_CONTACT_INQUIRIES_CREATED_AT"`);
    await queryRunner.query(`DROP TABLE "contact_inquiries"`);
  }
}
