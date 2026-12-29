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
  const title = 'একতা ডেভেলপমেন্ট গ্রুপে আপনাকে স্বাগতম';
  return {
    subject: title,
    text: `প্রিয় ${name},\n\n${title}!\n\nআপনাকে আমাদের সঙ্গে পেয়ে আমরা আনন্দিত। আপনার অ্যাকাউন্ট সফলভাবে তৈরি হয়েছে।\n\nএখন আপনার ইমেইল ও পাসওয়ার্ড দিয়ে সাইন ইন করে প্রোফাইলের তথ্য পূরণ করতে পারেন।\n\nএকসঙ্গে এগিয়ে চলি, গড়ি সুন্দর আগামী।\nআমাদের ওপর আস্থা রাখার জন্য ধন্যবাদ।\n\nশুভেচ্ছান্তে,\nএকতা ডেভেলপমেন্ট গ্রুপ\n${brand}`,
    html: `<!doctype html>
<html lang="bn">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${title}</title></head>
<body style="margin:0;padding:0;background-color:#f0f9ff;color:#0c4a6e;font-family:'Noto Sans Bengali','Nirmala UI',Vrinda,Arial,sans-serif">
<div style="display:none;font-size:1px;line-height:1px;color:#f0f9ff;max-height:0;max-width:0;opacity:0;overflow:hidden;mso-hide:all">আপনার অ্যাকাউন্ট তৈরি হয়েছে। সুন্দর আগামীর পথে আমাদের সঙ্গে আপনার যাত্রা শুরু হোক।</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="width:100%;background-color:#f0f9ff">
<tr><td align="center" style="padding:32px 16px">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="width:100%;max-width:600px;background-color:#ffffff;border:1px solid #bae6fd;border-radius:20px;overflow:hidden">
<tr><td style="padding:8px;background-color:#38bdf8;font-size:0;line-height:0">&nbsp;</td></tr>
<tr><td style="padding:36px 28px 32px;background-color:#e0f2fe;background-image:linear-gradient(135deg,#e0f2fe 0%,#bae6fd 100%);text-align:center">
<p style="margin:0 0 18px;font-size:14px;font-weight:700;line-height:1.8;color:#075985">একতা ডেভেলপমেন্ট গ্রুপ</p>
<h1 style="margin:0;font-size:28px;font-weight:700;line-height:1.65;color:#0c4a6e">${title}</h1>
<p style="margin:16px 0 0;font-size:16px;line-height:1.9;color:#075985">একসঙ্গে এগিয়ে চলি, গড়ি সুন্দর আগামী।</p>
</td></tr>
<tr><td style="padding:32px 28px;font-size:16px;line-height:1.95;color:#334155;overflow-wrap:anywhere">
<p style="margin:0 0 16px;font-size:18px;font-weight:700;color:#0c4a6e">প্রিয় ${escapeHtml(name)},</p>
<p style="margin:0 0 24px">আপনাকে আমাদের সঙ্গে পেয়ে আমরা আনন্দিত। একতা ডেভেলপমেন্ট গ্রুপের সঙ্গে আপনার নতুন যাত্রায় রইল আন্তরিক শুভেচ্ছা।</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="width:100%;background-color:#f0f9ff;border:1px solid #bae6fd;border-radius:12px">
<tr><td style="padding:20px">
<p style="margin:0 0 8px;font-size:17px;font-weight:700;color:#075985">আপনার অ্যাকাউন্ট সফলভাবে তৈরি হয়েছে</p>
<p style="margin:0;color:#334155">এখন আপনার ইমেইল ও পাসওয়ার্ড দিয়ে সাইন ইন করে প্রোফাইলের তথ্য পূরণ করতে পারেন।</p>
</td></tr></table>
<p style="margin:24px 0 20px">আমাদের ওপর আস্থা রাখার জন্য ধন্যবাদ। আপনার অংশগ্রহণেই আমাদের পথচলা আরও সুন্দর হবে।</p>
<p style="margin:0;color:#0c4a6e">শুভেচ্ছান্তে,<br><strong>একতা ডেভেলপমেন্ট গ্রুপ</strong></p>
</td></tr>
<tr><td style="padding:20px 28px;background-color:#f0f9ff;border-top:1px solid #e0f2fe;text-align:center;font-size:12px;line-height:1.8;color:#475569">&copy; ${new Date().getFullYear()} ${escapeHtml(brand)}। সর্বস্বত্ব সংরক্ষিত।</td></tr>
</table>
</td></tr></table>
</body></html>`,
  };
}
