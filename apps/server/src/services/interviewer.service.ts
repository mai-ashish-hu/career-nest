import { databases } from '../config/appwrite';
import { env } from '../config/env';
import { ID, Query } from 'node-appwrite';
import { ForbiddenError, NotFoundError } from '../utils/errors';
import { InterviewFeedback, InterviewParticipant, InterviewPipeline, InterviewRound } from '@careernest/shared';
import { interviewPipelineService } from './interview-pipeline.service';
import { interviewRoundService } from './interview-round.service';
import { interviewParticipantService } from './interview-participant.service';
import { interviewFeedbackService } from './interview-feedback.service';

export interface InterviewPrepResult {
    interview: Record<string, unknown>;
    pipeline?: InterviewPipeline;
    round?: InterviewRound;
    participants: InterviewParticipant[];
    feedbackDue: InterviewFeedback[];
}

export class InterviewerService {
    private readonly databaseId = env.APPWRITE_DATABASE_ID;
    private readonly interviewsCollectionId = env.COLLECTION_INTERVIEWS;

    async listInterviews(tenantId: string, userId: string, page: number, limit: number) {
        const participants = await databases.listDocuments(this.databaseId, env.COLLECTION_INTERVIEW_PARTICIPANTS, [
            Query.equal('tenantId', tenantId),
            Query.equal('userId', userId),
            Query.limit(limit),
            Query.offset((page - 1) * limit),
        ]);

        const interviews = await Promise.all(participants.documents.map(async (doc) => {
            try {
                return await databases.getDocument(this.databaseId, this.interviewsCollectionId, String(doc.interviewId));
            } catch {
                return null;
            }
        }));

        return {
            interviews: interviews.filter(Boolean) as Record<string, unknown>[],
            total: participants.total,
        };
    }

    async getInterviewPrep(tenantId: string, interviewId: string, userId: string) {
        const interview = await databases.getDocument(this.databaseId, this.interviewsCollectionId, interviewId) as Record<string, unknown>;
        if (!interview || interview.tenantId !== tenantId) {
            throw new NotFoundError('Interview');
        }
        const assignedParticipant = await interviewParticipantService.findByInterviewAndUser(tenantId, interviewId, userId);
        if (!assignedParticipant) {
            throw new ForbiddenError('You are not assigned to this interview');
        }

        const pipeline = interview.pipelineId ? await interviewPipelineService.getById(String(interview.pipelineId), tenantId) : undefined;
        const round = interview.roundId ? await interviewRoundService.getById(String(interview.roundId), tenantId) : undefined;
        const participants = await interviewParticipantService.listByInterview(tenantId, interviewId);
        const feedbackDue = await interviewFeedbackService.listByRound(tenantId, String(interview.roundId || ''));

        return {
            interview,
            pipeline,
            round,
            participants,
            feedbackDue,
        } as InterviewPrepResult;
    }

    async listFeedbackDue(tenantId: string, userId: string, page: number, limit: number) {
        const result = await databases.listDocuments(this.databaseId, env.COLLECTION_INTERVIEW_FEEDBACK, [
            Query.equal('tenantId', tenantId),
            Query.equal('evaluatorUserId', userId),
            Query.limit(limit),
            Query.offset((page - 1) * limit),
        ]);

        const due = (result.documents as unknown as InterviewFeedback[]).filter((feedback) => feedback.status !== 'submitted');
        return { feedbackDue: due, total: result.total };
    }

    async saveLiveScoreDraft(tenantId: string, interviewId: string, roundId: string, participantId: string, userId: string, data: { ratings: unknown; privateNotes?: string; clientVersion?: number }) {
        const interview = await databases.getDocument(this.databaseId, this.interviewsCollectionId, interviewId) as Record<string, unknown>;
        if (!interview || interview.tenantId !== tenantId || String(interview.roundId || '') !== roundId) {
            throw new NotFoundError('Interview');
        }
        const assignedParticipant = await interviewParticipantService.findByInterviewAndUser(tenantId, interviewId, userId);
        if (!assignedParticipant || assignedParticipant.$id !== participantId) {
            throw new ForbiddenError('You are not assigned to score this interview');
        }
        const round = roundId ? await interviewRoundService.getById(roundId, tenantId) : undefined;
        const existing = await interviewFeedbackService.findByRoundAndEvaluator(tenantId, roundId, userId, participantId);
        if (existing) {
            return await interviewFeedbackService.update(existing.$id, tenantId, {
                liveRatingsDraftJson: JSON.stringify(data.ratings),
                privateNotes: data.privateNotes || existing.privateNotes || '',
            }, existing.version);
        }

        return await interviewFeedbackService.create({
            tenantId,
            pipelineId: String(interview.pipelineId || round?.pipelineId || ''),
            roundId,
            interviewId,
            groupId: String(interview.groupId || round?.groupId || ''),
            groupMemberId: String(interview.groupMemberId || round?.groupMemberId || ''),
            applicationId: String(interview.applicationId || round?.applicationId || ''),
            driveId: String(interview.driveId || round?.driveId || ''),
            studentId: String(interview.studentId || round?.studentId || ''),
            companyId: String(interview.companyId || round?.companyId || ''),
            participantId,
            evaluatorName: assignedParticipant.displayName || 'Live scorer',
            status: 'draft',
            recommendation: 'mixed',
            roundOutcomeVote: 'hold',
            criteriaSnapshotJson: '[]',
            ratingsJson: JSON.stringify({}),
            visibility: 'internal',
            evaluatorUserId: userId,
            liveRatingsDraftJson: JSON.stringify(data.ratings),
            privateNotes: data.privateNotes || '',
        });
    }
}

export const interviewerService = new InterviewerService();
