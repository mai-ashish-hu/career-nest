import { Router } from 'express';
import { authMiddleware } from '../middleware/auth.middleware';
import { tenantMiddleware } from '../middleware/tenant.middleware';
import { requireAuthenticated, requireTPOOrCompany } from '../middleware/role.middleware';
import { requireTenantMatch } from '../middleware/permission.middleware';
import { validate } from '../middleware/validate.middleware';
import { auditLog } from '../middleware/audit.middleware';
import { sendCreated, sendPaginated, sendSuccess } from '../utils/response';
import { parsePagination } from '../utils/pagination';
import { interviewGroupService } from '../services/interview-group.service';
import { createInterviewGroupSchema, createInterviewGroupMemberSchema } from '../validators/interview-advanced.schema';

const router = Router();
router.use(authMiddleware, tenantMiddleware, requireTenantMatch);

router.post('/', requireTPOOrCompany, validate(createInterviewGroupSchema), auditLog('INTERVIEW_GROUP_CREATE', 'interview_group'), async (req, res, next) => {
    try {
        const group = await interviewGroupService.create({
            tenantId: req.tenantId!,
            driveId: req.body.driveId,
            companyId: req.body.companyId,
            name: req.body.name,
            groupType: req.body.groupType,
            scheduledAt: req.body.scheduledAt,
            scheduledEndAt: req.body.scheduledEndAt,
            durationMinutes: req.body.durationMinutes,
            timezone: req.body.timezone,
            format: req.body.format,
            hostUserId: req.body.hostUserId,
            instructions: req.body.instructions,
            internalNotes: req.body.internalNotes,
            recordingConsentMode: req.body.recordingConsentMode,
            createdBy: req.user!.$id,
        });
        sendCreated(res, group);
    } catch (error) {
        next(error);
    }
});

router.get('/', requireAuthenticated, async (req, res, next) => {
    try {
        const { page, limit } = parsePagination(req);
        const driveId = req.query.driveId as string;
        if (!driveId) {
            sendPaginated(res, [], 0, page, limit);
            return;
        }
        const result = await interviewGroupService.listByDrive(req.tenantId!, driveId, page, limit);
        sendPaginated(res, result.groups, result.total, page, limit);
    } catch (error) {
        next(error);
    }
});

router.get('/:id', requireAuthenticated, async (req, res, next) => {
    try {
        const groupId = String(req.params.id);
        const group = await interviewGroupService.getById(groupId, req.tenantId!);
        const members = await interviewGroupService.listMembersByGroup(req.tenantId!, groupId);
        sendSuccess(res, { group, members });
    } catch (error) {
        next(error);
    }
});

router.post('/:id/members', requireTPOOrCompany, validate(createInterviewGroupMemberSchema), auditLog('INTERVIEW_GROUP_MEMBER_ADD', 'interview_group_member'), async (req, res, next) => {
    try {
        const groupId = String(req.params.id);
        const member = await interviewGroupService.addMember({
            tenantId: req.tenantId!,
            groupId,
            pipelineId: req.body.pipelineId,
            roundId: req.body.roundId,
            interviewId: req.body.interviewId,
            applicationId: req.body.applicationId,
            driveId: req.body.driveId,
            studentId: req.body.studentId,
            companyId: req.body.companyId,
            displayName: req.body.displayName,
            seatLabel: req.body.seatLabel,
            status: req.body.status,
            individualOutcome: req.body.individualOutcome,
            feedbackStatus: req.body.feedbackStatus,
            candidateInstructions: req.body.candidateInstructions,
            metadataJson: req.body.metadataJson,
        });
        sendCreated(res, member);
    } catch (error) {
        next(error);
    }
});

router.delete('/:id/members/:memberId', requireTPOOrCompany, auditLog('INTERVIEW_GROUP_MEMBER_REMOVE', 'interview_group_member'), async (req, res, next) => {
    try {
        const memberId = String(req.params.memberId);
        const member = await interviewGroupService.removeMember(memberId, req.tenantId!);
        sendSuccess(res, member);
    } catch (error) {
        next(error);
    }
});

router.post('/:id/complete', requireTPOOrCompany, auditLog('INTERVIEW_GROUP_COMPLETE', 'interview_group'), async (req, res, next) => {
    try {
        const groupId = String(req.params.id);
        const group = await interviewGroupService.complete(groupId, req.tenantId!);
        sendSuccess(res, group);
    } catch (error) {
        next(error);
    }
});

export default router;
