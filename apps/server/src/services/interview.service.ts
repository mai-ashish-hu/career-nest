import { databases } from '../config/appwrite';
import { env } from '../config/env';
import { ID, Query } from 'node-appwrite';
import { RtcTokenBuilder, RtcRole } from 'agora-access-token';
import { spawn } from 'child_process';
import { mkdtemp, writeFile, rm } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';
import { NotFoundError, ForbiddenError, ConflictError, AppError, ServiceUnavailableError } from '../utils/errors';
import { applicationService } from './application.service';
import { driveService } from './drive.service';
import { publishInterviewSignal } from './interview-signal.service';
import { getInterviewSessionWindow, type InterviewSessionWindow } from '../utils/interview-session';

// ─── Agora helpers ────────────────────────────────────────────────────────────

function isAgoraConfigured(): boolean {
    return !!(env.AGORA_APP_ID && env.AGORA_APP_CERTIFICATE);
}

/**
 * Generate an Agora RTC token for an interview participant.
 * Returns null when Agora is not configured (dev environments).
 * UID 0 means Agora auto-assigns; any client UID is permitted by this token.
 */
function generateAgoraToken(channelName: string): string | null {
    if (!isAgoraConfigured()) return null;
    const expireTime = Math.floor(Date.now() / 1000) + 7200; // 2 hours
    return RtcTokenBuilder.buildTokenWithUid(
        env.AGORA_APP_ID,
        env.AGORA_APP_CERTIFICATE,
        channelName,
        0,
        RtcRole.PUBLISHER,
        expireTime,
    );
}

// ─── Service ──────────────────────────────────────────────────────────────────

export class InterviewService {
    private readonly databaseId = env.APPWRITE_DATABASE_ID;
    private readonly collectionId = env.COLLECTION_INTERVIEWS;

    // ─── Internal helper ─────────────────────────────────────────────────────

    private async getInterview(interviewId: string, tenantId: string): Promise<Record<string, unknown>> {
        try {
            const doc = await databases.getDocument(
                this.databaseId,
                this.collectionId,
                interviewId,
            ) as Record<string, unknown>;
            if (doc.tenantId !== tenantId) throw new NotFoundError('Interview');
            return doc;
        } catch (err) {
            if (err instanceof NotFoundError) throw err;
            throw new NotFoundError('Interview');
        }
    }

    private getSessionWindow(interview: Record<string, unknown>): InterviewSessionWindow {
        return getInterviewSessionWindow({
            scheduledAt: interview.scheduledAt,
            durationMinutes: interview.durationMinutes,
        });
    }

    // ─── CRUD (unchanged contracts) ──────────────────────────────────────────

    async create(tenantId: string, data: {
        applicationId: string;
        scheduledAt: string;
        durationMinutes?: number;
        interviewType?: 'careernest' | 'external';
        format?: 'video_call' | 'in_person' | 'phone';
        meetingLink?: string;
        interviewerName?: string;
        interviewerEmail?: string;
        notes?: string;
    }, requesterId: string, requesterRole: string, companyId?: string) {
        // Fetch the application to get studentId, driveId, companyId
        const application = await applicationService.getById(data.applicationId, tenantId);

        // Companies can only schedule interviews for their own drives
        if (requesterRole === 'company') {
            await driveService.getById(application.driveId as string, tenantId, companyId ?? requesterId);
        }

        // Application must be in interview_scheduled stage or shortlisted
        const validStages = ['shortlisted', 'interview_scheduled'];
        if (!validStages.includes(application.stage as string)) {
            throw new ConflictError(
                `Cannot schedule interview for application in stage: ${application.stage}. Application must be shortlisted first.`
            );
        }

        // Check for duplicate interview
        const existing = await databases.listDocuments(this.databaseId, this.collectionId, [
            Query.equal('tenantId', tenantId),
            Query.equal('applicationId', data.applicationId),
            Query.equal('status', 'scheduled'),
            Query.limit(1),
        ]);

        if (existing.total > 0) {
            throw new ConflictError('An interview is already scheduled for this application');
        }

        // Get the drive for driveCompanyId
        let driveCompanyId = '';
        try {
            const drive = await driveService.getById(application.driveId as string, tenantId);
            const companyRef = (drive as any).companies;
            driveCompanyId = Array.isArray(companyRef)
                ? (companyRef[0]?.$id || companyRef[0] || '')
                : (companyRef?.$id || companyRef || '');
        } catch {
            // Ignore — drive might not be accessible
        }

        // CareerNest built-in interview always uses video_call + auto-generated room
        const interviewType = data.interviewType ?? 'external';
        const resolvedFormat: 'video_call' | 'in_person' | 'phone' =
            interviewType === 'careernest' ? 'video_call' : (data.format ?? 'video_call');

        const interviewDocId = ID.unique();
        const needsRoom = resolvedFormat === 'video_call';
        const roomId = needsRoom ? `room_${ID.unique()}` : undefined;

        const interviewData: Record<string, unknown> = {
            tenantId,
            applicationId: data.applicationId,
            driveId: application.driveId,
            studentId: application.studentId,
            companyId: driveCompanyId,
            scheduledAt: data.scheduledAt,
            durationMinutes: data.durationMinutes ?? 60,
            format: resolvedFormat,
            interviewType,
            status: 'scheduled',
            notes: data.notes || '',
            interviewerName: data.interviewerName || '',
            ...(data.interviewerEmail ? { interviewerEmail: data.interviewerEmail } : {}),
        };

        if (needsRoom) {
            interviewData.roomId = roomId;
            interviewData.meetingLink = `/interview/${roomId}`;
        } else {
            interviewData.meetingLink = data.meetingLink || '';
        }

        const interview = await databases.createDocument(
            this.databaseId,
            this.collectionId,
            interviewDocId,
            interviewData,
        );

        // Update application stage to interview_scheduled if not already
        if (application.stage !== 'interview_scheduled') {
            try {
                await applicationService.updateStage(
                    data.applicationId,
                    tenantId,
                    'interview_scheduled',
                    requesterRole === 'company' ? requesterId : undefined
                );
            } catch {
                // Ignore stage update failure — interview was still created
            }
        }

        return interview;
    }

    async list(tenantId: string, page: number, limit: number, filters: {
        driveId?: string;
        studentId?: string;
        companyId?: string;
        status?: string;
        upcomingOnly?: boolean;
    } = {}) {
        const queries = [
            Query.equal('tenantId', tenantId),
            Query.limit(limit),
            Query.offset((page - 1) * limit),
            Query.orderAsc('scheduledAt'),
        ];

        if (filters.driveId) queries.push(Query.equal('driveId', filters.driveId));
        if (filters.studentId) queries.push(Query.equal('studentId', filters.studentId));
        if (filters.companyId) queries.push(Query.equal('companyId', filters.companyId));
        if (filters.status) queries.push(Query.equal('status', filters.status));
        if (filters.upcomingOnly) {
            queries.push(Query.greaterThanEqual('scheduledAt', new Date().toISOString()));
        }

        const result = await databases.listDocuments(this.databaseId, this.collectionId, queries);

        // Auto-complete interviews that are past their expiry window
        // (3 hours after scheduled end time) and still marked as scheduled/ongoing
        const AUTO_EXPIRE_MS = 3 * 60 * 60 * 1000; // 3 hours after scheduled end
        const now = Date.now();
        const autoCompletePromises: Promise<void>[] = [];

        for (const doc of result.documents) {
            if (doc.status !== 'scheduled' && doc.status !== 'ongoing') continue;

            const scheduledAt = new Date(doc.scheduledAt as string).getTime();
            if (Number.isNaN(scheduledAt)) continue;

            const durationMs = (Number(doc.durationMinutes) || 60) * 60 * 1000;
            const expiryTime = scheduledAt + durationMs + AUTO_EXPIRE_MS;

            if (now > expiryTime) {
                // Mark as completed in DB (fire-and-forget, update local doc immediately)
                doc.status = 'completed';
                autoCompletePromises.push(
                    databases.updateDocument(
                        this.databaseId,
                        this.collectionId,
                        doc.$id,
                        { status: 'completed', endedAt: new Date(expiryTime).toISOString() },
                    ).then(() => {}).catch(() => {}),
                );
            }
        }

        // Don't block the response — let DB updates happen in the background
        if (autoCompletePromises.length > 0) {
            Promise.all(autoCompletePromises).catch(() => {});
        }

        return {
            interviews: result.documents,
            total: result.total,
        };
    }

    async getById(interviewId: string, tenantId?: string, requesterRole?: string, companyId?: string) {
        try {
            const interview = await databases.getDocument(
                this.databaseId,
                this.collectionId,
                interviewId,
            );

            if (tenantId && interview.tenantId !== tenantId) {
                throw new NotFoundError('Interview');
            }

            // Company users can only access interviews for their own company
            if (requesterRole === 'company' && companyId && interview.companyId !== companyId) {
                throw new NotFoundError('Interview');
            }

            return interview;
        } catch (err) {
            if (err instanceof NotFoundError) throw err;
            throw new NotFoundError('Interview');
        }
    }

    async update(interviewId: string, tenantId: string, data: Partial<{
        scheduledAt: string;
        durationMinutes: number;
        format: string;
        meetingLink: string;
        interviewerName: string;
        interviewerEmail: string;
        notes: string;
        status: string;
        feedback: string;
        result: string;
    }>, requesterId: string, requesterRole: string, companyId?: string) {
        const interview = await this.getById(interviewId, tenantId);

        // Companies can only update interviews for their own drives
        if (requesterRole === 'company') {
            await driveService.getById(interview.driveId as string, tenantId, companyId ?? requesterId);
        }

        const updateData: Record<string, unknown> = {};
        if (data.scheduledAt !== undefined) updateData.scheduledAt = data.scheduledAt;
        if (data.durationMinutes !== undefined) updateData.durationMinutes = data.durationMinutes;
        if (data.format !== undefined) updateData.format = data.format;
        if (data.meetingLink !== undefined) updateData.meetingLink = data.meetingLink;
        if (data.interviewerName !== undefined) updateData.interviewerName = data.interviewerName;
        if (data.interviewerEmail) updateData.interviewerEmail = data.interviewerEmail;
        if (data.notes !== undefined) updateData.notes = data.notes;
        if (data.status !== undefined) updateData.status = data.status;
        if (data.feedback !== undefined) updateData.feedback = data.feedback;
        if (data.result !== undefined) updateData.result = data.result;

        const updated = await databases.updateDocument(
            this.databaseId,
            this.collectionId,
            interviewId,
            updateData,
        );

        return updated;
    }

    async cancel(interviewId: string, tenantId: string, requesterId: string, requesterRole: string, companyId?: string) {
        const interview = await this.getById(interviewId, tenantId);

        if (requesterRole === 'company') {
            await driveService.getById(interview.driveId as string, tenantId, companyId ?? requesterId);
        }

        if (interview.status === 'completed' || interview.status === 'cancelled') {
            throw new ConflictError(`Cannot cancel interview in status: ${interview.status}`);
        }

        const updated = await databases.updateDocument(
            this.databaseId,
            this.collectionId,
            interviewId,
            { status: 'cancelled', endedAt: new Date().toISOString() },
        );

        return updated;
    }

    /** Get room details for joining a video interview (validates access) */
    async getRoomDetails(roomId: string, tenantId: string, userId: string, userRole: string, companyId?: string) {
        const interviews = await databases.listDocuments(this.databaseId, this.collectionId, [
            Query.equal('tenantId', tenantId),
            Query.equal('roomId', roomId),
            Query.limit(1),
        ]);

        if (interviews.total === 0) {
            throw new NotFoundError('Interview room');
        }

        const interview = interviews.documents[0];

        // Verify access:
        // - Student can only join their own interview
        // - Company can only join interviews for their own company
        // - TPO/TPO_ASSISTANT can join any interview in their tenant
        if (userRole === 'student' && interview.studentId !== userId) {
            throw new ForbiddenError('You are not a participant in this interview');
        }

        if (userRole === 'company' && companyId && interview.companyId !== companyId) {
            throw new ForbiddenError('You are not authorized to access this interview');
        }

        if (interview.status === 'cancelled') {
            throw new ConflictError('This interview has been cancelled');
        }

        // Auto-complete if 3 hours past the scheduled end time
        const AUTO_EXPIRE_MS = 3 * 60 * 60 * 1000;
        const scheduledAt = new Date(interview.scheduledAt as string).getTime();
        const durationMs = (Number(interview.durationMinutes) || 60) * 60 * 1000;
        if (
            (interview.status === 'scheduled' || interview.status === 'ongoing') &&
            Date.now() > scheduledAt + durationMs + AUTO_EXPIRE_MS
        ) {
            // Update DB in the background
            databases.updateDocument(this.databaseId, this.collectionId, interview.$id, {
                status: 'completed',
                endedAt: new Date(scheduledAt + durationMs + AUTO_EXPIRE_MS).toISOString(),
            }).catch(() => {});
            interview.status = 'completed';
        }

        if (interview.status === 'completed') {
            throw new ConflictError('This interview has already ended');
        }

        const sessionWindow = this.getSessionWindow(interview as Record<string, unknown>);

        return {
            roomId,
            interviewId: interview.$id,
            applicationId: interview.applicationId,
            driveId: interview.driveId,
            studentId: interview.studentId,
            scheduledAt: interview.scheduledAt,
            durationMinutes: interview.durationMinutes,
            format: interview.format,
            status: interview.status,
            sessionStatus: sessionWindow.status,
            sessionWindow,
            notes: interview.notes,
            interviewerName: interview.interviewerName,
        };
    }

    // ─── Video session lifecycle ──────────────────────────────────────────────

    /**
     * Compatibility endpoint for legacy clients.
     * Delegates to joinVideoSession with interviewer role.
     * Roles allowed: TPO, TPO_ASSISTANT, company.
     */
    async startVideoSession(interviewId: string, tenantId: string, userId: string, userName: string, companyId?: string): Promise<{
        interview: Record<string, unknown>;
        agoraToken: string | null;
        agoraAppId: string;
        channelName: string;
        sessionStatus: string;
        sessionWindow: InterviewSessionWindow;
    }> {
        return this.joinVideoSession(interviewId, tenantId, userId, userName, 'company', companyId);
    }

    /**
     * Join an active video interview session.
     * Returns Agora RTC credentials — all participants are publishers.
     * Students can only join their own interview.
     */
    async joinVideoSession(interviewId: string, tenantId: string, userId: string, userName: string, userRole: string, companyId?: string): Promise<{
        interview: Record<string, unknown>;
        agoraToken: string | null;
        agoraAppId: string;
        channelName: string;
        sessionStatus: string;
        sessionWindow: InterviewSessionWindow;
    }> {
        const interview = await this.getInterview(interviewId, tenantId);

        if ((interview.format as string) !== 'video_call') {
            throw new AppError(400, 'INVALID_OPERATION', 'This is not a video call interview');
        }

        if ((interview.status as string) === 'cancelled') {
            throw new ConflictError('This interview has been cancelled');
        }

        const sessionWindow = this.getSessionWindow(interview);
        if (sessionWindow.status === 'waiting_for_start') {
            throw new ConflictError('Interview will start soon');
        }
        if (sessionWindow.status === 'ended') {
            throw new ConflictError('This interview session has ended.');
        }

        // Students can only join their own interview
        if (userRole === 'student' && interview.studentId !== userId) {
            throw new ForbiddenError('You are not a participant in this interview');
        }

        // Company users can only join their own company's interviews
        if (userRole === 'company' && companyId && interview.companyId !== companyId) {
            throw new ForbiddenError('You are not authorized to access this interview');
        }

        // Use roomId as Agora channel name (unique per interview)
        const channelName = (interview.roomId as string) || interviewId;
        const agoraToken = generateAgoraToken(channelName);

        return {
            interview,
            agoraToken,
            agoraAppId: env.AGORA_APP_ID,
            channelName,
            sessionStatus: sessionWindow.status,
            sessionWindow,
        };
    }

    async extendVideoSession(interviewId: string, tenantId: string, addedMinutes: 30 | 45 | 60, userId: string, userName: string, requesterRole?: string, companyId?: string): Promise<{
        interview: Record<string, unknown>;
        sessionStatus: string;
        sessionWindow: InterviewSessionWindow;
    }> {
        const interview = await this.getInterview(interviewId, tenantId);

        if ((interview.format as string) !== 'video_call') {
            throw new AppError(400, 'INVALID_OPERATION', 'This is not a video call interview');
        }

        if ((interview.status as string) === 'cancelled') {
            throw new ConflictError('This interview has been cancelled');
        }

        // Company users can only extend their own company's interviews
        if (requesterRole === 'company' && companyId && interview.companyId !== companyId) {
            throw new ForbiddenError('You are not authorized to modify this interview');
        }

        const currentWindow = this.getSessionWindow(interview);
        if (currentWindow.status === 'waiting_for_start') {
            throw new ConflictError('Interview will start soon');
        }
        if (currentWindow.status === 'ended') {
            throw new ConflictError('This interview session has ended.');
        }

        const currentDuration = Number(interview.durationMinutes || 60);
        const nextDuration = Math.max(1, currentDuration) + addedMinutes;

        const updated = await databases.updateDocument(
            this.databaseId,
            this.collectionId,
            interviewId,
            {
                durationMinutes: nextDuration,
            },
        );

        const sessionWindow = this.getSessionWindow(updated as Record<string, unknown>);

        const roomId = String(updated.roomId || interview.roomId || '');
        if (roomId) {
            await publishInterviewSignal({
                roomId,
                senderId: userId,
                senderName: userName || 'Interviewer',
                type: 'interview_time_extended',
                payload: {
                    addedMinutes,
                    newEndTime: sessionWindow.endTime,
                },
            });
        }

        return {
            interview: updated as Record<string, unknown>,
            sessionStatus: sessionWindow.status,
            sessionWindow,
        };
    }

    /**
     * End a video interview session.
     * Transitions status: ongoing → completed.
     * Roles allowed: TPO, TPO_ASSISTANT, company.
     */
    async endVideoSession(interviewId: string, tenantId: string, requesterRole?: string, companyId?: string): Promise<Record<string, unknown>> {
        const interview = await this.getInterview(interviewId, tenantId);

        if ((interview.format as string) !== 'video_call') {
            throw new AppError(400, 'INVALID_OPERATION', 'Cannot end a video session for a non-video interview');
        }

        if ((interview.status as string) === 'cancelled') {
            throw new ConflictError('This interview has been cancelled');
        }

        // Company users can only end their own company's interviews
        if (requesterRole === 'company' && companyId && interview.companyId !== companyId) {
            throw new ForbiddenError('You are not authorized to modify this interview');
        }

        const sessionWindow = this.getSessionWindow(interview);
        if (!sessionWindow.canJoin) {
            throw new ConflictError('This interview session has ended.');
        }

        const updated = await databases.updateDocument(
            this.databaseId,
            this.collectionId,
            interviewId,
            {
                status: 'completed',
                endedAt: new Date().toISOString(),
            },
        );

        return updated as Record<string, unknown>;
    }
}

export const interviewService = new InterviewService();

// ─── Code execution (server-side executor) ───────────────────────────────────

const EXECUTION_TIMEOUT_MS = 15_000;
const MAX_EXECUTION_OUTPUT_BYTES = 128 * 1024;

interface ExecutionResult {
    stdout: string;
    stderr: string;
    exitCode: number;
}

interface LanguageConfig {
    sourceFile: string;
    compile?: (sourcePath: string) => { command: string; args: string[] };
    run: (sourcePath: string) => { command: string; args: string[] };
}

const LANGUAGE_CONFIG: Record<string, LanguageConfig> = {
    javascript: {
        sourceFile: 'main.js',
        run: (sourcePath) => ({ command: 'node', args: [sourcePath] }),
    },
    python: {
        sourceFile: 'main.py',
        run: (sourcePath) => ({ command: 'python3', args: [sourcePath] }),
    },
    c: {
        sourceFile: 'main.c',
        compile: (sourcePath) => ({ command: 'gcc', args: [sourcePath, '-O2', '-std=c11', '-o', 'main'] }),
        run: () => ({ command: './main', args: [] }),
    },
    cpp: {
        sourceFile: 'main.cpp',
        compile: (sourcePath) => ({ command: 'g++', args: [sourcePath, '-O2', '-std=c++17', '-o', 'main'] }),
        run: () => ({ command: './main', args: [] }),
    },
    java: {
        sourceFile: 'Main.java',
        compile: () => ({ command: 'javac', args: ['Main.java'] }),
        run: () => ({ command: 'java', args: ['Main'] }),
    },
    kotlin: {
        sourceFile: 'Main.kt',
        compile: () => ({ command: 'kotlinc', args: ['Main.kt', '-include-runtime', '-d', 'main.jar'] }),
        run: () => ({ command: 'java', args: ['-jar', 'main.jar'] }),
    },
    go: {
        sourceFile: 'main.go',
        run: (sourcePath) => ({ command: 'go', args: ['run', sourcePath] }),
    },
    typescript: {
        sourceFile: 'main.ts',
        run: (sourcePath) => ({ command: 'npx', args: ['ts-node', sourcePath] }),
    },
    rust: {
        sourceFile: 'main.rs',
        compile: (sourcePath) => ({ command: 'rustc', args: [sourcePath, '-o', 'main'] }),
        run: () => ({ command: './main', args: [] }),
    },
    csharp: {
        sourceFile: 'Main.cs',
        run: (sourcePath) => ({ command: 'dotnet', args: ['script', sourcePath] }),
    },
    swift: {
        sourceFile: 'main.swift',
        run: (sourcePath) => ({ command: 'swift', args: [sourcePath] }),
    },
    php: {
        sourceFile: 'main.php',
        run: (sourcePath) => ({ command: 'php', args: [sourcePath] }),
    },
    ruby: {
        sourceFile: 'main.rb',
        run: (sourcePath) => ({ command: 'ruby', args: [sourcePath] }),
    },
    dart: {
        sourceFile: 'main.dart',
        run: (sourcePath) => ({ command: 'dart', args: ['run', sourcePath] }),
    },
};

async function runProcess(opts: {
    command: string;
    args: string[];
    cwd: string;
    stdin?: string;
    timeoutMs?: number;
}): Promise<ExecutionResult> {
    return new Promise((resolve, reject) => {
        let stdout = '';
        let stderr = '';
        let outputLimitReached = false;
        let timedOut = false;

        // Use a minimal environment — never inherit full process.env which
        // contains secrets (DB credentials, API keys, JWT_SECRET, etc.).
        const safeEnv = {
            PATH: process.env.PATH || '/usr/local/bin:/usr/bin:/bin',
            HOME: opts.cwd,
            TMPDIR: opts.cwd,
            LANG: 'en_US.UTF-8',
        } as unknown as NodeJS.ProcessEnv;

        const child = spawn(opts.command, opts.args, {
            cwd: opts.cwd,
            stdio: 'pipe',
            env: safeEnv,
        });

        const truncateOutput = (value: string) => {
            if (Buffer.byteLength(value) <= MAX_EXECUTION_OUTPUT_BYTES) {
                return value;
            }

            let truncated = value;
            while (Buffer.byteLength(truncated) > MAX_EXECUTION_OUTPUT_BYTES) {
                truncated = truncated.slice(0, Math.max(0, truncated.length - 1024));
            }
            return truncated;
        };

        const enforceOutputLimit = () => {
            if (outputLimitReached) return;

            const currentSize = Buffer.byteLength(stdout) + Buffer.byteLength(stderr);
            if (currentSize <= MAX_EXECUTION_OUTPUT_BYTES) return;

            outputLimitReached = true;
            child.kill('SIGKILL');
        };

        child.stdout.on('data', (chunk) => {
            stdout += chunk.toString();
            enforceOutputLimit();
        });

        child.stderr.on('data', (chunk) => {
            stderr += chunk.toString();
            enforceOutputLimit();
        });

        child.on('error', (error: NodeJS.ErrnoException) => {
            if (error.code === 'ENOENT') {
                reject(new AppError(400, 'EXECUTOR_MISSING', `Executor command not found: ${opts.command}`));
                return;
            }
            reject(error);
        });

        const timeout = setTimeout(() => {
            timedOut = true;
            child.kill('SIGKILL');
        }, opts.timeoutMs ?? EXECUTION_TIMEOUT_MS);

        child.on('close', (code) => {
            clearTimeout(timeout);
            if (timedOut) {
                resolve({
                    stdout: truncateOutput(stdout),
                    stderr: `${truncateOutput(stderr)}\nExecution timed out after ${(opts.timeoutMs ?? EXECUTION_TIMEOUT_MS) / 1000}s`.trim(),
                    exitCode: 124,
                });
                return;
            }

            if (outputLimitReached) {
                resolve({
                    stdout: truncateOutput(stdout),
                    stderr: `${truncateOutput(stderr)}\nExecution stopped after exceeding the output limit of ${MAX_EXECUTION_OUTPUT_BYTES / 1024}KB`.trim(),
                    exitCode: 125,
                });
                return;
            }

            resolve({
                stdout: truncateOutput(stdout),
                stderr: truncateOutput(stderr),
                exitCode: typeof code === 'number' ? code : 1,
            });
        });

        child.stdin.write(opts.stdin ?? '');
        child.stdin.end();
    });
}

export async function executeCode(opts: {
    language: string;
    code: string;
    stdin?: string;
}): Promise<{
    stdout: string;
    stderr: string;
    exitCode: number;
}> {
    if (!env.ENABLE_SERVER_CODE_EXECUTION || ['production', 'staging'].includes(env.NODE_ENV)) {
        throw new ServiceUnavailableError(
            'Server-side code execution is disabled until an isolated runner is configured'
        );
    }

    const config = LANGUAGE_CONFIG[opts.language];
    if (!config) {
        throw new AppError(400, 'UNSUPPORTED_LANGUAGE', `Language '${opts.language}' is not supported`);
    }

    const workDir = await mkdtemp(join(tmpdir(), 'careernest-exec-'));

    try {
        const sourcePath = join(workDir, config.sourceFile);
        await writeFile(sourcePath, opts.code, 'utf-8');

        if (config.compile) {
            const compileStep = config.compile(sourcePath);
            const compileResult = await runProcess({
                command: compileStep.command,
                args: compileStep.args,
                cwd: workDir,
                timeoutMs: EXECUTION_TIMEOUT_MS,
            });

            if (compileResult.exitCode !== 0) {
                return {
                    stdout: compileResult.stdout,
                    stderr: compileResult.stderr,
                    exitCode: compileResult.exitCode,
                };
            }
        }

        const runStep = config.run(sourcePath);
        const runResult = await runProcess({
            command: runStep.command,
            args: runStep.args,
            cwd: workDir,
            stdin: opts.stdin,
            timeoutMs: EXECUTION_TIMEOUT_MS,
        });

        return {
            stdout: runResult.stdout,
            stderr: runResult.stderr,
            exitCode: runResult.exitCode,
        };
    } finally {
        await rm(workDir, { recursive: true, force: true });
    }
}
