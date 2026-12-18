import { randomBytes } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Decimal } from 'decimal.js';
import {
  DataSource,
  type EntityManager,
  IsNull,
  Repository,
} from 'typeorm';
import { RoleName } from '../common/enums/role-name.enum.js';
import { UserStatus } from '../common/enums/user-status.enum.js';
import { RedisCacheService } from '../redis/redis-cache.service.js';
import { AgentNotification } from '../mfs-commissions/entities/agent-notification.entity.js';
import { SecurityDepositPayment } from '../security-deposits/entities/security-deposit-payment.entity.js';
import { User } from '../users/entities/user.entity.js';
import type {
  AdminReferralLeaderboardQueryDto,
  AdminReferralTreeQueryDto,
  ReferralBonusHistoryQueryDto,
} from './dto/referral.dto.js';
import {
  ReferralReward,
  ReferralRewardStatus,
} from './entities/referral-reward.entity.js';
import { ReferralWalletLedger } from './entities/referral-wallet-ledger.entity.js';
import { ReferralWallet } from './entities/referral-wallet.entity.js';
import { ReferralWithdrawal } from './entities/referral-withdrawal.entity.js';
import {
  buildReferralLink,
  getBonusForReferralLevel,
  MAX_REFERRAL_LEVEL,
} from './referral.constants.js';

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const ELIGIBLE_AGENT_ROLES: string[] = [RoleName.AGENT, RoleName.STAR];

@Injectable()
export class ReferralsService {
  constructor(
    @InjectRepository(User)
    private readonly users: Repository<User>,
    @InjectRepository(ReferralReward)
    private readonly rewards: Repository<ReferralReward>,
    @InjectRepository(ReferralWallet)
    private readonly wallets: Repository<ReferralWallet>,
    @InjectRepository(ReferralWithdrawal)
    private readonly withdrawals: Repository<ReferralWithdrawal>,
    private readonly dataSource: DataSource,
    @Optional() private readonly cache?: RedisCacheService,
  ) {}

  private normalizeEndDate(raw: string): string {
    return /^\d{4}-\d{2}-\d{2}$/.test(raw.trim())
      ? `${raw.trim()}T23:59:59.999Z`
      : raw;
  }

  async invalidateAggregateCaches(): Promise<void> {
    if (this.cache) {
      await this.cache.delByPattern('referrals:*');
    }
  }

  private createRandomCode(): string {
    const bytes = randomBytes(6);
    let suffix = '';
    for (let i = 0; i < 6; i += 1) {
      suffix += CODE_ALPHABET[bytes[i]! % CODE_ALPHABET.length];
    }
    return `SP${suffix}`;
  }

  async generateUniqueReferralCode(manager?: EntityManager): Promise<string> {
    const repo = manager ? manager.getRepository(User) : this.users;
    for (let attempt = 0; attempt < 25; attempt += 1) {
      const candidate = this.createRandomCode();
      const exists = await repo.findOne({
        where: { referralCode: candidate },
        withDeleted: true,
        select: ['id'],
      });
      if (!exists) {
        return candidate;
      }
    }
    throw new ConflictException('Unable to generate a unique referral code');
  }

  async ensureAgentReferralCode(agentId: number): Promise<{
    referralCode: string;
    referralLink: string;
  }> {
    const user = await this.users.findOne({
      where: { id: agentId, deletedAt: IsNull() },
      relations: { role: true },
    });
    if (!user) {
      throw new NotFoundException('Agent not found');
    }
    if (!user.role || !ELIGIBLE_AGENT_ROLES.includes(user.role.name)) {
      throw new BadRequestException(
        'Only eligible agent accounts can have a referral code',
      );
    }
    if (user.referralCode) {
      return {
        referralCode: user.referralCode,
        referralLink: buildReferralLink(user.referralCode),
      };
    }

    const code = await this.generateUniqueReferralCode();
    await this.users
      .createQueryBuilder()
      .update(User)
      .set({ referralCode: code })
      .where('id = :id AND referral_code IS NULL', { id: agentId })
      .execute();

    const updated = await this.users.findOne({
      where: { id: agentId },
      select: ['id', 'referralCode'],
    });
    const finalCode = updated?.referralCode ?? code;
    return {
      referralCode: finalCode,
      referralLink: buildReferralLink(finalCode),
    };
  }

  async validateReferralCode(
    rawCode: string,
    excludeUserId?: number,
  ): Promise<{
    valid: boolean;
    referralCode: string;
    referrer: {
      id: number;
      fullName: string;
      businessName: string | null;
      referralCode: string;
    };
  }> {
    const normalized = rawCode?.trim().toUpperCase();
    if (!normalized) {
      throw new BadRequestException('Referral code is required');
    }

    const referrer = await this.users
      .createQueryBuilder('u')
      .innerJoinAndSelect('u.role', 'role')
      .where('u.referralCode = :code', { code: normalized })
      .andWhere('u.deletedAt IS NULL')
      .select([
        'u.id',
        'u.fullName',
        'u.businessName',
        'u.referralCode',
        'u.status',
        'role.name',
      ])
      .getOne();

    if (!referrer || !referrer.referralCode) {
      throw new BadRequestException('Invalid referral code');
    }
    if (!ELIGIBLE_AGENT_ROLES.includes(referrer.role.name)) {
      throw new BadRequestException('Referral code does not belong to an eligible agent');
    }
    if (referrer.status !== UserStatus.ACTIVE) {
      throw new BadRequestException('Referring agent account is currently inactive');
    }
    if (excludeUserId && referrer.id === excludeUserId) {
      throw new BadRequestException('Self-referral is not allowed');
    }

    return {
      valid: true,
      referralCode: referrer.referralCode,
      referrer: {
        id: referrer.id,
        fullName: referrer.fullName,
        businessName: referrer.businessName,
        referralCode: referrer.referralCode,
      },
    };
  }

  /**
   * Creates Level 1 (৳400) and Level 2 (৳50) PENDING referral rewards when a
   * referred agent registers. Never creates rewards for Level 3+.
   */
  async createPendingRewardsForRegisteredAgent(
    manager: EntityManager,
    referredAgentId: number,
    directReferrerId: number,
    now = new Date(),
  ): Promise<ReferralReward[]> {
    if (referredAgentId === directReferrerId) {
      throw new BadRequestException('Self-referral is not allowed');
    }

    const userRepo = manager.getRepository(User);
    const rewardRepo = manager.getRepository(ReferralReward);
    const created: ReferralReward[] = [];

    const directReferrer = await userRepo.findOne({
      where: { id: directReferrerId, deletedAt: IsNull() },
      relations: { role: true },
    });
    if (
      !directReferrer ||
      directReferrer.status !== UserStatus.ACTIVE ||
      !directReferrer.role ||
      !ELIGIBLE_AGENT_ROLES.includes(directReferrer.role.name)
    ) {
      if (created.length > 0) {
      await this.invalidateAggregateCaches();
    }
    return created;
    }

    const level1Amount = getBonusForReferralLevel(1);
    const level1Insert = await rewardRepo
      .createQueryBuilder()
      .insert()
      .into(ReferralReward)
      .values({
        beneficiaryAgentId: directReferrer.id,
        referredAgentId,
        referralLevel: 1,
        bonusAmount: level1Amount,
        status: ReferralRewardStatus.PENDING,
        createdAt: now,
        updatedAt: now,
      })
      .orIgnore()
      .execute();

    if (level1Insert.identifiers.length > 0) {
      const r1 = await rewardRepo.findOne({
        where: { referredAgentId, referralLevel: 1 },
      });
      if (r1) created.push(r1);
    }

    if (
      directReferrer.referredByAgentId &&
      directReferrer.referredByAgentId !== referredAgentId &&
      directReferrer.referredByAgentId !== directReferrer.id &&
      MAX_REFERRAL_LEVEL >= 2
    ) {
      const secondLevelReferrer = await userRepo.findOne({
        where: { id: directReferrer.referredByAgentId, deletedAt: IsNull() },
        relations: { role: true },
      });
      if (
        secondLevelReferrer &&
        secondLevelReferrer.status === UserStatus.ACTIVE &&
        secondLevelReferrer.role &&
        ELIGIBLE_AGENT_ROLES.includes(secondLevelReferrer.role.name)
      ) {
        const level2Amount = getBonusForReferralLevel(2);
        const level2Insert = await rewardRepo
          .createQueryBuilder()
          .insert()
          .into(ReferralReward)
          .values({
            beneficiaryAgentId: secondLevelReferrer.id,
            referredAgentId,
            referralLevel: 2,
            bonusAmount: level2Amount,
            status: ReferralRewardStatus.PENDING,
            createdAt: now,
            updatedAt: now,
          })
          .orIgnore()
          .execute();

        if (level2Insert.identifiers.length > 0) {
          const r2 = await rewardRepo.findOne({
            where: { referredAgentId, referralLevel: 2 },
          });
          if (r2) created.push(r2);
        }
      }
    }

    if (created.length > 0) {
      await this.invalidateAggregateCaches();
    }
    return created;
  }

  /**
   * Idempotently activates PENDING referral rewards when an agent's first
   * eligible security deposit is approved by an Admin inside the same transaction.
   */
  async activateRewardsForApprovedDeposit(
    manager: EntityManager,
    referredAgentId: number,
    securityDepositPaymentId: number,
    now = new Date(),
  ): Promise<ReferralReward[]> {
    const rewardRepo = manager.getRepository(ReferralReward);
    const walletRepo = manager.getRepository(ReferralWallet);
    const ledgerRepo = manager.getRepository(ReferralWalletLedger);
    const notificationRepo = manager.getRepository(AgentNotification);

    const pendingRewards = await rewardRepo
      .createQueryBuilder('rr')
      .setLock('pessimistic_write')
      .where('rr.referredAgentId = :referredAgentId', { referredAgentId })
      .andWhere('rr.status = :pending', { pending: ReferralRewardStatus.PENDING })
      .orderBy('rr.beneficiaryAgentId', 'ASC')
      .addOrderBy('rr.referralLevel', 'ASC')
      .getMany();

    if (pendingRewards.length === 0) {
      return [];
    }

    const referredAgent = await manager.getRepository(User).findOne({
      where: { id: referredAgentId },
      select: ['id', 'fullName', 'referralCode'],
    });

    const activated: ReferralReward[] = [];

    for (const reward of pendingRewards) {
      await walletRepo
        .createQueryBuilder()
        .insert()
        .values({
          agentId: reward.beneficiaryAgentId,
          availableBalance: '0.00',
          reservedBalance: '0.00',
          totalEarned: '0.00',
          totalWithdrawn: '0.00',
        })
        .orIgnore()
        .execute();

      const wallet = await walletRepo
        .createQueryBuilder('rw')
        .setLock('pessimistic_write')
        .where('rw.agentId = :agentId', { agentId: reward.beneficiaryAgentId })
        .getOne();

      if (!wallet) {
        throw new ConflictException(
          `Could not lock referral wallet for agent #${reward.beneficiaryAgentId}`,
        );
      }

      const bonus = new Decimal(reward.bonusAmount);
      const availableBefore = new Decimal(wallet.availableBalance);
      const availableAfter = availableBefore.plus(bonus);
      const totalEarnedAfter = new Decimal(wallet.totalEarned).plus(bonus);

      reward.status = ReferralRewardStatus.APPROVED;
      reward.securityDepositPaymentId = securityDepositPaymentId;
      reward.approvedAt = now;
      const savedReward = await rewardRepo.save(reward);

      wallet.availableBalance = availableAfter.toFixed(2);
      wallet.totalEarned = totalEarnedAfter.toFixed(2);
      await walletRepo.save(wallet);

      const levelLabel =
        reward.referralLevel === 1 ? 'Direct Referral (Level 1)' : 'Second-Level Referral (Level 2)';
      const agentLabel = referredAgent
        ? `${referredAgent.fullName}${referredAgent.referralCode ? ` (${referredAgent.referralCode})` : ''}`
        : `Agent #${referredAgentId}`;

      await ledgerRepo.save(
        ledgerRepo.create({
          agentId: reward.beneficiaryAgentId,
          entryType: 'REFERRAL_BONUS_CREDIT',
          referralRewardId: savedReward.id,
          referralWithdrawalId: null,
          amount: bonus.toFixed(2),
          availableBefore: availableBefore.toFixed(2),
          availableAfter: availableAfter.toFixed(2),
          reservedBefore: wallet.reservedBalance,
          reservedAfter: wallet.reservedBalance,
          description: `${levelLabel} bonus credited from ${agentLabel} (Security Deposit #${securityDepositPaymentId})`,
          performedById: null,
          idempotencyKey: `REFERRAL-REWARD-CREDIT-${savedReward.id}`,
        }),
      );

      await notificationRepo.save(
        notificationRepo.create({
          agentId: reward.beneficiaryAgentId,
          mfsTransactionId: null,
          securityDepositPaymentId,
          notificationType: `REFERRAL_BONUS_APPROVED_L${reward.referralLevel}`,
          title: 'Referral bonus credited',
          message: `You earned ৳${bonus.toFixed(2)} ${levelLabel} bonus from ${agentLabel}. Available referral balance: ৳${availableAfter.toFixed(2)}.`,
          isRead: false,
        }),
      );

      activated.push(savedReward);
    }

    if (activated.length > 0) {
      await this.invalidateAggregateCaches();
    }
    return activated;
  }

  async getAgentFinancialSummary(agentId: number) {
    const rows = (await this.dataSource.query(
      `
      SELECT
        $1::int AS "agentId",
        COALESCE(rw."available_balance", 0)::numeric(14,2) AS "availableReferralBonus",
        COALESCE(rw."reserved_balance", 0)::numeric(14,2) AS "reservedReferralWithdrawal",
        COALESCE(rw."total_earned", 0)::numeric(14,2) AS "totalReferralBonusEarned",
        COALESCE(rw."total_withdrawn", 0)::numeric(14,2) AS "totalReferralBonusWithdrawn",
        COALESCE((
          SELECT SUM(rr."bonus_amount")
          FROM "referral_rewards" rr
          WHERE rr."beneficiary_agent_id" = $1 AND rr."status" = 'PENDING'
        ), 0)::numeric(14,2) AS "pendingReferralBonus",
        COALESCE((
          SELECT SUM(c."commission_amount")
          FROM "commissions" c
          WHERE c."agent_id" = $1 AND c."status" = 'APPROVED'
        ), 0)::numeric(14,2) AS "approvedCommissionTotal",
        COALESCE((
          SELECT SUM(w."amount")
          FROM "withdrawals" w
          WHERE w."agent_id" = $1 AND w."status" = 'PAID'
        ), 0)::numeric(14,2) AS "withdrawnCommission",
        COALESCE((
          SELECT SUM(w."amount")
          FROM "withdrawals" w
          WHERE w."agent_id" = $1 AND w."status" IN ('PENDING', 'PROCESSING', 'APPROVED')
        ), 0)::numeric(14,2) AS "pendingCommissionWithdrawal"
      FROM (SELECT 1) AS dummy
      LEFT JOIN "referral_wallets" rw ON rw."agent_id" = $1
      `,
      [agentId],
    )) as Array<{
      agentId: number;
      availableReferralBonus: string;
      reservedReferralWithdrawal: string;
      totalReferralBonusEarned: string;
      totalReferralBonusWithdrawn: string;
      pendingReferralBonus: string;
      approvedCommissionTotal: string;
      withdrawnCommission: string;
      pendingCommissionWithdrawal: string;
    }>;

    const r = rows[0];
    const availableReferralBonus = new Decimal(r?.availableReferralBonus ?? 0).toFixed(2);
    const withdrawnReferral = new Decimal(r?.totalReferralBonusWithdrawn ?? 0);
    const withdrawnCommission = new Decimal(r?.withdrawnCommission ?? 0);
    const pendingCommissionWd = new Decimal(r?.pendingCommissionWithdrawal ?? 0);
    const approvedCommission = new Decimal(r?.approvedCommissionTotal ?? 0);
    const availableCommission = Decimal.max(
      0,
      approvedCommission.minus(withdrawnCommission).minus(pendingCommissionWd),
    );

    return {
      agentId,
      availableReferralBonus,
      pendingReferralBonus: new Decimal(r?.pendingReferralBonus ?? 0).toFixed(2),
      reservedReferralWithdrawal: new Decimal(r?.reservedReferralWithdrawal ?? 0).toFixed(2),
      totalReferralBonusEarned: new Decimal(r?.totalReferralBonusEarned ?? 0).toFixed(2),
      totalReferralBonusWithdrawn: withdrawnReferral.toFixed(2),
      availableCommissionBalance: availableCommission.toFixed(2),
      pendingCommissionWithdrawal: pendingCommissionWd.toFixed(2),
      withdrawnCommission: withdrawnCommission.toFixed(2),
      totalWithdrawnAll: withdrawnCommission.plus(withdrawnReferral).toFixed(2),
    };
  }

  async getAgentOverview(agentId: number) {
    const { referralCode, referralLink } = await this.ensureAgentReferralCode(agentId);

    const [
      directCount,
      secondLevelRaw,
      rewardAgg,
      wallet,
    ] = await Promise.all([
      this.users.count({
        where: { referredByAgentId: agentId, deletedAt: IsNull() },
      }),
      this.users
        .createQueryBuilder('child')
        .innerJoin('users', 'parent', 'parent.id = child.referredByAgentId')
        .where('parent.referredByAgentId = :agentId', { agentId })
        .andWhere('child.deletedAt IS NULL')
        .andWhere('parent.deletedAt IS NULL')
        .select('COUNT(child.id)', 'count')
        .getRawOne<{ count: string }>(),
      this.rewards
        .createQueryBuilder('rr')
        .select(
          `COALESCE(SUM(CASE WHEN rr.status = 'PENDING' THEN rr.bonusAmount ELSE 0 END), 0)`,
          'pendingBonus',
        )
        .addSelect(
          `COALESCE(SUM(CASE WHEN rr.status = 'APPROVED' THEN rr.bonusAmount ELSE 0 END), 0)`,
          'approvedBonus',
        )
        .addSelect(
          `COUNT(DISTINCT CASE WHEN rr.referralLevel = 1 AND rr.status = 'APPROVED' THEN rr.referredAgentId END)`,
          'successfulReferrals',
        )
        .where('rr.beneficiaryAgentId = :agentId', { agentId })
        .getRawOne<{
          pendingBonus: string;
          approvedBonus: string;
          successfulReferrals: string;
        }>(),
      this.wallets.findOne({ where: { agentId } }),
    ]);

    const secondLevelCount = Number(secondLevelRaw?.count ?? 0);
    const pendingBonus = new Decimal(rewardAgg?.pendingBonus ?? 0).toFixed(2);
    const approvedBonus = new Decimal(rewardAgg?.approvedBonus ?? 0).toFixed(2);
    const availableBalance = new Decimal(wallet?.availableBalance ?? 0).toFixed(2);
    const reservedBalance = new Decimal(wallet?.reservedBalance ?? 0).toFixed(2);
    const totalEarned = new Decimal(wallet?.totalEarned ?? approvedBonus).toFixed(2);
    const totalWithdrawn = new Decimal(wallet?.totalWithdrawn ?? 0).toFixed(2);

    return {
      referralCode,
      referralLink,
      totalReferredAgents: directCount + secondLevelCount,
      directReferralsCount: directCount,
      secondLevelReferralsCount: secondLevelCount,
      successfulReferrals: Number(rewardAgg?.successfulReferrals ?? 0),
      pendingReferralBonus: pendingBonus,
      approvedReferralBonus: approvedBonus,
      availableWithdrawalBalance: availableBalance,
      reservedWithdrawalAmount: reservedBalance,
      totalReferralBonusEarned: totalEarned,
      totalReferralBonusWithdrawn: totalWithdrawn,
    };
  }

  async getDirectReferrals(agentId: number, page = 1, limit = 10, search?: string) {
    const safePage = Math.max(1, page);
    const safeLimit = Math.min(100, Math.max(1, limit));
    const offset = (safePage - 1) * safeLimit;

    const searchTerm = search?.trim();
    const countQuery = this.users
      .createQueryBuilder('u')
      .where('u.referredByAgentId = :agentId', { agentId })
      .andWhere('u.deletedAt IS NULL');
    if (searchTerm) {
      countQuery.andWhere(
        '(u.fullName ILIKE :search OR u.referralCode ILIKE :search OR CAST(u.id AS TEXT) ILIKE :search OR u.status ILIKE :search)',
        { search: `%${searchTerm}%` },
      );
    }
    const total = await countQuery.getCount();

    if (total === 0) {
      return { items: [], total: 0, page: safePage, limit: safeLimit, totalPages: 0 };
    }

    const rows = await this.users
      .createQueryBuilder('u')
      .leftJoin(
        ReferralReward,
        'rr',
        'rr.referredAgentId = u.id AND rr.beneficiaryAgentId = :agentId AND rr.referralLevel = 1',
        { agentId },
      )
      .select([
        'u.id AS "id"',
        'u.fullName AS "fullName"',
        'u.referralCode AS "referralCode"',
        'u.status AS "agentStatus"',
        'u.securityDepositApprovedAt AS "securityDepositApprovedAt"',
        'u.createdAt AS "registeredAt"',
        'rr.bonusAmount AS "directBonusAmount"',
        'rr.status AS "bonusStatus"',
        'rr.approvedAt AS "bonusApprovedAt"',
      ])
      .where('u.referredByAgentId = :agentId', { agentId })
      .andWhere('u.deletedAt IS NULL')
      .andWhere(
        searchTerm
          ? '(u.fullName ILIKE :search OR u.referralCode ILIKE :search OR CAST(u.id AS TEXT) ILIKE :search OR u.status ILIKE :search)'
          : 'TRUE',
        searchTerm ? { search: `%${searchTerm}%` } : {},
      )
      .orderBy('u.createdAt', 'DESC')
      .addOrderBy('u.id', 'DESC')
      .offset(offset)
      .limit(safeLimit)
      .getRawMany<{
        id: number;
        fullName: string;
        referralCode: string | null;
        agentStatus: string;
        securityDepositApprovedAt: Date | null;
        registeredAt: Date;
        directBonusAmount: string | null;
        bonusStatus: string | null;
        bonusApprovedAt: Date | null;
      }>();

    const referredIds = rows.map((r) => r.id);
    const latestDeposits = referredIds.length
      ? await this.dataSource
          .getRepository(SecurityDepositPayment)
          .createQueryBuilder('sdp')
          .distinctOn(['sdp.agentId'])
          .select(['sdp.agentId', 'sdp.status'])
          .where('sdp.agentId IN (:...ids)', { ids: referredIds })
          .orderBy('sdp.agentId', 'ASC')
          .addOrderBy('sdp.createdAt', 'DESC')
          .getMany()
      : [];
    const depositStatusMap = new Map(latestDeposits.map((d) => [d.agentId, d.status]));

    const items = rows.map((row) => ({
      id: row.id,
      fullName: row.fullName,
      referralCode: row.referralCode,
      registeredAt: row.registeredAt,
      securityDepositStatus: row.securityDepositApprovedAt
        ? 'APPROVED'
        : (depositStatusMap.get(row.id) ?? 'NOT_SUBMITTED'),
      referralStatus: row.securityDepositApprovedAt ? 'ACTIVATED' : 'PENDING_DEPOSIT',
      directBonusAmount: row.directBonusAmount ?? getBonusForReferralLevel(1),
      bonusApprovalStatus: row.bonusStatus ?? ReferralRewardStatus.PENDING,
      bonusApprovedAt: row.bonusApprovedAt,
    }));

    return {
      items,
      total,
      page: safePage,
      limit: safeLimit,
      totalPages: Math.ceil(total / safeLimit),
    };
  }

  async getSecondLevelReferrals(agentId: number, page = 1, limit = 10, search?: string) {
    const safePage = Math.max(1, page);
    const safeLimit = Math.min(100, Math.max(1, limit));
    const offset = (safePage - 1) * safeLimit;

    const countRow = await this.users
      .createQueryBuilder('child')
      .innerJoin('users', 'parent', 'parent.id = child.referredByAgentId')
      .where('parent.referredByAgentId = :agentId', { agentId })
      .andWhere('child.deletedAt IS NULL')
      .andWhere('parent.deletedAt IS NULL')
      .andWhere(
        search?.trim()
          ? '(child.fullName ILIKE :search OR child.referralCode ILIKE :search OR parent.fullName ILIKE :search OR parent.referralCode ILIKE :search OR CAST(child.id AS TEXT) ILIKE :search)'
          : 'TRUE',
        search?.trim() ? { search: `%${search.trim()}%` } : {},
      )
      .select('COUNT(child.id)', 'total')
      .getRawOne<{ total: string }>();

    const total = Number(countRow?.total ?? 0);
    if (total === 0) {
      return { items: [], total: 0, page: safePage, limit: safeLimit, totalPages: 0 };
    }

    const rows = await this.users
      .createQueryBuilder('child')
      .innerJoin('users', 'parent', 'parent.id = child.referredByAgentId')
      .leftJoin(
        ReferralReward,
        'rr',
        'rr.referredAgentId = child.id AND rr.beneficiaryAgentId = :agentId AND rr.referralLevel = 2',
        { agentId },
      )
      .select([
        'child.id AS "id"',
        'child.fullName AS "fullName"',
        'child.referralCode AS "referralCode"',
        'child.securityDepositApprovedAt AS "securityDepositApprovedAt"',
        'child.createdAt AS "registeredAt"',
        'parent.fullName AS "referredByName"',
        'parent.referralCode AS "referredByCode"',
        'rr.bonusAmount AS "bonusAmount"',
        'rr.status AS "bonusStatus"',
        'rr.approvedAt AS "bonusApprovedAt"',
      ])
      .where('parent.referredByAgentId = :agentId', { agentId })
      .andWhere('child.deletedAt IS NULL')
      .andWhere('parent.deletedAt IS NULL')
      .andWhere(
        search?.trim()
          ? '(child.fullName ILIKE :search OR child.referralCode ILIKE :search OR parent.fullName ILIKE :search OR parent.referralCode ILIKE :search OR CAST(child.id AS TEXT) ILIKE :search)'
          : 'TRUE',
        search?.trim() ? { search: `%${search.trim()}%` } : {},
      )
      .orderBy('child.createdAt', 'DESC')
      .addOrderBy('child.id', 'DESC')
      .offset(offset)
      .limit(safeLimit)
      .getRawMany<{
        id: number;
        fullName: string;
        referralCode: string | null;
        securityDepositApprovedAt: Date | null;
        registeredAt: Date;
        referredByName: string;
        referredByCode: string | null;
        bonusAmount: string | null;
        bonusStatus: string | null;
        bonusApprovedAt: Date | null;
      }>();

    const items = rows.map((row) => ({
      id: row.id,
      fullName: row.fullName,
      referralCode: row.referralCode,
      referredByName: row.referredByName,
      referredByCode: row.referredByCode,
      registeredAt: row.registeredAt,
      securityDepositApproved: Boolean(row.securityDepositApprovedAt),
      bonusAmount: row.bonusAmount ?? getBonusForReferralLevel(2),
      bonusApprovalStatus: row.bonusStatus ?? ReferralRewardStatus.PENDING,
      bonusApprovedAt: row.bonusApprovedAt,
    }));

    return {
      items,
      total,
      page: safePage,
      limit: safeLimit,
      totalPages: Math.ceil(total / safeLimit),
    };
  }

  async getBonusHistory(agentId: number, query: ReferralBonusHistoryQueryDto) {
    const page = Math.max(1, query.page ?? 1);
    const limit = Math.min(100, Math.max(1, query.limit ?? 10));
    const offset = (page - 1) * limit;

    const qb = this.rewards
      .createQueryBuilder('rr')
      .leftJoin('users', 'referred', 'referred.id = rr.referredAgentId')
      .leftJoin(
        'security_deposit_payments',
        'sdp',
        'sdp.id = rr.securityDepositPaymentId',
      )
      .where('rr.beneficiaryAgentId = :agentId', { agentId });

    if (query.status) {
      qb.andWhere('rr.status = :status', { status: query.status });
    }
    if (query.level) {
      qb.andWhere('rr.referralLevel = :level', { level: query.level });
    }
    if (query.from) {
      qb.andWhere('rr.createdAt >= :from', { from: query.from });
    }
    if (query.to) {
      qb.andWhere('rr.createdAt <= :to', { to: this.normalizeEndDate(query.to) });
    }
    if (query.search?.trim()) {
      qb.andWhere(
        '(referred.fullName ILIKE :search OR referred.referralCode ILIKE :search OR sdp.transactionId ILIKE :search OR CAST(rr.id AS TEXT) ILIKE :search OR rr.status ILIKE :search)',
        { search: `%${query.search.trim()}%` },
      );
    }

    const total = await qb.getCount();
    if (total === 0) {
      return { items: [], total: 0, page, limit, totalPages: 0 };
    }

    const rows = await qb
      .select([
        'rr.id AS "id"',
        'rr.createdAt AS "createdAt"',
        'rr.referralLevel AS "referralLevel"',
        'rr.bonusAmount AS "bonusAmount"',
        'rr.status AS "status"',
        'rr.approvedAt AS "approvedAt"',
        'rr.securityDepositPaymentId AS "securityDepositPaymentId"',
        'referred.id AS "referredAgentId"',
        'referred.fullName AS "referredAgentName"',
        'referred.referralCode AS "referredAgentCode"',
        'sdp.transactionId AS "depositTransactionId"',
      ])
      .orderBy('rr.createdAt', 'DESC')
      .addOrderBy('rr.id', 'DESC')
      .offset(offset)
      .limit(limit)
      .getRawMany<{
        id: number;
        createdAt: Date;
        referralLevel: number;
        bonusAmount: string;
        status: ReferralRewardStatus;
        approvedAt: Date | null;
        securityDepositPaymentId: number | null;
        referredAgentId: number;
        referredAgentName: string;
        referredAgentCode: string | null;
        depositTransactionId: string | null;
      }>();

    return {
      items: rows,
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    };
  }

  async getPublicReferralSummary(page = 1, limit = 10) {
    const safePage = Math.max(1, page);
    const safeLimit = Math.min(50, Math.max(1, limit));
    const cacheKey = `referrals:public-summary:p${safePage}:l${safeLimit}`;

    const compute = async () => {
      const offset = (safePage - 1) * safeLimit;

      const [companyStats, successfulRefRow, totalRow, rows] = await Promise.all([
        this.getCompanyStats(),
        this.rewards
          .createQueryBuilder('rr')
          .where('rr.status = :approved', { approved: ReferralRewardStatus.APPROVED })
          .andWhere('rr.referralLevel = 1')
          .select('COUNT(DISTINCT rr.referredAgentId)', 'count')
          .getRawOne<{ count: string }>(),
        this.rewards
          .createQueryBuilder('rr')
          .where('rr.status = :approved', { approved: ReferralRewardStatus.APPROVED })
          .select('COUNT(DISTINCT rr.beneficiaryAgentId)', 'total')
          .getRawOne<{ total: string }>(),
        this.rewards
          .createQueryBuilder('rr')
          .innerJoin('users', 'u', 'u.id = rr.beneficiaryAgentId')
          .leftJoin('referral_wallets', 'rw', 'rw.agent_id = u.id')
          .where('rr.status = :approved', { approved: ReferralRewardStatus.APPROVED })
          .andWhere('u.deletedAt IS NULL')
          .select([
            'u.id AS "agentId"',
            'COUNT(DISTINCT CASE WHEN rr.referralLevel = 1 THEN rr.referredAgentId END) AS "successfulReferrals"',
            'COALESCE(SUM(rr.bonusAmount), 0) AS "totalBonusEarned"',
            'COALESCE(MAX(rw.total_withdrawn), 0) AS "totalBonusWithdrawn"',
          ])
          .groupBy('u.id')
          .orderBy('"totalBonusEarned"', 'DESC')
          .addOrderBy('"successfulReferrals"', 'DESC')
          .addOrderBy('u.id', 'ASC')
          .offset(offset)
          .limit(safeLimit)
          .getRawMany<{
            agentId: number;
            successfulReferrals: string;
            totalBonusEarned: string;
            totalBonusWithdrawn: string;
          }>(),
      ]);

      const total = Number(totalRow?.total ?? 0);
      const items = rows.map((row, index) => ({
        rank: offset + index + 1,
        agentId: row.agentId,
        successfulReferrals: Number(row.successfulReferrals ?? 0),
        totalBonusEarned: new Decimal(row.totalBonusEarned ?? 0).toFixed(2),
        totalBonusWithdrawn: new Decimal(row.totalBonusWithdrawn ?? 0).toFixed(2),
      }));

      return {
        companyStats: {
          ...companyStats,
          totalSuccessfulReferrals: Number(successfulRefRow?.count ?? 0),
        },
        leaderboard: {
          items,
          total,
          page: safePage,
          limit: safeLimit,
          totalPages: Math.ceil(total / safeLimit),
        },
      };
    };

    return this.cache ? this.cache.getOrSet(cacheKey, compute, 30) : compute();
  }

  async getPublicLeaderboard(page = 1, limit = 10, search?: string) {
    const safePage = Math.max(1, page);
    const safeLimit = Math.min(50, Math.max(1, limit));
    const searchTerm = search?.trim().toLowerCase() ?? '';
    const cacheKey = `referrals:leaderboard:p${safePage}:l${safeLimit}:q${searchTerm}`;

    const compute = async () => {
      const offset = (safePage - 1) * safeLimit;

      const totalRow = await this.rewards
        .createQueryBuilder('rr')
        .innerJoin('users', 'u', 'u.id = rr.beneficiaryAgentId')
        .where('rr.status = :approved', { approved: ReferralRewardStatus.APPROVED })
        .andWhere('u.deletedAt IS NULL')
        .andWhere(
          searchTerm ? '(u.fullName ILIKE :search OR u.referralCode ILIKE :search OR CAST(u.id AS TEXT) ILIKE :search)' : 'TRUE',
          searchTerm ? { search: `%${searchTerm}%` } : {},
        )
        .select('COUNT(DISTINCT rr.beneficiaryAgentId)', 'total')
        .getRawOne<{ total: string }>();

      const total = Number(totalRow?.total ?? 0);
      if (total === 0) {
        return { items: [], total: 0, page: safePage, limit: safeLimit, totalPages: 0 };
      }

      const rows = await this.rewards
        .createQueryBuilder('rr')
        .innerJoin('users', 'u', 'u.id = rr.beneficiaryAgentId')
        .where('rr.status = :approved', { approved: ReferralRewardStatus.APPROVED })
        .andWhere('u.deletedAt IS NULL')
        .andWhere(
          searchTerm ? '(u.fullName ILIKE :search OR u.referralCode ILIKE :search OR CAST(u.id AS TEXT) ILIKE :search)' : 'TRUE',
          searchTerm ? { search: `%${searchTerm}%` } : {},
        )
        .select([
          'u.id AS "agentId"',
          'u.fullName AS "agentName"',
          'u.referralCode AS "referralCode"',
          'COUNT(DISTINCT CASE WHEN rr.referralLevel = 1 THEN rr.referredAgentId END) AS "successfulReferrals"',
          'COALESCE(SUM(rr.bonusAmount), 0) AS "totalBonusEarned"',
        ])
        .groupBy('u.id')
        .addGroupBy('u.fullName')
        .addGroupBy('u.referralCode')
        .orderBy('"totalBonusEarned"', 'DESC')
        .addOrderBy('"successfulReferrals"', 'DESC')
        .addOrderBy('u.id', 'ASC')
        .offset(offset)
        .limit(safeLimit)
        .getRawMany<{
          agentId: number;
          agentName: string;
          referralCode: string | null;
          successfulReferrals: string;
          totalBonusEarned: string;
        }>();

      const items = rows.map((row, index) => ({
        rank: offset + index + 1,
        agentId: row.agentId,
        agentName: row.agentName,
        referralCode: row.referralCode,
        successfulReferrals: Number(row.successfulReferrals ?? 0),
        totalBonusEarned: new Decimal(row.totalBonusEarned ?? 0).toFixed(2),
      }));

      return {
        items,
        total,
        page: safePage,
        limit: safeLimit,
        totalPages: Math.ceil(total / safeLimit),
      };
    };

    return this.cache ? this.cache.getOrSet(cacheKey, compute, 30) : compute();
  }

  async getCompanyStats() {
    const compute = async () => {
      const [rewardStats, withdrawalStats] = await Promise.all([
        this.rewards
          .createQueryBuilder('rr')
          .select(
            `COALESCE(SUM(CASE WHEN rr.status = 'APPROVED' THEN rr.bonusAmount ELSE 0 END), 0)`,
            'totalApproved',
          )
          .addSelect(
            `COALESCE(SUM(CASE WHEN rr.status = 'PENDING' THEN rr.bonusAmount ELSE 0 END), 0)`,
            'totalPending',
          )
          .getRawOne<{ totalApproved: string; totalPending: string }>(),
        this.withdrawals
          .createQueryBuilder('rw')
          .select(
            `COALESCE(SUM(CASE WHEN rw.status = 'PAID' THEN rw.amount ELSE 0 END), 0)`,
            'totalPaid',
          )
          .addSelect(
            `COALESCE(SUM(CASE WHEN rw.status IN ('PENDING', 'PROCESSING') THEN rw.amount ELSE 0 END), 0)`,
            'totalOutstandingAmount',
          )
          .addSelect(
            `COUNT(CASE WHEN rw.status IN ('PENDING', 'PROCESSING') THEN 1 END)`,
            'totalOutstandingCount',
          )
          .getRawOne<{
            totalPaid: string;
            totalOutstandingAmount: string;
            totalOutstandingCount: string;
          }>(),
      ]);

      return {
        totalReferralBonusPaid: new Decimal(withdrawalStats?.totalPaid ?? 0).toFixed(2),
        totalReferralBonusApproved: new Decimal(rewardStats?.totalApproved ?? 0).toFixed(2),
        totalPendingReferralBonus: new Decimal(rewardStats?.totalPending ?? 0).toFixed(2),
        totalOutstandingWithdrawalAmount: new Decimal(
          withdrawalStats?.totalOutstandingAmount ?? 0,
        ).toFixed(2),
        totalOutstandingWithdrawalRequests: Number(
          withdrawalStats?.totalOutstandingCount ?? 0,
        ),
      };
    };

    return this.cache
      ? this.cache.getOrSet('referrals:company-stats', compute, 30)
      : compute();
  }

  async getAdminOverview() {
    const [
      agentCounts,
      rewardStats,
      withdrawalStats,
      walletStats,
    ] = await Promise.all([
      this.users
        .createQueryBuilder('u')
        .innerJoin('u.role', 'role')
        .where('u.deletedAt IS NULL')
        .andWhere('role.name IN (:...roles)', { roles: ELIGIBLE_AGENT_ROLES })
        .select('COUNT(*)', 'totalAgents')
        .addSelect(
          'COUNT(CASE WHEN u.referredByAgentId IS NOT NULL THEN 1 END)',
          'totalReferredAgents',
        )
        .addSelect(
          'COUNT(CASE WHEN u.referredByAgentId IS NOT NULL AND u.securityDepositApprovedAt IS NOT NULL THEN 1 END)',
          'totalSuccessfulReferrals',
        )
        .getRawOne<{
          totalAgents: string;
          totalReferredAgents: string;
          totalSuccessfulReferrals: string;
        }>(),
      this.rewards
        .createQueryBuilder('rr')
        .select(
          `COALESCE(SUM(CASE WHEN rr.referralLevel = 1 THEN rr.bonusAmount ELSE 0 END), 0)`,
          'totalDirectBonus',
        )
        .addSelect(
          `COALESCE(SUM(CASE WHEN rr.referralLevel = 2 THEN rr.bonusAmount ELSE 0 END), 0)`,
          'totalIndirectBonus',
        )
        .addSelect(
          `COALESCE(SUM(CASE WHEN rr.status = 'PENDING' THEN rr.bonusAmount ELSE 0 END), 0)`,
          'totalPendingBonus',
        )
        .addSelect(
          `COALESCE(SUM(CASE WHEN rr.status = 'APPROVED' THEN rr.bonusAmount ELSE 0 END), 0)`,
          'totalApprovedBonus',
        )
        .getRawOne<{
          totalDirectBonus: string;
          totalIndirectBonus: string;
          totalPendingBonus: string;
          totalApprovedBonus: string;
        }>(),
      this.withdrawals
        .createQueryBuilder('rw')
        .select(
          `COALESCE(SUM(CASE WHEN rw.status = 'PAID' THEN rw.amount ELSE 0 END), 0)`,
          'totalPaid',
        )
        .addSelect(
          `COUNT(CASE WHEN rw.status IN ('PENDING', 'PROCESSING') THEN 1 END)`,
          'pendingWithdrawalsCount',
        )
        .getRawOne<{ totalPaid: string; pendingWithdrawalsCount: string }>(),
      this.wallets
        .createQueryBuilder('rw')
        .select('COALESCE(SUM(rw.reservedBalance), 0)', 'totalReserved')
        .getRawOne<{ totalReserved: string }>(),
    ]);

    return {
      totalRegisteredAgents: Number(agentCounts?.totalAgents ?? 0),
      totalReferredAgents: Number(agentCounts?.totalReferredAgents ?? 0),
      totalSuccessfulReferrals: Number(agentCounts?.totalSuccessfulReferrals ?? 0),
      totalDirectBonusGenerated: new Decimal(rewardStats?.totalDirectBonus ?? 0).toFixed(2),
      totalIndirectBonusGenerated: new Decimal(rewardStats?.totalIndirectBonus ?? 0).toFixed(2),
      totalPendingBonus: new Decimal(rewardStats?.totalPendingBonus ?? 0).toFixed(2),
      totalApprovedBonus: new Decimal(rewardStats?.totalApprovedBonus ?? 0).toFixed(2),
      totalReferralBonusPaid: new Decimal(withdrawalStats?.totalPaid ?? 0).toFixed(2),
      totalReservedWithdrawalAmount: new Decimal(walletStats?.totalReserved ?? 0).toFixed(2),
      totalPendingWithdrawalRequests: Number(withdrawalStats?.pendingWithdrawalsCount ?? 0),
    };
  }

  async getAdminLeaderboard(query: AdminReferralLeaderboardQueryDto) {
    const page = Math.max(1, query.page ?? 1);
    const limit = Math.min(100, Math.max(1, query.limit ?? 10));
    const offset = (page - 1) * limit;

    const searchClause = query.search?.trim()
      ? `(u.full_name ILIKE $1 OR u.email ILIKE $1 OR u.referral_code ILIKE $1)`
      : 'TRUE';
    const params: unknown[] = query.search?.trim()
      ? [`%${query.search.trim()}%`]
      : [];

    const countRows = (await this.dataSource.query(
      `
      SELECT COUNT(*) AS "total"
      FROM "users" u
      INNER JOIN "roles" r ON r."id" = u."role_id"
      WHERE u."deleted_at" IS NULL
        AND r."name" IN ('AGENT', 'STAR')
        AND ${searchClause}
      `,
      params,
    )) as Array<{ total: string }>;

    const total = Number(countRows[0]?.total ?? 0);
    if (total === 0) {
      return { items: [], total: 0, page, limit, totalPages: 0 };
    }

    const orderColumn =
      query.sortBy === 'referrals'
        ? '"successfulReferrals" DESC, "totalEarnedBonus" DESC'
        : query.sortBy === 'pending'
          ? '"pendingBonus" DESC, "totalEarnedBonus" DESC'
          : query.sortBy === 'withdrawn'
            ? '"withdrawnBonus" DESC, "totalEarnedBonus" DESC'
            : '"totalEarnedBonus" DESC, "successfulReferrals" DESC';

    const limitParamIdx = params.length + 1;
    const offsetParamIdx = params.length + 2;

    const rows = (await this.dataSource.query(
      `
      SELECT
        u."id" AS "agentId",
        u."full_name" AS "agentName",
        u."email" AS "email",
        u."referral_code" AS "referralCode",
        COALESCE(direct_stats."directCount", 0)::int AS "directReferrals",
        COALESCE(second_stats."secondCount", 0)::int AS "secondLevelReferrals",
        COALESCE(reward_stats."successfulReferrals", 0)::int AS "successfulReferrals",
        COALESCE(reward_stats."pendingBonus", 0)::numeric(14,2) AS "pendingBonus",
        COALESCE(reward_stats."approvedBonus", 0)::numeric(14,2) AS "approvedBonus",
        COALESCE(rw."total_withdrawn", 0)::numeric(14,2) AS "withdrawnBonus",
        COALESCE(rw."total_earned", COALESCE(reward_stats."approvedBonus", 0))::numeric(14,2) AS "totalEarnedBonus"
      FROM "users" u
      INNER JOIN "roles" r ON r."id" = u."role_id"
      LEFT JOIN "referral_wallets" rw ON rw."agent_id" = u."id"
      LEFT JOIN (
        SELECT "referred_by_agent_id" AS "agent_id", COUNT(*) AS "directCount"
        FROM "users"
        WHERE "referred_by_agent_id" IS NOT NULL AND "deleted_at" IS NULL
        GROUP BY "referred_by_agent_id"
      ) direct_stats ON direct_stats."agent_id" = u."id"
      LEFT JOIN (
        SELECT p."referred_by_agent_id" AS "agent_id", COUNT(*) AS "secondCount"
        FROM "users" c
        INNER JOIN "users" p ON p."id" = c."referred_by_agent_id"
        WHERE p."referred_by_agent_id" IS NOT NULL
          AND c."deleted_at" IS NULL
          AND p."deleted_at" IS NULL
        GROUP BY p."referred_by_agent_id"
      ) second_stats ON second_stats."agent_id" = u."id"
      LEFT JOIN (
        SELECT
          rr."beneficiary_agent_id" AS "agent_id",
          COUNT(DISTINCT CASE WHEN rr."referral_level" = 1 AND rr."status" = 'APPROVED' THEN rr."referred_agent_id" END) AS "successfulReferrals",
          COALESCE(SUM(CASE WHEN rr."status" = 'PENDING' THEN rr."bonus_amount" ELSE 0 END), 0) AS "pendingBonus",
          COALESCE(SUM(CASE WHEN rr."status" = 'APPROVED' THEN rr."bonus_amount" ELSE 0 END), 0) AS "approvedBonus"
        FROM "referral_rewards" rr
        GROUP BY rr."beneficiary_agent_id"
      ) reward_stats ON reward_stats."agent_id" = u."id"
      WHERE u."deleted_at" IS NULL
        AND r."name" IN ('AGENT', 'STAR')
        AND ${searchClause}
      ORDER BY ${orderColumn}, u."id" ASC
      LIMIT $${limitParamIdx} OFFSET $${offsetParamIdx}
      `,
      [...params, limit, offset],
    )) as Array<{
      agentId: number;
      agentName: string;
      email: string;
      referralCode: string | null;
      directReferrals: number;
      secondLevelReferrals: number;
      successfulReferrals: number;
      pendingBonus: string;
      approvedBonus: string;
      withdrawnBonus: string;
      totalEarnedBonus: string;
    }>;

    return {
      items: rows.map((r) => ({
        ...r,
        pendingBonus: new Decimal(r.pendingBonus ?? 0).toFixed(2),
        approvedBonus: new Decimal(r.approvedBonus ?? 0).toFixed(2),
        withdrawnBonus: new Decimal(r.withdrawnBonus ?? 0).toFixed(2),
        totalEarnedBonus: new Decimal(r.totalEarnedBonus ?? 0).toFixed(2),
      })),
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    };
  }

  /**
   * Recursive referral tree inspection with depth limit and cycle protection.
   */
  async getAdminTree(query: AdminReferralTreeQueryDto) {
    const maxDepth = Math.min(6, Math.max(1, query.maxDepth ?? 4));
    let rootAgentId = query.rootAgentId;

    if (!rootAgentId && query.search?.trim()) {
      const s = `%${query.search.trim()}%`;
      const matched = await this.users
        .createQueryBuilder('u')
        .innerJoin('u.role', 'role')
        .where('u.deletedAt IS NULL')
        .andWhere('role.name IN (:...roles)', { roles: ELIGIBLE_AGENT_ROLES })
        .andWhere(
          '(u.fullName ILIKE :s OR u.referralCode ILIKE :s OR u.email ILIKE :s)',
          { s },
        )
        .orderBy('u.id', 'ASC')
        .select(['u.id'])
        .getOne();
      rootAgentId = matched?.id;
      if (!rootAgentId) {
        return { roots: [], maxDepth, nodes: [] };
      }
    }

    const rootFilter = rootAgentId
      ? `u."id" = $1`
      : `u."referred_by_agent_id" IS NULL AND EXISTS (SELECT 1 FROM "users" c WHERE c."referred_by_agent_id" = u."id" AND c."deleted_at" IS NULL)`;
    const params = rootAgentId ? [rootAgentId, maxDepth] : [maxDepth];
    const depthParam = rootAgentId ? '$2' : '$1';

    const rows = (await this.dataSource.query(
      `
      WITH RECURSIVE tree AS (
        SELECT
          u."id",
          u."full_name" AS "fullName",
          u."email",
          u."referral_code" AS "referralCode",
          u."referred_by_agent_id" AS "referredByAgentId",
          u."security_deposit_approved_at" AS "securityDepositApprovedAt",
          u."created_at" AS "createdAt",
          0 AS "depth",
          ARRAY[u."id"] AS "path"
        FROM "users" u
        INNER JOIN "roles" r ON r."id" = u."role_id"
        WHERE u."deleted_at" IS NULL
          AND r."name" IN ('AGENT', 'STAR')
          AND ${rootFilter}
        ${rootAgentId ? '' : 'ORDER BY u."id" ASC LIMIT 25'}

        UNION ALL

        SELECT
          child."id",
          child."full_name" AS "fullName",
          child."email",
          child."referral_code" AS "referralCode",
          child."referred_by_agent_id" AS "referredByAgentId",
          child."security_deposit_approved_at" AS "securityDepositApprovedAt",
          child."created_at" AS "createdAt",
          t."depth" + 1 AS "depth",
          t."path" || child."id"
        FROM "users" child
        INNER JOIN tree t ON child."referred_by_agent_id" = t."id"
        WHERE child."deleted_at" IS NULL
          AND t."depth" < ${depthParam}
          AND NOT (child."id" = ANY(t."path"))
      )
      SELECT
        t."id",
        t."fullName",
        t."email",
        t."referralCode",
        t."referredByAgentId",
        t."securityDepositApprovedAt",
        t."createdAt",
        t."depth",
        l1."status" AS "level1RewardStatus",
        l1."bonus_amount" AS "level1BonusAmount",
        l2."status" AS "level2RewardStatus",
        l2."bonus_amount" AS "level2BonusAmount"
      FROM tree t
      LEFT JOIN "referral_rewards" l1
        ON l1."referred_agent_id" = t."id" AND l1."referral_level" = 1
      LEFT JOIN "referral_rewards" l2
        ON l2."referred_agent_id" = t."id" AND l2."referral_level" = 2
      ORDER BY t."depth" ASC, t."id" ASC
      LIMIT 500
      `,
      params,
    )) as Array<{
      id: number;
      fullName: string;
      email: string;
      referralCode: string | null;
      referredByAgentId: number | null;
      securityDepositApprovedAt: Date | null;
      createdAt: Date;
      depth: number;
      level1RewardStatus: string | null;
      level1BonusAmount: string | null;
      level2RewardStatus: string | null;
      level2BonusAmount: string | null;
    }>;

    return {
      maxDepth,
      nodes: rows,
    };
  }

  async getAdminRewardHistory(query: ReferralBonusHistoryQueryDto & { search?: string }) {
    const page = Math.max(1, query.page ?? 1);
    const limit = Math.min(100, Math.max(1, query.limit ?? 20));
    const offset = (page - 1) * limit;

    const qb = this.rewards
      .createQueryBuilder('rr')
      .leftJoin('users', 'beneficiary', 'beneficiary.id = rr.beneficiaryAgentId')
      .leftJoin('users', 'referred', 'referred.id = rr.referredAgentId')
      .leftJoin(
        'security_deposit_payments',
        'sdp',
        'sdp.id = rr.securityDepositPaymentId',
      );

    if (query.status) qb.andWhere('rr.status = :status', { status: query.status });
    if (query.level) qb.andWhere('rr.referralLevel = :level', { level: query.level });
    if (query.from) qb.andWhere('rr.createdAt >= :from', { from: query.from });
    if (query.to) {
      qb.andWhere('rr.createdAt <= :to', { to: this.normalizeEndDate(query.to) });
    }
    if (query.search?.trim()) {
      const s = `%${query.search.trim()}%`;
      qb.andWhere(
        '(beneficiary.fullName ILIKE :s OR beneficiary.referralCode ILIKE :s OR referred.fullName ILIKE :s OR referred.referralCode ILIKE :s)',
        { s },
      );
    }

    const total = await qb.getCount();
    if (total === 0) {
      return { items: [], total: 0, page, limit, totalPages: 0 };
    }

    const items = await qb
      .select([
        'rr.id AS "id"',
        'rr.createdAt AS "createdAt"',
        'rr.approvedAt AS "approvedAt"',
        'rr.referralLevel AS "referralLevel"',
        'rr.bonusAmount AS "bonusAmount"',
        'rr.status AS "status"',
        'rr.securityDepositPaymentId AS "securityDepositPaymentId"',
        'beneficiary.id AS "beneficiaryAgentId"',
        'beneficiary.fullName AS "beneficiaryAgentName"',
        'beneficiary.referralCode AS "beneficiaryReferralCode"',
        'referred.id AS "referredAgentId"',
        'referred.fullName AS "referredAgentName"',
        'referred.referralCode AS "referredAgentCode"',
        'sdp.transactionId AS "depositTransactionId"',
      ])
      .orderBy('rr.createdAt', 'DESC')
      .addOrderBy('rr.id', 'DESC')
      .offset(offset)
      .limit(limit)
      .getRawMany();

    return {
      items,
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    };
  }
}
