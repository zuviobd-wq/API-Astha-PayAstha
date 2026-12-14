import { Logger } from '@nestjs/common';

const DEFAULT_INTERVAL_MS = 10 * 60 * 1000; // 10 minutes (under Render's 15-min idle timeout)

/**
 * Starts a lightweight periodic self-ping against the public `/health/live`
 * endpoint when running on Render (or when `KEEP_ALIVE_URL` is configured)
 * so the free-tier instance stays warm between external requests.
 */
export function startKeepAlive(
  externalUrl?: string,
  intervalMs: number = DEFAULT_INTERVAL_MS,
): () => void {
  const baseUrl = externalUrl?.trim().replace(/\/+$/, '');
  if (!baseUrl) {
    return () => {};
  }

  const logger = new Logger('KeepAlive');
  const targetUrl = `${baseUrl}/health/live`;

  const ping = async () => {
    try {
      const response = await fetch(targetUrl, {
        method: 'GET',
        signal: AbortSignal.timeout(8000),
      });
      if (!response.ok) {
        logger.warn(`Keep-alive ping returned status ${response.status}`);
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      logger.warn(`Keep-alive ping failed: ${message}`);
    }
  };

  logger.log(
    `Keep-alive enabled for ${targetUrl} every ${Math.round(intervalMs / 60000)} minutes`,
  );

  const timer = setInterval(() => {
    void ping();
  }, intervalMs);

  // Do not block graceful process shutdown
  timer.unref();

  return () => {
    clearInterval(timer);
  };
}
