import { jobQueue } from './queue';
import { analyticsService } from '../services/analytics.service';
import logger from '../config/logger';
import { cache, analyticsCacheKey } from '../utils/cache';

interface AnalyticsRecalcData {
    tenantId: string;
}

export function registerAnalyticsJobs(): void {
    jobQueue.register('recalculate-placement-stats', async (data: unknown) => {
        const { tenantId } = data as AnalyticsRecalcData;
        logger.info({ tenantId }, 'Recalculating placement stats');

        // Invalidate cache first so getPlacementAnalytics recomputes fresh data
        await cache.del(analyticsCacheKey(tenantId));
        await analyticsService.getPlacementAnalytics(tenantId); // warms cache internally

        logger.info({ tenantId }, 'Completed placement stats recalculation');
    });

    logger.info('Analytics jobs registered');
}
