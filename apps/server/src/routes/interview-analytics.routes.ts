import { Router } from 'express';
import { authMiddleware } from '../middleware/auth.middleware';
import { tenantMiddleware } from '../middleware/tenant.middleware';
import { requireAuthenticated, requireTPOOrCompany } from '../middleware/role.middleware';
import { requireTenantMatch } from '../middleware/permission.middleware';
import { sendSuccess } from '../utils/response';
import { interviewAnalyticsService } from '../services/interview-analytics.service';

const router = Router();
router.use(authMiddleware, tenantMiddleware, requireTenantMatch);

router.get('/funnel', requireTPOOrCompany, async (req, res, next) => {
    try {
        const result = await interviewAnalyticsService.getFunnel(req.tenantId!, req.query.companyId as string | undefined);
        sendSuccess(res, result);
    } catch (error) {
        next(error);
    }
});

router.get('/rounds', requireTPOOrCompany, async (req, res, next) => {
    try {
        const result = await interviewAnalyticsService.getRounds(req.tenantId!, req.query.companyId as string | undefined);
        sendSuccess(res, result);
    } catch (error) {
        next(error);
    }
});

router.get('/interviewers', requireTPOOrCompany, async (req, res, next) => {
    try {
        const result = await interviewAnalyticsService.getInterviewers(req.tenantId!, req.query.companyId as string | undefined);
        sendSuccess(res, result);
    } catch (error) {
        next(error);
    }
});

router.get('/time-to-hire', requireTPOOrCompany, async (req, res, next) => {
    try {
        const result = await interviewAnalyticsService.getTimeToHire(req.tenantId!, req.query.companyId as string | undefined);
        sendSuccess(res, result);
    } catch (error) {
        next(error);
    }
});

export default router;
