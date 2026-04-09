import { Request, Response, NextFunction } from 'express';
import { databases, users } from '../config/appwrite';
import { env } from '../config/env';
import { ID, Query } from 'node-appwrite';
import { sendSuccess, sendCreated, sendPaginated } from '../utils/response';
import { parsePagination } from '../utils/pagination';
import { NotFoundError } from '../utils/errors';
import { sanitizeText } from '../utils/sanitize';

export class AnnouncementController {
    private async resolveAuthorName(createdBy: unknown, fallback?: unknown): Promise<string> {
        const fallbackName = typeof fallback === 'string' && fallback.trim()
            ? fallback.trim()
            : 'Placement Cell';

        if (typeof createdBy !== 'string' || !createdBy.trim()) {
            return fallbackName;
        }

        try {
            const author = await users.get(createdBy);
            return author.name?.trim() || author.email?.trim() || fallbackName;
        } catch {
            return fallbackName;
        }
    }

    async create(req: Request, res: Response, next: NextFunction) {
        try {
            const announcement = await databases.createDocument(
                env.APPWRITE_DATABASE_ID,
                env.COLLECTION_ANNOUNCEMENTS,
                ID.unique(),
                {
                    tenantId: req.tenantId,
                    title: sanitizeText(req.body.title),
                    body: sanitizeText(req.body.body),
                    createdBy: req.user!.$id,
                    createdAt: new Date().toISOString(),
                }
            );
            sendCreated(res, announcement);
        } catch (error) {
            next(error);
        }
    }

    async list(req: Request, res: Response, next: NextFunction) {
        try {
            const { page, limit } = parsePagination(req);
            const queries = [
                Query.limit(limit),
                Query.offset((page - 1) * limit),
                Query.orderDesc('$createdAt'),
            ];
            if (req.tenantId) {
                queries.unshift(Query.equal('tenantId', req.tenantId));
            }
            const result = await databases.listDocuments(
                env.APPWRITE_DATABASE_ID,
                env.COLLECTION_ANNOUNCEMENTS,
                queries
            );
            sendPaginated(res, result.documents, result.total, page, limit);
        } catch (error) {
            next(error);
        }
    }

    async getById(req: Request, res: Response, next: NextFunction) {
        try {
            const announcement = await databases.getDocument(
                env.APPWRITE_DATABASE_ID,
                env.COLLECTION_ANNOUNCEMENTS,
                req.params.id as string
            );

            if (announcement.tenantId !== req.tenantId) {
                throw new NotFoundError('Announcement');
            }

            const author = await this.resolveAuthorName(
                announcement.createdBy,
                announcement.authorName
            );

            sendSuccess(res, {
                ...announcement,
                author,
            });
        } catch (error) {
            next(error);
        }
    }

    async update(req: Request, res: Response, next: NextFunction) {
        try {
            const announcement = await databases.getDocument(
                env.APPWRITE_DATABASE_ID,
                env.COLLECTION_ANNOUNCEMENTS,
                req.params.id as string
            );

            if (announcement.tenantId !== req.tenantId) {
                throw new NotFoundError('Announcement');
            }

            const updateData: Record<string, unknown> = {};
            if (req.body.title !== undefined) updateData.title = sanitizeText(req.body.title);
            if (req.body.body !== undefined) updateData.body = sanitizeText(req.body.body);

            const updated = await databases.updateDocument(
                env.APPWRITE_DATABASE_ID,
                env.COLLECTION_ANNOUNCEMENTS,
                req.params.id as string,
                updateData
            );
            sendSuccess(res, updated);
        } catch (error) {
            next(error);
        }
    }

    async delete(req: Request, res: Response, next: NextFunction) {
        try {
            const announcement = await databases.getDocument(
                env.APPWRITE_DATABASE_ID,
                env.COLLECTION_ANNOUNCEMENTS,
                req.params.id as string
            );

            if (announcement.tenantId !== req.tenantId) {
                throw new NotFoundError('Announcement');
            }

            await databases.deleteDocument(
                env.APPWRITE_DATABASE_ID,
                env.COLLECTION_ANNOUNCEMENTS,
                req.params.id as string
            );
            sendSuccess(res, { message: 'Announcement deleted successfully' });
        } catch (error) {
            next(error);
        }
    }
}

export const announcementController = new AnnouncementController();
