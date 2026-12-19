const LEGACY_SSL_MODES = new Set(["prefer", "require", "verify-ca"]);

/** Keep pg-connection-string's current secure semantics explicit and warning-free. */
export function normalizePostgresUrl(databaseUrl: string | undefined) {
  if (!databaseUrl) return databaseUrl;

  try {
    const url = new URL(databaseUrl);
    const sslMode = url.searchParams.get("sslmode")?.toLowerCase();
    if (sslMode && LEGACY_SSL_MODES.has(sslMode)) {
      url.searchParams.set("sslmode", "verify-full");
    }
    return url.toString();
  } catch {
    return databaseUrl;
  }
}
