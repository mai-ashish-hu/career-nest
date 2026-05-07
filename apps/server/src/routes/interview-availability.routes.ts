import { Router } from 'express';
import { authMiddleware } from '../middleware/auth.middleware';
import { tenantMiddleware } from '../middleware/tenant.middleware';
import { requireAuthenticated, requireTPOOrCompany } from '../middleware/role.middleware';
import { requireTenantMatch } from '../middleware/permission.middleware';
import { validate } from '../middleware/validate.middleware';
import { auditLog } from '../middleware/audit.middleware';
import { sendCreated, sendPaginated, sendSuccess } from '../utils/response';
import { parsePagination } from '../utils/pagination';
import { interviewAvailabilityService } from '../services/interview-availability.service';
import { createInterviewAvailabilitySchema } from '../validators/interview-advanced.schema';

const router = Router();
router.use(authMiddleware, tenantMiddleware, requireTenantMatch);

router.get('/', requireAuthenticated, async (req, res, next) => {
    try {
        const { page, limit } = parsePagination(req);
        const result = await interviewAvailabilityService.listByTenant(req.tenantId!, page, limit);
        sendPaginated(res, result.availabilities, result.total, page, limit);
    } catch (error) {
        next(error);
    }
});

router.post('/', requireTPOOrCompany, validate(createInterviewAvailabilitySchema), auditLog('INTERVIEW_AVAILABILITY_CREATE', 'interview_availability'), async (req, res, next) => {
    try {
        const availability = await interviewAvailabilityService.create({
            tenantId: req.tenantId!,
            companyId: req.body.companyId,
            userId: req.body.userId,
            externalEmail: req.body.externalEmail,
            roleScope: req.body.roleScope,
            availabilityType: req.body.availabilityType,
            weekday: req.body.weekday,
            date: req.body.date,
            startMinute: req.body.startMinute,
            endMinute: req.body.endMinute,
            timezone: req.body.timezone,
            effectiveFrom: req.body.effectiveFrom,
            effectiveTo: req.body.effectiveTo,
            capacity: req.body.capacity,
            source: req.body.source,
            availabilityRulesJson: req.body.availabilityRulesJson,
            updatedBy: req.user!.$id,
        });
        sendCreated(res, availability);
    } catch (error) {
        next(error);
    }
});

router.delete('/:id', requireTPOOrCompany, auditLog('INTERVIEW_AVAILABILITY_DISABLE', 'interview_availability'), async (req, res, next) => {
    try {
        const availabilityId = String(req.params.id);
        const availability = await interviewAvailabilityService.disable(availabilityId, req.tenantId!);
        sendSuccess(res, availability);
    } catch (error) {
        next(error);
    }
});

export default router;
