import { Router } from 'express';
import { authMiddleware } from '../middleware/auth.middleware';
import { tenantMiddleware } from '../middleware/tenant.middleware';
import { requireAuthenticated, requireTPOOrCompany } from '../middleware/role.middleware';
import { requireTenantMatch } from '../middleware/permission.middleware';
import { validate } from '../middleware/validate.middleware';
import { auditLog } from '../middleware/audit.middleware';
import { sendCreated, sendPaginated, sendSuccess } from '../utils/response';
import { parsePagination } from '../utils/pagination';
import { interviewRoundService } from '../services/interview-round.service';
import { interviewPipelineService } from '../services/interview-pipeline.service';
import { interviewService } from '../services/interview.service';
import { interviewFeedbackService } from '../services/interview-feedback.service';
import { createInterviewRoundSchema, updateInterviewRoundSchema, scheduleInterviewRoundSchema, rescheduleInterviewRoundSchema, createInterviewFeedbackDraftSchema } from '../validators/interview-advanced.schema';
import { ConflictError } from '../utils/errors';

const router = Router();
router.use(authMiddleware, tenantMiddleware, requireTenantMatch);

router.post(
    '/pipelines/:pipelineId/rounds',
    requireTPOOrCompany,
    validate(createInterviewRoundSchema),
    auditLog('INTERVIEW_ROUND_CREATE', 'interview_round'),
    async (req, res, next) => {
        try {
            const pipelineId = String(req.params.pipelineId);
            const pipeline = await interviewPipelineService.getById(pipelineId, req.tenantId!);
            const round = await interviewRoundService.create({
                tenantId: req.tenantId!,
                pipelineId,
                applicationId: req.body.applicationId || pipeline.applicationId,
                driveId: req.body.driveId || pipeline.driveId,
                studentId: req.body.studentId || pipeline.studentId,
                companyId: req.body.companyId || pipeline.companyId,
                sequence: req.body.sequence,
                name: req.body.name,
                type: req.body.type,
                status: req.body.status,
                outcome: req.body.outcome,
            });
            sendCreated(res, round);
        } catch (error) {
            next(error);
        }
    },
);

router.patch('/:roundId', requireTPOOrCompany, validate(updateInterviewRoundSchema), auditLog('INTERVIEW_ROUND_UPDATE', 'interview_round'), async (req, res, next) => {
    try {
        const roundId = String(req.params.roundId);
        const round = await interviewRoundService.update(roundId, req.tenantId!, req.body);
        sendSuccess(res, round);
    } catch (error) {
        next(error);
    }
});

router.get('/', requireAuthenticated, async (req, res, next) => {
    try {
        const { page, limit } = parsePagination(req);
        const pipelineId = req.query.pipelineId as string | undefined;
        if (!pipelineId) {
            sendPaginated(res, [], 0, page, limit);
            return;
        }
        const rounds = await interviewRoundService.listByPipeline(req.tenantId!, pipelineId);
        sendPaginated(res, rounds, rounds.length, page, limit);
    } catch (error) {
        next(error);
    }
});

router.get('/:roundId/feedback', requireTPOOrCompany, async (req, res, next) => {
    try {
        const { page, limit } = parsePagination(req);
        const roundId = String(req.params.roundId);
        await interviewRoundService.getById(roundId, req.tenantId!);
        const feedback = await interviewFeedbackService.listByRound(req.tenantId!, roundId);
        sendPaginated(res, feedback, feedback.length, page, limit);
    } catch (error) {
        next(error);
    }
});

router.post('/:roundId/feedback', requireAuthenticated, validate(createInterviewFeedbackDraftSchema), auditLog('INTERVIEW_FEEDBACK_DRAFT', 'interview_feedback'), async (req, res, next) => {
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
            evaluatorUserId: req.user!.$id,
            evaluatorName: req.body.evaluatorName || req.user!.name || 'Evaluator',
            status: req.body.status,
            recommendation: req.body.recommendation,
            roundOutcomeVote: req.body.roundOutcomeVote,
            criteriaSnapshotJson: req.body.criteriaSnapshotJson,
            ratingsJson: req.body.ratingsJson,
            visibility: req.body.visibility,
            summary: req.body.summary,
            strengths: req.body.strengths,
            concerns: req.body.concerns,
        });
        sendCreated(res, feedback);
    } catch (error) {
        next(error);
    }
});

router.post('/:roundId/schedule', requireTPOOrCompany, validate(scheduleInterviewRoundSchema), auditLog('INTERVIEW_ROUND_SCHEDULE', 'interview_round'), async (req, res, next) => {
    try {
        const roundId = String(req.params.roundId);
        const interview = await interviewService.scheduleRound(
            req.tenantId!,
            roundId,
            req.body,
            req.user!.$id,
            req.user!.role,
            req.user!.companyId ?? undefined,
        );
        sendCreated(res, interview);
    } catch (error) {
        next(error);
    }
});

router.post('/:roundId/reschedule', requireTPOOrCompany, validate(rescheduleInterviewRoundSchema), auditLog('INTERVIEW_ROUND_RESCHEDULE', 'interview_round'), async (req, res, next) => {
    try {
        const roundId = String(req.params.roundId);
        const round = await interviewRoundService.getById(roundId, req.tenantId!);
        if (!round.scheduledInterviewId) {
            throw new ConflictError('Round does not have a scheduled interview to reschedule');
        }
        const interview = await interviewService.update(
            round.scheduledInterviewId,
            req.tenantId!,
            {
                scheduledAt: req.body.scheduledAt,
                durationMinutes: req.body.durationMinutes,
                format: req.body.format,
                meetingLink: req.body.meetingLink,
                timezone: req.body.timezone,
            },
            req.user!.$id,
            req.user!.role,
            req.user!.companyId ?? undefined,
        );
        sendSuccess(res, interview);
    } catch (error) {
        next(error);
    }
});

router.post('/:roundId/cancel', requireTPOOrCompany, auditLog('INTERVIEW_ROUND_CANCEL', 'interview_round'), async (req, res, next) => {
    try {
        const roundId = String(req.params.roundId);
        const existing = await interviewRoundService.getById(roundId, req.tenantId!);
        if (existing.scheduledInterviewId) {
            await interviewService.cancel(
                existing.scheduledInterviewId,
                req.tenantId!,
                req.user!.$id,
                req.user!.role,
                req.user!.companyId ?? undefined,
                req.body?.reason || req.body?.cancelReason || '',
            ).catch(() => {});
        }
        const round = await interviewRoundService.update(roundId, req.tenantId!, { status: 'cancelled' });
        await interviewPipelineService.recalculateCurrentRound({
            tenantId: req.tenantId!,
            pipelineId: existing.pipelineId,
            reason: 'round_cancelled',
            actorUserId: req.user!.$id,
        }).catch(() => {});
        sendSuccess(res, round);
    } catch (error) {
        next(error);
    }
});

router.post('/:roundId/complete', requireTPOOrCompany, auditLog('INTERVIEW_ROUND_COMPLETE', 'interview_round'), async (req, res, next) => {
    try {
        const roundId = String(req.params.roundId);
        const existing = await interviewRoundService.getById(roundId, req.tenantId!);
        const round = await interviewRoundService.update(roundId, req.tenantId!, {
            status: 'completed',
            outcome: req.body?.outcome || existing.outcome || 'pending',
            decisionBy: req.user!.$id,
            decisionAt: new Date().toISOString(),
        });
        await interviewPipelineService.recalculateCurrentRound({
            tenantId: req.tenantId!,
            pipelineId: existing.pipelineId,
            reason: 'round_completed',
            actorUserId: req.user!.$id,
        }).catch(() => {});
        sendSuccess(res, round);
    } catch (error) {
        next(error);
    }
});

router.post('/:roundId/advance', requireTPOOrCompany, auditLog('INTERVIEW_ROUND_ADVANCE', 'interview_round'), async (req, res, next) => {
    try {
        const roundId = String(req.params.roundId);
        const current = await interviewRoundService.getById(roundId, req.tenantId!);
        const nextSequence = Number(current.sequence) + 1;
        const pipeline = await interviewPipelineService.getById(current.pipelineId, req.tenantId!);
        const nextRound = await interviewRoundService.create({
            tenantId: req.tenantId!,
            pipelineId: pipeline.$id,
            applicationId: current.applicationId,
            driveId: current.driveId,
            studentId: current.studentId,
            companyId: current.companyId,
            sequence: nextSequence,
            name: `Round ${nextSequence}`,
            type: current.type,
            status: 'ready_to_schedule',
        });
        sendCreated(res, nextRound);
    } catch (error) {
        next(error);
    }
});

router.post('/:roundId/no-show', requireTPOOrCompany, auditLog('INTERVIEW_ROUND_NO_SHOW', 'interview_round'), async (req, res, next) => {
    try {
        const roundId = String(req.params.roundId);
        const round = await interviewRoundService.update(roundId, req.tenantId!, { status: 'no_show' });
        sendSuccess(res, round);
    } catch (error) {
        next(error);
    }
});

export default router;
