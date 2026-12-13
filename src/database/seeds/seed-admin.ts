import 'dotenv/config';
import * as argon2 from 'argon2';
import dataSource from '../typeorm.config.js';
import { RoleName } from '../../common/enums/role-name.enum.js';
import { UserStatus } from '../../common/enums/user-status.enum.js';
import { Role } from '../../roles/entities/role.entity.js';
import { User } from '../../users/entities/user.entity.js';

async function seedAdmin() {
  const email = (process.env.SEED_ADMIN_EMAIL ?? 'admin@skypayment.com')
    .trim()
    .toLowerCase();
  const password = process.env.SEED_ADMIN_PASSWORD;
  const fullName = process.env.SEED_ADMIN_NAME ?? 'Super Admin';

  if (!password || password.length < 12) {
    throw new Error(
      'SEED_ADMIN_PASSWORD must be set in environment and be at least 12 characters long.',
    );
  }

  await dataSource.initialize();
  try {
    const roleRepo = dataSource.getRepository(Role);
    const userRepo = dataSource.getRepository(User);

    const adminRole = await roleRepo.findOne({
      where: { name: RoleName.ADMIN },
    });
    if (!adminRole) {
      throw new Error(
        'ADMIN role not found. Run database migrations first (npm run migration:run).',
      );
    }

    const existing = await userRepo.findOne({ where: { email } });
    if (existing) {
      console.log(`Admin user ${email} already exists.`);
      return;
    }

    const passwordHash = await argon2.hash(password, {
      type: argon2.argon2id as 0 | 1 | 2,
      memoryCost: 65536,
      timeCost: 3,
      parallelism: 1,
      raw: false as const,
    });
    const admin = userRepo.create({
      fullName,
      email,
      password: passwordHash,
      roleId: adminRole.id,
      status: UserStatus.ACTIVE,
      isEmailVerified: true,
    });
    await userRepo.save(admin);
    console.log(`Seeded initial ADMIN user: ${email}`);
  } finally {
    await dataSource.destroy();
  }
}

await seedAdmin();
