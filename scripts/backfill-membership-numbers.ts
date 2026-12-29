import 'dotenv/config';
import { PrismaClient } from '@prisma/client';
import { nextMembershipNumber } from '../src/modules/users/membership-number';

const prisma = new PrismaClient();

async function main() {
  const users = await prisma.user.findMany({
    select: { id: true, membershipNumber: true },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  });
  const existing = users
    .map((user) => user.membershipNumber)
    .filter(
      (value): value is string =>
        typeof value === 'string' && value.trim().length > 0,
    );
  if (new Set(existing).size !== existing.length) {
    throw new Error(
      'Duplicate existing membership numbers; no users were changed',
    );
  }
  let updated = 0;
  for (const user of users) {
    if (user.membershipNumber?.trim()) continue;
    const membershipNumber = await nextMembershipNumber(prisma);
    const result = await prisma.user.updateMany({
      where: {
        id: user.id,
        OR: [
          { membershipNumber: user.membershipNumber },
          { membershipNumber: { isSet: false } },
        ],
      },
      data: { membershipNumber },
    });
    updated += result.count;
  }
  // Apply only this feature's index; do not synchronize unrelated schema changes.
  const indexResult = await prisma.$runCommandRaw({
    createIndexes: 'User',
    indexes: [
      {
        key: { membershipNumber: 1 },
        name: 'User_membershipNumber_key',
        unique: true,
      },
    ],
  });
  if (indexResult.ok !== 1) {
    throw new Error('Could not create the membership-number unique index');
  }
  const verified = await prisma.user.findMany({
    select: { membershipNumber: true },
  });
  const numbers = verified.map((user) => user.membershipNumber);
  if (
    numbers.some((value) => !value?.trim()) ||
    new Set(numbers).size !== numbers.length
  ) {
    throw new Error('Membership backfill verification failed');
  }
  console.log(
    JSON.stringify({
      totalUsers: verified.length,
      updated,
      missing: 0,
      unique: true,
    }),
  );
}

main()
  .catch((error: unknown) => {
    // Avoid including connection details or user data in operational logs.
    console.error(
      'Membership backfill failed:',
      error instanceof Error ? error.name : 'Unknown error',
    );
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
