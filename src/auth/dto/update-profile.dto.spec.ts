import { BadRequestException, ValidationPipe } from '@nestjs/common';
import { AdminUpdateProfileDto, UpdateProfileDto } from './update-profile.dto';

describe('Profile request validation', () => {
  const pipe = new ValidationPipe({
    transform: true,
    whitelist: true,
    forbidNonWhitelisted: true,
  });
  const validate = (body: unknown, admin = true) =>
    pipe.transform(body, {
      type: 'body',
      metatype: admin ? AdminUpdateProfileDto : UpdateProfileDto,
    });

  it('accepts and normalizes the documented admin fields', async () => {
    await expect(
      validate({
        membershipNumber: ' AK-001 ',
        purchasedShareCount: 2,
        monthlyInstallmentAmount: 400000,
      }),
    ).resolves.toEqual({
      membershipNumber: 'AK-001',
      purchasedShareCount: 2,
      monthlyInstallmentAmount: 400000,
    });
  });

  it('allows clearing optional admin fields', async () => {
    const body = {
      membershipNumber: null,
      purchasedShareCount: null,
      monthlyInstallmentAmount: null,
    };
    await expect(validate(body)).resolves.toEqual(body);
  });

  it.each([
    { membershipNumber: '   ' },
    { membershipNumber: 'a'.repeat(101) },
    { membershipNumber: 123 },
    { purchasedShareCount: -1 },
    { monthlyInstallmentAmount: 1.5 },
    { monthlyInstallmentAmountPaisa: 100 },
  ])('rejects invalid or unsupported admin fields: %p', async (body) => {
    await expect(validate(body)).rejects.toBeInstanceOf(BadRequestException);
  });

  it.each([
    'membershipNumber',
    'purchasedShareCount',
    'monthlyInstallmentAmount',
  ])('rejects member updates to %s', async (field) => {
    await expect(validate({ [field]: null }, false)).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });
});
