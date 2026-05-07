import { Query } from 'node-appwrite';
import { jobQueue } from './queue';
import { databases } from '../config/appwrite';
import { env } from '../config/env';
import logger from '../config/logger';
import { emailService } from '../services/email.service';

// ────────────────────────────────────────────────────────────────────────────
// Configuration
// ────────────────────────────────────────────────────────────────────────────

const OUTCOME_OVERDUE_CHECK_INTERVAL_MS = 60 * 60 * 1000; // 1 hour
const DEFAULT_SLA_HOURS = 48; // Default SLA for outcome finalization
const AT_RISK_THRESHOLD_HOURS = 12; // Mark as at_risk if less than 12 hours remain
const BATCH_SIZE = 100;

interface OutcomeOverdueCheckData {
  tenantId?: string;
  slaHours?: number;
}

// ────────────────────────────────────────────────────────────────────────────
// Job Handler
// ────────────────────────────────────────────────────────────────────────────

async function processOutcomeOverdueCheck(data: unknown) {
  const payload = data as OutcomeOverdueCheckData;
  const slaHours = payload.slaHours ?? DEFAULT_SLA_HOURS;
  const slaMs = slaHours * 60 * 60 * 1000;
  const now = new Date();

  try {
    // Find rounds that are feedback_pending or completed without finalized outcome
    const queries = [
      Query.equal('status', 'feedback_pending'),
      Query.limit(BATCH_SIZE),
    ];

    if (payload.tenantId) {
      queries.unshift(Query.equal('tenantId', payload.tenantId));
    }

    const roundsResult = await databases.listDocuments(
      env.APPWRITE_DATABASE_ID,
      env.COLLECTION_INTERVIEW_ROUNDS || 'interview_rounds',
      queries
    );

    const rounds = roundsResult.documents as Array<Record<string, unknown>>;

    await Promise.allSettled(rounds.map(async (round) => {
      try {
        const roundId = String(round.$id);
        const tenantId = String(round.tenantId || '');
        const pipelineId = String(round.pipelineId || '');
        const roundStatus = String(round.status || '');
        const submittedFeedbackCount = Number(round.submittedFeedbackCount || 0);
        const requiredFeedbackCount = Number(round.requiredFeedbackCount || 0);

        // Find the last completed interview for this round to determine SLA window
        const interviewsQuery = [
          Query.equal('roundId', roundId),
          Query.equal('status', 'completed'),
          Query.limit(1),
          Query.orderDesc('actualEndedAt'),
        ];

        const interviewsResult = await databases.listDocuments(
          env.APPWRITE_DATABASE_ID,
          env.COLLECTION_INTERVIEWS,
          interviewsQuery
        );

        const lastInterview = interviewsResult.documents[0] as Record<string, unknown> | undefined;
        if (!lastInterview) {
          logger.debug({ roundId }, 'No completed interviews found for round');
          return;
        }

        const completedAt = new Date(String(lastInterview.actualEndedAt || lastInterview.scheduledAt || ''));
        const slaDeadline = new Date(completedAt.getTime() + slaMs);
        const timeUntilSLA = slaDeadline.getTime() - now.getTime();

        // Determine SLA status
        let slaStatus: 'on_track' | 'at_risk' | 'breached' = 'on_track';
        if (timeUntilSLA < 0) {
          slaStatus = 'breached';
        } else if (timeUntilSLA < AT_RISK_THRESHOLD_HOURS * 60 * 60 * 1000) {
          slaStatus = 'at_risk';
        }

        // Update pipeline with SLA status
        await databases.updateDocument(
          env.APPWRITE_DATABASE_ID,
          env.COLLECTION_INTERVIEW_PIPELINES || 'interview_pipelines',
          pipelineId,
          {
            slaStatus,
            lastActivityAt: now.toISOString(),
          }
        );

        // If SLA is breached or at_risk, send reminders
        if (slaStatus !== 'on_track') {
          await sendOutcomeOverdueReminder({
            tenantId,
            roundId,
            pipelineId,
            slaStatus,
            slaDeadline: slaDeadline.toISOString(),
            submittedFeedbackCount,
            requiredFeedbackCount,
            round,
          });
        }

        logger.info(
          { roundId, slaStatus, timeUntilSLA },
          'Round SLA status updated'
        );
      } catch (err) {
        logger.error({ err, roundId: round.$id }, 'Failed to check round SLA');
      }
    }));
  } catch (err) {
    logger.error({ err }, 'Outcome overdue check failed');
  }
}

// ────────────────────────────────────────────────────────────────────────────
// Reminder Notification
// ────────────────────────────────────────────────────────────────────────────

interface OutcomeReminderData {
  tenantId: string;
  roundId: string;
  pipelineId: string;
  slaStatus: 'at_risk' | 'breached';
  slaDeadline: string;
  submittedFeedbackCount: number;
  requiredFeedbackCount: number;
  round: Record<string, unknown>;
}

async function sendOutcomeOverdueReminder(data: OutcomeReminderData) {
  try {
    const {
      tenantId,
      roundId,
      pipelineId,
      slaStatus,
      slaDeadline,
      submittedFeedbackCount,
      requiredFeedbackCount,
    } = data;

    // Get recruiter/owner contact info from pipeline
    const pipeline = await databases.getDocument(
      env.APPWRITE_DATABASE_ID,
      env.COLLECTION_INTERVIEW_PIPELINES || 'interview_pipelines',
      pipelineId
    ) as Record<string, unknown>;

    const ownerUserId = String(pipeline.ownerUserId || '');
    const candidateName = String(pipeline.candidateName || 'Candidate');

    // Only send notification on breached status
    if (slaStatus !== 'breached') {
      logger.debug({ roundId }, 'Not sending at_risk reminder, only breached');
      return;
    }

    // Get owner user details for email
    if (ownerUserId) {
      try {
        const user = await databases.getDocument(
          env.APPWRITE_DATABASE_ID,
          env.COLLECTION_USERS || 'users',
          ownerUserId
        ) as Record<string, unknown>;

        const ownerEmail = String(user.email || '');
        if (!ownerEmail) {
          logger.warn({ ownerUserId }, 'Owner has no email');
          return;
        }

        const ownerName = String(user.name || 'Recruiter');
        const feedbackMissing = requiredFeedbackCount - submittedFeedbackCount;

        const subject = `🔴 URGENT: Interview Outcome SLA Breached - ${candidateName}`;
        const html = `
          <!DOCTYPE html>
          <html>
            <head>
              <style>
                body { font-family: Arial, sans-serif; }
                .container { max-width: 600px; margin: 0 auto; padding: 20px; }
                .alert { background: #ff4444; color: white; padding: 15px; border-radius: 5px; margin: 20px 0; }
                .info { background: #f9f9f9; padding: 15px; border-left: 4px solid #667eea; margin: 15px 0; }
                .action { background: #667eea; color: white; padding: 12px 24px; border-radius: 5px; text-decoration: none; display: inline-block; margin: 20px 0; }
              </style>
            </head>
            <body>
              <div class="container">
                <h1 style="color: #ff4444;">⏰ Interview Outcome SLA Breached</h1>
                
                <p>Hello <strong>${ownerName}</strong>,</p>
                
                <div class="alert">
                  <strong>ACTION REQUIRED:</strong> The SLA for finalizing the interview outcome for <strong>${candidateName}</strong> has been breached.
                </div>
                
                <div class="info">
                  <p><strong>Candidate:</strong> ${candidateName}</p>
                  <p><strong>SLA Deadline:</strong> ${new Date(slaDeadline).toLocaleString('en-IN')}</p>
                  <p><strong>Status:</strong> <strong style="color: #ff4444;">BREACHED</strong></p>
                </div>
                
                ${feedbackMissing > 0 ? `
                  <div class="alert">
                    <p>Feedback Status:</p>
                    <p><strong>${submittedFeedbackCount}</strong> submitted / <strong>${requiredFeedbackCount}</strong> required</p>
                    <p><strong>${feedbackMissing}</strong> evaluator(s) have not yet submitted their feedback</p>
                  </div>
                ` : `
                  <p>All required feedback has been submitted. Please finalize the interview outcome as soon as possible.</p>
                `}
                
                <p>Next Steps:</p>
                <ul>
                  <li>Review the round details in CareerNest</li>
                  <li>Follow up with pending evaluators if needed</li>
                  <li>Finalize the round outcome (pass/fail/hold)</li>
                  <li>If applicable, advance to the next round or make final decision</li>
                </ul>
                
                <a href="${env.APP_URLS?.split(',')[0] || 'https://careernest.com'}" class="action">
                  View in CareerNest
                </a>
                
                <p style="margin-top: 30px; color: #999; font-size: 12px;">
                  This is an automated alert from CareerNest. Please do not reply to this email.
                </p>
              </div>
            </body>
          </html>
        `;

        await emailService.sendEmail(ownerEmail, subject, html);
        logger.info({ roundId, ownerEmail }, 'Outcome overdue reminder sent');
      } catch (err) {
        logger.error({ err, ownerUserId }, 'Failed to send outcome overdue reminder');
      }
    }
  } catch (err) {
    logger.error({ err }, 'Failed to send outcome reminder');
  }
}

// ────────────────────────────────────────────────────────────────────────────
// Job Registration
// ────────────────────────────────────────────────────────────────────────────

export function registerInterviewOutcomeOverdueJobs(): void {
  jobQueue.register('interview.outcome_overdue.check', processOutcomeOverdueCheck);
  logger.info('Interview outcome overdue jobs registered');
}

// ────────────────────────────────────────────────────────────────────────────
// Periodic Scheduler
// ────────────────────────────────────────────────────────────────────────────

let outcomeOverdueInterval: NodeJS.Timeout | null = null;

export function startOutcomeOverdueScheduler(): void {
  if (outcomeOverdueInterval) return;

  outcomeOverdueInterval = setInterval(() => {
    jobQueue.add('interview.outcome_overdue.check', {
      slaHours: DEFAULT_SLA_HOURS,
    }).catch((err) => {
      logger.error({ err }, 'Failed to enqueue outcome overdue check job');
    });
  }, OUTCOME_OVERDUE_CHECK_INTERVAL_MS);

  logger.info('Outcome overdue scheduler started');
}

export function stopOutcomeOverdueScheduler(): void {
  if (outcomeOverdueInterval) {
    clearInterval(outcomeOverdueInterval);
    outcomeOverdueInterval = null;
    logger.info('Outcome overdue scheduler stopped');
  }
}
