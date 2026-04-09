import Redis from 'ioredis';
import { env } from './env';
import logger from './logger';

/**
 * Redis client singleton for caching and job queue backing.
 * Gracefully degrades — the app continues to work if Redis is unavailable,
 * with caching and job queue features disabled.
 */

let redis: Redis | null = null;
let redisAvailable = false;

function createRedisClient(): Redis {
    const client = new Redis(env.REDIS_URL, {
        maxRetriesPerRequest: null, // Required by BullMQ
        enableReadyCheck: true,
        retryStrategy(times) {
            if (times > 10) {
                logger.error('Redis max retries reached, giving up reconnection');
                return null;
            }
            return Math.min(times * 200, 5000);
        },
        lazyConnect: true,
    });

    client.on('connect', () => {
        redisAvailable = true;
        logger.info('Redis connected successfully');
    });

    client.on('ready', () => {
        redisAvailable = true;
    });

    client.on('error', (err) => {
        redisAvailable = false;
        logger.error({ err }, 'Redis connection error');
    });

    client.on('close', () => {
        redisAvailable = false;
    });

    return client;
}

export function getRedisClient(): Redis | null {
    if (!env.REDIS_URL) return null;

    if (!redis) {
        redis = createRedisClient();
    }
    return redis;
}

export async function connectRedis(): Promise<void> {
    const client = getRedisClient();
    if (!client) {
        logger.warn('No REDIS_URL configured, running without Redis');
        return;
    }

    try {
        await client.connect();
    } catch (err) {
        logger.error(
            { err },
            'Failed to connect to Redis; the app will continue without Redis',
        );
    }
}

export async function disconnectRedis(): Promise<void> {
    if (redis) {
        try {
            await redis.quit();
        } catch {
            redis.disconnect();
        }
        redis = null;
        redisAvailable = false;
    }
}

export function isRedisAvailable(): boolean {
    return redisAvailable;
}

export function createRedisConnection(): Redis | null {
    if (!env.REDIS_URL) return null;
    return new Redis(env.REDIS_URL, {
        maxRetriesPerRequest: null,
        enableReadyCheck: true,
    });
}
