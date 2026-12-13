import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import type { Request } from 'express';

function normalizeIp(raw: string | null | undefined): string | null {
  if (!raw) return null;
  let value = raw.trim();
  if (!value) return null;

  // Handle comma-separated X-Forwarded-For chains (take first client hop)
  if (value.includes(',')) {
    value = value.split(',')[0].trim();
  }
  // Strip IPv6 brackets and optional port (e.g., [::1]:54321 or 1.2.3.4:54321)
  if (value.startsWith('[')) {
    const end = value.indexOf(']');
    if (end !== -1) value = value.slice(1, end);
  } else if (/^\d{1,3}(\.\d{1,3}){3}:\d+$/.test(value)) {
    value = value.split(':')[0];
  }
  // Normalize IPv4-mapped IPv6 addresses (e.g., ::ffff:127.0.0.1 -> 127.0.0.1)
  if (value.startsWith('::ffff:')) {
    value = value.slice(7);
  }
  if (value === '::1') {
    return '127.0.0.1';
  }
  return value.slice(0, 45) || null;
}

export function extractClientIp(req: Request): string | null {
  const cfConnectingIp = req.headers['cf-connecting-ip'];
  const xRealIp = req.headers['x-real-ip'];
  const xForwardedFor = req.headers['x-forwarded-for'];

  const candidates = [
    typeof cfConnectingIp === 'string' ? cfConnectingIp : null,
    typeof xRealIp === 'string' ? xRealIp : null,
    Array.isArray(xForwardedFor)
      ? xForwardedFor[0]
      : typeof xForwardedFor === 'string'
        ? xForwardedFor
        : null,
    req.ip,
    req.socket?.remoteAddress,
  ];

  for (const candidate of candidates) {
    const normalized = normalizeIp(candidate);
    if (normalized) return normalized;
  }

  return null;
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
