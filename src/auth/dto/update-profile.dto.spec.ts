import { BadRequestException, ValidationPipe } from '@nestjs/common';
import { AdminUpdateProfileDto, UpdateProfileDto } from './update-profile.dto';
describe('Profile validation', () => {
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
  it('accepts shares and renamed profile fields', async () => {
    const body = {
      shares: 2,
      address: 'Dhaka',
      nomineePhone: '+8801712345678',
    };
    await expect(validate(body)).resolves.toEqual(body);
  });
  it('allows clearing optional text fields', async () => {
    await expect(
      validate({ address: null, nomineePhone: null }),
    ).resolves.toEqual({ address: null, nomineePhone: null });
  });
  it.each([
    { shares: null },
    { shares: -1 },
    { shares: 1.5 },
    { membershipNumber: 'ADG-SH-0001' },
    { status: null },
    { name: null },
  ])('rejects invalid input %p', async (body) => {
    await expect(validate(body)).rejects.toBeInstanceOf(BadRequestException);
  });
  it('prevents members editing shares', async () => {
    await expect(validate({ shares: 100 }, false)).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });
});
