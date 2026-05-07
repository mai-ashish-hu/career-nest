import { databases } from '../config/appwrite';
import { env } from '../config/env';
import { ID, Query } from 'node-appwrite';
import { NotFoundError, ConflictError } from '../utils/errors';
import {
    InterviewGroup,
    InterviewGroupMember,
    InterviewGroupStatus,
    InterviewGroupType,
} from '@careernest/shared';

export interface CreateInterviewGroupInput {
    tenantId: string;
    driveId: string;
    companyId: string;
    name: string;
    groupType: InterviewGroupType;
    scheduledAt: string;
    scheduledEndAt?: string;
    durationMinutes: number;
    timezone: string;
    format: 'video_call' | 'in_person' | 'external';
    hostUserId?: string;
    instructions?: string;
    internalNotes?: string;
    recordingConsentMode?: 'disabled' | 'optional' | 'required';
    createdBy: string;
}

export interface CreateInterviewGroupMemberInput {
    tenantId: string;
    groupId: string;
    pipelineId: string;
    roundId: string;
    interviewId: string;
    applicationId: string;
    driveId: string;
    studentId: string;
    companyId: string;
    displayName: string;
    seatLabel?: string;
    status: InterviewGroupMember['status'];
    individualOutcome: InterviewGroupMember['individualOutcome'];
    feedbackStatus: InterviewGroupMember['feedbackStatus'];
    candidateInstructions?: string;
    metadataJson?: string;
}

export class InterviewGroupService {
    private readonly databaseId = env.APPWRITE_DATABASE_ID;
    private readonly groupsCollectionId = env.COLLECTION_INTERVIEW_GROUPS;
    private readonly groupMembersCollectionId = env.COLLECTION_INTERVIEW_GROUP_MEMBERS;

    async create(data: CreateInterviewGroupInput) {
        const groupId = ID.unique();
        const group = await databases.createDocument(this.databaseId, this.groupsCollectionId, groupId, {
            tenantId: data.tenantId,
            driveId: data.driveId,
            companyId: data.companyId,
            name: data.name,
            groupType: data.groupType,
            status: 'draft',
            roomId: `group_${ID.unique()}`,
            scheduledAt: data.scheduledAt,
            scheduledEndAt: data.scheduledEndAt || '',
            durationMinutes: data.durationMinutes,
            timezone: data.timezone,
            format: data.format,
            hostUserId: data.hostUserId || '',
            candidateCount: 0,
            panelCount: 0,
            candidateSummaryJson: '',
            participantSummaryJson: '',
            instructions: data.instructions || '',
            internalNotes: data.internalNotes || '',
            recordingConsentMode: data.recordingConsentMode || 'disabled',
            createdBy: data.createdBy,
            version: 1,
        });
        return group as unknown as InterviewGroup;
    }

    async getById(groupId: string, tenantId?: string) {
        try {
            const group = await databases.getDocument(this.databaseId, this.groupsCollectionId, groupId) as unknown as InterviewGroup;
            if (tenantId && group.tenantId !== tenantId) {
                throw new NotFoundError('Interview group');
            }
            return group;
        } catch {
            throw new NotFoundError('Interview group');
        }
    }

    async listByDrive(tenantId: string, driveId: string, page: number, limit: number) {
        const result = await databases.listDocuments(this.databaseId, this.groupsCollectionId, [
            Query.equal('tenantId', tenantId),
            Query.equal('driveId', driveId),
            Query.limit(limit),
            Query.offset((page - 1) * limit),
            Query.orderDesc('scheduledAt'),
        ]);
        return { groups: result.documents as unknown as InterviewGroup[], total: result.total };
    }

    async addMember(data: CreateInterviewGroupMemberInput) {
        const group = await this.getById(data.groupId, data.tenantId);
        if (!group) {
            throw new NotFoundError('Interview group');
        }

        const existing = await databases.listDocuments(this.databaseId, this.groupMembersCollectionId, [
            Query.equal('tenantId', data.tenantId),
            Query.equal('groupId', data.groupId),
            Query.equal('interviewId', data.interviewId),
            Query.limit(1),
        ]);
        if (existing.total > 0) {
            throw new ConflictError('Group member already exists for this interview');
        }

        const memberId = ID.unique();
        const member = await databases.createDocument(this.databaseId, this.groupMembersCollectionId, memberId, {
            tenantId: data.tenantId,
            groupId: data.groupId,
            pipelineId: data.pipelineId,
            roundId: data.roundId,
            interviewId: data.interviewId,
            applicationId: data.applicationId,
            driveId: data.driveId,
            studentId: data.studentId,
            companyId: data.companyId,
            displayName: data.displayName,
            seatLabel: data.seatLabel || '',
            status: data.status,
            individualOutcome: data.individualOutcome,
            feedbackStatus: data.feedbackStatus,
            candidateInstructions: data.candidateInstructions || '',
            metadataJson: data.metadataJson || '',
        });

        await databases.updateDocument(this.databaseId, this.groupsCollectionId, data.groupId, {
            candidateCount: (group.candidateCount ?? 0) + 1,
            version: (group.version ?? 1) + 1,
        } as unknown as Record<string, unknown>);

        return member as unknown as InterviewGroupMember;
    }

    async listMembersByGroup(tenantId: string, groupId: string) {
        const result = await databases.listDocuments(this.databaseId, this.groupMembersCollectionId, [
            Query.equal('tenantId', tenantId),
            Query.equal('groupId', groupId),
        ]);
        return result.documents as unknown as InterviewGroupMember[];
    }

    async removeMember(memberId: string, tenantId: string) {
        const member = await this.getMemberById(memberId, tenantId);
        await databases.deleteDocument(this.databaseId, this.groupMembersCollectionId, memberId);
        const group = await this.getById(member.groupId, tenantId);
        await databases.updateDocument(this.databaseId, this.groupsCollectionId, member.groupId, {
            candidateCount: Math.max(0, (group.candidateCount ?? 1) - 1),
            version: (group.version ?? 1) + 1,
        } as unknown as Record<string, unknown>);
        return member;
    }

    async getMemberById(memberId: string, tenantId?: string) {
        try {
            const member = await databases.getDocument(this.databaseId, this.groupMembersCollectionId, memberId) as unknown as InterviewGroupMember;
            if (tenantId && member.tenantId !== tenantId) {
                throw new NotFoundError('Interview group member');
            }
            return member;
        } catch {
            throw new NotFoundError('Interview group member');
        }
    }

    async complete(groupId: string, tenantId: string) {
        const group = await this.getById(groupId, tenantId);
        return await databases.updateDocument(this.databaseId, this.groupsCollectionId, groupId, {
            status: 'completed',
            version: (group.version ?? 1) + 1,
        } as unknown as Record<string, unknown>) as unknown as InterviewGroup;
    }
}

export const interviewGroupService = new InterviewGroupService();