import * as Sentry from '@sentry/remix';
import {
    firstNonEmptyValue,
    normalizeSentryEnvironment,
    sanitizeSentryPayload,
    type SentryPortal,
    type SentryScopedUser,
} from '@careernest/shared';

export interface SentryBrowserRuntimeEnv {
    SENTRY_DSN: string;
    NODE_ENV: string;
    SENTRY_RELEASE: string;
}

export type BrowserTracingOptions = Parameters<typeof Sentry.browserTracingIntegration>[0];

export interface RemixSentryHelpers {
    applyUserContext(user?: SentryScopedUser | null): void;
    getPublicEnv(): SentryBrowserRuntimeEnv;
    initClient(browserTracingOptions: BrowserTracingOptions): void;
    initServer(): void;
}

const PRODUCTION_TRACES_SAMPLE_RATE = 0.2;
const NON_PRODUCTION_TRACES_SAMPLE_RATE = 1.0;

function resolveSentryRelease(explicitRelease?: string | null): string {
    return firstNonEmptyValue(
        explicitRelease,
        process.env.VERCEL_GIT_COMMIT_SHA,
        process.env.DO_GIT_COMMIT_SHA,
        process.env.SOURCE_VERSION,
        process.env.GITHUB_SHA,
        process.env.COMMIT_SHA,
        process.env.npm_package_version,
    ) || 'development';
}

function createRuntimeEnv(input?: Partial<SentryBrowserRuntimeEnv>): SentryBrowserRuntimeEnv {
    return {
        SENTRY_DSN: input?.SENTRY_DSN || '',
        NODE_ENV: normalizeSentryEnvironment(input?.NODE_ENV),
        SENTRY_RELEASE: firstNonEmptyValue(input?.SENTRY_RELEASE) || 'development',
    };
}

function createCommonOptions(portal: SentryPortal, runtimeEnv: SentryBrowserRuntimeEnv) {
    const isProduction = runtimeEnv.NODE_ENV === 'production';

    return {
        beforeSend(event: Sentry.ErrorEvent): Sentry.ErrorEvent | null {
            return sanitizeSentryPayload(event);
        },
        dsn: runtimeEnv.SENTRY_DSN,
        enabled: Boolean(runtimeEnv.SENTRY_DSN),
        environment: runtimeEnv.NODE_ENV,
        release: runtimeEnv.SENTRY_RELEASE,
        sendDefaultPii: false,
        tracesSampleRate: isProduction
            ? PRODUCTION_TRACES_SAMPLE_RATE
            : NON_PRODUCTION_TRACES_SAMPLE_RATE,
        initialScope: {
            tags: {
                portal,
            },
        },
    };
}

function getBrowserRuntimeEnv(): SentryBrowserRuntimeEnv {
    if (typeof window === 'undefined') {
        return createRuntimeEnv();
    }

    const browserWindow = window as Window & { ENV?: Partial<SentryBrowserRuntimeEnv> };
    return createRuntimeEnv(browserWindow.ENV);
}

function setScopeContext(portal: SentryPortal, user?: SentryScopedUser | null): void {
    Sentry.setUser(user?.id ? { id: user.id } : null);
    Sentry.setTag('portal', portal);
    Sentry.setTag('role', user?.role || 'anonymous');
    Sentry.setTag('tenantId', user?.tenantId || 'none');
    Sentry.setTag('companyId', user?.companyId || 'none');
    Sentry.setContext('auth', {
        companyId: user?.companyId || 'none',
        department: user?.department || 'none',
        portal,
        role: user?.role || 'anonymous',
        tenantId: user?.tenantId || 'none',
        userId: user?.id || 'anonymous',
    });
}

export function toSentryScopedUser(
    user?: Partial<SentryScopedUser & { id?: string | null }> | null,
): SentryScopedUser | null {
    if (!user?.id) {
        return null;
    }

    return {
        companyId: user.companyId || null,
        department: user.department || null,
        id: user.id,
        role: user.role || null,
        tenantId: user.tenantId || null,
    };
}

export function serializeSentryBrowserRuntimeEnv(runtimeEnv: SentryBrowserRuntimeEnv): string {
    return JSON.stringify(runtimeEnv).replace(/</g, '\\u003c');
}

export function createRemixSentryHelpers(portal: Exclude<SentryPortal, 'server'>): RemixSentryHelpers {
    const publicEnv = createRuntimeEnv({
        NODE_ENV: process.env.NODE_ENV,
        SENTRY_DSN: process.env.SENTRY_DSN,
        SENTRY_RELEASE: resolveSentryRelease(process.env.SENTRY_RELEASE),
    });

    return {
        applyUserContext(user?: SentryScopedUser | null) {
            setScopeContext(portal, user);
        },

        getPublicEnv(): SentryBrowserRuntimeEnv {
            return publicEnv;
        },

        initClient(browserTracingOptions: BrowserTracingOptions): void {
            if (Sentry.getClient()) {
                return;
            }

            const runtimeEnv = getBrowserRuntimeEnv();
            const commonOptions = createCommonOptions(portal, runtimeEnv);

            Sentry.init({
                ...commonOptions,
                integrations: [Sentry.browserTracingIntegration(browserTracingOptions)],
            });
        },

        initServer(): void {
            if (Sentry.getClient()) {
                return;
            }

            const commonOptions = createCommonOptions(portal, publicEnv);
            Sentry.init(commonOptions);
        },
    };
}
