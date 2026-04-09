import { getRedisClient, isRedisAvailable } from '../config/redis';
import { env } from '../config/env';

const PREFIX = `${env.REDIS_KEY_PREFIX}blocklist:`;
const memoryBlocklist = new Map<string, number>();

function isMemRevoked(jti: string): boolean {
    const expiresAt = memoryBlocklist.get(jti);
    if (!expiresAt) return false;
    if (Date.now() >= expiresAt) {
        memoryBlocklist.delete(jti);
        return false;
    }
    return true;
}

export const tokenBlocklist = {
    async revoke(jti: string, ttlSeconds: number): Promise<boolean> {
        if (ttlSeconds > 0) {
            memoryBlocklist.set(jti, Date.now() + (ttlSeconds * 1000));
        }

        if (!isRedisAvailable()) return true;
        const client = getRedisClient();
        if (!client) return true;

        try {
            await client.setex(`${PREFIX}${jti}`, ttlSeconds, '1');
            return true;
        } catch {
            return true;
        }
    },

    async isRevoked(jti: string): Promise<boolean> {
        if (isMemRevoked(jti)) return true;
        if (!isRedisAvailable()) return false;
        const client = getRedisClient();
        if (!client) return false;

        try {
            const result = await client.exists(`${PREFIX}${jti}`);
            return result === 1;
        } catch {
            return false;
        }
    },
};
