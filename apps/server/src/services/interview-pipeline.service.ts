import { databases } from '../config/appwrite';
import { env } from '../config/env';
import { ID, Query } from 'node-appwrite';
import { NotFoundError, ConflictError } from '../utils/errors';
import { InterviewPipeline, InterviewPipelineDecision, InterviewPipelineSource, InterviewPipelineStatus, InterviewRoundStatus, InterviewPipelineSlaStatus } from '@careernest/shared';

export interface CreateInterviewPipelineInput {
    tenantId: string;
    applicationId: string;
    driveId: string;
    studentId: string;
    companyId: string;
    createdBy: string;
    source: InterviewPipelineSource;
    status?: InterviewPipelineStatus;
    decision?: InterviewPipelineDecision;
    ownerUserId?: string;
    metadataJson?: string;
}

export type UpdateInterviewPipelineInput = Partial<{
    status: InterviewPipelineStatus;
    decision: InterviewPipelineDecision;
    currentRoundId: string;
    currentRoundSequence: number;
    currentRoundName: string;
    currentRoundStatus: InterviewRoundStatus;
    nextInterviewAt: string;
    lastActivityAt: string;
    activatedAt: string;
    completedAt: string;
    cancelledAt: string;
    ownerUserId: string;
    roundSummaryJson: string;
    slaStatus: InterviewPipelineSlaStatus;
    metadataJson: string;
}>;

export interface RecalculateCurrentRoundInput {
    tenantId: string;
    pipelineId: string;
    reason:
        | 'round_completed'
        | 'round_scheduled'
        | 'group_member_updated'
        | 'feedback_submitted'
        | 'round_cancelled';
    actorUserId?: string;
}

export class InterviewPipelineService {
    private readonly databaseId = env.APPWRITE_DATABASE_ID;
    private readonly collectionId = env.COLLECTION_INTERVIEW_PIPELINES;

    async create(data: CreateInterviewPipelineInput) {
        const existing = await this.findByApplicationId(data.tenantId, data.applicationId);
        if (existing) {
            throw new ConflictError('Interview pipeline already exists for this application');
        }

        const now = new Date().toISOString();
        const pipelineId = ID.unique();
        const pipeline = await databases.createDocument(
            this.databaseId,
            this.collectionId,
            pipelineId,
            {
                tenantId: data.tenantId,
                applicationId: data.applicationId,
                driveId: data.driveId,
                studentId: data.studentId,
                companyId: data.companyId,
                status: data.status ?? 'draft',
                decision: data.decision ?? 'pending',
                lastActivityAt: now,
                createdBy: data.createdBy,
                source: data.source,
                ownerUserId: data.ownerUserId || '',
                metadataJson: data.metadataJson || '',
                version: 1,
            },
        );

        return pipeline as unknown as InterviewPipeline;
    }

    async findByApplicationId(tenantId: string, applicationId: string) {
        const result = await databases.listDocuments(this.databaseId, this.collectionId, [
            Query.equal('tenantId', tenantId),
            Query.equal('applicationId', applicationId),
            Query.limit(1),
        ]);

        return result.total > 0 ? (result.documents[0] as unknown as InterviewPipeline) : null;
    }

    async getById(pipelineId: string, tenantId?: string) {
        try {
            const pipeline = await databases.getDocument(this.databaseId, this.collectionId, pipelineId) as unknown as InterviewPipeline;
            if (tenantId && pipeline.tenantId !== tenantId) {
                throw new NotFoundError('Interview pipeline');
            }
            return pipeline;
        } catch {
            throw new NotFoundError('Interview pipeline');
        }
    }

    async update(pipelineId: string, tenantId: string, data: UpdateInterviewPipelineInput, expectedVersion?: number) {
        const pipeline = await this.getById(pipelineId, tenantId);
        const currentVersion = Number((pipeline.version ?? 1) as number);

        if (expectedVersion !== undefined && expectedVersion !== currentVersion) {
            throw new ConflictError('Interview pipeline has been modified. Retry the operation.');
        }

        const updateData: Record<string, unknown> = { ...data, version: currentVersion + 1 };

        const updated = await databases.updateDocument(
            this.databaseId,
            this.collectionId,
            pipelineId,
            updateData as unknown as Record<string, unknown>,
        );

        return updated as unknown as InterviewPipeline;
    }

    async listByDrive(tenantId: string, driveId: string, page: number, limit: number) {
        const result = await databases.listDocuments(this.databaseId, this.collectionId, [
            Query.equal('tenantId', tenantId),
            Query.equal('driveId', driveId),
            Query.limit(limit),
            Query.offset((page - 1) * limit),
            Query.orderDesc('lastActivityAt'),
        ]);
        return { pipelines: result.documents as unknown as InterviewPipeline[], total: result.total };
    }

    async listByCompany(tenantId: string, companyId: string, page: number, limit: number) {
        const result = await databases.listDocuments(this.databaseId, this.collectionId, [
            Query.equal('tenantId', tenantId),
            Query.equal('companyId', companyId),
            Query.limit(limit),
            Query.offset((page - 1) * limit),
            Query.orderDesc('lastActivityAt'),
        ]);
        return { pipelines: result.documents as unknown as InterviewPipeline[], total: result.total };
    }

    /**
     * Activate pipeline from draft status (for beginning interview process).
     */
    async activate(pipelineId: string, tenantId: string, ownerUserId?: string) {
        const pipeline = await this.getById(pipelineId, tenantId);

        if (pipeline.status !== 'draft') {
            throw new ConflictError('Pipeline can only be activated from draft status');
        }

        return this.update(pipelineId, tenantId, {
            status: 'active',
            activatedAt: new Date().toISOString(),
            ownerUserId: ownerUserId || pipeline.ownerUserId,
        });
    }

    /**
     * Update current round tracker when a round status changes.
     * Maintains the pipeline's view of which round is currently being processed.
     */
    async updateCurrentRound(pipelineId: string, tenantId: string, round: any) {
        const pipeline = await this.getById(pipelineId, tenantId);

        // Only update if this round is more advanced than the current
        const currentSeq = pipeline.currentRoundSequence ?? 0;
        if (round.sequence >= currentSeq) {
            return this.update(pipelineId, tenantId, {
                currentRoundId: round.$id,
                currentRoundSequence: round.sequence,
                currentRoundName: round.name,
                currentRoundStatus: round.status,
                lastActivityAt: new Date().toISOString(),
            });
        }
    }

    async recalculateCurrentRound(input: RecalculateCurrentRoundInput) {
        const pipeline = await this.getById(input.pipelineId, input.tenantId);
        const roundsResult = await databases.listDocuments(this.databaseId, env.COLLECTION_INTERVIEW_ROUNDS, [
            Query.equal('tenantId', input.tenantId),
            Query.equal('pipelineId', input.pipelineId),
            Query.orderAsc('sequence'),
        ]);
        const rounds = roundsResult.documents as Array<{
            $id: string;
            sequence?: number;
            name?: string;
            status?: InterviewRoundStatus;
            scheduledAt?: string;
        }>;

        const actionableStatuses: InterviewRoundStatus[] = [
            'active',
            'feedback_pending',
            'scheduled',
            'ready_to_schedule',
        ];
        const terminalStatuses: InterviewRoundStatus[] = [
            'completed',
            'skipped',
            'cancelled',
            'no_show',
        ];

        let current = rounds.find((round) => actionableStatuses.includes(round.status as InterviewRoundStatus));

        if (!current) {
            const lastCompletedSequence = rounds
                .filter((round) => terminalStatuses.includes(round.status as InterviewRoundStatus))
                .reduce((max, round) => Math.max(max, Number(round.sequence || 0)), 0);
            current = rounds.find((round) =>
                round.status === 'planned' && Number(round.sequence || 0) > lastCompletedSequence
            );
        }

        if (!current && rounds.length > 0) {
            current = [...rounds]
                .reverse()
                .find((round) => round.status !== 'cancelled') || rounds[rounds.length - 1];
        }

        const nextScheduled = rounds.find((round) =>
            (round.status === 'scheduled' || round.status === 'active') && Boolean(round.scheduledAt)
        );

        const updateData: UpdateInterviewPipelineInput = {
            lastActivityAt: new Date().toISOString(),
            roundSummaryJson: JSON.stringify(rounds.map((round) => ({
                id: round.$id,
                sequence: Number(round.sequence || 0),
                name: String(round.name || ''),
                status: round.status || 'planned',
                scheduledAt: round.scheduledAt || '',
            })).slice(0, 50)),
        };

        if (current) {
            updateData.currentRoundId = current.$id;
            updateData.currentRoundSequence = Number(current.sequence || 0);
            updateData.currentRoundName = String(current.name || '');
            updateData.currentRoundStatus = current.status || 'planned';
        }

        if (nextScheduled?.scheduledAt && !['completed', 'cancelled', 'archived'].includes(pipeline.status)) {
            updateData.nextInterviewAt = nextScheduled.scheduledAt;
        }

        return this.update(input.pipelineId, input.tenantId, updateData, pipeline.version);
    }

    /**
     * Finalize pipeline decision (selected, rejected, hold).
     * Can only finalize when pipeline is active and all rounds are evaluated.
     */
    async finalizeDecision(
        pipelineId: string,
        tenantId: string,
        decision: InterviewPipelineDecision,
        notes: string = ''
    ) {
        const pipeline = await this.getById(pipelineId, tenantId);

        if (pipeline.status !== 'active') {
            throw new ConflictError('Pipeline must be active to finalize decision');
        }

        if (decision === 'selected' || decision === 'rejected') {
            return this.update(pipelineId, tenantId, {
                decision,
                status: 'completed',
                completedAt: new Date().toISOString(),
                lastActivityAt: new Date().toISOString(),
                metadataJson: notes ? JSON.stringify({ notes }) : pipeline.metadataJson,
            });
        } else if (decision === 'hold') {
            return this.update(pipelineId, tenantId, {
                decision,
                lastActivityAt: new Date().toISOString(),
                metadataJson: notes ? JSON.stringify({ notes }) : pipeline.metadataJson,
            });
        }

        throw new ConflictError(`Invalid decision: ${decision}`);
    }

    /**
     * Cancel pipeline (cannot be restarted).
     */
    async cancel(pipelineId: string, tenantId: string, reason: string = '') {
        const pipeline = await this.getById(pipelineId, tenantId);

        if (['cancelled', 'completed'].includes(pipeline.status)) {
            throw new ConflictError(
                `Cannot cancel pipeline in '${pipeline.status}' status`
            );
        }

        return this.update(pipelineId, tenantId, {
            status: 'cancelled',
            cancelledAt: new Date().toISOString(),
            lastActivityAt: new Date().toISOString(),
            metadataJson: reason ? JSON.stringify({ cancelReason: reason }) : pipeline.metadataJson,
        });
    }

    /**
     * Update SLA status based on round outcome deadline.
     * SLA deadline = round.completedAt + 48 hours
     */
    async updateSlaStatus(pipelineId: string, tenantId: string, round: any) {
        const now = new Date();
        const SLA_HOURS = 48;
        const AT_RISK_THRESHOLD_HOURS = 12;

        if (!round.completedAt) {
            return; // Not completed yet
        }

        const completedAt = new Date(round.completedAt);
        const slaDeadline = new Date(completedAt.getTime() + SLA_HOURS * 60 * 60 * 1000);
        const timeRemaining = slaDeadline.getTime() - now.getTime();
        const hoursRemaining = timeRemaining / (60 * 60 * 1000);

        let slaStatus: InterviewPipelineSlaStatus;
        if (timeRemaining < 0) {
            slaStatus = 'breached';
        } else if (hoursRemaining < AT_RISK_THRESHOLD_HOURS) {
            slaStatus = 'at_risk';
        } else {
            slaStatus = 'on_track';
        }

        return this.update(pipelineId, tenantId, {
            slaStatus,
            lastActivityAt: new Date().toISOString(),
        });
    }

    /**
     * Get pipeline summary stats for dashboard.
     */
    async getPipelineSummary(pipelineId: string, tenantId: string) {
        const pipeline = await this.getById(pipelineId, tenantId);

        // Parse summary JSON if exists
        let summary: any = {};
        if (pipeline.roundSummaryJson) {
            try {
                summary = JSON.parse(pipeline.roundSummaryJson as string);
            } catch {
                // Invalid JSON, use empty
            }
        }

        return {
            pipelineId: pipeline.$id,
            applicationId: pipeline.applicationId,
            studentId: pipeline.studentId,
            status: pipeline.status,
            decision: pipeline.decision,
            currentRound: {
                id: pipeline.currentRoundId,
                sequence: pipeline.currentRoundSequence,
                name: pipeline.currentRoundName,
                status: pipeline.currentRoundStatus,
            },
            nextInterviewAt: pipeline.nextInterviewAt,
            slaStatus: pipeline.slaStatus,
            summary,
        };
    }
}

export const interviewPipelineService = new InterviewPipelineService();
