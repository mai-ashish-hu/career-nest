import { databases } from '../config/appwrite';
import { env } from '../config/env';
import logger from '../config/logger';
import { jobQueue } from './queue';
import { ID, Query } from 'node-appwrite';
import { InterviewAnalyticsSnapshot } from '@careernest/shared';

const ANALYTICS_SNAPSHOT_INTERVAL_MS = 24 * 60 * 60 * 1000; // daily

interface InterviewAnalyticsSnapshotJobData {
    tenantId: string;
    companyId?: string;
}

function buildAnalyticsQueries(tenantId: string, companyId?: string) {
    const queries = [Query.equal('tenantId', tenantId), Query.limit(1)];
    if (companyId) {
        queries.push(Query.equal('companyId', companyId));
    }
    return queries;
}

async function countDocuments(collectionId: string, tenantId: string, companyId?: string) {
    const result = await databases.listDocuments(env.APPWRITE_DATABASE_ID, collectionId, buildAnalyticsQueries(tenantId, companyId));
    return result.total || 0;
}

async function countPendingFeedback(tenantId: string, companyId?: string) {
    const draftCount = await databases.listDocuments(env.APPWRITE_DATABASE_ID, env.COLLECTION_INTERVIEW_FEEDBACK, [
        Query.equal('tenantId', tenantId),
        Query.equal('status', 'draft'),
        Query.limit(1),
        ...(companyId ? [Query.equal('companyId', companyId)] : []),
    ]);

    const reopenedCount = await databases.listDocuments(env.APPWRITE_DATABASE_ID, env.COLLECTION_INTERVIEW_FEEDBACK, [
        Query.equal('tenantId', tenantId),
        Query.equal('status', 'reopened'),
        Query.limit(1),
        ...(companyId ? [Query.equal('companyId', companyId)] : []),
    ]);

    return (draftCount.total || 0) + (reopenedCount.total || 0);
}

async function processInterviewAnalyticsSnapshot(data: unknown) {
    const payload = data as InterviewAnalyticsSnapshotJobData;
    const now = new Date();
    const metricDate = now.toISOString().slice(0, 10);
    const periodStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())).toISOString();
    const periodEnd = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1)).toISOString();

    const [pipelines, rounds, interviews, feedbackPending] = await Promise.all([
        countDocuments(env.COLLECTION_INTERVIEW_PIPELINES, payload.tenantId, payload.companyId),
        countDocuments(env.COLLECTION_INTERVIEW_ROUNDS, payload.tenantId, payload.companyId),
        countDocuments(env.COLLECTION_INTERVIEWS, payload.tenantId, payload.companyId),
        countPendingFeedback(payload.tenantId, payload.companyId),
    ]);

    const snapshotId = ID.unique();
    const snapshot: InterviewAnalyticsSnapshot = {
        $id: snapshotId,
        tenantId: payload.tenantId,
        companyId: payload.companyId,
        driveId: undefined,
        snapshotType: 'daily',
        metricDate,
        periodStart,
        periodEnd,
        dimensionsJson: JSON.stringify({ companyId: payload.companyId || null }),
        metricsJson: JSON.stringify({
            pipelines,
            rounds,
            interviews,
            feedbackPending,
        }),
        generatedAt: now.toISOString(),
        version: 1,
        $createdAt: now.toISOString(),
        $updatedAt: now.toISOString(),
    } as InterviewAnalyticsSnapshot;

    await databases.createDocument(env.APPWRITE_DATABASE_ID, env.COLLECTION_INTERVIEW_ANALYTICS_SNAPSHOTS, snapshotId, snapshot);
    logger.info({ tenantId: payload.tenantId, companyId: payload.companyId, pipelines, rounds, interviews, feedbackPending }, 'Interview analytics snapshot generated');
}

export function registerInterviewAnalyticsSnapshotJobs(): void {
    jobQueue.register('interview-analytics-snapshot', processInterviewAnalyticsSnapshot);
}

export async function queueInterviewAnalyticsSnapshot(tenantId: string, companyId?: string): Promise<void> {
    await jobQueue.add('interview-analytics-snapshot', { tenantId, companyId });
}

async function listTenantIds(): Promise<string[]> {
    const tenantIds: string[] = [];
    let offset = 0;
    const pageSize = 100;

    while (true) {
        const result = await databases.listDocuments(env.APPWRITE_DATABASE_ID, env.COLLECTION_TENANTS, [
            Query.limit(pageSize),
            Query.offset(offset),
        ]);

        for (const doc of result.documents as Array<Record<string, unknown>>) {
            if (typeof doc.$id === 'string') {
                tenantIds.push(doc.$id);
            }
        }

        if (result.documents.length < pageSize) break;
        offset += result.documents.length;
    }

    return tenantIds;
}

export function startInterviewAnalyticsSnapshotScheduler(): void {
    const runSnapshotQueue = async () => {
        try {
            const tenantIds = await listTenantIds();
            for (const tenantId of tenantIds) {
                await queueInterviewAnalyticsSnapshot(tenantId).catch((err) => {
                    logger.error({ err, tenantId }, 'Failed to queue interview analytics snapshot for tenant');
                });
            }
        } catch (err) {
            logger.error({ err }, 'Failed to enqueue interview analytics snapshot jobs');
        }
    };

    runSnapshotQueue().catch((err) => {
        logger.error({ err }, 'Failed to enqueue initial interview analytics snapshot jobs');
    });

    setInterval(runSnapshotQueue, ANALYTICS_SNAPSHOT_INTERVAL_MS);
}
