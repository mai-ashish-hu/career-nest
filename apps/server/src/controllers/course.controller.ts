import { Request, Response, NextFunction } from 'express';
import { databases, storage } from '../config/appwrite';
import { env } from '../config/env';
import { ID, Query } from 'node-appwrite';
const { InputFile } = require('node-appwrite/file');
import { sendSuccess, sendCreated, sendPaginated, sendMessage } from '../utils/response';
import { parsePagination } from '../utils/pagination';
import { NotFoundError, AppError, ForbiddenError } from '../utils/errors';
import { streamAppwriteStorageFile } from '../utils/appwrite-storage-stream';
import { courseSectionService } from '../services/course-section.service';
import { courseChatService } from '../services/course-chat.service';
import {
    buildSignedCourseVideoUrl,
    verifyMediaAccessToken,
} from '../utils/media-access';

const MAX_INLINE_VIDEO_UPLOAD_BYTES = 20 * 1024 * 1024;

// ─── Controller ──────────────────────────────────────────────────────────────

export class CourseController {

    // ─── Courses ─────────────────────────────────────────────────────────────

    async create(req: Request, res: Response, next: NextFunction) {
        try {
            const {
                name,
                department,
                courseType = 'link',
                contentLink,
                videoFileId: existingVideoFileId,
                videoFileName,
                videoFileType,
                videoBase64,
                thumbnailUrl,
                instructor,
                isPublished = true,
            } = req.body;

            let videoFileId = existingVideoFileId || '';

            // If a video was uploaded as base64, store it in Appwrite storage
            if (courseType === 'video' && videoBase64 && videoFileName && videoFileType) {
                try {
                    const payload = videoBase64.includes(',') ? videoBase64.split(',').pop() || '' : videoBase64;
                    const buffer = Buffer.from(payload, 'base64');
                    if (buffer.length > MAX_INLINE_VIDEO_UPLOAD_BYTES) {
                        throw new AppError(400, 'VIDEO_TOO_LARGE', 'Inline course videos must be under 20MB');
                    }

                    const uploadedFile = await storage.createFile(
                        env.APPWRITE_BUCKET_COURSE_VIDEOS,
                        ID.unique(),
                        InputFile.fromBuffer(buffer, videoFileName),
                    );
                    videoFileId = uploadedFile.$id;
                } catch (uploadErr: any) {
                    throw new AppError(400, 'VIDEO_UPLOAD_FAILED', `Video upload failed: ${uploadErr?.message || 'unknown error'}`);
                }
            }

            const courseData: Record<string, unknown> = {
                tenantId: req.tenantId,
                name,
                department: Array.isArray(department) ? department : department ? [department] : [],
                courseType,
                instructor: instructor || '',
                isPublished: isPublished ?? true,
            };

            if (courseType === 'link') {
                courseData.contentLink = contentLink || '';
            } else if (courseType === 'video') {
                courseData.videoFileId = videoFileId;
            }

            if (thumbnailUrl && thumbnailUrl !== '') {
                courseData.thumbnailUrl = thumbnailUrl;
            }

            const course = await databases.createDocument(
                env.APPWRITE_DATABASE_ID,
                env.COLLECTION_COURSES,
                ID.unique(),
                courseData,
            );
            sendCreated(res, course);
        } catch (error) {
            next(error);
        }
    }

    async list(req: Request, res: Response, next: NextFunction) {
        try {
            const { page, limit } = parsePagination(req);
            const queries = [
                Query.equal('tenantId', req.tenantId!),
                Query.limit(limit),
                Query.offset((page - 1) * limit),
                Query.orderDesc('$createdAt'),
            ];

            if (req.query.courseType) {
                queries.push(Query.equal('courseType', req.query.courseType as string));
            }

            // Students only see published courses
            if (req.user?.role === 'student') {
                queries.push(Query.equal('isPublished', true));
            }

            const result = await databases.listDocuments(
                env.APPWRITE_DATABASE_ID,
                env.COLLECTION_COURSES,
                queries,
            );

            // Annotate each course with its section count (batch query)
            const courseIds = result.documents.map((c) => c.$id);
            const sectionCounts = new Map<string, number>();

            if (courseIds.length > 0) {
                try {
                    const sectionsResult = await databases.listDocuments(
                        env.APPWRITE_DATABASE_ID,
                        env.COLLECTION_COURSE_SECTIONS,
                        [
                            Query.equal('courseId', courseIds),
                            Query.limit(Math.min(courseIds.length * 200, 5000)), // cap at Appwrite's max
                            Query.select(['courseId']),
                        ]
                    );
                    for (const s of sectionsResult.documents) {
                        const cid = s.courseId as string;
                        sectionCounts.set(cid, (sectionCounts.get(cid) || 0) + 1);
                    }
                } catch {
                    // course_sections collection may not exist yet — non-fatal
                }
            }

            const annotated = result.documents.map((course) => ({
                ...course,
                sectionCount: sectionCounts.get(course.$id) || 0,
                // Backward compat: expose videoUrl for single-video courses
                videoUrl: course.courseType === 'video' && course.videoFileId
                    ? buildSignedCourseVideoUrl(course.videoFileId as string, req.tenantId!)
                    : null,
            }));

            sendPaginated(res, annotated, result.total, page, limit);
        } catch (error) {
            next(error);
        }
    }

    async getById(req: Request, res: Response, next: NextFunction) {
        try {
            const course = await databases.getDocument(
                env.APPWRITE_DATABASE_ID,
                env.COLLECTION_COURSES,
                req.params.id as string,
            );

            if (course.tenantId !== req.tenantId) {
                throw new NotFoundError('Course');
            }

            // Load sections for video courses
            let sections: any[] = [];
            if (course.courseType === 'video') {
                try {
                    // Lazy-migrate legacy single-video courses on first access
                    await courseSectionService.migrateFromLegacy(req.params.id as string, req.tenantId!);
                    const result = await courseSectionService.listByCourse(req.params.id as string, req.tenantId!);
                    sections = result.sections;
                } catch {
                    // course_sections collection may not exist yet
                }
            }

            const response: Record<string, any> = { ...course, sections };

            // Backward compat: top-level videoUrl for single-video courses
            if (course.courseType === 'video' && course.videoFileId) {
                response.videoUrl = buildSignedCourseVideoUrl(course.videoFileId as string, req.tenantId!);
            }

            sendSuccess(res, response);
        } catch (error) {
            next(error);
        }
    }

    async update(req: Request, res: Response, next: NextFunction) {
        try {
            const course = await databases.getDocument(
                env.APPWRITE_DATABASE_ID,
                env.COLLECTION_COURSES,
                req.params.id as string,
            );

            if (course.tenantId !== req.tenantId) {
                throw new NotFoundError('Course');
            }

            const {
                name,
                department,
                instructor,
                isPublished,
                contentLink,
                thumbnailUrl,
            } = req.body;

            const updateData: Record<string, unknown> = {};
            if (name !== undefined) updateData.name = name;
            if (department !== undefined) updateData.department = Array.isArray(department) ? department : department ? [department] : [];
            if (instructor !== undefined) updateData.instructor = instructor;
            if (isPublished !== undefined) updateData.isPublished = isPublished;
            if (contentLink !== undefined) updateData.contentLink = contentLink;
            if (thumbnailUrl !== undefined) updateData.thumbnailUrl = thumbnailUrl;

            const updated = await databases.updateDocument(
                env.APPWRITE_DATABASE_ID,
                env.COLLECTION_COURSES,
                req.params.id as string,
                updateData,
            );
            sendSuccess(res, updated);
        } catch (error) {
            next(error);
        }
    }

    async delete(req: Request, res: Response, next: NextFunction) {
        try {
            const course = await databases.getDocument(
                env.APPWRITE_DATABASE_ID,
                env.COLLECTION_COURSES,
                req.params.id as string,
            );

            if (course.tenantId !== req.tenantId) {
                throw new NotFoundError('Course');
            }

            // Cascade: delete all sections + their video files
            try {
                await courseSectionService.deleteAllForCourse(req.params.id as string, req.tenantId!);
            } catch {
                // Non-fatal if collection doesn't exist yet
            }

            // Cascade: delete chat messages
            try {
                await courseChatService.deleteAllForCourse(req.params.id as string, req.tenantId!);
            } catch {
                // Non-fatal
            }

            // Also delete the legacy top-level video file if it exists
            if (course.courseType === 'video' && course.videoFileId) {
                try {
                    await storage.deleteFile(env.APPWRITE_BUCKET_COURSE_VIDEOS, course.videoFileId as string);
                } catch {
                    // Silently ignore
                }
            }

            await databases.deleteDocument(
                env.APPWRITE_DATABASE_ID,
                env.COLLECTION_COURSES,
                req.params.id as string,
            );
            sendMessage(res, 'Course deleted successfully');
        } catch (error) {
            next(error);
        }
    }

    // ─── Course Sections ─────────────────────────────────────────────────────

    async listSections(req: Request, res: Response, next: NextFunction) {
        try {
            const result = await courseSectionService.listByCourse(req.params.id as string, req.tenantId!);
            sendSuccess(res, result);
        } catch (error) {
            next(error);
        }
    }

    async createSection(req: Request, res: Response, next: NextFunction) {
        try {
            const section = await courseSectionService.create(req.params.id as string, req.tenantId!, {
                ...req.body,
                ...(req.uploadedVideoFile
                    ? {
                        videoFilePath: req.uploadedVideoFile.filepath,
                        videoFileName: req.body.videoFileName || req.uploadedVideoFile.originalFilename,
                        videoFileType: req.body.videoFileType || req.uploadedVideoFile.mimetype,
                        videoFileSize: req.uploadedVideoFile.size,
                    }
                    : {}),
            });
            sendCreated(res, section);
        } catch (error) {
            next(error);
        }
    }

    async getSection(req: Request, res: Response, next: NextFunction) {
        try {
            const section = await courseSectionService.getById(
                req.params.sectionId as string,
                req.params.id as string,
                req.tenantId!,
            );
            sendSuccess(res, section);
        } catch (error) {
            next(error);
        }
    }

    async updateSection(req: Request, res: Response, next: NextFunction) {
        try {
            const section = await courseSectionService.update(
                req.params.sectionId as string,
                req.params.id as string,
                req.tenantId!,
                {
                    ...req.body,
                    ...(req.uploadedVideoFile
                        ? {
                            videoFilePath: req.uploadedVideoFile.filepath,
                            videoFileName: req.body.videoFileName || req.uploadedVideoFile.originalFilename,
                            videoFileType: req.body.videoFileType || req.uploadedVideoFile.mimetype,
                            videoFileSize: req.uploadedVideoFile.size,
                        }
                        : {}),
                },
            );
            sendSuccess(res, section);
        } catch (error) {
            next(error);
        }
    }

    async deleteSection(req: Request, res: Response, next: NextFunction) {
        try {
            const result = await courseSectionService.delete(
                req.params.sectionId as string,
                req.params.id as string,
                req.tenantId!,
            );
            sendSuccess(res, result);
        } catch (error) {
            next(error);
        }
    }

    async reorderSections(req: Request, res: Response, next: NextFunction) {
        try {
            const result = await courseSectionService.reorder(req.params.id as string, req.tenantId!, req.body);
            sendSuccess(res, result);
        } catch (error) {
            next(error);
        }
    }
    // ─── Course Chat ──────────────────────────────────────────────────────────

    async listChatMessages(req: Request, res: Response, next: NextFunction) {
        try {
            const after = req.query.after as string | undefined;
            const limit = req.query.limit ? parseInt(req.query.limit as string, 10) : 100;
            const result = await courseChatService.listByCourse(
                req.params.id as string,
                req.tenantId!,
                { limit, after },
            );
            sendSuccess(res, result);
        } catch (error) {
            next(error);
        }
    }

    async sendChatMessage(req: Request, res: Response, next: NextFunction) {
        try {
            const message = await courseChatService.send(
                req.tenantId!,
                req.user!.$id,
                req.user!.name || 'Anonymous',
                { courseId: req.params.id as string, message: req.body.message },
            );
            sendCreated(res, message);
        } catch (error) {
            next(error);
        }
    }

    // ─── Video Streaming ──────────────────────────────────────────────────────

    async streamVideo(req: Request, res: Response, next: NextFunction) {
        try {
            const fileId = req.params.fileId as string;
            const claims = verifyMediaAccessToken(String(req.query.accessToken || ''));
            if (claims.scope !== 'course_video' || claims.fileId !== fileId) {
                throw new ForbiddenError('You are not authorized to access this video');
            }
            // Tenant-scope is enforced by the signed JWT itself (fileId + tenantId
            // are embedded claims); no session user required.

            await streamAppwriteStorageFile({
                bucketId: env.APPWRITE_BUCKET_COURSE_VIDEOS,
                fileId,
                range: req.headers.range,
                cacheMaxAgeSeconds: 3600,
                notFoundLabel: 'Course video',
                res,
            });
        } catch (error) {
            if (error instanceof AppError) {
                next(error);
                return;
            }
            next(new NotFoundError('Course video'));
        }
    }
}

export const courseController = new CourseController();
