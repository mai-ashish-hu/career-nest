import { databases } from '../config/appwrite';
import { env } from '../config/env';
import { ID, Query } from 'node-appwrite';
import { NotFoundError, ConflictError } from '../utils/errors';
import { InterviewRound, InterviewRoundStatus, InterviewRoundOutcome, InterviewRoundType } from '@careernest/shared';

export interface CreateInterviewRoundInput {
    tenantId: string;
    pipelineId: string;
    applicationId: string;
    driveId: string;
    studentId: string;
    companyId: string;
    sequence: number;
    name: string;
    type: InterviewRoundType;
    status: InterviewRoundStatus;
    outcome?: InterviewRoundOutcome;
    isGroupRound?: boolean;
    version?: number;
}

export type UpdateInterviewRoundInput = Partial<{
    name: string;
    type: InterviewRoundType;
    status: InterviewRoundStatus;
    outcome: InterviewRoundOutcome;
    format: string;
    groupId: string;
    groupMemberId: string;
    isGroupRound: boolean;
    preparationNotes: string;
    scheduledInterviewId: string;
    scheduledAt: string;
    durationMinutes: number;
    timezone: string;
    scorecardTemplateId: string;
    scorecardSnapshotJson: string;
    scorecardSnapshotVersion: number;
    scorecardSnapshotAt: string;
    scorecardSnapshotStatus: 'current' | 'legacy_missing';
    plannedScorecardTemplateId: string;
    plannedScorecardTemplateVersion: number;
    requiredFeedbackCount: number;
    submittedFeedbackCount: number;
    feedbackDueAt: string;
    autoAdvance: boolean;
    decisionBy: string;
    decisionAt: string;
    notes: string;
    candidateInstructions: string;
}>;

export class InterviewRoundService {
    private readonly databaseId = env.APPWRITE_DATABASE_ID;
    private readonly collectionId = env.COLLECTION_INTERVIEW_ROUNDS;

    async create(data: CreateInterviewRoundInput) {
        const existing = await this.findByPipelineAndSequence(data.tenantId, data.pipelineId, data.sequence);
        if (existing) {
            throw new ConflictError('Interview round sequence already exists for this pipeline');
        }

        const now = new Date().toISOString();
        const roundId = ID.unique();
        const round = await databases.createDocument(
            this.databaseId,
            this.collectionId,
            roundId,
            {
                tenantId: data.tenantId,
                pipelineId: data.pipelineId,
                applicationId: data.applicationId,
                driveId: data.driveId,
                studentId: data.studentId,
                companyId: data.companyId,
                sequence: data.sequence,
                name: data.name,
                type: data.type,
                status: data.status,
                outcome: data.outcome ?? 'pending',
                isGroupRound: data.isGroupRound ?? false,
                preparationNotes: '',
                requiredFeedbackCount: 0,
                submittedFeedbackCount: 0,
                autoAdvance: false,
                version: data.version ?? 1,
            },
        );

        return round as unknown as InterviewRound;
    }

    async getById(roundId: string, tenantId?: string) {
        try {
            const round = await databases.getDocument(this.databaseId, this.collectionId, roundId) as unknown as InterviewRound;
            if (tenantId && round.tenantId !== tenantId) {
                throw new NotFoundError('Interview round');
            }
            return round;
        } catch {
            throw new NotFoundError('Interview round');
        }
    }

    async findByPipelineAndSequence(tenantId: string, pipelineId: string, sequence: number) {
        const result = await databases.listDocuments(this.databaseId, this.collectionId, [
            Query.equal('tenantId', tenantId),
            Query.equal('pipelineId', pipelineId),
            Query.equal('sequence', sequence),
            Query.limit(1),
        ]);

        return result.total > 0 ? (result.documents[0] as unknown as InterviewRound) : null;
    }

    async listByPipeline(tenantId: string, pipelineId: string) {
        const result = await databases.listDocuments(this.databaseId, this.collectionId, [
            Query.equal('tenantId', tenantId),
            Query.equal('pipelineId', pipelineId),
            Query.orderAsc('sequence'),
        ]);
        return result.documents as unknown as InterviewRound[];
    }

    async update(roundId: string, tenantId: string, data: UpdateInterviewRoundInput, expectedVersion?: number) {
        const round = await this.getById(roundId, tenantId);
        const currentVersion = Number((round.version ?? 1) as number);

        if (expectedVersion !== undefined && expectedVersion !== currentVersion) {
            throw new ConflictError('Interview round has been modified. Retry the operation.');
        }

        const updateData: Record<string, unknown> = { ...data, version: currentVersion + 1 };
        const updated = await databases.updateDocument(this.databaseId, this.collectionId, roundId, updateData as unknown as Record<string, unknown>);
        return updated as unknown as InterviewRound;
    }

    /**
     * Validate round state transition.
     * Returns true if transition is valid, throws ConflictError otherwise.
     */
    validateStatusTransition(currentStatus: InterviewRoundStatus, newStatus: InterviewRoundStatus): boolean {
        const validTransitions: Record<InterviewRoundStatus, InterviewRoundStatus[]> = {
            planned: ['ready_to_schedule', 'cancelled'],
            ready_to_schedule: ['scheduled', 'cancelled'],
            scheduled: ['active', 'cancelled', 'ready_to_schedule', 'no_show'],
            active: ['feedback_pending', 'completed', 'no_show'],
            feedback_pending: ['completed'],
            completed: ['ready_to_schedule'], // Only to next round via auto-advance
            skipped: [],
            cancelled: [],
            no_show: ['ready_to_schedule'],
        };

        if (!validTransitions[currentStatus]?.includes(newStatus)) {
            throw new ConflictError(
                `Invalid round status transition: ${currentStatus} → ${newStatus}`
            );
        }

        return true;
    }

    /**
     * Finalize round outcome with optional auto-advance.
     * Returns the next round if auto-advance is enabled and outcome is 'pass'.
     */
    async finalizeOutcome(
        roundId: string,
        tenantId: string,
        outcome: InterviewRoundOutcome,
        decisionBy: string,
        shouldAutoAdvance: boolean = false
    ) {
        const round = await this.getById(roundId, tenantId);

        // Validate round can be finalized
        if (!['feedback_pending', 'active'].includes(round.status)) {
            throw new ConflictError(
                `Cannot finalize outcome for round in '${round.status}' status`
            );
        }

        // Update current round with outcome
        await this.update(
            roundId,
            tenantId,
            {
                status: 'completed',
                outcome,
                decisionBy,
                decisionAt: new Date().toISOString(),
            }
        );

        // Auto-advance to next round if enabled and outcome is pass
        if (shouldAutoAdvance && outcome === 'pass') {
            const nextRound = await this.findByPipelineAndSequence(
                tenantId,
                round.pipelineId,
                round.sequence + 1
            );

            if (nextRound && nextRound.status === 'planned') {
                // Activate next round
                await this.update(
                    nextRound.$id,
                    tenantId,
                    {
                        status: 'ready_to_schedule',
                    }
                );
                return nextRound;
            }
        }

        return null; // No auto-advance
    }

    /**
     * Check if all required feedback has been submitted for a round.
     */
    async isFeedbackComplete(roundId: string, tenantId: string): Promise<boolean> {
        const round = await this.getById(roundId, tenantId);
        const submitted = Number(round.submittedFeedbackCount ?? 0);
        const required = Number(round.requiredFeedbackCount ?? 0);
        return submitted >= required && required > 0;
    }

    /**
     * Automatically advance feedback_pending round to completed when all feedback is submitted.
     */
    async checkAndAdvanceFeedbackPending(roundId: string, tenantId: string) {
        const round = await this.getById(roundId, tenantId);

        if (round.status !== 'feedback_pending') {
            return; // Not in feedback_pending state
        }

        const isComplete = await this.isFeedbackComplete(roundId, tenantId);
        if (isComplete) {
            await this.update(roundId, tenantId, {
                status: 'completed',
                outcome: round.outcome ?? 'pending',
            });
        }
    }

    /**
     * Get the previous round for a pipeline.
     */
    async getPreviousRound(tenantId: string, pipelineId: string, currentSequence: number) {
        if (currentSequence <= 1) return null;
        return this.findByPipelineAndSequence(tenantId, pipelineId, currentSequence - 1);
    }

    /**
     * Check if a round can be scheduled (previous round completed or first round).
     */
    async canSchedule(roundId: string, tenantId: string): Promise<boolean> {
        const round = await this.getById(roundId, tenantId);

        // Must be in planned or ready_to_schedule status
        if (!['planned', 'ready_to_schedule'].includes(round.status)) {
            return false;
        }

        // First round can always be scheduled
        if (round.sequence === 1) {
            return true;
        }

        // Check previous round is completed
        const previousRound = await this.getPreviousRound(
            tenantId,
            round.pipelineId,
            round.sequence
        );

        if (!previousRound) return false;
        return previousRound.status === 'completed' && previousRound.outcome === 'pass';
    }

    /**
     * Get all candidate feedback submissions for a round.
     */
    async getRoundFeedbackStatus(
        roundId: string,
        tenantId: string
    ): Promise<{
        submitted: number;
        required: number;
        isComplete: boolean;
        pendingEvaluators: string[];
    }> {
        const round = await this.getById(roundId, tenantId);
        const submitted = Number(round.submittedFeedbackCount ?? 0);
        const required = Number(round.requiredFeedbackCount ?? 0);

        // Query for pending evaluators by looking at feedback documents
        const pendingEvaluators: string[] = [];

        // Get all feedback for this round that are not submitted
        const feedbackResult = await databases.listDocuments(
            this.databaseId,
            env.COLLECTION_INTERVIEW_FEEDBACK,
            [
                Query.equal('tenantId', tenantId),
                Query.equal('roundId', roundId),
                Query.limit(1000),
            ]
        );

        // Get list of all required evaluators (from participants marked as evaluators)
        const participantsResult = await databases.listDocuments(
            this.databaseId,
            env.COLLECTION_INTERVIEW_PARTICIPANTS,
            [
                Query.equal('tenantId', tenantId),
                Query.equal('roundId', roundId),
                Query.equal('isEvaluator', true),
                Query.equal('feedbackRequired', true),
                Query.limit(1000),
            ]
        );

        const requiredEvaluators = new Set(participantsResult.documents.map((p: any) => p.evaluatorUserId || p.userId));
        const submittedEvaluators = new Set(feedbackResult.documents
            .filter((f: any) => f.status === 'submitted')
            .map((f: any) => f.evaluatorUserId)
        );

        for (const evaluator of requiredEvaluators) {
            if (evaluator && !submittedEvaluators.has(evaluator)) {
                pendingEvaluators.push(evaluator);
            }
        }

        return {
            submitted,
            required,
            isComplete: submitted >= required,
            pendingEvaluators,
        };
    }
}

export const interviewRoundService = new InterviewRoundService();
