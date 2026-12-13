import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AuditLogsService } from '../audit-logs/audit-logs.service.js';
import type { AuthenticatedUser } from '../common/interfaces/authenticated-user.interface.js';
import type { RequestMeta } from '../permissions/permissions.service.js';
import { CreateContactInquiryDto } from './dto/create-contact-inquiry.dto.js';
import { UpdateContactPageDto } from './dto/update-contact-page.dto.js';
import { ContactInquiry } from './entities/contact-inquiry.entity.js';
import {
  ContactPage,
  DEFAULT_CONTACT_PAGE_CONTENT,
  type ContactPageContent,
} from './entities/contact-page.entity.js';

@Injectable()
export class ContactInquiriesService {
  constructor(
    @InjectRepository(ContactInquiry)
    private readonly inquiryRepo: Repository<ContactInquiry>,
    @InjectRepository(ContactPage)
    private readonly contactPageRepo: Repository<ContactPage>,
    private readonly auditLogsService: AuditLogsService,
  ) {}

  async create(dto: CreateContactInquiryDto) {
    return this.inquiryRepo.save(
      this.inquiryRepo.create({
        name: dto.name.trim(),
        email: dto.email.trim().toLowerCase(),
        subject: dto.subject.trim(),
        message: dto.message.trim(),
      }),
    );
  }

  async findAll(page = 1, limit = 20) {
    const safePage = Math.max(1, page);
    const safeLimit = Math.min(100, Math.max(1, limit));
    const [items, total] = await this.inquiryRepo.findAndCount({
      order: { createdAt: 'DESC' },
      skip: (safePage - 1) * safeLimit,
      take: safeLimit,
    });
    return {
      items,
      meta: {
        total,
        page: safePage,
        limit: safeLimit,
        totalPages: Math.ceil(total / safeLimit),
      },
    };
  }

  private async ensureContactPage(): Promise<ContactPage> {
    const existing = await this.contactPageRepo.findOne({
      where: { slug: 'contact' },
    });
    if (existing) return existing;

    return this.contactPageRepo.save(
      this.contactPageRepo.create({
        slug: 'contact',
        ...DEFAULT_CONTACT_PAGE_CONTENT,
        updatedById: null,
      }),
    );
  }

  async getPublicContactPage(): Promise<ContactPageContent & { id?: number }> {
    try {
      return await this.ensureContactPage();
    } catch {
      return DEFAULT_CONTACT_PAGE_CONTENT;
    }
  }

  async getAdminContactPage(): Promise<ContactPage> {
    return this.ensureContactPage();
  }

  async updateAdminContactPage(
    actor: AuthenticatedUser,
    dto: UpdateContactPageDto,
    meta: RequestMeta,
  ): Promise<ContactPage> {
    const record = await this.ensureContactPage();
    const cleanedTopics = dto.topics.map((t) => t.trim()).filter(Boolean);

    Object.assign(record, {
      heroBadge: dto.heroBadge.trim(),
      heroTitleLead: dto.heroTitleLead.trim(),
      heroTitleHighlight: dto.heroTitleHighlight.trim(),
      heroDescription: dto.heroDescription.trim(),
      supportEmail: dto.supportEmail.trim(),
      supportEmailNote: dto.supportEmailNote.trim(),
      supportPhone: dto.supportPhone.trim(),
      supportPhoneNote: dto.supportPhoneNote.trim(),
      supportHoursPrimary: dto.supportHoursPrimary.trim(),
      supportHoursSecondary: dto.supportHoursSecondary.trim(),
      officeAddress: dto.officeAddress.trim(),
      officeNote: dto.officeNote.trim(),
      topics:
        cleanedTopics.length > 0
          ? cleanedTopics
          : DEFAULT_CONTACT_PAGE_CONTENT.topics,
      updatedById: actor.id,
    });

    const saved = await this.contactPageRepo.save(record);

    await this.auditLogsService.record({
      actorUserId: actor.id,
      action: 'CONTACT_PAGE_UPDATED',
      module: 'contact_inquiries',
      description: 'Updated public Contact page content',
      newValues: {
        supportEmail: saved.supportEmail,
        supportPhone: saved.supportPhone,
      },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return saved;
  }
}
