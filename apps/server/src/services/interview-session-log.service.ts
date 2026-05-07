import { databases } from '../config/appwrite';
import { env } from '../config/env';
import { ID, Query } from 'node-appwrite';
import { NotFoundError } from '../utils/errors';
import { InterviewSessionLog } from '@careernest/shared';

export interface CreateInterviewSessionLogInput {
    tenantId: string;
    pipelineId: string;
    roundId: string;
    interviewId: string;
    roomId: string;
    eventType: string;
    eventAt: string;
    receivedAt: string;
    source: string;
    payloadJson?: string;
    participantId?: string;
    userId?: string;
    groupId?: string;
    sequenceNumber?: number;
}

export class InterviewSessionLogService {
    private readonly databaseId = env.APPWRITE_DATABASE_ID;
    private readonly collectionId = env.COLLECTION_INTERVIEW_SESSION_LOGS;

    async create(data: CreateInterviewSessionLogInput) {
        const logId = ID.unique();
        const log = await databases.createDocument(this.databaseId, this.collectionId, logId, {
            tenantId: data.tenantId,
            pipelineId: data.pipelineId,
            roundId: data.roundId,
            interviewId: data.interviewId,
            roomId: data.roomId,
            eventType: data.eventType,
            eventAt: data.eventAt,
            receivedAt: data.receivedAt,
            source: data.source,
            payloadJson: data.payloadJson || '',
            participantId: data.participantId || '',
            userId: data.userId || '',
            groupId: data.groupId || '',
            sequenceNumber: data.sequenceNumber ?? null,
        });
        return log as unknown as InterviewSessionLog;
    }

    async getById(logId: string, tenantId?: string) {
        try {
            const log = await databases.getDocument(this.databaseId, this.collectionId, logId) as unknown as InterviewSessionLog;
            if (tenantId && log.tenantId !== tenantId) {
                throw new NotFoundError('Interview session log');
            }
            return log;
        } catch {
            throw new NotFoundError('Interview session log');
        }
    }

    async listByInterview(tenantId: string, interviewId: string) {
        const result = await databases.listDocuments(this.databaseId, this.collectionId, [
            Query.equal('tenantId', tenantId),
            Query.equal('interviewId', interviewId),
            Query.orderAsc('eventAt'),
        ]);
        return result.documents as unknown as InterviewSessionLog[];
    }

    async listByRound(tenantId: string, roundId: string) {
        const result = await databases.listDocuments(this.databaseId, this.collectionId, [
            Query.equal('tenantId', tenantId),
            Query.equal('roundId', roundId),
            Query.orderAsc('eventAt'),
        ]);
        return result.documents as unknown as InterviewSessionLog[];
    }
}

export const interviewSessionLogService = new InterviewSessionLogService();
