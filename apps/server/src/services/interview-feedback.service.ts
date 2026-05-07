import { databases } from '../config/appwrite';
import { env } from '../config/env';
import { ID, Query } from 'node-appwrite';
import { NotFoundError, ConflictError } from '../utils/errors';
import {
    InterviewFeedback,
    InterviewFeedbackLifecycleStatus,
    InterviewFeedbackRecommendation,
    InterviewRoundOutcomeVote,
    InterviewFeedbackVisibility,
} from '@careernest/shared';

export interface CreateInterviewFeedbackInput {
    tenantId: string;
    pipelineId: string;
    roundId: string;
    interviewId: string;
    groupId?: string;
    groupMemberId?: string;
    applicationId: string;
    driveId: string;
    studentId: string;
    companyId: string;
    participantId: string;
    evaluatorName: string;
    status: InterviewFeedbackLifecycleStatus;
    recommendation: InterviewFeedbackRecommendation;
    roundOutcomeVote: InterviewRoundOutcomeVote;
    criteriaSnapshotJson: string;
    ratingsJson: string;
    visibility: InterviewFeedbackVisibility;
    evaluatorUserId?: string;
    overallScore?: number;
    liveRatingsDraftJson?: string;
    privateNotes?: string;
    summary?: string;
    strengths?: string;
    concerns?: string;
}

export type UpdateInterviewFeedbackInput = Partial<{
    status: InterviewFeedbackLifecycleStatus;
    recommendation: InterviewFeedbackRecommendation;
    roundOutcomeVote: InterviewRoundOutcomeVote;
    overallScore: number;
    criteriaSnapshotJson: string;
    ratingsJson: string;
    liveRatingsDraftJson: string;
    privateNotes: string;
    summary: string;
    strengths: string;
    concerns: string;
    visibility: InterviewFeedbackVisibility;
    submittedAt: string;
    lockedAt: string;
    reopenedBy: string;
    reopenedAt: string;
}>;

export class InterviewFeedbackService {
    private readonly databaseId = env.APPWRITE_DATABASE_ID;
    private readonly collectionId = env.COLLECTION_INTERVIEW_FEEDBACK;

    async create(data: CreateInterviewFeedbackInput) {
        const existing = await this.findByRoundAndEvaluator(data.tenantId, data.roundId, data.evaluatorUserId || '', data.participantId);
        if (existing) {
            throw new ConflictError('Feedback already exists for this evaluator and round');
        }

        const feedbackId = ID.unique();
        const feedback = await databases.createDocument(
            this.databaseId,
            this.collectionId,
            feedbackId,
            {
                tenantId: data.tenantId,
                pipelineId: data.pipelineId,
                roundId: data.roundId,
                interviewId: data.interviewId,
                groupId: data.groupId || '',
                groupMemberId: data.groupMemberId || '',
                applicationId: data.applicationId,
                driveId: data.driveId,
                studentId: data.studentId,
                companyId: data.companyId,
                participantId: data.participantId,
                evaluatorUserId: data.evaluatorUserId || '',
                evaluatorName: data.evaluatorName,
                status: data.status,
                recommendation: data.recommendation,
                roundOutcomeVote: data.roundOutcomeVote,
                overallScore: data.overallScore ?? null,
                criteriaSnapshotJson: data.criteriaSnapshotJson,
                ratingsJson: data.ratingsJson,
                liveRatingsDraftJson: data.liveRatingsDraftJson || '',
                privateNotes: data.privateNotes || '',
                summary: data.summary || '',
                strengths: data.strengths || '',
                concerns: data.concerns || '',
                visibility: data.visibility,
                submittedAt: data.status === 'submitted' ? new Date().toISOString() : '',
                lockedAt: '',
                reopenedBy: '',
                reopenedAt: '',
                version: 1,
            },
        );

        return feedback as unknown as InterviewFeedback;
    }

    async getById(feedbackId: string, tenantId?: string) {
        try {
            const feedback = await databases.getDocument(this.databaseId, this.collectionId, feedbackId) as unknown as InterviewFeedback;
            if (tenantId && feedback.tenantId !== tenantId) {
                throw new NotFoundError('Interview feedback');
            }
            return feedback;
        } catch {
            throw new NotFoundError('Interview feedback');
        }
    }

    async findByRoundAndEvaluator(tenantId: string, roundId: string, evaluatorUserId: string, participantId: string) {
        const queries = [
            Query.equal('tenantId', tenantId),
            Query.equal('roundId', roundId),
            Query.limit(1),
        ];

        if (evaluatorUserId) {
            queries.push(Query.equal('evaluatorUserId', evaluatorUserId));
        } else {
            queries.push(Query.equal('participantId', participantId));
        }

        const result = await databases.listDocuments(this.databaseId, this.collectionId, queries);
        return result.total > 0 ? (result.documents[0] as unknown as InterviewFeedback) : null;
    }

    async listByRound(tenantId: string, roundId: string) {
        const result = await databases.listDocuments(this.databaseId, this.collectionId, [
            Query.equal('tenantId', tenantId),
            Query.equal('roundId', roundId),
        ]);
        return result.documents as unknown as InterviewFeedback[];
    }

    async listByEvaluator(tenantId: string, evaluatorUserId: string) {
        const result = await databases.listDocuments(this.databaseId, this.collectionId, [
            Query.equal('tenantId', tenantId),
            Query.equal('evaluatorUserId', evaluatorUserId),
        ]);
        return result.documents as unknown as InterviewFeedback[];
    }

    async update(feedbackId: string, tenantId: string, data: UpdateInterviewFeedbackInput, expectedVersion?: number) {
        const feedback = await this.getById(feedbackId, tenantId);
        const currentVersion = Number((feedback.version ?? 1) as number);

        if (expectedVersion !== undefined && expectedVersion !== currentVersion) {
            throw new ConflictError('Interview feedback has been modified. Retry the operation.');
        }

        const updateData: Record<string, unknown> = { ...data, version: currentVersion + 1 };
        const updated = await databases.updateDocument(this.databaseId, this.collectionId, feedbackId, updateData);
        return updated as unknown as InterviewFeedback;
    }

    /**
     * Submit feedback (transition from draft to submitted).
     * When feedback status changes to 'submitted', increment the submittedFeedbackCount on the round.
     */
    async submitFeedback(feedbackId: string, tenantId: string, userId: string) {
        const feedback = await this.getById(feedbackId, tenantId);

        if (feedback.status !== 'draft' && feedback.status !== 'reopened') {
            throw new ConflictError(
                `Cannot submit feedback in '${feedback.status}' status`
            );
        }

        // Update feedback to submitted
        const updated = await this.update(feedbackId, tenantId, {
            status: 'submitted',
            submittedAt: new Date().toISOString(),
        });

        return updated;
    }

    /**
     * Reopen feedback (transition from submitted to reopened for edit).
     */
    async reopenFeedback(feedbackId: string, tenantId: string, userId: string, reason: string = '') {
        const feedback = await this.getById(feedbackId, tenantId);

        if (feedback.status !== 'submitted') {
            throw new ConflictError(
                'Can only reopen feedback that has been submitted'
            );
        }

        // Update feedback to reopened
        const updated = await this.update(feedbackId, tenantId, {
            status: 'reopened',
            reopenedBy: userId,
            reopenedAt: new Date().toISOString(),
        });

        return updated;
    }

    /**
     * Get all feedback submissions for a round with their statuses.
     */
    async getRoundFeedbackSummary(tenantId: string, roundId: string) {
        const allFeedback = await this.listByRound(tenantId, roundId);

        const summary = {
            total: allFeedback.length,
            submitted: 0,
            draft: 0,
            reopened: 0,
            overridden: 0,
            void: 0,
            feedbackItems: allFeedback,
        };

        for (const item of allFeedback) {
            switch (item.status) {
                case 'submitted':
                    summary.submitted++;
                    break;
                case 'draft':
                    summary.draft++;
                    break;
                case 'reopened':
                    summary.reopened++;
                    break;
                case 'overridden':
                    summary.overridden++;
                    break;
                case 'void':
                    summary.void++;
                    break;
            }
        }

        return summary;
    }

    /**
     * Calculate aggregate feedback for a round.
     * Returns: average rating, recommendation votes, outcome votes.
     */
    async getAggregatedFeedback(tenantId: string, roundId: string) {
        const feedback = await this.listByRound(tenantId, roundId);
        const submitted = feedback.filter(f => f.status === 'submitted');

        if (submitted.length === 0) {
            return {
                averageScore: 0,
                recommendationVotes: { strong_yes: 0, yes: 0, mixed: 0, no: 0, strong_no: 0, hold: 0 },
                outcomeVotes: { pass: 0, fail: 0, hold: 0 },
            };
        }

        // Calculate average score
        let totalScore = 0;
        const recommendationVotes: Record<string, number> = {
            strong_yes: 0,
            yes: 0,
            mixed: 0,
            no: 0,
            strong_no: 0,
            hold: 0,
        };
        const outcomeVotes: Record<string, number> = {
            pass: 0,
            fail: 0,
            hold: 0,
        };

        for (const item of submitted) {
            if (item.overallScore !== undefined && item.overallScore !== null) {
                totalScore += item.overallScore;
            }
            if (item.recommendation && recommendationVotes[item.recommendation] !== undefined) {
                recommendationVotes[item.recommendation]++;
            }
            if (item.roundOutcomeVote && outcomeVotes[item.roundOutcomeVote] !== undefined) {
                outcomeVotes[item.roundOutcomeVote]++;
            }
        }

        return {
            averageScore: submitted.length > 0 ? totalScore / submitted.length : 0,
            recommendationVotes,
            outcomeVotes,
        };
    }

    /**
     * Calculate the final round outcome based on feedback votes.
     * Logic: If majority votes pass, outcome is 'pass'. Otherwise 'fail'.
     * Can be overridden by a hold vote if any evaluator votes hold.
     */
    async determineFinalOutcome(tenantId: string, roundId: string): Promise<'pass' | 'fail' | 'hold'> {
        const aggregated = await this.getAggregatedFeedback(tenantId, roundId);

        const { pass = 0, fail = 0, hold = 0 } = aggregated.outcomeVotes;

        // If any hold votes, return hold
        if (hold > 0) {
            return 'hold';
        }

        // Otherwise, majority vote wins
        return pass > fail ? 'pass' : 'fail';
    }
}

export const interviewFeedbackService = new InterviewFeedbackService();
