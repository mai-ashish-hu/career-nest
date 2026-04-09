import { ID, Query } from 'node-appwrite';
import { databases } from '../config/appwrite';
import { env } from '../config/env';
import { sanitizeText } from '../utils/sanitize';

function normalizeText(value: unknown): string {
    return typeof value === 'string' ? value.trim() : '';
}

export class CourseChatService {
    private readonly databaseId = env.APPWRITE_DATABASE_ID;
    private readonly collectionId = env.COLLECTION_COURSE_CHAT_MESSAGES;

    async listByCourse(
        courseId: string,
        tenantId: string,
        opts: { limit?: number; after?: string } = {},
    ): Promise<{ messages: Record<string, unknown>[] }> {
        const queries = [
            Query.equal('tenantId', tenantId),
            Query.equal('courseId', courseId),
            Query.limit(Math.max(1, Math.min(opts.limit ?? 100, 200))),
            Query.orderAsc('$createdAt'),
        ];

        if (opts.after) {
            queries.push(Query.greaterThan('$createdAt', opts.after));
        }

        const result = await databases.listDocuments(
            this.databaseId,
            this.collectionId,
            queries,
        );

        return {
            messages: result.documents.map((doc) => ({
                ...doc,
                message: normalizeText((doc as Record<string, unknown>).message),
            })),
        };
    }

    async send(
        tenantId: string,
        senderId: string,
        senderName: string,
        input: { courseId: string; message: string },
    ): Promise<Record<string, unknown>> {
        const created = await databases.createDocument(
            this.databaseId,
            this.collectionId,
            ID.unique(),
            {
                tenantId,
                courseId: input.courseId,
                senderId,
                senderName: normalizeText(senderName) || 'Anonymous',
                message: sanitizeText(input.message),
            },
        );

        return {
            ...created,
            message: normalizeText((created as Record<string, unknown>).message),
        };
    }

    async deleteAllForCourse(courseId: string, tenantId: string): Promise<void> {
        const result = await databases.listDocuments(
            this.databaseId,
            this.collectionId,
            [
                Query.equal('tenantId', tenantId),
                Query.equal('courseId', courseId),
                Query.limit(500),
            ],
        );

        await Promise.allSettled(
            result.documents.map((doc) =>
                databases.deleteDocument(this.databaseId, this.collectionId, String(doc.$id))),
        );
    }
}

export const courseChatService = new CourseChatService();
