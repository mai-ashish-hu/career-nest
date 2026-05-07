import { databases } from '../config/appwrite';
import { env } from '../config/env';
import { ID, Query } from 'node-appwrite';
import { NotFoundError, ConflictError } from '../utils/errors';
import {
    InterviewParticipant,
    InterviewParticipantRole,
    InterviewParticipantRoomPermission,
    InterviewParticipantAttendanceStatus,
} from '@careernest/shared';

export interface CreateInterviewParticipantInput {
    tenantId: string;
    pipelineId: string;
    roundId: string;
    interviewId: string;
    applicationId: string;
    driveId: string;
    companyId: string;
    displayName: string;
    role: InterviewParticipantRole;
    roomPermission: InterviewParticipantRoomPermission;
    isRequired: boolean;
    isEvaluator: boolean;
    feedbackRequired: boolean;
    canViewPrivatePanelChat: boolean;
    canViewOtherCandidates: boolean;
    attendanceStatus: InterviewParticipantAttendanceStatus;
    userId?: string;
    externalEmail?: string;
    studentId?: string;
    groupId?: string;
    groupMemberId?: string;
    invitedAt?: string;
    respondedAt?: string;
    firstJoinedAt?: string;
    lastLeftAt?: string;
    lastSeenAt?: string;
    agoraUid?: number;
    ablyClientId?: string;
    inviteTokenHash?: string;
    metadataJson?: string;
}

export type UpdateInterviewParticipantInput = Partial<{
    displayName: string;
    role: InterviewParticipantRole;
    roomPermission: InterviewParticipantRoomPermission;
    isRequired: boolean;
    isEvaluator: boolean;
    feedbackRequired: boolean;
    canViewPrivatePanelChat: boolean;
    canViewOtherCandidates: boolean;
    attendanceStatus: InterviewParticipantAttendanceStatus;
    invitedAt: string;
    respondedAt: string;
    firstJoinedAt: string;
    lastLeftAt: string;
    lastSeenAt: string;
    agoraUid: number;
    ablyClientId: string;
    inviteTokenHash: string;
    metadataJson: string;
    userId: string;
    externalEmail: string;
    studentId: string;
    groupId: string;
    groupMemberId: string;
}>;

export class InterviewParticipantService {
    private readonly databaseId = env.APPWRITE_DATABASE_ID;
    private readonly collectionId = env.COLLECTION_INTERVIEW_PARTICIPANTS;

    async create(data: CreateInterviewParticipantInput) {
        if (data.userId) {
            const existing = await this.findByInterviewAndUser(data.tenantId, data.interviewId, data.userId);
            if (existing) {
                throw new ConflictError('Participant already exists for this interview and user');
            }
        }

        const participantId = ID.unique();
        const participant = await databases.createDocument(
            this.databaseId,
            this.collectionId,
            participantId,
            {
                tenantId: data.tenantId,
                pipelineId: data.pipelineId,
                roundId: data.roundId,
                interviewId: data.interviewId,
                applicationId: data.applicationId,
                driveId: data.driveId,
                companyId: data.companyId,
                studentId: data.studentId || '',
                userId: data.userId || '',
                externalEmail: data.externalEmail || '',
                displayName: data.displayName,
                role: data.role,
                roomPermission: data.roomPermission,
                isRequired: data.isRequired,
                isEvaluator: data.isEvaluator,
                feedbackRequired: data.feedbackRequired,
                canViewPrivatePanelChat: data.canViewPrivatePanelChat,
                canViewOtherCandidates: data.canViewOtherCandidates,
                attendanceStatus: data.attendanceStatus,
                invitedAt: data.invitedAt || '',
                respondedAt: data.respondedAt || '',
                firstJoinedAt: data.firstJoinedAt || '',
                lastLeftAt: data.lastLeftAt || '',
                lastSeenAt: data.lastSeenAt || '',
                agoraUid: data.agoraUid ?? null,
                ablyClientId: data.ablyClientId || '',
                inviteTokenHash: data.inviteTokenHash || '',
                metadataJson: data.metadataJson || '',
                groupId: data.groupId || '',
                groupMemberId: data.groupMemberId || '',
            },
        );

        return participant as unknown as InterviewParticipant;
    }

    async getById(participantId: string, tenantId?: string) {
        try {
            const participant = await databases.getDocument(this.databaseId, this.collectionId, participantId) as unknown as InterviewParticipant;
            if (tenantId && participant.tenantId !== tenantId) {
                throw new NotFoundError('Interview participant');
            }
            return participant;
        } catch {
            throw new NotFoundError('Interview participant');
        }
    }

    async findByInterviewAndUser(tenantId: string, interviewId: string, userId: string) {
        if (!userId) return null;

        const result = await databases.listDocuments(this.databaseId, this.collectionId, [
            Query.equal('tenantId', tenantId),
            Query.equal('interviewId', interviewId),
            Query.equal('userId', userId),
            Query.limit(1),
        ]);
        return result.total > 0 ? (result.documents[0] as unknown as InterviewParticipant) : null;
    }

    async listByInterview(tenantId: string, interviewId: string) {
        const result = await databases.listDocuments(this.databaseId, this.collectionId, [
            Query.equal('tenantId', tenantId),
            Query.equal('interviewId', interviewId),
        ]);
        return result.documents as unknown as InterviewParticipant[];
    }

    async listByRound(tenantId: string, roundId: string) {
        const result = await databases.listDocuments(this.databaseId, this.collectionId, [
            Query.equal('tenantId', tenantId),
            Query.equal('roundId', roundId),
        ]);
        return result.documents as unknown as InterviewParticipant[];
    }

    async update(participantId: string, tenantId: string, data: UpdateInterviewParticipantInput) {
        await this.getById(participantId, tenantId);
        const updated = await databases.updateDocument(this.databaseId, this.collectionId, participantId, data as Record<string, unknown>);
        return updated as unknown as InterviewParticipant;
    }

    async delete(participantId: string, tenantId: string) {
        const participant = await this.getById(participantId, tenantId);
        await databases.deleteDocument(this.databaseId, this.collectionId, participantId);
        return participant;
    }
}

export const interviewParticipantService = new InterviewParticipantService();
