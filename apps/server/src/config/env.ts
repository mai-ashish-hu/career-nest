import dotenv from 'dotenv';
import fs from 'fs';
import path from 'path';

function loadDotenvFromAncestors(startDir: string) {
    let currentDir = path.resolve(startDir);

    while (true) {
        const envPath = path.join(currentDir, '.env');
        if (fs.existsSync(envPath)) {
            dotenv.config({ path: envPath });
        }

        const parentDir = path.dirname(currentDir);
        if (parentDir === currentDir) {
            break;
        }
        currentDir = parentDir;
    }
}

// Load the nearest .env first, then continue walking upwards so workspace and
// repository-root execution both work in development and production.
loadDotenvFromAncestors(process.cwd());
loadDotenvFromAncestors(__dirname);

function requiredEnv(name: string, value: string | undefined): string {
    if (!value || value.trim() === '') {
        throw new Error(`Environment variable ${name} is required`);
    }
    return value;
}

export const env = {
    // App
    NODE_ENV: process.env.NODE_ENV || 'development',
    PORT: parseInt(process.env.PORT || '4000', 10),
    APP_URL: process.env.APP_URL || 'http://localhost:5173',
    APP_URLS: process.env.APP_URLS || process.env.APP_URL || 'http://localhost:5173',

    // Appwrite
    APPWRITE_ENDPOINT: process.env.APPWRITE_ENDPOINT || 'https://cloud.appwrite.io/v1',
    APPWRITE_PUBLIC_ENDPOINT:
        process.env.APPWRITE_PUBLIC_ENDPOINT
        || process.env.APPWRITE_ENDPOINT
        || 'https://cloud.appwrite.io/v1',
    APPWRITE_PROJECT_ID: process.env.APPWRITE_PROJECT_ID || '',
    APPWRITE_API_KEY: process.env.APPWRITE_API_KEY || '',

    // Database
    APPWRITE_DATABASE_ID: process.env.APPWRITE_DATABASE_ID || 'careernest_db',

    // Collections
    COLLECTION_TENANTS: process.env.COLLECTION_TENANTS || 'colleges',
    COLLECTION_ADMINS: process.env.COLLECTION_ADMINS || 'users',
    COLLECTION_USERS: process.env.COLLECTION_USERS || 'users',
    COLLECTION_STUDENTS: process.env.COLLECTION_STUDENTS || 'students',
    COLLECTION_STUDENT_PROFILES:
        process.env.COLLECTION_STUDENT_PROFILES || 'student_profiles',
    COLLECTION_STUDENT_ACHIEVEMENTS:
        process.env.COLLECTION_STUDENT_ACHIEVEMENTS || 'student_profile_achievements',
    COLLECTION_STUDENT_EDUCATION:
        process.env.COLLECTION_STUDENT_EDUCATION || 'student_profile_education',
    COLLECTION_STUDENT_EXPERIENCE:
        process.env.COLLECTION_STUDENT_EXPERIENCE || 'student_profile_experience',
    COLLECTION_STUDENT_PROJECTS:
        process.env.COLLECTION_STUDENT_PROJECTS || 'student_profile_projects',
    COLLECTION_STUDENT_SKILLS:
        process.env.COLLECTION_STUDENT_SKILLS || 'student_profile_skills',
    COLLECTION_COMPANIES: process.env.COLLECTION_COMPANIES || 'companies',
    COLLECTION_DRIVES: process.env.COLLECTION_DRIVES || 'drives',
    COLLECTION_APPLICATIONS: process.env.COLLECTION_APPLICATIONS || 'applications',
    COLLECTION_COURSES: process.env.COLLECTION_COURSES || 'courses',
    COLLECTION_COURSE_SECTIONS: process.env.COLLECTION_COURSE_SECTIONS || 'course_sections',
    COLLECTION_DEPARTMENTS:
        process.env.COLLECTION_DEPARTMENTS
        || process.env.COLLECTION_DEPARTEMENTS
        || 'departments',
    COLLECTION_ANNOUNCEMENTS: process.env.COLLECTION_ANNOUNCEMENTS || 'announcements',
    COLLECTION_APPLICATION_PROJECTS: process.env.COLLECTION_APPLICATION_PROJECTS || 'application_projects',
    COLLECTION_APPLICATION_ACHIEVEMENTS: process.env.COLLECTION_APPLICATION_ACHIEVEMENTS || 'application_achievements',
    COLLECTION_APPLICATION_EXPERIENCES: process.env.COLLECTION_APPLICATION_EXPERIENCES || 'application_experiences',
    COLLECTION_PLACEMENT_RECORDS: process.env.COLLECTION_PLACEMENT_RECORDS || 'placement_records',
    COLLECTION_AUDIT_LOGS: process.env.COLLECTION_AUDIT_LOGS || 'audit_logs',
    COLLECTION_CAMPUS_CHAT_CHANNELS:
        process.env.COLLECTION_CAMPUS_CHAT_CHANNELS || 'campus_chat_channels',
    COLLECTION_CAMPUS_CHAT_MESSAGES:
        process.env.COLLECTION_CAMPUS_CHAT_MESSAGES || 'campus_chat_messages',
    COLLECTION_INTERVIEWS:
        process.env.COLLECTION_INTERVIEWS || 'interviews',
    COLLECTION_INTERVIEW_PIPELINES:
        process.env.COLLECTION_INTERVIEW_PIPELINES || 'interview_pipelines',
    COLLECTION_INTERVIEW_ROUNDS:
        process.env.COLLECTION_INTERVIEW_ROUNDS || 'interview_rounds',
    COLLECTION_INTERVIEW_PARTICIPANTS:
        process.env.COLLECTION_INTERVIEW_PARTICIPANTS || 'interview_participants',
    COLLECTION_INTERVIEW_FEEDBACK:
        process.env.COLLECTION_INTERVIEW_FEEDBACK || 'interview_feedback',
    COLLECTION_INTERVIEW_SESSION_LOGS:
        process.env.COLLECTION_INTERVIEW_SESSION_LOGS || 'interview_session_logs',
    COLLECTION_INTERVIEW_SCORECARD_TEMPLATES:
        process.env.COLLECTION_INTERVIEW_SCORECARD_TEMPLATES || 'interview_scorecard_templates',
    COLLECTION_INTERVIEW_GROUPS:
        process.env.COLLECTION_INTERVIEW_GROUPS || 'interview_groups',
    COLLECTION_INTERVIEW_GROUP_MEMBERS:
        process.env.COLLECTION_INTERVIEW_GROUP_MEMBERS || 'interview_group_members',
    COLLECTION_INTERVIEW_AVAILABILITY:
        process.env.COLLECTION_INTERVIEW_AVAILABILITY || 'interview_availability',
    COLLECTION_INTERVIEW_SCHEDULING_BATCHES:
        process.env.COLLECTION_INTERVIEW_SCHEDULING_BATCHES || 'interview_scheduling_batches',
    COLLECTION_INTERVIEW_ROLE_ASSIGNMENTS:
        process.env.COLLECTION_INTERVIEW_ROLE_ASSIGNMENTS || 'interview_role_assignments',
    COLLECTION_INTERVIEW_ANALYTICS_SNAPSHOTS:
        process.env.COLLECTION_INTERVIEW_ANALYTICS_SNAPSHOTS || 'interview_analytics_snapshots',
    COLLECTION_IDEMPOTENCY_KEYS:
        process.env.COLLECTION_IDEMPOTENCY_KEYS || 'idempotency_keys',
    COLLECTION_STREAM_SESSIONS:
        process.env.COLLECTION_STREAM_SESSIONS || 'stream_sessions',
    COLLECTION_COURSE_CHAT_MESSAGES:
        process.env.COLLECTION_COURSE_CHAT_MESSAGES || 'course_chat_messages',

    // Interview feature flags
    INTERVIEW_PIPELINE_ENABLED: process.env.INTERVIEW_PIPELINE_ENABLED === 'true',
    INTERVIEW_PIPELINE_WRITE_ENABLED: process.env.INTERVIEW_PIPELINE_WRITE_ENABLED === 'true',
    INTERVIEW_PIPELINE_UI_ENABLED: process.env.INTERVIEW_PIPELINE_UI_ENABLED === 'true',
    INTERVIEW_LEGACY_ADAPTER_ENABLED: process.env.INTERVIEW_LEGACY_ADAPTER_ENABLED === 'true',
    INTERVIEW_FEEDBACK_REQUIRED: process.env.INTERVIEW_FEEDBACK_REQUIRED === 'true',
    INTERVIEW_GUEST_JOIN_ENABLED: process.env.INTERVIEW_GUEST_JOIN_ENABLED === 'true',
    INTERVIEW_GROUP_INTERVIEWS_ENABLED: process.env.INTERVIEW_GROUP_INTERVIEWS_ENABLED === 'true',
    INTERVIEW_AVAILABILITY_ENABLED: process.env.INTERVIEW_AVAILABILITY_ENABLED === 'true',
    INTERVIEW_AUTO_SCHEDULER_ENABLED: process.env.INTERVIEW_AUTO_SCHEDULER_ENABLED === 'true',
    INTERVIEW_ANALYTICS_ENABLED: process.env.INTERVIEW_ANALYTICS_ENABLED === 'true',
    INTERVIEW_LIVE_SCORING_ENABLED: process.env.INTERVIEW_LIVE_SCORING_ENABLED === 'true',
    INTERVIEW_PANEL_COLLABORATION_ENABLED: process.env.INTERVIEW_PANEL_COLLABORATION_ENABLED === 'true',
    INTERVIEW_RECORDING_ENABLED: process.env.INTERVIEW_RECORDING_ENABLED === 'true',
    INTERVIEW_ROUND_AUTO_ADVANCE_ENABLED: process.env.INTERVIEW_ROUND_AUTO_ADVANCE_ENABLED !== 'false',
    INTERVIEW_SLA_ENFORCEMENT_ENABLED: process.env.INTERVIEW_SLA_ENFORCEMENT_ENABLED !== 'false',
    INTERVIEW_FEEDBACK_LOCKING_ENABLED: process.env.INTERVIEW_FEEDBACK_LOCKING_ENABLED !== 'false',
    INTERVIEW_PIPELINE_BACKFILL_ENABLED: process.env.INTERVIEW_PIPELINE_BACKFILL_ENABLED === 'true',
    INTERVIEW_SCORECARD_TEMPLATES_ENABLED: process.env.INTERVIEW_SCORECARD_TEMPLATES_ENABLED === 'true',
    INTERVIEW_INTERVIEWER_WORKBENCH_ENABLED: process.env.INTERVIEW_INTERVIEWER_WORKBENCH_ENABLED === 'true',
    INTERVIEW_CANDIDATE_TIMELINE_ENABLED: process.env.INTERVIEW_CANDIDATE_TIMELINE_ENABLED === 'true',
    INTERVIEW_COMPANY_DASHBOARD_ENABLED: process.env.INTERVIEW_COMPANY_DASHBOARD_ENABLED === 'true',
    INTERVIEW_TPO_DASHBOARD_ENABLED: process.env.INTERVIEW_TPO_DASHBOARD_ENABLED === 'true',

    // Agora (video/audio media)
    AGORA_APP_ID: process.env.AGORA_APP_ID || '',
    AGORA_APP_CERTIFICATE: process.env.AGORA_APP_CERTIFICATE || '',

    // Ably (realtime signaling)
    ABLY_API_KEY: process.env.ABLY_API_KEY || '',

    // Storage
    APPWRITE_BUCKET_RESUMES: process.env.APPWRITE_BUCKET_RESUMES || 'resumes',
    APPWRITE_BUCKET_PROFILE_PHOTOS:
        process.env.APPWRITE_BUCKET_PROFILE_PHOTOS || 'profilePhoto',
    APPWRITE_BUCKET_CERTIFICATES:
        process.env.APPWRITE_BUCKET_CERTIFICATES || 'certificates',
    APPWRITE_BUCKET_COURSE_VIDEOS:
        process.env.APPWRITE_BUCKET_COURSE_VIDEOS || 'course_videos',

    // Email
    SMTP_HOST: process.env.SMTP_HOST || '',
    SMTP_PORT: parseInt(process.env.SMTP_PORT || '587', 10),
    SMTP_USER: process.env.SMTP_USER || '',
    SMTP_PASS: process.env.SMTP_PASS || '',
    SMTP_FROM: process.env.SMTP_FROM || 'CareerNest <noreply@careernest.com>',

    // Sessions
    SESSION_SECRET: requiredEnv('SESSION_SECRET', process.env.SESSION_SECRET),

    // Redis
    REDIS_URL: process.env.REDIS_URL || 'redis://localhost:6379',
    REDIS_KEY_PREFIX: process.env.REDIS_KEY_PREFIX || 'cn:',

    // Monitoring / operations
    MONITORING_TOKEN: process.env.MONITORING_TOKEN || '',
    SENTRY_DSN: process.env.SENTRY_DSN || '',
    SENTRY_RELEASE: process.env.SENTRY_RELEASE || '',
    ORPHANED_FILE_CLEANUP_ENABLED:
        process.env.ORPHANED_FILE_CLEANUP_ENABLED !== 'false',
    ORPHANED_FILE_GRACE_HOURS: parseInt(
        process.env.ORPHANED_FILE_GRACE_HOURS || '24',
        10,
    ),
    ORPHANED_FILE_CLEANUP_INTERVAL_MS: parseInt(
        process.env.ORPHANED_FILE_CLEANUP_INTERVAL_MS || String(24 * 60 * 60 * 1000),
        10,
    ),
    ORPHANED_FILE_CLEANUP_BATCH_SIZE: parseInt(
        process.env.ORPHANED_FILE_CLEANUP_BATCH_SIZE || '100',
        10,
    ),

    // Affiliate
    UDEMY_AFFILIATE_ID: process.env.UDEMY_AFFILIATE_ID || '',

    // Rate Limiting
    RATE_LIMIT_WINDOW_MS: parseInt(process.env.RATE_LIMIT_WINDOW_MS || '900000', 10),
    RATE_LIMIT_MAX_REQUESTS: parseInt(process.env.RATE_LIMIT_MAX_REQUESTS || '100', 10),
    ENABLE_SERVER_CODE_EXECUTION: process.env.ENABLE_SERVER_CODE_EXECUTION === 'true',

    // JWT — required in ALL environments, no fallback
    JWT_SECRET: (() => {
        const secret = process.env.JWT_SECRET;
        if (!secret || secret.trim() === '') {
            throw new Error(
                'JWT_SECRET environment variable is required. ' +
                'Set a strong random secret (min 32 chars) in your .env file.'
            );
        }
        if (secret.length < 32 && ['production', 'staging'].includes(process.env.NODE_ENV || '')) {
            throw new Error('JWT_SECRET must be at least 32 characters in production/staging.');
        }
        return secret;
    })(),
} as const;

// Additional sanity checks (fail fast in staging/production)
if (['production', 'staging'].includes(env.NODE_ENV)) {
    requiredEnv('APPWRITE_PROJECT_ID', env.APPWRITE_PROJECT_ID);
    requiredEnv('APPWRITE_API_KEY', env.APPWRITE_API_KEY);
    requiredEnv('JWT_SECRET', env.JWT_SECRET);
    requiredEnv('SESSION_SECRET', env.SESSION_SECRET);

    if (env.ENABLE_SERVER_CODE_EXECUTION) {
        throw new Error(
            'ENABLE_SERVER_CODE_EXECUTION must remain disabled in production/staging. ' +
            'Use an isolated execution service instead of the main API process.'
        );
    }
}
