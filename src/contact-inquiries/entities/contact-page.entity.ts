import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

export interface ContactPageContent {
  heroBadge: string;
  heroTitleLead: string;
  heroTitleHighlight: string;
  heroDescription: string;
  supportEmail: string;
  supportEmailNote: string;
  supportPhone: string;
  supportPhoneNote: string;
  supportHoursPrimary: string;
  supportHoursSecondary: string;
  officeAddress: string;
  officeNote: string;
  topics: string[];
}

export const DEFAULT_CONTACT_PAGE_CONTENT: ContactPageContent = {
  heroBadge: 'Contact & Partner Support',
  heroTitleLead: 'Get in Touch with',
  heroTitleHighlight: 'Sky Payment Company',
  heroDescription:
    'Questions about agent onboarding, Cash-in / Cash-out categories, or Sunday withdrawals? Send us a message or reach our support desk directly.',
  supportEmail: 'support@skypayment.com',
  supportEmailNote: 'We aim to reply within one business day',
  supportPhone: '+1 (800) 555-0194',
  supportPhoneNote: 'Account and payout questions',
  supportHoursPrimary: 'Monday – Saturday: 9:00 AM – 6:00 PM',
  supportHoursSecondary: 'Sunday: Dedicated Weekly Withdrawal Desk',
  officeAddress: 'Sky Payment Financial Center, Suite 400',
  officeNote: 'By appointment for verified partners',
  topics: [
    'General Inquiry',
    'Agent Account Approval',
    'Cash-in & Cash-out Categories',
    'Sunday Withdrawals',
    'Payment Methods & Limits',
  ],
};

@Entity('contact_pages')
export class ContactPage {
  @PrimaryGeneratedColumn('increment')
  id: number;

  @Column({ type: 'varchar', length: 50, unique: true, default: 'contact' })
  slug: string;

  @Column({ name: 'hero_badge', type: 'varchar', length: 120 })
  heroBadge: string;

  @Column({ name: 'hero_title_lead', type: 'varchar', length: 180 })
  heroTitleLead: string;

  @Column({ name: 'hero_title_highlight', type: 'varchar', length: 180 })
  heroTitleHighlight: string;

  @Column({ name: 'hero_description', type: 'text' })
  heroDescription: string;

  @Column({ name: 'support_email', type: 'varchar', length: 150 })
  supportEmail: string;

  @Column({ name: 'support_email_note', type: 'varchar', length: 200 })
  supportEmailNote: string;

  @Column({ name: 'support_phone', type: 'varchar', length: 80 })
  supportPhone: string;

  @Column({ name: 'support_phone_note', type: 'varchar', length: 200 })
  supportPhoneNote: string;

  @Column({ name: 'support_hours_primary', type: 'varchar', length: 180 })
  supportHoursPrimary: string;

  @Column({ name: 'support_hours_secondary', type: 'varchar', length: 180 })
  supportHoursSecondary: string;

  @Column({ name: 'office_address', type: 'varchar', length: 220 })
  officeAddress: string;

  @Column({ name: 'office_note', type: 'varchar', length: 200 })
  officeNote: string;

  @Column({ type: 'jsonb' })
  topics: string[];

  @Column({ name: 'updated_by_id', type: 'integer', nullable: true })
  updatedById: number | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
