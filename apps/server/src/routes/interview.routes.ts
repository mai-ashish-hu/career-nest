import { Router } from 'express';
import { interviewController } from '../controllers/interview.controller';
import { authMiddleware } from '../middleware/auth.middleware';
import { tenantMiddleware } from '../middleware/tenant.middleware';
import { requireAuthenticated, requireTPOOrCompany } from '../middleware/role.middleware';
import { requireTenantMatch } from '../middleware/permission.middleware';
import { validate } from '../middleware/validate.middleware';
import { auditLog } from '../middleware/audit.middleware';
import { createInterviewSchema, updateInterviewSchema, executeCodeSchema, extendInterviewSchema, sessionEventsSchema } from '../validators/interview.schema';
import { createInterviewParticipantSchema } from '../validators/interview-advanced.schema';
import { interviewService } from '../services/interview.service';
import { interviewParticipantService } from '../services/interview-participant.service';
import { sendCreated, sendPaginated } from '../utils/response';
import { parsePagination } from '../utils/pagination';

const router = Router();

router.use(authMiddleware, tenantMiddleware, requireTenantMatch);

// ── Static-prefix routes first (before /:id to avoid conflicts) ─────────────

// Execute a code snippet via the internal backend executor
// Restricted to TPO/company — students use Judge0 (external runner).
// WARNING: Do NOT enable ENABLE_SERVER_CODE_EXECUTION on the main API host
// without a proper sandbox/container boundary.
router.post(
    '/execute-code',
    requireTPOOrCompany,
    validate(executeCodeSchema),
    interviewController.executeCode
);

// Get room details for joining a video interview (legacy polling-based room)
router.get('/room/:roomId', requireAuthenticated, interviewController.getRoomDetails);

// ── Collection-level routes ──────────────────────────────────────────────────

// Schedule a new interview (TPO, TPO_ASSISTANT, or Company)
router.post(
    '/',
    requireTPOOrCompany,
    validate(createInterviewSchema),
    auditLog('INTERVIEW_SCHEDULE', 'interview'),
    interviewController.create
);

// List interviews (filters: driveId, status, upcoming)
router.get('/', requireAuthenticated, interviewController.list);

router.post(
    '/backfill',
    requireTPOOrCompany,
    auditLog('INTERVIEW_BACKFILL', 'interview'),
    interviewController.backfill,
);

// ── Resource-level routes ────────────────────────────────────────────────────

router.get('/:id/participants', requireAuthenticated, async (req, res, next) => {
    try {
        const { page, limit } = parsePagination(req);
        const interview = await interviewService.getById(
            req.params.id as string,
            req.tenantId!,
            req.user!.role,
            req.user!.companyId ?? undefined,
        );
        const participants = await interviewParticipantService.listByInterview(req.tenantId!, String(interview.$id));
        sendPaginated(res, participants, participants.length, page, limit);
    } catch (error) {
        next(error);
    }
});

router.post(
    '/:id/participants',
    requireTPOOrCompany,
    validate(createInterviewParticipantSchema),
    auditLog('INTERVIEW_PARTICIPANT_CREATE', 'interview_participant'),
    async (req, res, next) => {
        try {
            const interview = await interviewService.getById(
                req.params.id as string,
                req.tenantId!,
                req.user!.role,
                req.user!.companyId ?? undefined,
            );
            const participant = await interviewParticipantService.create({
                tenantId: req.tenantId!,
                pipelineId: String(interview.pipelineId || req.body.pipelineId || ''),
                roundId: String(interview.roundId || req.body.roundId || ''),
                interviewId: String(interview.$id),
                applicationId: String(interview.applicationId || req.body.applicationId || ''),
                driveId: String(interview.driveId || req.body.driveId || ''),
                companyId: String(interview.companyId || req.body.companyId || ''),
                studentId: req.body.studentId,
                groupId: String(interview.groupId || req.body.groupId || ''),
                groupMemberId: String(interview.groupMemberId || req.body.groupMemberId || ''),
                userId: req.body.userId,
                externalEmail: req.body.externalEmail,
                displayName: req.body.displayName,
                role: req.body.role,
                roomPermission: req.body.roomPermission,
                isRequired: req.body.isRequired,
                isEvaluator: req.body.isEvaluator,
                feedbackRequired: req.body.feedbackRequired,
                canViewPrivatePanelChat: req.body.canViewPrivatePanelChat,
                canViewOtherCandidates: req.body.canViewOtherCandidates,
                attendanceStatus: req.body.attendanceStatus,
                invitedAt: new Date().toISOString(),
            });
            sendCreated(res, participant);
        } catch (error) {
            next(error);
        }
    },
);

// Get a specific interview
router.get('/:id', requireAuthenticated, interviewController.getById);

// Update interview details (reschedule, add feedback, etc.)
router.patch(
    '/:id',
    requireTPOOrCompany,
    validate(updateInterviewSchema),
    auditLog('INTERVIEW_UPDATE', 'interview'),
    interviewController.update
);

// Cancel an interview
router.delete(
    '/:id',
    requireTPOOrCompany,
    auditLog('INTERVIEW_CANCEL', 'interview'),
    interviewController.cancel
);

// ── Video session lifecycle ───────────────────────────────────────────────────

// Start the video session
// Allowed: TPO, TPO_ASSISTANT, company
router.post(
    '/:id/start',
    requireTPOOrCompany,
    auditLog('INTERVIEW_VIDEO_START', 'interview'),
    interviewController.startVideoSession
);

// Join an active video session (role-appropriate token)
// Allowed: any authenticated user in the tenant (role checked in service)
router.post(
    '/:id/join',
    requireAuthenticated,
    interviewController.joinVideoSession
);

router.post(
    '/:id/session-events',
    requireAuthenticated,
    validate(sessionEventsSchema),
    interviewController.appendSessionEvents,
);

router.post(
    '/:id/heartbeat',
    requireAuthenticated,
    interviewController.heartbeat,
);

router.post(
    '/:id/token/refresh',
    requireAuthenticated,
    interviewController.refreshToken,
);

// End the video session
// Allowed: TPO, TPO_ASSISTANT, company
router.post(
    '/:id/end',
    requireTPOOrCompany,
    auditLog('INTERVIEW_VIDEO_END', 'interview'),
    interviewController.endVideoSession
);

router.post(
    '/:id/extend',
    requireTPOOrCompany,
    validate(extendInterviewSchema),
    auditLog('INTERVIEW_VIDEO_EXTEND', 'interview'),
    interviewController.extendVideoSession
);

export default router;
