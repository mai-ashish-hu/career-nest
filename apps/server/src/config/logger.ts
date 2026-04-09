import pino from 'pino';
import { env } from './env';

const pretty =
    env.NODE_ENV !== 'production'
    && process.stdout.isTTY
        ? {
            target: 'pino-pretty',
            options: {
                colorize: true,
                translateTime: 'SYS:standard',
                ignore: 'pid,hostname',
            },
        }
        : undefined;

const logger = pino({
    base: {
        service: 'careernest-api',
    },
    level: process.env.LOG_LEVEL || (env.NODE_ENV === 'production' ? 'info' : 'debug'),
    timestamp: pino.stdTimeFunctions.isoTime,
    ...(pretty ? { transport: pretty } : {}),
    redact: {
        paths: [
            'req.headers.authorization',
            'req.headers.cookie',
            'headers.authorization',
            'headers.cookie',
        ],
        censor: '[Redacted]',
    },
});

export default logger;
