import { Query } from 'node-appwrite';
import { jobQueue } from './queue';
import { databases } from '../config/appwrite';
import { env } from '../config/env';
import logger from '../config/logger';
import { interviewSessionLogService } from '../services/interview-session-log.service';

const INTERVIEW_MAINTENANCE_INTERVAL_MS = 10 * 60 * 1000; // 10 minutes
const NO_SHOW_GRACE_MS = 30 * 60 * 1000; // 30 minutes after scheduled start
const AUTO_EXPIRE_GRACE_MS = 15 * 60 * 1000; // 15 minutes after scheduled end
const BATCH_SIZE = 100;

interface InterviewMaintenanceJobData {
    tenantId?: string;
}

async function processInterviewMaintenanceJob(data: unknown) {
    const payload = data as InterviewMaintenanceJobData;
    const now = new Date();
    const cutoff = new Date(now.getTime() - NO_SHOW_GRACE_MS).toISOString();

    const queries = [
        Query.equal('status', 'scheduled'),
        Query.lessThanEqual('scheduledAt', cutoff),
        Query.limit(BATCH_SIZE),
    ];

    if (payload.tenantId) {
        queries.unshift(Query.equal('tenantId', payload.tenantId));
    }

    const result = await databases.listDocuments(env.APPWRITE_DATABASE_ID, env.COLLECTION_INTERVIEWS, queries);
    const interviews = result.documents as Array<Record<string, unknown>>;

    await Promise.allSettled(interviews.map(async (interview) => {
        try {
            const interviewId = String(interview.$id);
            const tenantId = String(interview.tenantId || '');
            const scheduledAt = new Date(String(interview.scheduledAt || ''));
            const durationMinutes = Number(interview.durationMinutes || 60);
            const scheduledEnd = scheduledAt.getTime() + durationMinutes * 60000;
            const nowMs = now.getTime();

            const logs = await interviewSessionLogService.listByInterview(tenantId, interviewId);
            const hasJoined = logs.some((log) => String(log.eventType).startsWith('participant_joined') || String(log.eventType) === 'session_started');

            if (!hasJoined && nowMs > scheduledAt.getTime() + NO_SHOW_GRACE_MS) {
                await databases.updateDocument(env.APPWRITE_DATABASE_ID, env.COLLECTION_INTERVIEWS, interviewId, {
                    status: 'no_show',
                    endedAt: new Date().toISOString(),
                });
                await interviewSessionLogService.create({
                    tenantId,
                    pipelineId: String(interview.pipelineId || ''),
                    roundId: String(interview.roundId || ''),
                    interviewId,
                    roomId: String(interview.roomId || ''),
                    eventType: 'no_show_marked',
                    eventAt: new Date().toISOString(),
                    receivedAt: new Date().toISOString(),
                    source: 'system_job',
                    payloadJson: JSON.stringify({ reason: 'candidate_no_show' }),
                });
                return;
            }

            if (nowMs > scheduledEnd + AUTO_EXPIRE_GRACE_MS) {
                await databases.updateDocument(env.APPWRITE_DATABASE_ID, env.COLLECTION_INTERVIEWS, interviewId, {
                    status: 'completed',
                    endedAt: new Date(scheduledEnd + AUTO_EXPIRE_GRACE_MS).toISOString(),
                });
                await interviewSessionLogService.create({
                    tenantId,
                    pipelineId: String(interview.pipelineId || ''),
                    roundId: String(interview.roundId || ''),
                    interviewId,
                    roomId: String(interview.roomId || ''),
                    eventType: 'session_auto_expired',
                    eventAt: new Date().toISOString(),
                    receivedAt: new Date().toISOString(),
                    source: 'system_job',
                    payloadJson: JSON.stringify({ reason: 'auto_expire' }),
                });
            }
        } catch (err) {
            logger.error({ err, interview }, 'Interview maintenance job failed for interview');
        }
    }));
}

export function registerInterviewSessionJobs(): void {
    jobQueue.register('interview-maintenance', processInterviewMaintenanceJob);
}

export function startInterviewSessionScheduler(): void {
    setInterval(() => {
        jobQueue.add('interview-maintenance', {}).catch((err) => {
            logger.error({ err }, 'Failed to enqueue interview maintenance job');
        });
    }, INTERVIEW_MAINTENANCE_INTERVAL_MS);
}
