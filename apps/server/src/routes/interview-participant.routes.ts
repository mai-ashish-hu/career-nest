import { Router } from 'express';
import { authMiddleware } from '../middleware/auth.middleware';
import { tenantMiddleware } from '../middleware/tenant.middleware';
import { requireAuthenticated, requireTPOOrCompany } from '../middleware/role.middleware';
import { requireTenantMatch } from '../middleware/permission.middleware';
import { validate } from '../middleware/validate.middleware';
import { auditLog } from '../middleware/audit.middleware';
import { sendCreated, sendPaginated, sendSuccess } from '../utils/response';
import { parsePagination } from '../utils/pagination';
import { interviewParticipantService } from '../services/interview-participant.service';
import { createInterviewParticipantSchema, updateInterviewParticipantSchema } from '../validators/interview-advanced.schema';

const router = Router();
router.use(authMiddleware, tenantMiddleware, requireTenantMatch);

router.get('/interviews/:id/participants', requireAuthenticated, async (req, res, next) => {
    try {
        const interviewId = String(req.params.id);
        const participants = await interviewParticipantService.listByInterview(req.tenantId!, interviewId);
        const { page, limit } = parsePagination(req);
        sendPaginated(res, participants, participants.length, page, limit);
    } catch (error) {
        next(error);
    }
});

router.post('/interviews/:id/participants', requireTPOOrCompany, validate(createInterviewParticipantSchema), auditLog('INTERVIEW_PARTICIPANT_CREATE', 'interview_participant'), async (req, res, next) => {
    try {
        const interviewId = String(req.params.id);
        const participant = await interviewParticipantService.create({
            tenantId: req.tenantId!,
            pipelineId: req.body.pipelineId || '',
            roundId: req.body.roundId || '',
            interviewId,
            applicationId: req.body.applicationId || '',
            driveId: req.body.driveId || '',
            companyId: req.body.companyId || '',
            displayName: req.body.displayName,
            role: req.body.role,
            roomPermission: req.body.roomPermission,
            isRequired: req.body.isRequired,
            isEvaluator: req.body.isEvaluator,
            feedbackRequired: req.body.feedbackRequired,
            canViewPrivatePanelChat: req.body.canViewPrivatePanelChat,
            canViewOtherCandidates: req.body.canViewOtherCandidates,
            attendanceStatus: req.body.attendanceStatus,
            userId: req.body.userId,
            externalEmail: req.body.externalEmail,
            studentId: req.body.studentId,
            groupId: req.body.groupId,
            groupMemberId: req.body.groupMemberId,
        });
        sendCreated(res, participant);
    } catch (error) {
        next(error);
    }
});

router.patch('/:id', requireTPOOrCompany, validate(updateInterviewParticipantSchema), auditLog('INTERVIEW_PARTICIPANT_UPDATE', 'interview_participant'), async (req, res, next) => {
    try {
        const participantId = String(req.params.id);
        const participant = await interviewParticipantService.update(participantId, req.tenantId!, req.body);
        sendSuccess(res, participant);
    } catch (error) {
        next(error);
    }
});

router.delete('/:id', requireTPOOrCompany, auditLog('INTERVIEW_PARTICIPANT_DELETE', 'interview_participant'), async (req, res, next) => {
    try {
        const participantId = String(req.params.id);
        const participant = await interviewParticipantService.delete(participantId, req.tenantId!);
        sendSuccess(res, participant);
    } catch (error) {
        next(error);
    }
});

export default router;
