import 'dotenv/config';
import { DataSource } from 'typeorm';
import { normalizePostgresUrl } from './normalize-postgres-url.js';

export default new DataSource({
  type: 'postgres',
  url: normalizePostgresUrl(process.env.DATABASE_URL),
  ssl:
    process.env.DATABASE_SSL === 'true'
      ? { rejectUnauthorized: true }
      : false,
  entities: ['src/**/*.entity.ts'],
  migrations: ['src/database/migrations/*.ts'],
  synchronize: false,
});
