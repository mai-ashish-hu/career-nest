# Interview System Report

## 1. System Overview

CareerNest currently implements interviews as a single scheduled interview record attached directly to one job application.

The system is spread across:

- Company portal applicant management:
  - `apps/web-company/app/routes/_app.applicants.tsx`
  - `apps/web-company/app/routes/_app.interviews.tsx`
- Student interview listing:
  - `apps/web-student/app/routes/_app.interviews.tsx`
- Interview room UIs:
  - Company/recruiter room: `apps/web-company/app/routes/interview.$roomId.tsx`
  - Student room: `apps/web-student/app/routes/interview.$roomId.tsx`
  - College/TPO room variant: `apps/web-college/app/routes/interview.$roomId.tsx`
- Backend interview APIs:
  - Routes: `apps/server/src/routes/interview.routes.ts`
  - Controller: `apps/server/src/controllers/interview.controller.ts`
  - Service: `apps/server/src/services/interview.service.ts`
  - Validation: `apps/server/src/validators/interview.schema.ts`
- Realtime room signaling:
  - `apps/server/src/routes/interview-signal.routes.ts`
  - `apps/server/src/services/interview-signal.service.ts`
- Session window logic:
  - `apps/server/src/utils/interview-session.ts`

The current implementation uses:

- Appwrite as the database layer.
- `interviews` collection for interview records.
- Agora RTC for video/audio/screen-share media.
- Ably for realtime room events such as chat, code updates, console output, screen-share state, tab-switch alerts, and time-extension notifications.
- BullMQ/in-memory queue for application stage email notifications, not for interview scheduling itself.

Important current model:

- There is no explicit interview round entity.
- There is no interview plan/pipeline entity.
- The application stage `interview_scheduled` represents the interview phase as a whole.
- The backend prevents more than one active scheduled interview for the same application.

## 2. Interview Section Breakdown

### Company Portal Navigation

The company portal has an `Interviews` navigation item that points to `/interviews`.

The interview list page loads up to 100 interviews through:

- `api.interviews.list(token, 'limit=100')`
- Backend endpoint: `GET /api/v1/interviews`

For each interview, the page fetches its related drive using `api.drives.getById(token, driveId)` and enriches the display with the drive title.

### Company Interviews Page

File: `apps/web-company/app/routes/_app.interviews.tsx`

The page splits interviews into:

- `upcoming`: `status === 'scheduled'` and `scheduledAt` is in the future.
- `past`: any interview that is not scheduled or whose scheduled time is already past.

Displayed fields:

- Drive title.
- Interview status.
- Scheduled date/time in IST.
- Duration.
- Format.
- Interviewer name.
- Join button for scheduled CareerNest rooms.
- Result badge if `result` exists and is not `pending`.

Available actions:

- Join a scheduled video interview when `status === 'scheduled'` and `roomId` exists.

Not present on this page:

- Create interview action.
- Reschedule form.
- Cancel action.
- Feedback/result submission UI.
- Round-level grouping.

### Applicant Management Page

File: `apps/web-company/app/routes/_app.applicants.tsx`

This is where companies can select candidates and schedule interviews.

The page loads company drives and applications:

- If `driveId` is selected, it loads applications for that drive.
- If no drive is selected, it loads applications for all company drives and flattens them.

Filters and UI controls:

- Drive filter.
- Stage filter tabs:
  - `applied`
  - `under_review`
  - `shortlisted`
  - `interview_scheduled`
  - `selected`
  - `rejected`
- Search by student name, email, or student ID.
- Summary cards for total, shortlisted, selected, rejected.

Candidate cards show:

- Student name.
- Email.
- Applied date.
- Academic year.
- CGPA.
- Department.
- Current stage badge.
- Stage transition dropdown.
- Application details modal.

### Candidate Selection

Candidate selection is represented by application stage transitions, not by a separate interview candidate list.

The company page defines this stage flow:

- `applied -> under_review | rejected`
- `under_review -> shortlisted | rejected`
- `shortlisted -> interview_scheduled | rejected`
- `interview_scheduled -> selected | rejected`
- `selected` and `rejected` are final in the UI.

When the company chooses `interview_scheduled` from the stage dropdown, the UI opens the interview scheduling modal instead of directly changing the stage.

Backend stage validation is also enforced in `applicationService.updateStage()` through `scoringService.validateStageTransition()`.

### Interview Scheduling Modal

File: `apps/web-company/app/routes/_app.applicants.tsx`

The modal appears when a shortlisted applicant is moved to `interview_scheduled`.

Fields:

- Candidate display block:
  - Student name.
  - Student email.
- Interview type:
  - `careernest`: built-in CareerNest platform room.
  - `external`: Google Meet / Zoom / other link.
- Date and time:
  - `datetime-local` input.
  - Label says IST.
  - Minimum defaults to the current IST datetime.
- Duration:
  - 30 minutes.
  - 45 minutes.
  - 60 minutes.
  - 90 minutes.
- External meeting link:
  - Required only for external mode.
- Interviewer name.
- Interviewer email.
- Notes for candidate.

Scheduling behavior:

- The client parses the local datetime as IST using `+05:30`.
- The client sends ISO UTC to the backend.
- CareerNest mode sends `interviewType: 'careernest'`.
- External mode sends:
  - `interviewType: 'external'`
  - `format: 'video_call'`
  - `meetingLink: externalLink`

Backend creation endpoint:

- `POST /api/v1/interviews`
- Shared wrapper: `api.interviews.create(token, payload)`

### Status Tracking in UI

Interview status values:

- `scheduled`
- `ongoing`
- `completed`
- `cancelled`

Application stage values:

- `applied`
- `under_review`
- `shortlisted`
- `interview_scheduled`
- `selected`
- `rejected`

Current UI mostly tracks progress through application stages. The company interview list separately shows interview record status, but there is no rich status workflow UI for missed, no-show, rescheduled, feedback pending, or round-specific states.

### Single-Round Design Effects

The company scheduling flow assumes:

- One application moves from `shortlisted` to `interview_scheduled`.
- One scheduled interview document is created for that application.
- Final decision after interview is represented by moving application from `interview_scheduled` to `selected` or `rejected`.

Because interview state is directly tied to application stage, there is no room in the current UI model for “Round 1 completed, Round 2 pending, Round 3 scheduled” as distinct states.

## 3. Interview Workflow

### End-to-End Lifecycle

Current intended lifecycle:

1. Student applies to a drive.
2. Application starts at `applied`.
3. Company/TPO reviews and moves the application through stages.
4. Application reaches `shortlisted`.
5. Company/TPO chooses `interview_scheduled`.
6. Scheduling modal creates an interview record.
7. Backend creates the interview and updates the application stage to `interview_scheduled`.
8. Candidate and interviewer join the room or external link at the scheduled time.
9. Interviewer ends the CareerNest room or the room naturally expires.
10. Application can move from `interview_scheduled` to `selected` or `rejected`.
11. Optional interview `result` and `feedback` fields exist in the backend update schema, but no complete company UI flow was found for entering them.

### Creation Data Flow

Company UI:

- User selects a candidate stage transition to `interview_scheduled`.
- UI opens `InterviewSchedulerModal`.
- Form submits to the Remix action in `_app.applicants.tsx`.
- Action builds payload and calls `api.interviews.create()`.

Backend:

- `POST /interviews` validates `createInterviewSchema`.
- `interviewController.create()` calls `interviewService.create()`.
- Service loads the application using `applicationService.getById()`.
- For company users, service verifies drive/company ownership using `driveService.getById()`.
- Service allows scheduling only if the application stage is:
  - `shortlisted`
  - `interview_scheduled`
- Service rejects duplicate scheduled interviews for the same application.
- Service resolves company ID from the drive relationship.
- Service creates an interview document.
- Service attempts to update the application stage to `interview_scheduled`.

### Interview Record Creation

For CareerNest built-in interviews:

- `interviewType` becomes `careernest`.
- `format` is forced to `video_call`.
- A `roomId` is generated as `room_${ID.unique()}`.
- `meetingLink` is set to `/interview/${roomId}`.

For external interviews:

- `interviewType` remains `external`.
- `format` is accepted from the payload, defaulting to `video_call`.
- If `format === 'video_call'`, the backend still creates a `roomId` because the service checks `resolvedFormat === 'video_call'`.
- The service then sets `meetingLink` to the generated CareerNest link for any `video_call`, even for external mode.

Assumption/observation:

- The UI attempts to send an external meeting link, but the backend currently treats all `video_call` formats as needing a generated room and overwrites `meetingLink` with `/interview/${roomId}`. This appears to be current behavior from the service code.

### State Transitions

Application stage transitions:

- `applied -> under_review`
- `under_review -> shortlisted`
- `shortlisted -> interview_scheduled`
- `interview_scheduled -> selected`
- `interview_scheduled -> rejected`

Interview record status transitions:

- Created as `scheduled`.
- Can be updated manually through `PATCH /interviews/:id` to:
  - `scheduled`
  - `ongoing`
  - `completed`
  - `cancelled`
- Can be cancelled through `DELETE /interviews/:id`, which sets:
  - `status: 'cancelled'`
  - `endedAt: now`
- Can be completed by the recruiter room End action, which currently calls `PATCH /interviews/:id` with `{ status: 'completed' }`.
- Can be completed by `POST /interviews/:id/end`, which sets:
  - `status: 'completed'`
  - `endedAt: now`
- Can be auto-completed in list/room-details paths if it is more than 3 hours past scheduled end.

Important detail:

- The join flow does not update status to `ongoing`.
- `ongoing` exists in backend validation and UI badges, but no clear automatic transition to `ongoing` was found.

### Automation vs Manual Steps

Automated:

- Interview document creation updates the application stage to `interview_scheduled`.
- Application stage changes queue stage-update email notifications.
- Listing interviews auto-completes expired `scheduled` or `ongoing` interviews after a 3-hour post-end buffer.
- Room details also auto-complete expired interviews after the same buffer.
- CareerNest rooms open only during the allowed session window.

Manual:

- Candidate shortlisting.
- Scheduling date/time/duration.
- Interviewer metadata entry.
- External link entry in UI.
- Ending the interview room.
- Final movement to `selected` or `rejected`.
- Feedback/result updates, if used through API.

Placeholder/inactive:

- `interviewReminderJob.ts` exists but contains only a placeholder interval. No active reminder implementation is present in this branch.

### Edge Cases

Missed interview:

- There is no explicit `missed` or `no_show` status.
- If nobody joins and the interview remains `scheduled`, it is eventually auto-completed after scheduled end time plus 3 hours.

No-show:

- No participant attendance record is stored.
- Agora/Ably presence is not persisted to the interview document.
- No candidate/interviewer join timestamps were found.

Reschedule:

- Backend supports `scheduledAt` and `durationMinutes` updates via `PATCH /interviews/:id`.
- No company portal reschedule UI was found in the analyzed company interview pages.

Cancellation:

- Backend supports cancellation through `DELETE /interviews/:id`.
- No company portal cancel button was found in the analyzed interview list page.

Duplicate scheduling:

- Backend rejects a new interview if the same application already has a `scheduled` interview.
- Completed/cancelled interviews do not block creation according to the duplicate check.

Expired room:

- Room access is denied when the session window has ended.
- Interview document may later be marked `completed` by list or room-details auto-completion logic.

## 4. Interview Room System

### Room Creation

Rooms are created when an interview document is created with `format: 'video_call'`.

Backend logic:

- Generates `roomId = room_${ID.unique()}`.
- Stores `roomId` on the interview document.
- Stores `meetingLink = /interview/${roomId}`.
- Uses `roomId` as the Agora channel name.
- Uses `interview:${roomId}` as the Ably channel name.

No separate room table/collection was found. The room is derived from the interview document.

### Room Discovery

Room routes load room details through:

- `GET /api/v1/interviews/room/:roomId`
- Shared wrapper: `api.interviews.getRoomDetails(token, roomId)`

The backend:

- Looks up the interview by `tenantId` and `roomId`.
- Verifies role-based access.
- Rejects cancelled/completed rooms.
- Computes session window.
- Returns room metadata including:
  - `roomId`
  - `interviewId`
  - `applicationId`
  - `driveId`
  - `studentId`
  - `scheduledAt`
  - `durationMinutes`
  - `format`
  - `status`
  - `sessionStatus`
  - `sessionWindow`
  - `notes`
  - `interviewerName`

### Session Window

File: `apps/server/src/utils/interview-session.ts`

Backend session logic:

- Room activation starts 10 minutes before `scheduledAt`.
- Room end is `scheduledAt + durationMinutes`.
- Grace period ends 10 minutes after room end.
- Backend `canJoin` is true from activation time through grace period end.
- Backend status is:
  - `waiting_for_start`
  - `active`
  - `ended`

Frontend room logic:

- Company and student room components additionally derive a visual `grace_period` state in the UI.
- Student UI shows guard screens for:
  - Room not found.
  - Waiting for start.
  - Session ended.

### Join Flow

Frontend room startup:

1. Loader fetches room details.
2. Client checks session status.
3. Client calls `POST /api/v1/interviews/:id/join`.
4. Backend validates access and session window.
5. Backend returns:
   - Interview document.
   - Agora app ID.
   - Agora token.
   - Agora channel name.
   - Session status/window.
6. Client connects to Ably for signaling.
7. Client joins Agora RTC channel.
8. Client creates local microphone/camera tracks and publishes them if available.

### Authentication and Authorization

All interview APIs run behind:

- `authMiddleware`
- `tenantMiddleware`
- `requireTenantMatch`

Room details authorization:

- Student can access only if `interview.studentId === userId`.
- Company can access only if `interview.companyId === user.companyId`.
- TPO/TPO assistant can access tenant interviews.

Join authorization:

- Student can join only their own interview.
- Company can join only their own company interview.
- TPO/TPO assistant can join tenant interviews.
- Cancelled interviews are rejected.
- Non-video interviews are rejected by video join endpoint.
- Rooms outside the session window are rejected.

Ably authorization:

- `GET /interview-signal/rooms/:roomId/ably-token` validates the same room access rules.
- It returns an Ably token request scoped only to `interview:${roomId}`.
- Capability includes publish, subscribe, and presence.
- Token TTL is 2 hours.

Agora authorization:

- Backend generates an Agora RTC token when `AGORA_APP_ID` and `AGORA_APP_CERTIFICATE` are configured.
- Token role is publisher.
- Token expiration is 2 hours.
- UID is built with `0`, allowing Agora auto-assigned UID usage.

### Roles in the Room

Recruiter/company room:

- Main remote user is labeled candidate.
- Local user is labeled recruiter/you.
- Can view candidate code in a read-only IDE panel.
- Can view candidate console output and stdin.
- Can receive tab-switch alerts.
- Can extend interview by 30/45/60 minutes.
- Can leave.
- Can end the interview.

Student room:

- Main remote user is labeled participant.
- Has editable code IDE.
- Can run code.
- Sends code updates to interviewer.
- Sends console output to interviewer.
- Detects tab switches and sends alerts.
- Can leave but does not end the interview for everyone.

TPO/college room:

- A separate route exists with similar room mechanics.
- It joins as interviewer and has video/chat controls.
- The analyzed code suggests it is less code-interview focused than the company recruiter room.

### Room Features

Media:

- Audio.
- Video.
- Camera on/off.
- Microphone mute/unmute.
- Screen sharing.
- Remote screen-share display.

Messaging/signaling:

- In-room chat.
- Unread chat count.
- Join/leave signals in student room.
- Screen-share started/stopped signals.
- Interview time extension signal.
- Candidate tab-switch signal.
- Code update signal.
- Code output signal.

Coding:

- Student has a live code editor implemented with a textarea and line numbers.
- Supported languages include JavaScript, TypeScript, Java, C, C++, C#, Kotlin, Go, Rust, Swift, PHP, Ruby, Dart, and Python.
- JavaScript executes in a browser Worker with network APIs blocked.
- Other languages call backend `POST /interviews/execute-code`.
- Backend code execution uses local child processes and temporary directories.
- Recruiter sees candidate code read-only.
- Recruiter sees candidate stdin and console output.

Not found:

- Recording.
- Persisted chat transcript.
- Persisted code snapshot.
- Persisted attendance.
- Persisted tab-switch count.
- Persisted screen-share events.
- Whiteboard.
- File sharing.

### Session End Handling

Recruiter can end an interview from the room.

Current recruiter room behavior:

- End button opens confirmation.
- Confirm calls `api.interviews.update(token, interviewId, { status: 'completed' })`.
- Then leaves the room.

Backend also has a dedicated endpoint:

- `POST /interviews/:id/end`
- Marks `status: 'completed'`.
- Stores `endedAt`.

Observation:

- The company room currently uses the generic patch endpoint instead of the dedicated end endpoint, so `endedAt` may not be set by that path.

Leaving:

- Leaving closes media tracks, leaves Agora, unsubscribes Ably, and shows a local “left interview” screen.
- Leaving does not by itself complete the interview.

Timeout:

- Frontend blocks joining after grace period.
- Backend blocks joining after grace period.
- List/room-details paths auto-complete interviews after scheduled end plus 3 hours.

### Connection Back to Interview Records

Data connected back to the interview record:

- Status can be set to `completed`.
- Duration can be extended and persisted.
- Feedback/result can be updated through API schema.

Data not connected back to the interview record:

- Chat messages.
- Code content.
- Console output.
- Join/leave activity.
- Tab-switch activity.
- Screen-share activity.
- Actual start time.
- Actual participant count.

## 5. Backend & Data Model

### Interview API Surface

Routes from `apps/server/src/routes/interview.routes.ts`:

- `POST /interviews`
  - Creates/schedules an interview.
  - Requires TPO/TPO assistant/company.
  - Audit action: `INTERVIEW_SCHEDULE`.
- `GET /interviews`
  - Lists interviews.
  - Allows authenticated users.
  - Supports query filters:
    - `driveId`
    - `status`
    - `upcoming=true`
  - Controller also restricts students to their own interviews and company users to their company interviews.
- `GET /interviews/:id`
  - Gets one interview.
- `PATCH /interviews/:id`
  - Updates schedule/details/status/feedback/result.
  - Requires TPO/TPO assistant/company.
  - Audit action: `INTERVIEW_UPDATE`.
- `DELETE /interviews/:id`
  - Cancels interview.
  - Requires TPO/TPO assistant/company.
  - Audit action: `INTERVIEW_CANCEL`.
- `GET /interviews/room/:roomId`
  - Gets room details by room ID.
- `POST /interviews/:id/start`
  - Compatibility endpoint delegating to join as interviewer.
  - Audit action: `INTERVIEW_VIDEO_START`.
- `POST /interviews/:id/join`
  - Returns Agora join details for a valid participant.
- `POST /interviews/:id/end`
  - Ends video interview.
  - Audit action: `INTERVIEW_VIDEO_END`.
- `POST /interviews/:id/extend`
  - Extends duration by 30/45/60 minutes.
  - Audit action: `INTERVIEW_VIDEO_EXTEND`.
- `POST /interviews/execute-code`
  - Runs code through backend executor.
  - Requires TPO/company by route middleware, although the controller comment says any authenticated user.

### Interview Validation

Create schema:

- `applicationId`: required.
- `scheduledAt`: ISO datetime with offset.
- `durationMinutes`: integer 15 to 480, default 60.
- `interviewType`: `careernest | external`, default `external`.
- `format`: `video_call | in_person | phone`, default `video_call`.
- `meetingLink`: URL or empty string.
- `interviewerName`: max 255.
- `interviewerEmail`: email or empty string.
- `notes`: max 2000.

Update schema:

- `scheduledAt`
- `durationMinutes`
- `format`
- `meetingLink`
- `interviewerName`
- `interviewerEmail`
- `notes`
- `status`: `scheduled | ongoing | completed | cancelled`
- `feedback`: max 3000.
- `result`: `pending | pass | fail`

Extend schema:

- `addedMinutes`: exactly 30, 45, or 60.

### Interview Collection Fields

The Appwrite collection definition was not found in repository files. The fields below are inferred from backend service code and shared TypeScript types.

Core fields:

- `$id`
- `tenantId`
- `applicationId`
- `driveId`
- `studentId`
- `companyId`
- `scheduledAt`
- `durationMinutes`
- `format`
- `interviewType`
- `roomId`
- `meetingLink`
- `status`
- `notes`
- `interviewerName`
- `interviewerEmail`
- `feedback`
- `result`
- `endedAt`
- `$createdAt`
- `$updatedAt`

Current status/result model:

- Status is interview session lifecycle oriented.
- Result is pass/fail oriented.
- Application final result is primarily tracked by application stage `selected` or `rejected`.

### Related Application Model

Applications are stored separately in `COLLECTION_APPLICATIONS`.

Relevant fields:

- `tenantId`
- `driveId`
- `studentId`
- `stage`
- `appliedAt`
- candidate form snapshot fields such as phone, city, degree, branch, academic year, graduation year, CGPA, backlogs, skills, cover letter, resume.

Interview creation depends on application fields:

- `applicationId`
- `driveId`
- `studentId`
- `stage`

The interview service also derives `companyId` from the related drive’s `companies` relationship.

### Event, Queue, and Notification Logic

Application stage email:

- `applicationService.updateStage()` queues `send-stage-update-email`.
- Queue implementation uses BullMQ when Redis is available, with an in-memory fallback.
- This covers stage changes such as shortlisted/interview scheduled/selected/rejected.

Interview reminders:

- `interviewReminderJob.ts` exists but is a placeholder.
- It starts a 15-minute interval with no active reminder logic.

Audit logs:

- Interview schedule/update/cancel/start/end/extend routes use `auditLog()`.

Realtime events:

- Ably events are not stored in the database.
- Backend publishes a time-extension event when duration is extended.
- Client publishes most room events directly to Ably after receiving scoped token access.

Cascade delete:

- `cascadeDeleteJob.ts` deletes interviews by drive when a drive is deleted.

## 6. Key Limitations

### Multi-Round Constraints

The current system is difficult to extend to multi-round interviews because:

- Interview is modeled as a single document directly attached to an application.
- No `round` entity exists.
- No round sequence/order field exists.
- No round-specific interviewer assignment exists.
- No round-specific candidate result exists beyond the generic interview `result`.
- No distinction exists between application-level status and per-round interview status.
- Application stage has only one interview state: `interview_scheduled`.
- Backend duplicate check prevents more than one `scheduled` interview for the same application.
- Company UI assumes the next step after `interview_scheduled` is final selection or rejection.

### Tight Coupling

Current tight coupling points:

- Scheduling an interview also mutates the application stage.
- Candidate selection is represented by application stage, not by interview membership.
- Room identity is stored directly on the interview document.
- Agora channel, Ably channel, and public room URL are all derived from the same `roomId`.
- Company interview list depends on drive enrichment via extra client-side API calls.
- Result display depends on interview `result`, while placement outcome depends on application stage.
- Session lifecycle is partially represented in the database and partially derived from scheduled time.

### Missing Abstractions

Not present in the current model:

- Interview round.
- Interview panel.
- Interview plan/stage template.
- Multiple interviewers per round.
- Interview attendance/session log.
- Interview feedback form schema.
- Scorecard/evaluation criteria.
- Candidate no-show/interviewer no-show status.
- Reschedule history.
- Room session record.
- Persisted realtime artifacts.
- Notification/reminder schedule entity.

### UI/UX Bottlenecks

Current company portal bottlenecks:

- Interviews cannot be created from the `/interviews` page.
- Scheduling is hidden behind the applicant stage dropdown.
- The interview list has join/result display only, with no visible edit/cancel/reschedule/feedback actions.
- There is no timeline of interview events.
- There is no representation of multiple rounds.
- There is no bulk scheduling.
- There is no slot availability or interviewer calendar logic.
- There is no no-show or missed-interview handling UI.
- There is no clear feedback/result workflow in the company UI.

### Interview Room Constraints

Current room constraints:

- Room events are transient; chat/code/output/tab-switches are not persisted.
- The room join flow does not mark interviews as `ongoing`.
- The recruiter end flow uses generic status update instead of the dedicated end endpoint.
- The dedicated `start` endpoint is compatibility-only and delegates to join.
- Recording is not implemented.
- Attendance is not stored.
- Ably token TTL and Agora token TTL are both 2 hours, while interviews can be up to 480 minutes by validation.
- Session extension updates duration and broadcasts an event, but does not create an extension history.

### Assumptions and Unclear Areas

- The Appwrite `interviews` collection schema is inferred from TypeScript/service usage because no collection schema file was found.
- The production Appwrite indexes are unknown. Queries assume fields such as `tenantId`, `applicationId`, `status`, `driveId`, `studentId`, `companyId`, `scheduledAt`, and `roomId` are queryable.
- Email contents and delivery behavior are outside this report except for the stage-update queue hook.
- External interview behavior appears inconsistent: UI collects an external link, but backend room generation for `video_call` can override `meetingLink`.
