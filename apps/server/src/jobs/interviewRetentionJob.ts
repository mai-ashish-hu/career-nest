import { Query } from 'node-appwrite';
import { databases } from '../config/appwrite';
import { env } from '../config/env';
import logger from '../config/logger';
import { jobQueue } from './queue';

const INTERVIEW_RETENTION_INTERVAL_MS = 24 * 60 * 60 * 1000; // daily
const SESSION_LOG_RETENTION_MS = 90 * 24 * 60 * 60 * 1000; // 90 days
const ANALYTICS_SNAPSHOT_RETENTION_MS = 365 * 24 * 60 * 60 * 1000; // 365 days
const PAGE_SIZE = 100;

async function deleteExpiredDocuments(collectionId: string, ageMs: number, timestampField: string) {
    const nowMs = Date.now();
    let offset = 0;
    let deletedCount = 0;

    while (true) {
        const result = await databases.listDocuments(env.APPWRITE_DATABASE_ID, collectionId, [
            Query.limit(PAGE_SIZE),
            Query.offset(offset),
        ]);

        const docsToDelete = (result.documents as Array<Record<string, unknown>>).filter((doc) => {
            const ts = String(doc[timestampField] || '');
            const ms = Date.parse(ts);
            return Number.isFinite(ms) && nowMs - ms > ageMs;
        });

        if (docsToDelete.length === 0) {
            if (result.documents.length < PAGE_SIZE) break;
            offset += result.documents.length;
            continue;
        }

        await Promise.allSettled(docsToDelete.map(async (doc) => {
            try {
                await databases.deleteDocument(env.APPWRITE_DATABASE_ID, collectionId, String(doc.$id));
                deletedCount += 1;
            } catch (err) {
                logger.warn({ err, collectionId, docId: doc.$id }, 'Failed to delete expired document');
            }
        }));

        if (result.documents.length < PAGE_SIZE) break;
        offset += result.documents.length;
    }

    return deletedCount;
}

async function processInterviewRetentionJob() {
    const sessionLogsDeleted = await deleteExpiredDocuments(env.COLLECTION_INTERVIEW_SESSION_LOGS, SESSION_LOG_RETENTION_MS, '$createdAt');
    const snapshotDeleted = await deleteExpiredDocuments(env.COLLECTION_INTERVIEW_ANALYTICS_SNAPSHOTS, ANALYTICS_SNAPSHOT_RETENTION_MS, 'generatedAt');

    logger.info({ sessionLogsDeleted, snapshotDeleted }, 'Completed interview retention cleanup');
}

export function registerInterviewRetentionJobs(): void {
    jobQueue.register('interview-retention-cleanup', async () => {
        await processInterviewRetentionJob();
    });
}

export function startInterviewRetentionScheduler(): void {
    setInterval(() => {
        jobQueue.add('interview-retention-cleanup', {}).catch((err) => {
            logger.error({ err }, 'Failed to enqueue interview retention cleanup job');
        });
    }, INTERVIEW_RETENTION_INTERVAL_MS);
}
