import { Request, Response, NextFunction } from 'express';
import { interviewService, executeCode } from '../services/interview.service';
import { sendSuccess, sendCreated, sendPaginated } from '../utils/response';
import { parsePagination } from '../utils/pagination';

export class InterviewController {
    async create(req: Request, res: Response, next: NextFunction) {
        try {
            const interview = await interviewService.create(
                req.tenantId!,
                req.body,
                req.user!.$id,
                req.user!.role,
                req.user!.companyId ?? undefined,
            );
            sendCreated(res, interview);
        } catch (error) {
            next(error);
        }
    }

    async list(req: Request, res: Response, next: NextFunction) {
        try {
            const { page, limit } = parsePagination(req);
            const filters: {
                driveId?: string;
                studentId?: string;
                companyId?: string;
                status?: string;
                upcomingOnly?: boolean;
            } = {};

            if (req.query.driveId) filters.driveId = req.query.driveId as string;
            if (req.query.status) filters.status = req.query.status as string;
            if (req.query.upcoming === 'true') filters.upcomingOnly = true;

            // Students can only see their own interviews
            if (req.user?.role === 'student') {
                filters.studentId = req.user.$id;
            }

            // Company users can only see their own company's interviews
            if (req.user?.role === 'company' && req.user.companyId) {
                filters.companyId = req.user.companyId;
            }

            const result = await interviewService.list(req.tenantId!, page, limit, filters);
            sendPaginated(res, result.interviews, result.total, page, limit);
        } catch (error) {
            next(error);
        }
    }

    async getById(req: Request, res: Response, next: NextFunction) {
        try {
            const interview = await interviewService.getById(
                req.params.id as string,
                req.tenantId!,
                req.user!.role,
                req.user!.companyId ?? undefined,
            );
            sendSuccess(res, interview);
        } catch (error) {
            next(error);
        }
    }

    async backfill(req: Request, res: Response, next: NextFunction) {
        try {
            const dryRun = String(req.query.dryRun || 'false').toLowerCase() === 'true';
            const result = await interviewService.backfillLegacyInterviews(
                req.tenantId!,
                req.user!.$id,
                dryRun,
            );
            sendSuccess(res, result);
        } catch (error) {
            next(error);
        }
    }

    async update(req: Request, res: Response, next: NextFunction) {
        try {
            const interview = await interviewService.update(
                req.params.id as string,
                req.tenantId!,
                req.body,
                req.user!.$id,
                req.user!.role,
                req.user!.companyId ?? undefined,
            );
            sendSuccess(res, interview);
        } catch (error) {
            next(error);
        }
    }

    async cancel(req: Request, res: Response, next: NextFunction) {
        try {
            const interview = await interviewService.cancel(
                req.params.id as string,
                req.tenantId!,
                req.user!.$id,
                req.user!.role,
                req.user!.companyId ?? undefined,
                req.body?.cancelReason || req.body?.reason || '',
            );
            sendSuccess(res, interview);
        } catch (error) {
            next(error);
        }
    }

    async getRoomDetails(req: Request, res: Response, next: NextFunction) {
        try {
            const room = await interviewService.getRoomDetails(
                req.params.roomId as string,
                req.tenantId!,
                req.user!.$id,
                req.user!.role,
                req.user!.companyId ?? undefined,
            );
            sendSuccess(res, room);
        } catch (error) {
            next(error);
        }
    }

    // ─── Video session lifecycle ──────────────────────────────────────────────

    /**
     * POST /interviews/:id/start
     * Start the video session.
     * Allowed: TPO, TPO_ASSISTANT, company.
     */
    async startVideoSession(req: Request, res: Response, next: NextFunction) {
        try {
            const result = await interviewService.startVideoSession(
                req.params.id as string,
                req.tenantId!,
                req.user!.$id,
                req.user!.name || 'Interviewer',
                req.user!.role,
                req.user!.companyId ?? undefined,
            );
            sendSuccess(res, result);
        } catch (error) {
            next(error);
        }
    }

    /**
     * POST /interviews/:id/join
     * Join an active video session.
     * Allowed: any authenticated user in the tenant.
     */
    async joinVideoSession(req: Request, res: Response, next: NextFunction) {
        try {
            const result = await interviewService.joinVideoSession(
                req.params.id as string,
                req.tenantId!,
                req.user!.$id,
                req.user!.name || req.user!.email || 'Participant',
                req.user!.role,
                req.user!.companyId ?? undefined,
            );
            sendSuccess(res, result);
        } catch (error) {
            next(error);
        }
    }

    /**
     * POST /interviews/:id/end
     * End the active video session — marks completed.
     * Allowed: TPO, TPO_ASSISTANT, company.
     */
    async endVideoSession(req: Request, res: Response, next: NextFunction) {
        try {
            const interview = await interviewService.endVideoSession(
                req.params.id as string,
                req.tenantId!,
                req.user!.role,
                req.user!.companyId ?? undefined,
            );
            sendSuccess(res, interview);
        } catch (error) {
            next(error);
        }
    }

    /**
     * POST /interviews/:id/extend
     * Extend interview duration by 30/45/60 minutes.
     * Allowed: TPO, TPO_ASSISTANT, company.
     */
    async extendVideoSession(req: Request, res: Response, next: NextFunction) {
        try {
            const result = await interviewService.extendVideoSession(
                req.params.id as string,
                req.tenantId!,
                req.body.addedMinutes,
                req.user!.$id,
                req.user!.name || req.user!.email || 'Interviewer',
                req.user!.role,
                req.user!.companyId ?? undefined,
            );
            sendSuccess(res, result);
        } catch (error) {
            next(error);
        }
    }

    /**
     * POST /interviews/execute-code
     * Run a code snippet using the server-side executor.
     * Allowed: any authenticated user in the tenant.
     */
    async executeCode(req: Request, res: Response, next: NextFunction) {
        try {
            const result = await executeCode({
                language: req.body.language,
                code: req.body.code,
                stdin: req.body.stdin ?? req.body.input,
            });
            sendSuccess(res, result);
        } catch (error) {
            next(error);
        }
    }

    async appendSessionEvents(req: Request, res: Response, next: NextFunction) {
        try {
            const result = await interviewService.appendSessionEvents(
                req.params.id as string,
                req.tenantId!,
                req.user!.$id,
                req.body.events,
            );
            sendSuccess(res, result);
        } catch (error) {
            next(error);
        }
    }

    async heartbeat(req: Request, res: Response, next: NextFunction) {
        try {
            const result = await interviewService.heartbeat(
                req.params.id as string,
                req.tenantId!,
                req.user!.$id,
                req.user!.role,
                req.user!.companyId ?? undefined,
            );
            sendSuccess(res, result);
        } catch (error) {
            next(error);
        }
    }

    async refreshToken(req: Request, res: Response, next: NextFunction) {
        try {
            const result = await interviewService.refreshVideoSessionToken(
                req.params.id as string,
                req.tenantId!,
                req.user!.$id,
                req.user!.role,
                req.user!.companyId ?? undefined,
            );
            sendSuccess(res, result);
        } catch (error) {
            next(error);
        }
    }
}

export const interviewController = new InterviewController();
