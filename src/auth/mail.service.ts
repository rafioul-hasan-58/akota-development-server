import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import nodemailer, { Transporter } from 'nodemailer';
import { EnvConfig } from '../config/env.schema';

@Injectable()
export class MailService {
  private readonly transport: Transporter;

  constructor(private readonly config: ConfigService<EnvConfig, true>) {
    const port = config.get('SMTP_PORT', { infer: true });
    this.transport = nodemailer.createTransport({
      host: config.get('SMTP_HOST', { infer: true }),
      port,
      secure: port === 465,
      requireTLS: port !== 465,
      auth: {
        user: config.get('SMTP_USER', { infer: true }),
        pass: config.get('SMTP_PASS', { infer: true }),
      },
      connectionTimeout: 10000,
      greetingTimeout: 10000,
      socketTimeout: 15000,
      disableFileAccess: true,
      disableUrlAccess: true,
    });
  }

  async sendPasswordResetOtp(email: string, otp: string): Promise<void> {
    const senderName = this.config.get('SMTP_NAME', { infer: true });
    await this.transport.sendMail({
      from: {
        name: senderName,
        address: this.config.get('SMTP_EMAIL_FROM', { infer: true }),
      },
      to: email,
      subject: 'Your password reset code',
      text: `${senderName}\n\nYour password reset code is: ${otp}\n\nThis code expires in 10 minutes. Do not share it with anyone. If you did not request a password reset, ignore this email.`,
    });
  }
}
