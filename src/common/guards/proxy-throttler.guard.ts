import { Injectable } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';

@Injectable()
export class ProxyThrottlerGuard extends ThrottlerGuard {
  protected override async getTracker(
    req: Record<string, any>,
  ): Promise<string> {
    const ips = Array.isArray(req.ips) ? req.ips : [];
    const clientIp =
      (typeof ips[0] === 'string' && ips[0]) ||
      (typeof req.ip === 'string' && req.ip) ||
      (typeof req.socket?.remoteAddress === 'string' &&
        req.socket.remoteAddress) ||
      'unknown';
    return clientIp;
  }
}
