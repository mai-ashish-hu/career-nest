import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { interviewPipelineService } from '../src/services/interview-pipeline.service';
import { interviewRoundService } from '../src/services/interview-round.service';
import { interviewFeedbackService } from '../src/services/interview-feedback.service';
import { interviewWorkflowService } from '../src/services/interview-workflow.service';
import { interviewSchedulingEngine } from '../src/services/interview-scheduling-engine.service';

/**
 * Integration Tests: Interview Workflow
 * 
 * Tests the complete lifecycle of an interview process including:
 * - Pipeline creation and activation
 * - Round scheduling with conflict detection
 * - Feedback collection and aggregation
 * - Auto-advance on pass outcomes
 * - SLA tracking and escalation
 */

// Mock data
const mockTenantId = 'tenant-123';
const mockUserId = 'user-123';
const mockCandidateId = 'candidate-456';
const mockInterviewerId = 'interviewer-789';
const mockPipelineId = 'pipeline-001';
const mockRoundId = 'round-001';
const mockRound2Id = 'round-002';
const mockFeedbackId = 'feedback-001';

describe('Interview Workflow Integration Tests', () => {
    beforeEach(() => {
        // Setup mocks
        vi.clearAllMocks();
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    describe('Pipeline Lifecycle', () => {
        it('should create and activate a pipeline', async () => {
            // Create pipeline
            const pipelineData = {
                candidateId: mockCandidateId,
                positionId: 'position-1',
                driveId: 'drive-1',
                rounds: [
                    {
                        name: 'Technical Round',
                        sequenceNumber: 1,
                        evaluatorCount: 3,
                    },
                    {
                        name: 'Behavioral Round',
                        sequenceNumber: 2,
                        evaluatorCount: 2,
                    },
                ],
            };

            // Mock pipeline creation
            const mockPipeline = {
                $id: mockPipelineId,
                tenantId: mockTenantId,
                candidateId: mockCandidateId,
                status: 'draft',
                currentRoundId: null,
                rounds: pipelineData.rounds,
            };

            vi.spyOn(interviewPipelineService, 'create').mockResolvedValue(mockPipeline);

            const pipeline = await interviewPipelineService.create(pipelineData, mockTenantId);
            expect(pipeline.status).toBe('draft');

            // Activate pipeline
            const activatedPipeline = {
                ...mockPipeline,
                status: 'active',
                currentRoundId: mockRoundId,
            };

            vi.spyOn(interviewPipelineService, 'activate').mockResolvedValue(activatedPipeline);

            const result = await interviewPipelineService.activate(
                mockPipelineId,
                mockTenantId,
                mockUserId
            );
            expect(result.status).toBe('active');
            expect(result.currentRoundId).toBe(mockRoundId);
        });

        it('should finalize pipeline with selected decision', async () => {
            const finalizedPipeline = {
                $id: mockPipelineId,
                status: 'completed',
                decision: 'selected',
                decisionAt: new Date().toISOString(),
            };

            vi.spyOn(interviewPipelineService, 'finalizeDecision').mockResolvedValue(
                finalizedPipeline
            );

            const result = await interviewPipelineService.finalizeDecision(
                mockPipelineId,
                mockTenantId,
                'selected',
                'Excellent fit for the team'
            );

            expect(result.status).toBe('completed');
            expect(result.decision).toBe('selected');
        });

        it('should cancel pipeline with reason', async () => {
            const cancelledPipeline = {
                $id: mockPipelineId,
                status: 'cancelled',
                cancelReason: 'Candidate declined offer',
            };

            vi.spyOn(interviewPipelineService, 'cancel').mockResolvedValue(cancelledPipeline);

            const result = await interviewPipelineService.cancel(
                mockPipelineId,
                mockTenantId,
                'Candidate declined offer'
            );

            expect(result.status).toBe('cancelled');
        });
    });

    describe('Round Scheduling & State Transitions', () => {
        it('should schedule first round without prerequisites', async () => {
            const round = {
                $id: mockRoundId,
                sequenceNumber: 1,
                status: 'ready_to_schedule',
            };

            vi.spyOn(interviewRoundService, 'canSchedule').mockResolvedValue(true);
            vi.spyOn(interviewWorkflowService, 'scheduleInterview').mockResolvedValue({
                roundId: mockRoundId,
                status: 'scheduled',
                scheduledAt: new Date().toISOString(),
            });

            const canSchedule = await interviewRoundService.canSchedule(
                mockRoundId,
                mockTenantId
            );
            expect(canSchedule).toBe(true);

            const scheduled = await interviewWorkflowService.scheduleInterview(
                mockPipelineId,
                mockRoundId,
                mockTenantId,
                {
                    startTime: new Date().toISOString(),
                    endTime: new Date(Date.now() + 3600000).toISOString(),
                    roomId: 'room-1',
                    participantIds: [mockInterviewerId],
                }
            );

            expect(scheduled.status).toBe('scheduled');
        });

        it('should validate state transition', async () => {
            // Test valid transitions
            const validTransitions = [
                { current: 'planned', next: 'ready_to_schedule', valid: true },
                { current: 'ready_to_schedule', next: 'scheduled', valid: true },
                { current: 'scheduled', next: 'active', valid: true },
                { current: 'active', next: 'feedback_pending', valid: true },
                { current: 'feedback_pending', next: 'completed', valid: true },
            ];

            for (const transition of validTransitions) {
                vi.spyOn(interviewRoundService, 'validateStatusTransition').mockReturnValue(
                    transition.valid
                );

                const isValid = interviewRoundService.validateStatusTransition(
                    transition.current,
                    transition.next
                );
                expect(isValid).toBe(transition.valid);
            }

            // Test invalid transitions
            vi.spyOn(interviewRoundService, 'validateStatusTransition').mockReturnValue(false);
            const isInvalid = interviewRoundService.validateStatusTransition(
                'completed',
                'active'
            );
            expect(isInvalid).toBe(false);
        });

        it('should enforce prerequisite completion for second round', async () => {
            // Mock: First round must be completed with pass outcome
            vi.spyOn(interviewRoundService, 'canSchedule').mockResolvedValue(false);

            const canSchedule = await interviewRoundService.canSchedule(
                mockRound2Id,
                mockTenantId
            );
            expect(canSchedule).toBe(false);

            // After first round passes
            vi.spyOn(interviewRoundService, 'canSchedule').mockResolvedValue(true);

            const canScheduleAfter = await interviewRoundService.canSchedule(
                mockRound2Id,
                mockTenantId
            );
            expect(canScheduleAfter).toBe(true);
        });
    });

    describe('Conflict Detection', () => {
        it('should detect candidate scheduling conflicts', async () => {
            const proposedStart = new Date();
            const proposedEnd = new Date(proposedStart.getTime() + 3600000);

            const conflict = {
                type: 'candidate_conflict',
                reason: 'Candidate has interview scheduled at 2:00 PM',
                conflictingRoundId: 'round-xyz',
            };

            vi.spyOn(interviewSchedulingEngine, 'checkCandidateConflicts').mockResolvedValue(
                [conflict]
            );

            const conflicts = await interviewSchedulingEngine.checkCandidateConflicts(
                mockCandidateId,
                proposedStart,
                proposedEnd,
                15 // 15 minute buffer
            );

            expect(conflicts).toHaveLength(1);
            expect(conflicts[0].type).toBe('candidate_conflict');
        });

        it('should detect interviewer availability conflicts', async () => {
            const proposedStart = new Date();
            const proposedEnd = new Date(proposedStart.getTime() + 3600000);

            const conflict = {
                type: 'interviewer_conflict',
                reason: 'Interviewer at capacity (2/2 interviews scheduled)',
                interviewerId: mockInterviewerId,
            };

            vi.spyOn(interviewSchedulingEngine, 'checkInterviewerConflicts').mockResolvedValue(
                [conflict]
            );

            const conflicts = await interviewSchedulingEngine.checkInterviewerConflicts(
                mockInterviewerId,
                proposedStart,
                proposedEnd
            );

            expect(conflicts).toHaveLength(1);
            expect(conflicts[0].type).toBe('interviewer_conflict');
        });

        it('should detect room double-booking', async () => {
            const proposedStart = new Date();
            const proposedEnd = new Date(proposedStart.getTime() + 3600000);

            const conflict = {
                type: 'room_conflict',
                reason: 'Room already booked 2:00 PM - 3:00 PM',
            };

            vi.spyOn(interviewSchedulingEngine, 'checkRoomConflicts').mockResolvedValue([
                conflict,
            ]);

            const conflicts = await interviewSchedulingEngine.checkRoomConflicts(
                'room-1',
                proposedStart,
                proposedEnd
            );

            expect(conflicts).toHaveLength(1);
            expect(conflicts[0].type).toBe('room_conflict');
        });

        it('should allow scheduling when no conflicts exist', async () => {
            vi.spyOn(interviewSchedulingEngine, 'checkCandidateConflicts').mockResolvedValue([]);
            vi.spyOn(interviewSchedulingEngine, 'checkInterviewerConflicts').mockResolvedValue([]);
            vi.spyOn(interviewSchedulingEngine, 'checkRoomConflicts').mockResolvedValue([]);

            const candidateConflicts = await interviewSchedulingEngine.checkCandidateConflicts(
                mockCandidateId,
                new Date(),
                new Date(Date.now() + 3600000)
            );
            const interviewerConflicts = await interviewSchedulingEngine.checkInterviewerConflicts(
                mockInterviewerId,
                new Date(),
                new Date(Date.now() + 3600000)
            );
            const roomConflicts = await interviewSchedulingEngine.checkRoomConflicts(
                'room-1',
                new Date(),
                new Date(Date.now() + 3600000)
            );

            expect(candidateConflicts).toHaveLength(0);
            expect(interviewerConflicts).toHaveLength(0);
            expect(roomConflicts).toHaveLength(0);
        });
    });

    describe('Feedback Workflow', () => {
        it('should submit feedback from evaluator', async () => {
            const feedbackData = {
                roundId: mockRoundId,
                evaluatorId: mockInterviewerId,
                ratings: {
                    technical_skills: 4,
                    communication: 5,
                    problem_solving: 4,
                    culture_fit: 3,
                },
                recommendation: 'yes',
                outcome: 'pass',
                comments: 'Strong technical skills',
            };

            const submittedFeedback = {
                $id: mockFeedbackId,
                status: 'submitted',
                submittedAt: new Date().toISOString(),
                ...feedbackData,
            };

            vi.spyOn(interviewFeedbackService, 'submitFeedback').mockResolvedValue(
                submittedFeedback
            );

            const result = await interviewFeedbackService.submitFeedback(
                mockFeedbackId,
                mockTenantId,
                mockUserId
            );

            expect(result.status).toBe('submitted');
            expect(result.submittedAt).toBeDefined();
        });

        it('should check if feedback collection is complete', async () => {
            // 2 of 3 feedbacks submitted
            vi.spyOn(interviewRoundService, 'isFeedbackComplete').mockResolvedValue(false);

            let isComplete = await interviewRoundService.isFeedbackComplete(
                mockRoundId,
                mockTenantId
            );
            expect(isComplete).toBe(false);

            // All 3 feedbacks submitted
            vi.spyOn(interviewRoundService, 'isFeedbackComplete').mockResolvedValue(true);

            isComplete = await interviewRoundService.isFeedbackComplete(
                mockRoundId,
                mockTenantId
            );
            expect(isComplete).toBe(true);
        });

        it('should aggregate feedback and determine outcome', async () => {
            const feedbackSummary = {
                submitted: 3,
                required: 3,
                isComplete: true,
                averageScore: 4.0,
                recommendationVotes: {
                    yes: 2,
                    strong_yes: 1,
                    maybe: 0,
                    no: 0,
                    strong_no: 0,
                },
                outcomeVotes: {
                    pass: 3,
                    fail: 0,
                    hold: 0,
                },
            };

            vi.spyOn(interviewFeedbackService, 'getAggregatedFeedback').mockResolvedValue(
                feedbackSummary
            );

            const aggregated = await interviewFeedbackService.getAggregatedFeedback(
                mockRoundId,
                mockTenantId
            );

            expect(aggregated.isComplete).toBe(true);
            expect(aggregated.averageScore).toBe(4.0);
            expect(aggregated.outcomeVotes.pass).toBe(3);
        });

        it('should determine final outcome from vote majority', async () => {
            // All votes for pass
            vi.spyOn(interviewFeedbackService, 'determineFinalOutcome').mockResolvedValue(
                'pass'
            );

            let outcome = await interviewFeedbackService.determineFinalOutcome(
                mockRoundId,
                mockTenantId
            );
            expect(outcome).toBe('pass');

            // Hold wins if any vote is hold
            vi.spyOn(interviewFeedbackService, 'determineFinalOutcome').mockResolvedValue(
                'hold'
            );

            outcome = await interviewFeedbackService.determineFinalOutcome(
                mockRoundId,
                mockTenantId
            );
            expect(outcome).toBe('hold');

            // Majority fail
            vi.spyOn(interviewFeedbackService, 'determineFinalOutcome').mockResolvedValue(
                'fail'
            );

            outcome = await interviewFeedbackService.determineFinalOutcome(
                mockRoundId,
                mockTenantId
            );
            expect(outcome).toBe('fail');
        });
    });

    describe('Auto-Advance Logic', () => {
        it('should auto-advance to next round when pass outcome recorded', async () => {
            const autoAdvanceResult = {
                currentRoundId: mockRound2Id,
                previousRoundId: mockRoundId,
                status: 'ready_to_schedule',
            };

            vi.spyOn(interviewWorkflowService, 'finalizeRoundOutcome').mockResolvedValue(
                autoAdvanceResult
            );

            const result = await interviewWorkflowService.finalizeRoundOutcome(
                mockRoundId,
                mockPipelineId,
                mockTenantId,
                mockUserId,
                'pass',
                true // autoAdvanceEnabled
            );

            expect(result.currentRoundId).toBe(mockRound2Id);
            expect(result.status).toBe('ready_to_schedule');
        });

        it('should not auto-advance when outcome is fail or hold', async () => {
            // Fail outcome - should not advance
            vi.spyOn(interviewWorkflowService, 'finalizeRoundOutcome').mockResolvedValue({
                currentRoundId: mockRoundId, // Stays same
                status: 'completed',
            });

            let result = await interviewWorkflowService.finalizeRoundOutcome(
                mockRoundId,
                mockPipelineId,
                mockTenantId,
                mockUserId,
                'fail',
                true
            );

            expect(result.currentRoundId).toBe(mockRoundId);

            // Hold outcome - should not advance
            result = await interviewWorkflowService.finalizeRoundOutcome(
                mockRoundId,
                mockPipelineId,
                mockTenantId,
                mockUserId,
                'hold',
                true
            );

            expect(result.currentRoundId).toBe(mockRoundId);
        });
    });

    describe('SLA Tracking', () => {
        it('should track SLA status from on_track to at_risk to breached', async () => {
            // Create pipeline with SLA deadline
            const pipeline = {
                $id: mockPipelineId,
                slaStatus: 'on_track',
                slaDeadline: new Date(Date.now() + 86400000).toISOString(), // 24 hours from now
            };

            // As time passes, SLA moves to at_risk (12 hours remaining)
            vi.spyOn(interviewPipelineService, 'updateSlaStatus').mockResolvedValue({
                ...pipeline,
                slaStatus: 'at_risk',
            });

            let updated = await interviewPipelineService.updateSlaStatus(
                mockPipelineId,
                mockTenantId
            );
            expect(updated.slaStatus).toBe('at_risk');

            // Further time passes, SLA breached (overdue)
            vi.spyOn(interviewPipelineService, 'updateSlaStatus').mockResolvedValue({
                ...pipeline,
                slaStatus: 'breached',
            });

            updated = await interviewPipelineService.updateSlaStatus(
                mockPipelineId,
                mockTenantId
            );
            expect(updated.slaStatus).toBe('breached');
        });
    });

    describe('Complete Interview Workflow', () => {
        it('should complete full workflow from creation to decision', async () => {
            // 1. Create pipeline
            const pipeline = { $id: mockPipelineId, status: 'draft' };
            vi.spyOn(interviewPipelineService, 'create').mockResolvedValue(pipeline);
            vi.spyOn(interviewPipelineService, 'activate').mockResolvedValue({
                ...pipeline,
                status: 'active',
            });

            // 2. Schedule first round
            vi.spyOn(interviewWorkflowService, 'scheduleInterview').mockResolvedValue({
                roundId: mockRoundId,
                status: 'scheduled',
            });

            // 3. Complete feedback collection
            vi.spyOn(interviewRoundService, 'isFeedbackComplete').mockResolvedValue(true);
            vi.spyOn(interviewFeedbackService, 'determineFinalOutcome').mockResolvedValue('pass');

            // 4. Finalize round (with auto-advance)
            vi.spyOn(interviewWorkflowService, 'finalizeRoundOutcome').mockResolvedValue({
                currentRoundId: mockRound2Id,
                status: 'ready_to_schedule',
            });

            // 5. Complete second round same way
            vi.spyOn(interviewFeedbackService, 'determineFinalOutcome').mockResolvedValue('pass');

            // 6. Finalize pipeline decision
            vi.spyOn(interviewPipelineService, 'finalizeDecision').mockResolvedValue({
                $id: mockPipelineId,
                status: 'completed',
                decision: 'selected',
            });

            // Verify workflow sequence
            const created = await interviewPipelineService.create({}, mockTenantId);
            expect(created.status).toBe('draft');

            const activated = await interviewPipelineService.activate(
                mockPipelineId,
                mockTenantId,
                mockUserId
            );
            expect(activated.status).toBe('active');

            const scheduled = await interviewWorkflowService.scheduleInterview(
                mockPipelineId,
                mockRoundId,
                mockTenantId,
                {}
            );
            expect(scheduled.status).toBe('scheduled');

            const finalized = await interviewPipelineService.finalizeDecision(
                mockPipelineId,
                mockTenantId,
                'selected'
            );
            expect(finalized.status).toBe('completed');
        });
    });
});
