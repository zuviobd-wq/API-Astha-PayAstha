import { MigrationInterface, QueryRunner } from 'typeorm';

export class SecurityDepositCommissions1700000016000 implements MigrationInterface {
  name = 'SecurityDepositCommissions1700000016000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "commissions" ALTER COLUMN "investment_id" DROP NOT NULL`);
    await queryRunner.query(`ALTER TABLE "commissions" ADD COLUMN "commission_source" varchar(30) NOT NULL DEFAULT 'INVESTMENT'`);
    await queryRunner.query(`CREATE UNIQUE INDEX "UQ_COMMISSIONS_SECURITY_DEPOSIT_AGENT_DATE" ON "commissions" ("agent_id", "commission_date") WHERE "commission_source" = 'SECURITY_DEPOSIT'`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    const [{ count }] = await queryRunner.query(`SELECT COUNT(*)::int AS count FROM "commissions" WHERE "commission_source" = 'SECURITY_DEPOSIT'`);
    if (count > 0) {
      throw new Error('Cannot revert while security-deposit commission history exists; preserve these financial records.');
    }
    await queryRunner.query(`DROP INDEX "UQ_COMMISSIONS_SECURITY_DEPOSIT_AGENT_DATE"`);
    await queryRunner.query(`ALTER TABLE "commissions" DROP COLUMN "commission_source"`);
    await queryRunner.query(`ALTER TABLE "commissions" ALTER COLUMN "investment_id" SET NOT NULL`);
  }
}
