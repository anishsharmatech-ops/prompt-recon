function intFromEnv(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw.trim() === '') return fallback;
  const value = Number.parseInt(raw, 10);
  if (Number.isNaN(value)) throw new Error(`${name} must be an integer, got "${raw}"`);
  return value;
}

/** Parses API_KEYS, a comma-separated list of `key:userId` pairs. */
function apiKeysFromEnv(raw: string | undefined): ReadonlyMap<string, string> {
  const keys = new Map<string, string>();
  for (const pair of (raw ?? '').split(',')) {
    const [key, userId] = pair.split(':').map((part) => part.trim());
    if (key && userId) keys.set(key, userId);
  }
  return keys;
}

export const config = {
  port: intFromEnv('PORT', 3000),
  apiKeys: apiKeysFromEnv(process.env.API_KEYS),
  trustProxy: process.env.TRUST_PROXY === 'true',
  requestIdHeader: process.env.REQUEST_ID_HEADER ?? 'x-request-id',
};

export type Config = typeof config;
