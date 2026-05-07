import { Router } from 'express';
import { authMiddleware } from '../middleware/auth.middleware';
import { tenantMiddleware } from '../middleware/tenant.middleware';
import { requireAuthenticated, requireTPOOrCompany } from '../middleware/role.middleware';
import { requireTenantMatch } from '../middleware/permission.middleware';
import { validate } from '../middleware/validate.middleware';
import { auditLog } from '../middleware/audit.middleware';
import { sendCreated, sendPaginated, sendSuccess } from '../utils/response';
import { parsePagination } from '../utils/pagination';
import { interviewFeedbackService } from '../services/interview-feedback.service';
import { interviewRoundService } from '../services/interview-round.service';
import { interviewPipelineService } from '../services/interview-pipeline.service';
import { interviewSessionLogService } from '../services/interview-session-log.service';
import { createInterviewFeedbackDraftSchema, submitInterviewFeedbackSchema, reopenInterviewFeedbackSchema } from '../validators/interview-advanced.schema';

const router = Router();
router.use(authMiddleware, tenantMiddleware, requireTenantMatch);

router.get('/rounds/:roundId/feedback', requireTPOOrCompany, async (req, res, next) => {
    try {
        const roundId = String(req.params.roundId);
        const feedback = await interviewFeedbackService.listByRound(req.tenantId!, roundId);
        const { page, limit } = parsePagination(req);
        sendPaginated(res, feedback, feedback.length, page, limit);
    } catch (error) {
        next(error);
    }
});

router.post('/rounds/:roundId/feedback', requireAuthenticated, validate(createInterviewFeedbackDraftSchema), auditLog('INTERVIEW_FEEDBACK_DRAFT', 'interview_feedback'), async (req, res, next) => {
    try {
        const roundId = String(req.params.roundId);
        const round = await interviewRoundService.getById(roundId, req.tenantId!);
        const existing = await interviewFeedbackService.findByRoundAndEvaluator(req.tenantId!, roundId, req.user!.$id, req.body.participantId);
        if (existing) {
            const updated = await interviewFeedbackService.update(existing.$id, req.tenantId!, {
                status: req.body.status,
                recommendation: req.body.recommendation,
                roundOutcomeVote: req.body.roundOutcomeVote,
                criteriaSnapshotJson: req.body.criteriaSnapshotJson,
                ratingsJson: req.body.ratingsJson,
                visibility: req.body.visibility,
                summary: req.body.summary,
                strengths: req.body.strengths,
                concerns: req.body.concerns,
            }, existing.version);
            sendSuccess(res, updated);
            return;
        }

        const feedback = await interviewFeedbackService.create({
            tenantId: req.tenantId!,
            pipelineId: round.pipelineId,
            roundId,
            interviewId: String(round.scheduledInterviewId || ''),
            groupId: round.groupId,
            groupMemberId: round.groupMemberId,
            applicationId: round.applicationId,
            driveId: round.driveId,
            studentId: round.studentId,
            companyId: round.companyId,
            participantId: req.body.participantId,
            evaluatorName: req.body.evaluatorName || req.user!.name || 'Evaluator',
            status: req.body.status,
            recommendation: req.body.recommendation,
            roundOutcomeVote: req.body.roundOutcomeVote,
            criteriaSnapshotJson: req.body.criteriaSnapshotJson,
            ratingsJson: req.body.ratingsJson,
            visibility: req.body.visibility,
            evaluatorUserId: req.user!.$id,
            summary: req.body.summary,
            strengths: req.body.strengths,
            concerns: req.body.concerns,
        });
        sendCreated(res, feedback);
    } catch (error) {
        next(error);
    }
});

router.post('/:id/submit', requireAuthenticated, validate(submitInterviewFeedbackSchema), auditLog('INTERVIEW_FEEDBACK_SUBMIT', 'interview_feedback'), async (req, res, next) => {
    try {
        const feedbackId = String(req.params.id);
        const existing = await interviewFeedbackService.getById(feedbackId, req.tenantId!);
        const updated = await interviewFeedbackService.update(feedbackId, req.tenantId!, {
            status: 'submitted',
            recommendation: req.body.recommendation,
            roundOutcomeVote: req.body.roundOutcomeVote,
            overallScore: req.body.overallScore,
            ratingsJson: req.body.ratingsJson,
            privateNotes: req.body.privateNotes,
            summary: req.body.summary,
            strengths: req.body.strengths,
            concerns: req.body.concerns,
            visibility: req.body.visibility,
            submittedAt: new Date().toISOString(),
            lockedAt: new Date().toISOString(),
        }, existing.version);

        const submitted = (await interviewFeedbackService.listByRound(req.tenantId!, existing.roundId))
            .filter((item) => item.status === 'submitted').length;
        await interviewRoundService.update(existing.roundId, req.tenantId!, {
            submittedFeedbackCount: submitted,
            status: submitted >= Number((await interviewRoundService.getById(existing.roundId, req.tenantId!)).requiredFeedbackCount || 0)
                ? 'completed'
                : 'feedback_pending',
        }).catch(() => {});
        await interviewSessionLogService.create({
            tenantId: req.tenantId!,
            pipelineId: existing.pipelineId,
            roundId: existing.roundId,
            interviewId: existing.interviewId,
            roomId: '',
            eventType: 'feedback_submitted',
            eventAt: new Date().toISOString(),
            receivedAt: new Date().toISOString(),
            source: 'server',
            participantId: existing.participantId,
            userId: req.user!.$id,
        }).catch(() => {});
        await interviewPipelineService.recalculateCurrentRound({
            tenantId: req.tenantId!,
            pipelineId: existing.pipelineId,
            reason: 'feedback_submitted',
            actorUserId: req.user!.$id,
        }).catch(() => {});
        sendSuccess(res, updated);
    } catch (error) {
        next(error);
    }
});

router.post('/:id/reopen', requireTPOOrCompany, validate(reopenInterviewFeedbackSchema), auditLog('INTERVIEW_FEEDBACK_REOPEN', 'interview_feedback'), async (req, res, next) => {
    try {
        const feedbackId = String(req.params.id);
        const existing = await interviewFeedbackService.getById(feedbackId, req.tenantId!);
        const updated = await interviewFeedbackService.update(feedbackId, req.tenantId!, {
            status: 'reopened',
            reopenedBy: req.user!.$id,
            reopenedAt: new Date().toISOString(),
        }, existing.version);
        sendSuccess(res, updated);
    } catch (error) {
        next(error);
    }
});

router.get('/due', requireAuthenticated, async (req, res, next) => {
    try {
        const { page, limit } = parsePagination(req);
        const feedback = await interviewFeedbackService.listByEvaluator(req.tenantId!, req.user!.$id);
        const due = feedback.filter((item) => item.status !== 'submitted');
        sendPaginated(res, due, due.length, page, limit);
    } catch (error) {
        next(error);
    }
});

export default router;
