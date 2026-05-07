import { Router } from 'express';
import { authMiddleware } from '../middleware/auth.middleware';
import { tenantMiddleware } from '../middleware/tenant.middleware';
import { requireAuthenticated } from '../middleware/role.middleware';
import { requireTenantMatch } from '../middleware/permission.middleware';
import { validate } from '../middleware/validate.middleware';
import { auditLog } from '../middleware/audit.middleware';
import { sendCreated, sendPaginated, sendSuccess } from '../utils/response';
import { parsePagination } from '../utils/pagination';
import { interviewerService } from '../services/interviewer.service';
import { liveScoreDraftSchema } from '../validators/interview-advanced.schema';

const router = Router();
router.use(authMiddleware, tenantMiddleware, requireTenantMatch);

router.get('/interviews', requireAuthenticated, async (req, res, next) => {
    try {
        const { page, limit } = parsePagination(req);
        const result = await interviewerService.listInterviews(req.tenantId!, req.user!.$id, page, limit);
        sendPaginated(res, result.interviews, result.total, page, limit);
    } catch (error) {
        next(error);
    }
});

router.get('/interviews/:id/prep', requireAuthenticated, async (req, res, next) => {
    try {
        const interviewId = String(req.params.id);
        const prep = await interviewerService.getInterviewPrep(req.tenantId!, interviewId, req.user!.$id);
        sendSuccess(res, prep);
    } catch (error) {
        next(error);
    }
});

router.get('/feedback-due', requireAuthenticated, async (req, res, next) => {
    try {
        const { page, limit } = parsePagination(req);
        const result = await interviewerService.listFeedbackDue(req.tenantId!, req.user!.$id, page, limit);
        sendPaginated(res, result.feedbackDue, result.total, page, limit);
    } catch (error) {
        next(error);
    }
});

router.post('/interviews/:id/live-score', requireAuthenticated, validate(liveScoreDraftSchema), auditLog('INTERVIEW_LIVE_SCORE_DRAFT', 'interview_feedback'), async (req, res, next) => {
    try {
        const interviewId = String(req.params.id);
        const result = await interviewerService.saveLiveScoreDraft(req.tenantId!, interviewId, req.body.roundId, req.body.participantId, req.user!.$id, {
            ratings: req.body.ratings,
            privateNotes: req.body.privateNotes,
            clientVersion: req.body.clientVersion,
        });
        sendCreated(res, result);
    } catch (error) {
        next(error);
    }
});

export default router;
