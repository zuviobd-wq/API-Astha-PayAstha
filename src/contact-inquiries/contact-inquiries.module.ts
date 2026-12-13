import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuditLogsModule } from '../audit-logs/audit-logs.module.js';
import { ContactInquiry } from './entities/contact-inquiry.entity.js';
import { ContactPage } from './entities/contact-page.entity.js';
import { ContactInquiriesController } from './contact-inquiries.controller.js';
import { ContactInquiriesService } from './contact-inquiries.service.js';

@Module({
  imports: [
    TypeOrmModule.forFeature([ContactInquiry, ContactPage]),
    AuditLogsModule,
  ],
  controllers: [ContactInquiriesController],
  providers: [ContactInquiriesService],
})
export class ContactInquiriesModule {}
