import { Router } from 'express';
import { authMiddleware } from '../middleware/auth.middleware';
import { tenantMiddleware } from '../middleware/tenant.middleware';
import { requireAuthenticated, requireTPOOrCompany } from '../middleware/role.middleware';
import { requireTenantMatch } from '../middleware/permission.middleware';
import { validate } from '../middleware/validate.middleware';
import { auditLog } from '../middleware/audit.middleware';
import { parsePagination } from '../utils/pagination';
import { sendCreated, sendPaginated, sendSuccess } from '../utils/response';
import { interviewPipelineService } from '../services/interview-pipeline.service';
import { applicationService } from '../services/application.service';
import { interviewRoundService } from '../services/interview-round.service';
import { interviewParticipantService } from '../services/interview-participant.service';
import { interviewFeedbackService } from '../services/interview-feedback.service';
import { createInterviewPipelineSchema, createInterviewRoundSchema, pipelineDecisionSchema } from '../validators/interview-advanced.schema';

const router = Router();
router.use(authMiddleware, tenantMiddleware, requireTenantMatch);

router.post(
    '/',
    requireTPOOrCompany,
    validate(createInterviewPipelineSchema),
    auditLog('INTERVIEW_PIPELINE_CREATE', 'interview_pipeline'),
    async (req, res, next) => {
        try {
            const pipeline = await interviewPipelineService.create({
                tenantId: req.tenantId!,
                applicationId: req.body.applicationId,
                driveId: req.body.driveId,
                studentId: req.body.studentId,
                companyId: req.body.companyId,
                createdBy: req.user!.$id,
                source: req.body.source,
            });
            sendCreated(res, pipeline);
        } catch (error) {
            next(error);
        }
    },
);

router.get('/', requireAuthenticated, async (req, res, next) => {
    try {
        const { page, limit } = parsePagination(req);
        const companyId = req.user?.role === 'company' ? req.user.companyId : undefined;
        const driveId = req.query.driveId as string | undefined;
        const result = companyId
            ? await interviewPipelineService.listByCompany(req.tenantId!, companyId, page, limit)
            : driveId
                ? await interviewPipelineService.listByDrive(req.tenantId!, driveId, page, limit)
                : { pipelines: [], total: 0 };
        sendPaginated(res, result.pipelines, result.total, page, limit);
    } catch (error) {
        next(error);
    }
});

router.get('/:id', requireAuthenticated, async (req, res, next) => {
    try {
        const pipelineId = String(req.params.id);
        const pipeline = await interviewPipelineService.getById(pipelineId, req.tenantId!);
        sendSuccess(res, pipeline);
    } catch (error) {
        next(error);
    }
});

router.post('/:id/rounds', requireTPOOrCompany, validate(createInterviewRoundSchema), auditLog('INTERVIEW_ROUND_CREATE', 'interview_round'), async (req, res, next) => {
    try {
        const pipeline = await interviewPipelineService.getById(String(req.params.id), req.tenantId!);
        const round = await interviewRoundService.create({
            tenantId: req.tenantId!,
            pipelineId: pipeline.$id,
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
        await interviewPipelineService.recalculateCurrentRound({
            tenantId: req.tenantId!,
            pipelineId: pipeline.$id,
            reason: 'round_scheduled',
            actorUserId: req.user!.$id,
        }).catch(() => {});
        sendCreated(res, round);
    } catch (error) {
        next(error);
    }
});

router.post('/:id/activate', requireTPOOrCompany, auditLog('INTERVIEW_PIPELINE_ACTIVATE', 'interview_pipeline'), async (req, res, next) => {
    try {
        const pipelineId = String(req.params.id);
        const pipeline = await interviewPipelineService.update(pipelineId, req.tenantId!, {
            status: 'active',
            activatedAt: new Date().toISOString(),
            lastActivityAt: new Date().toISOString(),
        });
        sendSuccess(res, pipeline);
    } catch (error) {
        next(error);
    }
});

router.post('/:id/decision', requireTPOOrCompany, validate(pipelineDecisionSchema), auditLog('INTERVIEW_PIPELINE_DECISION', 'interview_pipeline'), async (req, res, next) => {
    try {
        const decision = req.body.decision as 'selected' | 'rejected' | 'hold';
        const pipelineId = String(req.params.id);
        const pipeline = await interviewPipelineService.getById(pipelineId, req.tenantId!);
        const updateData: any = {
            decision,
            status: decision === 'hold' ? pipeline.status : 'completed',
            lastActivityAt: new Date().toISOString(),
        };
        if (decision === 'selected' || decision === 'rejected') {
            await applicationService.updateStage(pipeline.applicationId, req.tenantId!, decision, pipeline.companyId);
        }
        const updated = await interviewPipelineService.update(pipelineId, req.tenantId!, updateData);
        sendSuccess(res, updated);
    } catch (error) {
        next(error);
    }
});

router.post('/:id/cancel', requireTPOOrCompany, auditLog('INTERVIEW_PIPELINE_CANCEL', 'interview_pipeline'), async (req, res, next) => {
    try {
        const pipelineId = String(req.params.id);
        const updated = await interviewPipelineService.update(pipelineId, req.tenantId!, {
            status: 'cancelled',
            lastActivityAt: new Date().toISOString(),
        });
        sendSuccess(res, updated);
    } catch (error) {
        next(error);
    }
});

router.get('/:id/timeline', requireAuthenticated, async (req, res, next) => {
    try {
        const pipelineId = String(req.params.id);
        const pipeline = await interviewPipelineService.getById(pipelineId, req.tenantId!);
        const rounds = await interviewRoundService.listByPipeline(req.tenantId!, pipeline.$id);
        const roundDetails = await Promise.all(rounds.map(async (round) => ({
            ...round,
            participants: await interviewParticipantService.listByInterview(req.tenantId!, String(round.scheduledInterviewId || '')),
            feedback: await interviewFeedbackService.listByRound(req.tenantId!, round.$id),
        })));
        sendSuccess(res, { pipeline, rounds: roundDetails });
    } catch (error) {
        next(error);
    }
});

export default router;
