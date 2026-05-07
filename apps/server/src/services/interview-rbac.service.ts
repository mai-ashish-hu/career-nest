import { Role, InterviewRole, InterviewPipelineStatus } from '@careernest/shared';

export interface InterviewPermissions {
    canSchedule: boolean;
    canViewFeedback: boolean;
    canSubmitFeedback: boolean;
    canFinalizeDecision: boolean;
    canManagePanel: boolean;
}

export class InterviewRbacService {
    resolvePermissions(options: {
        role: Role | InterviewRole;
        isParticipant?: boolean;
        interviewerAssigned?: boolean;
        companyId?: string;
        driveId?: string;
        pipelineId?: string;
        roundId?: string;
        pipelineStatus?: InterviewPipelineStatus;
    }): InterviewPermissions {
        const { role, isParticipant, interviewerAssigned } = options;

        const basePermissions: InterviewPermissions = {
            canSchedule: false,
            canViewFeedback: false,
            canSubmitFeedback: false,
            canFinalizeDecision: false,
            canManagePanel: false,
        };

        if (role === 'super_admin') {
            return {
                canSchedule: true,
                canViewFeedback: true,
                canSubmitFeedback: true,
                canFinalizeDecision: true,
                canManagePanel: true,
            };
        }

        if (role === 'tpo' || role === 'company') {
            return {
                canSchedule: true,
                canViewFeedback: true,
                canSubmitFeedback: isParticipant ?? false,
                canFinalizeDecision: true,
                canManagePanel: true,
            };
        }

        if (role === 'hiring_manager') {
            return {
                canSchedule: false,
                canViewFeedback: true,
                canSubmitFeedback: isParticipant ?? false,
                canFinalizeDecision: true,
                canManagePanel: false,
            };
        }

        if (role === 'interviewer') {
            return {
                canSchedule: false,
                canViewFeedback: interviewerAssigned ?? false,
                canSubmitFeedback: interviewerAssigned ?? false,
                canFinalizeDecision: false,
                canManagePanel: false,
            };
        }

        if (role === 'coordinator') {
            return {
                canSchedule: true,
                canViewFeedback: true,
                canSubmitFeedback: isParticipant ?? false,
                canFinalizeDecision: false,
                canManagePanel: true,
            };
        }

        if (role === 'student') {
            return {
                canSchedule: false,
                canViewFeedback: false,
                canSubmitFeedback: false,
                canFinalizeDecision: false,
                canManagePanel: false,
            };
        }

        return basePermissions;
    }
}

export const interviewRbacService = new InterviewRbacService();