import './instrument';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import pinoHttp from 'pino-http';
import * as Sentry from '@sentry/node';
import { v4 as uuidv4 } from 'uuid';
import { env } from './config/env';
import logger from './config/logger';
import { connectRedis, disconnectRedis, isRedisAvailable, getRedisClient } from './config/redis';
import { defaultRateLimiter, authenticatedRateLimiter, writeRateLimiter } from './middleware/rateLimit.middleware';
import { sentryRequestContextMiddleware, shouldHandleSentryError } from './sentry';
import { AppError } from './utils/errors';
import { sendError } from './utils/response';

// Routes
import authRoutes from './routes/auth.routes';
import tenantRoutes from './routes/tenant.routes';
import companyRoutes from './routes/company.routes';
import driveRoutes from './routes/drive.routes';
import applicationRoutes from './routes/application.routes';
import studentRoutes from './routes/student.routes';
import campusChatRoutes from './routes/campus-chat.routes';
import collegeCampusChatRoutes from './routes/college-campus-chat.routes';
import courseRoutes from './routes/course.routes';
import announcementRoutes from './routes/announcement.routes';
import analyticsRoutes from './routes/analytics.routes';
import adminRoutes from './routes/admin.routes';
import interviewRoutes from './routes/interview.routes';
import interviewPipelineRoutes from './routes/interview-pipeline.routes';
import interviewRoundRoutes from './routes/interview-round.routes';
import interviewFeedbackRoutes from './routes/interview-feedback.routes';
import interviewParticipantRoutes from './routes/interview-participant.routes';
import interviewGroupRoutes from './routes/interview-group.routes';
import interviewAvailabilityRoutes from './routes/interview-availability.routes';
import interviewSchedulingRoutes from './routes/interview-scheduling.routes';
import interviewAnalyticsRoutes from './routes/interview-analytics.routes';
import interviewerRoutes from './routes/interviewer.routes';
import interviewSignalRoutes from './routes/interview-signal.routes';
import storageProxyRoutes from './routes/storage-proxy.routes';
// Jobs
import { registerEmailJobs } from './jobs/emailJob';
import { registerAnalyticsJobs } from './jobs/analyticsJob';
import { registerCascadeDeleteJobs } from './jobs/cascadeDeleteJob';
import { registerInterviewReminderJobs, startInterviewReminderScheduler, stopInterviewReminderScheduler } from './jobs/interviewReminderJob';
import { registerInterviewSessionJobs, startInterviewSessionScheduler } from './jobs/interviewSessionJob';
import { registerInterviewSchedulingBatchJobs } from './jobs/interviewSchedulingBatchJob';
import { registerInterviewAnalyticsSnapshotJobs, startInterviewAnalyticsSnapshotScheduler } from './jobs/interviewAnalyticsSnapshotJob';
import { registerInterviewRetentionJobs, startInterviewRetentionScheduler } from './jobs/interviewRetentionJob';
import { registerInterviewNotificationJobs, startFeedbackDueScheduler, stopFeedbackDueScheduler } from './jobs/interviewNotificationJob';
import { registerInterviewOutcomeOverdueJobs, startOutcomeOverdueScheduler, stopOutcomeOverdueScheduler } from './jobs/interviewOutcomeOverdueJob';
import { registerCleanupJobs } from './jobs/cleanupJob';
import { jobQueue } from './jobs/queue';

const app = express();
const cleanupIntervalMs = Math.max(env.ORPHANED_FILE_CLEANUP_INTERVAL_MS, 60_000);
const allowedOrigins = new Set(
    env.APP_URLS
        .split(',')
        .map((origin) => origin.trim())
        .filter(Boolean)
);

function parseBearerToken(value: string | undefined): string {
    if (!value?.startsWith('Bearer ')) return '';
    return value.slice('Bearer '.length).trim();
}

function toCapturedProcessError(reason: unknown, fallbackMessage: string): Error {
    if (reason instanceof Error) {
        return reason;
    }

    if (typeof reason === 'string' && reason.trim() !== '') {
        return new Error(reason);
    }

    return new Error(fallbackMessage);
}

function captureProcessException(reason: unknown, source: 'uncaughtException' | 'unhandledRejection'): void {
    Sentry.withScope((scope) => {
        scope.setTag('process_event', source);
        scope.setContext('process', {
            nodeVersion: process.version,
            pid: process.pid,
            uptimeSeconds: Math.round(process.uptime()),
        });

        if (source === 'unhandledRejection') {
            scope.setLevel('error');
            Sentry.captureException(
                toCapturedProcessError(reason, 'Unhandled promise rejection'),
            );
            return;
        }

        scope.setLevel('fatal');
        Sentry.captureException(
            toCapturedProcessError(reason, 'Uncaught exception'),
        );
    });
}

async function flushSentry(timeoutMs = 2_000): Promise<void> {
    try {
        await Sentry.flush(timeoutMs);
    } catch (error) {
        logger.warn({ err: error }, 'Failed to flush Sentry events');
    }
}

async function closeSentry(timeoutMs = 5_000): Promise<void> {
    try {
        await Sentry.close(timeoutMs);
    } catch (error) {
        logger.warn({ err: error }, 'Failed to close Sentry client');
    }
}

function authorizeMonitoringRequest(req: express.Request): { ok: true } | { ok: false; reason: 'missing_token' | 'invalid_token' } {
    if (!env.MONITORING_TOKEN) {
        return env.NODE_ENV === 'production'
            ? { ok: false, reason: 'missing_token' }
            : { ok: true };
    }

    const token = req.header('x-monitoring-token') || parseBearerToken(req.header('authorization'));
    if (token === env.MONITORING_TOKEN) {
        return { ok: true };
    }

    return { ok: false, reason: 'invalid_token' };
}

async function getRedisSnapshot() {
    const redisOk = isRedisAvailable();
    let redisLatencyMs: number | null = null;

    if (redisOk) {
        const start = Date.now();
        try {
            await getRedisClient()?.ping();
            redisLatencyMs = Date.now() - start;
        } catch {
            redisLatencyMs = null;
        }
    }

    return {
        latencyMs: redisLatencyMs,
        status: redisOk ? 'up' : 'down',
    } as const;
}

// Trust proxy headers when running behind a reverse proxy (e.g., nginx, ALB)
app.set('trust proxy', 1);
app.disable('x-powered-by');

// ─── Global Middleware ───
app.use(helmet({
    contentSecurityPolicy: false,
    crossOriginEmbedderPolicy: false,
}));
app.use(cors({
    origin(origin, callback) {
        if (!origin || allowedOrigins.has(origin)) {
            callback(null, true);
            return;
        }
        callback(new Error(`CORS origin not allowed: ${origin}`));
    },
    credentials: true,
}));
app.use(express.json({ limit: '35mb' }));
app.use(express.urlencoded({ extended: true, limit: '35mb' }));

// Mitigate path-to-regexp ReDoS (GHSA-37ch-88jc-xwx2) by rejecting
// requests with abnormally long URLs before Express route matching.
app.use((req, res, next) => {
    if (req.url.length > 2048) {
        sendError(res, 414, { code: 'URI_TOO_LONG', message: 'Request URI is too long' });
        return;
    }
    next();
});

// Attach a unique request ID to every request and log with pino-http
app.use(pinoHttp({
    logger,
    genReqId: (req) => (req.headers['x-request-id'] as string) || uuidv4(),
    customLogLevel: (_req, res, err) => {
        if (err || res.statusCode >= 500) return 'error';
        if (res.statusCode >= 400) return 'warn';
        return 'info';
    },
    serializers: {
        req(req) {
            return {
                id: req.id,
                method: req.method,
                url: req.url,
                remoteAddress: req.remoteAddress,
            };
        },
        res(res) {
            return { statusCode: res.statusCode };
        },
    },
}));

app.use(sentryRequestContextMiddleware);

app.use(defaultRateLimiter);
app.use(authenticatedRateLimiter);
app.use(writeRateLimiter);

// ─── Health Check ───
app.get('/api/v1/health', async (_req, res) => {
    const redis = await getRedisSnapshot();
    const status = redis.status === 'up' ? 'healthy' : 'degraded';

    res.status(redis.status === 'up' ? 200 : 207).json({
        status,
        version: '1.0.0',
        timestamp: new Date().toISOString(),
        environment: env.NODE_ENV,
        dependencies: {
            redis,
        },
    });
});

app.get('/api/v1/ready', (_req, res) => {
    res.status(200).json({
        status: 'ready',
        timestamp: new Date().toISOString(),
        uptimeSeconds: Math.round(process.uptime()),
    });
});

app.get('/api/v1/metrics', async (req, res) => {
    const auth = authorizeMonitoringRequest(req);
    if (!auth.ok) {
        if (auth.reason === 'missing_token') {
            sendError(res, 503, {
                code: 'MONITORING_NOT_CONFIGURED',
                message: 'MONITORING_TOKEN must be configured before exposing metrics in production.',
            });
            return;
        }

        sendError(res, 401, {
            code: 'MONITORING_AUTH_REQUIRED',
            message: 'A valid monitoring token is required.',
        });
        return;
    }

    const redis = await getRedisSnapshot();
    const memory = process.memoryUsage();

    res.status(200).json({
        status: redis.status === 'up' ? 'healthy' : 'degraded',
        timestamp: new Date().toISOString(),
        process: {
            memory: {
                arrayBuffersBytes: memory.arrayBuffers,
                externalBytes: memory.external,
                heapTotalBytes: memory.heapTotal,
                heapUsedBytes: memory.heapUsed,
                rssBytes: memory.rss,
            },
            nodeVersion: process.version,
            pid: process.pid,
            uptimeSeconds: Math.round(process.uptime()),
        },
        dependencies: {
            redis,
        },
        maintenance: {
            orphanedFileCleanup: {
                enabled: env.ORPHANED_FILE_CLEANUP_ENABLED,
                graceHours: env.ORPHANED_FILE_GRACE_HOURS,
                intervalMs: cleanupIntervalMs,
            },
        },
    });
});

app.get('/debug-sentry', (req, _res) => {
    const auth = authorizeMonitoringRequest(req);
    if (!auth.ok) {
        if (auth.reason === 'missing_token') {
            throw new AppError(
                503,
                'MONITORING_NOT_CONFIGURED',
                'MONITORING_TOKEN must be configured before using /debug-sentry in production.',
            );
        }

        throw new AppError(
            401,
            'MONITORING_AUTH_REQUIRED',
            'A valid monitoring token is required.',
        );
    }

    throw new Error('Sentry backend test error');
});

// ─── API Routes ───
app.use('/api/v1/auth', authRoutes);
app.use('/api/v1/tenants', tenantRoutes);
app.use('/api/v1/companies', companyRoutes);
app.use('/api/v1/drives', driveRoutes);
app.use('/api/v1/applications', applicationRoutes);
app.use('/api/v1/students', studentRoutes);
app.use('/api/v1/campus-chat', campusChatRoutes);
app.use('/api/v1/college-campus-chat', collegeCampusChatRoutes);
app.use('/api/v1/courses', courseRoutes);
app.use('/api/v1/announcements', announcementRoutes);
app.use('/api/v1/analytics', analyticsRoutes);
app.use('/api/v1/admin', adminRoutes);
app.use('/api/v1/interviews', interviewRoutes);
app.use('/api/v1/interview-pipelines', interviewPipelineRoutes);
app.use('/api/v1/interview-rounds', interviewRoundRoutes);
app.use('/api/v1/interview-feedback', interviewFeedbackRoutes);
app.use('/api/v1/interview-participants', interviewParticipantRoutes);
app.use('/api/v1/interview-groups', interviewGroupRoutes);
app.use('/api/v1/interview-availability', interviewAvailabilityRoutes);
app.use('/api/v1/interview-scheduling', interviewSchedulingRoutes);
app.use('/api/v1/interview-analytics', interviewAnalyticsRoutes);
app.use('/api/v1/interviewer', interviewerRoutes);
app.use('/api/v1/interview-signal', interviewSignalRoutes);
app.use('/api/v1/storage', storageProxyRoutes);

Sentry.setupExpressErrorHandler(app, {
    shouldHandleError: shouldHandleSentryError,
});

// ─── 404 Handler ───
app.use((_req, res) => {
    sendError(res, 404, {
        code: 'NOT_FOUND',
        message: 'The requested endpoint does not exist',
    });
});

// ─── Global Error Handler ───
app.use((err: Error, req: express.Request, res: express.Response, _next: express.NextFunction) => {
    const log = (req as typeof req & { log?: typeof logger }).log ?? logger;

    if (err instanceof AppError) {
        log.warn({ err, code: err.code }, err.message);
        sendError(res, err.statusCode, {
            code: err.code,
            message: err.message,
            details: err.details,
        });
        return;
    }

    log.error({ err }, 'Unhandled error');
    sendError(res, 500, {
        code: 'INTERNAL_ERROR',
        message: env.NODE_ENV === 'production' ? 'An unexpected error occurred' : err.message,
    });
});

function registerBackgroundJobs() {
    registerEmailJobs();
    registerAnalyticsJobs();
    registerCascadeDeleteJobs();
    registerInterviewReminderJobs();
    registerInterviewNotificationJobs();
    registerInterviewOutcomeOverdueJobs();
    registerInterviewSessionJobs();
    registerInterviewSchedulingBatchJobs();
    registerInterviewAnalyticsSnapshotJobs();
    registerInterviewRetentionJobs();
    registerCleanupJobs();
}

function startPeriodicJobScheduler() {
    if (!env.ORPHANED_FILE_CLEANUP_ENABLED) {
        logger.info('Periodic orphaned file cleanup scheduler is disabled');
        return;
    }

    setInterval(() => {
        jobQueue.add('cleanup-orphaned-files', {}).catch((err) => {
            logger.error({ err }, 'Failed to queue cleanup-orphaned-files job');
        });
    }, cleanupIntervalMs);
}

if (env.NODE_ENV === 'test') {
    registerBackgroundJobs();
}

// ─── Start Server ───
if (env.NODE_ENV !== 'test') {
    (async () => {
        // Connect Redis before registering jobs so BullMQ workers are created
        // when Redis is available instead of falling back to in-memory handlers.
        await connectRedis();
        registerBackgroundJobs();
        startInterviewReminderScheduler();
        startFeedbackDueScheduler();
        startOutcomeOverdueScheduler();
        startInterviewSessionScheduler();
        if (env.INTERVIEW_ANALYTICS_ENABLED) {
            startInterviewAnalyticsSnapshotScheduler();
        }
        startInterviewRetentionScheduler();
        startPeriodicJobScheduler();

        const server = app.listen(env.PORT, () => {
            logger.info(
                { port: env.PORT, env: env.NODE_ENV },
                'CareerNest API server started'
            );
        });

        // ─── Graceful Shutdown ───
        let isShuttingDown = false;
        const shutdown = async (signal: string) => {
            if (isShuttingDown) return;
            isShuttingDown = true;

            logger.info({ signal }, 'Shutdown signal received');

            // Force exit if shutdown takes too long
            const forceTimer = setTimeout(() => {
                logger.error('Forced shutdown after timeout');
                process.exit(1);
            }, 15_000);
            forceTimer.unref();

            try {
                await new Promise<void>((resolve) => server.close(() => resolve()));
                stopInterviewReminderScheduler();
                stopFeedbackDueScheduler();
                stopOutcomeOverdueScheduler();
                await jobQueue.close();
                await disconnectRedis();
                await closeSentry();
                logger.info('Server shut down gracefully');
            } catch (err) {
                logger.error({ err }, 'Error during shutdown');
            }
            process.exit(0);
        };

        process.on('SIGTERM', () => shutdown('SIGTERM'));
        process.on('SIGINT', () => shutdown('SIGINT'));

        process.on('unhandledRejection', (reason) => {
            captureProcessException(reason, 'unhandledRejection');
            void flushSentry();
            logger.error({ reason }, 'Unhandled Promise Rejection');
        });
        process.on('uncaughtException', (error) => {
            captureProcessException(error, 'uncaughtException');
            logger.error({ error }, 'Uncaught Exception — shutting down');
            shutdown('uncaughtException');
        });
    })();
}

export default app;
