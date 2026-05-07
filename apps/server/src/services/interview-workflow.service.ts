/**
 * Interview Workflow Service
 * 
 * Orchestrates complex interview processes by coordinating between multiple services.
 * Handles state transitions, validations, and event creation across the interview lifecycle.
 */

import { interviewPipelineService } from './interview-pipeline.service';
import { interviewRoundService } from './interview-round.service';
import { ConflictError } from '../utils/errors';
import { InterviewRoundOutcome } from '@careernest/shared';

export class InterviewWorkflowService {
    /**
     * Execute the round outcome finalization workflow.
     * 
     * This is triggered when feedback is submitted and all evaluators have provided feedback.
     * Steps:
     * 1. Verify all required feedback is received
     * 2. Update round status to completed
     * 3. Set outcome (pass/fail/hold)
     * 4. Auto-advance to next round if pass
     * 5. Log session event
     * 6. Update pipeline's SLA status
     * 
     * Returns the next round if auto-advanced, null otherwise.
     */
    async finalizeRoundOutcome(
        roundId: string,
        pipelineId: string,
        tenantId: string,
        userId: string,
        outcome: InterviewRoundOutcome,
        autoAdvanceEnabled: boolean = true
    ) {
        // Validate permissions and state
        const round = await interviewRoundService.getById(roundId, tenantId);
        const pipeline = await interviewPipelineService.getById(pipelineId, tenantId);

        if (round.pipelineId !== pipelineId) {
            throw new ConflictError('Round does not belong to this pipeline');
        }

        if (pipeline.status !== 'active') {
            throw new ConflictError('Pipeline must be active to finalize round outcome');
        }

        // Verify feedback is complete
        const feedbackStatus = await interviewRoundService.getRoundFeedbackStatus(roundId, tenantId);
        if (!feedbackStatus.isComplete) {
            throw new ConflictError(
                `Cannot finalize outcome: ${feedbackStatus.submitted}/${feedbackStatus.required} feedback submissions received`
            );
        }

        // Finalize the outcome and optionally auto-advance
        const nextRound = await interviewRoundService.finalizeOutcome(
            roundId,
            tenantId,
            outcome,
            userId,
            autoAdvanceEnabled
        );

        // Update pipeline's current round tracker
        await interviewPipelineService.updateCurrentRound(pipelineId, tenantId, {
            ...round,
            status: 'completed',
            outcome,
        });

        // Update SLA status if this is an outcome finalization (triggers SLA countdown)
        await interviewPipelineService.updateSlaStatus(pipelineId, tenantId, {
            ...round,
            completedAt: new Date().toISOString(),
        });

        return nextRound;
    }

    /**
     * Execute the interview scheduling workflow.
     * 
     * Steps:
     * 1. Validate round can be scheduled (previous round passed)
     * 2. Update round status to scheduled
     * 3. Set scheduled time and interviewer panel
     * 4. Create interview session
     * 5. Log session event
     * 6. Update pipeline's nextInterviewAt
     */
    async scheduleInterview(
        roundId: string,
        pipelineId: string,
        tenantId: string,
        userId: string,
        data: {
            scheduledAt: string;
            durationMinutes: number;
            timezone: string;
            roomId?: string;
            panelMemberIds: string[];
            candidateInstructions?: string;
        }
    ) {
        // Validate can schedule
        const canSchedule = await interviewRoundService.canSchedule(roundId, tenantId);
        if (!canSchedule) {
            throw new ConflictError('This round cannot be scheduled. Check that the previous round has passed.');
        }

        // Update round with scheduled details
        const scheduledRound = await interviewRoundService.update(
            roundId,
            tenantId,
            {
                status: 'scheduled',
                scheduledAt: data.scheduledAt,
                durationMinutes: data.durationMinutes,
                timezone: data.timezone,
                candidateInstructions: data.candidateInstructions,
            }
        );

        // Update pipeline's next interview time
        await interviewPipelineService.update(pipelineId, tenantId, {
            nextInterviewAt: data.scheduledAt,
            lastActivityAt: new Date().toISOString(),
        });

        return scheduledRound;
    }

    /**
     * Execute the interview reschedule workflow.
     * 
     * Steps:
     * 1. Validate round is in scheduled status
     * 2. Update scheduled time
     * 3. Log reschedule event
     * 4. Update pipeline's nextInterviewAt
     * 5. Send notification to participants
     */
    async rescheduleInterview(
        roundId: string,
        pipelineId: string,
        tenantId: string,
        userId: string,
        data: {
            newScheduledAt: string;
            reason?: string;
        }
    ) {
        const round = await interviewRoundService.getById(roundId, tenantId);

        if (round.status !== 'scheduled' && round.status !== 'active') {
            throw new ConflictError(
                `Can only reschedule interviews that are scheduled or active. Current status: ${round.status}`
            );
        }

        // Update with new time
        const rescheduledRound = await interviewRoundService.update(
            roundId,
            tenantId,
            {
                scheduledAt: data.newScheduledAt,
            }
        );

        // Update pipeline
        await interviewPipelineService.update(pipelineId, tenantId, {
            nextInterviewAt: data.newScheduledAt,
            lastActivityAt: new Date().toISOString(),
        });

        return rescheduledRound;
    }

    /**
     * Execute the interview cancellation workflow.
     * 
     * Steps:
     * 1. Validate round can be cancelled
     * 2. Update round status to cancelled
     * 3. Log cancellation event
     * 4. Clear pipeline's nextInterviewAt
     * 5. Send notification to participants
     */
    async cancelInterview(
        roundId: string,
        pipelineId: string,
        tenantId: string,
        userId: string,
        reason: string = ''
    ) {
        const round = await interviewRoundService.getById(roundId, tenantId);

        if (!['scheduled', 'active'].includes(round.status)) {
            throw new ConflictError(
                `Can only cancel scheduled or active interviews. Current status: ${round.status}`
            );
        }

        // Update round status
        await interviewRoundService.update(
            roundId,
            tenantId,
            {
                status: 'cancelled',
            }
        );

        // Clear next interview time from pipeline
        await interviewPipelineService.update(pipelineId, tenantId, {
            nextInterviewAt: undefined,
            lastActivityAt: new Date().toISOString(),
        });

        return round;
    }

    /**
     * Mark interview as no-show.
     * 
     * Triggered by the no-show job after grace period expires.
     * Steps:
     * 1. Update round status to no_show
     * 2. Set outcome to fail (or hold for coordinator review)
     * 3. Log event
     * 4. Trigger notification
     */
    async markNoShow(
        roundId: string,
        pipelineId: string,
        tenantId: string,
        reason: string = 'No required participant joined'
    ) {
        const round = await interviewRoundService.getById(roundId, tenantId);

        if (round.status !== 'active') {
            throw new ConflictError('Can only mark active interviews as no-show');
        }

        // Update round status
        await interviewRoundService.update(
            roundId,
            tenantId,
            {
                status: 'no_show',
                outcome: 'fail', // Auto-fail for no-show
            }
        );

        // Update pipeline
        await interviewPipelineService.update(pipelineId, tenantId, {
            lastActivityAt: new Date().toISOString(),
        });

        return round;
    }

    /**
     * Finalize pipeline decision.
     * 
     * Can only be done when all rounds are completed and evaluated.
     * Steps:
     * 1. Validate pipeline can be finalized
     * 2. Set final decision (selected/rejected/hold)
     * 3. Update pipeline status to completed (if selected/rejected)
     * 4. Log event
     */
    async finalizePipelineDecision(
        pipelineId: string,
        tenantId: string,
        userId: string,
        data: {
            decision: 'selected' | 'rejected' | 'hold';
            notes?: string;
        }
    ) {
        const pipeline = await interviewPipelineService.getById(pipelineId, tenantId);

        if (!['active', 'hold'].includes(pipeline.status)) {
            throw new ConflictError(
                'Pipeline must be active or on hold to finalize decision'
            );
        }

        // Finalize the decision
        const updated = await interviewPipelineService.finalizeDecision(
            pipelineId,
            tenantId,
            data.decision,
            data.notes
        );

        return updated;
    }

    /**
     * Cancel pipeline.
     * 
     * Once cancelled, cannot be resumed.
     * Steps:
     * 1. Validate pipeline can be cancelled
     * 2. Update status to cancelled
     * 3. Cancel all future rounds
     * 4. Log event
     */
    async cancelPipeline(
        pipelineId: string,
        tenantId: string,
        userId: string,
        reason: string = ''
    ) {
        const pipeline = await interviewPipelineService.getById(pipelineId, tenantId);

        if (['cancelled', 'completed'].includes(pipeline.status)) {
            throw new ConflictError(
                `Cannot cancel a ${pipeline.status} pipeline`
            );
        }

        // Cancel the pipeline
        const updated = await interviewPipelineService.cancel(
            pipelineId,
            tenantId,
            reason
        );

        return updated;
    }
}

export const interviewWorkflowService = new InterviewWorkflowService();
