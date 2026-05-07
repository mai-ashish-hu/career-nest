# CareerNest Interview System - API Documentation

## Overview

The Interview System in CareerNest is built around a **pipeline-based model** where each application has one interview pipeline containing multiple ordered rounds. This document covers all API endpoints, workflows, and usage examples.

## Quick Start

### 1. Setup Appwrite Collections

```bash
# First, dry-run to verify schema
npm run interviews:setup-schema --dryRun

# Then create actual collections
npm run interviews:setup-schema
```

### 2. Enable Feature Flags

Set these environment variables to enable the new pipeline features:

```bash
# Core pipeline features
INTERVIEW_PIPELINE_ENABLED=true
INTERVIEW_PIPELINE_WRITE_ENABLED=true
INTERVIEW_LEGACY_ADAPTER_ENABLED=true

# Scheduling and availability
INTERVIEW_AVAILABILITY_ENABLED=true
INTERVIEW_AUTO_SCHEDULER_ENABLED=true

# Additional features
INTERVIEW_LIVE_SCORING_ENABLED=true
INTERVIEW_GROUP_INTERVIEWS_ENABLED=true
INTERVIEW_ANALYTICS_ENABLED=true
```

### 3. Backfill Existing Interviews (Optional)

```bash
# Dry-run: see what would be created
npm run interviews:backfill -- --tenant=<tenantId> --dryRun

# Execute: actually create pipeline/round/participant documents
npm run interviews:backfill -- --tenant=<tenantId>
```

---

## Data Model

### Collections

| Collection | Purpose | Key Fields |
|---|---|---|
| `interview_pipelines` | Candidate-specific interview process | `status`, `decision`, `currentRoundId`, `nextInterviewAt` |
| `interview_rounds` | Ordered rounds within a pipeline | `sequence`, `status`, `outcome`, `scheduledAt` |
| `interviews` | Scheduled sessions (legacy) | `roomId`, `scheduledAt`, `status`, `pipelineId` (new) |
| `interview_participants` | People involved in rounds/interviews | `role`, `isEvaluator`, `attendanceStatus` |
| `interview_feedback` | Structured evaluations from evaluators | `status`, `recommendation`, `ratingsJson` |
| `interview_session_logs` | Event audit trail | `eventType`, `payloadJson` |
| `interview_scorecard_templates` | Reusable evaluation criteria | `name`, `roundType`, `criteriaJson` |
| `interview_availability` | Interviewer availability/blackout | `dayOfWeek`, `startTime`, `endTime` |
| `interview_groups` | Shared sessions for group interviews | `type`, `memberSummaryJson` |
| `interview_analytics_snapshots` | Periodic metrics | `snapshotType`, `metricsJson` |

### Status Enums

#### Pipeline Status
- `draft` - Created but no active round
- `active` - Has scheduled/active/pending rounds
- `completed` - Final decision recorded
- `cancelled` - Stopped before completion
- `archived` - Hidden after retention

#### Round Status
- `planned` - Exists but can't be scheduled yet
- `ready_to_schedule` - Previous round passed or is first
- `scheduled` - Interview session created
- `active` - Session in progress
- `feedback_pending` - Session ended, waiting for feedback
- `completed` - Outcome finalized
- `skipped` - Intentionally skipped
- `cancelled` - Stopped
- `no_show` - Candidate/interviewer absent

#### Feedback Status
- `draft` - In progress
- `submitted` - Finalized
- `reopened` - Reopened for edits
- `overridden` - Manually adjusted
- `void` - Invalidated

---

## API Endpoints

### Interview Pipelines

#### List Pipelines
```http
GET /api/v1/interview-pipelines?driveId=<id>&status=active
Authorization: Bearer <token>
```

**Response:**
```json
{
  "data": [
    {
      "$id": "pipeline_123",
      "tenantId": "college_1",
      "applicationId": "app_456",
      "driveId": "drive_789",
      "studentId": "student_1",
      "companyId": "company_1",
      "status": "active",
      "decision": "pending",
      "currentRoundId": "round_1",
      "currentRoundSequence": 1,
      "nextInterviewAt": "2026-05-15T10:00:00Z",
      "lastActivityAt": "2026-05-07T15:30:00Z"
    }
  ],
  "total": 45,
  "page": 1,
  "limit": 20
}
```

#### Get Pipeline Details
```http
GET /api/v1/interview-pipelines/<pipelineId>
Authorization: Bearer <token>
```

#### Create Pipeline
```http
POST /api/v1/interview-pipelines
Authorization: Bearer <token>
Content-Type: application/json

{
  "applicationId": "app_456",
  "source": "manual"  // manual | bulk_schedule | legacy_interview
}
```

#### Activate Pipeline
```http
POST /api/v1/interview-pipelines/<pipelineId>/activate
Authorization: Bearer <token>
```

#### Get Pipeline Timeline
```http
GET /api/v1/interview-pipelines/<pipelineId>/timeline
Authorization: Bearer <token>
```

**Response:** Array of rounds with their feedback summaries

#### Finalize Decision
```http
POST /api/v1/interview-pipelines/<pipelineId>/decision
Authorization: Bearer <token>
Content-Type: application/json

{
  "decision": "selected",  // selected | rejected | hold | withdrawn
  "reason": "Strong technical and communication skills"
}
```

---

### Interview Rounds

#### List Rounds
```http
GET /api/v1/interview-rounds?pipelineId=<pipelineId>&status=scheduled
Authorization: Bearer <token>
```

#### Get Round Details
```http
GET /api/v1/interview-rounds/<roundId>
Authorization: Bearer <token>
```

#### Create Round
```http
POST /api/v1/interview-rounds/pipelines/<pipelineId>/rounds
Authorization: Bearer <token>
Content-Type: application/json

{
  "sequence": 2,
  "name": "Technical Round 1",
  "type": "technical",  // screening | technical | coding | managerial | hr | group_discussion
  "requiredFeedbackCount": 2,
  "autoAdvance": true
}
```

#### Schedule Round
```http
POST /api/v1/interview-rounds/<roundId>/schedule
Authorization: Bearer <token>
Content-Type: application/json

{
  "scheduledAt": "2026-05-15T10:00:00Z",
  "durationMinutes": 60,
  "format": "video_call",  // video_call | in_person | phone
  "timezone": "Asia/Kolkata",
  "scorecardTemplateId": "template_1",
  "participants": [
    {
      "userId": "user_123",
      "displayName": "John Doe",
      "role": "interviewer",  // interviewer | observer | coordinator
      "isEvaluator": true,
      "feedbackRequired": true
    }
  ]
}
```

#### Reschedule Round
```http
POST /api/v1/interview-rounds/<roundId>/reschedule
Authorization: Bearer <token>
Content-Type: application/json

{
  "newScheduledAt": "2026-05-16T14:00:00Z",
  "reason": "Candidate requested postponement"
}
```

#### Complete Round
```http
POST /api/v1/interview-rounds/<roundId>/complete
Authorization: Bearer <token>
Content-Type: application/json

{
  "outcome": "pass"  // pass | fail | hold | no_show | skipped
}
```

#### Mark as No-Show
```http
POST /api/v1/interview-rounds/<roundId>/no-show
Authorization: Bearer <token>
```

#### Advance to Next Round
```http
POST /api/v1/interview-rounds/<roundId>/advance
Authorization: Bearer <token>
```

---

### Interview Feedback

#### List Feedback for Round
```http
GET /api/v1/interview-feedback/rounds/<roundId>/feedback
Authorization: Bearer <token>
```

#### Create/Update Feedback Draft
```http
POST /api/v1/interview-feedback/rounds/<roundId>/feedback
Authorization: Bearer <token>
Content-Type: application/json

{
  "criteriaSnapshotJson": "[...]",
  "ratingsJson": {
    "criteria_1": { "score": 4, "comment": "Good communication" }
  },
  "recommendation": "yes",  // strong_yes | yes | mixed | no | strong_no
  "roundOutcomeVote": "pass"  // pass | fail | hold | no_show
}
```

#### Submit Feedback
```http
POST /api/v1/interview-feedback/<feedbackId>/submit
Authorization: Bearer <token>
Content-Type: application/json

{
  "summary": "Candidate demonstrated strong technical skills...",
  "strengths": "Problem-solving, communication",
  "concerns": "Limited experience with React"
}
```

#### Reopen Feedback
```http
POST /api/v1/interview-feedback/<feedbackId>/reopen
Authorization: Bearer <token>
Content-Type: application/json

{
  "reason": "Need to clarify assessment after discussion"
}
```

#### Get Feedback Due
```http
GET /api/v1/interview-feedback/due?daysOverdue=2
Authorization: Bearer <token>
```

---

### Interview Participants

#### List Participants
```http
GET /api/v1/interview-participants/interviews/<interviewId>/participants
Authorization: Bearer <token>
```

#### Add Participant
```http
POST /api/v1/interview-participants/interviews/<interviewId>/participants
Authorization: Bearer <token>
Content-Type: application/json

{
  "userId": "user_123",
  "displayName": "John Doe",
  "role": "interviewer",
  "isEvaluator": true,
  "feedbackRequired": true,
  "isRequired": true
}
```

#### Update Participant
```http
PATCH /api/v1/interview-participants/<participantId>
Authorization: Bearer <token>
Content-Type: application/json

{
  "attendanceStatus": "accepted"  // accepted | declined | no_show
}
```

#### Remove Participant
```http
DELETE /api/v1/interview-participants/<participantId>
Authorization: Bearer <token>
```

---

### Interview Groups (Group Discussions)

#### Create Group Interview
```http
POST /api/v1/interview-groups
Authorization: Bearer <token>
Content-Type: application/json

{
  "driveId": "drive_1",
  "name": "Group Discussion Round 1",
  "type": "group_discussion",  // group_discussion | assessment_center
  "scheduledAt": "2026-05-20T10:00:00Z",
  "members": [
    { "applicationId": "app_1", "roundId": "round_1" },
    { "applicationId": "app_2", "roundId": "round_1" }
  ]
}
```

#### List Group Interviews
```http
GET /api/v1/interview-groups?driveId=<driveId>&status=scheduled
Authorization: Bearer <token>
```

#### Add Member to Group
```http
POST /api/v1/interview-groups/<groupId>/members
Authorization: Bearer <token>
Content-Type: application/json

{
  "applicationId": "app_3",
  "roundId": "round_1"
}
```

#### Remove Member from Group
```http
DELETE /api/v1/interview-groups/<groupId>/members/<memberId>
Authorization: Bearer <token>
```

#### Complete Group Interview
```http
POST /api/v1/interview-groups/<groupId>/complete
Authorization: Bearer <token>
```

---

### Interview Availability

#### Add Interviewer Availability
```http
POST /api/v1/interview-availability
Authorization: Bearer <token>
Content-Type: application/json

{
  "userId": "user_123",
  "availabilityType": "recurring_slots",  // recurring_slots | blackout_window
  "dayOfWeek": 2,  // 0=Sunday to 6=Saturday
  "startTime": "10:00",
  "endTime": "12:00",
  "timezone": "Asia/Kolkata"
}
```

#### List Availability
```http
GET /api/v1/interview-availability?userId=<userId>&isActive=true
Authorization: Bearer <token>
```

#### Disable Availability
```http
DELETE /api/v1/interview-availability/<availabilityId>
Authorization: Bearer <token>
```

---

### Interview Scheduling

#### Generate Available Slots
```http
POST /api/v1/interview-scheduling/slots
Authorization: Bearer <token>
Content-Type: application/json

{
  "roundId": "round_1",
  "evaluatorIds": ["user_1", "user_2"],
  "candidateTimezone": "Asia/Kolkata",
  "durationMinutes": 60,
  "daysAhead": 14,
  "excludeWeekends": true
}
```

**Response:**
```json
{
  "slots": [
    {
      "startAt": "2026-05-15T10:00:00Z",
      "endAt": "2026-05-15T11:00:00Z",
      "evaluatorConfidence": 0.95,
      "timezone": "Asia/Kolkata"
    }
  ]
}
```

#### Assign Slot
```http
POST /api/v1/interview-scheduling/assign
Authorization: Bearer <token>
Content-Type: application/json

{
  "batchId": "batch_1",
  "assignments": [
    {
      "roundId": "round_1",
      "slotIndex": 0,
      "evaluatorIds": ["user_1"]
    }
  ]
}
```

---

### Interviewer Workbench

#### Get My Interviews
```http
GET /api/v1/interviewer/interviews?status=upcoming
Authorization: Bearer <token>
```

#### Get Interview Prep
```http
GET /api/v1/interviewer/interviews/<interviewId>/prep
Authorization: Bearer <token>
```

#### Save Live Scoring Draft
```http
PATCH /api/v1/interview-feedback/<feedbackId>/live-score
Authorization: Bearer <token>
Content-Type: application/json

{
  "liveRatingsDraftJson": {
    "criteria_1": { "score": 4 }
  }
}
```

#### Get Feedback Due
```http
GET /api/v1/interviewer/feedback-due?overdue=true
Authorization: Bearer <token>
```

---

### Interview Analytics

#### Get Funnel Data
```http
GET /api/v1/interview-analytics/funnel?companyId=<companyId>&days=30
Authorization: Bearer <token>
```

#### Get Round Summary
```http
GET /api/v1/interview-analytics/rounds?driveId=<driveId>
Authorization: Bearer <token>
```

#### Get Interviewer Performance
```http
GET /api/v1/interview-analytics/interviewers?companyId=<companyId>
Authorization: Bearer <token>
```

#### Get Time-to-Hire Metrics
```http
GET /api/v1/interview-analytics/time-to-hire?driveId=<driveId>&weeks=13
Authorization: Bearer <token>
```

---

### Legacy Interview Compatibility

#### Create Interview (Legacy)
```http
POST /api/v1/interviews
Authorization: Bearer <token>
Content-Type: application/json

{
  "applicationId": "app_1",
  "scheduledAt": "2026-05-15T10:00:00Z",
  "durationMinutes": 60,
  "format": "video_call",
  "interviewerName": "John Doe",
  "interviewerEmail": "john@company.com"
}
```

#### Get Interview Details
```http
GET /api/v1/interviews/<interviewId>
Authorization: Bearer <token>
```

#### Update Interview
```http
PATCH /api/v1/interviews/<interviewId>
Authorization: Bearer <token>
Content-Type: application/json

{
  "scheduledAt": "2026-05-16T14:00:00Z",
  "notes": "Rescheduled per candidate request"
}
```

#### Get Room Details
```http
GET /api/v1/interviews/room/<roomId>
Authorization: Bearer <token>
```

#### Join Video Session
```http
POST /api/v1/interviews/<interviewId>/join
Authorization: Bearer <token>
```

---

## Workflows

### Workflow 1: Basic Single-Round Interview

```
1. Create Pipeline
   POST /api/v1/interview-pipelines
   
2. Create Round
   POST /api/v1/interview-rounds/pipelines/<pipelineId>/rounds
   
3. Schedule Round
   POST /api/v1/interview-rounds/<roundId>/schedule
   
4. Participants Join
   POST /api/v1/interviews/<interviewId>/join
   
5. Submit Feedback
   POST /api/v1/interview-feedback/rounds/<roundId>/feedback
   POST /api/v1/interview-feedback/<feedbackId>/submit
   
6. Complete Round
   POST /api/v1/interview-rounds/<roundId>/complete
   
7. Finalize Decision
   POST /api/v1/interview-pipelines/<pipelineId>/decision
```

### Workflow 2: Multi-Round Pipeline

```
1. Create Pipeline
2. Create Round 1 (Screening)
3. Schedule Round 1
4. Collect Feedback
5. Complete Round 1 → pass/fail
6. IF pass:
   - Create Round 2 (Technical)
   - Auto-advance to ready_to_schedule
   - Schedule Round 2
   - Collect Feedback
   - Complete Round 2
7. Finalize Decision
```

### Workflow 3: Group Discussion

```
1. Create Group Interview
   POST /api/v1/interview-groups
   
2. Add Members
   POST /api/v1/interview-groups/<groupId>/members
   
3. Schedule Group
   POST /api/v1/interview-rounds/<roundId>/schedule
   
4. All Candidates Join
   POST /api/v1/interviews/<interviewId>/join
   
5. Each Evaluator Submits Feedback
   POST /api/v1/interview-feedback/<feedbackId>/submit
   
6. Complete Group
   POST /api/v1/interview-groups/<groupId>/complete
```

### Workflow 4: Legacy Interview Backfill

```bash
# 1. Dry-run to see what would happen
npm run interviews:backfill -- --tenant=college_1 --dryRun

# 2. Check for conflicts
# Review output for: conflicts, validationErrors

# 3. Execute backfill
npm run interviews:backfill -- --tenant=college_1

# Result:
# - Pipelines created for each application
# - Rounds created with status based on interview status
# - Participants created from interviewers
# - Feedback migrated to new format
# - Session logs created for audit trail
```

---

## Error Handling

### Common Errors

| Code | Message | Solution |
|------|---------|----------|
| 409 | Conflict: Pipeline already exists | Check if application already has pipeline |
| 400 | Invalid status transition | Verify current state before transition |
| 403 | Forbidden: Not authorized | Check role permissions |
| 404 | Resource not found | Verify ID and tenant context |

### Error Response Format

```json
{
  "code": "INVALID_STATE_TRANSITION",
  "message": "Cannot schedule a round in 'completed' status",
  "context": {
    "currentStatus": "completed",
    "attemptedAction": "schedule"
  }
}
```

---

## Feature Flags

Enable/disable features via environment variables:

```bash
# Core pipeline
INTERVIEW_PIPELINE_ENABLED=true
INTERVIEW_PIPELINE_WRITE_ENABLED=true

# Advanced features
INTERVIEW_LIVE_SCORING_ENABLED=true
INTERVIEW_GROUP_INTERVIEWS_ENABLED=true
INTERVIEW_AVAILABILITY_ENABLED=true
INTERVIEW_AUTO_SCHEDULER_ENABLED=true
INTERVIEW_ANALYTICS_ENABLED=true

# Behavior control
INTERVIEW_ROUND_AUTO_ADVANCE_ENABLED=true
INTERVIEW_SLA_ENFORCEMENT_ENABLED=true
INTERVIEW_FEEDBACK_LOCKING_ENABLED=true
```

---

## Best Practices

1. **Always use Dry-Run First**: Before backfilling or bulk operations, use `--dryRun` to verify
2. **Set Timezone**: Always specify timezone for scheduled times
3. **Require Feedback**: Set `feedbackRequired=true` for evaluators to ensure accountability
4. **Track Activity**: Monitor `lastActivityAt` for SLA tracking
5. **Use Idempotency**: Include `idempotencyKey` for resilient operations
6. **Archive Old Pipelines**: Move completed pipelines to `archived` status for performance

---

## Troubleshooting

### Collections Not Found

Ensure schema is setup:
```bash
npm run interviews:setup-schema
```

### Feature Not Working

Check that feature flag is enabled:
```bash
echo $INTERVIEW_ANALYTICS_ENABLED
```

### Backfill Failed Partway

Dry-run again to see remaining work:
```bash
npm run interviews:backfill -- --tenant=<id> --dryRun
```

### Performance Issues

Check these indexes exist:
- `idx_interview_drive_status`
- `idx_interview_company_status`
- `idx_round_feedback_due`

---

## Support

For issues or questions:
1. Check this documentation first
2. Review error messages and logs
3. Check environment variables
4. Verify Appwrite connectivity
5. Contact development team

