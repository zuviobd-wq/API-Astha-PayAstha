import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AuditLogsService } from '../audit-logs/audit-logs.service.js';
import type { AuthenticatedUser } from '../common/interfaces/authenticated-user.interface.js';
import type { RequestMeta } from '../permissions/permissions.service.js';
import {
  DEFAULT_ABOUT_PAGE_CONTENT,
  type AboutPageContent,
  type AboutPageData,
} from './about-defaults.js';
import type { UpdateAboutPageDto } from './dto/update-about-page.dto.js';
import { AboutPage } from './entities/about-page.entity.js';

@Injectable()
export class AboutService {
  constructor(
    @InjectRepository(AboutPage)
    private readonly aboutRepo: Repository<AboutPage>,
    private readonly auditLogsService: AuditLogsService,
  ) {}

  private normalizePayload(content: AboutPageContent): AboutPageContent {
    return {
      heroBadge: content.heroBadge.trim(),
      heroTitleLead: content.heroTitleLead.trim(),
      heroTitleHighlight: content.heroTitleHighlight.trim(),
      heroTitleEnd: content.heroTitleEnd.trim(),
      heroDescription: content.heroDescription.trim(),
      heroPrimaryCtaLabel: content.heroPrimaryCtaLabel.trim(),
      heroPrimaryCtaHref: content.heroPrimaryCtaHref.trim(),
      heroSecondaryCtaLabel: content.heroSecondaryCtaLabel.trim(),
      heroSecondaryCtaHref: content.heroSecondaryCtaHref.trim(),
      ledgerTitle: content.ledgerTitle.trim(),
      ledgerBadge: content.ledgerBadge.trim(),
      ledgerBalanceLabel: content.ledgerBalanceLabel.trim(),
      ledgerCurrency: content.ledgerCurrency.trim(),
      ledgerBalanceAmount: Math.max(0, Math.round(Number(content.ledgerBalanceAmount) || 0)),
      ledgerItems: content.ledgerItems.map((item) => ({
        time: item.time.trim(),
        label: item.label.trim(),
        amount: item.amount.trim(),
        status: item.status.trim(),
        tone: item.tone,
      })),
      stats: content.stats.map((stat) => ({
        value: stat.value.trim(),
        numericTarget:
          stat.numericTarget === null || stat.numericTarget === undefined
            ? null
            : Math.max(0, Math.round(Number(stat.numericTarget))),
        suffix: (stat.suffix ?? '').trim(),
        label: stat.label.trim(),
        accent: Boolean(stat.accent),
      })),
      pillarsLead: content.pillarsLead.trim(),
      pillarsHighlight: content.pillarsHighlight.trim(),
      pillarsSubtitle: content.pillarsSubtitle.trim(),
      pillars: content.pillars.map((pillar) => ({
        icon: pillar.icon,
        motif: pillar.motif,
        title: pillar.title.trim(),
        description: pillar.description.trim(),
        ...(pillar.badgeText?.trim() ? { badgeText: pillar.badgeText.trim() } : {}),
      })),
      workflowLead: content.workflowLead.trim(),
      workflowHighlight: content.workflowHighlight.trim(),
      workflowSubtitle: content.workflowSubtitle.trim(),
      workflowSteps: content.workflowSteps.map((step) => ({
        step: step.step.trim(),
        title: step.title.trim(),
        description: step.description.trim(),
      })),
      governanceBadge: content.governanceBadge.trim(),
      governanceTitle: content.governanceTitle.trim(),
      governanceDescription: content.governanceDescription.trim(),
      governanceChecklist: content.governanceChecklist
        .map((item) => item.trim())
        .filter(Boolean),
      ctaTitle: content.ctaTitle.trim(),
      ctaDescription: content.ctaDescription.trim(),
      ctaPrimaryLabel: content.ctaPrimaryLabel.trim(),
      ctaPrimaryHref: content.ctaPrimaryHref.trim(),
      ctaSecondaryLabel: content.ctaSecondaryLabel.trim(),
      ctaSecondaryHref: content.ctaSecondaryHref.trim(),
    };
  }

  private async ensureRecord(): Promise<AboutPage> {
    const existing = await this.aboutRepo.findOne({ where: { slug: 'about' } });
    if (existing) return existing;

    const created = this.aboutRepo.create({
      slug: 'about',
      ...DEFAULT_ABOUT_PAGE_CONTENT,
      updatedById: null,
    });
    return this.aboutRepo.save(created);
  }

  async getPublicAbout(): Promise<AboutPageData> {
    try {
      return await this.ensureRecord();
    } catch {
      return {
        id: 0,
        slug: 'about',
        ...DEFAULT_ABOUT_PAGE_CONTENT,
        updatedById: null,
      };
    }
  }

  async getAdminAbout(): Promise<AboutPage> {
    return this.ensureRecord();
  }

  async updateAdminAbout(
    actor: AuthenticatedUser,
    dto: UpdateAboutPageDto,
    meta: RequestMeta,
  ): Promise<AboutPage> {
    const record = await this.ensureRecord();
    const oldHeroTitle = `${record.heroTitleLead} ${record.heroTitleHighlight} ${record.heroTitleEnd}`;
    const normalized = this.normalizePayload(dto);

    Object.assign(record, normalized, { updatedById: actor.id });
    const saved = await this.aboutRepo.save(record);

    await this.auditLogsService.record({
      actorUserId: actor.id,
      action: 'ABOUT_PAGE_UPDATED',
      module: 'about',
      description: `Updated public About page content`,
      oldValues: { heroTitle: oldHeroTitle },
      newValues: {
        heroTitle: `${saved.heroTitleLead} ${saved.heroTitleHighlight} ${saved.heroTitleEnd}`,
        statsCount: saved.stats.length,
        pillarsCount: saved.pillars.length,
        workflowStepsCount: saved.workflowSteps.length,
      },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return saved;
  }

  async resetAdminAbout(
    actor: AuthenticatedUser,
    meta: RequestMeta,
  ): Promise<AboutPage> {
    const record = await this.ensureRecord();
    Object.assign(record, DEFAULT_ABOUT_PAGE_CONTENT, { updatedById: actor.id });
    const saved = await this.aboutRepo.save(record);

    await this.auditLogsService.record({
      actorUserId: actor.id,
      action: 'ABOUT_PAGE_RESET',
      module: 'about',
      description: 'Reset public About page content to defaults',
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return saved;
  }
}
