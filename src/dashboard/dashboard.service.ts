import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';

@Injectable()
export class DashboardService {
  constructor(private readonly dataSource: DataSource) {}

  async getAdminOverview() {
    const rows = await this.dataSource.query(`
      SELECT jsonb_build_object(
        'generatedAt', now(),
        'users', (
          SELECT jsonb_build_object(
            'total', count(*)::int,
            'active', count(*) FILTER (WHERE u.status = 'ACTIVE')::int,
            'inactive', count(*) FILTER (WHERE u.status = 'INACTIVE')::int,
            'suspended', count(*) FILTER (WHERE u.status = 'SUSPENDED')::int,
            'roles', COALESCE((
              SELECT jsonb_agg(jsonb_build_object('role', r.name, 'count', role_counts.total) ORDER BY role_counts.total DESC, r.name)
              FROM (
                SELECT role_id, count(*)::int AS total
                FROM users WHERE deleted_at IS NULL GROUP BY role_id
              ) role_counts
              JOIN roles r ON r.id = role_counts.role_id
            ), '[]'::jsonb),
            'agentsByCategory', jsonb_build_object(
              'A', count(*) FILTER (WHERE r.name IN ('AGENT', 'STAR') AND u.agent_category = 'A')::int,
              'B', count(*) FILTER (WHERE r.name IN ('AGENT', 'STAR') AND u.agent_category = 'B')::int,
              'unassigned', count(*) FILTER (WHERE r.name IN ('AGENT', 'STAR') AND u.agent_category IS NULL)::int
            )
          )
          FROM users u LEFT JOIN roles r ON r.id = u.role_id
          WHERE u.deleted_at IS NULL
        ),
        'accessControl', jsonb_build_object(
          'roles', (SELECT count(*)::int FROM roles),
          'permissions', (SELECT count(*)::int FROM permissions),
          'totalSessions', (SELECT count(*)::int FROM refresh_sessions),
          'activeSessions', (SELECT count(*)::int FROM refresh_sessions WHERE revoked_at IS NULL AND expires_at > now())
        ),
        'categories', (
          SELECT jsonb_build_object(
            'total', count(*)::int,
            'active', count(*) FILTER (WHERE status = 'ACTIVE')::int,
            'inactive', count(*) FILTER (WHERE status = 'INACTIVE')::int,
            'byTier', COALESCE((
              SELECT jsonb_object_agg(tier, total)
              FROM (SELECT category_tier AS tier, count(*)::int AS total FROM investment_plans WHERE deleted_at IS NULL GROUP BY category_tier) tiers
            ), '{}'::jsonb),
            'performance', COALESCE((
              SELECT jsonb_agg(jsonb_build_object(
                'categoryId', p.id, 'categoryName', p.name, 'tier', p.category_tier,
                'transactionCount', COALESCE(t.transaction_count, 0),
                'cashInCount', COALESCE(t.cash_in_count, 0), 'cashInAmount', COALESCE(t.cash_in_amount, 0),
                'cashOutCount', COALESCE(t.cash_out_count, 0), 'cashOutAmount', COALESCE(t.cash_out_amount, 0)
              ) ORDER BY COALESCE(t.transaction_count, 0) DESC, p.name)
              FROM investment_plans p
              LEFT JOIN (
                SELECT category_id,
                  count(*)::int AS transaction_count,
                  count(*) FILTER (WHERE status = 'COMPLETED' AND transaction_type = 'CASH_IN')::int AS cash_in_count,
                  COALESCE(sum(amount) FILTER (WHERE status = 'COMPLETED' AND transaction_type = 'CASH_IN'), 0) AS cash_in_amount,
                  count(*) FILTER (WHERE status = 'COMPLETED' AND transaction_type = 'CASH_OUT')::int AS cash_out_count,
                  COALESCE(sum(amount) FILTER (WHERE status = 'COMPLETED' AND transaction_type = 'CASH_OUT'), 0) AS cash_out_amount
                FROM mfs_transactions GROUP BY category_id
              ) t ON t.category_id = p.id
              WHERE p.deleted_at IS NULL
            ), '[]'::jsonb)
          ) FROM investment_plans WHERE deleted_at IS NULL
        ),
        'paymentMethods', (SELECT jsonb_build_object('total', count(*)::int, 'active', count(*) FILTER (WHERE status = 'ACTIVE' AND deleted_at IS NULL)::int, 'inactive', count(*) FILTER (WHERE status <> 'ACTIVE' AND deleted_at IS NULL)::int) FROM payment_methods WHERE deleted_at IS NULL),
        'paymentChannels', (SELECT jsonb_build_object('total', count(*)::int, 'active', count(*) FILTER (WHERE is_active)::int, 'inactive', count(*) FILTER (WHERE NOT is_active)::int) FROM payment_channels),
        'agentPaymentAccounts', (SELECT jsonb_build_object('total', count(*)::int, 'active', count(*) FILTER (WHERE is_active)::int, 'inactive', count(*) FILTER (WHERE NOT is_active)::int) FROM agent_payment_accounts WHERE deleted_at IS NULL),
        'transactions', (
          SELECT jsonb_build_object(
            'total', count(*)::int,
            'byStatus', COALESCE((SELECT jsonb_object_agg(status, total) FROM (SELECT status, count(*)::int AS total FROM mfs_transactions GROUP BY status) s), '{}'::jsonb),
            'completed', count(*) FILTER (WHERE status = 'COMPLETED')::int,
            'pending', count(*) FILTER (WHERE status = 'PENDING')::int,
            'processing', count(*) FILTER (WHERE status = 'PROCESSING')::int,
            'failed', count(*) FILTER (WHERE status IN ('FAILED', 'REJECTED', 'REVERSED', 'REFUNDED'))::int,
            'cashInCount', count(*) FILTER (WHERE status = 'COMPLETED' AND transaction_type = 'CASH_IN')::int,
            'cashInAmount', COALESCE(sum(amount) FILTER (WHERE status = 'COMPLETED' AND transaction_type = 'CASH_IN'), 0),
            'cashOutCount', count(*) FILTER (WHERE status = 'COMPLETED' AND transaction_type = 'CASH_OUT')::int,
            'cashOutAmount', COALESCE(sum(amount) FILTER (WHERE status = 'COMPLETED' AND transaction_type = 'CASH_OUT'), 0),
            'todayCount', count(*) FILTER (WHERE created_at >= (date_trunc('day', now() AT TIME ZONE 'Asia/Dhaka') AT TIME ZONE 'Asia/Dhaka'))::int,
            'todayAmount', COALESCE(sum(amount) FILTER (WHERE created_at >= (date_trunc('day', now() AT TIME ZONE 'Asia/Dhaka') AT TIME ZONE 'Asia/Dhaka')), 0),
            'adminRequestsPending', count(*) FILTER (WHERE is_admin_cash_operation_request AND status IN ('PENDING', 'PROCESSING'))::int,
            'recent', COALESCE((
              SELECT jsonb_agg(jsonb_build_object(
                'id', recent.id, 'transactionCode', recent.transaction_code, 'transactionType', recent.transaction_type,
                'amount', recent.amount, 'status', recent.status, 'createdAt', recent.created_at,
                'agentName', recent.agent_name, 'categoryName', recent.category_name
              ) ORDER BY recent.created_at DESC)
              FROM (
                SELECT tx.id, tx.transaction_code, tx.transaction_type, tx.amount, tx.status, tx.created_at,
                  u.full_name AS agent_name, p.name AS category_name
                FROM mfs_transactions tx
                LEFT JOIN users u ON u.id = tx.agent_id
                LEFT JOIN investment_plans p ON p.id = tx.category_id
                ORDER BY tx.created_at DESC LIMIT 8
              ) recent
            ), '[]'::jsonb)
          ) FROM mfs_transactions
        ),
        'agents', (
          SELECT jsonb_build_object(
            'total', count(*)::int,
            'active', count(*) FILTER (WHERE u.status = 'ACTIVE')::int,
            'inactive', count(*) FILTER (WHERE u.status = 'INACTIVE')::int,
            'suspended', count(*) FILTER (WHERE u.status = 'SUSPENDED')::int,
            'availableBalance', COALESCE((SELECT sum(balance) FROM agent_balances), 0),
            'reservedBalance', COALESCE((SELECT sum(reserved_balance) FROM agent_balances), 0),
            'topPerformers', COALESCE((
              SELECT jsonb_agg(jsonb_build_object('agentId', perf.id, 'agentName', perf.full_name, 'category', perf.agent_category, 'transactionCount', perf.transaction_count, 'cashInCount', perf.cash_in_count, 'cashInAmount', perf.cash_in_amount, 'cashOutCount', perf.cash_out_count, 'cashOutAmount', perf.cash_out_amount) ORDER BY perf.transaction_count DESC, perf.full_name)
              FROM (
                SELECT u.id, u.full_name, u.agent_category, count(tx.id)::int AS transaction_count,
                  count(tx.id) FILTER (WHERE tx.status = 'COMPLETED' AND tx.transaction_type = 'CASH_IN')::int AS cash_in_count,
                  COALESCE(sum(tx.amount) FILTER (WHERE tx.status = 'COMPLETED' AND tx.transaction_type = 'CASH_IN'), 0) AS cash_in_amount,
                  count(tx.id) FILTER (WHERE tx.status = 'COMPLETED' AND tx.transaction_type = 'CASH_OUT')::int AS cash_out_count,
                  COALESCE(sum(tx.amount) FILTER (WHERE tx.status = 'COMPLETED' AND tx.transaction_type = 'CASH_OUT'), 0) AS cash_out_amount
                FROM users u JOIN roles r ON r.id = u.role_id LEFT JOIN mfs_transactions tx ON tx.agent_id = u.id
                WHERE r.name IN ('AGENT', 'STAR') AND u.deleted_at IS NULL
                GROUP BY u.id, u.full_name, u.agent_category ORDER BY count(tx.id) DESC, u.full_name LIMIT 10
              ) perf
            ), '[]'::jsonb)
          ) FROM users u JOIN roles r ON r.id = u.role_id
          WHERE r.name IN ('AGENT', 'STAR') AND u.deleted_at IS NULL
        ),
        'investments', (
          SELECT jsonb_build_object('total', count(*)::int, 'byStatus', COALESCE((SELECT jsonb_object_agg(status, total) FROM (SELECT status, count(*)::int AS total FROM investments GROUP BY status) s), '{}'::jsonb), 'totalAmount', COALESCE(sum(amount), 0), 'approvedAmount', COALESCE(sum(amount) FILTER (WHERE status = 'APPROVED'), 0)) FROM investments
        ),
        'commissions', (
          SELECT jsonb_build_object('total', count(*)::int, 'byStatus', COALESCE((SELECT jsonb_object_agg(status, total) FROM (SELECT status, count(*)::int AS total FROM commissions GROUP BY status) s), '{}'::jsonb), 'totalAmount', COALESCE(sum(commission_amount), 0), 'availableAmount', COALESCE(sum(commission_amount) FILTER (WHERE status = 'AVAILABLE'), 0)) FROM commissions
        ),
        'mfsCommissions', (SELECT jsonb_build_object('count', count(*)::int, 'amount', COALESCE(sum(commission_amount), 0), 'availableCount', count(*) FILTER (WHERE status = 'AVAILABLE')::int, 'availableAmount', COALESCE(sum(commission_amount) FILTER (WHERE status = 'AVAILABLE'), 0)) FROM transaction_commissions),
        'withdrawals', (
          SELECT jsonb_build_object('total', count(*)::int, 'byStatus', COALESCE((SELECT jsonb_object_agg(status, total) FROM (SELECT status, count(*)::int AS total FROM withdrawals GROUP BY status) s), '{}'::jsonb), 'totalAmount', COALESCE(sum(amount), 0), 'pendingAmount', COALESCE(sum(amount) FILTER (WHERE status IN ('PENDING', 'PROCESSING')), 0)) FROM withdrawals
        ),
        'securityDeposits', jsonb_build_object(
          'payments', (SELECT jsonb_build_object('total', count(*)::int, 'byStatus', COALESCE((SELECT jsonb_object_agg(status, total) FROM (SELECT status, count(*)::int AS total FROM security_deposit_payments GROUP BY status) s), '{}'::jsonb), 'totalAmount', COALESCE(sum(amount), 0), 'pendingAmount', COALESCE(sum(amount) FILTER (WHERE status = 'PENDING'), 0)) FROM security_deposit_payments),
          'returns', (SELECT jsonb_build_object('total', count(*)::int, 'byStatus', COALESCE((SELECT jsonb_object_agg(status, total) FROM (SELECT status, count(*)::int AS total FROM security_deposit_returns GROUP BY status) s), '{}'::jsonb), 'totalAmount', COALESCE(sum(amount), 0), 'pendingAmount', COALESCE(sum(amount) FILTER (WHERE status = 'PENDING'), 0)) FROM security_deposit_returns)
        ),
        'legacyAgentTransactions', (SELECT jsonb_build_object('total', count(*)::int, 'byStatus', COALESCE((SELECT jsonb_object_agg(status, total) FROM (SELECT status, count(*)::int AS total FROM agent_transactions GROUP BY status) s), '{}'::jsonb), 'totalAmount', COALESCE(sum(amount), 0)) FROM agent_transactions),
        'inquiries', (SELECT jsonb_build_object('total', count(*)::int, 'today', count(*) FILTER (WHERE created_at >= (date_trunc('day', now() AT TIME ZONE 'Asia/Dhaka') AT TIME ZONE 'Asia/Dhaka'))::int) FROM contact_inquiries),
        'notifications', (SELECT jsonb_build_object('total', count(*)::int, 'unread', count(*) FILTER (WHERE NOT is_read)::int) FROM agent_notifications),
        'conversations', (SELECT jsonb_build_object('messages', count(*)::int, 'unreadFromAgents', count(*) FILTER (WHERE read_at IS NULL AND sender_role IN ('AGENT', 'STAR'))::int, 'unreadFromAdmins', count(*) FILTER (WHERE read_at IS NULL AND sender_role = 'ADMIN')::int) FROM mfs_transaction_messages),
        'ledgers', jsonb_build_object(
          'agentBalanceEntries', (SELECT count(*)::int FROM agent_balance_ledger),
          'commissionEntries', (SELECT count(*)::int FROM commission_ledger),
          'transactionVerificationRecords', (SELECT count(*)::int FROM transaction_verifications)
        ),
        'audit', jsonb_build_object(
          'total', (SELECT count(*)::int FROM audit_logs),
          'last24Hours', (SELECT count(*)::int FROM audit_logs WHERE created_at >= now() - interval '24 hours'),
          'recent', COALESCE((SELECT jsonb_agg(jsonb_build_object('id', a.id, 'action', a.action, 'module', a.module, 'description', a.description, 'actorName', u.full_name, 'createdAt', a.created_at) ORDER BY a.created_at DESC) FROM (SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT 8) a LEFT JOIN users u ON u.id = a.actor_user_id), '[]'::jsonb)
        ),
        'mfsSettings', (SELECT jsonb_build_object('total', count(*)::int, 'active', count(*) FILTER (WHERE is_active)::int) FROM mfs_commission_settings),
        'referrals', jsonb_build_object(
          'totalReferredAgents', (SELECT count(*)::int FROM users u JOIN roles r ON r.id = u.role_id WHERE r.name IN ('AGENT', 'STAR') AND u.deleted_at IS NULL AND u.referred_by_agent_id IS NOT NULL),
          'successfulReferrals', (SELECT count(*)::int FROM users u JOIN roles r ON r.id = u.role_id WHERE r.name IN ('AGENT', 'STAR') AND u.deleted_at IS NULL AND u.referred_by_agent_id IS NOT NULL AND u.security_deposit_approved_at IS NOT NULL),
          'pendingBonus', COALESCE((SELECT sum(bonus_amount) FROM referral_rewards WHERE status = 'PENDING'), 0),
          'approvedBonus', COALESCE((SELECT sum(bonus_amount) FROM referral_rewards WHERE status = 'APPROVED'), 0),
          'paidWithdrawals', COALESCE((SELECT sum(amount) FROM referral_withdrawals WHERE status = 'PAID'), 0),
          'pendingWithdrawals', COALESCE((SELECT sum(amount) FROM referral_withdrawals WHERE status IN ('PENDING', 'PROCESSING')), 0),
          'pendingWithdrawalsCount', (SELECT count(*)::int FROM referral_withdrawals WHERE status IN ('PENDING', 'PROCESSING')),
          'availableWalletBalance', COALESCE((SELECT sum(available_balance) FROM referral_wallets), 0),
          'reservedWalletBalance', COALESCE((SELECT sum(reserved_balance) FROM referral_wallets), 0)
        )
      ) AS overview
    `) as Array<{ overview: Record<string, unknown> }>;

    return rows[0]?.overview ?? {};
  }

  async getAgentLeaderboard(actorUserId: number) {
    const rows = (await this.dataSource.query(
      `
      WITH ranked AS (
        SELECT
          ROW_NUMBER() OVER (
            ORDER BY
              count(tx.id) DESC,
              (
                COALESCE(sum(tx.amount) FILTER (WHERE tx.status = 'COMPLETED' AND tx.transaction_type = 'CASH_IN'), 0) +
                COALESCE(sum(tx.amount) FILTER (WHERE tx.status = 'COMPLETED' AND tx.transaction_type = 'CASH_OUT'), 0)
              ) DESC,
              u.full_name ASC
          )::int AS rank,
          u.id AS user_id,
          u.full_name AS agent_name,
          u.agent_category AS category,
          count(tx.id)::int AS transaction_count,
          count(tx.id) FILTER (WHERE tx.status = 'COMPLETED' AND tx.transaction_type = 'CASH_IN')::int AS cash_in_count,
          COALESCE(sum(tx.amount) FILTER (WHERE tx.status = 'COMPLETED' AND tx.transaction_type = 'CASH_IN'), 0) AS cash_in_amount,
          count(tx.id) FILTER (WHERE tx.status = 'COMPLETED' AND tx.transaction_type = 'CASH_OUT')::int AS cash_out_count,
          COALESCE(sum(tx.amount) FILTER (WHERE tx.status = 'COMPLETED' AND tx.transaction_type = 'CASH_OUT'), 0) AS cash_out_amount
        FROM users u
        JOIN roles r ON r.id = u.role_id
        LEFT JOIN mfs_transactions tx ON tx.agent_id = u.id
        WHERE r.name IN ('AGENT', 'STAR') AND u.deleted_at IS NULL
        GROUP BY u.id, u.full_name, u.agent_category
      )
      SELECT jsonb_build_object(
        'generatedAt', now(),
        'totalAgents', (SELECT count(*)::int FROM ranked),
        'topPerformers', COALESCE((
          SELECT jsonb_agg(
            jsonb_build_object(
              'rank', r.rank,
              'agentId', CASE WHEN r.user_id = $1 THEN r.user_id ELSE 0 END,
              'agentName', r.agent_name,
              'category', r.category,
              'transactionCount', r.transaction_count,
              'cashInCount', r.cash_in_count,
              'cashInAmount', r.cash_in_amount,
              'cashOutCount', r.cash_out_count,
              'cashOutAmount', r.cash_out_amount,
              'isCurrentUser', (r.user_id = $1)
            )
            ORDER BY r.rank ASC
          )
          FROM (SELECT * FROM ranked ORDER BY rank ASC LIMIT 10) r
        ), '[]'::jsonb),
        'myStanding', (
          SELECT jsonb_build_object(
            'rank', r.rank,
            'agentId', r.user_id,
            'agentName', r.agent_name,
            'category', r.category,
            'transactionCount', r.transaction_count,
            'cashInCount', r.cash_in_count,
            'cashInAmount', r.cash_in_amount,
            'cashOutCount', r.cash_out_count,
            'cashOutAmount', r.cash_out_amount,
            'isCurrentUser', true
          )
          FROM ranked r
          WHERE r.user_id = $1
          LIMIT 1
        )
      ) AS leaderboard
      `,
      [actorUserId],
    )) as Array<{ leaderboard: Record<string, unknown> }>;

    return (
      rows[0]?.leaderboard ?? {
        generatedAt: new Date().toISOString(),
        totalAgents: 0,
        topPerformers: [],
        myStanding: null,
      }
    );
  }
}
