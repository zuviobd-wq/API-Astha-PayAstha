import { gzip } from 'node:zlib';
import type { NextFunction, Request, Response } from 'express';

const MIN_COMPRESS_BYTES = 1024;
const COMPRESSIBLE_CONTENT_TYPE = /^(application\/json|text\/|application\/javascript)/i;

/**
 * Lightweight zero-dependency gzip response compression middleware for JSON and text payloads.
 * Skips small responses (< 1 KB), binary/image streams, and clients that do not advertise gzip.
 */
export function compressionMiddleware(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  const acceptEncoding = req.headers['accept-encoding'];
  const acceptsGzip =
    typeof acceptEncoding === 'string' && /\bgzip\b/i.test(acceptEncoding);

  if (!acceptsGzip || req.method === 'HEAD') {
    next();
    return;
  }

  const originalSend = res.send.bind(res);

  res.send = ((body?: unknown) => {
    if (
      res.headersSent ||
      res.getHeader('Content-Encoding') ||
      body === undefined ||
      body === null
    ) {
      return originalSend(body);
    }

    const contentType = String(res.getHeader('Content-Type') ?? '');
    if (contentType && !COMPRESSIBLE_CONTENT_TYPE.test(contentType)) {
      return originalSend(body);
    }

    const rawBuffer = Buffer.isBuffer(body)
      ? body
      : typeof body === 'string'
        ? Buffer.from(body, 'utf8')
        : Buffer.from(JSON.stringify(body), 'utf8');

    if (rawBuffer.length < MIN_COMPRESS_BYTES) {
      return originalSend(body);
    }

    gzip(rawBuffer, (err, compressed) => {
      if (err || res.headersSent) {
        originalSend(body);
        return;
      }
      if (!contentType && typeof body === 'object' && !Buffer.isBuffer(body)) {
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
      }
      res.setHeader('Content-Encoding', 'gzip');
      res.setHeader('Vary', 'Accept-Encoding');
      res.setHeader('Content-Length', String(compressed.length));
      originalSend(compressed);
    });

    return res;
  }) as Response['send'];

  next();
}
