import type { NextFunction, Request, Response } from 'express';
import * as Sentry from '@sentry/node';
import type { SentryScopedUser } from '@careernest/shared';
import { AppError } from './utils/errors';

function setAuthContext(user?: SentryScopedUser | null): void {
    Sentry.setUser(user?.id ? { id: user.id } : null);
    Sentry.setTag('role', user?.role || 'anonymous');
    Sentry.setTag('tenantId', user?.tenantId || 'none');
    Sentry.setTag('companyId', user?.companyId || 'none');
    Sentry.setContext('auth', {
        companyId: user?.companyId || 'none',
        department: user?.department || 'none',
        role: user?.role || 'anonymous',
        tenantId: user?.tenantId || 'none',
        userId: user?.id || 'anonymous',
    });
}

export function sentryRequestContextMiddleware(req: Request, _res: Response, next: NextFunction): void {
    const portalHeader = typeof req.headers['x-portal-id'] === 'string'
        ? req.headers['x-portal-id']
        : 'server';
    const requestId = typeof (req as Request & { id?: string }).id === 'string'
        ? (req as Request & { id?: string }).id
        : '';

    Sentry.setTag('portal', portalHeader || 'server');

    if (requestId) {
        Sentry.setTag('requestId', requestId);
    }

    Sentry.setContext('request_meta', {
        method: req.method,
        path: req.originalUrl,
    });

    next();
}

export function setSentryUserContext(user?: Request['user']): void {
    setAuthContext(user
        ? {
            companyId: user.companyId || null,
            department: user.department || null,
            id: user.$id,
            role: user.role,
            tenantId: user.tenantId || null,
        }
        : null);
}

export function setSentryTenantContext(tenantId?: string | null): void {
    Sentry.setTag('tenantId', tenantId || 'none');
}

export function shouldHandleSentryError(error: unknown): boolean {
    if (error instanceof AppError) {
        return error.statusCode >= 500;
    }

    if (typeof error === 'object' && error !== null) {
        const errorWithStatus = error as {
            status?: number;
            statusCode?: number;
            status_code?: number;
        };
        const status = errorWithStatus.status
            || errorWithStatus.statusCode
            || errorWithStatus.status_code
            || 500;

        return status >= 500;
    }

    return true;
}
