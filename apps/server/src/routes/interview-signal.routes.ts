import { Router } from 'express';
import { databases } from '../config/appwrite';
import { env } from '../config/env';
import { Query } from 'node-appwrite';
import { authMiddleware } from '../middleware/auth.middleware';
import { tenantMiddleware } from '../middleware/tenant.middleware';
import { requireAuthenticated } from '../middleware/role.middleware';
import { requireTenantMatch } from '../middleware/permission.middleware';
import { NotFoundError, AppError } from '../utils/errors';
import { getInterviewSessionWindow } from '../utils/interview-session';
import { generateAblyTokenRequest } from '../services/interview-signal.service';

const router = Router();

router.use(authMiddleware, tenantMiddleware, requireTenantMatch);

type SignalRequester = {
    userId: string;
    role: string;
    tenantId?: string | null;
    companyId?: string | null;
};

/** Resolve interview document from a roomId and verify access */
async function resolveAndValidateRoom(roomId: string, requester: SignalRequester) {
    const queries = [Query.equal('roomId', roomId), Query.limit(1)];

    if (requester.role === 'student') {
        queries.push(Query.equal('studentId', requester.userId));
    } else if (requester.role === 'company' && requester.companyId) {
        queries.push(Query.equal('companyId', requester.companyId));
    } else if (requester.tenantId) {
        queries.push(Query.equal('tenantId', requester.tenantId));
    }

    const rooms = await databases.listDocuments(
        env.APPWRITE_DATABASE_ID,
        env.COLLECTION_INTERVIEWS,
        queries,
    );
    if (rooms.total === 0) throw new NotFoundError('Interview room');

    const interview = rooms.documents[0] as Record<string, unknown>;

    if (requester.role === 'student' && interview.studentId !== requester.userId) {
        throw new NotFoundError('Interview room');
    }
    if (requester.role === 'company') {
        if (!requester.companyId || interview.companyId !== requester.companyId) {
            throw new NotFoundError('Interview room');
        }
    }
    if (requester.role !== 'student' && requester.role !== 'company' && requester.role !== 'super_admin') {
        if (!requester.tenantId || interview.tenantId !== requester.tenantId) {
            throw new NotFoundError('Interview room');
        }
    }
    if (interview.status === 'cancelled') {
        throw new NotFoundError('Interview room');
    }

    const sessionWindow = getInterviewSessionWindow({
        scheduledAt: interview.scheduledAt,
        durationMinutes: interview.durationMinutes,
    });
    if (!sessionWindow.canJoin) {
        throw new NotFoundError('Interview room');
    }

    return interview;
}

/**
 * GET /rooms/:roomId/ably-token
 * Returns an Ably token request scoped to this interview's channel.
 * The client uses this to connect to Ably without exposing the API key.
 */
router.get('/rooms/:roomId/ably-token', requireAuthenticated, async (req, res, next) => {
    try {
        if (!env.ABLY_API_KEY) {
            throw new AppError(503, 'ABLY_NOT_CONFIGURED', 'Realtime signaling is not configured');
        }

        const { roomId } = req.params as Record<string, string>;
        const requester: SignalRequester = {
            userId: req.user!.$id,
            role: req.user!.role,
            tenantId: req.tenantId,
            companyId: req.user!.companyId,
        };

        await resolveAndValidateRoom(roomId, requester);

        const tokenRequest = await generateAblyTokenRequest(roomId, req.user!.$id);
        res.status(200).json(tokenRequest);
    } catch (error) {
        next(error);
    }
});

export default router;
