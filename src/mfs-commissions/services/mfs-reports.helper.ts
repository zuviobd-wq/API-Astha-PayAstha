import { Decimal } from 'decimal.js';
import type { DataSource, Repository } from 'typeorm';
import {
  formatMoney,
  toDecimal,
} from '../../common/utils/decimal.util.js';
import { RoleName } from '../../common/enums/role-name.enum.js';
import { User } from '../../users/entities/user.entity.js';
import {
  CommissionStatus,
  MfsTransactionType,
} from '../../common/enums/investment.enum.js';
import { MfsTransaction } from '../entities/mfs-transaction.entity.js';
import type { TransactionCommission } from '../entities/transaction-commission.entity.js';
import { getDhakaDateString } from '../utils/mfs-date.util.js';

/**
 * Fetches admin dashboard totals, category breakdowns, and agent breakdowns in parallel
 * using Promise.all for ~3x faster response times.
 */
export async function fetchAdminDashboardSummary(
  txRepo: Repository<MfsTransaction>,
  dataSource: DataSource,
) {
  const [totals, categoryRows, agentRows] = await Promise.all([
    txRepo
      .createQueryBuilder('tx')
      .select('COUNT(tx.id)', 'transactionCount')
      .addSelect(
        "COUNT(tx.id) FILTER (WHERE tx.status = 'PENDING' OR tx.status = 'PROCESSING')",
        'pendingCount',
      )
      .addSelect(
        "COUNT(tx.id) FILTER (WHERE tx.status = 'COMPLETED' AND tx.transaction_type = 'CASH_IN')",
        'cashInCount',
      )
      .addSelect(
        "COALESCE(SUM(tx.amount) FILTER (WHERE tx.status = 'COMPLETED' AND tx.transaction_type = 'CASH_IN'), 0)",
        'cashInAmount',
      )
      .addSelect(
        "COUNT(tx.id) FILTER (WHERE tx.status = 'COMPLETED' AND tx.transaction_type = 'CASH_OUT')",
        'cashOutCount',
      )
      .addSelect(
        "COALESCE(SUM(tx.amount) FILTER (WHERE tx.status = 'COMPLETED' AND tx.transaction_type = 'CASH_OUT'), 0)",
        'cashOutAmount',
      )
      .getRawOne(),
    txRepo
      .createQueryBuilder('tx')
      .leftJoin('tx.category', 'category')
      .select('tx.categoryId', 'categoryId')
      .addSelect("COALESCE(category.name, 'Uncategorized')", 'categoryName')
      .addSelect('COUNT(tx.id)', 'transactionCount')
      .addSelect(
        "COUNT(tx.id) FILTER (WHERE tx.status = 'COMPLETED' AND tx.transaction_type = 'CASH_IN')",
        'cashInCount',
      )
      .addSelect(
        "COALESCE(SUM(tx.amount) FILTER (WHERE tx.status = 'COMPLETED' AND tx.transaction_type = 'CASH_IN'), 0)",
        'cashInAmount',
      )
      .addSelect(
        "COUNT(tx.id) FILTER (WHERE tx.status = 'COMPLETED' AND tx.transaction_type = 'CASH_OUT')",
        'cashOutCount',
      )
      .addSelect(
        "COALESCE(SUM(tx.amount) FILTER (WHERE tx.status = 'COMPLETED' AND tx.transaction_type = 'CASH_OUT'), 0)",
        'cashOutAmount',
      )
      .groupBy('tx.categoryId')
      .addGroupBy('category.name')
      .orderBy('COUNT(tx.id)', 'DESC')
      .getRawMany(),
    dataSource
      .getRepository(User)
      .createQueryBuilder('agent')
      .innerJoin('agent.role', 'role')
      .leftJoin(MfsTransaction, 'tx', 'tx.agentId = agent.id')
      .select('agent.id', 'agentId')
      .addSelect('agent.fullName', 'agentName')
      .addSelect('agent.agentCategory', 'agentCategory')
      .addSelect('COUNT(tx.id)', 'transactionCount')
      .addSelect(
        "COUNT(tx.id) FILTER (WHERE tx.status = 'COMPLETED' AND tx.transaction_type = 'CASH_IN')",
        'cashInCount',
      )
      .addSelect(
        "COALESCE(SUM(tx.amount) FILTER (WHERE tx.status = 'COMPLETED' AND tx.transaction_type = 'CASH_IN'), 0)",
        'cashInAmount',
      )
      .addSelect(
        "COUNT(tx.id) FILTER (WHERE tx.status = 'COMPLETED' AND tx.transaction_type = 'CASH_OUT')",
        'cashOutCount',
      )
      .addSelect(
        "COALESCE(SUM(tx.amount) FILTER (WHERE tx.status = 'COMPLETED' AND tx.transaction_type = 'CASH_OUT'), 0)",
        'cashOutAmount',
      )
      .groupBy('agent.id')
      .addGroupBy('agent.fullName')
      .addGroupBy('agent.agentCategory')
      .where('role.name IN (:...agentRoles)', {
        agentRoles: [RoleName.AGENT, RoleName.STAR],
      })
      .orderBy('COUNT(tx.id)', 'DESC')
      .addOrderBy('agent.fullName', 'ASC')
      .getRawMany(),
  ]);

  const formatRows = (rows: Array<Record<string, unknown>>) =>
    rows.map((row) => ({
      ...row,
      transactionCount: Number(row.transactionCount ?? 0),
      cashInCount: Number(row.cashInCount ?? 0),
      cashInAmount: formatMoney(String(row.cashInAmount ?? 0)),
      cashOutCount: Number(row.cashOutCount ?? 0),
      cashOutAmount: formatMoney(String(row.cashOutAmount ?? 0)),
    }));

  return {
    totals: {
      transactionCount: Number(totals?.transactionCount ?? 0),
      pendingCount: Number(totals?.pendingCount ?? 0),
      cashInCount: Number(totals?.cashInCount ?? 0),
      cashInAmount: formatMoney(totals?.cashInAmount ?? 0),
      cashOutCount: Number(totals?.cashOutCount ?? 0),
      cashOutAmount: formatMoney(totals?.cashOutAmount ?? 0),
    },
    categories: formatRows(categoryRows),
    agents: formatRows(agentRows),
  };
}

export async function fetchAdminReports(
  txCommRepo: Repository<TransactionCommission>,
  options: {
    period?: 'daily' | 'weekly' | 'monthly';
    dateFrom?: string;
    dateTo?: string;
  },
) {
  const period = options.period ?? 'daily';
  const now = new Date();
  const todayStr = getDhakaDateString(now);

  let fromDate = options.dateFrom;
  if (!fromDate) {
    if (period === 'weekly') {
      const d = new Date(now.getTime() - 6 * 24 * 60 * 60 * 1000);
      fromDate = getDhakaDateString(d);
    } else if (period === 'monthly') {
      fromDate = `${todayStr.slice(0, 7)}-01`;
    } else {
      fromDate = todayStr;
    }
  }
  const toDate = options.dateTo ?? todayStr;

  const rows = await txCommRepo
    .createQueryBuilder('tc')
    .leftJoin('tc.agent', 'agent')
    .addSelect(['agent.id', 'agent.fullName', 'agent.email'])
    .where('tc.commissionDate >= :fromDate', { fromDate })
    .andWhere('tc.commissionDate <= :toDate', { toDate })
    .andWhere('tc.status != :rev', { rev: CommissionStatus.REVERSED })
    .getMany();

  let totalCashInVolume = new Decimal(0);
  let totalCashOutVolume = new Decimal(0);
  let totalCashInCommission = new Decimal(0);
  let totalCashOutCommission = new Decimal(0);

  const agentMap = new Map<
    number,
    {
      agentId: number;
      agentName: string;
      agentEmail: string;
      cashInVolume: Decimal;
      cashOutVolume: Decimal;
      cashInCommission: Decimal;
      cashOutCommission: Decimal;
      txCount: number;
    }
  >();

  for (const r of rows) {
    const amt = toDecimal(r.transactionAmount);
    const comm = toDecimal(r.commissionAmount);
    const entry = agentMap.get(r.agentId) ?? {
      agentId: r.agentId,
      agentName: r.agent?.fullName ?? `Agent #${r.agentId}`,
      agentEmail: r.agent?.email ?? '',
      cashInVolume: new Decimal(0),
      cashOutVolume: new Decimal(0),
      cashInCommission: new Decimal(0),
      cashOutCommission: new Decimal(0),
      txCount: 0,
    };

    entry.txCount += 1;
    if (r.transactionType === MfsTransactionType.CASH_IN) {
      totalCashInVolume = totalCashInVolume.plus(amt);
      totalCashInCommission = totalCashInCommission.plus(comm);
      entry.cashInVolume = entry.cashInVolume.plus(amt);
      entry.cashInCommission = entry.cashInCommission.plus(comm);
    } else {
      totalCashOutVolume = totalCashOutVolume.plus(amt);
      totalCashOutCommission = totalCashOutCommission.plus(comm);
      entry.cashOutVolume = entry.cashOutVolume.plus(amt);
      entry.cashOutCommission = entry.cashOutCommission.plus(comm);
    }

    agentMap.set(r.agentId, entry);
  }

  const agentPerformance = Array.from(agentMap.values()).map((a) => ({
    agentId: a.agentId,
    agentName: a.agentName,
    agentEmail: a.agentEmail,
    txCount: a.txCount,
    cashInVolume: formatMoney(a.cashInVolume),
    cashOutVolume: formatMoney(a.cashOutVolume),
    totalVolume: formatMoney(a.cashInVolume.plus(a.cashOutVolume)),
    cashInCommission: formatMoney(a.cashInCommission),
    cashOutCommission: formatMoney(a.cashOutCommission),
    totalCommission: formatMoney(
      a.cashInCommission.plus(a.cashOutCommission),
    ),
  }));

  return {
    period,
    dateFrom: fromDate,
    dateTo: toDate,
    totalTransactions: rows.length,
    totalCashInVolume: formatMoney(totalCashInVolume),
    totalCashOutVolume: formatMoney(totalCashOutVolume),
    totalEligibleVolume: formatMoney(
      totalCashInVolume.plus(totalCashOutVolume),
    ),
    totalCashInCommission: formatMoney(totalCashInCommission),
    totalCashOutCommission: formatMoney(totalCashOutCommission),
    totalCommission: formatMoney(
      totalCashInCommission.plus(totalCashOutCommission),
    ),
    agentPerformance,
  };
}
