import { PrismaClient } from '@prisma/client';
export function formatMembershipNumber(value: number): string {
  if (!Number.isSafeInteger(value) || value < 1 || value > 2147483647)
    throw new Error('Membership sequence is out of range');
  return 'ADG-SH-' + String(value).padStart(4, '0');
}
// The unique User index arbitrates races. Callers retry a collision.
export async function nextMembershipNumber(db: Pick<PrismaClient, 'user'>) {
  const users = await db.user.findMany({ select: { membershipNumber: true } });
  let highest = 0;
  for (const { membershipNumber } of users) {
    const match = /^ADG-SH-(\d+)$/.exec(membershipNumber ?? '');
    if (match) {
      const value = Number(match[1]);
      if (!Number.isSafeInteger(value) || value > 2147483647)
        throw new Error('Existing membership number exceeds sequence range');
      highest = Math.max(highest, value);
    }
  }
  return formatMembershipNumber(highest + 1);
}
