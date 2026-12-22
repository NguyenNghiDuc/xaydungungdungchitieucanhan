import 'dotenv/config';
import bcrypt from 'bcryptjs';
import { prisma } from '../src/config/prisma.js';
import { DEFAULT_CATEGORIES } from '../src/utils/defaults.js';

async function main() {
  for (const category of DEFAULT_CATEGORIES) {
    await prisma.defaultCategory.upsert({
      where: { name_type: { name: category.name, type: category.type } },
      update: { icon: category.icon, color: category.color, isActive: true },
      create: category
    });
  }
  const users = await prisma.user.findMany({ select: { id: true } });
  for (const user of users) {
    const wallet = await prisma.wallet.findFirst({ where: { userId: user.id, name: 'Ví chính' } });
    if (!wallet) {
      await prisma.wallet.create({ data: { userId: user.id, name: 'Ví chính', type: 'cash' } });
    }
    for (const category of DEFAULT_CATEGORIES) {
      await prisma.category.upsert({
        where: { userId_name_type: { userId: user.id, name: category.name, type: category.type } },
        update: {},
        create: { ...category, isDefault: true, userId: user.id }
      });
    }
  }
  if (process.env.ADMIN_EMAIL && process.env.ADMIN_PASSWORD) {
    if (process.env.ADMIN_PASSWORD.length < 12) throw new Error('ADMIN_PASSWORD must contain at least 12 characters');
    const email = process.env.ADMIN_EMAIL.toLowerCase();
    const existing = await prisma.user.findUnique({ where: { email } });
    const password = await bcrypt.hash(process.env.ADMIN_PASSWORD, 12);
    if (existing) {
      await prisma.user.update({
        where: { id: existing.id },
        data: {
          password,
          role: 'admin',
          status: 'active',
          emailVerifiedAt: existing.emailVerifiedAt || new Date()
        }
      });
    } else {
      await prisma.user.create({
        data: {
          name: 'SafeSpend Administrator',
          email,
          password,
          role: 'admin',
          emailVerifiedAt: new Date()
        }
      });
    }
  }
  console.log(`Seeded defaults for ${users.length} user(s).`);
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => prisma.$disconnect());
