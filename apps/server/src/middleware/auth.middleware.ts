import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { env } from '../config/env';
import { AuthenticationError } from '../utils/errors';
import { tokenBlocklist } from '../utils/token-blocklist';
import { extractPortalSessionToken } from '../utils/portal-session';
import { setSentryUserContext } from '../sentry';
import type { Role } from '@careernest/shared';

interface JWTPayload {
    jti?: string;
    userId: string;
    email: string;
    name: string;
    role: Role;
    tenantId?: string | null;
    companyId?: string | null;
    department?: string | null;
    exp?: number;
}

/**
 * Auth middleware: Verifies the JWT from Authorization header and attaches user info.
 * Also checks the token blocklist (Redis) to reject revoked tokens.
 */
export async function authMiddleware(req: Request, _res: Response, next: NextFunction): Promise<void> {
    try {
        const authHeader = req.headers.authorization;
        const bearerToken = authHeader?.startsWith('Bearer ')
            ? authHeader.slice('Bearer '.length).trim()
            : '';
        // Pass X-Portal-Id header to extractPortalSessionToken so only the
        // correct portal's cookie is used — prevents privilege confusion when
        // multiple portal cookies exist in the browser.
        const portalHint = typeof req.headers['x-portal-id'] === 'string'
            ? req.headers['x-portal-id']
            : undefined;
        const sessionToken = bearerToken
            ? null
            : await extractPortalSessionToken(req.headers.cookie, portalHint);
        const token = bearerToken || sessionToken || '';
        if (!token) {
            throw new AuthenticationError('No token provided');
        }

        // Verify JWT signature and decode
        const decoded = jwt.verify(token, env.JWT_SECRET) as JWTPayload;

        // Check revocation list (gracefully skipped when Redis is unavailable)
        if (decoded.jti && await tokenBlocklist.isRevoked(decoded.jti)) {
            throw new AuthenticationError('Token has been revoked');
        }

        req.user = {
            $id: decoded.userId,
            email: decoded.email,
            name: decoded.name,
            role: decoded.role,
            tenantId: decoded.tenantId,
            companyId: decoded.companyId,
            department: decoded.department ?? undefined,
        };

        setSentryUserContext(req.user);

        // Attach raw token metadata for logout revocation
        (req as Request & { tokenMeta?: { jti?: string; exp?: number } }).tokenMeta = {
            jti: decoded.jti,
            exp: decoded.exp,
        };

        next();
    } catch (error) {
        if (error instanceof AuthenticationError) {
            next(error);
        } else {
            next(new AuthenticationError('Invalid or expired token'));
        }
    }
}

/**
 * Optional auth middleware: Doesn't throw if no token, just tries to attach user.
 */
export async function optionalAuthMiddleware(req: Request, _res: Response, next: NextFunction): Promise<void> {
    try {
        const authHeader = req.headers.authorization;
        if (!authHeader?.startsWith('Bearer ') && !req.headers.cookie) {
            return next();
        }
        await authMiddleware(req, _res, next);
    } catch {
        next();
    }
}
