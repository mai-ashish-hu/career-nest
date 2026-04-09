import { beforeEach, describe, expect, it, vi } from 'vitest';

async function loadMediaAccessModule() {
    process.env.SESSION_SECRET = 'session-secret-for-tests-session-secret';
    process.env.JWT_SECRET = 'jwt-secret-for-tests-jwt-secret-1234';
    process.env.APPWRITE_BUCKET_COURSE_VIDEOS = 'course_videos';
    vi.resetModules();
    return import('../src/utils/media-access');
}

describe('media access utilities', () => {
    beforeEach(() => {
        vi.restoreAllMocks();
    });

    it('normalizes Appwrite storage URLs into internal proxy paths', async () => {
        const { extractStorageProxyTarget, normalizeStorageProxyUrl } = await loadMediaAccessModule();

        expect(
            normalizeStorageProxyUrl(
                'https://cloud.appwrite.io/v1/storage/buckets/certificates/files/file-1/view?project=abc'
            )
        ).toBe('/api/v1/storage/certificates/file-1');
        expect(
            extractStorageProxyTarget(
                'https://cloud.appwrite.io/v1/storage/buckets/certificates/files/file-1/view?project=abc'
            )
        ).toEqual({
            bucketId: 'certificates',
            fileId: 'file-1',
        });
    });

    it('creates course video URLs with verifiable access tokens', async () => {
        const { buildSignedCourseVideoUrl, verifyMediaAccessToken } = await loadMediaAccessModule();

        const signedUrl = buildSignedCourseVideoUrl('file-123', 'tenant-456');
        const accessToken = new URL(signedUrl, 'http://localhost').searchParams.get('accessToken');

        expect(accessToken).toBeTruthy();

        const claims = verifyMediaAccessToken(accessToken!);
        expect(claims.scope).toBe('course_video');
        expect(claims.fileId).toBe('file-123');
        expect(claims.tenantId).toBe('tenant-456');
        expect(claims.bucketId).toBe('course_videos');
    });
});
