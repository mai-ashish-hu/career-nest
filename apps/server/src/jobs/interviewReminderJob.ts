import { Query } from 'node-appwrite';
import { jobQueue } from './queue';
import { databases } from '../config/appwrite';
import { env } from '../config/env';
import logger from '../config/logger';
import { applicationService } from '../services/application.service';
import { emailService } from '../services/email.service';

let interviewReminderInterval: NodeJS.Timeout | null = null;
const REMINDER_WINDOW_MINUTES = 60;
const INTERVIEW_REMINDER_INTERVAL_MS = 15 * 60 * 1000;

export interface InterviewReminderEmailData {
    tenantId?: string;
    remindBeforeMinutes?: number;
}

export async function sendInterviewReminderEmail(data: unknown) {
    const payload = data as InterviewReminderEmailData;
    const remindBeforeMinutes = payload.remindBeforeMinutes ?? REMINDER_WINDOW_MINUTES;
    const now = new Date();
    const windowStart = now.toISOString();
    const windowEnd = new Date(now.getTime() + remindBeforeMinutes * 60 * 1000).toISOString();

    const query = [
        Query.equal('status', 'scheduled'),
        Query.greaterThanEqual('scheduledAt', windowStart),
        Query.lessThanEqual('scheduledAt', windowEnd),
        Query.limit(200),
    ];

    if (payload.tenantId) {
        query.unshift(Query.equal('tenantId', payload.tenantId));
    }

    const result = await databases.listDocuments(env.APPWRITE_DATABASE_ID, env.COLLECTION_INTERVIEWS, query);
    const interviews = result.documents as Array<Record<string, unknown>>;

    await Promise.allSettled(interviews.map(async (interview) => {
        try {
            const applicationId = String(interview.applicationId || '');
            if (!applicationId) return;

            const application = await applicationService.getById(applicationId, String(interview.tenantId));
            const studentId = String(application.studentId || '');
            if (!studentId) return;

            const student = await databases.getDocument(env.APPWRITE_DATABASE_ID, env.COLLECTION_STUDENTS, studentId) as Record<string, unknown>;
            const studentEmail = String(student.email || '');
            const studentName = String(student.name || 'Candidate');
            if (!studentEmail) return;

            const interviewAt = String(interview.scheduledAt || '');
            const durationMinutes = Number(interview.durationMinutes || 60);
            const meetingLink = String(interview.meetingLink || '');
            const subject = `Interview Reminder — ${new Date(interviewAt).toLocaleString()}`;
            const html = `
                <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
                    <h2 style="color: #1a1a2e;">Interview Reminder</h2>
                    <p>Hello <strong>${studentName}</strong>,</p>
                    <p>This is a reminder for your upcoming interview scheduled on <strong>${new Date(interviewAt).toLocaleString()}</strong>.</p>
                    <p><strong>Duration:</strong> ${durationMinutes} minutes</p>
                    ${meetingLink ? `<p><strong>Join link:</strong> <a href="${meetingLink}">${meetingLink}</a></p>` : ''}
                    <hr style="border: none; border-top: 1px solid #eee; margin: 20px 0;" />
                    <p style="color: #999; font-size: 12px;">This is an automated reminder from CareerNest.</p>
                </div>
            `;

            await emailService.sendEmail(studentEmail, subject, html);
            logger.info({ interviewId: interview.$id, studentEmail }, 'Interview reminder email queued');
        } catch (err) {
            logger.error({ err, interviewId: interview.$id }, 'Failed to send interview reminder email');
        }
    }));
}

export function registerInterviewReminderJobs(): void {
    jobQueue.register('send-interview-reminder-email', sendInterviewReminderEmail);
}

export function startInterviewReminderScheduler(): void {
    if (interviewReminderInterval) return;
    interviewReminderInterval = setInterval(() => {
        jobQueue.add('send-interview-reminder-email', {
            remindBeforeMinutes: REMINDER_WINDOW_MINUTES,
        }).catch((err) => {
            logger.error({ err }, 'Failed to enqueue interview reminder email job');
        });
    }, INTERVIEW_REMINDER_INTERVAL_MS);
}

export function stopInterviewReminderScheduler(): void {
    if (interviewReminderInterval) {
        clearInterval(interviewReminderInterval);
        interviewReminderInterval = null;
    }
}
