import { ConfigService } from '@nestjs/config';
import nodemailer from 'nodemailer';
import { EnvConfig } from '../../../config/env.schema';
import { MailService } from './mail.service';
import { passwordResetTemplate, welcomeTemplate } from './mail.templates';

jest.mock('nodemailer', () => ({
  __esModule: true,
  default: { createTransport: jest.fn() },
}));

describe('MailService', () => {
  const sendMail = jest.fn();
  const close = jest.fn();
  const settings = {
    SMTP_PORT: 587,
    SMTP_HOST: 'smtp.example.com',
    SMTP_USER: 'login@example.com',
    SMTP_PASS: 'test-password',
    SMTP_EMAIL_FROM: 'sender@example.com',
    SMTP_NAME: 'Akota',
  };
  const create = (port = 587) =>
    new MailService({
      get: (key: keyof typeof settings) =>
        key === 'SMTP_PORT' ? port : settings[key],
    } as unknown as ConfigService<EnvConfig, true>);

  beforeEach(() => {
    jest.clearAllMocks();
    jest
      .mocked(nodemailer.createTransport)
      .mockReturnValue({ sendMail, close } as unknown as ReturnType<
        typeof nodemailer.createTransport
      >);
    sendMail.mockResolvedValue({
      accepted: ['member@example.com'],
      rejected: [],
    });
  });

  it.each([465, 587])(
    'uses the login credentials and enforces TLS on port %i',
    (port) => {
      create(port);
      expect(nodemailer.createTransport).toHaveBeenCalledWith(
        expect.objectContaining({
          secure: port === 465,
          requireTLS: port !== 465,
          auth: { user: settings.SMTP_USER, pass: settings.SMTP_PASS },
          disableFileAccess: true,
          disableUrlAccess: true,
        }),
      );
    },
  );

  it('sends HTML and plain text with the supplied expiry and sender', async () => {
    await create().sendPasswordResetOtp('member@example.com', '123456', 10);
    expect(sendMail).toHaveBeenCalledWith(
      expect.objectContaining({
        from: { name: 'Akota', address: settings.SMTP_EMAIL_FROM },
        to: { name: '', address: 'member@example.com' },
        text: expect.stringContaining('10 minutes') as unknown,
        html: expect.stringContaining('10 minutes') as unknown,
      }),
    );
  });

  it('propagates transport failures for the caller to handle', async () => {
    sendMail.mockRejectedValue(new Error('SMTP failure'));
    await expect(
      create().sendWelcomeEmail('member@example.com', 'Member'),
    ).rejects.toThrow('SMTP failure');
  });

  it('treats a rejected recipient as a delivery failure', async () => {
    sendMail.mockResolvedValue({
      accepted: [],
      rejected: ['member@example.com'],
    });
    await expect(
      create().sendWelcomeEmail('member@example.com', 'Member'),
    ).rejects.toThrow('did not accept');
  });

  it('closes the transport when its module shuts down', () => {
    create().onModuleDestroy();
    expect(close).toHaveBeenCalledTimes(1);
  });

  it('escapes dynamic HTML while keeping plain text readable', () => {
    const content = welcomeTemplate('Akota & Co', '<img src=x>');
    expect(content.html).toContain('&lt;img src=x&gt;');
    expect(content.html).toContain('Akota &amp; Co');
    expect(content.html).not.toContain('<img');
    expect(content.text).toContain('Akota & Co');
  });

  it('rejects malformed OTP template parameters', () => {
    expect(() => passwordResetTemplate('Akota', '<html>', 10)).toThrow();
    expect(() => passwordResetTemplate('Akota', '123456', 0)).toThrow();
  });
});
