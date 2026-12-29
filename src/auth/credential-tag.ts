import { createHmac } from 'crypto';

export function credentialTag(passwordHash: string, secret: string): string {
  return createHmac('sha256', secret)
    .update(`access:${passwordHash}`)
    .digest('hex');
}
