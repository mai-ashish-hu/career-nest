import { databases } from '../config/appwrite';
import { env } from '../config/env';
import { ID, Query } from 'node-appwrite';
import { RtcTokenBuilder, RtcRole } from 'agora-access-token';
import { spawn } from 'child_process';
import { mkdtemp, writeFile, rm } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';
import { NotFoundError, ForbiddenError, ConflictError, AppError, ServiceUnavailableError } from '../utils/errors';
import { applicationService } from './application.service';
import { driveService } from './drive.service';
import { interviewPipelineService } from './interview-pipeline.service';
import { interviewRoundService } from './interview-round.service';
import { interviewParticipantService } from './interview-participant.service';
import { interviewFeedbackService } from './interview-feedback.service';
import { interviewSessionLogService } from './interview-session-log.service';
import { publishInterviewSignal } from './interview-signal.service';
import { jobQueue } from '../jobs/queue';
import { getInterviewSessionWindow, type InterviewSessionWindow } from '../utils/interview-session';
import {
    InterviewPipelineSource,
    InterviewRoundStatus,
    InterviewRoundType,
    InterviewRoundOutcome,
    InterviewFeedbackRecommendation,
    InterviewFeedbackVisibility,
    InterviewRoundOutcomeVote,
} from '@careernest/shared';

// ─── Agora helpers ────────────────────────────────────────────────────────────

function isAgoraConfigured(): boolean {
    return !!(env.AGORA_APP_ID && env.AGORA_APP_CERTIFICATE);
}

/**
 * Generate an Agora RTC token for an interview participant.
 * Returns null when Agora is not configured (dev environments).
 * UID 0 means Agora auto-assigns; any client UID is permitted by this token.
 */
function generateAgoraToken(channelName: string, uid: number): string | null {
    if (!isAgoraConfigured()) return null;
    const expireTime = Math.floor(Date.now() / 1000) + 7200; // 2 hours
    return RtcTokenBuilder.buildTokenWithUid(
        env.AGORA_APP_ID,
        env.AGORA_APP_CERTIFICATE,
        channelName,
        uid,
        RtcRole.PUBLISHER,
        expireTime,
    );
}

function extractLinkedCompanyId(companyRef: unknown): string {
    if (!companyRef) return '';
    if (Array.isArray(companyRef)) {
        const first = companyRef[0];
        if (!first) return '';
        if (typeof first === 'string') return first;
        if (typeof first === 'object' && first !== null && '$id' in first) {
            return String(first.$id);
        }
        return '';
    }
    if (typeof companyRef === 'string') return companyRef;
    if (typeof companyRef === 'object' && companyRef !== null && '$id' in companyRef) {
        return String(companyRef.$id);
    }
    return '';
}

export interface InterviewBackfillResult {
    dryRun: boolean;
    scannedCount: number;
    wouldCreate: {
        pipelines: number;
        rounds: number;
        participants: number;
        feedback: number;
        sessionLogs: number;
    };
    wouldUpdate: {
        interviews: number;
    };
    reusableExisting: {
        pipelines: number;
        rounds: number;
    };
    skipped: {
        interviews: number;
    };
}

// ─── Service ──────────────────────────────────────────────────────────────────

export class InterviewService {
    private readonly databaseId = env.APPWRITE_DATABASE_ID;
    private readonly collectionId = env.COLLECTION_INTERVIEWS;

    // ─── Internal helper ─────────────────────────────────────────────────────

    private async getInterview(interviewId: string, tenantId: string): Promise<Record<string, unknown>> {
        try {
            const doc = await databases.getDocument(
                this.databaseId,
                this.collectionId,
                interviewId,
            ) as Record<string, unknown>;
            if (doc.tenantId !== tenantId) throw new NotFoundError('Interview');
            return doc;
        } catch (err) {
            if (err instanceof NotFoundError) throw err;
            throw new NotFoundError('Interview');
        }
    }

    private getSessionWindow(interview: Record<string, unknown>): InterviewSessionWindow {
        return getInterviewSessionWindow({
            scheduledAt: interview.scheduledAt,
            durationMinutes: interview.durationMinutes,
        });
    }

    private getRoundStatusFromInterviewStatus(status: string): InterviewRoundStatus {
        switch (status) {
            case 'scheduled':
                return 'scheduled';
            case 'ongoing':
                return 'active';
            case 'completed':
                return 'completed';
            case 'cancelled':
                return 'cancelled';
            case 'no_show':
                return 'no_show';
            default:
                return 'scheduled';
        }
    }

    private getRoundOutcomeFromInterviewResult(result: string | undefined): InterviewRoundOutcome {
        if (result === 'pass') return 'pass';
        if (result === 'fail') return 'fail';
        return 'pending';
    }

    private getActiveScheduleKey(tenantId: string, roundId: string, interviewId: string, status: string): string {
        if (status === 'scheduled' || status === 'ongoing') {
            return `${tenantId}:${roundId}:active`;
        }
        return `inactive:${interviewId}`;
    }

    private async ensureLegacyPipelineAndRound(interview: Record<string, unknown>, requesterId: string) {
        const tenantId = String(interview.tenantId);
        const applicationId = String(interview.applicationId);
        const pipeline = await interviewPipelineService.findByApplicationId(tenantId, applicationId);
        let pipelineDoc = pipeline;

        const interviewStatus = String(interview.status || 'scheduled');
        const pipelineStatus = ['scheduled', 'ongoing'].includes(interviewStatus) ? 'active' : interviewStatus === 'completed' ? 'completed' : interviewStatus === 'cancelled' ? 'cancelled' : 'active';

        if (!pipelineDoc) {
            pipelineDoc = await interviewPipelineService.create({
                tenantId,
                applicationId,
                driveId: String(interview.driveId || ''),
                studentId: String(interview.studentId || ''),
                companyId: String(interview.companyId || ''),
                createdBy: requesterId,
                source: 'legacy_interview',
                status: pipelineStatus as any,
                decision: 'pending',
            });
        }

        const existingRound = await interviewRoundService.findByPipelineAndSequence(tenantId, pipelineDoc.$id, 1);
        let roundDoc = existingRound;
        const roundStatus = this.getRoundStatusFromInterviewStatus(interviewStatus);

        if (!roundDoc) {
            roundDoc = await interviewRoundService.create({
                tenantId,
                pipelineId: pipelineDoc.$id,
                applicationId,
                driveId: String(interview.driveId || ''),
                studentId: String(interview.studentId || ''),
                companyId: String(interview.companyId || ''),
                sequence: 1,
                name: 'Interview',
                type: 'general',
                status: roundStatus,
                outcome: this.getRoundOutcomeFromInterviewResult(String(interview.result || 'pending')),
            });
        }

        const scheduledAt = String(interview.scheduledAt);
        const durationMinutes = Number(interview.durationMinutes || 60);
        const scheduledEndAt = new Date(new Date(scheduledAt).getTime() + durationMinutes * 60 * 1000).toISOString();

        const interviewId = String(interview.$id);
        const updatedInterview = await databases.updateDocument(this.databaseId, this.collectionId, interviewId, {
            pipelineId: pipelineDoc.$id,
            roundId: roundDoc.$id,
            roundSequence: 1,
            roundName: 'Interview',
            timezone: 'Asia/Kolkata',
            scheduledEndAt,
            rescheduleCount: 0,
            isLegacy: true,
            version: 1,
            activeScheduleKey: this.getActiveScheduleKey(tenantId, roundDoc.$id, interviewId, interviewStatus),
        });

        return updatedInterview;
    }

    async backfillLegacyInterviews(tenantId: string, requesterId: string, dryRun = false): Promise<InterviewBackfillResult> {
        const pageSize = 100;
        let offset = 0;
        let scannedCount = 0;
        const wouldCreate = {
            pipelines: 0,
            rounds: 0,
            participants: 0,
            feedback: 0,
            sessionLogs: 0,
        };
        const wouldUpdate = { interviews: 0 };
        const reusableExisting = { pipelines: 0, rounds: 0 };
        const skipped = { interviews: 0 };

        while (true) {
            const result = await databases.listDocuments(this.databaseId, this.collectionId, [
                Query.equal('tenantId', tenantId),
                Query.limit(pageSize),
                Query.offset(offset),
                Query.orderAsc('$createdAt'),
            ]);

            if (result.documents.length === 0) break;

            for (const interview of result.documents as Array<Record<string, unknown>>) {
                scannedCount += 1;
                if (interview.pipelineId) {
                    skipped.interviews += 1;
                    continue;
                }

                const interviewId = String(interview.$id);
                const applicationId = String(interview.applicationId || '');
                const driveId = String(interview.driveId || '');
                const studentId = String(interview.studentId || '');
                const companyId = String(interview.companyId || '');
                const interviewStatus = String(interview.status || 'scheduled');
                const pipelineStatus = ['scheduled', 'ongoing'].includes(interviewStatus)
                    ? 'active'
                    : interviewStatus === 'completed'
                        ? 'completed'
                        : interviewStatus === 'cancelled'
                            ? 'cancelled'
                            : 'active';

                let pipeline = await interviewPipelineService.findByApplicationId(tenantId, applicationId);
                if (!pipeline) {
                    wouldCreate.pipelines += 1;
                    if (!dryRun) {
                        pipeline = await interviewPipelineService.create({
                            tenantId,
                            applicationId,
                            driveId,
                            studentId,
                            companyId,
                            createdBy: requesterId,
                            source: 'legacy_interview',
                            status: pipelineStatus as any,
                            decision: 'pending',
                        });
                    }
                } else {
                    reusableExisting.pipelines += 1;
                }

                let round = pipeline
                    ? await interviewRoundService.findByPipelineAndSequence(tenantId, pipeline.$id, 1)
                    : null;
                if (!round) {
                    wouldCreate.rounds += 1;
                    if (!dryRun && pipeline) {
                        round = await interviewRoundService.create({
                            tenantId,
                            pipelineId: pipeline.$id,
                            applicationId,
                            driveId,
                            studentId,
                            companyId,
                            sequence: 1,
                            name: 'Interview',
                            type: 'general',
                            status: this.getRoundStatusFromInterviewStatus(interviewStatus),
                            outcome: this.getRoundOutcomeFromInterviewResult(String(interview.result || 'pending')),
                        });
                    }
                } else {
                    reusableExisting.rounds += 1;
                }

                const participants = await interviewParticipantService.listByInterview(tenantId, interviewId);
                let candidateParticipant = participants.find((participant) => participant.role === 'candidate');
                let interviewerParticipant = participants.find((participant) => participant.role === 'interviewer' || participant.role === 'observer');
                const interviewerName = String(interview.interviewerName || '');
                const interviewerEmail = String(interview.interviewerEmail || '');
                const shouldCreateInterviewer = (interviewerName || interviewerEmail) && !interviewerParticipant;

                if (!candidateParticipant) {
                    wouldCreate.participants += 1;
                    if (!dryRun && round) {
                        candidateParticipant = await interviewParticipantService.create({
                            tenantId,
                            pipelineId: pipeline?.$id || '',
                            roundId: round.$id,
                            interviewId,
                            applicationId,
                            driveId,
                            companyId,
                            studentId,
                            displayName: 'Candidate',
                            role: 'candidate',
                            roomPermission: 'subscriber',
                            isRequired: true,
                            isEvaluator: false,
                            feedbackRequired: false,
                            canViewPrivatePanelChat: false,
                            canViewOtherCandidates: false,
                            attendanceStatus: 'invited',
                        });
                    }
                }

                if (shouldCreateInterviewer) {
                    wouldCreate.participants += 1;
                    if (!dryRun && round) {
                        interviewerParticipant = await interviewParticipantService.create({
                            tenantId,
                            pipelineId: pipeline?.$id || '',
                            roundId: round.$id,
                            interviewId,
                            applicationId,
                            driveId,
                            companyId,
                            displayName: interviewerName || interviewerEmail || 'Interviewer',
                            role: 'interviewer',
                            roomPermission: 'publisher',
                            isRequired: true,
                            isEvaluator: true,
                            feedbackRequired: true,
                            canViewPrivatePanelChat: true,
                            canViewOtherCandidates: false,
                            attendanceStatus: 'invited',
                            externalEmail: interviewerEmail,
                        });
                    }
                }

                const hasLegacyFeedback = Boolean(interview.feedback || interview.result);
                if (hasLegacyFeedback) {
                    const feedbackMatch = round
                        ? await interviewFeedbackService.findByRoundAndEvaluator(
                            tenantId,
                            round.$id,
                            interviewerParticipant?.userId || '',
                            candidateParticipant?.$id || '',
                        )
                        : null;
                    if (!feedbackMatch) {
                        wouldCreate.feedback += 1;
                        if (!dryRun && round) {
                            await interviewFeedbackService.create({
                                tenantId,
                                pipelineId: pipeline?.$id || '',
                                roundId: round.$id,
                                interviewId,
                                applicationId,
                                driveId,
                                studentId,
                                companyId,
                                participantId: candidateParticipant?.$id || '',
                                evaluatorName: interviewerName || 'Legacy Interviewer',
                                status: interview.feedback ? 'submitted' : 'draft',
                                recommendation:
                                    interview.result === 'pass'
                                        ? 'yes'
                                        : interview.result === 'fail'
                                            ? 'no'
                                            : 'mixed',
                                roundOutcomeVote:
                                    interview.result === 'pass'
                                        ? 'pass'
                                        : interview.result === 'fail'
                                            ? 'fail'
                                            : 'hold',
                                criteriaSnapshotJson: JSON.stringify({ legacyFeedback: true }),
                                ratingsJson: JSON.stringify({}),
                                visibility: 'internal',
                                summary: interview.feedback ? String(interview.feedback) : '',
                            });
                        }
                    }
                }

                wouldCreate.sessionLogs += 1;
                if (!dryRun && round) {
                    await interviewSessionLogService.create({
                        tenantId,
                        pipelineId: pipeline?.$id || '',
                        roundId: round.$id,
                        interviewId,
                        roomId: String(interview.roomId || `room_${ID.unique()}`),
                        eventType: 'legacy_interview_backfilled',
                        eventAt: new Date().toISOString(),
                        receivedAt: new Date().toISOString(),
                        source: 'system_job',
                    });
                }

                wouldUpdate.interviews += 1;
                if (!dryRun && round) {
                    const scheduledAt = String(interview.scheduledAt || new Date().toISOString());
                    const durationMinutes = Number(interview.durationMinutes || 60);
                    const scheduledEndAt = new Date(new Date(scheduledAt).getTime() + durationMinutes * 60 * 1000).toISOString();

                    await databases.updateDocument(this.databaseId, this.collectionId, interviewId, {
                        pipelineId: pipeline?.$id || '',
                        roundId: round.$id,
                        roundSequence: 1,
                        roundName: 'Interview',
                        timezone: String(interview.timezone || 'UTC'),
                        scheduledEndAt,
                        rescheduleCount: 0,
                        isLegacy: true,
                        version: Number(interview.version || 0) + 1,
                        activeScheduleKey: this.getActiveScheduleKey(tenantId, round.$id, interviewId, interviewStatus),
                    });
                }
            }

            if (offset + pageSize >= result.total) break;
            offset += pageSize;
        }

        return {
            dryRun,
            scannedCount,
            wouldCreate,
            wouldUpdate,
            reusableExisting,
            skipped,
        };
    }

    // ─── CRUD (unchanged contracts) ──────────────────────────────────────────

    private async resolvePipelineAndRoundForSchedule(
        tenantId: string,
        data: {
            applicationId: string;
            pipelineId?: string;
            roundId?: string;
            roundName?: string;
            roundSequence?: number;
        },
        requesterId: string,
        application: Record<string, unknown>,
    ) {
        let pipelineDoc = data.pipelineId
            ? await interviewPipelineService.getById(data.pipelineId, tenantId)
            : await interviewPipelineService.findByApplicationId(tenantId, data.applicationId);

        if (!pipelineDoc) {
            pipelineDoc = await interviewPipelineService.create({
                tenantId,
                applicationId: data.applicationId,
                driveId: String(application.driveId || ''),
                studentId: String(application.studentId || ''),
                companyId: String(application.companyId || ''),
                createdBy: requesterId,
                source: 'manual',
                status: 'draft',
                decision: 'pending',
            });
        }

        let roundDoc = data.roundId
            ? await interviewRoundService.getById(data.roundId, tenantId)
            : await interviewRoundService.findByPipelineAndSequence(
                tenantId,
                pipelineDoc.$id,
                data.roundSequence || 1,
            );

        if (!roundDoc) {
            roundDoc = await interviewRoundService.create({
                tenantId,
                pipelineId: pipelineDoc.$id,
                applicationId: data.applicationId,
                driveId: String(application.driveId || ''),
                studentId: String(application.studentId || ''),
                companyId: String(pipelineDoc.companyId || application.companyId || ''),
                sequence: data.roundSequence || 1,
                name: data.roundName || 'Interview',
                type: 'general',
                status: 'ready_to_schedule',
                outcome: 'pending',
            });
        }

        if (roundDoc.pipelineId !== pipelineDoc.$id || roundDoc.applicationId !== data.applicationId) {
            throw new ConflictError('Round does not belong to the selected application pipeline');
        }

        if (!['ready_to_schedule', 'scheduled'].includes(roundDoc.status)) {
            throw new ConflictError(`Cannot schedule a round in '${roundDoc.status}' status`);
        }

        return { pipelineDoc, roundDoc };
    }

    private async assertNoActiveRoundSchedule(tenantId: string, roundId: string) {
        const existing = await databases.listDocuments(this.databaseId, this.collectionId, [
            Query.equal('tenantId', tenantId),
            Query.equal('roundId', roundId),
            Query.equal('activeScheduleKey', `${tenantId}:${roundId}:active`),
            Query.limit(1),
        ]);

        if (existing.total > 0) {
            throw new ConflictError('An active interview is already scheduled for this round');
        }
    }

    private async getCompanyIdForDrive(driveId: string, tenantId: string, requesterRole?: string, companyId?: string): Promise<string> {
        if (!driveId) return companyId || '';

        if (requesterRole === 'company') {
            const drive = await driveService.getById(driveId, tenantId, companyId);
            return extractLinkedCompanyId((drive as Record<string, unknown>).companies) || companyId || '';
        }

        try {
            const drive = await driveService.getById(driveId, tenantId);
            return extractLinkedCompanyId((drive as Record<string, unknown>).companies) || companyId || '';
        } catch {
            return companyId || '';
        }
    }

    private participantSummary(participants: Array<{ displayName: string; role: string }>) {
        return JSON.stringify(participants.map((participant) => ({
            displayName: participant.displayName,
            role: participant.role,
        })).slice(0, 20));
    }

    private async createScheduleSideEffects(
        tenantId: string,
        interview: Record<string, unknown>,
        pipeline: Record<string, unknown>,
        round: Record<string, unknown>,
        panelParticipants: Array<{
            userId?: string;
            externalEmail?: string;
            displayName: string;
            role: 'interviewer' | 'observer' | 'coordinator';
            isRequired?: boolean;
            isEvaluator?: boolean;
            feedbackRequired?: boolean;
        }>,
        requesterId: string,
    ) {
        const interviewId = String(interview.$id);
        const roundId = String(round.$id);
        const pipelineId = String(pipeline.$id);
        const scheduledAt = String(interview.scheduledAt);
        const durationMinutes = Number(interview.durationMinutes || 60);
        const feedbackRequiredCount = panelParticipants.filter((participant) => participant.feedbackRequired !== false).length;

        const participantSummary = [
            { displayName: 'Candidate', role: 'candidate' },
            ...panelParticipants.map((participant) => ({
                displayName: participant.displayName,
                role: participant.role,
            })),
        ];

        await interviewParticipantService.create({
            tenantId,
            pipelineId,
            roundId,
            interviewId,
            applicationId: String(interview.applicationId),
            driveId: String(interview.driveId),
            companyId: String(interview.companyId),
            studentId: String(interview.studentId),
            displayName: 'Candidate',
            role: 'candidate',
            roomPermission: 'publisher',
            isRequired: true,
            isEvaluator: false,
            feedbackRequired: false,
            canViewPrivatePanelChat: false,
            canViewOtherCandidates: false,
            attendanceStatus: 'invited',
            userId: String(interview.studentId),
            groupId: String(interview.groupId || ''),
            groupMemberId: String(interview.groupMemberId || ''),
            invitedAt: new Date().toISOString(),
        }).catch((error) => {
            if (!(error instanceof ConflictError)) throw error;
        });

        for (const participant of panelParticipants) {
            await interviewParticipantService.create({
                tenantId,
                pipelineId,
                roundId,
                interviewId,
                applicationId: String(interview.applicationId),
                driveId: String(interview.driveId),
                companyId: String(interview.companyId),
                displayName: participant.displayName,
                role: participant.role,
                roomPermission: participant.role === 'observer' ? 'subscriber' : 'publisher',
                isRequired: participant.isRequired ?? true,
                isEvaluator: participant.isEvaluator ?? participant.role === 'interviewer',
                feedbackRequired: participant.feedbackRequired ?? participant.role === 'interviewer',
                canViewPrivatePanelChat: participant.role !== 'observer',
                canViewOtherCandidates: participant.role !== 'interviewer',
                attendanceStatus: 'invited',
                userId: participant.userId,
                externalEmail: participant.externalEmail,
                groupId: String(interview.groupId || ''),
                groupMemberId: String(interview.groupMemberId || ''),
                invitedAt: new Date().toISOString(),
            }).catch((error) => {
                if (!(error instanceof ConflictError)) throw error;
            });
        }

        await databases.updateDocument(this.databaseId, this.collectionId, interviewId, {
            participantSummaryJson: this.participantSummary(participantSummary),
        }).catch(() => {});

        await interviewRoundService.update(roundId, tenantId, {
            status: 'scheduled',
            scheduledInterviewId: interviewId,
            scheduledAt,
            durationMinutes,
            timezone: String(interview.timezone || 'Asia/Kolkata'),
            format: interview.format as 'video_call' | 'in_person' | 'phone' | 'assignment',
            requiredFeedbackCount: feedbackRequiredCount,
            submittedFeedbackCount: 0,
            feedbackDueAt: new Date(new Date(scheduledAt).getTime() + durationMinutes * 60000 + 48 * 60 * 60 * 1000).toISOString(),
            scorecardSnapshotStatus: 'legacy_missing',
            scorecardSnapshotAt: new Date().toISOString(),
            scorecardSnapshotJson: JSON.stringify([
                { id: 'overall', label: 'Overall evaluation', weight: 1, scale: 'numeric', required: false },
            ]),
        }).catch(() => {});

        await interviewPipelineService.update(pipelineId, tenantId, {
            status: 'active',
            currentRoundId: roundId,
            currentRoundSequence: Number(round.sequence || 1),
            currentRoundName: String(round.name || 'Interview'),
            currentRoundStatus: 'scheduled',
            nextInterviewAt: scheduledAt,
            lastActivityAt: new Date().toISOString(),
            activatedAt: String(pipeline.activatedAt || '') || new Date().toISOString(),
            roundSummaryJson: JSON.stringify([{
                id: roundId,
                sequence: Number(round.sequence || 1),
                name: String(round.name || 'Interview'),
                status: 'scheduled',
                scheduledAt,
            }]),
        }).catch(() => {});

        await interviewSessionLogService.create({
            tenantId,
            pipelineId,
            roundId,
            interviewId,
            roomId: String(interview.roomId || ''),
            eventType: 'interview_scheduled',
            eventAt: new Date().toISOString(),
            receivedAt: new Date().toISOString(),
            source: 'server',
            userId: requesterId,
            payloadJson: JSON.stringify({ scheduledAt, durationMinutes }),
        }).catch(() => {});

        await jobQueue.add('interview.scheduled.email', {
            tenantId,
            interviewId,
            scheduledAt,
            durationMinutes,
            meetingLink: String(interview.meetingLink || ''),
            timezone: String(interview.timezone || 'Asia/Kolkata'),
            roundName: String(round.name || 'Interview'),
        }).catch(() => {});
    }

    async create(tenantId: string, data: {
        applicationId: string;
        scheduledAt: string;
        durationMinutes?: number;
        interviewType?: 'careernest' | 'external';
        format?: 'video_call' | 'in_person' | 'phone' | 'assignment';
        meetingLink?: string;
        interviewerName?: string;
        interviewerEmail?: string;
        notes?: string;
        pipelineId?: string;
        roundId?: string;
        roundName?: string;
        roundSequence?: number;
        timezone?: string;
        groupId?: string;
        groupMemberId?: string;
        sessionMode?: string;
        participants?: Array<{
            userId?: string;
            externalEmail?: string;
            displayName: string;
            role: 'interviewer' | 'observer' | 'coordinator';
            isRequired?: boolean;
            isEvaluator?: boolean;
            feedbackRequired?: boolean;
        }>;
    }, requesterId: string, requesterRole: string, companyId?: string) {
        // Fetch the application to get studentId, driveId, companyId
        const application = await applicationService.getById(data.applicationId, tenantId);
        const applicationDriveId = String(application.driveId || '');
        const driveCompanyId = await this.getCompanyIdForDrive(
            applicationDriveId,
            tenantId,
            requesterRole,
            requesterRole === 'company' ? companyId : companyId,
        );

        // Application must be in interview_scheduled stage or shortlisted
        const validStages = ['shortlisted', 'interview_scheduled'];
        if (!validStages.includes(application.stage as string)) {
            throw new ConflictError(
                `Cannot schedule interview for application in stage: ${application.stage}. Application must be shortlisted first.`
            );
        }

        const pipelineAndRound = await this.resolvePipelineAndRoundForSchedule(
            tenantId,
            data,
            requesterId,
            { ...(application as Record<string, unknown>), companyId: driveCompanyId },
        );
        const { pipelineDoc, roundDoc } = pipelineAndRound;

        await this.assertNoActiveRoundSchedule(tenantId, roundDoc.$id);

        // CareerNest built-in interview always uses video_call + auto-generated room
        const interviewType = data.interviewType ?? 'external';
        const resolvedFormat: 'video_call' | 'in_person' | 'phone' | 'assignment' =
            interviewType === 'careernest' ? 'video_call' : (data.format ?? 'video_call');

        const interviewDocId = ID.unique();
        const needsRoom = resolvedFormat === 'video_call';
        const roomId = needsRoom ? `room_${ID.unique()}` : undefined;

        const interviewData: Record<string, unknown> = {
            tenantId,
            applicationId: data.applicationId,
            driveId: application.driveId,
            studentId: application.studentId,
            companyId: driveCompanyId,
            scheduledAt: data.scheduledAt,
            durationMinutes: data.durationMinutes ?? 60,
            format: resolvedFormat,
            interviewType,
            pipelineId: pipelineDoc.$id,
            roundId: roundDoc.$id,
            roundSequence: roundDoc.sequence,
            roundName: roundDoc.name,
            timezone: data.timezone || 'Asia/Kolkata',
            scheduledEndAt: new Date(new Date(data.scheduledAt).getTime() + (data.durationMinutes ?? 60) * 60000).toISOString(),
            rescheduleCount: 0,
            rescheduleHistoryJson: '[]',
            isLegacy: false,
            sessionMode: data.sessionMode || 'single_candidate',
            groupId: data.groupId || '',
            groupMemberId: data.groupMemberId || '',
            feedbackStatus: (data.participants || []).some((participant) => participant.feedbackRequired !== false) ? 'pending' : 'not_required',
            recordingConsentStatus: 'not_requested',
            activeScheduleKey: this.getActiveScheduleKey(tenantId, roundDoc.$id, interviewDocId, 'scheduled'),
            version: 1,
            status: 'scheduled',
            notes: data.notes || '',
            interviewerName: data.interviewerName || '',
            ...(data.interviewerEmail ? { interviewerEmail: data.interviewerEmail } : {}),
        };

        if (needsRoom) {
            interviewData.roomId = roomId;
            interviewData.meetingLink = `/interview/${roomId}`;
        } else {
            interviewData.meetingLink = data.meetingLink || '';
        }

        let interview = await databases.createDocument(
            this.databaseId,
            this.collectionId,
            interviewDocId,
            interviewData,
        );

        await this.createScheduleSideEffects(
            tenantId,
            interview as Record<string, unknown>,
            pipelineDoc as unknown as Record<string, unknown>,
            roundDoc as unknown as Record<string, unknown>,
            data.participants || [],
            requesterId,
        );

        // Update application stage to interview_scheduled if not already
        if (application.stage !== 'interview_scheduled') {
            try {
                await applicationService.updateStage(
                    data.applicationId,
                    tenantId,
                    'interview_scheduled',
                    requesterRole === 'company' ? companyId : undefined
                );
            } catch {
                // Ignore stage update failure — interview was still created
            }
        }

        return interview;
    }

    async scheduleRound(tenantId: string, roundId: string, data: {
        scheduledAt: string;
        durationMinutes?: number;
        interviewType?: 'careernest' | 'external';
        format?: 'video_call' | 'in_person' | 'phone' | 'assignment';
        meetingLink?: string;
        timezone?: string;
        candidateInstructions?: string;
        preparationNotes?: string;
        participants?: Array<{
            userId?: string;
            externalEmail?: string;
            displayName: string;
            role: 'interviewer' | 'observer' | 'coordinator';
            isRequired?: boolean;
            isEvaluator?: boolean;
            feedbackRequired?: boolean;
        }>;
        groupId?: string;
        sessionMode?: string;
    }, requesterId: string, requesterRole: string, companyId?: string) {
        const round = await interviewRoundService.getById(roundId, tenantId);
        const pipeline = await interviewPipelineService.getById(round.pipelineId, tenantId);
        return this.create(
            tenantId,
            {
                applicationId: round.applicationId,
                scheduledAt: data.scheduledAt,
                durationMinutes: data.durationMinutes,
                interviewType: data.interviewType,
                format: data.format === 'assignment' ? 'video_call' : data.format,
                meetingLink: data.meetingLink,
                notes: data.preparationNotes,
                pipelineId: pipeline.$id,
                roundId: round.$id,
                roundName: round.name,
                roundSequence: round.sequence,
                timezone: data.timezone,
                groupId: data.groupId,
                sessionMode: data.sessionMode,
                participants: data.participants || [],
            },
            requesterId,
            requesterRole,
            companyId,
        );
    }

    async list(tenantId: string, page: number, limit: number, filters: {
        driveId?: string;
        studentId?: string;
        companyId?: string;
        status?: string;
        upcomingOnly?: boolean;
    } = {}) {
        const queries = [
            Query.equal('tenantId', tenantId),
            Query.limit(limit),
            Query.offset((page - 1) * limit),
            Query.orderAsc('scheduledAt'),
        ];

        if (filters.driveId) queries.push(Query.equal('driveId', filters.driveId));
        if (filters.studentId) queries.push(Query.equal('studentId', filters.studentId));
        if (filters.companyId) queries.push(Query.equal('companyId', filters.companyId));
        if (filters.status) queries.push(Query.equal('status', filters.status));
        if (filters.upcomingOnly) {
            queries.push(Query.greaterThanEqual('scheduledAt', new Date().toISOString()));
        }

        const result = await databases.listDocuments(this.databaseId, this.collectionId, queries);

        // Auto-complete interviews that are past their expiry window
        // (3 hours after scheduled end time) and still marked as scheduled/ongoing
        const AUTO_EXPIRE_MS = 3 * 60 * 60 * 1000; // 3 hours after scheduled end
        const now = Date.now();
        const autoCompletePromises: Promise<void>[] = [];

        for (const doc of result.documents) {
            if (doc.status !== 'scheduled' && doc.status !== 'ongoing') continue;

            const scheduledAt = new Date(doc.scheduledAt as string).getTime();
            if (Number.isNaN(scheduledAt)) continue;

            const durationMs = (Number(doc.durationMinutes) || 60) * 60 * 1000;
            const expiryTime = scheduledAt + durationMs + AUTO_EXPIRE_MS;

            if (now > expiryTime) {
                // Mark as completed in DB (fire-and-forget, update local doc immediately)
                doc.status = 'completed';
                autoCompletePromises.push(
                    databases.updateDocument(
                        this.databaseId,
                        this.collectionId,
                        doc.$id,
                        { status: 'completed', endedAt: new Date(expiryTime).toISOString() },
                    ).then(() => {}).catch(() => {}),
                );
            }
        }

        // Don't block the response — let DB updates happen in the background
        if (autoCompletePromises.length > 0) {
            Promise.all(autoCompletePromises).catch(() => {});
        }

        return {
            interviews: result.documents,
            total: result.total,
        };
    }

    async getById(interviewId: string, tenantId?: string, requesterRole?: string, companyId?: string) {
        try {
            const interview = await databases.getDocument(
                this.databaseId,
                this.collectionId,
                interviewId,
            );

            if (tenantId && interview.tenantId !== tenantId) {
                throw new NotFoundError('Interview');
            }

            // Company users can only access interviews for their own company
            if (requesterRole === 'company' && companyId && interview.companyId !== companyId) {
                throw new NotFoundError('Interview');
            }

            return interview;
        } catch (err) {
            if (err instanceof NotFoundError) throw err;
            throw new NotFoundError('Interview');
        }
    }

    async update(interviewId: string, tenantId: string, data: Partial<{
        scheduledAt: string;
        durationMinutes: number;
        format: string;
        meetingLink: string;
        timezone: string;
        interviewerName: string;
        interviewerEmail: string;
        notes: string;
        status: string;
        feedback: string;
        result: string;
    }>, requesterId: string, requesterRole: string, companyId?: string) {
        const interview = await this.getById(interviewId, tenantId);

        // Companies can only update interviews for their own drives
        if (requesterRole === 'company') {
            await driveService.getById(interview.driveId as string, tenantId, companyId ?? requesterId);
        }

        const updateData: Record<string, unknown> = {};
        const isReschedule = Boolean(
            interview.status === 'scheduled' &&
            (data.scheduledAt !== undefined || data.durationMinutes !== undefined || data.format !== undefined || data.meetingLink !== undefined || data.timezone !== undefined),
        );

        if (isReschedule) {
            if (interview.actualStartedAt) {
                throw new ConflictError('Cannot reschedule an interview after a participant has joined. Cancel and recreate the session instead.');
            }

            const history = (() => {
                try {
                    const parsed = JSON.parse(String(interview.rescheduleHistoryJson || '[]'));
                    return Array.isArray(parsed) ? parsed : [];
                } catch {
                    return [];
                }
            })();
            history.push({
                previousScheduledAt: interview.scheduledAt,
                previousDurationMinutes: interview.durationMinutes,
                previousTimezone: interview.timezone || 'Asia/Kolkata',
                changedBy: requesterId,
                changedAt: new Date().toISOString(),
            });
            updateData.rescheduleHistoryJson = JSON.stringify(history);
            updateData.rescheduleCount = Number(interview.rescheduleCount || 0) + 1;
        }

        if (data.scheduledAt !== undefined) updateData.scheduledAt = data.scheduledAt;
        if (data.durationMinutes !== undefined) updateData.durationMinutes = data.durationMinutes;
        if (data.format !== undefined) updateData.format = data.format;
        if (data.meetingLink !== undefined) updateData.meetingLink = data.meetingLink;
        if (data.timezone !== undefined) updateData.timezone = data.timezone;
        if (data.interviewerName !== undefined) updateData.interviewerName = data.interviewerName;
        if (data.interviewerEmail) updateData.interviewerEmail = data.interviewerEmail;
        if (data.notes !== undefined) updateData.notes = data.notes;
        if (data.status !== undefined) updateData.status = data.status;
        if (data.feedback !== undefined) updateData.feedback = data.feedback;
        if (data.result !== undefined) updateData.result = data.result;

        if (updateData.scheduledAt || updateData.durationMinutes) {
            const nextScheduledAt = String(updateData.scheduledAt || interview.scheduledAt);
            const nextDuration = Number(updateData.durationMinutes || interview.durationMinutes || 60);
            updateData.scheduledEndAt = new Date(new Date(nextScheduledAt).getTime() + nextDuration * 60000).toISOString();
        }

        const updated = await databases.updateDocument(
            this.databaseId,
            this.collectionId,
            interviewId,
            updateData,
        );

        if (isReschedule) {
            await interviewSessionLogService.create({
                tenantId,
                pipelineId: String(interview.pipelineId || ''),
                roundId: String(interview.roundId || ''),
                interviewId,
                roomId: String(interview.roomId || ''),
                eventType: 'interview_rescheduled',
                eventAt: new Date().toISOString(),
                receivedAt: new Date().toISOString(),
                source: 'server',
                userId: requesterId,
                payloadJson: JSON.stringify(updateData),
            }).catch(() => {});
            await jobQueue.add('interview.rescheduled.email', {
                tenantId,
                interviewId,
                oldScheduledAt: interview.scheduledAt,
                newScheduledAt: updated.scheduledAt,
                durationMinutes: updated.durationMinutes,
                meetingLink: updated.meetingLink,
                timezone: updated.timezone,
                roundName: updated.roundName,
            }).catch(() => {});

            if (interview.roundId) {
                await interviewRoundService.update(String(interview.roundId), tenantId, {
                    scheduledAt: String(updated.scheduledAt || interview.scheduledAt),
                    durationMinutes: Number(updated.durationMinutes || interview.durationMinutes || 60),
                    timezone: String(updated.timezone || interview.timezone || 'Asia/Kolkata'),
                    format: updated.format as 'video_call' | 'in_person' | 'phone' | 'assignment',
                }).catch(() => {});
            }

            if (interview.pipelineId) {
                await interviewPipelineService.update(String(interview.pipelineId), tenantId, {
                    nextInterviewAt: String(updated.scheduledAt || interview.scheduledAt),
                    lastActivityAt: new Date().toISOString(),
                }).catch(() => {});
                await interviewPipelineService.recalculateCurrentRound({
                    tenantId,
                    pipelineId: String(interview.pipelineId),
                    reason: 'round_scheduled',
                    actorUserId: requesterId,
                }).catch(() => {});
            }
        }

        return updated;
    }

    async cancel(interviewId: string, tenantId: string, requesterId: string, requesterRole: string, companyId?: string, reason = '') {
        const interview = await this.getById(interviewId, tenantId);

        if (requesterRole === 'company') {
            await driveService.getById(interview.driveId as string, tenantId, companyId ?? requesterId);
        }

        if (interview.status === 'completed' || interview.status === 'cancelled') {
            throw new ConflictError(`Cannot cancel interview in status: ${interview.status}`);
        }

        const updated = await databases.updateDocument(
            this.databaseId,
            this.collectionId,
            interviewId,
            {
                status: 'cancelled',
                endedAt: new Date().toISOString(),
                cancelledAt: new Date().toISOString(),
                cancelledBy: requesterId,
                cancelReason: reason,
                activeScheduleKey: `inactive:${interviewId}`,
            },
        );

        if (interview.roundId) {
            await interviewRoundService.update(String(interview.roundId), tenantId, {
                status: 'ready_to_schedule',
            }).catch(() => {});
        }

        if (interview.pipelineId) {
            await interviewPipelineService.recalculateCurrentRound({
                tenantId,
                pipelineId: String(interview.pipelineId),
                reason: 'round_cancelled',
                actorUserId: requesterId,
            }).catch(() => {});
        }

        await interviewSessionLogService.create({
            tenantId,
            pipelineId: String(interview.pipelineId || ''),
            roundId: String(interview.roundId || ''),
            interviewId,
            roomId: String(interview.roomId || ''),
            eventType: 'interview_cancelled',
            eventAt: new Date().toISOString(),
            receivedAt: new Date().toISOString(),
            source: 'server',
            userId: requesterId,
            payloadJson: JSON.stringify({ reason }),
        }).catch(() => {});

        await jobQueue.add('interview.cancelled.email', {
            tenantId,
            interviewId,
            scheduledAt: interview.scheduledAt,
            cancellationReason: reason,
        }).catch(() => {});

        return updated;
    }

    /** Get room details for joining a video interview (validates access) */
    async getRoomDetails(roomId: string, tenantId: string, userId: string, userRole: string, companyId?: string) {
        const interviews = await databases.listDocuments(this.databaseId, this.collectionId, [
            Query.equal('tenantId', tenantId),
            Query.equal('roomId', roomId),
            Query.limit(1),
        ]);

        if (interviews.total === 0) {
            throw new NotFoundError('Interview room');
        }

        const interview = interviews.documents[0];

        // Verify access:
        // - Student can only join their own interview
        // - Company can only join interviews for their own company
        // - TPO/TPO_ASSISTANT can join any interview in their tenant
        if (userRole === 'student' && interview.studentId !== userId) {
            throw new ForbiddenError('You are not a participant in this interview');
        }

        if (userRole === 'company' && companyId && interview.companyId !== companyId) {
            throw new ForbiddenError('You are not authorized to access this interview');
        }

        if (interview.status === 'cancelled') {
            throw new ConflictError('This interview has been cancelled');
        }

        // Auto-complete if 3 hours past the scheduled end time
        const AUTO_EXPIRE_MS = 3 * 60 * 60 * 1000;
        const scheduledAt = new Date(interview.scheduledAt as string).getTime();
        const durationMs = (Number(interview.durationMinutes) || 60) * 60 * 1000;
        if (
            (interview.status === 'scheduled' || interview.status === 'ongoing') &&
            Date.now() > scheduledAt + durationMs + AUTO_EXPIRE_MS
        ) {
            // Update DB in the background
            databases.updateDocument(this.databaseId, this.collectionId, interview.$id, {
                status: 'completed',
                endedAt: new Date(scheduledAt + durationMs + AUTO_EXPIRE_MS).toISOString(),
            }).catch(() => {});
            interview.status = 'completed';
        }

        if (interview.status === 'completed') {
            throw new ConflictError('This interview has already ended');
        }

        const sessionWindow = this.getSessionWindow(interview as Record<string, unknown>);

        return {
            roomId,
            interviewId: interview.$id,
            applicationId: interview.applicationId,
            driveId: interview.driveId,
            studentId: interview.studentId,
            scheduledAt: interview.scheduledAt,
            durationMinutes: interview.durationMinutes,
            format: interview.format,
            status: interview.status,
            sessionStatus: sessionWindow.status,
            sessionWindow,
            notes: interview.notes,
            interviewerName: interview.interviewerName,
        };
    }

    // ─── Video session lifecycle ──────────────────────────────────────────────

    /**
     * Compatibility endpoint for legacy clients.
     * Delegates to joinVideoSession with interviewer role.
     * Roles allowed: TPO, TPO_ASSISTANT, company.
     */
    async startVideoSession(interviewId: string, tenantId: string, userId: string, userName: string, userRole: string, companyId?: string): Promise<{
        interview: Record<string, unknown>;
        agoraToken: string | null;
        agoraAppId: string;
        channelName: string;
        sessionStatus: string;
        sessionWindow: InterviewSessionWindow;
    }> {
        return this.joinVideoSession(interviewId, tenantId, userId, userName, userRole, companyId);
    }

    /**
     * Join an active video interview session.
     * Returns Agora RTC credentials — all participants are publishers.
     * Students can only join their own interview.
     */
    async joinVideoSession(interviewId: string, tenantId: string, userId: string, userName: string, userRole: string, companyId?: string): Promise<{
        interview: Record<string, unknown>;
        participant: Record<string, unknown> | null;
        participants: Record<string, unknown>[];
        agoraToken: string | null;
        agoraAppId: string;
        agoraUid: number;
        channelName: string;
        ablyChannelName: string;
        roomRole: string;
        sessionStatus: string;
        sessionWindow: InterviewSessionWindow;
    }> {
        const interview = await this.getInterview(interviewId, tenantId);

        if ((interview.format as string) !== 'video_call') {
            throw new AppError(400, 'INVALID_OPERATION', 'This is not a video call interview');
        }

        if ((interview.status as string) === 'cancelled') {
            throw new ConflictError('This interview has been cancelled');
        }

        const sessionWindow = this.getSessionWindow(interview);
        if (sessionWindow.status === 'waiting_for_start') {
            throw new ConflictError('Interview will start soon');
        }
        if (sessionWindow.status === 'ended') {
            throw new ConflictError('This interview session has ended.');
        }

        // Students can only join their own interview
        if (userRole === 'student' && interview.studentId !== userId) {
            throw new ForbiddenError('You are not a participant in this interview');
        }

        // Company users can only join their own company's interviews
        if (userRole === 'company' && companyId && interview.companyId !== companyId) {
            throw new ForbiddenError('You are not authorized to access this interview');
        }

        // Use roomId as Agora channel name (unique per interview)
        const channelName = (interview.roomId as string) || interviewId;
        const now = new Date().toISOString();
        const participant = await this.resolveJoiningParticipant(
            tenantId,
            interview,
            userId,
            userName,
            userRole,
        );
        const agoraUid = participant?.agoraUid || this.stableAgoraUid(String(participant?.$id || userId));
        const agoraToken = generateAgoraToken(channelName, agoraUid);

        if (participant) {
            await interviewParticipantService.update(participant.$id, tenantId, {
                attendanceStatus: 'joined',
                firstJoinedAt: participant.firstJoinedAt || now,
                lastSeenAt: now,
                agoraUid,
            }).catch(() => {});
        }

        if (interview.status === 'scheduled') {
            await databases.updateDocument(this.databaseId, this.collectionId, interviewId, {
                status: 'ongoing',
                actualStartedAt: interview.actualStartedAt || now,
            }).then((updated) => {
                Object.assign(interview, updated);
            }).catch(() => {});
            if (interview.roundId) {
                await interviewRoundService.update(String(interview.roundId), tenantId, { status: 'active' }).catch(() => {});
            }
            if (interview.pipelineId) {
                await interviewPipelineService.recalculateCurrentRound({
                    tenantId,
                    pipelineId: String(interview.pipelineId),
                    reason: 'round_scheduled',
                    actorUserId: userId,
                }).catch(() => {});
            }
        }

        await interviewSessionLogService.create({
            tenantId,
            pipelineId: String(interview.pipelineId || ''),
            roundId: String(interview.roundId || ''),
            interviewId,
            roomId: channelName,
            eventType: 'participant_joined',
            eventAt: now,
            receivedAt: now,
            source: 'server',
            participantId: participant?.$id,
            userId,
            payloadJson: JSON.stringify({ role: participant?.role || userRole }),
        }).catch(() => {});

        const participants = await interviewParticipantService.listByInterview(tenantId, interviewId).catch(() => []);

        return {
            interview,
            participant: participant as unknown as Record<string, unknown> | null,
            participants: participants as unknown as Record<string, unknown>[],
            agoraToken,
            agoraAppId: env.AGORA_APP_ID,
            agoraUid,
            channelName,
            ablyChannelName: `interview:${channelName}`,
            roomRole: String(participant?.roomPermission || 'publisher'),
            sessionStatus: sessionWindow.status,
            sessionWindow,
        };
    }

    private stableAgoraUid(seed: string): number {
        let hash = 0;
        for (let index = 0; index < seed.length; index += 1) {
            hash = ((hash << 5) - hash + seed.charCodeAt(index)) | 0;
        }
        return Math.abs(hash % 2_000_000_000) + 1;
    }

    private async resolveJoiningParticipant(
        tenantId: string,
        interview: Record<string, unknown>,
        userId: string,
        userName: string,
        userRole: string,
    ) {
        const interviewId = String(interview.$id);
        const existing = await interviewParticipantService.findByInterviewAndUser(tenantId, interviewId, userId);
        if (existing) return existing;

        if (userRole === 'student' && String(interview.studentId) === userId) {
            return interviewParticipantService.create({
                tenantId,
                pipelineId: String(interview.pipelineId || ''),
                roundId: String(interview.roundId || ''),
                interviewId,
                applicationId: String(interview.applicationId),
                driveId: String(interview.driveId),
                companyId: String(interview.companyId),
                studentId: userId,
                userId,
                displayName: userName || 'Candidate',
                role: 'candidate',
                roomPermission: 'publisher',
                isRequired: true,
                isEvaluator: false,
                feedbackRequired: false,
                canViewPrivatePanelChat: false,
                canViewOtherCandidates: false,
                attendanceStatus: 'invited',
            }).catch((error) => {
                if (error instanceof ConflictError) {
                    return interviewParticipantService.findByInterviewAndUser(tenantId, interviewId, userId);
                }
                throw error;
            });
        }

        if (['company', 'tpo', 'tpo_assistant', 'super_admin'].includes(userRole)) {
            return interviewParticipantService.create({
                tenantId,
                pipelineId: String(interview.pipelineId || ''),
                roundId: String(interview.roundId || ''),
                interviewId,
                applicationId: String(interview.applicationId),
                driveId: String(interview.driveId),
                companyId: String(interview.companyId),
                userId,
                displayName: userName || 'Observer',
                role: userRole === 'company' ? 'interviewer' : 'coordinator',
                roomPermission: userRole === 'company' ? 'publisher' : 'moderator',
                isRequired: false,
                isEvaluator: userRole === 'company',
                feedbackRequired: false,
                canViewPrivatePanelChat: true,
                canViewOtherCandidates: true,
                attendanceStatus: 'invited',
            }).catch((error) => {
                if (error instanceof ConflictError) {
                    return interviewParticipantService.findByInterviewAndUser(tenantId, interviewId, userId);
                }
                throw error;
            });
        }

        return null;
    }

    async appendSessionEvents(interviewId: string, tenantId: string, userId: string, events: Array<{ eventType: string; eventAt?: string; payload?: Record<string, unknown> }>) {
        const interview = await this.getInterview(interviewId, tenantId);
        const receivedAt = new Date().toISOString();
        const logs = await Promise.all(events.map((event, index) => interviewSessionLogService.create({
            tenantId,
            pipelineId: String(interview.pipelineId || ''),
            roundId: String(interview.roundId || ''),
            interviewId,
            roomId: String(interview.roomId || ''),
            eventType: event.eventType,
            eventAt: event.eventAt || receivedAt,
            receivedAt,
            source: 'client',
            userId,
            sequenceNumber: index + 1,
            payloadJson: JSON.stringify(event.payload || {}),
        })));
        return { stored: logs.length };
    }

    async heartbeat(interviewId: string, tenantId: string, userId: string, userRole: string, companyId?: string) {
        const interview = await this.getInterview(interviewId, tenantId);
        if (userRole === 'student' && interview.studentId !== userId) {
            throw new ForbiddenError('You are not a participant in this interview');
        }
        if (userRole === 'company' && companyId && interview.companyId !== companyId) {
            throw new ForbiddenError('You are not authorized to access this interview');
        }

        const participant = await interviewParticipantService.findByInterviewAndUser(tenantId, interviewId, userId);
        if (participant) {
            await interviewParticipantService.update(participant.$id, tenantId, {
                lastSeenAt: new Date().toISOString(),
                attendanceStatus: 'joined',
            });
        }
        return {
            ok: true,
            participantId: participant?.$id || '',
            sessionWindow: this.getSessionWindow(interview),
        };
    }

    async refreshVideoSessionToken(interviewId: string, tenantId: string, userId: string, userRole: string, companyId?: string) {
        const interview = await this.getInterview(interviewId, tenantId);

        if ((interview.format as string) !== 'video_call') {
            throw new AppError(400, 'INVALID_OPERATION', 'This is not a video call interview');
        }
        if ((interview.status as string) === 'cancelled') {
            throw new ConflictError('This interview has been cancelled');
        }
        if (userRole === 'student' && interview.studentId !== userId) {
            throw new ForbiddenError('You are not a participant in this interview');
        }
        if (userRole === 'company' && companyId && interview.companyId !== companyId) {
            throw new ForbiddenError('You are not authorized to access this interview');
        }

        const participant = await interviewParticipantService.findByInterviewAndUser(tenantId, interviewId, userId);
        const agoraUid = participant?.agoraUid || this.stableAgoraUid(String(participant?.$id || userId));
        const channelName = String(interview.roomId || interviewId);
        const sessionWindow = this.getSessionWindow(interview);

        if (sessionWindow.status === 'waiting_for_start') {
            throw new ConflictError('Interview will start soon');
        }
        if (sessionWindow.status === 'ended') {
            throw new ConflictError('This interview session has ended.');
        }

        return {
            agoraToken: generateAgoraToken(channelName, agoraUid),
            agoraAppId: env.AGORA_APP_ID,
            agoraUid,
            channelName,
            ablyChannelName: `interview:${channelName}`,
            sessionStatus: sessionWindow.status,
            sessionWindow,
        };
    }

    async extendVideoSession(interviewId: string, tenantId: string, addedMinutes: 30 | 45 | 60, userId: string, userName: string, requesterRole?: string, companyId?: string): Promise<{
        interview: Record<string, unknown>;
        sessionStatus: string;
        sessionWindow: InterviewSessionWindow;
    }> {
        const interview = await this.getInterview(interviewId, tenantId);

        if ((interview.format as string) !== 'video_call') {
            throw new AppError(400, 'INVALID_OPERATION', 'This is not a video call interview');
        }

        if ((interview.status as string) === 'cancelled') {
            throw new ConflictError('This interview has been cancelled');
        }

        // Company users can only extend their own company's interviews
        if (requesterRole === 'company' && companyId && interview.companyId !== companyId) {
            throw new ForbiddenError('You are not authorized to modify this interview');
        }

        const currentWindow = this.getSessionWindow(interview);
        if (currentWindow.status === 'waiting_for_start') {
            throw new ConflictError('Interview will start soon');
        }
        if (currentWindow.status === 'ended') {
            throw new ConflictError('This interview session has ended.');
        }

        const currentDuration = Number(interview.durationMinutes || 60);
        const nextDuration = Math.max(1, currentDuration) + addedMinutes;

        const updated = await databases.updateDocument(
            this.databaseId,
            this.collectionId,
            interviewId,
            {
                durationMinutes: nextDuration,
            },
        );

        const sessionWindow = this.getSessionWindow(updated as Record<string, unknown>);

        const roomId = String(updated.roomId || interview.roomId || '');
        if (roomId) {
            await publishInterviewSignal({
                roomId,
                senderId: userId,
                senderName: userName || 'Interviewer',
                type: 'interview_time_extended',
                payload: {
                    addedMinutes,
                    newEndTime: sessionWindow.endTime,
                },
            });
        }

        return {
            interview: updated as Record<string, unknown>,
            sessionStatus: sessionWindow.status,
            sessionWindow,
        };
    }

    /**
     * End a video interview session.
     * Transitions status: ongoing → completed.
     * Roles allowed: TPO, TPO_ASSISTANT, company.
     */
    async endVideoSession(interviewId: string, tenantId: string, requesterRole?: string, companyId?: string): Promise<Record<string, unknown>> {
        const interview = await this.getInterview(interviewId, tenantId);

        if ((interview.format as string) !== 'video_call') {
            throw new AppError(400, 'INVALID_OPERATION', 'Cannot end a video session for a non-video interview');
        }

        if ((interview.status as string) === 'cancelled') {
            throw new ConflictError('This interview has been cancelled');
        }

        // Company users can only end their own company's interviews
        if (requesterRole === 'company' && companyId && interview.companyId !== companyId) {
            throw new ForbiddenError('You are not authorized to modify this interview');
        }

        const sessionWindow = this.getSessionWindow(interview);
        if (!sessionWindow.canJoin) {
            throw new ConflictError('This interview session has ended.');
        }

        const updated = await databases.updateDocument(
            this.databaseId,
            this.collectionId,
            interviewId,
            {
                status: 'completed',
                endedAt: new Date().toISOString(),
                actualEndedAt: new Date().toISOString(),
                activeScheduleKey: `inactive:${interviewId}`,
            },
        );

        if (interview.roundId) {
            const roundId = String(interview.roundId);
            const participants = await interviewParticipantService.listByRound(tenantId, roundId).catch(() => []);
            const requiredFeedback = participants.filter((participant) => participant.feedbackRequired).length;
            await interviewRoundService.update(roundId, tenantId, {
                status: requiredFeedback > 0 ? 'feedback_pending' : 'completed',
                requiredFeedbackCount: requiredFeedback,
                feedbackDueAt: new Date(Date.now() + 48 * 60 * 60 * 1000).toISOString(),
            }).catch(() => {});
        }

        if (interview.pipelineId) {
            await interviewPipelineService.recalculateCurrentRound({
                tenantId,
                pipelineId: String(interview.pipelineId),
                reason: 'round_completed',
                actorUserId: '',
            }).catch(() => {});
        }

        await interviewSessionLogService.create({
            tenantId,
            pipelineId: String(interview.pipelineId || ''),
            roundId: String(interview.roundId || ''),
            interviewId,
            roomId: String(interview.roomId || ''),
            eventType: 'session_ended',
            eventAt: new Date().toISOString(),
            receivedAt: new Date().toISOString(),
            source: 'server',
        }).catch(() => {});

        await jobQueue.add('interview.feedback_due.email', {
            tenantId,
            interviewId,
            roundId: interview.roundId,
        }).catch(() => {});

        return updated as Record<string, unknown>;
    }
}

export const interviewService = new InterviewService();

// ─── Code execution (server-side executor) ───────────────────────────────────

const EXECUTION_TIMEOUT_MS = 15_000;
const MAX_EXECUTION_OUTPUT_BYTES = 128 * 1024;

interface ExecutionResult {
    stdout: string;
    stderr: string;
    exitCode: number;
}

interface LanguageConfig {
    sourceFile: string;
    compile?: (sourcePath: string) => { command: string; args: string[] };
    run: (sourcePath: string) => { command: string; args: string[] };
}

const LANGUAGE_CONFIG: Record<string, LanguageConfig> = {
    javascript: {
        sourceFile: 'main.js',
        run: (sourcePath) => ({ command: 'node', args: [sourcePath] }),
    },
    python: {
        sourceFile: 'main.py',
        run: (sourcePath) => ({ command: 'python3', args: [sourcePath] }),
    },
    c: {
        sourceFile: 'main.c',
        compile: (sourcePath) => ({ command: 'gcc', args: [sourcePath, '-O2', '-std=c11', '-o', 'main'] }),
        run: () => ({ command: './main', args: [] }),
    },
    cpp: {
        sourceFile: 'main.cpp',
        compile: (sourcePath) => ({ command: 'g++', args: [sourcePath, '-O2', '-std=c++17', '-o', 'main'] }),
        run: () => ({ command: './main', args: [] }),
    },
    java: {
        sourceFile: 'Main.java',
        compile: () => ({ command: 'javac', args: ['Main.java'] }),
        run: () => ({ command: 'java', args: ['Main'] }),
    },
    kotlin: {
        sourceFile: 'Main.kt',
        compile: () => ({ command: 'kotlinc', args: ['Main.kt', '-include-runtime', '-d', 'main.jar'] }),
        run: () => ({ command: 'java', args: ['-jar', 'main.jar'] }),
    },
    go: {
        sourceFile: 'main.go',
        run: (sourcePath) => ({ command: 'go', args: ['run', sourcePath] }),
    },
    typescript: {
        sourceFile: 'main.ts',
        run: (sourcePath) => ({ command: 'npx', args: ['ts-node', sourcePath] }),
    },
    rust: {
        sourceFile: 'main.rs',
        compile: (sourcePath) => ({ command: 'rustc', args: [sourcePath, '-o', 'main'] }),
        run: () => ({ command: './main', args: [] }),
    },
    csharp: {
        sourceFile: 'Main.cs',
        run: (sourcePath) => ({ command: 'dotnet', args: ['script', sourcePath] }),
    },
    swift: {
        sourceFile: 'main.swift',
        run: (sourcePath) => ({ command: 'swift', args: [sourcePath] }),
    },
    php: {
        sourceFile: 'main.php',
        run: (sourcePath) => ({ command: 'php', args: [sourcePath] }),
    },
    ruby: {
        sourceFile: 'main.rb',
        run: (sourcePath) => ({ command: 'ruby', args: [sourcePath] }),
    },
    dart: {
        sourceFile: 'main.dart',
        run: (sourcePath) => ({ command: 'dart', args: ['run', sourcePath] }),
    },
};

async function runProcess(opts: {
    command: string;
    args: string[];
    cwd: string;
    stdin?: string;
    timeoutMs?: number;
}): Promise<ExecutionResult> {
    return new Promise((resolve, reject) => {
        let stdout = '';
        let stderr = '';
        let outputLimitReached = false;
        let timedOut = false;

        // Use a minimal environment — never inherit full process.env which
        // contains secrets (DB credentials, API keys, JWT_SECRET, etc.).
        const safeEnv = {
            PATH: process.env.PATH || '/usr/local/bin:/usr/bin:/bin',
            HOME: opts.cwd,
            TMPDIR: opts.cwd,
            LANG: 'en_US.UTF-8',
        } as unknown as NodeJS.ProcessEnv;

        const child = spawn(opts.command, opts.args, {
            cwd: opts.cwd,
            stdio: 'pipe',
            env: safeEnv,
        });

        const truncateOutput = (value: string) => {
            if (Buffer.byteLength(value) <= MAX_EXECUTION_OUTPUT_BYTES) {
                return value;
            }

            let truncated = value;
            while (Buffer.byteLength(truncated) > MAX_EXECUTION_OUTPUT_BYTES) {
                truncated = truncated.slice(0, Math.max(0, truncated.length - 1024));
            }
            return truncated;
        };

        const enforceOutputLimit = () => {
            if (outputLimitReached) return;

            const currentSize = Buffer.byteLength(stdout) + Buffer.byteLength(stderr);
            if (currentSize <= MAX_EXECUTION_OUTPUT_BYTES) return;

            outputLimitReached = true;
            child.kill('SIGKILL');
        };

        child.stdout.on('data', (chunk) => {
            stdout += chunk.toString();
            enforceOutputLimit();
        });

        child.stderr.on('data', (chunk) => {
            stderr += chunk.toString();
            enforceOutputLimit();
        });

        child.on('error', (error: NodeJS.ErrnoException) => {
            if (error.code === 'ENOENT') {
                reject(new AppError(400, 'EXECUTOR_MISSING', `Executor command not found: ${opts.command}`));
                return;
            }
            reject(error);
        });

        const timeout = setTimeout(() => {
            timedOut = true;
            child.kill('SIGKILL');
        }, opts.timeoutMs ?? EXECUTION_TIMEOUT_MS);

        child.on('close', (code) => {
            clearTimeout(timeout);
            if (timedOut) {
                resolve({
                    stdout: truncateOutput(stdout),
                    stderr: `${truncateOutput(stderr)}\nExecution timed out after ${(opts.timeoutMs ?? EXECUTION_TIMEOUT_MS) / 1000}s`.trim(),
                    exitCode: 124,
                });
                return;
            }

            if (outputLimitReached) {
                resolve({
                    stdout: truncateOutput(stdout),
                    stderr: `${truncateOutput(stderr)}\nExecution stopped after exceeding the output limit of ${MAX_EXECUTION_OUTPUT_BYTES / 1024}KB`.trim(),
                    exitCode: 125,
                });
                return;
            }

            resolve({
                stdout: truncateOutput(stdout),
                stderr: truncateOutput(stderr),
                exitCode: typeof code === 'number' ? code : 1,
            });
        });

        child.stdin.write(opts.stdin ?? '');
        child.stdin.end();
    });
}

export async function executeCode(opts: {
    language: string;
    code: string;
    stdin?: string;
}): Promise<{
    stdout: string;
    stderr: string;
    exitCode: number;
}> {
    if (!env.ENABLE_SERVER_CODE_EXECUTION || ['production', 'staging'].includes(env.NODE_ENV)) {
        throw new ServiceUnavailableError(
            'Server-side code execution is disabled until an isolated runner is configured'
        );
    }

    const config = LANGUAGE_CONFIG[opts.language];
    if (!config) {
        throw new AppError(400, 'UNSUPPORTED_LANGUAGE', `Language '${opts.language}' is not supported`);
    }

    const workDir = await mkdtemp(join(tmpdir(), 'careernest-exec-'));

    try {
        const sourcePath = join(workDir, config.sourceFile);
        await writeFile(sourcePath, opts.code, 'utf-8');

        if (config.compile) {
            const compileStep = config.compile(sourcePath);
            const compileResult = await runProcess({
                command: compileStep.command,
                args: compileStep.args,
                cwd: workDir,
                timeoutMs: EXECUTION_TIMEOUT_MS,
            });

            if (compileResult.exitCode !== 0) {
                return {
                    stdout: compileResult.stdout,
                    stderr: compileResult.stderr,
                    exitCode: compileResult.exitCode,
                };
            }
        }

        const runStep = config.run(sourcePath);
        const runResult = await runProcess({
            command: runStep.command,
            args: runStep.args,
            cwd: workDir,
            stdin: opts.stdin,
            timeoutMs: EXECUTION_TIMEOUT_MS,
        });

        return {
            stdout: runResult.stdout,
            stderr: runResult.stderr,
            exitCode: runResult.exitCode,
        };
    } finally {
        await rm(workDir, { recursive: true, force: true });
    }
}
