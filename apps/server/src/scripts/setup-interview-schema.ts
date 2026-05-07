/**
 * Setup script for Interview System Schema
 * Creates all necessary Appwrite collections and indexes for the interview pipeline system.
 * 
 * Usage:
 *   npm run setup-interview-schema [--dryRun]
 * 
 * Environment variables required:
 *   APPWRITE_ENDPOINT
 *   APPWRITE_PROJECT_ID
 *   APPWRITE_API_KEY
 *   APPWRITE_DATABASE_ID
 */

import { Client, Databases, ID, AttributeType, IndexType } from 'node-appwrite';
import * as dotenv from 'dotenv';

// Load environment variables
dotenv.config({ path: '.env' });
dotenv.config({ path: '../../../.env' });

const ENDPOINT = process.env.APPWRITE_ENDPOINT || 'https://cloud.appwrite.io/v1';
const PROJECT_ID = process.env.APPWRITE_PROJECT_ID || '';
const API_KEY = process.env.APPWRITE_API_KEY || '';
const DATABASE_ID = process.env.APPWRITE_DATABASE_ID || 'careernest_db';

const dryRun = process.argv.includes('--dryRun');

if (!PROJECT_ID || !API_KEY) {
    console.error('Error: APPWRITE_PROJECT_ID and APPWRITE_API_KEY are required');
    process.exit(1);
}

const client = new Client()
    .setEndpoint(ENDPOINT)
    .setProject(PROJECT_ID)
    .setKey(API_KEY);

const databases = new Databases(client);

interface CollectionSchema {
    name: string;
    collectionId: string;
    attributes: any[];
    indexes: any[];
}

/**
 * Collection: interview_pipelines
 * Purpose: candidate-specific interview process for one application
 */
const interviewPipelinesCollection: CollectionSchema = {
    name: 'Interview Pipelines',
    collectionId: 'interview_pipelines',
    attributes: [
        { key: 'tenantId', type: 'string', size: 255, required: true },
        { key: 'applicationId', type: 'string', size: 255, required: true },
        { key: 'driveId', type: 'string', size: 255, required: true },
        { key: 'studentId', type: 'string', size: 255, required: true },
        { key: 'companyId', type: 'string', size: 255, required: true },
        { key: 'status', type: 'string', size: 32, required: true, default: 'draft' }, // draft, active, completed, cancelled, archived
        { key: 'decision', type: 'string', size: 32, required: true, default: 'pending' }, // pending, selected, rejected, hold, withdrawn
        { key: 'currentRoundId', type: 'string', size: 255, required: false },
        { key: 'currentRoundSequence', type: 'integer', required: false },
        { key: 'currentRoundName', type: 'string', size: 255, required: false },
        { key: 'currentRoundStatus', type: 'string', size: 32, required: false },
        { key: 'nextInterviewAt', type: 'datetime', required: false },
        { key: 'lastActivityAt', type: 'datetime', required: true },
        { key: 'activatedAt', type: 'datetime', required: false },
        { key: 'completedAt', type: 'datetime', required: false },
        { key: 'cancelledAt', type: 'datetime', required: false },
        { key: 'createdBy', type: 'string', size: 255, required: true },
        { key: 'source', type: 'string', size: 32, required: true }, // legacy_interview, manual, bulk_schedule, drive_template
        { key: 'roundSummaryJson', type: 'string', size: 5000, required: false },
        { key: 'slaStatus', type: 'string', size: 32, required: false }, // on_track, at_risk, breached
        { key: 'ownerUserId', type: 'string', size: 255, required: false },
        { key: 'metadataJson', type: 'string', size: 5000, required: false },
        { key: 'version', type: 'integer', required: true, default: 1 },
    ],
    indexes: [
        { key: 'uniq_pipeline_application', type: 'unique', attributes: ['tenantId', 'applicationId'] },
        { key: 'idx_pipeline_drive_status', type: 'key', attributes: ['tenantId', 'driveId', 'status'] },
        { key: 'idx_pipeline_company_status', type: 'key', attributes: ['tenantId', 'companyId', 'status'] },
        { key: 'idx_pipeline_student', type: 'key', attributes: ['tenantId', 'studentId'] },
        { key: 'idx_pipeline_next_interview', type: 'key', attributes: ['tenantId', 'nextInterviewAt'] },
        { key: 'idx_pipeline_last_activity', type: 'key', attributes: ['tenantId', 'lastActivityAt'] },
        { key: 'idx_pipeline_owner_status', type: 'key', attributes: ['tenantId', 'ownerUserId', 'status'] },
    ],
};

/**
 * Collection: interview_rounds
 * Purpose: ordered round in a candidate's pipeline
 */
const interviewRoundsCollection: CollectionSchema = {
    name: 'Interview Rounds',
    collectionId: 'interview_rounds',
    attributes: [
        { key: 'tenantId', type: 'string', size: 255, required: true },
        { key: 'pipelineId', type: 'string', size: 255, required: true },
        { key: 'applicationId', type: 'string', size: 255, required: true },
        { key: 'driveId', type: 'string', size: 255, required: true },
        { key: 'studentId', type: 'string', size: 255, required: true },
        { key: 'companyId', type: 'string', size: 255, required: true },
        { key: 'sequence', type: 'integer', required: true },
        { key: 'name', type: 'string', size: 255, required: true },
        { key: 'type', type: 'string', size: 32, required: true }, // screening, technical, coding, managerial, hr, group_discussion, assignment, general, custom
        { key: 'status', type: 'string', size: 32, required: true }, // planned, ready_to_schedule, scheduled, active, feedback_pending, completed, skipped, cancelled, no_show
        { key: 'outcome', type: 'string', size: 32, required: true, default: 'pending' }, // pending, pass, fail, hold, no_show, skipped
        { key: 'format', type: 'string', size: 32, required: false }, // video_call, in_person, phone, assignment
        { key: 'groupId', type: 'string', size: 255, required: false },
        { key: 'groupMemberId', type: 'string', size: 255, required: false },
        { key: 'isGroupRound', type: 'boolean', required: true, default: false },
        { key: 'preparationNotes', type: 'string', size: 5000, required: false },
        { key: 'scheduledInterviewId', type: 'string', size: 255, required: false },
        { key: 'scheduledAt', type: 'datetime', required: false },
        { key: 'durationMinutes', type: 'integer', required: false },
        { key: 'timezone', type: 'string', size: 32, required: false },
        { key: 'scorecardTemplateId', type: 'string', size: 255, required: false },
        { key: 'scorecardSnapshotJson', type: 'string', size: 10000, required: false },
        { key: 'requiredFeedbackCount', type: 'integer', required: true, default: 1 },
        { key: 'submittedFeedbackCount', type: 'integer', required: true, default: 0 },
        { key: 'feedbackDueAt', type: 'datetime', required: false },
        { key: 'autoAdvance', type: 'boolean', required: true, default: false },
        { key: 'decisionBy', type: 'string', size: 255, required: false },
        { key: 'decisionAt', type: 'datetime', required: false },
        { key: 'notes', type: 'string', size: 3000, required: false },
        { key: 'candidateInstructions', type: 'string', size: 3000, required: false },
        { key: 'version', type: 'integer', required: true, default: 1 },
    ],
    indexes: [
        { key: 'uniq_round_sequence', type: 'unique', attributes: ['tenantId', 'pipelineId', 'sequence'] },
        { key: 'idx_round_pipeline', type: 'key', attributes: ['tenantId', 'pipelineId', 'sequence'] },
        { key: 'idx_round_application', type: 'key', attributes: ['tenantId', 'applicationId'] },
        { key: 'idx_round_drive_status', type: 'key', attributes: ['tenantId', 'driveId', 'status'] },
        { key: 'idx_round_company_scheduled', type: 'key', attributes: ['tenantId', 'companyId', 'scheduledAt'] },
        { key: 'idx_round_feedback_due', type: 'key', attributes: ['tenantId', 'status', 'feedbackDueAt'] },
        { key: 'idx_round_group', type: 'key', attributes: ['tenantId', 'groupId', 'sequence'] },
    ],
};

/**
 * Collection: interview_participants
 * Purpose: every person invited to or attending an interview
 */
const interviewParticipantsCollection: CollectionSchema = {
    name: 'Interview Participants',
    collectionId: 'interview_participants',
    attributes: [
        { key: 'tenantId', type: 'string', size: 255, required: true },
        { key: 'pipelineId', type: 'string', size: 255, required: true },
        { key: 'roundId', type: 'string', size: 255, required: true },
        { key: 'interviewId', type: 'string', size: 255, required: true },
        { key: 'groupId', type: 'string', size: 255, required: false },
        { key: 'groupMemberId', type: 'string', size: 255, required: false },
        { key: 'applicationId', type: 'string', size: 255, required: true },
        { key: 'driveId', type: 'string', size: 255, required: true },
        { key: 'studentId', type: 'string', size: 255, required: false },
        { key: 'companyId', type: 'string', size: 255, required: true },
        { key: 'userId', type: 'string', size: 255, required: false },
        { key: 'externalEmail', type: 'string', size: 255, required: false },
        { key: 'displayName', type: 'string', size: 255, required: true },
        { key: 'role', type: 'string', size: 32, required: true }, // candidate, interviewer, observer, coordinator
        { key: 'roomPermission', type: 'string', size: 32, required: true }, // publisher, subscriber, moderator
        { key: 'isRequired', type: 'boolean', required: true, default: true },
        { key: 'isEvaluator', type: 'boolean', required: true, default: false },
        { key: 'feedbackRequired', type: 'boolean', required: true, default: false },
        { key: 'canViewPrivatePanelChat', type: 'boolean', required: true, default: false },
        { key: 'canViewOtherCandidates', type: 'boolean', required: true, default: false },
        { key: 'attendanceStatus', type: 'string', size: 32, required: true, default: 'invited' }, // invited, accepted, declined, joined, left, no_show, removed
        { key: 'invitedAt', type: 'datetime', required: false },
        { key: 'respondedAt', type: 'datetime', required: false },
        { key: 'firstJoinedAt', type: 'datetime', required: false },
        { key: 'lastLeftAt', type: 'datetime', required: false },
        { key: 'lastSeenAt', type: 'datetime', required: false },
        { key: 'agoraUid', type: 'integer', required: false },
        { key: 'ablyClientId', type: 'string', size: 255, required: false },
        { key: 'inviteTokenHash', type: 'string', size: 255, required: false },
        { key: 'metadataJson', type: 'string', size: 2000, required: false },
        { key: 'evaluatorUserId', type: 'string', size: 255, required: false },
    ],
    indexes: [
        { key: 'idx_participant_interview', type: 'key', attributes: ['tenantId', 'interviewId', 'role'] },
        { key: 'idx_participant_round', type: 'key', attributes: ['tenantId', 'roundId'] },
        { key: 'idx_participant_group', type: 'key', attributes: ['tenantId', 'groupId', 'role'] },
        { key: 'idx_participant_user_time', type: 'key', attributes: ['tenantId', 'userId', 'attendanceStatus'] },
        { key: 'idx_participant_email', type: 'key', attributes: ['tenantId', 'externalEmail'] },
        { key: 'uniq_participant_user_interview', type: 'unique', attributes: ['tenantId', 'interviewId', 'userId'] },
    ],
};

/**
 * Collection: interview_feedback
 * Purpose: structured evaluation from one evaluator for one round/interview
 */
const interviewFeedbackCollection: CollectionSchema = {
    name: 'Interview Feedback',
    collectionId: 'interview_feedback',
    attributes: [
        { key: 'tenantId', type: 'string', size: 255, required: true },
        { key: 'pipelineId', type: 'string', size: 255, required: true },
        { key: 'roundId', type: 'string', size: 255, required: true },
        { key: 'interviewId', type: 'string', size: 255, required: true },
        { key: 'groupId', type: 'string', size: 255, required: false },
        { key: 'groupMemberId', type: 'string', size: 255, required: false },
        { key: 'applicationId', type: 'string', size: 255, required: true },
        { key: 'driveId', type: 'string', size: 255, required: true },
        { key: 'studentId', type: 'string', size: 255, required: true },
        { key: 'companyId', type: 'string', size: 255, required: true },
        { key: 'participantId', type: 'string', size: 255, required: true },
        { key: 'evaluatorUserId', type: 'string', size: 255, required: false },
        { key: 'evaluatorName', type: 'string', size: 255, required: true },
        { key: 'status', type: 'string', size: 32, required: true, default: 'draft' }, // draft, submitted, reopened, overridden, void
        { key: 'recommendation', type: 'string', size: 32, required: true }, // strong_yes, yes, mixed, no, strong_no, hold
        { key: 'roundOutcomeVote', type: 'string', size: 32, required: true }, // pass, fail, hold, no_show
        { key: 'overallScore', type: 'double', required: false },
        { key: 'criteriaSnapshotJson', type: 'string', size: 10000, required: true },
        { key: 'ratingsJson', type: 'string', size: 10000, required: true },
        { key: 'liveRatingsDraftJson', type: 'string', size: 10000, required: false },
        { key: 'privateNotes', type: 'string', size: 5000, required: false },
        { key: 'summary', type: 'string', size: 3000, required: false },
        { key: 'strengths', type: 'string', size: 2000, required: false },
        { key: 'concerns', type: 'string', size: 2000, required: false },
        { key: 'visibility', type: 'string', size: 32, required: true }, // internal, company, tpo_shared, student_shared_summary
        { key: 'submittedAt', type: 'datetime', required: false },
        { key: 'lockedAt', type: 'datetime', required: false },
        { key: 'reopenedBy', type: 'string', size: 255, required: false },
        { key: 'reopenedAt', type: 'datetime', required: false },
        { key: 'version', type: 'integer', required: true, default: 1 },
    ],
    indexes: [
        { key: 'uniq_feedback_evaluator_round', type: 'unique', attributes: ['tenantId', 'roundId', 'evaluatorUserId'] },
        { key: 'idx_feedback_round_status', type: 'key', attributes: ['tenantId', 'roundId', 'status'] },
        { key: 'idx_feedback_pipeline', type: 'key', attributes: ['tenantId', 'pipelineId'] },
        { key: 'idx_feedback_evaluator_status', type: 'key', attributes: ['tenantId', 'evaluatorUserId', 'status'] },
        { key: 'idx_feedback_company', type: 'key', attributes: ['tenantId', 'companyId', 'submittedAt'] },
        { key: 'idx_feedback_group', type: 'key', attributes: ['tenantId', 'groupId', 'evaluatorUserId'] },
    ],
};

/**
 * Collection: interview_session_logs
 * Purpose: persistent room/session telemetry and critical events
 */
const interviewSessionLogsCollection: CollectionSchema = {
    name: 'Interview Session Logs',
    collectionId: 'interview_session_logs',
    attributes: [
        { key: 'tenantId', type: 'string', size: 255, required: true },
        { key: 'pipelineId', type: 'string', size: 255, required: true },
        { key: 'roundId', type: 'string', size: 255, required: true },
        { key: 'interviewId', type: 'string', size: 255, required: true },
        { key: 'groupId', type: 'string', size: 255, required: false },
        { key: 'participantId', type: 'string', size: 255, required: false },
        { key: 'userId', type: 'string', size: 255, required: false },
        { key: 'eventType', type: 'string', size: 128, required: true },
        { key: 'eventAt', type: 'datetime', required: true },
        { key: 'payloadJson', type: 'string', size: 5000, required: false },
        { key: 'severity', type: 'string', size: 16, required: false }, // info, warning, error
    ],
    indexes: [
        { key: 'idx_session_log_interview', type: 'key', attributes: ['tenantId', 'interviewId', 'eventAt'] },
        { key: 'idx_session_log_round', type: 'key', attributes: ['tenantId', 'roundId', 'eventType'] },
        { key: 'idx_session_log_user', type: 'key', attributes: ['tenantId', 'userId', 'eventAt'] },
    ],
};

/**
 * Collection: interview_scorecard_templates
 * Purpose: reusable structured evaluation templates
 */
const interviewScorecardTemplatesCollection: CollectionSchema = {
    name: 'Interview Scorecard Templates',
    collectionId: 'interview_scorecard_templates',
    attributes: [
        { key: 'tenantId', type: 'string', size: 255, required: true },
        { key: 'companyId', type: 'string', size: 255, required: false },
        { key: 'driveId', type: 'string', size: 255, required: false },
        { key: 'name', type: 'string', size: 255, required: true },
        { key: 'roundType', type: 'string', size: 32, required: true },
        { key: 'criteriaJson', type: 'string', size: 10000, required: true },
        { key: 'version', type: 'integer', required: true, default: 1 },
        { key: 'status', type: 'string', size: 16, required: true, default: 'active' }, // active, archived
        { key: 'createdBy', type: 'string', size: 255, required: true },
    ],
    indexes: [
        { key: 'idx_scorecard_company_type', type: 'key', attributes: ['tenantId', 'companyId', 'roundType', 'status'] },
        { key: 'idx_scorecard_drive', type: 'key', attributes: ['tenantId', 'driveId', 'status'] },
    ],
};

/**
 * Collection: interview_groups
 * Purpose: shared session for group discussions or assessment centers
 */
const interviewGroupsCollection: CollectionSchema = {
    name: 'Interview Groups',
    collectionId: 'interview_groups',
    attributes: [
        { key: 'tenantId', type: 'string', size: 255, required: true },
        { key: 'driveId', type: 'string', size: 255, required: true },
        { key: 'companyId', type: 'string', size: 255, required: true },
        { key: 'name', type: 'string', size: 255, required: true },
        { key: 'type', type: 'string', size: 32, required: true }, // group_discussion, assessment_center
        { key: 'status', type: 'string', size: 32, required: true }, // planned, scheduled, active, completed, cancelled
        { key: 'scheduledAt', type: 'datetime', required: false },
        { key: 'completedAt', type: 'datetime', required: false },
        { key: 'roomId', type: 'string', size: 255, required: false },
        { key: 'memberSummaryJson', type: 'string', size: 5000, required: false },
        { key: 'version', type: 'integer', required: true, default: 1 },
    ],
    indexes: [
        { key: 'idx_group_drive', type: 'key', attributes: ['tenantId', 'driveId', 'status'] },
        { key: 'idx_group_company', type: 'key', attributes: ['tenantId', 'companyId', 'type'] },
        { key: 'idx_group_scheduled', type: 'key', attributes: ['tenantId', 'scheduledAt'] },
    ],
};

/**
 * Collection: interview_availability
 * Purpose: interviewer availability and blackout rules
 */
const interviewAvailabilityCollection: CollectionSchema = {
    name: 'Interview Availability',
    collectionId: 'interview_availability',
    attributes: [
        { key: 'tenantId', type: 'string', size: 255, required: true },
        { key: 'userId', type: 'string', size: 255, required: true },
        { key: 'companyId', type: 'string', size: 255, required: false },
        { key: 'availabilityType', type: 'string', size: 32, required: true }, // recurring_slots, blackout_window, general_available
        { key: 'dayOfWeek', type: 'integer', required: false }, // 0-6 for recurring
        { key: 'startTime', type: 'string', size: 8, required: false }, // HH:MM format
        { key: 'endTime', type: 'string', size: 8, required: false },
        { key: 'timezone', type: 'string', size: 32, required: false },
        { key: 'startDate', type: 'datetime', required: false },
        { key: 'endDate', type: 'datetime', required: false },
        { key: 'isActive', type: 'boolean', required: true, default: true },
        { key: 'maxConcurrentInterviews', type: 'integer', required: false, default: 1 },
        { key: 'reason', type: 'string', size: 255, required: false },
        { key: 'version', type: 'integer', required: true, default: 1 },
    ],
    indexes: [
        { key: 'idx_availability_user_active', type: 'key', attributes: ['tenantId', 'userId', 'isActive'] },
        { key: 'idx_availability_company_user', type: 'key', attributes: ['tenantId', 'companyId', 'userId'] },
    ],
};

/**
 * Collection: interview_analytics_snapshots
 * Purpose: periodic analytics snapshots for reporting
 */
const interviewAnalyticsSnapshotsCollection: CollectionSchema = {
    name: 'Interview Analytics Snapshots',
    collectionId: 'interview_analytics_snapshots',
    attributes: [
        { key: 'tenantId', type: 'string', size: 255, required: true },
        { key: 'companyId', type: 'string', size: 255, required: false },
        { key: 'driveId', type: 'string', size: 255, required: false },
        { key: 'snapshotType', type: 'string', size: 32, required: true }, // daily, weekly, monthly, round_summary, interviewer_summary
        { key: 'metricDate', type: 'string', size: 10, required: true }, // YYYY-MM-DD
        { key: 'periodStart', type: 'datetime', required: false },
        { key: 'periodEnd', type: 'datetime', required: false },
        { key: 'dimensionsJson', type: 'string', size: 3000, required: false },
        { key: 'metricsJson', type: 'string', size: 10000, required: true },
        { key: 'generatedAt', type: 'datetime', required: true },
        { key: 'version', type: 'integer', required: true, default: 1 },
    ],
    indexes: [
        { key: 'idx_analytics_snapshot_type', type: 'key', attributes: ['tenantId', 'snapshotType', 'metricDate'] },
        { key: 'idx_analytics_snapshot_company', type: 'key', attributes: ['tenantId', 'companyId', 'snapshotType'] },
        { key: 'idx_analytics_snapshot_date', type: 'key', attributes: ['tenantId', 'metricDate'] },
    ],
};

const collections: CollectionSchema[] = [
    interviewPipelinesCollection,
    interviewRoundsCollection,
    interviewParticipantsCollection,
    interviewFeedbackCollection,
    interviewSessionLogsCollection,
    interviewScorecardTemplatesCollection,
    interviewGroupsCollection,
    interviewAvailabilityCollection,
    interviewAnalyticsSnapshotsCollection,
];

async function createCollection(collection: CollectionSchema) {
    try {
        console.log(`Creating collection: ${collection.name}...`);

        if (dryRun) {
            console.log(`  [DRY-RUN] Would create collection: ${collection.collectionId}`);
            return;
        }

        // Create collection
        await databases.createCollection(
            DATABASE_ID,
            collection.collectionId,
            collection.name
        );
        console.log(`  ✓ Collection created: ${collection.collectionId}`);

        // Create attributes
        for (const attr of collection.attributes) {
            try {
                const attrConfig: any = {
                    key: attr.key,
                    type: attr.type as AttributeType,
                    required: attr.required ?? false,
                    default: attr.default,
                };

                if (attr.size && (attr.type === 'string' || attr.type === 'email' || attr.type === 'url')) {
                    attrConfig.size = attr.size;
                }

                await databases.createStringAttribute(
                    DATABASE_ID,
                    collection.collectionId,
                    attr.key,
                    attr.size || 255,
                    attr.required,
                    attr.default
                );
            } catch (e: any) {
                if (!e.message?.includes('already exists')) {
                    throw e;
                }
            }
        }

        // Create indexes
        for (const index of collection.indexes) {
            try {
                await databases.createIndex(
                    DATABASE_ID,
                    collection.collectionId,
                    index.key,
                    index.type as IndexType,
                    index.attributes
                );
                console.log(`  ✓ Index created: ${index.key}`);
            } catch (e: any) {
                if (!e.message?.includes('already exists')) {
                    console.warn(`  ⚠ Index creation failed: ${index.key}`, e.message);
                }
            }
        }
    } catch (error: any) {
        if (error.message?.includes('already exists')) {
            console.log(`  ℹ Collection already exists: ${collection.collectionId}`);
        } else {
            console.error(`  ✗ Failed to create collection ${collection.collectionId}:`, error.message);
            throw error;
        }
    }
}

async function main() {
    try {
        console.log('🚀 Interview System Schema Setup');
        console.log(`Database: ${DATABASE_ID}`);
        console.log(`Dry Run: ${dryRun}\n`);

        for (const collection of collections) {
            await createCollection(collection);
        }

        console.log('\n✅ Schema setup complete!');
    } catch (error) {
        console.error('\n❌ Setup failed:', error);
        process.exit(1);
    }
}

main();
