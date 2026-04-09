export type InterviewSessionStatus = 'waiting_for_start' | 'active' | 'ended';

export interface InterviewSessionWindow {
    status: InterviewSessionStatus;
    scheduledStartTime: string;
    activationTime: string;
    endTime: string;
    gracePeriodEndTime: string;
    canJoin: boolean;
}

const ACTIVATION_OFFSET_MS = 10 * 60 * 1000;
const GRACE_PERIOD_MS = 10 * 60 * 1000;

function toDate(value: unknown): Date {
    const date = new Date(String(value || ''));
    if (Number.isNaN(date.getTime())) {
        throw new Error('Invalid interview schedule time');
    }
    return date;
}

export function getInterviewSessionWindow(input: {
    scheduledAt: unknown;
    durationMinutes: unknown;
}): InterviewSessionWindow {
    const scheduledStart = toDate(input.scheduledAt);
    const durationMinutes = Math.max(1, Number(input.durationMinutes || 60));

    const scheduledStartTime = scheduledStart.toISOString();
    const activationTime = new Date(scheduledStart.getTime() - ACTIVATION_OFFSET_MS).toISOString();
    const endTime = new Date(scheduledStart.getTime() + durationMinutes * 60 * 1000).toISOString();
    const gracePeriodEndTime = new Date(
        new Date(endTime).getTime() + GRACE_PERIOD_MS,
    ).toISOString();

    const now = Date.now();
    const activationMs = new Date(activationTime).getTime();
    const graceEndMs = new Date(gracePeriodEndTime).getTime();

    let status: InterviewSessionStatus = 'ended';
    if (now < activationMs) {
        status = 'waiting_for_start';
    } else if (now <= graceEndMs) {
        status = 'active';
    }

    return {
        status,
        scheduledStartTime,
        activationTime,
        endTime,
        gracePeriodEndTime,
        canJoin: now >= activationMs && now <= graceEndMs,
    };
}
