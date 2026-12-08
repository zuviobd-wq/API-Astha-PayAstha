import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { CreateContactInquiryDto } from './dto/create-contact-inquiry.dto.js';
import { ContactInquiry } from './entities/contact-inquiry.entity.js';

@Injectable()
export class ContactInquiriesService {
  constructor(
    @InjectRepository(ContactInquiry)
    private readonly inquiryRepo: Repository<ContactInquiry>,
  ) {}

  async create(dto: CreateContactInquiryDto) {
    return this.inquiryRepo.save(this.inquiryRepo.create({
      name: dto.name.trim(),
      email: dto.email.trim().toLowerCase(),
      subject: dto.subject.trim(),
      message: dto.message.trim(),
    }));
  }

  async findAll(page = 1, limit = 20) {
    const safePage = Math.max(1, page);
    const safeLimit = Math.min(100, Math.max(1, limit));
    const [items, total] = await this.inquiryRepo.findAndCount({
      order: { createdAt: 'DESC' },
      skip: (safePage - 1) * safeLimit,
      take: safeLimit,
    });
    return { items, meta: { total, page: safePage, limit: safeLimit, totalPages: Math.ceil(total / safeLimit) } };
  }
}
