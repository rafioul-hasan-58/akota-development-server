import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import nodemailer, { Transporter } from 'nodemailer';
import { EnvConfig } from '../../../config/env.schema';
import {
  MailContent,
  passwordResetTemplate,
  welcomeTemplate,
} from './mail.templates';

@Injectable()
export class MailService implements OnModuleDestroy {
  private readonly transporter: Transporter;

  constructor(private readonly config: ConfigService<EnvConfig, true>) {
    const port = config.get('SMTP_PORT', { infer: true });
    this.transporter = nodemailer.createTransport({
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

  async sendPasswordResetOtp(
    email: string,
    otp: string,
    expiresInMinutes: number,
  ): Promise<void> {
    await this.send(
      email,
      // eslint-disable-next-line @typescript-eslint/no-unsafe-call
      passwordResetTemplate(this.senderName, otp, expiresInMinutes),
    );
  }

  async sendWelcomeEmail(email: string, name: string): Promise<void> {
    // eslint-disable-next-line @typescript-eslint/no-unsafe-call
    await this.send(email, welcomeTemplate(this.senderName, name));
  }

  onModuleDestroy(): void {
    this.transporter.close();
  }

  private get senderName(): string {
    return this.config.get('SMTP_NAME', { infer: true });
  }

  private async send(email: string, content: MailContent): Promise<void> {
    const result = (await this.transporter.sendMail({
      from: {
        name: this.senderName,
        address: this.config.get('SMTP_EMAIL_FROM', { infer: true }),
      },
      to: { address: email, name: '' },
      ...content,
    })) as { accepted?: unknown[]; rejected?: unknown[] };
    if (!result.accepted?.length || result.rejected?.length) {
      throw new Error('SMTP server did not accept the message');
    }
  }
}
