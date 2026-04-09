import * as Sentry from '@sentry/node';
import {
    firstNonEmptyValue,
    normalizeSentryEnvironment,
    sanitizeSentryPayload,
} from '@careernest/shared';
import { env } from './config/env';

const tracesSampleRate = normalizeSentryEnvironment(env.NODE_ENV) === 'production' ? 0.2 : 1.0;
const release = firstNonEmptyValue(
    env.SENTRY_RELEASE,
    process.env.DO_GIT_COMMIT_SHA,
    process.env.SOURCE_VERSION,
    process.env.GITHUB_SHA,
    process.env.COMMIT_SHA,
    process.env.npm_package_version,
) || 'development';

Sentry.init({
    beforeSend(event) {
        return sanitizeSentryPayload(event);
    },
    dsn: env.SENTRY_DSN,
    enabled: Boolean(env.SENTRY_DSN),
    environment: normalizeSentryEnvironment(env.NODE_ENV),
    initialScope: {
        tags: {
            portal: 'server',
            service: 'api',
        },
    },
    integrations: [
        Sentry.httpIntegration(),
        Sentry.expressIntegration(),
    ],
    release,
    sendDefaultPii: false,
    tracesSampleRate,
});
