import { Query } from 'node-appwrite';
import { jobQueue } from './queue';
import { databases } from '../config/appwrite';
import { env } from '../config/env';
import logger from '../config/logger';
import { emailService } from '../services/email.service';
import { interviewParticipantService } from '../services/interview-participant.service';
import { interviewFeedbackService } from '../services/interview-feedback.service';

// ────────────────────────────────────────────────────────────────────────────
// Data Types
// ────────────────────────────────────────────────────────────────────────────

interface InterviewScheduledEmailData {
  tenantId: string;
  interviewId: string;
  studentEmail: string;
  studentName: string;
  companyName: string;
  driveName: string;
  scheduledAt: string;
  durationMinutes: number;
  meetingLink?: string;
  timezone?: string;
  roundName?: string;
}

interface InterviewRescheduledEmailData {
  tenantId: string;
  interviewId: string;
  studentEmail: string;
  studentName: string;
  companyName: string;
  driveName: string;
  oldScheduledAt: string;
  newScheduledAt: string;
  durationMinutes: number;
  meetingLink?: string;
  timezone?: string;
  roundName?: string;
  rescheduleReason?: string;
}

interface InterviewCancelledEmailData {
  tenantId: string;
  interviewId: string;
  recipientEmail: string;
  recipientName: string;
  companyName: string;
  driveName: string;
  scheduledAt: string;
  cancellationReason?: string;
  recipientRole: 'candidate' | 'interviewer' | 'coordinator';
  isGroupCancellation?: boolean;
}

interface FeedbackDueEmailData {
  tenantId: string;
  evaluatorUserId: string;
  evaluatorEmail: string;
  evaluatorName: string;
  candidateName: string;
  companyName: string;
  driveName: string;
  roundName: string;
  feedbackDueAt: string;
  daysUntilDue: number;
  interviewCompletedAt: string;
  roundId: string;
}

interface GroupSessionScheduledEmailData {
  tenantId: string;
  groupId: string;
  companyName: string;
  driveName: string;
  groupName: string;
  groupType: string;
  scheduledAt: string;
  durationMinutes: number;
  timezone?: string;
  candidateCount: number;
  panelCount: number;
  meetingLink?: string;
  instructions?: string;
}

// ────────────────────────────────────────────────────────────────────────────
// Email Templates
// ────────────────────────────────────────────────────────────────────────────

function formatDateTime(dateString: string, timezone?: string): string {
  try {
    const date = new Date(dateString);
    const options: Intl.DateTimeFormatOptions = {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      timeZone: timezone || 'Asia/Kolkata',
    };
    return date.toLocaleString('en-IN', options);
  } catch {
    return dateString;
  }
}

function createEmailTemplate(title: string, content: string, actionUrl?: string, actionText?: string): string {
  return `
    <!DOCTYPE html>
    <html>
      <head>
        <meta charset="UTF-8">
        <meta name="viewport" content="width=device-width, initial-scale=1.0">
        <style>
          body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif; line-height: 1.6; color: #333; }
          .container { max-width: 600px; margin: 0 auto; padding: 20px; }
          .header { background: linear-gradient(135deg, #667eea 0%, #764ba2 100%); color: white; padding: 30px; border-radius: 8px 8px 0 0; }
          .header h1 { margin: 0; font-size: 24px; font-weight: 600; }
          .content { background: white; padding: 30px; border: 1px solid #e0e0e0; border-top: none; }
          .content p { margin: 15px 0; }
          .highlight { background: #f5f5f5; padding: 15px; border-left: 4px solid #667eea; border-radius: 4px; margin: 20px 0; }
          .action-button { display: inline-block; background: #667eea; color: white; padding: 12px 24px; border-radius: 6px; text-decoration: none; font-weight: 600; margin: 20px 0; }
          .action-button:hover { background: #5568d3; }
          .footer { background: #f9f9f9; padding: 20px; border: 1px solid #e0e0e0; border-top: none; text-align: center; font-size: 12px; color: #999; border-radius: 0 0 8px 8px; }
          .info-grid { background: #f9f9f9; padding: 15px; border-radius: 6px; margin: 15px 0; }
          .info-row { margin: 10px 0; }
          .info-label { font-weight: 600; color: #667eea; display: inline-block; width: 120px; }
          .info-value { display: inline-block; }
        </style>
      </head>
      <body>
        <div class="container">
          <div class="header">
            <h1>${title}</h1>
          </div>
          <div class="content">
            ${content}
            ${actionUrl && actionText ? `<center><a href="${actionUrl}" class="action-button">${actionText}</a></center>` : ''}
          </div>
          <div class="footer">
            <p>This is an automated message from CareerNest. Please do not reply to this email.</p>
            <p>&copy; 2026 CareerNest. All rights reserved.</p>
          </div>
        </div>
      </body>
    </html>
  `;
}

// ────────────────────────────────────────────────────────────────────────────
// Job Handlers
// ────────────────────────────────────────────────────────────────────────────

async function handleInterviewScheduledEmail(data: unknown) {
  const payload = data as InterviewScheduledEmailData;
  const {
    studentEmail,
    studentName,
    companyName,
    driveName,
    scheduledAt,
    durationMinutes,
    meetingLink,
    timezone,
    roundName,
  } = payload;

  if (!studentEmail) {
    logger.warn({ interviewId: payload.interviewId }, 'No student email for scheduled notification');
    return;
  }

  const formattedDateTime = formatDateTime(scheduledAt, timezone);
  const content = `
    <p>Hello <strong>${studentName}</strong>,</p>
    <p>Your interview with <strong>${companyName}</strong> for the position of <strong>${driveName}</strong> has been scheduled.</p>
    <div class="info-grid">
      <div class="info-row">
        <span class="info-label">Round:</span>
        <span class="info-value">${roundName || 'Interview'}</span>
      </div>
      <div class="info-row">
        <span class="info-label">Date & Time:</span>
        <span class="info-value">${formattedDateTime}</span>
      </div>
      <div class="info-row">
        <span class="info-label">Duration:</span>
        <span class="info-value">${durationMinutes} minutes</span>
      </div>
      ${meetingLink ? `<div class="info-row">
        <span class="info-label">Meeting Link:</span>
        <span class="info-value"><a href="${meetingLink}" style="color: #667eea;">${meetingLink}</a></span>
      </div>` : ''}
    </div>
    <p>Please ensure you have a stable internet connection and appropriate device ready. If you need to reschedule, please contact the company directly.</p>
    <p>Best regards,<br><strong>CareerNest Team</strong></p>
  `;

  const subject = `Interview Scheduled with ${companyName} for ${driveName}`;
  const html = createEmailTemplate('Interview Scheduled', content);

  await emailService.sendEmail(studentEmail, subject, html);
  logger.info({ interviewId: payload.interviewId, studentEmail }, 'Interview scheduled email sent');
}

async function handleInterviewRescheduledEmail(data: unknown) {
  const payload = data as InterviewRescheduledEmailData;
  const {
    studentEmail,
    studentName,
    companyName,
    driveName,
    oldScheduledAt,
    newScheduledAt,
    durationMinutes,
    meetingLink,
    timezone,
    roundName,
    rescheduleReason,
  } = payload;

  if (!studentEmail) {
    logger.warn({ interviewId: payload.interviewId }, 'No student email for reschedule notification');
    return;
  }

  const oldDateTime = formatDateTime(oldScheduledAt, timezone);
  const newDateTime = formatDateTime(newScheduledAt, timezone);

  const content = `
    <p>Hello <strong>${studentName}</strong>,</p>
    <p>Your interview with <strong>${companyName}</strong> has been rescheduled.</p>
    <div class="highlight">
      <p><strong>⚠️ Time Change:</strong></p>
      <p><strong>Previous:</strong> ${oldDateTime}</p>
      <p><strong>New Time:</strong> ${newDateTime}</p>
      ${rescheduleReason ? `<p><strong>Reason:</strong> ${rescheduleReason}</p>` : ''}
    </div>
    <div class="info-grid">
      <div class="info-row">
        <span class="info-label">Round:</span>
        <span class="info-value">${roundName || 'Interview'}</span>
      </div>
      <div class="info-row">
        <span class="info-label">Duration:</span>
        <span class="info-value">${durationMinutes} minutes</span>
      </div>
      ${meetingLink ? `<div class="info-row">
        <span class="info-label">Meeting Link:</span>
        <span class="info-value"><a href="${meetingLink}" style="color: #667eea;">${meetingLink}</a></span>
      </div>` : ''}
    </div>
    <p>Please update your calendar and ensure you're available at the new time. If you have any conflicts, please reach out to the company immediately.</p>
    <p>Best regards,<br><strong>CareerNest Team</strong></p>
  `;

  const subject = `⚠️ Interview Rescheduled with ${companyName}`;
  const html = createEmailTemplate('Interview Rescheduled', content);

  await emailService.sendEmail(studentEmail, subject, html);
  logger.info({ interviewId: payload.interviewId, studentEmail }, 'Interview rescheduled email sent');
}

async function handleInterviewCancelledEmail(data: unknown) {
  const payload = data as InterviewCancelledEmailData;
  const {
    recipientEmail,
    recipientName,
    companyName,
    driveName,
    scheduledAt,
    cancellationReason,
    recipientRole,
    isGroupCancellation,
  } = payload;

  if (!recipientEmail) {
    logger.warn({ interviewId: payload.interviewId }, 'No recipient email for cancellation notification');
    return;
  }

  const formattedDateTime = formatDateTime(scheduledAt);
  const roleText = recipientRole === 'candidate' ? 'interview' : 'meeting';
  const recipientContext = recipientRole === 'candidate' 
    ? `your ${roleText} with <strong>${companyName}</strong> for the position of <strong>${driveName}</strong>`
    : `your ${roleText} for <strong>${companyName}</strong> (${driveName})`;

  const content = `
    <p>Hello <strong>${recipientName}</strong>,</p>
    <p>We regret to inform you that ${recipientContext} has been cancelled.</p>
    <div class="info-grid">
      <div class="info-row">
        <span class="info-label">Original Date:</span>
        <span class="info-value">${formattedDateTime}</span>
      </div>
      ${cancellationReason ? `<div class="info-row">
        <span class="info-label">Reason:</span>
        <span class="info-value">${cancellationReason}</span>
      </div>` : ''}
    </div>
    ${recipientRole === 'candidate' 
      ? '<p>The company may contact you to reschedule or provide further updates. We recommend checking your email and notifications regularly.</p>'
      : '<p>No further action is required at this time. You will be notified if the interview is rescheduled.</p>'
    }
    ${isGroupCancellation ? '<p><strong>Note:</strong> This cancellation affects the entire group session.</p>' : ''}
    <p>Best regards,<br><strong>CareerNest Team</strong></p>
  `;

  const subject = `Interview Cancelled: ${companyName}`;
  const html = createEmailTemplate('Interview Cancelled', content);

  await emailService.sendEmail(recipientEmail, subject, html);
  logger.info({ interviewId: payload.interviewId, recipientEmail }, 'Interview cancelled email sent');
}

async function handleFeedbackDueEmail(data: unknown) {
  const payload = data as FeedbackDueEmailData;
  const {
    evaluatorEmail,
    evaluatorName,
    candidateName,
    companyName,
    driveName,
    roundName,
    feedbackDueAt,
    daysUntilDue,
    interviewCompletedAt,
    roundId,
  } = payload;

  if (!evaluatorEmail) {
    logger.warn({ roundId }, 'No evaluator email for feedback due notification');
    return;
  }

  const completedDateTime = formatDateTime(interviewCompletedAt);
  const dueDateTime = formatDateTime(feedbackDueAt);
  const urgencyClass = daysUntilDue <= 1 ? 'highlight' : '';

  const content = `
    <p>Hello <strong>${evaluatorName}</strong>,</p>
    <p>Your feedback is due for the interview you conducted with <strong>${candidateName}</strong> for <strong>${companyName}</strong> (${driveName}).</p>
    <div class="info-grid">
      <div class="info-row">
        <span class="info-label">Round:</span>
        <span class="info-value">${roundName}</span>
      </div>
      <div class="info-row">
        <span class="info-label">Completed:</span>
        <span class="info-value">${completedDateTime}</span>
      </div>
      <div class="info-row">
        <span class="info-label">Due:</span>
        <span class="info-value">${dueDateTime} (${daysUntilDue} day${daysUntilDue !== 1 ? 's' : ''})</span>
      </div>
    </div>
    ${daysUntilDue <= 1 ? '<p style="color: #d32f2f;"><strong>⚠️ This feedback is overdue or due very soon.</strong></p>' : ''}
    <p>Please log in to CareerNest and submit your feedback as soon as possible. Your timely evaluation helps us maintain the hiring timeline.</p>
    <p>Best regards,<br><strong>CareerNest Team</strong></p>
  `;

  const subject = daysUntilDue <= 0 
    ? `🔴 Urgent: Feedback Overdue for ${candidateName}`
    : `📋 Feedback Due: ${candidateName} - ${driveName}`;
  
  const html = createEmailTemplate('Feedback Due', content);

  await emailService.sendEmail(evaluatorEmail, subject, html);
  logger.info({ roundId, evaluatorEmail }, 'Feedback due email sent');
}

async function handleGroupSessionScheduledEmail(data: unknown) {
  const payload = data as GroupSessionScheduledEmailData;
  const {
    companyName,
    driveName,
    groupName,
    groupType,
    scheduledAt,
    durationMinutes,
    timezone,
    candidateCount,
    panelCount,
    meetingLink,
    instructions,
  } = payload;

  const formattedDateTime = formatDateTime(scheduledAt, timezone);

  const content = `
    <p>Hello,</p>
    <p>A new <strong>${groupType === 'group_discussion' ? 'Group Discussion' : 'Assessment Center'}</strong> session has been scheduled for <strong>${companyName}</strong> (${driveName}).</p>
    <div class="info-grid">
      <div class="info-row">
        <span class="info-label">Session:</span>
        <span class="info-value">${groupName}</span>
      </div>
      <div class="info-row">
        <span class="info-label">Date & Time:</span>
        <span class="info-value">${formattedDateTime}</span>
      </div>
      <div class="info-row">
        <span class="info-label">Duration:</span>
        <span class="info-value">${durationMinutes} minutes</span>
      </div>
      <div class="info-row">
        <span class="info-label">Candidates:</span>
        <span class="info-value">${candidateCount}</span>
      </div>
      <div class="info-row">
        <span class="info-label">Panel Members:</span>
        <span class="info-value">${panelCount}</span>
      </div>
      ${meetingLink ? `<div class="info-row">
        <span class="info-label">Meeting Link:</span>
        <span class="info-value"><a href="${meetingLink}" style="color: #667eea;">${meetingLink}</a></span>
      </div>` : ''}
    </div>
    ${instructions ? `<div class="highlight"><strong>Instructions:</strong><p>${instructions}</p></div>` : ''}
    <p>Please review the session details and confirm your participation in CareerNest.</p>
    <p>Best regards,<br><strong>CareerNest Team</strong></p>
  `;

  const subject = `Group Session Scheduled: ${groupName}`;
  const html = createEmailTemplate('Group Session Scheduled', content);

  // TODO: Send to all participants (candidates and panel)
  logger.info({ groupId: payload.groupId }, 'Group session scheduled email job queued');
}

// ────────────────────────────────────────────────────────────────────────────
// Job Registration
// ────────────────────────────────────────────────────────────────────────────

export function registerInterviewNotificationJobs(): void {
  jobQueue.register('interview.scheduled.email', handleInterviewScheduledEmail);
  jobQueue.register('interview.rescheduled.email', handleInterviewRescheduledEmail);
  jobQueue.register('interview.cancelled.email', handleInterviewCancelledEmail);
  jobQueue.register('interview.feedback_due.email', handleFeedbackDueEmail);
  jobQueue.register('interview.group.scheduled.email', handleGroupSessionScheduledEmail);
  jobQueue.register('interview.feedback_due.check', processFeedbackDueCheck);

  logger.info('Interview notification jobs registered');
}

// ────────────────────────────────────────────────────────────────────────────
// Periodic Job Schedulers
// ────────────────────────────────────────────────────────────────────────────

let feedbackDueInterval: NodeJS.Timeout | null = null;
const FEEDBACK_DUE_CHECK_INTERVAL_MS = 60 * 60 * 1000; // 1 hour

interface FeedbackDueCheckData {
  tenantId?: string;
  hoursUntilDue?: number;
}

async function processFeedbackDueCheck(data: unknown) {
  const payload = data as FeedbackDueCheckData;
  const now = new Date();
  const hoursUntilDue = payload.hoursUntilDue ?? 48;
  const dueWindow = new Date(now.getTime() + hoursUntilDue * 60 * 60 * 1000).toISOString();

  const queries = [
    Query.equal('status', 'draft'),
    Query.lessThanEqual('feedbackDueAt', dueWindow),
    Query.greaterThanEqual('feedbackDueAt', now.toISOString()),
    Query.limit(200),
  ];

  if (payload.tenantId) {
    queries.unshift(Query.equal('tenantId', payload.tenantId));
  }

  try {
    const result = await databases.listDocuments(
      env.APPWRITE_DATABASE_ID,
      env.COLLECTION_INTERVIEW_FEEDBACK || 'interview_feedback',
      queries
    );

    const feedbackDocs = result.documents as Array<Record<string, unknown>>;

    await Promise.allSettled(feedbackDocs.map(async (feedback) => {
      // TODO: Queue feedback due email for evaluator
      logger.debug({ feedbackId: feedback.$id }, 'Feedback due notification queued');
    }));
  } catch (err) {
    logger.error({ err }, 'Failed to process feedback due check');
  }
}

export function startFeedbackDueScheduler(): void {
  if (feedbackDueInterval) return;

  feedbackDueInterval = setInterval(() => {
    jobQueue.add('interview.feedback_due.check', {
      hoursUntilDue: 48,
    }).catch((err) => {
      logger.error({ err }, 'Failed to enqueue feedback due check job');
    });
  }, FEEDBACK_DUE_CHECK_INTERVAL_MS);

  logger.info('Feedback due scheduler started');
}

export function stopFeedbackDueScheduler(): void {
  if (feedbackDueInterval) {
    clearInterval(feedbackDueInterval);
    feedbackDueInterval = null;
    logger.info('Feedback due scheduler stopped');
  }
}
