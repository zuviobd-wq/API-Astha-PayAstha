import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, Repository } from 'typeorm';
import { AuditLogsService } from '../audit-logs/audit-logs.service.js';
import { CategoryTier } from '../common/enums/category-tier.enum.js';
import { RoleName } from '../common/enums/role-name.enum.js';
import { PlanStatus } from '../common/enums/investment.enum.js';
import type { AuthenticatedUser } from '../common/interfaces/authenticated-user.interface.js';
import { formatMoney } from '../common/utils/decimal.util.js';
import type { RequestMeta } from '../permissions/permissions.service.js';
import type {
  CreateInvestmentPlanDto,
  UpdateInvestmentPlanDto,
} from './dto/investment-plan.dto.js';
import { InvestmentPlan } from './entities/investment-plan.entity.js';
import { User } from '../users/entities/user.entity.js';

export interface CategoryListOptions {
  page?: number;
  limit?: number;
  search?: string;
  status?: PlanStatus;
  homepageVisible?: boolean;
  sortBy?: 'name' | 'displayOrder' | 'createdAt' | 'cashInRate' | 'cashOutRate';
  sortOrder?: 'ASC' | 'DESC';
}

@Injectable()
export class InvestmentPlansService {
  constructor(
    @InjectRepository(InvestmentPlan)
    private readonly planRepo: Repository<InvestmentPlan>,
    @InjectRepository(User)
    private readonly userRepo: Repository<User>,
    private readonly auditLogsService: AuditLogsService,
  ) {}

  private normalizeStringList(values?: string[] | null): string[] {
    if (!Array.isArray(values)) return [];
    return values.map((v) => v.trim()).filter(Boolean).slice(0, 20);
  }

  private serializeCategory(category: InvestmentPlan) {
    return {
      ...category,
      supportedChannels: Array.isArray(category.supportedChannels)
        ? category.supportedChannels
        : [],
      highlights: Array.isArray(category.highlights) ? category.highlights : [],
      fullDescription: category.fullDescription || category.description,
      shortDescription: category.shortDescription || category.description.slice(0, 240),
    };
  }

  private slugify(value: string) {
    const slug = value
      .normalize('NFKD')
      .toLowerCase()
      .trim()
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');
    return slug || `category-${Date.now()}`;
  }

  private async assertUniqueSlug(slug: string, exceptId?: number) {
    const existing = await this.planRepo.findOne({ where: { slug } });
    if (existing && existing.id !== exceptId) {
      throw new ConflictException('Category slug is already in use');
    }
  }

  private validateAmountBounds(minAmount: number, maxAmount: number) {
    if (minAmount > maxAmount) {
      throw new BadRequestException('Minimum transaction limit cannot exceed maximum transaction limit');
    }
  }

  private validateSecurityDepositAmount(amount: number) {
    if (!Number.isFinite(amount) || amount < 0.01) {
      throw new BadRequestException('Security deposit amount must be at least ৳0.01');
    }
  }

  async findAllPublic(homepageOnly = false) {
    const categories = await this.planRepo.find({
      where: {
        status: PlanStatus.ACTIVE,
        deletedAt: IsNull(),
        ...(homepageOnly ? { isHomepageVisible: true } : {}),
      },
      order: { displayOrder: 'ASC', name: 'ASC' },
    });
    return categories.map((category) => this.serializeCategory(category));
  }

  async findOnePublic(slug: string) {
    const category = await this.planRepo.findOne({
      where: { slug, status: PlanStatus.ACTIVE, deletedAt: IsNull() },
    });
    if (!category) throw new NotFoundException('Published category not found');
    return this.serializeCategory(category);
  }

  async findOneAdmin(id: number) {
    const category = await this.planRepo.findOne({
      where: { id, deletedAt: IsNull() },
    });
    if (!category) throw new NotFoundException('Category not found');
    return { ...this.serializeCategory(category), agentCount: await this.countAgentsInCategory(id) };
  }

  private async countAgentsInCategory(categoryId: number): Promise<number> {
    return this.userRepo.createQueryBuilder('user')
      .innerJoin('user.role', 'role')
      .where('user.agentCategoryId = :categoryId', { categoryId })
      .andWhere('role.name IN (:...agentRoles)', { agentRoles: [RoleName.AGENT, RoleName.STAR] })
      .getCount();
  }

  async findAllAdmin(options: CategoryListOptions = {}) {
    const page = Math.max(1, options.page ?? 1);
    const limit = Math.min(100, Math.max(1, options.limit ?? 20));
    const requestedSortBy = options.sortBy ?? 'displayOrder';
    const sortBy: NonNullable<CategoryListOptions['sortBy']> = [
      'name',
      'displayOrder',
      'createdAt',
      'cashInRate',
      'cashOutRate',
    ].includes(requestedSortBy)
      ? requestedSortBy
      : 'displayOrder';
    const sortOrder = options.sortOrder ?? 'ASC';
    const query = this.planRepo.createQueryBuilder('category')
      .where('category.deletedAt IS NULL');

    if (options.status) query.andWhere('category.status = :status', { status: options.status });
    if (options.homepageVisible !== undefined) {
      query.andWhere('category.isHomepageVisible = :homepageVisible', { homepageVisible: options.homepageVisible });
    }
    if (options.search?.trim()) {
      query.andWhere(
        '(category.name ILIKE :search OR category.slug ILIKE :search OR category.shortDescription ILIKE :search)',
        { search: `%${options.search.trim()}%` },
      );
    }

    const [items, total] = await query
      .orderBy(`category.${sortBy}`, sortOrder)
      .addOrderBy('category.id', 'DESC')
      .skip((page - 1) * limit)
      .take(limit)
      .getManyAndCount();

    const [totalCategories, publishedCategories, homepageCategories] = await Promise.all([
      this.planRepo.count({ where: { deletedAt: IsNull() } }),
      this.planRepo.count({ where: { deletedAt: IsNull(), status: PlanStatus.ACTIVE } }),
      this.planRepo.count({ where: { deletedAt: IsNull(), status: PlanStatus.ACTIVE, isHomepageVisible: true } }),
    ]);
    const agentCounts = items.length
      ? await this.userRepo.createQueryBuilder('user')
          .select('user.agentCategoryId', 'categoryId')
          .addSelect('COUNT(user.id)', 'agentCount')
          .innerJoin('user.role', 'role')
          .where('user.agentCategoryId IN (:...categoryIds)', { categoryIds: items.map((category) => category.id) })
          .andWhere('role.name IN (:...agentRoles)', { agentRoles: [RoleName.AGENT, RoleName.STAR] })
          .groupBy('user.agentCategoryId')
          .getRawMany<{ categoryId: string; agentCount: string }>()
      : [];
    const agentCountMap = new Map(agentCounts.map((row) => [Number(row.categoryId), Number(row.agentCount)]));

    return {
      items: items.map((category) => ({ ...this.serializeCategory(category), agentCount: agentCountMap.get(category.id) ?? 0 })),
      meta: { total, page, limit, totalPages: Math.ceil(total / limit) },
      stats: {
        totalCategories,
        publishedCategories,
        unpublishedCategories: totalCategories - publishedCategories,
        homepageCategories,
      },
    };
  }

  async create(actor: AuthenticatedUser, dto: CreateInvestmentPlanDto, meta: RequestMeta) {
    if (![CategoryTier.A, CategoryTier.B].includes(dto.categoryTier)) {
      throw new BadRequestException('Only Category A and Category B are supported');
    }
    this.validateAmountBounds(dto.minAmount, dto.maxAmount);
    this.validateSecurityDepositAmount(dto.securityDepositAmount);
    const slug = this.slugify(dto.slug || dto.name);
    await this.assertUniqueSlug(slug);

    const fullDescription = dto.fullDescription.trim();
    const category = this.planRepo.create({
      name: dto.name.trim(),
      slug,
      categoryTier: dto.categoryTier,
      shortDescription: dto.shortDescription.trim(),
      fullDescription,
      thumbnailImage: dto.thumbnailImage?.trim() || null,
      bannerImage: dto.bannerImage?.trim() || null,
      cashInRate: formatMoney(dto.categoryTier === CategoryTier.A ? 0 : (dto.cashInRate ?? 1)),
      cashOutRate: formatMoney(dto.categoryTier === CategoryTier.A ? 0 : (dto.cashOutRate ?? 0.5)),
      minAmount: formatMoney(dto.minAmount),
      maxAmount: formatMoney(dto.maxAmount),
      securityDepositAmount: formatMoney(dto.securityDepositAmount),
      displayOrder: dto.displayOrder ?? 0,
      isHomepageVisible: dto.isHomepageVisible ?? true,
      badgeText: dto.badgeText?.trim() || null,
      dailyLimitLabel: dto.dailyLimitLabel?.trim() || null,
      processingTime: dto.processingTime?.trim() || null,
      payoutSchedule: dto.payoutSchedule?.trim() || null,
      supportedChannels: this.normalizeStringList(dto.supportedChannels),
      highlights: this.normalizeStringList(dto.highlights),
      eligibilityNote: dto.eligibilityNote?.trim() || null,
      status: dto.status ?? PlanStatus.ACTIVE,
      // Retained for legacy financial records that still reference this table.
      investmentAmount: formatMoney(dto.minAmount),
      dailyCommissionRate: formatMoney(dto.categoryTier === CategoryTier.A ? (dto.dailyCommissionRate ?? 1) : (dto.cashInRate ?? 1)),
      durationDays: 1,
      description: fullDescription,
      termsAndConditions: fullDescription,
      createdById: actor.id,
      updatedById: actor.id,
    });

    const saved = await this.planRepo.save(category);
    await this.auditLogsService.record({
      actorUserId: actor.id,
      action: 'CATEGORY_CREATED',
      module: 'categories',
      description: `Created category ${saved.name}`,
      newValues: {
        id: saved.id,
        name: saved.name,
        slug: saved.slug,
        categoryTier: saved.categoryTier,
        dailyCommissionRate: saved.dailyCommissionRate,
        cashInRate: saved.cashInRate,
        cashOutRate: saved.cashOutRate,
        status: saved.status,
        isHomepageVisible: saved.isHomepageVisible,
      },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });
    return this.serializeCategory(saved);
  }

  async update(actor: AuthenticatedUser, id: number, dto: UpdateInvestmentPlanDto, meta: RequestMeta) {
    const category = await this.planRepo.findOne({ where: { id, deletedAt: IsNull() } });
    if (!category) throw new NotFoundException('Category not found');

    const oldValues = {
      name: category.name,
      slug: category.slug,
      categoryTier: category.categoryTier,
      cashInRate: category.cashInRate,
      cashOutRate: category.cashOutRate,
      dailyCommissionRate: category.dailyCommissionRate,
      minAmount: category.minAmount,
      maxAmount: category.maxAmount,
      securityDepositAmount: category.securityDepositAmount,
      status: category.status,
      isHomepageVisible: category.isHomepageVisible,
    };
    const nextMin = dto.minAmount ?? Number(category.minAmount);
    const nextMax = dto.maxAmount ?? Number(category.maxAmount);
    this.validateAmountBounds(nextMin, nextMax);
    const nextSecurityDepositAmount = dto.securityDepositAmount ?? Number(category.securityDepositAmount);
    this.validateSecurityDepositAmount(nextSecurityDepositAmount);
    const nextSlug = dto.slug !== undefined
      ? this.slugify(dto.slug)
      : dto.name !== undefined
        ? this.slugify(dto.name)
        : category.slug;
    await this.assertUniqueSlug(nextSlug, category.id);

    if (dto.name !== undefined) category.name = dto.name.trim();
    category.slug = nextSlug;
    if (dto.shortDescription !== undefined) category.shortDescription = dto.shortDescription.trim();
    if (dto.fullDescription !== undefined) {
      category.fullDescription = dto.fullDescription.trim();
      category.description = category.fullDescription;
      category.termsAndConditions = category.fullDescription;
    }
    if (dto.thumbnailImage !== undefined) category.thumbnailImage = dto.thumbnailImage?.trim() || null;
    if (dto.bannerImage !== undefined) category.bannerImage = dto.bannerImage?.trim() || null;
    if (category.categoryTier === CategoryTier.A) {
      category.cashInRate = '0.00';
      category.cashOutRate = '0.00';
      if (dto.dailyCommissionRate !== undefined) {
        category.dailyCommissionRate = formatMoney(dto.dailyCommissionRate);
      }
    } else {
      if (dto.cashInRate !== undefined) {
        category.cashInRate = formatMoney(dto.cashInRate);
        category.dailyCommissionRate = formatMoney(dto.cashInRate);
      }
      if (dto.cashOutRate !== undefined) category.cashOutRate = formatMoney(dto.cashOutRate);
    }
    if (dto.minAmount !== undefined) category.minAmount = formatMoney(dto.minAmount);
    if (dto.maxAmount !== undefined) category.maxAmount = formatMoney(dto.maxAmount);
    if (dto.securityDepositAmount !== undefined) {
      category.securityDepositAmount = formatMoney(dto.securityDepositAmount);
    }
    if (dto.displayOrder !== undefined) category.displayOrder = dto.displayOrder;
    if (dto.status !== undefined) category.status = dto.status;
    if (dto.isHomepageVisible !== undefined) category.isHomepageVisible = dto.isHomepageVisible;
    if (dto.badgeText !== undefined) category.badgeText = dto.badgeText?.trim() || null;
    if (dto.dailyLimitLabel !== undefined) category.dailyLimitLabel = dto.dailyLimitLabel?.trim() || null;
    if (dto.processingTime !== undefined) category.processingTime = dto.processingTime?.trim() || null;
    if (dto.payoutSchedule !== undefined) category.payoutSchedule = dto.payoutSchedule?.trim() || null;
    if (dto.supportedChannels !== undefined) {
      category.supportedChannels = this.normalizeStringList(dto.supportedChannels);
    }
    if (dto.highlights !== undefined) {
      category.highlights = this.normalizeStringList(dto.highlights);
    }
    if (dto.eligibilityNote !== undefined) category.eligibilityNote = dto.eligibilityNote?.trim() || null;
    category.updatedById = actor.id;

    const saved = await this.planRepo.save(category);
    await this.auditLogsService.record({
      actorUserId: actor.id,
      action: 'CATEGORY_UPDATED',
      module: 'categories',
      description: `Updated category #${saved.id} (${saved.name})`,
      oldValues,
      newValues: {
        name: saved.name,
        slug: saved.slug,
        cashInRate: saved.cashInRate,
        cashOutRate: saved.cashOutRate,
        dailyCommissionRate: saved.dailyCommissionRate,
        minAmount: saved.minAmount,
        maxAmount: saved.maxAmount,
        securityDepositAmount: saved.securityDepositAmount,
        status: saved.status,
        isHomepageVisible: saved.isHomepageVisible,
      },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });
    return this.serializeCategory(saved);
  }

  async updateStatus(actor: AuthenticatedUser, id: number, status: PlanStatus, meta: RequestMeta) {
    return this.update(actor, id, { status }, meta);
  }

  async remove(actor: AuthenticatedUser, id: number, meta: RequestMeta): Promise<{ id: number; deleted: boolean }> {
    const category = await this.planRepo.findOne({ where: { id, deletedAt: IsNull() } });
    if (!category) throw new NotFoundException('Category not found');
    category.updatedById = actor.id;
    category.status = PlanStatus.INACTIVE;
    await this.planRepo.save(category);
    await this.planRepo.softDelete(category.id);
    await this.auditLogsService.record({
      actorUserId: actor.id,
      action: 'CATEGORY_DELETED',
      module: 'categories',
      description: `Archived category #${category.id} (${category.name})`,
      oldValues: { id: category.id, name: category.name, slug: category.slug },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });
    return { id: category.id, deleted: true };
  }
}
