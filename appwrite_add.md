# Appwrite Setup Guide for Interview System

---

## 1. Overview

Appwrite is the transactional data store for the interview pipeline upgrade. The backend continues to use the existing `interviews` collection as the scheduled session/event record, then adds candidate pipeline, round, participant, feedback, group, availability, scheduling, RBAC, session log, and analytics collections around it.

All browser access must continue to go through the Node.js API. The backend uses the server-side Appwrite API key from `apps/server/src/config/appwrite.ts`; Appwrite collection permissions should not expose these collections directly to students, companies, interviewers, or TPO users.

Create or update these Appwrite collections:

| Action | Collection ID | Purpose |
| --- | --- | --- |
| Create | `interview_pipelines` | One candidate-specific interview process per application. |
| Create | `interview_rounds` | Ordered rounds inside a pipeline. |
| Update existing | `interviews` | Scheduled session/event for a round; keep legacy behavior. |
| Create | `interview_participants` | Roster, room roles, attendance, and evaluator flags per interview. |
| Create | `interview_feedback` | Structured evaluator scorecards and feedback. |
| Create | `interview_scorecard_templates` | Reusable scorecard templates; optional in Phase 1 but recommended before feedback-required mode. |
| Create | `interview_session_logs` | Persistent room/session events and operational audit telemetry. |
| Create | `interview_groups` | Shared scheduled room/session for group discussions or assessment centers. |
| Create | `interview_group_members` | Candidate-specific membership in a shared group session. |
| Create | `interview_availability` | Interviewer/coordinator/room availability rules and exceptions. |
| Create | `interview_scheduling_batches` | Bulk scheduling and auto-assignment run tracking. |
| Create | `interview_role_assignments` | Scoped interview RBAC assignments. |
| Create | `interview_analytics_snapshots` | Rebuildable dashboard metrics. |
| Conditional | `idempotency_keys` | Only if idempotency is stored in Appwrite instead of persistent Redis. |

Use scalar ID attributes, not Appwrite relationship attributes. Joins are performed in backend services by querying `tenantId`, `applicationId`, `pipelineId`, `roundId`, `interviewId`, `driveId`, `companyId`, and `studentId`.

---

## 2. Environment Configuration

Define these values in the backend environment, not in frontend environment files.

Update:

- Root `.env` for local development.
- `.env.example` so other developers know every required value.
- Deployment environment variables for staging and production.
- `apps/server/src/config/env.ts` so backend code can read every value through `env`.

### Core Appwrite Environment

| Variable | Example value | Required | Notes |
| --- | --- | --- | --- |
| `APPWRITE_ENDPOINT` | `https://cloud.appwrite.io/v1` | Yes | Server Appwrite endpoint. |
| `APPWRITE_PUBLIC_ENDPOINT` | `https://cloud.appwrite.io/v1` | Yes | Public endpoint used where URLs must be generated. |
| `APPWRITE_PROJECT_ID` | Appwrite project ID | Yes | Required in staging and production. |
| `APPWRITE_API_KEY` | Server API key | Yes | Must have database read/write/index permissions. Never expose to browser apps. |
| `APPWRITE_DATABASE_ID` | `careernest_db` | Yes | Database containing all collections. |
| `COLLECTION_INTERVIEWS` | `interviews` | Yes | Existing collection, retained. |

### New Collection Environment Variables

Use these exact collection IDs unless a deployment already has an approved different naming convention. The plan expects snake_case collection IDs and upper snake case env names.

| Variable | Value |
| --- | --- |
| `COLLECTION_INTERVIEW_PIPELINES` | `interview_pipelines` |
| `COLLECTION_INTERVIEW_ROUNDS` | `interview_rounds` |
| `COLLECTION_INTERVIEW_PARTICIPANTS` | `interview_participants` |
| `COLLECTION_INTERVIEW_FEEDBACK` | `interview_feedback` |
| `COLLECTION_INTERVIEW_SESSION_LOGS` | `interview_session_logs` |
| `COLLECTION_INTERVIEW_SCORECARD_TEMPLATES` | `interview_scorecard_templates` |
| `COLLECTION_INTERVIEW_GROUPS` | `interview_groups` |
| `COLLECTION_INTERVIEW_GROUP_MEMBERS` | `interview_group_members` |
| `COLLECTION_INTERVIEW_AVAILABILITY` | `interview_availability` |
| `COLLECTION_INTERVIEW_SCHEDULING_BATCHES` | `interview_scheduling_batches` |
| `COLLECTION_INTERVIEW_ROLE_ASSIGNMENTS` | `interview_role_assignments` |
| `COLLECTION_INTERVIEW_ANALYTICS_SNAPSHOTS` | `interview_analytics_snapshots` |
| `COLLECTION_IDEMPOTENCY_KEYS` | `idempotency_keys` only if Appwrite stores idempotency keys |

### Feature Flag Environment Variables

These flags are backend feature gates. Set them to `false` immediately after schema creation, then enable in rollout order.

| Variable | Initial value | Purpose |
| --- | --- | --- |
| `INTERVIEW_PIPELINE_ENABLED` | `false` | Backend can read and enrich responses from new pipeline collections. |
| `INTERVIEW_PIPELINE_WRITE_ENABLED` | `false` | Backend can write pipeline/round/participant records. |
| `INTERVIEW_PIPELINE_UI_ENABLED` | `false` | Portals show pipeline UI. |
| `INTERVIEW_LEGACY_ADAPTER_ENABLED` | `true` during rollout | Existing `/api/v1/interviews` routes create/reuse pipeline data. |
| `INTERVIEW_FEEDBACK_REQUIRED` | `false` | Required feedback count affects round completion. |
| `INTERVIEW_GUEST_JOIN_ENABLED` | `false` | Guest/external participant join support. |
| `INTERVIEW_GROUP_INTERVIEWS_ENABLED` | `false` | Shared group sessions and group members. |
| `INTERVIEW_AVAILABILITY_ENABLED` | `false` | Availability-aware scheduling reads `interview_availability`. |
| `INTERVIEW_AUTO_SCHEDULER_ENABLED` | `false` | Bulk auto-assignment creates scheduling batches. |
| `INTERVIEW_ANALYTICS_ENABLED` | `false` | Analytics snapshot jobs and dashboard endpoints. |
| `INTERVIEW_LIVE_SCORING_ENABLED` | `false` | Autosave structured scoring drafts. |
| `INTERVIEW_PANEL_COLLABORATION_ENABLED` | `false` | Interviewer-only panel collaboration signals. |
| `INTERVIEW_RECORDING_ENABLED` | `false` | Recording consent and recording reference support. |

### Naming Conventions

- Collection IDs: plural, lowercase, snake_case, prefixed with `interview_` for interview-specific collections.
- Attribute names: camelCase, matching the fields in `interview_system_plan.md`.
- Index names: use the exact names in this guide because backend migrations/tests can assert them.
- IDs: store Appwrite document IDs as scalar string attributes, max length `128`.
- JSON snapshots: store as compact strings and validate in backend with Zod.
- Dates: store datetimes as ISO UTC strings in Appwrite datetime attributes. Store display timezone separately as an IANA timezone string.

---

## 3. Database Setup (Step-by-Step)

For every new collection:

1. Open Appwrite Console.
2. Go to Databases.
3. Open database `APPWRITE_DATABASE_ID`, normally `careernest_db`.
4. Create the collection using the exact Collection ID.
5. Set collection permissions to backend-only:
   - Do not add `role:any`.
   - Do not add `role:users`.
   - Do not add `role:team`.
   - Leave read/create/update/delete permissions empty unless the project has a pre-existing backend service team permission model.
6. Add attributes exactly as listed.
7. Wait for each attribute status to become `Available`.
8. Add indexes exactly as listed.
9. Wait for each index status to become `Available`.
10. Only after indexes are available, enable the matching feature flags.

For the existing `interviews` collection, add the new attributes first, backfill data, then add the unique active-schedule index when `activeScheduleKey` has safe values for every document.

### Collection: `interview_pipelines`

Purpose: candidate-specific interview process for one application.

Used when a candidate enters interview flow, when dashboards list pipeline status, and when final selected/rejected decisions are coordinated with the existing application stage workflow.

#### Attributes

| Name | Appwrite type | Required | Default / initial value | Max length / values | Notes |
| --- | --- | --- | --- | --- | --- |
| `tenantId` | String | Yes | none | 128 | College/tenant boundary. |
| `applicationId` | String | Yes | none | 128 | Existing application document. Unique with `tenantId`. |
| `driveId` | String | Yes | none | 128 | Existing drive. |
| `studentId` | String | Yes | none | 128 | Candidate student document. |
| `companyId` | String | Yes | none | 128 | Company owning the drive. |
| `status` | Enum | Yes | backend writes `draft` or `active` | `draft`, `active`, `completed`, `cancelled`, `archived` | Pipeline lifecycle. |
| `decision` | Enum | Yes | `pending` | `pending`, `selected`, `rejected`, `hold`, `withdrawn` | Final process decision. |
| `currentRoundId` | String | No | none | 128 | Active or next actionable round. |
| `currentRoundSequence` | Integer | No | none | n/a | Denormalized for dashboard sorting. |
| `currentRoundName` | String | No | none | 255 | Denormalized for dashboard display. |
| `currentRoundStatus` | Enum | No | none | `planned`, `ready_to_schedule`, `scheduled`, `active`, `feedback_pending`, `completed`, `skipped`, `cancelled`, `no_show` | Mirrors current round status. |
| `nextInterviewAt` | Datetime | No | none | n/a | Next scheduled interview across rounds. |
| `lastActivityAt` | Datetime | Yes | create/update timestamp from backend | n/a | Updated on scheduling, feedback, decision, cancellation. |
| `activatedAt` | Datetime | No | none | n/a | Set when pipeline starts. |
| `completedAt` | Datetime | No | none | n/a | Set when final decision is made. |
| `cancelledAt` | Datetime | No | none | n/a | Set when pipeline is cancelled. |
| `createdBy` | String | Yes | actor user ID | 128 | User who created or activated pipeline. |
| `source` | Enum | Yes | backend writes source | `legacy_interview`, `manual`, `bulk_schedule`, `drive_template` | Creation source. |
| `roundSummaryJson` | String | No | none | 16000 | Compact denormalized array of round states for dashboard rows. |
| `slaStatus` | Enum | No | none | `on_track`, `at_risk`, `breached` | Derived dashboard SLA state. |
| `ownerUserId` | String | No | none | 128 | Recruiter/coordinator responsible for follow-up. |
| `metadataJson` | String | No | none | 16000 | Future-safe compact metadata. |
| `version` | Integer | Yes | `1` | n/a | Optimistic concurrency guard. |

#### Indexes

| Name | Type | Fields | Why it is needed |
| --- | --- | --- | --- |
| `uniq_pipeline_application` | Unique | `tenantId`, `applicationId` | Enforces one pipeline per application. |
| `idx_pipeline_drive_status` | Key | `tenantId`, `driveId`, `status` | Drive pipeline dashboard. |
| `idx_pipeline_company_status` | Key | `tenantId`, `companyId`, `status` | Company portal dashboard. |
| `idx_pipeline_student` | Key | `tenantId`, `studentId` | Student journey page. |
| `idx_pipeline_next_interview` | Key | `tenantId`, `nextInterviewAt` | Upcoming interview lists. |
| `idx_pipeline_last_activity` | Key | `tenantId`, `lastActivityAt` | Timeline and recent activity sorting. |
| `idx_pipeline_owner_status` | Key | `tenantId`, `ownerUserId`, `status` | Recruiter work queue. |

#### Permissions

- Read: backend API only.
- Create/update/delete: backend API only.
- Do not use `role:users` or `role:team`.
- Safe direct client access: none. Student, company, TPO, and interviewer views must use API projections.

### Collection: `interview_rounds`

Purpose: ordered round in a candidate pipeline.

Used for candidate timelines, scheduler state, feedback completion, round outcome finalization, and next-round activation.

#### Attributes

| Name | Appwrite type | Required | Default / initial value | Max length / values | Notes |
| --- | --- | --- | --- | --- | --- |
| `tenantId` | String | Yes | none | 128 | Tenant boundary. |
| `pipelineId` | String | Yes | none | 128 | Parent pipeline. |
| `applicationId` | String | Yes | none | 128 | Denormalized application. |
| `driveId` | String | Yes | none | 128 | Denormalized drive. |
| `studentId` | String | Yes | none | 128 | Denormalized candidate. |
| `companyId` | String | Yes | none | 128 | Denormalized company. |
| `sequence` | Integer | Yes | backend writes 1-based order | n/a | Round order in the pipeline. |
| `name` | String | Yes | backend writes name | 255 | Example: `Technical Round 1`, `HR Round`. |
| `type` | Enum | Yes | backend writes type | `screening`, `technical`, `coding`, `managerial`, `hr`, `group_discussion`, `assignment`, `general`, `custom` | Round category. |
| `status` | Enum | Yes | `planned` or `ready_to_schedule` | `planned`, `ready_to_schedule`, `scheduled`, `active`, `feedback_pending`, `completed`, `skipped`, `cancelled`, `no_show` | Round lifecycle. |
| `outcome` | Enum | Yes | `pending` | `pending`, `pass`, `fail`, `hold`, `no_show`, `skipped` | Round result. |
| `format` | Enum | No | none | `video_call`, `in_person`, `phone`, `assignment` | Expected session format. |
| `groupId` | String | No | none | 128 | Shared group session when applicable. |
| `groupMemberId` | String | No | none | 128 | Candidate membership record in group session. |
| `isGroupRound` | Boolean | Yes | `false` | n/a | True for group discussion rounds. |
| `preparationNotes` | String | No | none | 5000 | Internal interviewer prep packet. |
| `scheduledInterviewId` | String | No | none | 128 | Current scheduled `interviews` document. |
| `scheduledAt` | Datetime | No | none | n/a | Denormalized from current interview. |
| `durationMinutes` | Integer | No | none | n/a | Denormalized from current interview. Backend validates 15-480. |
| `timezone` | String | No | `Asia/Kolkata` | 64 | IANA timezone. |
| `scorecardTemplateId` | String | No | none | 128 | Optional selected template reference. |
| `scorecardSnapshotJson` | String | No | none | 64000 | Criteria snapshot used for this scheduled round. |
| `scorecardSnapshotVersion` | Integer | No | none | n/a | Template version copied at scheduling time. |
| `scorecardSnapshotAt` | Datetime | No | none | n/a | Timestamp when snapshot was written. |
| `scorecardSnapshotStatus` | Enum | No | none | `current`, `legacy_missing` | Snapshot state from the plan. |
| `plannedScorecardTemplateId` | String | No | none | 128 | Optional planning hint before scheduling. |
| `plannedScorecardTemplateVersion` | Integer | No | none | n/a | Optional planning hint for staleness detection. |
| `requiredFeedbackCount` | Integer | Yes | backend writes computed count | n/a | Required submitted evaluator feedback docs. |
| `submittedFeedbackCount` | Integer | Yes | `0` | n/a | Denormalized submitted feedback count. |
| `feedbackDueAt` | Datetime | No | none | n/a | Used by feedback reminder jobs. |
| `autoAdvance` | Boolean | Yes | `false` | n/a | Whether pass can activate next round automatically. |
| `decisionBy` | String | No | none | 128 | User who finalized outcome. |
| `decisionAt` | Datetime | No | none | n/a | Outcome timestamp. |
| `notes` | String | No | none | 2000 | Internal scheduling notes. |
| `candidateInstructions` | String | No | none | 3000 | Visible to student. |
| `version` | Integer | Yes | `1` | n/a | Optimistic concurrency guard. |

#### Indexes

| Name | Type | Fields | Why it is needed |
| --- | --- | --- | --- |
| `uniq_round_sequence` | Unique | `tenantId`, `pipelineId`, `sequence` | Prevents duplicate round order. |
| `idx_round_pipeline` | Key | `tenantId`, `pipelineId`, `sequence` | Fetches candidate timeline in order. |
| `idx_round_application` | Key | `tenantId`, `applicationId` | Application detail view. |
| `idx_round_drive_status` | Key | `tenantId`, `driveId`, `status` | Pipeline kanban columns. |
| `idx_round_company_scheduled` | Key | `tenantId`, `companyId`, `scheduledAt` | Company calendar. |
| `idx_round_feedback_due` | Key | `tenantId`, `status`, `feedbackDueAt` | Feedback reminder job. |
| `idx_round_group` | Key | `tenantId`, `groupId`, `sequence` | Group interview detail and shared roster. |

#### Permissions

- Read: backend API only.
- Create/update/delete: backend API only.
- Do not use `role:users` or `role:team`.
- Safe direct client access: none. Candidate-safe instructions are returned through backend projections.

### Collection: `interviews` Existing Collection

Purpose after upgrade: scheduled session/event for a round.

Used by legacy `/api/v1/interviews` endpoints, room lookup by `roomId`, candidate/student interview pages, company/TPO interview calendars, Agora channel naming, and Ably channel naming.

Do not replace this collection. Add the new attributes below and keep all existing fields.

#### Existing Attributes To Keep

Verify these already exist. Do not remove or rename them.

| Name | Appwrite type | Required | Default / initial value | Max length / values | Notes |
| --- | --- | --- | --- | --- | --- |
| `tenantId` | String | Yes | none | 128 | Tenant boundary. |
| `applicationId` | String | Yes | none | 128 | Existing application document. |
| `driveId` | String | Yes | none | 128 | Existing drive. |
| `studentId` | String | Yes | none | 128 | Candidate student document. |
| `companyId` | String | Yes | none | 128 | Company owning the drive. |
| `scheduledAt` | Datetime | Yes | none | n/a | Scheduled start in UTC. |
| `durationMinutes` | Integer | Yes | `60` | n/a | Backend validates 15-480. |
| `format` | Enum | Yes | `video_call` | `video_call`, `in_person`, `phone`, `assignment` | Session format. |
| `roomId` | String | No | none | 128 | Agora/Ably room identifier. |
| `meetingLink` | String | No | empty string | 2048 | Can be relative `/interview/:roomId` or external URL. |
| `interviewerName` | String | No | empty string | 255 | Legacy single interviewer display field. |
| `interviewerEmail` | Email | No | none | email | Legacy single interviewer email. |
| `notes` | String | No | empty string | 2000 | Legacy notes. |
| `status` | Enum | Yes | `scheduled` | `scheduled`, `ongoing`, `completed`, `cancelled`, `no_show` | Existing lifecycle plus no-show state needed by active schedule key rules. |
| `feedback` | String | No | none | 3000 | Legacy free-text feedback. |
| `result` | Enum | No | `pending` | `pending`, `pass`, `fail` | Legacy result. |

#### New Attributes To Add

Add every field as optional during migration. After backfill, the backend must require `pipelineId`, `roundId`, `rescheduleCount`, `isLegacy`, and `version` for newly created upgraded interviews.

| Name | Appwrite type | Required during migration | Default / initial value | Max length / values | Notes |
| --- | --- | --- | --- | --- | --- |
| `pipelineId` | String | No | none | 128 | Parent pipeline. Required for new upgraded writes after migration. |
| `roundId` | String | No | none | 128 | Parent round. Required for new upgraded writes after migration. |
| `roundSequence` | Integer | No | none | n/a | Denormalized round order. |
| `roundName` | String | No | none | 255 | Denormalized round name. |
| `groupId` | String | No | none | 128 | Shared session group for group discussions. |
| `groupMemberId` | String | No | none | 128 | Candidate-specific link inside the group. |
| `sessionMode` | Enum | No | `single_candidate` for new records | `single_candidate`, `group_discussion`, `assessment_center`, `panel_only` | Session mode. |
| `interviewType` | Enum | No | existing backend default | `careernest`, `external` | Existing implicit field. |
| `timezone` | String | No | `Asia/Kolkata` | 64 | IANA timezone. |
| `scheduledEndAt` | Datetime | No | computed by backend | n/a | Computed at schedule/reschedule time. |
| `actualStartedAt` | Datetime | No | none | n/a | First participant join or host start. |
| `actualEndedAt` | Datetime | No | none | n/a | Explicit end or auto-expire. |
| `hostUserId` | String | No | none | 128 | Primary owner. |
| `participantSummaryJson` | String | No | none | 16000 | Denormalized participant chips. |
| `feedbackStatus` | Enum | No | `not_required` or `pending` | `not_required`, `pending`, `partial`, `submitted`, `overdue` | Round/session feedback state. |
| `recordingConsentStatus` | Enum | No | `not_requested` | `not_requested`, `requested`, `granted`, `declined`, `revoked` | Feature-flagged recording consent. |
| `recordingAssetId` | String | No | none | 128 | Future recording reference only; do not store media in documents. |
| `rescheduleCount` | Integer | No | `0` | n/a | Required for new upgraded writes. |
| `rescheduleHistoryJson` | String | No | none | 16000 | Previous schedule values. |
| `cancelReason` | String | No | none | 2000 | Required by backend for user-initiated cancellation in Phase 2. |
| `cancelledBy` | String | No | none | 128 | User ID. |
| `cancelledAt` | Datetime | No | none | n/a | Cancellation timestamp. |
| `isLegacy` | Boolean | No | `true` for backfilled, `false` for new | n/a | Required for new upgraded writes. |
| `activeScheduleKey` | String | No | see notes | 255 | Unique active-session guard. |
| `version` | Integer | No | `1` | n/a | Required for new upgraded writes. |

#### Indexes

Create non-unique indexes after the new fields are available. Create `uniq_active_round_schedule` only after backfill has populated safe `activeScheduleKey` values.

| Name | Type | Fields | Why it is needed |
| --- | --- | --- | --- |
| `idx_interview_pipeline` | Key | `tenantId`, `pipelineId` | Pipeline detail. |
| `idx_interview_round` | Key | `tenantId`, `roundId` | Round detail. |
| `idx_interview_room` | Key | `roomId` | Existing room lookup. Keep fast. |
| `idx_interview_application` | Key | `tenantId`, `applicationId` | Legacy application lookup. |
| `idx_interview_drive_time` | Key | `tenantId`, `driveId`, `scheduledAt` | Drive calendar. |
| `idx_interview_company_time` | Key | `tenantId`, `companyId`, `scheduledAt` | Company calendar. |
| `idx_interview_student_time` | Key | `tenantId`, `studentId`, `scheduledAt` | Student page. |
| `idx_interview_group_time` | Key | `tenantId`, `groupId`, `scheduledAt` | Shared group room resolution. |
| `uniq_active_round_schedule` | Unique | `activeScheduleKey` | At most one active scheduled/ongoing session per round. |

`activeScheduleKey` values must be:

- Scheduled or ongoing interview: `${tenantId}:${roundId}:active`
- Completed, cancelled, or no-show historical interview: `inactive:${interviewId}`

This allows historical sessions and reschedules while preventing duplicate active sessions for the same round.

#### Permissions

- Read: backend API only.
- Create/update/delete: backend API only.
- Do not use `role:users` or `role:team`.
- Safe direct client access: none. Existing portals already use API endpoints and should continue to do so.

### Collection: `interview_participants`

Purpose: every person invited to or attending an interview.

Used for room roster, join authorization, conflict detection, evaluator assignment, attendance, no-show detection, and interviewer work queues.

#### Attributes

| Name | Appwrite type | Required | Default / initial value | Max length / values | Notes |
| --- | --- | --- | --- | --- | --- |
| `tenantId` | String | Yes | none | 128 | Tenant boundary. |
| `pipelineId` | String | Yes | none | 128 | Parent pipeline. |
| `roundId` | String | Yes | none | 128 | Parent round. |
| `interviewId` | String | Yes | none | 128 | Scheduled session. |
| `groupId` | String | No | none | 128 | Shared group session if applicable. |
| `groupMemberId` | String | No | none | 128 | Candidate membership when participant is candidate-scoped. |
| `applicationId` | String | Yes | none | 128 | Denormalized application. |
| `driveId` | String | Yes | none | 128 | Denormalized drive. |
| `studentId` | String | No | none | 128 | Candidate participant. |
| `companyId` | String | Yes | none | 128 | Company owner. |
| `userId` | String | No | none | 128 | Authenticated CareerNest user. |
| `externalEmail` | Email | No | none | email | Invited external interviewer when enabled. |
| `displayName` | String | Yes | none | 255 | Display in room/timeline. |
| `role` | Enum | Yes | backend writes role | `candidate`, `interviewer`, `observer`, `coordinator` | Room role. Hiring authority is resolved by RBAC. |
| `roomPermission` | Enum | Yes | backend writes by role | `publisher`, `subscriber`, `moderator` | Room media/control permission. |
| `isRequired` | Boolean | Yes | role-dependent | n/a | Required for attendance/no-show calculation. |
| `isEvaluator` | Boolean | Yes | role-dependent | n/a | Can submit scorecard. |
| `feedbackRequired` | Boolean | Yes | role-dependent | n/a | Counts toward round feedback completion. |
| `canViewPrivatePanelChat` | Boolean | Yes | `false` for candidates | n/a | Defaults by role. |
| `canViewOtherCandidates` | Boolean | Yes | `false` | n/a | Only true for panel/coordinators in group interviews. |
| `attendanceStatus` | Enum | Yes | `invited` | `invited`, `accepted`, `declined`, `joined`, `left`, `no_show`, `removed` | Attendance/RSVP state. |
| `invitedAt` | Datetime | No | none | n/a | Notification timestamp. |
| `respondedAt` | Datetime | No | none | n/a | RSVP timestamp. |
| `firstJoinedAt` | Datetime | No | none | n/a | First room join. |
| `lastLeftAt` | Datetime | No | none | n/a | Last leave event. |
| `lastSeenAt` | Datetime | No | none | n/a | Heartbeat. |
| `agoraUid` | Integer | No | none | n/a | Stable RTC UID. |
| `ablyClientId` | String | No | none | 128 | Stable Ably client ID. |
| `inviteTokenHash` | String | No | none | 255 | Phase 3 guest access only. Store hash, never raw token. |
| `metadataJson` | String | No | none | 16000 | Device/browser or invite metadata. |

#### Indexes

| Name | Type | Fields | Why it is needed |
| --- | --- | --- | --- |
| `idx_participant_interview` | Key | `tenantId`, `interviewId`, `role` | Room roster. |
| `idx_participant_round` | Key | `tenantId`, `roundId` | Feedback/round detail. |
| `idx_participant_group` | Key | `tenantId`, `groupId`, `role` | Group room roster. |
| `idx_participant_user_time` | Key | `tenantId`, `userId`, `attendanceStatus` | User schedule/conflicts. |
| `idx_participant_email` | Key | `tenantId`, `externalEmail` | Invite lookup. |
| `uniq_participant_user_interview` | Unique | `tenantId`, `interviewId`, `userId` | Avoid duplicate authenticated participants. |

#### Permissions

- Read: backend API only.
- Create/update/delete: backend API only.
- Do not use `role:users` or `role:team`.
- Safe direct client access: none. Room rosters are returned through authorized API endpoints.

### Collection: `interview_feedback`

Purpose: structured evaluation from one evaluator for one round/interview.

Used for evaluator drafts, submitted scorecards, round feedback completion checks, candidate timeline summaries, feedback due queues, and reporting.

#### Attributes

| Name | Appwrite type | Required | Default / initial value | Max length / values | Notes |
| --- | --- | --- | --- | --- | --- |
| `tenantId` | String | Yes | none | 128 | Tenant boundary. |
| `pipelineId` | String | Yes | none | 128 | Parent pipeline. |
| `roundId` | String | Yes | none | 128 | Parent round. |
| `interviewId` | String | Yes | none | 128 | Scheduled session. |
| `groupId` | String | No | none | 128 | Shared group session if applicable. |
| `groupMemberId` | String | No | none | 128 | Candidate membership for group evaluation. |
| `applicationId` | String | Yes | none | 128 | Denormalized application. |
| `driveId` | String | Yes | none | 128 | Denormalized drive. |
| `studentId` | String | Yes | none | 128 | Candidate. |
| `companyId` | String | Yes | none | 128 | Company owner. |
| `participantId` | String | Yes | none | 128 | Evaluator participant. |
| `evaluatorUserId` | String | No | none | 128 | Auth user. |
| `evaluatorName` | String | Yes | none | 255 | Snapshot. |
| `status` | Enum | Yes | `draft` | `draft`, `submitted`, `reopened`, `overridden`, `void` | Feedback lifecycle. |
| `recommendation` | Enum | Yes | backend writes value | `strong_yes`, `yes`, `mixed`, `no`, `strong_no`, `hold` | Evaluator recommendation. |
| `roundOutcomeVote` | Enum | Yes | backend writes value | `pass`, `fail`, `hold`, `no_show` | Evaluator vote. |
| `overallScore` | Float | No | none | n/a | Normalized 0-100. |
| `criteriaSnapshotJson` | String | Yes | copied from round snapshot | 64000 | Criteria used at evaluation time. |
| `ratingsJson` | String | Yes | empty ratings array for draft | 64000 | Per-criterion score/comment. |
| `liveRatingsDraftJson` | String | No | none | 64000 | Autosaved in-interview draft; overwritten until submit. |
| `privateNotes` | String | No | none | 10000 | Evaluator-only notes, never visible to student. |
| `summary` | String | No | none | 3000 | Private evaluator summary. |
| `strengths` | String | No | none | 3000 | Structured text. |
| `concerns` | String | No | none | 3000 | Structured text. |
| `visibility` | Enum | Yes | `internal` | `internal`, `company`, `tpo_shared`, `student_shared_summary` | Controls API projection. |
| `submittedAt` | Datetime | No | none | n/a | Set on submit. |
| `lockedAt` | Datetime | No | none | n/a | Set after decision lock. |
| `reopenedBy` | String | No | none | 128 | Audit trail. |
| `reopenedAt` | Datetime | No | none | n/a | Audit trail. |
| `version` | Integer | Yes | `1` | n/a | Concurrency guard. |

#### Indexes

| Name | Type | Fields | Why it is needed |
| --- | --- | --- | --- |
| `uniq_feedback_evaluator_round` | Unique | `tenantId`, `roundId`, `evaluatorUserId` | One submitted/draft feedback per evaluator per round. |
| `idx_feedback_round_status` | Key | `tenantId`, `roundId`, `status` | Round completion checks. |
| `idx_feedback_pipeline` | Key | `tenantId`, `pipelineId` | Candidate timeline. |
| `idx_feedback_evaluator_status` | Key | `tenantId`, `evaluatorUserId`, `status` | Feedback due queue. |
| `idx_feedback_company` | Key | `tenantId`, `companyId`, `submittedAt` | Reporting. |
| `idx_feedback_group` | Key | `tenantId`, `groupId`, `evaluatorUserId` | Group interview evaluator workbench. |

#### Permissions

- Read: backend API only.
- Create/update/delete: backend API only.
- Do not use `role:users` or `role:team`.
- Safe direct client access: none. Student access is limited to backend-filtered `student_shared_summary` projections.

### Collection: `interview_scorecard_templates`

Purpose: reusable structured evaluation templates.

Used when scheduling rounds to write a stable `scorecardSnapshotJson` to `interview_rounds`. Optional in Phase 1, but create it before enabling required feedback.

#### Attributes

| Name | Appwrite type | Required | Default / initial value | Max length / values | Notes |
| --- | --- | --- | --- | --- | --- |
| `tenantId` | String | Yes | none | 128 | Tenant boundary. |
| `companyId` | String | No | none | 128 | Company-specific template. |
| `driveId` | String | No | none | 128 | Drive-specific override. |
| `name` | String | Yes | none | 255 | Example: `Technical Interview`. |
| `roundType` | Enum | Yes | none | `screening`, `technical`, `coding`, `managerial`, `hr`, `group_discussion`, `assignment`, `general`, `custom` | Same values as round type. |
| `criteriaJson` | String | Yes | none | 64000 | Array of criteria `{id,label,weight,scale,required}`. |
| `version` | Integer | Yes | `1` | n/a | Increment on edit. |
| `status` | Enum | Yes | `active` | `active`, `archived` | Template lifecycle. |
| `createdBy` | String | Yes | actor user ID | 128 | User ID. |

#### Indexes

| Name | Type | Fields | Why it is needed |
| --- | --- | --- | --- |
| `idx_scorecard_company_type` | Key | `tenantId`, `companyId`, `roundType`, `status` | Find active company template by round type. |
| `idx_scorecard_drive` | Key | `tenantId`, `driveId`, `status` | Drive-specific template override lookup. |

#### Permissions

- Read: backend API only.
- Create/update/delete: backend API only.
- Do not use `role:users` or `role:team`.
- Safe direct client access: none. Template management must be role-gated by backend.

### Collection: `interview_session_logs`

Purpose: persistent room/session telemetry and critical events.

Used for room timeline, attendance audit, no-show scans, feedback submission audit, recovery debugging, and compliance logs.

#### Attributes

| Name | Appwrite type | Required | Default / initial value | Max length / values | Notes |
| --- | --- | --- | --- | --- | --- |
| `tenantId` | String | Yes | none | 128 | Tenant boundary. |
| `pipelineId` | String | Yes | none | 128 | Parent pipeline. |
| `roundId` | String | Yes | none | 128 | Parent round. |
| `interviewId` | String | Yes | none | 128 | Session. |
| `groupId` | String | No | none | 128 | Shared session group if applicable. |
| `participantId` | String | No | none | 128 | Participant-scoped event. |
| `userId` | String | No | none | 128 | Auth user. |
| `roomId` | String | Yes | none | 128 | Agora/Ably room. |
| `eventType` | String | Yes | backend writes value | 128 | Use string to allow planned event types without Appwrite enum migrations. |
| `eventAt` | Datetime | Yes | client/server event time | n/a | Event occurrence time. |
| `receivedAt` | Datetime | Yes | server receive time | n/a | Backend receive time. |
| `source` | Enum | Yes | backend writes source | `server`, `client`, `ably_webhook`, `system_job` | Event source. |
| `payloadJson` | String | No | none | 16000 | Redacted event metadata. |
| `sequenceNumber` | Integer | No | none | n/a | Optional per-session ordering. |

Allowed `eventType` values in backend validation:

`interview_scheduled`, `interview_rescheduled`, `interview_cancelled`, `participant_invited`, `participant_joined`, `participant_left`, `participant_heartbeat`, `session_started`, `session_extended`, `session_ended`, `session_auto_expired`, `camera_enabled`, `camera_disabled`, `mic_enabled`, `mic_disabled`, `screen_share_started`, `screen_share_stopped`, `chat_message_sent`, `panel_private_message_sent`, `panel_signal_raised`, `live_score_draft_saved`, `recording_consent_requested`, `recording_consent_updated`, `network_recovery_started`, `network_recovery_completed`, `code_snapshot_saved`, `feedback_submitted`, `round_completed`, `pipeline_completed`, `no_show_marked`, `legacy_interview_backfilled`.

#### Indexes

| Name | Type | Fields | Why it is needed |
| --- | --- | --- | --- |
| `idx_session_interview_time` | Key | `tenantId`, `interviewId`, `eventAt` | Session playback/timeline. |
| `idx_session_round_time` | Key | `tenantId`, `roundId`, `eventAt` | Candidate timeline. |
| `idx_session_group_time` | Key | `tenantId`, `groupId`, `eventAt` | Group session timeline. |
| `idx_session_user_time` | Key | `tenantId`, `userId`, `eventAt` | Attendance audit. |
| `idx_session_event_type` | Key | `tenantId`, `eventType`, `eventAt` | Operational reports. |

#### Permissions

- Read: backend API only.
- Create/update/delete: backend API only.
- Do not use `role:users` or `role:team`.
- Safe direct client access: none. Clients send events to API endpoints; backend writes logs.

### Collection: `interview_groups`

Purpose: one shared scheduled room/session containing multiple candidate rounds.

Used for group discussions, assessment centers, bulk screening, shared room lookup, moderator work queue, and group session dashboards. This is a session wrapper only; each candidate still has a candidate-specific `interviews` document.

#### Attributes

| Name | Appwrite type | Required | Default / initial value | Max length / values | Notes |
| --- | --- | --- | --- | --- | --- |
| `tenantId` | String | Yes | none | 128 | Tenant boundary. |
| `driveId` | String | Yes | none | 128 | Drive being evaluated. |
| `companyId` | String | Yes | none | 128 | Company owner. |
| `name` | String | Yes | none | 255 | Example: `GD Batch A - Morning`. |
| `groupType` | Enum | Yes | backend writes type | `group_discussion`, `assessment_center`, `bulk_screening`, `panel_briefing` | Group session type. |
| `status` | Enum | Yes | `draft` | `draft`, `scheduled`, `active`, `completed`, `cancelled` | Shared session lifecycle. |
| `roomId` | String | Yes | generated by backend | 128 | Shared Agora/Ably room ID. |
| `scheduledAt` | Datetime | Yes | none | n/a | Shared start time in UTC. |
| `scheduledEndAt` | Datetime | No | computed by backend | n/a | Computed end time. |
| `durationMinutes` | Integer | Yes | backend writes duration | n/a | Shared duration. Backend validates 15-480. |
| `timezone` | String | Yes | `Asia/Kolkata` | 64 | IANA timezone. |
| `format` | Enum | Yes | backend writes format | `video_call`, `in_person`, `external` | Group session format. |
| `hostUserId` | String | No | none | 128 | Primary moderator/coordinator. |
| `candidateCount` | Integer | Yes | `0` | n/a | Denormalized member count. |
| `panelCount` | Integer | Yes | `0` | n/a | Denormalized interviewer/coordinator count. |
| `candidateSummaryJson` | String | No | none | 16000 | Small candidate list for dashboard rows. |
| `participantSummaryJson` | String | No | none | 16000 | Panel/coordinator display summary. |
| `instructions` | String | No | none | 3000 | Candidate-safe group instructions. |
| `internalNotes` | String | No | none | 5000 | Coordinator-only notes. |
| `recordingConsentMode` | Enum | No | `disabled` | `disabled`, `optional`, `required` | Feature-flagged recording configuration. |
| `createdBy` | String | Yes | actor user ID | 128 | User who created the group. |
| `version` | Integer | Yes | `1` | n/a | Concurrency guard. |

#### Indexes

| Name | Type | Fields | Why it is needed |
| --- | --- | --- | --- |
| `idx_group_drive_time` | Key | `tenantId`, `driveId`, `scheduledAt` | Drive calendar and batch schedule. |
| `idx_group_company_status` | Key | `tenantId`, `companyId`, `status` | Company group dashboard. |
| `idx_group_room` | Key | `roomId` | Shared room lookup. |
| `idx_group_host_time` | Key | `tenantId`, `hostUserId`, `scheduledAt` | Moderator work queue. |

#### Permissions

- Read: backend API only.
- Create/update/delete: backend API only.
- Do not use `role:users` or `role:team`.
- Safe direct client access: none. Candidate-safe group details are backend projections.

### Collection: `interview_group_members`

Purpose: candidate-specific membership inside a shared group session.

Used to link a candidate pipeline, round, and interview to a shared group while keeping feedback, no-show state, and outcome candidate-specific.

#### Attributes

| Name | Appwrite type | Required | Default / initial value | Max length / values | Notes |
| --- | --- | --- | --- | --- | --- |
| `tenantId` | String | Yes | none | 128 | Tenant boundary. |
| `groupId` | String | Yes | none | 128 | Parent group. |
| `pipelineId` | String | Yes | none | 128 | Candidate pipeline. |
| `roundId` | String | Yes | none | 128 | Candidate round. |
| `interviewId` | String | Yes | none | 128 | Candidate-specific scheduled session. |
| `applicationId` | String | Yes | none | 128 | Candidate application. |
| `driveId` | String | Yes | none | 128 | Denormalized drive. |
| `studentId` | String | Yes | none | 128 | Candidate. |
| `companyId` | String | Yes | none | 128 | Company owner. |
| `displayName` | String | Yes | none | 255 | Candidate display name. |
| `seatLabel` | String | No | none | 64 | Optional order or room label. |
| `status` | Enum | Yes | `invited` | `invited`, `confirmed`, `joined`, `completed`, `no_show`, `removed` | Membership lifecycle. |
| `individualOutcome` | Enum | Yes | `pending` | `pending`, `pass`, `fail`, `hold`, `no_show` | Candidate-specific group round result. |
| `feedbackStatus` | Enum | Yes | `pending` | `pending`, `partial`, `submitted`, `overdue` | Candidate-specific feedback state. |
| `candidateInstructions` | String | No | none | 3000 | Candidate-specific instructions or topic. |
| `metadataJson` | String | No | none | 16000 | Future-safe group metadata. |

#### Indexes

| Name | Type | Fields | Why it is needed |
| --- | --- | --- | --- |
| `uniq_group_member_round` | Unique | `tenantId`, `groupId`, `roundId` | One membership per candidate round. |
| `idx_group_member_group` | Key | `tenantId`, `groupId`, `status` | Shared group roster. |
| `idx_group_member_student` | Key | `tenantId`, `studentId`, `status` | Student journey lookup. |
| `idx_group_member_pipeline` | Key | `tenantId`, `pipelineId` | Candidate timeline. |

#### Permissions

- Read: backend API only.
- Create/update/delete: backend API only.
- Do not use `role:users` or `role:team`.
- Safe direct client access: none. Students can only see their own membership through API projection.

### Collection: `interview_availability`

Purpose: interviewer, coordinator, and room availability used by slot generation and conflict-aware scheduling.

Used for manual availability rules, blackouts, date overrides, capacity overrides, and future one-way calendar availability imports.

#### Attributes

| Name | Appwrite type | Required | Default / initial value | Max length / values | Notes |
| --- | --- | --- | --- | --- | --- |
| `tenantId` | String | Yes | none | 128 | Tenant boundary. |
| `companyId` | String | No | none | 128 | Company-scoped availability. |
| `userId` | String | No | none | 128 | Authenticated interviewer/coordinator. |
| `externalEmail` | Email | No | none | email | External interviewer placeholder. |
| `roleScope` | Enum | Yes | backend writes scope | `interviewer`, `coordinator`, `hiring_manager`, `room` | Availability owner role. |
| `availabilityType` | Enum | Yes | backend writes type | `weekly_rule`, `date_override`, `blackout`, `capacity_override` | Rule/exception type. |
| `weekday` | Integer | No | none | 0-6 | 0-6 for weekly rules. |
| `date` | String | No | none | 10 | `YYYY-MM-DD` for overrides. |
| `startMinute` | Integer | Yes | none | 0-1440 | Minutes after local midnight. |
| `endMinute` | Integer | Yes | none | 0-1440 | Minutes after local midnight. Must be greater than `startMinute`. |
| `timezone` | String | Yes | `Asia/Kolkata` | 64 | IANA timezone. |
| `effectiveFrom` | Datetime | No | none | n/a | Rule start. |
| `effectiveTo` | Datetime | No | none | n/a | Rule end. |
| `capacity` | Integer | Yes | `1` | n/a | Max simultaneous assigned interviews. |
| `status` | Enum | Yes | `active` | `active`, `disabled`, `expired` | Availability lifecycle. |
| `source` | Enum | Yes | `manual` | `manual`, `calendar_import`, `default_policy`, `bulk_upload` | Source of rule. |
| `availabilityRulesJson` | String | No | none | 16000 | Provider-specific recurrence metadata. |
| `updatedBy` | String | Yes | actor user ID | 128 | Last editor. |

#### Indexes

| Name | Type | Fields | Why it is needed |
| --- | --- | --- | --- |
| `idx_availability_user` | Key | `tenantId`, `userId`, `status` | Generate interviewer slots. |
| `idx_availability_company_role` | Key | `tenantId`, `companyId`, `roleScope`, `status` | Panel search. |
| `idx_availability_date` | Key | `tenantId`, `date`, `status` | Date-specific overrides. |

#### Permissions

- Read: backend API only.
- Create/update/delete: backend API only.
- Do not use `role:users` or `role:team`.
- Safe direct client access: none. Interviewer self-service availability still writes through API.

### Collection: `interview_scheduling_batches`

Purpose: track large scheduling operations, auto-assignment runs, and partial failures.

Used when generating slots, previewing assignments, running bulk scheduling jobs, retrying idempotently, and showing progress/error reports.

#### Attributes

| Name | Appwrite type | Required | Default / initial value | Max length / values | Notes |
| --- | --- | --- | --- | --- | --- |
| `tenantId` | String | Yes | none | 128 | Tenant boundary. |
| `driveId` | String | Yes | none | 128 | Drive being scheduled. |
| `companyId` | String | Yes | none | 128 | Company owner. |
| `createdBy` | String | Yes | actor user ID | 128 | Recruiter/coordinator. |
| `status` | Enum | Yes | `draft` | `draft`, `running`, `completed`, `partial_failed`, `failed`, `cancelled` | Batch lifecycle. |
| `mode` | Enum | Yes | backend writes mode | `manual_slots`, `auto_assign`, `group_batch`, `reschedule_batch` | Scheduling mode. |
| `totalCandidates` | Integer | Yes | `0` | n/a | Count requested. |
| `scheduledCandidates` | Integer | Yes | `0` | n/a | Successfully scheduled count. |
| `failedCandidates` | Integer | Yes | `0` | n/a | Failed count. |
| `slotSummaryJson` | String | No | none | 64000 | Generated slots, assignment stats, conflict summaries. |
| `errorReportJson` | String | No | none | 64000 | Candidate-level errors, capped; large reports should be downloadable elsewhere. |
| `startedAt` | Datetime | No | none | n/a | Job start. |
| `completedAt` | Datetime | No | none | n/a | Job finish. |
| `idempotencyKey` | String | Yes | generated by client/server | 255 | Unique key for duplicate prevention. |

#### Indexes

| Name | Type | Fields | Why it is needed |
| --- | --- | --- | --- |
| `uniq_scheduling_batch_idempotency` | Unique | `tenantId`, `idempotencyKey` | Avoid duplicate bulk jobs. |
| `idx_scheduling_batch_drive` | Key | `tenantId`, `driveId`, `status` | Bulk progress page. |
| `idx_scheduling_batch_creator` | Key | `tenantId`, `createdBy`, `startedAt` | User work history. |

#### Permissions

- Read: backend API only.
- Create/update/delete: backend API only.
- Do not use `role:users` or `role:team`.
- Safe direct client access: none. Batch progress is returned by role-gated API endpoints.

### Collection: `interview_role_assignments`

Purpose: scoped RBAC roles for interview operations without overloading global account roles.

Used by `InterviewRbacService` to resolve recruiter, hiring manager, interviewer, and coordinator permissions scoped to tenant, company, drive, pipeline, or round.

#### Attributes

| Name | Appwrite type | Required | Default / initial value | Max length / values | Notes |
| --- | --- | --- | --- | --- | --- |
| `tenantId` | String | Yes | none | 128 | Tenant boundary. |
| `userId` | String | Yes | none | 128 | Authenticated user. |
| `companyId` | String | No | none | 128 | Optional company scope. |
| `driveId` | String | No | none | 128 | Optional drive scope. |
| `role` | Enum | Yes | none | `recruiter`, `hiring_manager`, `interviewer`, `coordinator` | Interview-specific role. |
| `scopeType` | Enum | Yes | none | `tenant`, `company`, `drive`, `pipeline`, `round` | Scope category. |
| `scopeId` | String | No | none | 128 | Specific scoped entity. |
| `status` | Enum | Yes | `active` | `active`, `revoked`, `expired` | Assignment state. |
| `grantedBy` | String | Yes | actor user ID | 128 | Audit trail. |
| `expiresAt` | Datetime | No | none | n/a | Temporary access expiry. |

#### Indexes

| Name | Type | Fields | Why it is needed |
| --- | --- | --- | --- |
| `idx_role_user_scope` | Key | `tenantId`, `userId`, `status` | Resolve effective interview permissions. |
| `idx_role_company` | Key | `tenantId`, `companyId`, `role`, `status` | Manage company panel roles. |
| `idx_role_drive` | Key | `tenantId`, `driveId`, `role`, `status` | Drive-specific access. |

#### Permissions

- Read: backend API only.
- Create/update/delete: backend API only.
- Do not use `role:users` or `role:team`.
- Safe direct client access: none. Role resolution must happen in backend only.

### Collection: `interview_analytics_snapshots`

Purpose: rebuildable metrics for ATS-grade dashboards without live-scanning operational collections.

Used by analytics dashboards for funnel, round, interviewer, time-to-hire, no-show, cancellation, and feedback turnaround metrics.

#### Attributes

| Name | Appwrite type | Required | Default / initial value | Max length / values | Notes |
| --- | --- | --- | --- | --- | --- |
| `tenantId` | String | Yes | none | 128 | Tenant boundary. |
| `companyId` | String | No | none | 128 | Company slice. |
| `driveId` | String | No | none | 128 | Drive slice. |
| `snapshotType` | Enum | Yes | none | `daily`, `weekly`, `drive_summary`, `interviewer_summary`, `round_summary` | Snapshot category. |
| `metricDate` | String | Yes | none | 10 | `YYYY-MM-DD` partition date. |
| `periodStart` | Datetime | Yes | none | n/a | Inclusive period start. |
| `periodEnd` | Datetime | Yes | none | n/a | Exclusive period end. |
| `dimensionsJson` | String | Yes | none | 16000 | Dimension keys such as round type or interviewer ID. |
| `metricsJson` | String | Yes | none | 64000 | Aggregated counts, durations, rates, percentiles. |
| `generatedAt` | Datetime | Yes | none | n/a | Snapshot generation time. |
| `version` | Integer | Yes | backend writes schema version | n/a | Snapshot schema version. |

#### Indexes

| Name | Type | Fields | Why it is needed |
| --- | --- | --- | --- |
| `idx_analytics_drive_date` | Key | `tenantId`, `driveId`, `metricDate` | Drive analytics. |
| `idx_analytics_company_date` | Key | `tenantId`, `companyId`, `metricDate` | Company reporting. |
| `idx_analytics_type_date` | Key | `tenantId`, `snapshotType`, `metricDate` | Dashboard tiles. |

#### Permissions

- Read: backend API only.
- Create/update/delete: backend API only.
- Do not use `role:users` or `role:team`.
- Safe direct client access: none. Analytics exports must be role-gated and audited by backend.

### Conditional Collection: `idempotency_keys`

Purpose: durable idempotency storage for mutating interview endpoints when persistent Redis is not used.

The plan allows either a durable `idempotency_keys` collection or Redis with persistence enabled. Create this collection only if the backend will store idempotency records in Appwrite.

#### Attributes

| Name | Appwrite type | Required | Default / initial value | Max length / values | Notes |
| --- | --- | --- | --- | --- | --- |
| `tenantId` | String | Yes | none | 128 | Tenant boundary. |
| `actorUserId` | String | Yes | none | 128 | User making the request. |
| `method` | String | Yes | none | 16 | HTTP method. |
| `path` | String | Yes | none | 512 | API path. |
| `idempotencyKey` | String | Yes | none | 255 | Client/server generated key. |
| `requestHash` | String | Yes | none | 128 | Hash of request payload and target. |
| `state` | Enum | Yes | `processing` | `processing`, `completed`, `failed` | Final state. |
| `responseStatus` | Integer | No | none | n/a | Cached response status. |
| `responseBodyJson` | String | No | none | 64000 | Cached response body. |
| `targetEntityIdsJson` | String | No | none | 16000 | Persisted target IDs for recovery. |
| `createdAt` | Datetime | Yes | server time | n/a | Explicit create timestamp; Appwrite `$createdAt` also exists. |
| `expiresAt` | Datetime | Yes | based on operation retention | n/a | Cleanup cutoff. |
| `completedAt` | Datetime | No | none | n/a | Completion timestamp. |

#### Indexes

| Name | Type | Fields | Why it is needed |
| --- | --- | --- | --- |
| `uniq_idempotency_request` | Unique | `tenantId`, `actorUserId`, `method`, `path`, `idempotencyKey` | Prevents duplicate mutating requests. |
| `idx_idempotency_expiry` | Key | `tenantId`, `state`, `expiresAt` | Cleanup job and stuck request checks. |

#### Permissions

- Read: backend API only.
- Create/update/delete: backend API only.
- Do not use `role:users` or `role:team`.
- Safe direct client access: none.

---

## 4. Special Configurations

### Relationships Strategy

Use scalar IDs instead of Appwrite relationship attributes.

Reasons:

- Existing services already query scalar fields such as `tenantId`, `driveId`, `studentId`, `companyId`, and `applicationId`.
- Migration from the current single-interview model stays additive.
- Multi-portal access checks remain explicit in service code.
- Appwrite relationship permissions would not replace the custom student/company/TPO/interviewer projection rules.
- Group interviews need candidate-specific records linked through `groupId` and `groupMemberId`, while each candidate still owns independent round, feedback, and application outcome state.

Backend join pattern:

1. Load the parent operational document by indexed scalar ID.
2. Verify `tenantId` and role-specific scope.
3. Query child collections by indexed scalar fields.
4. Return a role-filtered projection.

Examples:

- Pipeline detail: query `interview_rounds` by `tenantId`, `pipelineId`, `sequence`, then query `interviews`, `interview_participants`, and `interview_feedback` only when detail is opened.
- Room join: resolve `interviews` by `roomId`, then load participant by `tenantId`, `interviewId`, and user/student identity.
- Group detail: query `interview_group_members` by `tenantId`, `groupId`, `status`, then load candidate-specific rounds/feedback only for authorized roles.

### JSON Fields Handling

JSON fields are strings. They are not queryable. Any field used for filtering, sorting, or uniqueness must be a first-class Appwrite attribute.

General rules:

- Validate every JSON string with Zod before writing.
- Store compact JSON without unnecessary whitespace.
- Keep dashboard summaries under `16000` characters.
- Keep scorecard/rating/error-report JSON under `64000` characters.
- If data exceeds the cap, store a downloadable report or artifact elsewhere and keep only a reference/summary in Appwrite.
- Never store raw media, invite tokens, private panel chat content, or unredacted device-sensitive data in JSON fields.

Expected structures:

`criteriaJson`

```json
[
  {
    "id": "technical_depth",
    "label": "Technical depth",
    "weight": 0.4,
    "scale": "1-5",
    "required": true
  }
]
```

`criteriaSnapshotJson`

```json
[
  {
    "id": "technical_depth",
    "label": "Technical depth",
    "weight": 0.4,
    "scale": "1-5",
    "required": true,
    "templateVersion": 3
  }
]
```

`ratingsJson`

```json
[
  {
    "criterionId": "technical_depth",
    "score": 82,
    "comment": "Clear approach and good tradeoff discussion."
  }
]
```

`liveRatingsDraftJson`

```json
{
  "ratings": [
    {
      "criterionId": "technical_depth",
      "score": 75,
      "comment": "Follow up on database indexing."
    }
  ],
  "clientVersion": 4,
  "savedAt": "2026-05-04T08:00:00.000Z"
}
```

`metadataJson`

```json
{
  "source": "bulk_upload",
  "importId": "import_123",
  "notes": "Small non-queryable metadata only"
}
```

`rescheduleHistoryJson`

```json
[
  {
    "previousScheduledAt": "2026-05-04T10:00:00.000Z",
    "previousDurationMinutes": 60,
    "previousTimezone": "Asia/Kolkata",
    "changedBy": "user_id",
    "changedAt": "2026-05-04T08:00:00.000Z",
    "reason": "Panel conflict"
  }
]
```

`roundSummaryJson`

```json
[
  {
    "roundId": "round_1",
    "sequence": 1,
    "name": "Technical Round 1",
    "status": "feedback_pending",
    "outcome": "pending",
    "scheduledAt": "2026-05-04T10:00:00.000Z"
  }
]
```

`participantSummaryJson`

```json
[
  {
    "participantId": "part_1",
    "displayName": "Asha Rao",
    "role": "interviewer",
    "attendanceStatus": "invited",
    "isEvaluator": true
  }
]
```

`candidateSummaryJson`

```json
[
  {
    "groupMemberId": "gm_1",
    "studentId": "student_1",
    "displayName": "Candidate One",
    "status": "confirmed",
    "feedbackStatus": "pending"
  }
]
```

`slotSummaryJson`

```json
{
  "timezone": "Asia/Kolkata",
  "generatedAt": "2026-05-04T08:00:00.000Z",
  "slotCount": 12,
  "assignedCount": 8,
  "conflicts": [
    {
      "applicationId": "app_1",
      "reason": "required_interviewer_blackout"
    }
  ]
}
```

`availabilityRulesJson`

```json
{
  "provider": "calendar_import",
  "externalCalendarIdHash": "hash_only",
  "rrule": "FREQ=WEEKLY;BYDAY=MO,TU,WE"
}
```

`payloadJson`

```json
{
  "participantId": "part_1",
  "roomRole": "publisher",
  "redacted": true
}
```

`dimensionsJson`

```json
{
  "roundType": "technical",
  "interviewerUserId": "user_1"
}
```

`metricsJson`

```json
{
  "roundScheduledCount": 20,
  "roundCompletedCount": 17,
  "feedbackPendingCount": 3,
  "medianFeedbackTurnaroundMinutes": 180
}
```

### Timezone Handling

- Store `scheduledAt`, `scheduledEndAt`, `actualStartedAt`, `actualEndedAt`, `eventAt`, and other datetime fields as UTC ISO datetimes.
- Store `timezone` separately as an IANA timezone string, for example `Asia/Kolkata`, `America/New_York`, or `Europe/London`.
- Default timezone is `Asia/Kolkata`.
- Never parse `datetime-local` values without an explicit timezone conversion helper.
- Notifications must display the stored timezone explicitly, for example `May 4, 2026, 3:00 PM IST`.
- Store `date` and `metricDate` as `YYYY-MM-DD` strings only when a date partition is required.

---

## 5. Indexing Strategy (Global)

Every dashboard filter must map to an Appwrite index. Do not enable UI filters before the matching index is built and available.

Critical indexes that must not be skipped:

| Index | Collection | Why it is critical |
| --- | --- | --- |
| `uniq_pipeline_application` | `interview_pipelines` | Enforces one pipeline per application. |
| `uniq_round_sequence` | `interview_rounds` | Prevents duplicate round order in a pipeline. |
| `uniq_active_round_schedule` | `interviews` | Prevents two active scheduled/ongoing sessions for one round. |
| `idx_interview_room` | `interviews` | Keeps `/interview/:roomId` lookup fast and preserves existing room behavior. |
| `idx_interview_student_time` | `interviews` | Powers student interview pages and conflict checks. |
| `idx_interview_company_time` | `interviews` | Powers company calendar views. |
| `idx_participant_interview` | `interview_participants` | Powers room roster and join authorization. |
| `idx_participant_user_time` | `interview_participants` | Powers interviewer schedule/conflict checks. |
| `uniq_feedback_evaluator_round` | `interview_feedback` | Prevents duplicate evaluator feedback per round. |
| `idx_feedback_evaluator_status` | `interview_feedback` | Powers feedback due work queue. |
| `idx_round_feedback_due` | `interview_rounds` | Powers feedback reminder jobs. |
| `uniq_group_member_round` | `interview_group_members` | Prevents duplicate candidate membership in a group. |
| `uniq_scheduling_batch_idempotency` | `interview_scheduling_batches` | Prevents duplicate bulk assignment runs. |

Dashboard query approach:

- Pipeline dashboard: query `interview_pipelines` by `tenantId`, `driveId`/`companyId`, `status`, then sort by `lastActivityAt` or `nextInterviewAt`.
- Student journey: query by `tenantId`, `studentId`; use denormalized `roundSummaryJson` for first page.
- Calendar: query `interviews` by `tenantId`, scope ID, and `scheduledAt`.
- Interviewer workbench: query `interview_participants` by `tenantId`, `userId`, `attendanceStatus`, then load interviews by IDs.
- Feedback due: query `interview_feedback` by `tenantId`, `evaluatorUserId`, `status`, and rounds by `feedbackDueAt`.
- Group session roster: query `interview_group_members` by `tenantId`, `groupId`, `status`.
- Analytics tiles: query `interview_analytics_snapshots` by indexed dimensions; do not live-scan operational collections for large dashboards.

---

## 6. Data Integrity Rules (IMPORTANT)

Appwrite indexes enforce only part of the integrity model. Backend services must enforce the rest before writes and during state transitions.

### One Pipeline Per Application

Appwrite enforcement:

- `interview_pipelines.uniq_pipeline_application`
- Unique fields: `tenantId`, `applicationId`

Backend enforcement:

- Before creating a pipeline, query by `tenantId` and `applicationId`.
- Reuse the existing pipeline if found.
- During legacy backfill, duplicate legacy interviews for one application must create one pipeline and sequential rounds ordered by `scheduledAt`.

### One Active Interview Per Round

Appwrite enforcement:

- `interviews.uniq_active_round_schedule`
- Unique field: `activeScheduleKey`

Backend enforcement:

- On scheduled/ongoing interviews, set `activeScheduleKey = "${tenantId}:${roundId}:active"`.
- On completed/cancelled/no-show interviews, set `activeScheduleKey = "inactive:${interviewId}"`.
- Re-read the round before scheduling/rescheduling.
- Block reschedule after `actualStartedAt` is set unless the user cancels and recreates.

### Unique Participant Per Interview

Appwrite enforcement:

- `interview_participants.uniq_participant_user_interview`
- Unique fields: `tenantId`, `interviewId`, `userId`

Backend enforcement:

- Authenticated users must not have two participant records in the same interview.
- Candidate participant must be created once for each candidate-specific interview.
- External email participants must be deduplicated by backend because the Appwrite unique index is user-ID based.
- Role updates should update the existing participant document, not create a second one.

### Unique Feedback Per Evaluator Per Round

Appwrite enforcement:

- `interview_feedback.uniq_feedback_evaluator_round`
- Unique fields: `tenantId`, `roundId`, `evaluatorUserId`

Backend enforcement:

- Create or update the evaluator draft instead of creating multiple drafts.
- On submit, re-read `submittedFeedbackCount` and feedback status before finalizing round state.
- External evaluators without `evaluatorUserId` must be deduplicated by `participantId` in backend.
- Submitted feedback is locked; reopening requires privileged backend action and audit/session log.

### Group Interview Candidate Isolation

Appwrite enforcement:

- `interview_group_members.uniq_group_member_round`

Backend enforcement:

- Each candidate in a group gets a candidate-specific `interviews` document.
- Feedback is always per `roundId` and per candidate, even if the room is shared.
- Candidate no-show and round outcome are per `groupMemberId`, not per group.
- Group completion must not automatically pass or reject every candidate.

### Optimistic Concurrency

Appwrite attributes:

- `version` on pipelines, rounds, interviews, feedback, groups, analytics snapshots, and scorecard templates.

Backend enforcement:

- Read current `version`.
- Apply update with `version + 1`.
- If a newer version is detected, re-read and retry once.
- Recalculate pipeline current-round fields only through `InterviewPipelineService`.

---

## 7. Migration Support

### Required Migration Order

1. Create all new collections except optional `idempotency_keys` if Redis is used.
2. Add attributes to the existing `interviews` collection as optional.
3. Create non-unique indexes on new collections.
4. Create non-unique indexes on `interviews`.
5. Run backfill dry run.
6. Resolve dry-run conflicts.
7. Run write backfill.
8. Populate `activeScheduleKey` for every existing interview.
9. Create `uniq_active_round_schedule`.
10. Verify legacy endpoints return the same counts.
11. Enable flags gradually.

### Existing `interviews` Collection Updates

Add these fields as nullable during migration:

- `pipelineId`
- `roundId`
- `roundSequence`
- `roundName`
- `timezone`
- `scheduledEndAt`
- `actualStartedAt`
- `actualEndedAt`
- `rescheduleCount`
- `rescheduleHistoryJson`
- `cancelReason`
- `cancelledBy`
- `cancelledAt`
- `isLegacy`
- `activeScheduleKey`
- `groupId`
- `groupMemberId`
- `sessionMode`
- `interviewType`
- `hostUserId`
- `participantSummaryJson`
- `feedbackStatus`
- `recordingConsentStatus`
- `recordingAssetId`
- `version`

### Nullable During Migration vs Required Later

| Field | Migration setting | Required later for new upgraded interviews | Backfill value |
| --- | --- | --- | --- |
| `pipelineId` | Optional | Yes | Generated/reused pipeline ID. |
| `roundId` | Optional | Yes | Generated round ID. |
| `roundSequence` | Optional | Backend should write | `1` or sequence by `scheduledAt` for duplicate legacy interviews. |
| `roundName` | Optional | Backend should write | `Interview` for legacy one-round migration. |
| `timezone` | Optional | Backend should write | `Asia/Kolkata` unless source has another timezone. |
| `scheduledEndAt` | Optional | Backend should write for new scheduled records | `scheduledAt + durationMinutes`. |
| `actualStartedAt` | Optional | No | Null unless known. |
| `actualEndedAt` | Optional | No | Null unless known. |
| `rescheduleCount` | Optional | Yes | `0` if no history. |
| `rescheduleHistoryJson` | Optional | No | Null or `[]` as compact JSON. |
| `cancelReason` | Optional | No | Null unless cancelled reason exists. |
| `cancelledBy` | Optional | No | Null unless known. |
| `cancelledAt` | Optional | No | Null unless known. |
| `isLegacy` | Optional | Yes | `true` for backfilled records; `false` for new records. |
| `activeScheduleKey` | Optional until populated | Yes for active schedule enforcement | Active key for scheduled/ongoing, inactive key otherwise. |
| `groupId` | Optional | No | Null unless group interview. |
| `groupMemberId` | Optional | No | Null unless group interview. |
| `sessionMode` | Optional | Backend should write | `single_candidate` for legacy. |
| `interviewType` | Optional | Backend should write | Existing value or `external`/`careernest`. |
| `hostUserId` | Optional | No | Null unless known. |
| `participantSummaryJson` | Optional | No | Small roster summary if available. |
| `feedbackStatus` | Optional | Backend should write | `not_required`, `pending`, `submitted`, or derived value. |
| `recordingConsentStatus` | Optional | Backend should write when recording flag is used | `not_requested`. |
| `recordingAssetId` | Optional | No | Null. |
| `version` | Optional | Yes | `1`. |

### Legacy Backfill Behavior

For each existing `interviews` document:

1. Resolve `applicationId`, `driveId`, `studentId`, `tenantId`, and `companyId`.
2. Create or reuse `interview_pipelines` for `(tenantId, applicationId)`.
3. Create `interview_rounds`:
   - `sequence = 1` for normal legacy record.
   - If duplicate legacy interviews exist for one application, create sequential rounds ordered by `scheduledAt`.
   - `name = "Interview"`.
   - `type = "general"`.
   - `status` mapped from interview status.
   - `outcome = "pending"` unless legacy result maps to pass/fail.
   - `source` on pipeline is `legacy_interview`.
4. Update the interview:
   - `pipelineId = pipeline.$id`
   - `roundId = round.$id`
   - `roundSequence = sequence`
   - `roundName = "Interview"`
   - `timezone = "Asia/Kolkata"` unless reliable source exists
   - `rescheduleCount = 0`
   - `isLegacy = true`
   - `version = 1`
   - `activeScheduleKey` based on current status
5. Create candidate participant:
   - `role = "candidate"`
   - `studentId = interview.studentId`
   - `attendanceStatus = "invited"`
   - `roomPermission = "publisher"`
   - `isEvaluator = false`
   - `feedbackRequired = false`
6. Create interviewer participant when `interviewerName` or `interviewerEmail` exists:
   - `role = "interviewer"`
   - `externalEmail = interview.interviewerEmail`
   - `displayName = interview.interviewerName`
   - `isEvaluator = true`
   - `feedbackRequired` according to feature flag/policy
7. Convert legacy `feedback` and `result` into one `interview_feedback` document if either exists.
8. Create `interview_session_logs` event:
   - `eventType = "legacy_interview_backfilled"`
   - `eventAt = now`
   - `receivedAt = now`
   - `source = "system_job"`

### Dry Run Requirements

Support:

```text
POST /api/v1/interviews/backfill?dryRun=true
```

or:

```bash
npm run interviews:backfill -- --dryRun
```

Dry run must not create or update Appwrite documents. It must still read all required collections, check indexes, map statuses, detect conflicts, and produce the counts/conflicts described in `interview_system_plan.md`.

Blocking migration conflicts:

- Missing application.
- Missing company.
- Duplicate round sequence that cannot be resolved.
- Invalid status mapping.
- Permission scope mismatch.

Do not run the write migration in CI against production. CI may run dry run against staging after schema/index migration.

---

## 8. Performance Considerations

- Use cursor pagination for large Appwrite lists.
- Avoid offset pagination for large operational collections.
- Pipeline dashboards should sort by `lastActivityAt` or `nextInterviewAt`.
- Calendars should sort by `scheduledAt`.
- Feedback due queues should sort by `feedbackDueAt`.
- Student journey pages should use `studentId`, `nextInterviewAt`, and application recency.
- Query detail collections only when opening a pipeline or group.
- Keep `roundSummaryJson`, `participantSummaryJson`, and `candidateSummaryJson` small enough for first-page dashboards.
- Do not filter or sort inside JSON strings.
- Batch session events before writing `interview_session_logs`.
- Retain high-volume telemetry such as heartbeats for only 30-90 days.
- Store critical lifecycle logs indefinitely with the interview record.
- For large scheduling runs, persist run state in `interview_scheduling_batches` and process jobs with bounded concurrency.
- Do not store media blobs or large reports in Appwrite documents; store references only.
- Build all required indexes before enabling UI filters or background jobs that depend on them.

---

## 9. Common Mistakes to Avoid

- Missing `uniq_pipeline_application`, which allows multiple pipelines for one application.
- Missing `uniq_active_round_schedule`, which allows two active sessions for one round.
- Creating `uniq_active_round_schedule` before all existing interviews have safe `activeScheduleKey` values.
- Using Appwrite relationships instead of scalar ID fields.
- Allowing browser clients to read or write interview collections directly.
- Adding `role:users` or broad `role:team` collection permissions.
- Making migration fields required before legacy interviews are backfilled.
- Forgetting to add `version` fields and backend concurrency checks.
- Storing scorecard criteria only in templates and not snapshotting to `interview_rounds`.
- Updating `scorecardSnapshotJson` after scheduling without explicit user action.
- Treating `interview_groups` as the source of candidate outcome. Outcomes must remain per round/group member.
- Storing raw recording media, invite tokens, panel private chat, or private feedback text in session logs.
- Expecting Appwrite to query inside `criteriaJson`, `ratingsJson`, `metadataJson`, or summary JSON fields.
- Using `datetime-local` values without timezone conversion.
- Storing local time in `scheduledAt` instead of UTC ISO datetime.
- Forgetting `timezone` on rounds/interviews, which breaks notifications.
- Creating indexes before attributes are fully available.
- Enabling dashboard filters before the matching compound indexes are built.
- Not deduplicating external email participants in backend.
- Not deduplicating external evaluator feedback by participant when `evaluatorUserId` is absent.
- Letting students receive `internal`, `company`, or `tpo_shared` feedback visibility.
- Forgetting that group interviews require candidate-specific `interviews`, `interview_rounds`, and `interview_feedback` records.
- Keeping high-volume heartbeat logs forever.
- Storing large `errorReportJson` directly instead of capping it and moving large reports to a downloadable artifact.
