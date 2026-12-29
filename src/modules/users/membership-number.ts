import { Prisma, PrismaClient } from '@prisma/client';

type MembershipDatabase = Pick<PrismaClient, 'user' | 'membershipCounter'>;
const COUNTER_ID = 'membership-number';

export function formatMembershipNumber(value: number): string {
  if (!Number.isSafeInteger(value) || value < 1 || value > 2147483647) {
    throw new Error('Membership sequence is out of range');
  }
  return `ADG-SH-${String(value).padStart(4, '0')}`;
}

export async function nextMembershipNumber(db: MembershipDatabase) {
  if (!(await db.membershipCounter.findUnique({ where: { id: COUNTER_ID } }))) {
    // Bootstrap from existing numbers, never from user count (users can be deleted).
    const users = await db.user.findMany({
      select: { membershipNumber: true },
    });
    let highest = 0;
    for (const { membershipNumber } of users) {
      const match = /^ADG-SH-(\d+)$/.exec(membershipNumber ?? '');
      if (match) {
        const value = Number(match[1]);
        if (!Number.isSafeInteger(value) || value > 2147483647) {
          throw new Error('Existing membership number exceeds sequence range');
        }
        highest = Math.max(highest, value);
      }
    }
    try {
      await db.membershipCounter.create({
        data: { id: COUNTER_ID, value: highest },
      });
    } catch (error) {
      // Another process may have initialized the same counter first.
      if (
        !(error instanceof Prisma.PrismaClientKnownRequestError) ||
        error.code !== 'P2002'
      ) {
        throw error;
      }
    }
  }
  // MongoDB increments a single document atomically across server instances.
  const counter = await db.membershipCounter.update({
    where: { id: COUNTER_ID, value: { lt: 2147483647 } },
    data: { value: { increment: 1 } },
  });
  return formatMembershipNumber(counter.value);
}
