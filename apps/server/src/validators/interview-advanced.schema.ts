import { z } from 'zod';
import { InterviewRoundType, InterviewRoundFormat, InterviewParticipantRole, InterviewParticipantRoomPermission, InterviewParticipantAttendanceStatus, InterviewFeedbackLifecycleStatus, InterviewFeedbackRecommendation, InterviewRoundOutcomeVote, InterviewFeedbackVisibility, InterviewGroupType, InterviewAvailabilityRoleScope, InterviewAvailabilityType, InterviewSchedulingBatchMode } from '@careernest/shared';

export const createInterviewPipelineSchema = z.object({
    applicationId: z.string().min(1),
    driveId: z.string().min(1),
    studentId: z.string().min(1),
    companyId: z.string().min(1),
    ownerUserId: z.string().min(1).optional(),
    source: z.enum(['legacy_interview', 'manual', 'bulk_schedule', 'drive_template']).default('manual'),
});

export const createInterviewRoundSchema = z.object({
    pipelineId: z.string().min(1).optional(),
    applicationId: z.string().min(1).optional(),
    driveId: z.string().min(1).optional(),
    studentId: z.string().min(1).optional(),
    companyId: z.string().min(1).optional(),
    sequence: z.number().int().min(1),
    name: z.string().min(1).max(255),
    type: z.enum(['screening', 'technical', 'coding', 'managerial', 'hr', 'group_discussion', 'assignment', 'general', 'custom']),
    status: z.enum(['planned', 'ready_to_schedule', 'scheduled', 'active', 'feedback_pending', 'completed', 'skipped', 'cancelled', 'no_show']).default('planned'),
    outcome: z.enum(['pending', 'pass', 'fail', 'hold', 'no_show', 'skipped']).optional().default('pending'),
});

export const updateInterviewRoundSchema = z.object({
    name: z.string().min(1).max(255).optional(),
    type: z.enum(['screening', 'technical', 'coding', 'managerial', 'hr', 'group_discussion', 'assignment', 'general', 'custom']).optional(),
    status: z.enum(['planned', 'ready_to_schedule', 'scheduled', 'active', 'feedback_pending', 'completed', 'skipped', 'cancelled', 'no_show']).optional(),
    outcome: z.enum(['pending', 'pass', 'fail', 'hold', 'no_show', 'skipped']).optional(),
    format: z.enum(['video_call', 'in_person', 'phone', 'assignment']).optional(),
    preparationNotes: z.string().max(5000).optional(),
    candidateInstructions: z.string().max(3000).optional(),
    notes: z.string().max(5000).optional(),
});

export const scheduleInterviewRoundSchema = z.object({
    scheduledAt: z.string().datetime({ offset: true }),
    timezone: z.string().min(1).default('Asia/Kolkata'),
    durationMinutes: z.number().int().min(15).max(480).default(60),
    interviewType: z.enum(['careernest', 'external']).default('careernest'),
    format: z.enum(['video_call', 'in_person', 'phone', 'assignment']).default('video_call'),
    meetingLink: z.string().max(1000).optional().default(''),
    location: z.string().max(500).optional().default(''),
    candidateInstructions: z.string().max(3000).optional().default(''),
    preparationNotes: z.string().max(5000).optional().default(''),
    groupId: z.string().optional(),
    sessionMode: z.enum(['single_candidate', 'group_discussion', 'assessment_center', 'panel_only']).default('single_candidate'),
    participants: z.array(z.object({
        userId: z.string().optional(),
        externalEmail: z.string().email().optional(),
        displayName: z.string().min(1).max(255),
        role: z.enum(['interviewer', 'observer', 'coordinator']),
        isRequired: z.boolean().default(true),
        isEvaluator: z.boolean().default(true),
        feedbackRequired: z.boolean().default(true),
    })).min(1),
    scorecardTemplateId: z.string().optional(),
    idempotencyKey: z.string().max(128).optional(),
});

export const rescheduleInterviewRoundSchema = z.object({
    scheduledAt: z.string().datetime({ offset: true }),
    timezone: z.string().min(1).default('Asia/Kolkata'),
    durationMinutes: z.number().int().min(15).max(480).default(60),
    format: z.enum(['video_call', 'in_person', 'phone', 'assignment']).optional(),
    meetingLink: z.string().max(1000).optional().default(''),
    idempotencyKey: z.string().max(128).optional(),
});

export const createInterviewParticipantSchema = z.object({
    displayName: z.string().min(1).max(255),
    role: z.enum(['candidate', 'interviewer', 'observer', 'coordinator']),
    roomPermission: z.enum(['publisher', 'subscriber', 'moderator']).default('subscriber'),
    isRequired: z.boolean().default(true),
    isEvaluator: z.boolean().default(false),
    feedbackRequired: z.boolean().default(false),
    canViewPrivatePanelChat: z.boolean().default(false),
    canViewOtherCandidates: z.boolean().default(false),
    attendanceStatus: z.enum(['invited', 'accepted', 'declined', 'joined', 'left', 'no_show', 'removed']).default('invited'),
    userId: z.string().optional(),
    externalEmail: z.string().email().optional(),
    studentId: z.string().optional(),
    groupId: z.string().optional(),
    groupMemberId: z.string().optional(),
});

export const updateInterviewParticipantSchema = z.object({
    displayName: z.string().min(1).max(255).optional(),
    role: z.enum(['candidate', 'interviewer', 'observer', 'coordinator']).optional(),
    roomPermission: z.enum(['publisher', 'subscriber', 'moderator']).optional(),
    isRequired: z.boolean().optional(),
    isEvaluator: z.boolean().optional(),
    feedbackRequired: z.boolean().optional(),
    canViewPrivatePanelChat: z.boolean().optional(),
    canViewOtherCandidates: z.boolean().optional(),
    attendanceStatus: z.enum(['invited', 'accepted', 'declined', 'joined', 'left', 'no_show', 'removed']).optional(),
});

export const createInterviewFeedbackDraftSchema = z.object({
    participantId: z.string().min(1),
    evaluatorName: z.string().min(1).max(255).optional(),
    status: z.enum(['draft', 'submitted', 'reopened', 'overridden', 'void']).default('draft'),
    recommendation: z.enum(['strong_yes', 'yes', 'mixed', 'no', 'strong_no', 'hold']).default('mixed'),
    roundOutcomeVote: z.enum(['pass', 'fail', 'hold', 'no_show']).default('hold'),
    criteriaSnapshotJson: z.string().optional().default('[]'),
    ratingsJson: z.string().optional().default('{}'),
    visibility: z.enum(['internal', 'company', 'tpo_shared', 'student_shared_summary']).default('internal'),
    summary: z.string().max(5000).optional().default(''),
    strengths: z.string().max(5000).optional().default(''),
    concerns: z.string().max(5000).optional().default(''),
});

export const submitInterviewFeedbackSchema = z.object({
    status: z.literal('submitted'),
    recommendation: z.enum(['strong_yes', 'yes', 'mixed', 'no', 'strong_no', 'hold']),
    roundOutcomeVote: z.enum(['pass', 'fail', 'hold', 'no_show']),
    overallScore: z.number().min(0).max(100).optional(),
    ratingsJson: z.string().min(1),
    privateNotes: z.string().max(10000).optional().default(''),
    summary: z.string().max(5000).optional().default(''),
    strengths: z.string().max(5000).optional().default(''),
    concerns: z.string().max(5000).optional().default(''),
    visibility: z.enum(['internal', 'company', 'tpo_shared', 'student_shared_summary']).default('internal'),
});

export const reopenInterviewFeedbackSchema = z.object({
    reason: z.string().max(2000).optional().default(''),
});

export const createInterviewGroupSchema = z.object({
    driveId: z.string().min(1),
    companyId: z.string().min(1),
    name: z.string().min(1).max(255),
    groupType: z.enum(['group_discussion', 'assessment_center', 'bulk_screening', 'panel_briefing']),
    scheduledAt: z.string().datetime({ offset: true }),
    scheduledEndAt: z.string().datetime({ offset: true }).optional(),
    durationMinutes: z.number().int().min(15).max(480),
    timezone: z.string().min(1).default('Asia/Kolkata'),
    format: z.enum(['video_call', 'in_person', 'external']).default('video_call'),
    hostUserId: z.string().optional(),
    instructions: z.string().max(3000).optional().default(''),
    internalNotes: z.string().max(5000).optional().default(''),
    recordingConsentMode: z.enum(['disabled', 'optional', 'required']).optional().default('disabled'),
});

export const createInterviewGroupMemberSchema = z.object({
    pipelineId: z.string().min(1),
    roundId: z.string().min(1),
    interviewId: z.string().min(1),
    applicationId: z.string().min(1),
    driveId: z.string().min(1),
    studentId: z.string().min(1),
    companyId: z.string().min(1),
    displayName: z.string().min(1).max(255),
    seatLabel: z.string().max(255).optional(),
    status: z.enum(['invited', 'confirmed', 'joined', 'completed', 'no_show', 'removed']).default('invited'),
    individualOutcome: z.enum(['pending', 'pass', 'fail', 'hold', 'no_show']).default('pending'),
    feedbackStatus: z.enum(['not_required', 'pending', 'partial', 'submitted', 'overdue']).default('pending'),
    candidateInstructions: z.string().max(3000).optional().default(''),
    metadataJson: z.string().optional().default('{}'),
});

export const createInterviewAvailabilitySchema = z.object({
    companyId: z.string().optional(),
    userId: z.string().optional(),
    externalEmail: z.string().email().optional(),
    roleScope: z.enum(['interviewer', 'coordinator', 'hiring_manager', 'room']),
    availabilityType: z.enum(['weekly_rule', 'date_override', 'blackout', 'capacity_override']),
    weekday: z.number().int().min(0).max(6).optional(),
    date: z.string().optional(),
    startMinute: z.number().int().min(0).max(1440),
    endMinute: z.number().int().min(0).max(1440),
    timezone: z.string().min(1),
    effectiveFrom: z.string().datetime({ offset: true }).optional(),
    effectiveTo: z.string().datetime({ offset: true }).optional(),
    capacity: z.number().int().min(1).default(1),
    source: z.enum(['manual', 'calendar_import', 'default_policy', 'bulk_upload']).default('manual'),
    availabilityRulesJson: z.string().optional().default('{}'),
});

export const generateInterviewSlotsSchema = z.object({
    driveId: z.string().min(1),
    applicationIds: z.array(z.string()).min(1).max(500),
    roundType: z.enum(['screening', 'technical', 'coding', 'managerial', 'hr', 'group_discussion', 'assignment', 'general', 'custom']),
    durationMinutes: z.number().int().min(15).max(480),
    timezone: z.string().min(1).default('Asia/Kolkata'),
    dateRange: z.object({
        from: z.string().datetime({ offset: true }),
        to: z.string().datetime({ offset: true }),
    }),
    interviewerRequirements: z.array(z.object({
        role: z.enum(['interviewer', 'observer', 'coordinator', 'hiring_manager']),
        skills: z.array(z.string()).optional().default([]),
        count: z.number().int().min(1).max(10).default(1),
        requiredUserIds: z.array(z.string()).optional().default([]),
    })).min(1),
    groupSize: z.number().int().min(1).max(20).default(1),
    bufferMinutes: z.number().int().min(0).max(60).default(10),
    loadBalanceStrategy: z.enum(['least_loaded', 'round_robin', 'skill_match', 'manual_priority']).default('least_loaded'),
});

export const assignInterviewSlotsSchema = z.object({
    driveId: z.string().min(1),
    companyId: z.string().min(1),
    applicationIds: z.array(z.string()).min(1).max(500),
    mode: z.enum(['manual_slots', 'auto_assign', 'group_batch', 'reschedule_batch']),
    idempotencyKey: z.string().min(1).max(128),
    slotSummaryJson: z.string().optional().default('{}'),
});

export const liveScoreDraftSchema = z.object({
    roundId: z.string().min(1),
    participantId: z.string().min(1),
    ratings: z.array(z.object({
        criterionId: z.string(),
        score: z.number().min(0).max(100).optional(),
        comment: z.string().max(2000).optional(),
    })).default([]),
    privateNotes: z.string().max(10000).optional().default(''),
    clientVersion: z.number().int().optional(),
});

export const pipelineDecisionSchema = z.object({
    decision: z.enum(['selected', 'rejected', 'hold']),
    reason: z.string().max(2000).optional().default(''),
    visibility: z.enum(['internal', 'company', 'tpo_shared', 'student_shared_summary']).optional().default('internal'),
});
