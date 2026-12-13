import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import {
  MfsTransactionStatus,
  MfsTransactionType,
  PlanStatus,
} from '../common/enums/investment.enum.js';
import { RoleName } from '../common/enums/role-name.enum.js';
import { UserStatus } from '../common/enums/user-status.enum.js';

@Injectable()
export class PublicHomeService {
  constructor(private readonly dataSource: DataSource) {}

  async getStats() {
    const [agentRow, categoryRow, txRow] = await Promise.all([
      this.dataSource.query<Array<{ count: string }>>(
        `SELECT COUNT(*)::text AS count
         FROM users u
         INNER JOIN roles r ON r.id = u.role_id
         WHERE u.deleted_at IS NULL
           AND u.status = $1
           AND r.name IN ($2, $3)`,
        [UserStatus.ACTIVE, RoleName.AGENT, RoleName.STAR],
      ),
      this.dataSource.query<Array<{ count: string }>>(
        `SELECT COUNT(*)::text AS count
         FROM investment_plans
         WHERE deleted_at IS NULL AND status = $1`,
        [PlanStatus.ACTIVE],
      ),
      this.dataSource.query<
        Array<{
          total_count: string;
          total_volume: string;
          cash_in_volume: string;
          cash_out_volume: string;
        }>
      >(
        `SELECT
           COUNT(*)::text AS total_count,
           COALESCE(SUM(amount), 0)::text AS total_volume,
           COALESCE(SUM(CASE WHEN transaction_type = $1 THEN amount ELSE 0 END), 0)::text AS cash_in_volume,
           COALESCE(SUM(CASE WHEN transaction_type = $2 THEN amount ELSE 0 END), 0)::text AS cash_out_volume
         FROM mfs_transactions
         WHERE status = $3`,
        [
          MfsTransactionType.CASH_IN,
          MfsTransactionType.CASH_OUT,
          MfsTransactionStatus.COMPLETED,
        ],
      ),
    ]);

    return {
      totalAgents: Number(agentRow[0]?.count ?? 0),
      totalCategories: Number(categoryRow[0]?.count ?? 0),
      totalTransactions: Number(txRow[0]?.total_count ?? 0),
      totalVolume: Number(txRow[0]?.total_volume ?? 0),
      cashInVolume: Number(txRow[0]?.cash_in_volume ?? 0),
      cashOutVolume: Number(txRow[0]?.cash_out_volume ?? 0),
    };
  }

  async getLiveFeed(limit = 8) {
    const safeLimit = Math.min(20, Math.max(1, Math.trunc(limit)));
    const [rows, stats] = await Promise.all([
      this.dataSource.query<
        Array<{
          id: number;
          agent_id: number;
          transaction_type: MfsTransactionType;
          amount: string;
        }>
      >(
        `SELECT id, agent_id, transaction_type, amount::text AS amount
         FROM mfs_transactions
         WHERE status = $1
         ORDER BY created_at DESC, id DESC
         LIMIT $2`,
        [MfsTransactionStatus.COMPLETED, safeLimit],
      ),
      this.getStats(),
    ]);

    const feed = rows.map((row) => {
      const numericAmount = Number(row.amount ?? 0);
      return {
        id: row.id,
        type:
          row.transaction_type === MfsTransactionType.CASH_IN
            ? ('Cash-In' as const)
            : ('Cash-Out' as const),
        agent: `Agent #${row.agent_id}`,
        rawAmount: numericAmount,
        amount: `৳${numericAmount.toLocaleString('en-US', {
          maximumFractionDigits: 2,
        })}`,
      };
    });

    return {
      feed,
      totalVolume: stats.totalVolume,
    };
  }

  async getRecentActivity(limit = 8) {
    const safeLimit = Math.min(20, Math.max(1, Math.trunc(limit)));
    const rows = await this.dataSource.query<
      Array<{
        id: number;
        agent_id: number;
        transaction_type: MfsTransactionType;
        amount: string;
        completed_at: Date;
        category_name: string | null;
        category_tier: string | null;
      }>
    >(
      `SELECT
         tx.id,
         tx.agent_id,
         tx.transaction_type,
         tx.amount::text AS amount,
         COALESCE(tx.verified_at, tx.updated_at, tx.created_at) AS completed_at,
         p.name AS category_name,
         COALESCE(tx.category_tier_snapshot, p.category_tier) AS category_tier
       FROM mfs_transactions tx
       LEFT JOIN investment_plans p ON p.id = tx.category_id
       WHERE tx.status = $1
       ORDER BY COALESCE(tx.verified_at, tx.updated_at, tx.created_at) DESC, tx.id DESC
       LIMIT $2`,
      [MfsTransactionStatus.COMPLETED, safeLimit],
    );

    return rows.map((row) => ({
      id: `tx-${row.id}`,
      agentName: `Agent #${row.agent_id}`,
      type:
        row.transaction_type === MfsTransactionType.CASH_IN
          ? ('CASH_IN' as const)
          : ('CASH_OUT' as const),
      amount: Number(row.amount ?? 0),
      completedAt: new Date(row.completed_at).toISOString(),
      category:
        row.category_name ??
        (row.category_tier ? `Category ${row.category_tier}` : 'Verified'),
    }));
  }

  async getAgentNetwork() {
    const [categoryRows, agentRows] = await Promise.all([
      this.dataSource.query<
        Array<{
          id: number;
          name: string;
          category_tier: string;
          agent_count: string;
        }>
      >(
        `SELECT
           p.id,
           p.name,
           p.category_tier,
           COUNT(u.id)::text AS agent_count
         FROM investment_plans p
         LEFT JOIN users u
           ON u.agent_category_id = p.id
           AND u.deleted_at IS NULL
           AND u.status = $1
         WHERE p.deleted_at IS NULL AND p.status = $2
         GROUP BY p.id, p.name, p.category_tier
         ORDER BY p.category_tier ASC, p.id ASC`,
        [UserStatus.ACTIVE, PlanStatus.ACTIVE],
      ),
      this.dataSource.query<
        Array<{
          id: number;
          agent_category: string | null;
          category_name: string | null;
          address: string | null;
        }>
      >(
        `SELECT
           u.id,
           u.agent_category,
           p.name AS category_name,
           u.address
         FROM users u
         INNER JOIN roles r ON r.id = u.role_id
         LEFT JOIN investment_plans p ON p.id = u.agent_category_id
         WHERE u.deleted_at IS NULL
           AND u.status = $1
           AND r.name IN ($2, $3)
         ORDER BY u.id DESC
         LIMIT 12`,
        [UserStatus.ACTIVE, RoleName.AGENT, RoleName.STAR],
      ),
    ]);

    const categories = categoryRows.map((c) => ({
      id: String(c.id),
      name: c.name || `Category ${c.category_tier}`,
      agentCount: Number(c.agent_count ?? 0),
    }));

    const agents = agentRows.map((a) => ({
      id: `agent-${a.id}`,
      name: `Agent #${a.id}`,
      category:
        a.category_name ??
        (a.agent_category ? `Category ${a.agent_category}` : 'Verified'),
      region: a.address?.trim()
        ? a.address.trim().split(',').slice(-1)[0].trim()
        : 'Bangladesh',
    }));

    const totalAgents = categories.reduce((sum, c) => sum + c.agentCount, 0);

    return {
      totalAgents: Math.max(totalAgents, agents.length),
      categories,
      agents,
    };
  }
}
