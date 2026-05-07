import { z } from 'zod';

export const createInterviewSchema = z.object({
    applicationId: z.string().min(1, 'Application ID is required'),
    scheduledAt: z.string().datetime({ offset: true }),
    durationMinutes: z.number().int().min(15).max(480).optional().default(60),
    // interviewType: 'careernest' forces format=video_call and creates a built-in room.
    // 'external' keeps the original behaviour (any format, optional meetingLink).
    interviewType: z.enum(['careernest', 'external']).optional().default('external'),
    format: z.enum(['video_call', 'in_person', 'phone']).optional().default('video_call'),
    meetingLink: z.union([z.string().url('Must be a valid URL'), z.literal('')]).optional().default(''),
    interviewerName: z.string().max(255).optional().default(''),
    interviewerEmail: z.union([z.string().email('Must be a valid email'), z.literal('')]).optional().default(''),
    notes: z.string().max(2000).optional().default(''),
    pipelineId: z.string().optional(),
    roundId: z.string().optional(),
    roundName: z.string().max(255).optional(),
    roundSequence: z.number().int().min(1).optional(),
    timezone: z.string().min(1).optional().default('Asia/Kolkata'),
    groupId: z.string().optional(),
    groupMemberId: z.string().optional(),
    sessionMode: z.enum(['single_candidate', 'group_discussion', 'assessment_center', 'panel_only']).optional().default('single_candidate'),
    scorecardTemplateId: z.string().optional(),
    idempotencyKey: z.string().max(128).optional(),
    participants: z.array(z.object({
        userId: z.string().optional(),
        externalEmail: z.string().email().optional(),
        displayName: z.string().min(1).max(255),
        role: z.enum(['interviewer', 'observer', 'coordinator']),
        isRequired: z.boolean().default(true),
        isEvaluator: z.boolean().default(true),
        feedbackRequired: z.boolean().default(true),
    })).optional().default([]),
});

export const updateInterviewSchema = z.object({
    scheduledAt: z.string().datetime({ offset: true }).optional(),
    durationMinutes: z.number().int().min(15).max(480).optional(),
    format: z.enum(['video_call', 'in_person', 'phone']).optional(),
    meetingLink: z.union([z.string().url('Must be a valid URL'), z.literal('')]).optional(),
    interviewerName: z.string().max(255).optional(),
    interviewerEmail: z.union([z.string().email('Must be a valid email'), z.literal('')]).optional(),
    notes: z.string().max(2000).optional(),
    status: z.enum(['scheduled', 'ongoing', 'completed', 'cancelled']).optional(),
    feedback: z.string().max(3000).optional(),
    result: z.enum(['pending', 'pass', 'fail']).optional(),
    timezone: z.string().min(1).optional(),
    cancelReason: z.string().max(2000).optional(),
    idempotencyKey: z.string().max(128).optional(),
});

export const sessionEventsSchema = z.object({
    events: z.array(z.object({
        eventType: z.string().min(1).max(128),
        eventAt: z.string().datetime({ offset: true }).optional(),
        payload: z.record(z.string(), z.unknown()).optional().default({}),
    })).min(1).max(100),
});

export const executeCodeSchema = z.object({
    language: z.enum(['c', 'cpp', 'java', 'python', 'javascript', 'typescript', 'kotlin', 'go', 'rust', 'csharp', 'swift', 'php', 'ruby', 'dart']),
    code: z.string().min(1).max(65536),
    stdin: z.string().max(65536).optional().default(''),
    input: z.string().max(65536).optional(),
});

export const extendInterviewSchema = z.object({
    addedMinutes: z.union([z.literal(30), z.literal(45), z.literal(60)]),
});

export type CreateInterviewInput = z.infer<typeof createInterviewSchema>;
export type UpdateInterviewInput = z.infer<typeof updateInterviewSchema>;
export type ExecuteCodeInput = z.infer<typeof executeCodeSchema>;
export type ExtendInterviewInput = z.infer<typeof extendInterviewSchema>;
