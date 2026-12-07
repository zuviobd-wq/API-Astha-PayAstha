import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import type { Request } from 'express';

export function extractClientIp(req: Request): string | null {
  // Rely on Express req.ip, which respects the configured 'trust proxy' setting
  // rather than blindly trusting arbitrary X-Forwarded-For headers.
  const rawIp = req.ip || req.socket?.remoteAddress || null;
  if (!rawIp) {
    return null;
  }

  // Normalize IPv4-mapped IPv6 addresses (e.g., ::ffff:127.0.0.1 -> 127.0.0.1)
  if (rawIp.startsWith('::ffff:')) {
    return rawIp.slice(7);
  }

  return rawIp;
}

export function extractUserAgent(req: Request): string | null {
  const ua = req.headers['user-agent'];
  if (!ua || typeof ua !== 'string') {
    return null;
  }
  return ua.slice(0, 1000);
}

export function extractDeviceInfo(userAgent: string | null): string | null {
  if (!userAgent) {
    return null;
  }

  const parts: string[] = [];
  if (/Edg\//i.test(userAgent)) parts.push('Edge');
  else if (/Chrome\//i.test(userAgent)) parts.push('Chrome');
  else if (/Firefox\//i.test(userAgent)) parts.push('Firefox');
  else if (/Safari\//i.test(userAgent) && !/Chrome\//i.test(userAgent)) parts.push('Safari');
  else if (/PostmanRuntime/i.test(userAgent)) parts.push('Postman');
  else if (/curl/i.test(userAgent)) parts.push('cURL');
  else parts.push('Unknown Client');

  if (/Windows/i.test(userAgent)) parts.push('Windows');
  else if (/Mac OS X|Macintosh/i.test(userAgent)) parts.push('macOS');
  else if (/Android/i.test(userAgent)) parts.push('Android');
  else if (/iPhone|iPad|iOS/i.test(userAgent)) parts.push('iOS');
  else if (/Linux/i.test(userAgent)) parts.push('Linux');

  return parts.join(' on ');
}

export function hashToken(rawToken: string, secret?: string): string {
  if (secret) {
    return createHmac('sha256', secret).update(rawToken).digest('hex');
  }
  return createHash('sha256').update(rawToken).digest('hex');
}

export function timingSafeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length) {
    return false;
  }
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  return timingSafeEqual(bufA, bufB);
}
