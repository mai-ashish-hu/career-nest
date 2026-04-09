import { getRedisClient, isRedisAvailable } from '../config/redis';
import { env } from '../config/env';

const PREFIX = env.REDIS_KEY_PREFIX;

export const cache = {
    async get<T>(key: string): Promise<T | null> {
        if (!isRedisAvailable()) return null;
        const client = getRedisClient();
        if (!client) return null;

        try {
            const raw = await client.get(`${PREFIX}${key}`);
            if (!raw) return null;
            return JSON.parse(raw) as T;
        } catch {
            return null;
        }
    },

    async set<T>(key: string, value: T, ttlSeconds: number): Promise<void> {
        if (!isRedisAvailable()) return;
        const client = getRedisClient();
        if (!client) return;

        try {
            await client.setex(`${PREFIX}${key}`, ttlSeconds, JSON.stringify(value));
        } catch {
            // Best-effort cache write.
        }
    },

    async del(key: string): Promise<void> {
        if (!isRedisAvailable()) return;
        const client = getRedisClient();
        if (!client) return;

        try {
            await client.del(`${PREFIX}${key}`);
        } catch {
            // Best-effort cache delete.
        }
    },

    async delPattern(pattern: string): Promise<void> {
        if (!isRedisAvailable()) return;
        const client = getRedisClient();
        if (!client) return;

        try {
            const fullPattern = `${PREFIX}${pattern}`;
            let cursor = '0';
            do {
                const [nextCursor, keys] = await client.scan(
                    cursor,
                    'MATCH',
                    fullPattern,
                    'COUNT',
                    100,
                );
                cursor = nextCursor;
                if (keys.length > 0) {
                    await client.del(...keys);
                }
            } while (cursor !== '0');
        } catch {
            // Best-effort pattern delete.
        }
    },
};

export const tenantCacheKey = (id: string) => `tenant:${id}`;
export const TENANT_CACHE_TTL = 600;

export const companyCacheKey = (id: string) => `company:${id}`;
export const COMPANY_CACHE_TTL = 300;

export const analyticsCacheKey = (tenantId: string) => `analytics:${tenantId}`;
export const ANALYTICS_CACHE_TTL = 900;

export const PLATFORM_STATS_KEY = 'admin:platform-stats';
export const PLATFORM_STATS_TTL = 300;
