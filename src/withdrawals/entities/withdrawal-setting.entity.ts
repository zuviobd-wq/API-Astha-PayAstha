import {
  Column,
  Entity,
  PrimaryColumn,
  UpdateDateColumn,
} from 'typeorm';

@Entity('withdrawal_settings')
export class WithdrawalSetting {
  @PrimaryColumn({ type: 'integer', default: 1 })
  id: number;

  /**
   * 0 = Sunday, 1 = Monday, 2 = Tuesday, 3 = Wednesday, 4 = Thursday, 5 = Friday, 6 = Saturday
   */
  @Column({ name: 'withdrawal_day_index', type: 'integer', default: 0 })
  withdrawalDayIndex: number;

  @Column({ name: 'updated_by_user_id', type: 'integer', nullable: true })
  updatedByUserId: number | null;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
