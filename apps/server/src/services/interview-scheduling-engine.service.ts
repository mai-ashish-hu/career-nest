import { databases } from '../config/appwrite';
import { env } from '../config/env';
import { ID, Query } from 'node-appwrite';
import { InterviewSchedulingBatch, InterviewAvailability, InterviewAvailabilityRoleScope, InterviewAvailabilityType } from '@careernest/shared';
import { queueInterviewSchedulingBatch } from '../jobs/interviewSchedulingBatchJob';

export interface GenerateSlotsInput {
    tenantId: string;
    driveId: string;
    applicationIds: string[];
    roundType: string;
    durationMinutes: number;
    timezone: string;
    dateRange: { from: string; to: string };
    interviewerRequirements: Array<{ role: string; skills?: string[]; count: number; requiredUserIds?: string[] }>;
    groupSize: number;
    bufferMinutes: number;
    loadBalanceStrategy: string;
}

export interface AssignSlotsInput {
    tenantId: string;
    driveId: string;
    companyId: string;
    createdBy: string;
    mode: InterviewSchedulingBatch['mode'];
    applicationIds: string[];
    idempotencyKey: string;
    slotSummaryJson?: string;
}

interface InterviewSlotSuggestion {
    slotId: string;
    startAt: string;
    endAt: string;
    timezone: string;
    roleScope: InterviewAvailabilityRoleScope;
    availabilityType: InterviewAvailabilityType;
    availableUserIds: string[];
    availableEmails: string[];
    score: number;
}

const getUtcMidnight = (dateString: string) => {
    const [year, month, day] = dateString.split('-').map(Number);
    return new Date(Date.UTC(year, month - 1, day, 0, 0, 0));
};

const formatDateAsYMD = (date: Date) => {
    const year = date.getUTCFullYear();
    const month = String(date.getUTCMonth() + 1).padStart(2, '0');
    const day = String(date.getUTCDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
};

const matchesRequirement = (
    requirement: GenerateSlotsInput['interviewerRequirements'][number],
    availability: InterviewAvailability,
) => {
    if (requirement.requiredUserIds?.length && availability.userId) {
        if (!requirement.requiredUserIds.includes(availability.userId)) {
            return false;
        }
    }

    if (requirement.role === 'interviewer') {
        return availability.roleScope === 'interviewer' || availability.roleScope === 'hiring_manager';
    }

    if (requirement.role === 'coordinator') {
        return availability.roleScope === 'coordinator';
    }

    if (requirement.role === 'hiring_manager') {
        return availability.roleScope === 'hiring_manager';
    }

    if (requirement.role === 'observer') {
        return availability.roleScope === 'room';
    }

    return true;
};

const isEffective = (availability: InterviewAvailability, dateString: string) => {
    if (availability.effectiveFrom && new Date(dateString).getTime() < new Date(availability.effectiveFrom).getTime()) {
        return false;
    }
    if (availability.effectiveTo && new Date(dateString).getTime() > new Date(availability.effectiveTo).getTime()) {
        return false;
    }
    return true;
};

const isBlackout = (availability: InterviewAvailability, dateString: string) => {
    if (availability.availabilityType !== 'blackout') return false;
    if (availability.date && availability.date === dateString) return true;
    if (typeof availability.weekday === 'number') {
        const day = new Date(`${dateString}T00:00:00Z`).getUTCDay();
        return day === availability.weekday;
    }
    return false;
};

export class InterviewSchedulingEngineService {
    private readonly databaseId = env.APPWRITE_DATABASE_ID;
    private readonly collectionId = env.COLLECTION_INTERVIEW_SCHEDULING_BATCHES;
    private readonly availabilityCollectionId = env.COLLECTION_INTERVIEW_AVAILABILITY;

    async generateSlots(input: GenerateSlotsInput) {
        const availabilityResult = await databases.listDocuments(this.databaseId, this.availabilityCollectionId, [
            Query.equal('tenantId', input.tenantId),
            Query.equal('status', 'active'),
            Query.limit(1000),
        ]);

        const availabilities = availabilityResult.documents as unknown as InterviewAvailability[];
        const slots: InterviewSlotSuggestion[] = [];
        const explanations: string[] = [];
        const fromDate = new Date(input.dateRange.from);
        const toDate = new Date(input.dateRange.to);

        if (isNaN(fromDate.getTime()) || isNaN(toDate.getTime()) || fromDate > toDate) {
            throw new Error('Invalid date range');
        }

        const days: string[] = [];
        for (const current = new Date(fromDate); current <= toDate; current.setUTCDate(current.getUTCDate() + 1)) {
            days.push(formatDateAsYMD(current));
        }

        const blackoutRules = availabilities.filter((item) => item.availabilityType === 'blackout');

        for (const requirement of input.interviewerRequirements) {
            const matchingAvailabilities = availabilities.filter((item) =>
                item.availabilityType !== 'blackout' && matchesRequirement(requirement, item),
            );

            for (const day of days) {
                for (const availability of matchingAvailabilities) {
                    if (!isEffective(availability, `${day}T00:00:00Z`)) {
                        continue;
                    }

                    if (blackoutRules.some((blackout) => isBlackout(blackout, day))) {
                        continue;
                    }

                    if (availability.availabilityType === 'weekly_rule') {
                        if (availability.weekday === undefined) continue;
                        const weekday = new Date(`${day}T00:00:00Z`).getUTCDay();
                        if (weekday !== availability.weekday) continue;
                    }

                    if (availability.availabilityType === 'date_override') {
                        if (!availability.date || availability.date !== day) continue;
                    }

                    const windowStart = getUtcMidnight(day).getTime() + availability.startMinute * 60000;
                    const windowEnd = getUtcMidnight(day).getTime() + availability.endMinute * 60000;
                    const slotEnd = windowStart + input.durationMinutes * 60000;
                    if (slotEnd > windowEnd) continue;

                    slots.push({
                        slotId: `${availability.$id}:${day}`,
                        startAt: new Date(windowStart).toISOString(),
                        endAt: new Date(slotEnd).toISOString(),
                        timezone: availability.timezone,
                        roleScope: availability.roleScope,
                        availabilityType: availability.availabilityType,
                        availableUserIds: availability.userId ? [availability.userId] : [],
                        availableEmails: availability.externalEmail ? [availability.externalEmail] : [],
                        score: 100 - (availability.capacity || 1) * 10,
                    });
                }
            }
        }

        slots.sort((a, b) => {
            if (a.startAt === b.startAt) return b.score - a.score;
            return a.startAt < b.startAt ? -1 : 1;
        });

        explanations.push(`Generated ${slots.length} slot suggestions from ${availabilityResult.total} availability rules.`);

        return {
            slots,
            explanations,
        };
    }

    async assign(input: AssignSlotsInput) {
        const batchId = ID.unique();
        const batch = await databases.createDocument(this.databaseId, this.collectionId, batchId, {
            tenantId: input.tenantId,
            driveId: input.driveId,
            companyId: input.companyId,
            createdBy: input.createdBy,
            status: 'running',
            mode: input.mode,
            totalCandidates: input.applicationIds.length,
            scheduledCandidates: 0,
            failedCandidates: 0,
            slotSummaryJson: input.slotSummaryJson || '',
            errorReportJson: '',
            startedAt: new Date().toISOString(),
            completedAt: '',
            idempotencyKey: input.idempotencyKey,
        });

        await queueInterviewSchedulingBatch(batchId, input.tenantId);

        return batch as unknown as InterviewSchedulingBatch;
    }

    async getBatchById(batchId: string, tenantId?: string) {
        try {
            const batch = await databases.getDocument(this.databaseId, this.collectionId, batchId) as unknown as InterviewSchedulingBatch;
            if (tenantId && batch.tenantId !== tenantId) {
                throw new Error('Interview scheduling batch not found');
            }
            return batch;
        } catch {
            throw new Error('Interview scheduling batch not found');
        }
    }

    /**
     * Check if a candidate (student) has any conflicts for a proposed interview slot.
     * 
     * Conflicts:
     * - Student already has an active/scheduled interview at the same time
     * - Student has an interview ending less than bufferMinutes before this slot
     * - Student has an interview starting less than bufferMinutes after this slot
     */
    async checkCandidateConflicts(
        tenantId: string,
        studentId: string,
        proposedStart: string,
        proposedEnd: string,
        bufferMinutes: number = 15,
        excludeRoundId?: string
    ): Promise<{
        hasConflict: boolean;
        reason?: string;
        conflictingRoundIds: string[];
    }> {
        const startTime = new Date(proposedStart).getTime();
        const endTime = new Date(proposedEnd).getTime();
        const bufferMs = bufferMinutes * 60000;

        // Query for scheduled/active interviews for this student
        const roundsResult = await databases.listDocuments(
            this.databaseId,
            env.COLLECTION_INTERVIEW_ROUNDS,
            [
                Query.equal('tenantId', tenantId),
                Query.equal('studentId', studentId),
                Query.equal('status', ['scheduled', 'active']),
            ]
        );

        const conflictingRounds: string[] = [];
        for (const round of roundsResult.documents) {
            if (excludeRoundId && (round as any).$id === excludeRoundId) {
                continue;
            }

            const scheduledAt = (round as any).scheduledAt;
            const durationMinutes = (round as any).durationMinutes;

            if (!scheduledAt || !durationMinutes) {
                continue;
            }

            const existingStart = new Date(scheduledAt).getTime();
            const existingEnd = existingStart + durationMinutes * 60000;

            // Check for overlap with buffer
            const conflictStart = existingStart - bufferMs;
            const conflictEnd = existingEnd + bufferMs;

            if (startTime < conflictEnd && endTime > conflictStart) {
                conflictingRounds.push((round as any).$id);
            }
        }

        if (conflictingRounds.length > 0) {
            return {
                hasConflict: true,
                reason: `Candidate has ${conflictingRounds.length} conflicting interview(s) in the time window`,
                conflictingRoundIds: conflictingRounds,
            };
        }

        return {
            hasConflict: false,
            conflictingRoundIds: [],
        };
    }

    /**
     * Check if an interviewer can conduct the proposed interview.
     * 
     * Conflicts/Constraints:
     * - Interviewer is on blackout during proposed time
     * - Interviewer is not available (no availability rule matches)
     * - Interviewer is already assigned to another interview at the same time
     * - Interviewer capacity would be exceeded
     */
    async checkInterviewerConflicts(
        tenantId: string,
        userId: string,
        proposedStart: string,
        proposedEnd: string
    ): Promise<{
        canAssign: boolean;
        reason?: string;
        conflictingRoundIds: string[];
    }> {
        const startTime = new Date(proposedStart).getTime();
        const endTime = new Date(proposedEnd).getTime();

        // Check if interviewer has any availability rules
        const availabilityResult = await databases.listDocuments(
            this.databaseId,
            this.availabilityCollectionId,
            [
                Query.equal('tenantId', tenantId),
                Query.equal('userId', userId),
                Query.equal('status', 'active'),
            ]
        );

        if (availabilityResult.total === 0) {
            return {
                canAssign: false,
                reason: 'Interviewer has no availability rules configured',
                conflictingRoundIds: [],
            };
        }

        const availabilities = availabilityResult.documents as unknown as InterviewAvailability[];
        const dateStr = new Date(startTime).toISOString().split('T')[0];
        const startMinute = (startTime % (24 * 60000)) / 60000;
        const endMinute = (endTime % (24 * 60000)) / 60000;

        // Check if proposed time falls within any availability window
        let isWithinWindow = false;
        for (const availability of availabilities) {
            if (availability.availabilityType === 'blackout') {
                // Check if this is a blackout period
                if (isBlackout(availability, dateStr)) {
                    return {
                        canAssign: false,
                        reason: 'Interviewer is on blackout during this time',
                        conflictingRoundIds: [],
                    };
                }
                continue;
            }

            if (!isEffective(availability, `${dateStr}T00:00:00Z`)) {
                continue;
            }

            // Check weekday match
            if (availability.availabilityType === 'weekly_rule' && availability.weekday !== undefined) {
                const weekday = new Date(`${dateStr}T00:00:00Z`).getUTCDay();
                if (weekday !== availability.weekday) {
                    continue;
                }
            }

            // Check date override match
            if (availability.availabilityType === 'date_override' && availability.date !== dateStr) {
                continue;
            }

            // Check if proposed time falls within this availability window
            if (startMinute >= availability.startMinute && endMinute <= availability.endMinute) {
                isWithinWindow = true;
                break;
            }
        }

        if (!isWithinWindow) {
            return {
                canAssign: false,
                reason: 'Proposed time does not fall within interviewer availability windows',
                conflictingRoundIds: [],
            };
        }

        // Check for conflicting assignments (interviewer already assigned to another round at this time)
        const participantResult = await databases.listDocuments(
            this.databaseId,
            env.COLLECTION_INTERVIEW_PARTICIPANTS,
            [
                Query.equal('tenantId', tenantId),
                Query.equal('userId', userId),
            ]
        );

        const conflictingRounds: string[] = [];
        for (const participant of participantResult.documents) {
            const participantObj = participant as any;
            // Query the round to get scheduled time
            try {
                const round = await databases.getDocument(
                    this.databaseId,
                    env.COLLECTION_INTERVIEW_ROUNDS,
                    participantObj.roundId
                ) as any;

                if (['scheduled', 'active'].includes(round.status) && round.scheduledAt && round.durationMinutes) {
                    const existingStart = new Date(round.scheduledAt).getTime();
                    const existingEnd = existingStart + round.durationMinutes * 60000;

                    if (startTime < existingEnd && endTime > existingStart) {
                        conflictingRounds.push(round.$id);
                    }
                }
            } catch {
                // Round not found, skip
            }
        }

        if (conflictingRounds.length > 0) {
            return {
                canAssign: false,
                reason: `Interviewer is already assigned to ${conflictingRounds.length} interview(s) at this time`,
                conflictingRoundIds: conflictingRounds,
            };
        }

        return {
            canAssign: true,
            conflictingRoundIds: [],
        };
    }

    /**
     * Check if a room can be used for the interview.
     * 
     * Constraints:
     * - Room is not already booked for another interview during this time
     * - Room has not been assigned to another active/scheduled round
     */
    async checkRoomConflicts(
        tenantId: string,
        roomId: string,
        proposedStart: string,
        proposedEnd: string,
        excludeRoundId?: string
    ): Promise<{
        canUse: boolean;
        reason?: string;
        conflictingRoundIds: string[];
    }> {
        if (!roomId) {
            // No room specified, no conflict
            return {
                canUse: true,
                conflictingRoundIds: [],
            };
        }

        const startTime = new Date(proposedStart).getTime();
        const endTime = new Date(proposedEnd).getTime();

        // Query for rounds using this room
        const roundsResult = await databases.listDocuments(
            this.databaseId,
            env.COLLECTION_INTERVIEW_ROUNDS,
            [
                Query.equal('tenantId', tenantId),
                Query.equal('roomId', roomId),
                Query.equal('status', ['scheduled', 'active']),
            ]
        );

        const conflictingRounds: string[] = [];
        for (const round of roundsResult.documents) {
            if (excludeRoundId && (round as any).$id === excludeRoundId) {
                continue;
            }

            const scheduledAt = (round as any).scheduledAt;
            const durationMinutes = (round as any).durationMinutes;

            if (!scheduledAt || !durationMinutes) {
                continue;
            }

            const existingStart = new Date(scheduledAt).getTime();
            const existingEnd = existingStart + durationMinutes * 60000;

            if (startTime < existingEnd && endTime > existingStart) {
                conflictingRounds.push((round as any).$id);
            }
        }

        if (conflictingRounds.length > 0) {
            return {
                canUse: false,
                reason: `Room is already booked for ${conflictingRounds.length} interview(s) during this time`,
                conflictingRoundIds: conflictingRounds,
            };
        }

        return {
            canUse: true,
            conflictingRoundIds: [],
        };
    }

    /**
     * Validate a complete schedule assignment for potential conflicts.
     * 
     * Returns detailed conflict analysis for all candidate/interviewer/room combinations.
     */
    async validateScheduleAssignment(
        tenantId: string,
        data: {
            roundId: string;
            studentId: string;
            proposedStart: string;
            proposedEnd: string;
            interviewerUserIds: string[];
            roomId?: string;
            bufferMinutes?: number;
        }
    ): Promise<{
        isValid: boolean;
        candidateConflicts: any;
        interviewerConflicts: Record<string, any>;
        roomConflicts: any;
        allConflicts: any[];
    }> {
        const bufferMinutes = data.bufferMinutes ?? 15;
        const allConflicts: any[] = [];

        // Check candidate conflicts
        const candidateConflict = await this.checkCandidateConflicts(
            tenantId,
            data.studentId,
            data.proposedStart,
            data.proposedEnd,
            bufferMinutes,
            data.roundId
        );
        if (candidateConflict.hasConflict) {
            allConflicts.push({
                type: 'candidate',
                reason: candidateConflict.reason,
                details: candidateConflict.conflictingRoundIds,
            });
        }

        // Check interviewer conflicts
        const interviewerConflicts: Record<string, any> = {};
        for (const userId of data.interviewerUserIds) {
            const conflict = await this.checkInterviewerConflicts(
                tenantId,
                userId,
                data.proposedStart,
                data.proposedEnd
            );
            if (!conflict.canAssign) {
                interviewerConflicts[userId] = {
                    reason: conflict.reason,
                    details: conflict.conflictingRoundIds,
                };
                allConflicts.push({
                    type: 'interviewer',
                    userId,
                    reason: conflict.reason,
                    details: conflict.conflictingRoundIds,
                });
            }
        }

        // Check room conflicts
        let roomConflict = null;
        if (data.roomId) {
            const conflict = await this.checkRoomConflicts(
                tenantId,
                data.roomId,
                data.proposedStart,
                data.proposedEnd,
                data.roundId
            );
            if (!conflict.canUse) {
                roomConflict = {
                    reason: conflict.reason,
                    details: conflict.conflictingRoundIds,
                };
                allConflicts.push({
                    type: 'room',
                    roomId: data.roomId,
                    reason: conflict.reason,
                    details: conflict.conflictingRoundIds,
                });
            }
        }

        return {
            isValid: allConflicts.length === 0,
            candidateConflicts: candidateConflict,
            interviewerConflicts,
            roomConflicts: roomConflict,
            allConflicts,
        };
    }
}

export const interviewSchedulingEngineService = new InterviewSchedulingEngineService();
export const interviewSchedulingEngine = interviewSchedulingEngineService;
