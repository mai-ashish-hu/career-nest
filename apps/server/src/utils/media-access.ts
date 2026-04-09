import jwt from 'jsonwebtoken';
import { env } from '../config/env';
import { ForbiddenError } from './errors';

type MediaScope = 'course_video' | 'storage_proxy';

export interface MediaAccessClaims {
    scope: MediaScope;
    tenantId: string;
    fileId: string;
    bucketId?: string;
    iat?: number;
    exp?: number;
}

const STORAGE_PROXY_PATH_REGEX = /^\/api\/v1\/storage\/([^/\s]+)\/([^/\s]+)\/?$/;

function signMediaAccessToken(
    claims: Omit<MediaAccessClaims, 'iat' | 'exp'>,
    expiresInSeconds: number,
): string {
    return jwt.sign(claims, env.JWT_SECRET, { expiresIn: expiresInSeconds });
}

function extractStoragePathParts(
    value: string,
): { bucketId: string; fileId: string } | null {
    const internal = value.match(STORAGE_PROXY_PATH_REGEX);
    if (internal) {
        return {
            bucketId: decodeURIComponent(internal[1]),
            fileId: decodeURIComponent(internal[2]),
        };
    }

    const appwrite = value.match(
        /\/storage\/buckets\/([^/]+)\/files\/([^/]+)\/(?:view|preview|download)\/?(?:\?.*)?$/i,
    );
    if (appwrite) {
        return {
            bucketId: decodeURIComponent(appwrite[1]),
            fileId: decodeURIComponent(appwrite[2]),
        };
    }

    return null;
}

export function extractStorageProxyTarget(
    value: unknown,
): { bucketId: string; fileId: string } | null {
    const normalized = normalizeStorageProxyUrl(value);
    if (!normalized) return null;
    return extractStoragePathParts(normalized);
}

export function buildStorageProxyUrl(bucketId: string, fileId: string): string {
    return `/api/v1/storage/${encodeURIComponent(bucketId)}/${encodeURIComponent(fileId)}`;
}

export function normalizeStorageProxyUrl(value: unknown): string {
    const normalized = typeof value === 'string' ? value.trim() : '';
    if (!normalized) return '';
    if (normalized.startsWith('/api/v1/storage/')) return normalized.replace(/\/$/, '');
    if (normalized.startsWith('/v1/storage/')) return `/api${normalized}`.replace(/\/$/, '');

    try {
        const parsed = new URL(normalized);
        if (parsed.hostname === 'api' && parsed.pathname.startsWith('/v1/storage/')) {
            return `/api${parsed.pathname}${parsed.search}`.replace(/\/$/, '');
        }
        if (parsed.pathname.startsWith('/api/v1/storage/')) {
            return `${parsed.pathname}${parsed.search}`.replace(/\/$/, '');
        }
    } catch {
        // Non-URL values are handled below.
    }

    const parts = extractStoragePathParts(normalized);
    if (!parts) return normalized;
    return buildStorageProxyUrl(parts.bucketId, parts.fileId);
}

export function signStorageProxyUrlForTenant(value: unknown, tenantId: string): string {
    const normalized = normalizeStorageProxyUrl(value);
    if (!normalized) return '';

    const parts = extractStoragePathParts(normalized);
    if (!parts) return normalized;

    const accessToken = signMediaAccessToken(
        {
            scope: 'storage_proxy',
            tenantId,
            bucketId: parts.bucketId,
            fileId: parts.fileId,
        },
        12 * 60 * 60,
    );

    return `${buildStorageProxyUrl(parts.bucketId, parts.fileId)}?accessToken=${encodeURIComponent(accessToken)}`;
}

export function buildSignedCourseVideoUrl(fileId: string, tenantId: string): string {
    const accessToken = signMediaAccessToken(
        {
            scope: 'course_video',
            tenantId,
            fileId,
            bucketId: env.APPWRITE_BUCKET_COURSE_VIDEOS,
        },
        12 * 60 * 60,
    );

    return `/api/v1/courses/video/${encodeURIComponent(fileId)}?accessToken=${encodeURIComponent(accessToken)}`;
}

export function verifyMediaAccessToken(token: string): MediaAccessClaims {
    try {
        return jwt.verify(token, env.JWT_SECRET) as MediaAccessClaims;
    } catch {
        throw new ForbiddenError('Invalid or expired media access token');
    }
}
