import { BadRequestException, ValidationPipe } from '@nestjs/common';
import { CreateDepositDto, PreviewDto, YearQuery } from './deposit.dto';

describe('Deposit validation', () => {
  const pipe = new ValidationPipe({
    transform: true,
    whitelist: true,
    forbidNonWhitelisted: true,
  });
  const body = {
    userId: '507f1f77bcf86cd799439011',
    requestId: '19f08ecd-a31a-4a48-bef7-43da57bf82d1',
    amount: 600000,
    paymentMethod: 'CASH',
    paidAt: '2027-01-01T12:00:00+06:00',
    allocations: [{ month: '2027-01', amount: 600000 }],
  };
  const validate = (value: unknown) =>
    pipe.transform(value, { type: 'body', metatype: CreateDepositDto });

  it('accepts a valid allocation request', async () => {
    await expect(validate(body)).resolves.toMatchObject(body);
  });
  it.each([
    { receivedBy: '507f1f77bcf86cd799439012' },
    { amount: 1.5 },
    { amount: 0 },
    { amount: 2147483648 },
    { paidAt: '2027-01-01' },
    { paidAt: '2027-01-01T12:00:00' },
    { userId: 'bad-id' },
    { allocations: [] },
    { allocations: [{ month: '2027-13', amount: 600000 }] },
    { allocations: [{ month: '2027-01', amount: -1 }] },
    {
      allocations: [
        { month: '2027-01', amount: 300000 },
        { month: '2027-01', amount: 300000 },
      ],
    },
    { allocations: [{ month: '2027-01', amount: 600000, fineAmount: 0 }] },
  ])('rejects invalid or client-controlled fields: %p', async (change) => {
    await expect(validate({ ...body, ...change })).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });
  it('rejects duplicate preview months', async () => {
    await expect(
      pipe.transform(
        { months: ['2027-01', '2027-01'] },
        { type: 'body', metatype: PreviewDto },
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
  it('transforms a year query', async () => {
    await expect(
      pipe.transform({ year: '2027' }, { type: 'query', metatype: YearQuery }),
    ).resolves.toMatchObject({ year: 2027 });
  });
});
