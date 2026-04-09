import { Request, Response, NextFunction } from 'express';
import { Query } from 'node-appwrite';
import { databases } from '../config/appwrite';
import { env } from '../config/env';
import logger from '../config/logger';
import { setSentryTenantContext } from '../sentry';
import { AuthenticationError } from '../utils/errors';
import { cache, tenantCacheKey, TENANT_CACHE_TTL } from '../utils/cache';

/**
 * In-memory cache for tenantId resolution — serves as L1 in front of Redis.
 * Key: userId, Value: { tenantId, expiresAt }
 */
const memCache = new Map<string, { tenantId: string; expiresAt: number }>();
const MEM_TTL_MS = 5 * 60 * 1000; // 5 min in-memory, 10 min in Redis

function getMemCached(userId: string): string | null {
    const entry = memCache.get(userId);
    if (!entry) return null;
    if (Date.now() > entry.expiresAt) {
        memCache.delete(userId);
        return null;
    }
    return entry.tenantId;
}

function setMemCached(userId: string, tenantId: string): void {
    memCache.set(userId, { tenantId, expiresAt: Date.now() + MEM_TTL_MS });
}

async function getCachedTenantId(userId: string): Promise<string | null> {
    // L1: in-memory
    const mem = getMemCached(userId);
    if (mem) return mem;

    // L2: Redis
    const redisVal = await cache.get<string>(tenantCacheKey(userId));
    if (redisVal) {
        setMemCached(userId, redisVal);
        return redisVal;
    }

    return null;
}

async function setCachedTenantId(userId: string, tenantId: string): Promise<void> {
    setMemCached(userId, tenantId);
    await cache.set(tenantCacheKey(userId), tenantId, TENANT_CACHE_TTL);
}

/** Evict a cache entry (used when tenant data changes). */
export async function evictTenantCache(userId: string): Promise<void> {
    memCache.delete(userId);
    await cache.del(tenantCacheKey(userId));
}

/**
 * Extract tenantId from a colleges relationship field.
 * Handles: array of objects [{$id}], array of strings, single object, or string.
 */
function extractTenantId(colleges: unknown): string | null {
    if (!colleges) return null;
    if (Array.isArray(colleges) && colleges.length > 0) {
        const first = colleges[0];
        return typeof first === 'string' ? first : (first?.$id ?? null);
    }
    if (typeof colleges === 'object' && colleges !== null) {
        return (colleges as any).$id ?? null;
    }
    if (typeof colleges === 'string') return colleges;
    return null;
}

/**
 * Resolve tenantId from the database when missing from JWT.
 * Tries document ID lookup first, then email-based lookup.
 */
async function resolveTenantFromDB(userId: string, email: string, role: string): Promise<string | null> {
    try {
        if (role === 'student') {
            // Try document ID lookup first
            try {
                const studentDoc = await databases.getDocument(
                    env.APPWRITE_DATABASE_ID,
                    env.COLLECTION_STUDENTS,
                    userId
                );
                const tid = extractTenantId(studentDoc.colleges) ?? (studentDoc.tenantId as string) ?? null;
                if (tid) return tid;
            } catch { /* not found by ID */ }

            // Fallback: email lookup
            try {
                const docs = await databases.listDocuments(
                    env.APPWRITE_DATABASE_ID,
                    env.COLLECTION_STUDENTS,
                    [Query.equal('email', email), Query.limit(1)]
                );
                if (docs.total > 0) {
                    const doc = docs.documents[0];
                    return extractTenantId(doc.colleges) ?? (doc.tenantId as string) ?? null;
                }
            } catch { /* attribute might not exist */ }
        } else if (role === 'company') {
            try {
                const docs = await databases.listDocuments(
                    env.APPWRITE_DATABASE_ID,
                    env.COLLECTION_COMPANIES,
                    [Query.equal('contactEmail', email), Query.limit(1)]
                );
                if (docs.total > 0) {
                    return extractTenantId(docs.documents[0].colleges);
                }
            } catch { /* ignore */ }
        } else {
            // TPO / TPO Assistant / Admin
            try {
                const docs = await databases.listDocuments(
                    env.APPWRITE_DATABASE_ID,
                    env.COLLECTION_ADMINS,
                    [Query.equal('email', email), Query.limit(1)]
                );
                if (docs.total > 0) {
                    const userDoc = docs.documents[0];
                    return extractTenantId(userDoc.colleges) ?? (userDoc.tenantId as string) ?? null;
                }
            } catch { /* ignore */ }
        }
    } catch (err) {
        logger.error({ err, role, userId }, 'Failed to resolve tenantId from DB');
    }
    return null;
}

/**
 * Validate that a tenantId corresponds to an existing tenant document.
 * Returns the canonical document $id.
 */
async function validateTenantExists(tenantId: string): Promise<string | null> {
    const trimmed = tenantId.trim();
    if (!trimmed) return null;

    try {
        const tenant = await databases.getDocument(
            env.APPWRITE_DATABASE_ID,
            env.COLLECTION_TENANTS,
            trimmed
        );
        return (tenant as any).$id || trimmed;
    } catch {
        // Not a document ID — try collegeId lookup
    }

    try {
        const byCollegeId = await databases.listDocuments(
            env.APPWRITE_DATABASE_ID,
            env.COLLECTION_TENANTS,
            [Query.equal('collegeId', trimmed), Query.limit(1)]
        );
        if (byCollegeId.total > 0) {
            return (byCollegeId.documents[0] as any).$id || null;
        }
    } catch { /* ignore */ }

    try {
        const byTag = await databases.listDocuments(
            env.APPWRITE_DATABASE_ID,
            env.COLLECTION_TENANTS,
            [Query.equal('tag', trimmed.toLowerCase()), Query.limit(1)]
        );
        if (byTag.total > 0) {
            return (byTag.documents[0] as any).$id || null;
        }
    } catch { /* ignore */ }

    return null;
}

/**
 * Tenant middleware: resolves tenantId from the authenticated user's token
 * and attaches it to req.tenantId for downstream use.
 *
 * Resolution order:
 * 1. Super admin: optional targetTenantId query param, otherwise global access
 * 2. Cache hit: use cached tenantId for this user
 * 3. JWT tenantId: validate and canonicalize
 * 4. DB fallback: resolve from user's collection record
 */
export async function tenantMiddleware(req: Request, _res: Response, next: NextFunction): Promise<void> {
    try {
        if (!req.user) {
            throw new AuthenticationError('Authentication required before tenant resolution');
        }

        // Super admin can target a specific tenant via query param
        if (req.user.role === 'super_admin') {
            if (req.query.targetTenantId) {
                req.tenantId = req.query.targetTenantId as string;
            } else {
                req.tenantId = undefined; // global access
            }
            setSentryTenantContext(req.tenantId);
            return next();
        }

        // Check cache first (L1 memory → L2 Redis)
        const cached = await getCachedTenantId(req.user.$id);
        if (cached) {
            req.tenantId = cached;
            setSentryTenantContext(req.tenantId);
            return next();
        }

        // Try JWT tenantId, then DB fallback
        let tenantId = req.user.tenantId ?? null;

        if (!tenantId) {
            tenantId = await resolveTenantFromDB(req.user.$id, req.user.email, req.user.role);
        }

        // Validate and canonicalize the tenantId
        if (tenantId) {
            const canonical = await validateTenantExists(tenantId);
            if (canonical) {
                tenantId = canonical;
            }
        }

        if (!tenantId) {
            // Company-role users are validated at the controller level (companyId in JWT).
            // Don't block them if tenant resolution fails — the controller skips tenant checks for company users.
            if (req.user.role === 'company') {
                req.tenantId = undefined;
                setSentryTenantContext(req.tenantId);
                return next();
            }
            throw new AuthenticationError('Tenant context could not be resolved for this user');
        }

        req.tenantId = tenantId;
        setSentryTenantContext(req.tenantId);
        await setCachedTenantId(req.user.$id, tenantId);

        next();
    } catch (error) {
        next(error);
    }
}
