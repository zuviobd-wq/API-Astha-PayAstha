import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import type {
  AboutLedgerTone,
  AboutPillarIcon,
  AboutPillarMotif,
} from '../about-defaults.js';

const SAFE_HREF_REGEX = /^(?:\/(?![\\/])[^\s\\]*|https?:\/\/[^\s\\/]+(?:[/?#][^\s\\]*)?)$/i;

export class AboutLedgerItemDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(40)
  time: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(80)
  label: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(40)
  amount: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(40)
  status: string;

  @IsIn(['emerald', 'blue', 'amber'])
  tone: AboutLedgerTone;
}

export class AboutStatItemDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(60)
  value: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  numericTarget: number | null;

  @IsString()
  @MaxLength(20)
  suffix: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(140)
  label: string;

  @IsBoolean()
  accent: boolean;
}

export class AboutPillarItemDto {
  @IsIn([
    'ShieldCheck',
    'TrendingUp',
    'Landmark',
    'FileCheck2',
    'Lock',
    'Users',
    'CheckCircle2',
  ])
  icon: AboutPillarIcon;

  @IsIn(['none', 'spark', 'sunday'])
  motif: AboutPillarMotif;

  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  title: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  description: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  badgeText?: string;
}

export class AboutWorkflowStepItemDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(16)
  step: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  title: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  description: string;
}

export class UpdateAboutPageDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  heroBadge: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(180)
  heroTitleLead: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(180)
  heroTitleHighlight: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(180)
  heroTitleEnd: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(1000)
  heroDescription: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(80)
  heroPrimaryCtaLabel: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  @Matches(SAFE_HREF_REGEX, {
    message: 'heroPrimaryCtaHref must start with / or http(s)://',
  })
  heroPrimaryCtaHref: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(80)
  heroSecondaryCtaLabel: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  @Matches(SAFE_HREF_REGEX, {
    message: 'heroSecondaryCtaHref must start with / or http(s)://',
  })
  heroSecondaryCtaHref: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(80)
  ledgerTitle: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(50)
  ledgerBadge: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(80)
  ledgerBalanceLabel: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(20)
  ledgerCurrency: string;

  @Type(() => Number)
  @IsNumber()
  @Min(0)
  ledgerBalanceAmount: number;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(12)
  @ValidateNested({ each: true })
  @Type(() => AboutLedgerItemDto)
  ledgerItems: AboutLedgerItemDto[];

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(8)
  @ValidateNested({ each: true })
  @Type(() => AboutStatItemDto)
  stats: AboutStatItemDto[];

  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  pillarsLead: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  pillarsHighlight: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  pillarsSubtitle: string;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(12)
  @ValidateNested({ each: true })
  @Type(() => AboutPillarItemDto)
  pillars: AboutPillarItemDto[];

  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  workflowLead: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  workflowHighlight: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  workflowSubtitle: string;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(12)
  @ValidateNested({ each: true })
  @Type(() => AboutWorkflowStepItemDto)
  workflowSteps: AboutWorkflowStepItemDto[];

  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  governanceBadge: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  governanceTitle: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(1000)
  governanceDescription: string;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(12)
  @IsString({ each: true })
  @IsNotEmpty({ each: true })
  @MaxLength(160, { each: true })
  governanceChecklist: string[];

  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  ctaTitle: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  ctaDescription: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(80)
  ctaPrimaryLabel: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  @Matches(SAFE_HREF_REGEX, {
    message: 'ctaPrimaryHref must start with / or http(s)://',
  })
  ctaPrimaryHref: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(80)
  ctaSecondaryLabel: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  @Matches(SAFE_HREF_REGEX, {
    message: 'ctaSecondaryHref must start with / or http(s)://',
  })
  ctaSecondaryHref: string;
}
