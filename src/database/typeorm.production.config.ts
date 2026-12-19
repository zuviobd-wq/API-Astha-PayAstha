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
  entities: ['dist/**/*.entity.js'],
  migrations: ['dist/database/migrations/*.js'],
  synchronize: false,
  migrationsRun: false,
});
