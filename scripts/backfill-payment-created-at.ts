import 'dotenv/config';
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

async function main() {
  // ObjectId time is an approximation, never the administrator's paidOn date.
  // Update only absent/null values so reruns preserve genuine save timestamps.
  const result = await prisma.$runCommandRaw({
    update: 'Payment',
    updates: [
      {
        q: { createdAt: null },
        u: [{ $set: { createdAt: { $toDate: '$_id' } } }],
        multi: true,
      },
    ],
  });
  if (result.ok !== 1 || result.writeErrors || result.writeConcernError)
    throw new Error('Payment timestamp backfill failed');
  const verification = await prisma.$runCommandRaw({
    count: 'Payment',
    query: { createdAt: { $not: { $type: 'date' } } },
  });
  if (verification.ok !== 1 || verification.n !== 0)
    throw new Error('Payment timestamp verification failed');
  const indexes = await prisma.$runCommandRaw({
    createIndexes: 'Payment',
    indexes: [
      { key: { createdAt: -1, _id: -1 }, name: 'Payment_createdAt_id_idx' },
      {
        key: { year: 1, createdAt: -1, _id: -1 },
        name: 'Payment_year_createdAt_id_idx',
      },
    ],
  });
  if (indexes.ok !== 1 || indexes.writeConcernError)
    throw new Error('Payment index creation failed');
  console.log(
    JSON.stringify({
      updated: result.nModified,
      invalidTimestamps: 0,
      indexesCreated: true,
    }),
  );
}

main()
  .catch((error: unknown) => {
    console.error(
      'Payment backfill failed:',
      error instanceof Error ? error.message : 'Unknown error',
    );
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
