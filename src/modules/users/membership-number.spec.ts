import { Prisma, PrismaClient } from '@prisma/client';
import {
  formatMembershipNumber,
  nextMembershipNumber,
} from './membership-number';
import { UsersRepository } from './users.repository';
import { PrismaService } from '../../prisma/prisma.service';
describe('Membership numbers', () => {
  const user = {
    findMany: jest.fn(),
    create: jest.fn(),
    findUnique: jest.fn(),
  };
  const db = { user } as unknown as PrismaClient;
  beforeEach(() => {
    jest.resetAllMocks();
    user.findMany.mockResolvedValue([]);
    user.findUnique.mockResolvedValue(null);
  });
  it.each([
    [1, 'ADG-SH-0001'],
    [10000, 'ADG-SH-10000'],
  ])('formats %s', (value, expected) =>
    expect(formatMembershipNumber(value as number)).toBe(expected),
  );
  it.each([0, -1, 1.5, 2147483648])('rejects %s', (value) =>
    expect(() => formatMembershipNumber(value)).toThrow(),
  );
  it('proposes the next numeric suffix', async () => {
    user.findMany.mockResolvedValue([
      { membershipNumber: 'ADG-SH-9999' },
      { membershipNumber: 'ADG-SH-10000' },
      { membershipNumber: null },
    ]);
    await expect(nextMembershipNumber(db)).resolves.toBe('ADG-SH-10001');
  });
  it('retries a concurrent unique collision using the new highest number', async () => {
    user.findMany
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ membershipNumber: 'ADG-SH-0001' }]);
    user.create
      .mockRejectedValueOnce(
        new Prisma.PrismaClientKnownRequestError('duplicate', {
          code: 'P2002',
          clientVersion: '6',
        }),
      )
      .mockImplementationOnce(({ data }) => Promise.resolve(data));
    const result = await new UsersRepository(db as PrismaService).create({
      name: 'Member',
      email: 'member@example.com',
      password: 'hash',
    });
    expect(result.membershipNumber).toBe('ADG-SH-0002');
  });
  it('does not retry a duplicate email', async () => {
    const error = new Prisma.PrismaClientKnownRequestError('duplicate', {
      code: 'P2002',
      clientVersion: '6',
    });
    user.create.mockRejectedValue(error);
    user.findUnique.mockResolvedValue({ id: 'existing' });
    await expect(
      new UsersRepository(db as PrismaService).create({
        name: 'Member',
        email: 'member@example.com',
        password: 'hash',
      }),
    ).rejects.toBe(error);
    expect(user.create).toHaveBeenCalledTimes(1);
  });
});
