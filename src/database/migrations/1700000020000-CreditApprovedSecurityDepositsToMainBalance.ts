import { MigrationInterface, QueryRunner } from 'typeorm';
import { Decimal } from 'decimal.js';

interface ApprovedDepositRow {
  id: number;
  agent_id: number;
  category_id: number;
  category_tier: string;
  amount: string;
  payment_method_id: number;
  sender_account_number: string;
  transaction_id: string;
  payment_date: Date;
  proof_image_url: string;
  reviewed_by: number | null;
  reviewed_at: Date | null;
}

export class CreditApprovedSecurityDepositsToMainBalance1700000020000
  implements MigrationInterface
{
  name = 'CreditApprovedSecurityDepositsToMainBalance1700000020000';

  async up(queryRunner: QueryRunner): Promise<void> {
    const deposits: ApprovedDepositRow[] = await queryRunner.query(`
      SELECT id, agent_id, category_id, category_tier, amount, payment_method_id,
             sender_account_number, transaction_id, payment_date, proof_image_url,
             reviewed_by, reviewed_at
      FROM security_deposit_payments
      WHERE status = 'APPROVED'
      ORDER BY agent_id ASC, reviewed_at ASC NULLS FIRST, id ASC
    `);

    for (const deposit of deposits) {
      const externalReferenceId = `SECURITY-DEPOSIT-${deposit.id}`;
      const existing = await queryRunner.query(
        `SELECT id FROM mfs_transactions WHERE external_reference_id = $1`,
        [externalReferenceId],
      );
      if (existing.length > 0) continue;

      await queryRunner.query(
        `INSERT INTO agent_balances (agent_id, balance, reserved_balance)
         VALUES ($1, 0.00, 0.00)
         ON CONFLICT (agent_id) DO NOTHING`,
        [deposit.agent_id],
      );
      const [balance] = await queryRunner.query(
        `SELECT balance, reserved_balance FROM agent_balances
         WHERE agent_id = $1 FOR UPDATE`,
        [deposit.agent_id],
      );

      const before = new Decimal(balance.balance);
      const after = before.plus(deposit.amount);
      const transactionCode = `SD-${deposit.id}`;
      const idempotencyKey = externalReferenceId;
      const now = new Date();
      const [transaction] = await queryRunner.query(
        `INSERT INTO mfs_transactions (
           transaction_code, agent_id, payment_channel_id, payment_method_id,
           category_id, category_tier_snapshot, sender_account_number,
           payment_screenshot_url, performed_by_id, requires_agent_acknowledgement,
           agent_acknowledged_at, cycle_number, balance_before, balance_after,
           rejection_reason, channel_code, transaction_type, amount,
           external_reference_id, customer_reference, transaction_date,
           verification_status, status, commission_rate, commission_amount,
           commission_generated, verified_by, verified_at, notes, idempotency_key,
           created_at, updated_at
         ) VALUES (
           $1, $2, NULL,
           CASE WHEN EXISTS (SELECT 1 FROM payment_methods WHERE id = $3) THEN $3 ELSE NULL END,
           $4, $5, $6, $7, $8, false, NULL, 0, $9, $10, NULL, 'ADMIN',
           'CASH_IN', $11, $12, $6, $13, 'VERIFIED', 'COMPLETED', 0.00, 0.00,
           false, $8, $13, $14, $15, $13, $13
         ) RETURNING id`,
        [
          transactionCode,
          deposit.agent_id,
          deposit.payment_method_id,
          deposit.category_id,
          deposit.category_tier,
          deposit.sender_account_number,
          deposit.proof_image_url,
          deposit.reviewed_by,
          before.toFixed(2),
          after.toFixed(2),
          new Decimal(deposit.amount).toFixed(2),
          externalReferenceId,
          now,
          `Approved security deposit #${deposit.id} credited to agent main balance`,
          idempotencyKey,
        ],
      );

      await queryRunner.query(
        `UPDATE agent_balances SET balance = $2, updated_at = $3 WHERE agent_id = $1`,
        [deposit.agent_id, after.toFixed(2), now],
      );
      await queryRunner.query(
        `INSERT INTO agent_balance_ledger (
           agent_id, mfs_transaction_id, entry_type, amount, balance_before,
           balance_after, reserved_before, reserved_after, description, created_at
         ) VALUES ($1, $2, 'ADMIN_CASH_IN', $3, $4, $5, $6, $6, $7, $8)`,
        [
          deposit.agent_id,
          transaction.id,
          new Decimal(deposit.amount).toFixed(2),
          before.toFixed(2),
          after.toFixed(2),
          new Decimal(balance.reserved_balance).toFixed(2),
          `Approved security deposit #${deposit.id} credited to main balance`,
          now,
        ],
      );
    }
  }

  async down(): Promise<void> {
    throw new Error(
      'Security deposit credits are financial history; reverse them with audited transactions instead of reverting this migration.',
    );
  }
}
