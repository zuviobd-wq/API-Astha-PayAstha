import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import type {
  AboutLedgerItem,
  AboutPillarItem,
  AboutStatItem,
  AboutWorkflowStepItem,
} from '../about-defaults.js';

@Entity('about_pages')
export class AboutPage {
  @PrimaryGeneratedColumn('increment')
  id: number;

  @Column({ type: 'varchar', length: 50, unique: true, default: 'about' })
  slug: string;

  @Column({ name: 'hero_badge', type: 'varchar', length: 120 })
  heroBadge: string;

  @Column({ name: 'hero_title_lead', type: 'varchar', length: 180 })
  heroTitleLead: string;

  @Column({ name: 'hero_title_highlight', type: 'varchar', length: 180 })
  heroTitleHighlight: string;

  @Column({ name: 'hero_title_end', type: 'varchar', length: 180 })
  heroTitleEnd: string;

  @Column({ name: 'hero_description', type: 'text' })
  heroDescription: string;

  @Column({ name: 'hero_primary_cta_label', type: 'varchar', length: 80 })
  heroPrimaryCtaLabel: string;

  @Column({ name: 'hero_primary_cta_href', type: 'varchar', length: 255 })
  heroPrimaryCtaHref: string;

  @Column({ name: 'hero_secondary_cta_label', type: 'varchar', length: 80 })
  heroSecondaryCtaLabel: string;

  @Column({ name: 'hero_secondary_cta_href', type: 'varchar', length: 255 })
  heroSecondaryCtaHref: string;

  @Column({ name: 'ledger_title', type: 'varchar', length: 80 })
  ledgerTitle: string;

  @Column({ name: 'ledger_badge', type: 'varchar', length: 50 })
  ledgerBadge: string;

  @Column({ name: 'ledger_balance_label', type: 'varchar', length: 80 })
  ledgerBalanceLabel: string;

  @Column({ name: 'ledger_currency', type: 'varchar', length: 20 })
  ledgerCurrency: string;

  @Column({ name: 'ledger_balance_amount', type: 'integer', default: 84250 })
  ledgerBalanceAmount: number;

  @Column({ name: 'ledger_items', type: 'jsonb' })
  ledgerItems: AboutLedgerItem[];

  @Column({ name: 'stats', type: 'jsonb' })
  stats: AboutStatItem[];

  @Column({ name: 'pillars_lead', type: 'varchar', length: 120 })
  pillarsLead: string;

  @Column({ name: 'pillars_highlight', type: 'varchar', length: 120 })
  pillarsHighlight: string;

  @Column({ name: 'pillars_subtitle', type: 'text' })
  pillarsSubtitle: string;

  @Column({ name: 'pillars', type: 'jsonb' })
  pillars: AboutPillarItem[];

  @Column({ name: 'workflow_lead', type: 'varchar', length: 120 })
  workflowLead: string;

  @Column({ name: 'workflow_highlight', type: 'varchar', length: 120 })
  workflowHighlight: string;

  @Column({ name: 'workflow_subtitle', type: 'text' })
  workflowSubtitle: string;

  @Column({ name: 'workflow_steps', type: 'jsonb' })
  workflowSteps: AboutWorkflowStepItem[];

  @Column({ name: 'governance_badge', type: 'varchar', length: 120 })
  governanceBadge: string;

  @Column({ name: 'governance_title', type: 'varchar', length: 200 })
  governanceTitle: string;

  @Column({ name: 'governance_description', type: 'text' })
  governanceDescription: string;

  @Column({ name: 'governance_checklist', type: 'jsonb' })
  governanceChecklist: string[];

  @Column({ name: 'cta_title', type: 'varchar', length: 120 })
  ctaTitle: string;

  @Column({ name: 'cta_description', type: 'text' })
  ctaDescription: string;

  @Column({ name: 'cta_primary_label', type: 'varchar', length: 80 })
  ctaPrimaryLabel: string;

  @Column({ name: 'cta_primary_href', type: 'varchar', length: 255 })
  ctaPrimaryHref: string;

  @Column({ name: 'cta_secondary_label', type: 'varchar', length: 80 })
  ctaSecondaryLabel: string;

  @Column({ name: 'cta_secondary_href', type: 'varchar', length: 255 })
  ctaSecondaryHref: string;

  @Column({ name: 'updated_by_id', type: 'integer', nullable: true })
  updatedById: number | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
