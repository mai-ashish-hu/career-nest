/**
 * Error Handler Middleware
 * 
 * Centralized error handling for Express routes.
 */

import { AppError, ValidationError } from './errors';
import logger from '../config/logger';

/**
 * Central error handling middleware.
 * Catches all errors and sends appropriate HTTP responses.
 */
export function errorHandler(err: any, req: any, res: any, next: any) {
    // Default to 500 if no status code
    let statusCode = 500;
    let code = 'INTERNAL_SERVER_ERROR';
    let message = 'An unexpected error occurred';
    let details: unknown[] = [];

    // Handle AppError instances
    if (err instanceof AppError) {
        statusCode = err.statusCode;
        code = err.code;
        message = err.message;
        details = err.details;
    } else if (err instanceof Error) {
        // Log unexpected errors
        logger.error({
            message: err.message,
            stack: err.stack,
            path: req.path,
            method: req.method,
        }, 'Unhandled error');
        message = err.message;
    }

    // Don't expose internal errors to client
    if (statusCode === 500 && !(err instanceof AppError)) {
        message = 'An unexpected error occurred';
    }

    // Send error response
    res.status(statusCode).json({
        success: false,
        error: {
            code,
            message,
            details: details.length > 0 ? details : undefined,
        },
        timestamp: new Date().toISOString(),
        path: req.path,
    });
}

/**
 * Not found handler for undefined routes.
 */
export function notFoundHandler(req: any, res: any) {
    res.status(404).json({
        success: false,
        error: {
            code: 'NOT_FOUND',
            message: `Route ${req.method} ${req.path} not found`,
        },
        timestamp: new Date().toISOString(),
    });
}

/**
 * Validate that required query parameters are present.
 */
export function requireQueryParams(...params: string[]) {
    return (req: any, res: any, next: any) => {
        const missing = params.filter(p => !req.query[p]);
        if (missing.length > 0) {
            return res.status(400).json({
                success: false,
                error: {
                    code: 'MISSING_QUERY_PARAMS',
                    message: `Missing required query parameters: ${missing.join(', ')}`,
                },
            });
        }
        next();
    };
}

/**
 * Validate that required body fields are present.
 */
export function requireBodyFields(...fields: string[]) {
    return (req: any, res: any, next: any) => {
        const missing = fields.filter(f => {
            const keys = f.split('.');
            let value: any = req.body;
            for (const key of keys) {
                value = value?.[key];
            }
            return !value;
        });

        if (missing.length > 0) {
            return res.status(400).json({
                success: false,
                error: {
                    code: 'MISSING_FIELDS',
                    message: `Missing required fields: ${missing.join(', ')}`,
                },
            });
        }
        next();
    };
}

/**
 * Validate authorization: user must have specific role.
 */
export function requireRole(...roles: string[]) {
    return (req: any, res: any, next: any) => {
        const userRole = req.user?.role;
        if (!userRole || !roles.includes(userRole)) {
            return res.status(403).json({
                success: false,
                error: {
                    code: 'INSUFFICIENT_PERMISSIONS',
                    message: `This action requires one of these roles: ${roles.join(', ')}`,
                },
            });
        }
        next();
    };
}

/**
 * Validate authorization: user must have specific permission.
 */
export function requirePermission(permission: string) {
    return (req: any, res: any, next: any) => {
        const permissions = req.user?.permissions || [];
        if (!permissions.includes(permission)) {
            return res.status(403).json({
                success: false,
                error: {
                    code: 'PERMISSION_DENIED',
                    message: `Permission denied: ${permission} is required`,
                },
            });
        }
        next();
    };
}

/**
 * Validate authorization: user must be the resource owner or have admin role.
 */
export function requireOwnerOrAdmin(userIdField: string = 'userId') {
    return (req: any, res: any, next: any) => {
        const resourceUserId = req.body?.[userIdField] || req.params?.[userIdField] || req.query?.[userIdField];
        const currentUserId = req.user?.id;
        const isAdmin = req.user?.role === 'super_admin';

        if (!isAdmin && resourceUserId !== currentUserId) {
            return res.status(403).json({
                success: false,
                error: {
                    code: 'OWNERSHIP_REQUIRED',
                    message: 'You can only access your own resources',
                },
            });
        }
        next();
    };
}
