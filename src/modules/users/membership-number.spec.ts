import { Prisma, PrismaClient } from '@prisma/client';
import {
  formatMembershipNumber,
  nextMembershipNumber,
} from './membership-number';
import { UsersRepository } from './users.repository';
import { PrismaService } from '../../prisma/prisma.service';

describe('Membership numbering', () => {
  const counter = {
    findUnique: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
  };
  const user = { findMany: jest.fn(), create: jest.fn() };
  const db = { membershipCounter: counter, user } as unknown as PrismaClient;
  let value: number;

  beforeEach(() => {
    jest.resetAllMocks();
    value = 0;
    counter.findUnique.mockResolvedValue(null);
    user.findMany.mockResolvedValue([]);
    counter.create.mockImplementation(
      ({ data }: { data: { value: number } }) => {
        value = data.value;
        return Promise.resolve(data);
      },
    );
    counter.update.mockImplementation(() =>
      Promise.resolve({ value: ++value }),
    );
  });

  it.each([
    [1, 'ADG-SH-0001'],
    [2, 'ADG-SH-0002'],
    [9999, 'ADG-SH-9999'],
    [10000, 'ADG-SH-10000'],
  ])('formats %s as %s', (input, expected) => {
    expect(formatMembershipNumber(input)).toBe(expected);
  });

  it.each([0, -1, 1.5, 2147483648])(
    'rejects invalid sequence value %s',
    (input) => {
      expect(() => formatMembershipNumber(input)).toThrow();
    },
  );

  it('starts at one when no existing members have numbers', async () => {
    user.findMany.mockResolvedValue([{ membershipNumber: null }]);
    await expect(nextMembershipNumber(db)).resolves.toBe('ADG-SH-0001');
  });

  it('starts after the highest existing numeric suffix, not the user count', async () => {
    user.findMany.mockResolvedValue([
      { membershipNumber: 'ADG-SH-9999' },
      { membershipNumber: 'ADG-SH-10000' },
      { membershipNumber: 'legacy-member' },
      { membershipNumber: null },
    ]);
    await expect(nextMembershipNumber(db)).resolves.toBe('ADG-SH-10001');
  });

  it('uses atomic increments for simultaneous requests without rescanning users', async () => {
    value = 10;
    counter.findUnique.mockResolvedValue({ value });
    const numbers = await Promise.all(
      Array.from({ length: 20 }, () => nextMembershipNumber(db)),
    );
    expect(new Set(numbers).size).toBe(20);
    expect(numbers).toContain('ADG-SH-0030');
    expect(user.findMany).not.toHaveBeenCalled();
    expect(counter.update).toHaveBeenCalledWith({
      where: { id: 'membership-number', value: { lt: 2147483647 } },
      data: { value: { increment: 1 } },
    });
  });

  it('handles another process initializing the counter first', async () => {
    value = 4;
    counter.create.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError('duplicate counter', {
        code: 'P2002',
        clientVersion: 'test',
      }),
    );
    await expect(nextMembershipNumber(db)).resolves.toBe('ADG-SH-0005');
  });

  it('does not hide database failures during initialization', async () => {
    counter.create.mockRejectedValue(new Error('unavailable'));
    await expect(nextMembershipNumber(db)).rejects.toThrow('unavailable');
    expect(counter.update).not.toHaveBeenCalled();
  });

  it('persists the allocated number when creating a user', async () => {
    user.create.mockImplementation(({ data }: { data: unknown }) =>
      Promise.resolve(data),
    );
    const repository = new UsersRepository(db as PrismaService);
    const created = await repository.create({
      name: 'Member',
      email: 'member@example.com',
      password: 'hashed-password',
      membershipNumber: 'caller-cannot-override',
    });
    expect(created.membershipNumber).toBe('ADG-SH-0001');
    expect(user.create).toHaveBeenCalledWith({
      data: {
        name: 'Member',
        email: 'member@example.com',
        password: 'hashed-password',
        membershipNumber: 'ADG-SH-0001',
      },
    });
  });
});
