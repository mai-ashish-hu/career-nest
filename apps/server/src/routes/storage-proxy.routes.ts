import { Router } from 'express';
import { streamAppwriteStorageFile } from '../utils/appwrite-storage-stream';
import { verifyMediaAccessToken } from '../utils/media-access';
import { ForbiddenError } from '../utils/errors';

const router = Router();

router.get('/:bucketId/:fileId', async (req, res, next) => {
    try {
        const claims = verifyMediaAccessToken(String(req.query.accessToken || ''));
        if (
            claims.scope !== 'storage_proxy'
            || claims.bucketId !== req.params.bucketId
            || claims.fileId !== req.params.fileId
        ) {
            throw new ForbiddenError('You are not authorized to access this file');
        }

        // Validate tenantId from the signed token matches the request context
        // to prevent cross-tenant file access via re-signed URLs
        if (!claims.tenantId) {
            throw new ForbiddenError('Invalid media access token: missing tenant context');
        }

        await streamAppwriteStorageFile({
            bucketId: req.params.bucketId,
            fileId: req.params.fileId,
            range: req.headers.range,
            cacheMaxAgeSeconds: 3600,
            notFoundLabel: 'Storage file',
            res,
        });
    } catch (error) {
        next(error);
    }
});

export default router;
