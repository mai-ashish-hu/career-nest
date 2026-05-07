import { databases } from '../config/appwrite';
import { env } from '../config/env';
import logger from '../config/logger';
import { jobQueue } from './queue';
import { InterviewSchedulingBatch } from '@careernest/shared';

interface InterviewSchedulingBatchJobData {
    batchId: string;
    tenantId?: string;
}

async function processInterviewSchedulingBatch(data: unknown) {
    const payload = data as InterviewSchedulingBatchJobData;
    if (!payload.batchId) {
        logger.warn('Interview scheduling batch job missing batchId');
        return;
    }

    let batch: InterviewSchedulingBatch;
    try {
        batch = await databases.getDocument(env.APPWRITE_DATABASE_ID, env.COLLECTION_INTERVIEW_SCHEDULING_BATCHES, payload.batchId) as unknown as InterviewSchedulingBatch;
    } catch (err) {
        logger.error({ err, batchId: payload.batchId }, 'Interview scheduling batch not found');
        return;
    }

    if (payload.tenantId && batch.tenantId !== payload.tenantId) {
        logger.warn({ batchId: payload.batchId, tenantId: payload.tenantId }, 'Interview scheduling batch tenant mismatch');
        return;
    }

    if (batch.status !== 'draft' && batch.status !== 'running') {
        logger.info({ batchId: payload.batchId, status: batch.status }, 'Skipping non-actionable scheduling batch');
        return;
    }

    try {
        await databases.updateDocument(env.APPWRITE_DATABASE_ID, env.COLLECTION_INTERVIEW_SCHEDULING_BATCHES, payload.batchId, {
            status: 'running',
        });

        const slotSummary = batch.slotSummaryJson ? JSON.parse(batch.slotSummaryJson) : null;
        const scheduledCandidates = Array.isArray(slotSummary?.assigned) ? slotSummary.assigned.length : 0;
        const failedCandidates = batch.totalCandidates - scheduledCandidates;

        await databases.updateDocument(env.APPWRITE_DATABASE_ID, env.COLLECTION_INTERVIEW_SCHEDULING_BATCHES, payload.batchId, {
            scheduledCandidates,
            failedCandidates: Math.max(0, failedCandidates),
            status: failedCandidates > 0 ? 'partial_failed' : 'completed',
            completedAt: new Date().toISOString(),
        });

        logger.info({ batchId: payload.batchId, scheduledCandidates, failedCandidates }, 'Interview scheduling batch processed');
    } catch (err) {
        logger.error({ err, batchId: payload.batchId }, 'Failed to process interview scheduling batch');
        try {
            await databases.updateDocument(env.APPWRITE_DATABASE_ID, env.COLLECTION_INTERVIEW_SCHEDULING_BATCHES, payload.batchId, {
                status: 'failed',
                completedAt: new Date().toISOString(),
            });
        } catch {
            // ignore
        }
    }
}

export function registerInterviewSchedulingBatchJobs(): void {
    jobQueue.register('process-interview-scheduling-batch', processInterviewSchedulingBatch);
}

export async function queueInterviewSchedulingBatch(batchId: string, tenantId?: string): Promise<void> {
    await jobQueue.add('process-interview-scheduling-batch', { batchId, tenantId });
}
