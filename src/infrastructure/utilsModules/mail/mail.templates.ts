export interface MailContent {
  subject: string;
  text: string;
  html: string;
}

function escapeHtml(value: string): string {
  return value.replace(
    /[&<>"']/g,
    (character) =>
      ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;',
      })[character]!,
  );
}

function layout(brand: string, title: string, body: string): string {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${escapeHtml(title)}</title></head>
<body style="margin:0;padding:24px;background:#f4f6f8;font-family:Arial,sans-serif;color:#333">
<table role="presentation" style="width:100%;max-width:600px;margin:auto;border-collapse:collapse;background:#fff">
<tr><td style="padding:24px;background:#ef4444;color:#fff"><h1 style="margin:0;font-size:24px">${escapeHtml(title)}</h1></td></tr>
<tr><td style="padding:32px;line-height:1.6">${body}</td></tr>
<tr><td style="padding:20px;background:#fafbfc;color:#666;font-size:13px">&copy; ${new Date().getFullYear()} ${escapeHtml(brand)}. All rights reserved.</td></tr>
</table></body></html>`;
}

export function passwordResetTemplate(
  brand: string,
  otp: string,
  expiresInMinutes: number,
): MailContent {
  if (
    !/^\d{6}$/.test(otp) ||
    !Number.isInteger(expiresInMinutes) ||
    expiresInMinutes < 1
  ) {
    throw new Error('Invalid password reset email parameters');
  }
  return {
    subject: 'Your password reset code',
    text: `${brand}\n\nYour password reset code is: ${otp}\n\nThis code expires in ${expiresInMinutes} minutes. Do not share it with anyone. If you did not request a password reset, ignore this email.`,
    html: layout(
      brand,
      'Reset your password',
      `<p>Hello,</p><p>Use this code to reset your password at <strong>${escapeHtml(brand)}</strong>:</p><p style="font-size:32px;font-weight:bold;letter-spacing:6px;color:#ef4444">${otp}</p><p>This code expires in <strong>${expiresInMinutes} minutes</strong>. Do not share it with anyone.</p><p>If you did not request a password reset, ignore this email.</p>`,
    ),
  };
}

export function welcomeTemplate(brand: string, name: string): MailContent {
  return {
    subject: `Welcome to ${brand}`,
    text: `Hello ${name},\n\nWelcome to ${brand}! Your account has been created. You can now sign in.`,
    html: layout(
      brand,
      `Welcome to ${brand}`,
      `<p>Hello ${escapeHtml(name)},</p><p>Your account has been created. You can now sign in.</p><p>Thank you for joining ${escapeHtml(brand)}.</p>`,
    ),
  };
}
