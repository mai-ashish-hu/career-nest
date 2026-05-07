export type InterviewPipelineStatus = 'draft' | 'active' | 'completed' | 'cancelled' | 'archived';
export type InterviewPipelineDecision = 'pending' | 'selected' | 'rejected' | 'hold' | 'withdrawn';
export type InterviewPipelineSource = 'legacy_interview' | 'manual' | 'bulk_schedule' | 'drive_template';
export type InterviewPipelineSlaStatus = 'on_track' | 'at_risk' | 'breached';

export type InterviewRoundStatus = 'planned' | 'ready_to_schedule' | 'scheduled' | 'active' | 'feedback_pending' | 'completed' | 'skipped' | 'cancelled' | 'no_show';
export type InterviewRoundOutcome = 'pending' | 'pass' | 'fail' | 'hold' | 'no_show' | 'skipped';
export type InterviewRoundType = 'screening' | 'technical' | 'coding' | 'managerial' | 'hr' | 'group_discussion' | 'assignment' | 'general' | 'custom';
export type InterviewRoundFormat = 'video_call' | 'in_person' | 'phone' | 'assignment';
export type InterviewSessionMode = 'single_candidate' | 'group_discussion' | 'assessment_center' | 'panel_only';
export type InterviewType = 'careernest' | 'external';
export type InterviewFeedbackStatusValue = 'not_required' | 'pending' | 'partial' | 'submitted' | 'overdue';
export type RecordingConsentStatus = 'not_requested' | 'requested' | 'granted' | 'declined' | 'revoked';

export type InterviewParticipantRole = 'candidate' | 'interviewer' | 'observer' | 'coordinator';
export type InterviewParticipantRoomPermission = 'publisher' | 'subscriber' | 'moderator';
export type InterviewParticipantAttendanceStatus = 'invited' | 'accepted' | 'declined' | 'joined' | 'left' | 'no_show' | 'removed';

export type InterviewFeedbackLifecycleStatus = 'draft' | 'submitted' | 'reopened' | 'overridden' | 'void';
export type InterviewFeedbackRecommendation = 'strong_yes' | 'yes' | 'mixed' | 'no' | 'strong_no' | 'hold';
export type InterviewRoundOutcomeVote = 'pass' | 'fail' | 'hold' | 'no_show';
export type InterviewFeedbackVisibility = 'internal' | 'company' | 'tpo_shared' | 'student_shared_summary';

export type InterviewSessionLogSource = 'server' | 'client' | 'ably_webhook' | 'system_job';

export type InterviewGroupType = 'group_discussion' | 'assessment_center' | 'bulk_screening' | 'panel_briefing';
export type InterviewGroupStatus = 'draft' | 'scheduled' | 'active' | 'completed' | 'cancelled';

export type InterviewAvailabilityRoleScope = 'interviewer' | 'coordinator' | 'hiring_manager' | 'room';
export type InterviewAvailabilityType = 'weekly_rule' | 'date_override' | 'blackout' | 'capacity_override';

export type InterviewSchedulingBatchStatus = 'draft' | 'running' | 'completed' | 'partial_failed' | 'failed' | 'cancelled';
export type InterviewSchedulingBatchMode = 'manual_slots' | 'auto_assign' | 'group_batch' | 'reschedule_batch';

export type InterviewRole = 'recruiter' | 'hiring_manager' | 'interviewer' | 'coordinator';
export type InterviewRoleAssignmentScopeType = 'tenant' | 'company' | 'drive' | 'pipeline' | 'round';
export type InterviewRoleAssignmentStatus = 'active' | 'revoked' | 'expired';

export type InterviewAnalyticsSnapshotType = 'daily' | 'weekly' | 'drive_summary' | 'interviewer_summary' | 'round_summary';

export interface InterviewPipeline {
    $id: string;
    tenantId: string;
    applicationId: string;
    driveId: string;
    studentId: string;
    companyId: string;
    status: InterviewPipelineStatus;
    decision: InterviewPipelineDecision;
    currentRoundId?: string;
    currentRoundSequence?: number;
    currentRoundName?: string;
    currentRoundStatus?: InterviewRoundStatus;
    nextInterviewAt?: string;
    lastActivityAt: string;
    activatedAt?: string;
    completedAt?: string;
    cancelledAt?: string;
    createdBy: string;
    source: InterviewPipelineSource;
    roundSummaryJson?: string;
    slaStatus?: InterviewPipelineSlaStatus;
    ownerUserId?: string;
    metadataJson?: string;
    version: number;
    $createdAt: string;
    $updatedAt: string;
}

export interface InterviewRound {
    $id: string;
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
    outcome: InterviewRoundOutcome;
    format?: InterviewRoundFormat;
    groupId?: string;
    groupMemberId?: string;
    isGroupRound: boolean;
    preparationNotes?: string;
    scheduledInterviewId?: string;
    scheduledAt?: string;
    durationMinutes?: number;
    timezone?: string;
    scorecardTemplateId?: string;
    scorecardSnapshotJson?: string;
    scorecardSnapshotVersion?: number;
    scorecardSnapshotAt?: string;
    scorecardSnapshotStatus?: 'current' | 'legacy_missing';
    plannedScorecardTemplateId?: string;
    plannedScorecardTemplateVersion?: number;
    requiredFeedbackCount: number;
    submittedFeedbackCount: number;
    feedbackDueAt?: string;
    autoAdvance: boolean;
    decisionBy?: string;
    decisionAt?: string;
    notes?: string;
    candidateInstructions?: string;
    version: number;
    $createdAt: string;
    $updatedAt: string;
}

export interface InterviewParticipant {
    $id: string;
    tenantId: string;
    pipelineId: string;
    roundId: string;
    interviewId: string;
    groupId?: string;
    groupMemberId?: string;
    applicationId: string;
    driveId: string;
    studentId?: string;
    companyId: string;
    userId?: string;
    externalEmail?: string;
    displayName: string;
    role: InterviewParticipantRole;
    roomPermission: InterviewParticipantRoomPermission;
    isRequired: boolean;
    isEvaluator: boolean;
    feedbackRequired: boolean;
    canViewPrivatePanelChat: boolean;
    canViewOtherCandidates: boolean;
    attendanceStatus: InterviewParticipantAttendanceStatus;
    invitedAt?: string;
    respondedAt?: string;
    firstJoinedAt?: string;
    lastLeftAt?: string;
    lastSeenAt?: string;
    agoraUid?: number;
    ablyClientId?: string;
    inviteTokenHash?: string;
    metadataJson?: string;
    $createdAt: string;
    $updatedAt: string;
}

export interface InterviewFeedback {
    $id: string;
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
    evaluatorUserId?: string;
    evaluatorName: string;
    status: InterviewFeedbackLifecycleStatus;
    recommendation: InterviewFeedbackRecommendation;
    roundOutcomeVote: InterviewRoundOutcomeVote;
    overallScore?: number;
    criteriaSnapshotJson: string;
    ratingsJson: string;
    liveRatingsDraftJson?: string;
    privateNotes?: string;
    summary?: string;
    strengths?: string;
    concerns?: string;
    visibility: InterviewFeedbackVisibility;
    submittedAt?: string;
    lockedAt?: string;
    reopenedBy?: string;
    reopenedAt?: string;
    version: number;
    $createdAt: string;
    $updatedAt: string;
}

export interface InterviewScorecardTemplate {
    $id: string;
    tenantId: string;
    companyId?: string;
    driveId?: string;
    name: string;
    roundType: InterviewRoundType;
    criteriaJson: string;
    version: number;
    status: 'active' | 'archived';
    createdBy: string;
    $createdAt: string;
    $updatedAt: string;
}

export interface InterviewSessionLog {
    $id: string;
    tenantId: string;
    pipelineId: string;
    roundId: string;
    interviewId: string;
    groupId?: string;
    participantId?: string;
    userId?: string;
    roomId: string;
    eventType: string;
    eventAt: string;
    receivedAt: string;
    source: InterviewSessionLogSource;
    payloadJson?: string;
    sequenceNumber?: number;
    $createdAt: string;
    $updatedAt: string;
}

export interface InterviewGroup {
    $id: string;
    tenantId: string;
    driveId: string;
    companyId: string;
    name: string;
    groupType: InterviewGroupType;
    status: InterviewGroupStatus;
    roomId: string;
    scheduledAt: string;
    scheduledEndAt?: string;
    durationMinutes: number;
    timezone: string;
    format: 'video_call' | 'in_person' | 'external';
    hostUserId?: string;
    candidateCount: number;
    panelCount: number;
    candidateSummaryJson?: string;
    participantSummaryJson?: string;
    instructions?: string;
    internalNotes?: string;
    recordingConsentMode?: 'disabled' | 'optional' | 'required';
    createdBy: string;
    version: number;
    $createdAt: string;
    $updatedAt: string;
}

export interface InterviewGroupMember {
    $id: string;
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
    status: 'invited' | 'confirmed' | 'joined' | 'completed' | 'no_show' | 'removed';
    individualOutcome: 'pending' | 'pass' | 'fail' | 'hold' | 'no_show';
    feedbackStatus: InterviewFeedbackStatusValue;
    candidateInstructions?: string;
    metadataJson?: string;
    $createdAt: string;
    $updatedAt: string;
}

export interface InterviewAvailability {
    $id: string;
    tenantId: string;
    companyId?: string;
    userId?: string;
    externalEmail?: string;
    roleScope: InterviewAvailabilityRoleScope;
    availabilityType: InterviewAvailabilityType;
    weekday?: number;
    date?: string;
    startMinute: number;
    endMinute: number;
    timezone: string;
    effectiveFrom?: string;
    effectiveTo?: string;
    capacity: number;
    status: 'active' | 'disabled' | 'expired';
    source: 'manual' | 'calendar_import' | 'default_policy' | 'bulk_upload';
    availabilityRulesJson?: string;
    updatedBy: string;
    $createdAt: string;
    $updatedAt: string;
}

export interface InterviewSchedulingBatch {
    $id: string;
    tenantId: string;
    driveId: string;
    companyId: string;
    createdBy: string;
    status: InterviewSchedulingBatchStatus;
    mode: InterviewSchedulingBatchMode;
    totalCandidates: number;
    scheduledCandidates: number;
    failedCandidates: number;
    slotSummaryJson?: string;
    errorReportJson?: string;
    startedAt?: string;
    completedAt?: string;
    idempotencyKey: string;
    $createdAt: string;
    $updatedAt: string;
}

export interface InterviewRoleAssignment {
    $id: string;
    tenantId: string;
    userId: string;
    companyId?: string;
    driveId?: string;
    role: InterviewRole;
    scopeType: InterviewRoleAssignmentScopeType;
    scopeId?: string;
    status: InterviewRoleAssignmentStatus;
    grantedBy: string;
    expiresAt?: string;
    $createdAt: string;
    $updatedAt: string;
}

export interface InterviewAnalyticsSnapshot {
    $id: string;
    tenantId: string;
    companyId?: string;
    driveId?: string;
    snapshotType: InterviewAnalyticsSnapshotType;
    metricDate: string;
    periodStart: string;
    periodEnd: string;
    dimensionsJson: string;
    metricsJson: string;
    generatedAt: string;
    version: number;
    $createdAt: string;
    $updatedAt: string;
}
