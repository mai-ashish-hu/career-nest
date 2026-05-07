import { Router } from 'express';
import { authMiddleware } from '../middleware/auth.middleware';
import { tenantMiddleware } from '../middleware/tenant.middleware';
import { requireAuthenticated, requireTPOOrCompany } from '../middleware/role.middleware';
import { requireTenantMatch } from '../middleware/permission.middleware';
import { validate } from '../middleware/validate.middleware';
import { auditLog } from '../middleware/audit.middleware';
import { sendCreated, sendSuccess } from '../utils/response';
import { interviewSchedulingEngineService } from '../services/interview-scheduling-engine.service';
import { generateInterviewSlotsSchema, assignInterviewSlotsSchema } from '../validators/interview-advanced.schema';

const router = Router();
router.use(authMiddleware, tenantMiddleware, requireTenantMatch);

router.post('/slots', requireTPOOrCompany, validate(generateInterviewSlotsSchema), auditLog('INTERVIEW_SCHEDULING_SLOTS', 'interview_scheduling'), async (req, res, next) => {
    try {
        const result = await interviewSchedulingEngineService.generateSlots({
            tenantId: req.tenantId!,
            driveId: req.body.driveId,
            applicationIds: req.body.applicationIds,
            roundType: req.body.roundType,
            durationMinutes: req.body.durationMinutes,
            timezone: req.body.timezone,
            dateRange: req.body.dateRange,
            interviewerRequirements: req.body.interviewerRequirements,
            groupSize: req.body.groupSize,
            bufferMinutes: req.body.bufferMinutes,
            loadBalanceStrategy: req.body.loadBalanceStrategy,
        });
        sendSuccess(res, result);
    } catch (error) {
        next(error);
    }
});

router.post('/assign', requireTPOOrCompany, validate(assignInterviewSlotsSchema), auditLog('INTERVIEW_SCHEDULING_ASSIGN', 'interview_scheduling'), async (req, res, next) => {
    try {
        const batch = await interviewSchedulingEngineService.assign({
            tenantId: req.tenantId!,
            driveId: req.body.driveId,
            companyId: req.body.companyId,
            createdBy: req.user!.$id,
            mode: req.body.mode,
            applicationIds: req.body.applicationIds,
            idempotencyKey: req.body.idempotencyKey,
            slotSummaryJson: req.body.slotSummaryJson,
        });
        sendCreated(res, batch);
    } catch (error) {
        next(error);
    }
});

router.get('/batches/:id', requireTPOOrCompany, async (req, res, next) => {
    try {
        const batchId = String(req.params.id);
        const batch = await interviewSchedulingEngineService.getBatchById(batchId, req.tenantId!);
        sendSuccess(res, batch);
    } catch (error) {
        next(error);
    }
});

export default router;
