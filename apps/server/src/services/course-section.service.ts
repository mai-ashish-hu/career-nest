import { ID, Query } from 'node-appwrite';
import { stat, unlink } from 'node:fs/promises';
const { InputFile } = require('node-appwrite/file');
import { databases, storage } from '../config/appwrite';
import { env } from '../config/env';
import { NotFoundError, ValidationError } from '../utils/errors';
import { buildSignedCourseVideoUrl } from '../utils/media-access';
import type {
    CreateSectionInput,
    ReorderSectionsInput,
    UpdateSectionInput,
} from '../validators/course-section.schema';

type SectionDoc = Record<string, any>;
type SectionVideoUploadInput = {
    videoFilePath?: string;
    videoFileSize?: number;
};

const MAX_INLINE_VIDEO_BYTES = 500 * 1024 * 1024;

function normalizeText(value: unknown): string {
    return typeof value === 'string' ? value.trim() : '';
}

function decodeBase64Payload(value: string): Buffer {
    const payload = value.includes(',') ? value.split(',').pop() || '' : value;
    return Buffer.from(payload, 'base64');
}

export class CourseSectionService {
    private readonly databaseId = env.APPWRITE_DATABASE_ID;
    private readonly courseCollectionId = env.COLLECTION_COURSES;
    private readonly sectionCollectionId = env.COLLECTION_COURSE_SECTIONS;
    private readonly videoBucketId = env.APPWRITE_BUCKET_COURSE_VIDEOS;

    private async getCourse(courseId: string, tenantId: string): Promise<Record<string, unknown>> {
        try {
            const course = await databases.getDocument(
                this.databaseId,
                this.courseCollectionId,
                courseId,
            );
            if (course.tenantId !== tenantId) throw new NotFoundError('Course');
            return course as Record<string, unknown>;
        } catch (error) {
            if (error instanceof NotFoundError) throw error;
            throw new NotFoundError('Course');
        }
    }

    private async getSectionDoc(
        sectionId: string,
        courseId: string,
        tenantId: string,
    ): Promise<SectionDoc> {
        try {
            const section = await databases.getDocument(
                this.databaseId,
                this.sectionCollectionId,
                sectionId,
            ) as SectionDoc;

            if (section.courseId !== courseId || section.tenantId !== tenantId) {
                throw new NotFoundError('Course section');
            }

            return section;
        } catch (error) {
            if (error instanceof NotFoundError) throw error;
            throw new NotFoundError('Course section');
        }
    }

    private withVideoUrl(section: SectionDoc, tenantId: string): SectionDoc {
        const videoFileId = normalizeText(section.videoFileId);
        return {
            ...section,
            videoUrl: videoFileId ? buildSignedCourseVideoUrl(videoFileId, tenantId) : null,
        };
    }

    private async uploadVideoFile(input: {
        videoBase64?: string;
        videoFileId?: string;
        videoFileName?: string;
        videoFileType?: string;
        videoFilePath?: string;
        videoFileSize?: number;
    }): Promise<string> {
        if (normalizeText(input.videoFileId)) {
            return normalizeText(input.videoFileId);
        }

        const videoFilePath = normalizeText(input.videoFilePath);
        const fileName = normalizeText(input.videoFileName);
        if (videoFilePath) {
            const fileSize = input.videoFileSize ?? (await stat(videoFilePath)).size;
            if (fileSize <= 0) {
                throw new ValidationError('Invalid video payload');
            }
            if (fileSize > MAX_INLINE_VIDEO_BYTES) {
                throw new ValidationError('Section videos must be under 500MB');
            }

            try {
                const uploaded = await storage.createFile(
                    this.videoBucketId,
                    ID.unique(),
                    InputFile.fromPath(videoFilePath, fileName || `section-video-${Date.now()}`),
                );

                return String(uploaded.$id || '');
            } finally {
                await unlink(videoFilePath).catch(() => {});
            }
        }

        const base64 = normalizeText(input.videoBase64);
        if (!base64 || !fileName) {
            throw new ValidationError('A video file is required for this section');
        }

        const buffer = decodeBase64Payload(base64);
        if (buffer.length === 0) {
            throw new ValidationError('Invalid video payload');
        }
        if (buffer.length > MAX_INLINE_VIDEO_BYTES) {
            throw new ValidationError('Section videos must be under 500MB');
        }

        const uploaded = await storage.createFile(
            this.videoBucketId,
            ID.unique(),
            InputFile.fromBuffer(buffer, fileName),
        );

        return String(uploaded.$id || '');
    }

    async migrateFromLegacy(courseId: string, tenantId: string): Promise<void> {
        const course = await this.getCourse(courseId, tenantId);
        const legacyVideoFileId = normalizeText(course.videoFileId);
        if (!legacyVideoFileId) return;

        const existing = await this.listByCourse(courseId, tenantId);
        if (existing.sections.length > 0) return;

        await databases.createDocument(
            this.databaseId,
            this.sectionCollectionId,
            ID.unique(),
            {
                tenantId,
                courseId,
                title: normalizeText(course.name) || 'Lecture 1',
                description: '',
                order: 0,
                duration: 0,
                videoFileId: legacyVideoFileId,
            },
        );
    }

    async listByCourse(courseId: string, tenantId: string): Promise<{ sections: SectionDoc[] }> {
        await this.getCourse(courseId, tenantId);

        const result = await databases.listDocuments(
            this.databaseId,
            this.sectionCollectionId,
            [
                Query.equal('tenantId', tenantId),
                Query.equal('courseId', courseId),
                Query.orderAsc('order'),
                Query.limit(500),
            ],
        );

        return {
            sections: result.documents.map((doc) => this.withVideoUrl(doc as SectionDoc, tenantId)),
        };
    }

    async create(courseId: string, tenantId: string, input: CreateSectionInput & SectionVideoUploadInput): Promise<SectionDoc> {
        await this.getCourse(courseId, tenantId);

        const videoFileId = await this.uploadVideoFile(input);
        const section = await databases.createDocument(
            this.databaseId,
            this.sectionCollectionId,
            ID.unique(),
            {
                tenantId,
                courseId,
                title: normalizeText(input.title),
                description: normalizeText(input.description),
                order: input.order ?? 0,
                duration: input.duration ?? 0,
                videoFileId,
            },
        );

        return this.withVideoUrl(section as SectionDoc, tenantId);
    }

    async getById(sectionId: string, courseId: string, tenantId: string): Promise<SectionDoc> {
        const section = await this.getSectionDoc(sectionId, courseId, tenantId);
        return this.withVideoUrl(section, tenantId);
    }

    async update(
        sectionId: string,
        courseId: string,
        tenantId: string,
        input: UpdateSectionInput & SectionVideoUploadInput,
    ): Promise<SectionDoc> {
        const section = await this.getSectionDoc(sectionId, courseId, tenantId);

        let nextVideoFileId = normalizeText(section.videoFileId);
        const hasReplacementUpload = Boolean(
            normalizeText(input.videoBase64)
            || normalizeText(input.videoFileId)
            || normalizeText(input.videoFilePath)
        );
        if (hasReplacementUpload) {
            nextVideoFileId = await this.uploadVideoFile(input);
        }

        const updated = await databases.updateDocument(
            this.databaseId,
            this.sectionCollectionId,
            sectionId,
            {
                ...(input.title !== undefined ? { title: normalizeText(input.title) } : {}),
                ...(input.description !== undefined ? { description: normalizeText(input.description) } : {}),
                ...(input.order !== undefined ? { order: input.order } : {}),
                ...(input.duration !== undefined ? { duration: input.duration } : {}),
                ...(hasReplacementUpload ? { videoFileId: nextVideoFileId } : {}),
            },
        );

        if (
            hasReplacementUpload
            && normalizeText(section.videoFileId)
            && normalizeText(section.videoFileId) !== nextVideoFileId
        ) {
            await storage.deleteFile(this.videoBucketId, normalizeText(section.videoFileId)).catch(() => {});
        }

        return this.withVideoUrl(updated as SectionDoc, tenantId);
    }

    async delete(
        sectionId: string,
        courseId: string,
        tenantId: string,
    ): Promise<{ deleted: true; sectionId: string }> {
        const section = await this.getSectionDoc(sectionId, courseId, tenantId);
        await databases.deleteDocument(this.databaseId, this.sectionCollectionId, sectionId);

        const videoFileId = normalizeText(section.videoFileId);
        if (videoFileId) {
            await storage.deleteFile(this.videoBucketId, videoFileId).catch(() => {});
        }

        return { deleted: true, sectionId };
    }

    async reorder(
        courseId: string,
        tenantId: string,
        input: ReorderSectionsInput,
    ): Promise<{ reordered: number }> {
        await this.getCourse(courseId, tenantId);

        await Promise.all(
            input.sections.map(async (item) => {
                await this.getSectionDoc(item.sectionId, courseId, tenantId);
                await databases.updateDocument(
                    this.databaseId,
                    this.sectionCollectionId,
                    item.sectionId,
                    { order: item.order },
                );
            }),
        );

        return { reordered: input.sections.length };
    }

    async deleteAllForCourse(courseId: string, tenantId: string): Promise<void> {
        const result = await databases.listDocuments(
            this.databaseId,
            this.sectionCollectionId,
            [
                Query.equal('tenantId', tenantId),
                Query.equal('courseId', courseId),
                Query.limit(500),
            ],
        );

        await Promise.allSettled(
            result.documents.map(async (doc) => {
                const section = doc as SectionDoc;
                const videoFileId = normalizeText(section.videoFileId);
                await databases.deleteDocument(this.databaseId, this.sectionCollectionId, String(section.$id));
                if (videoFileId) {
                    await storage.deleteFile(this.videoBucketId, videoFileId).catch(() => {});
                }
            }),
        );
    }
}

export const courseSectionService = new CourseSectionService();
