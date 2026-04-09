import { Query } from 'node-appwrite';
import { jobQueue } from './queue';
import { databases } from '../config/appwrite';
import { env } from '../config/env';

type CascadeDeletePayload = {
    target: 'drive';
    driveId: string;
};

async function deleteByDrive(collectionId: string, driveId: string): Promise<void> {
    let offset = 0;
    let hasMore = true;

    while (hasMore) {
        const result = await databases.listDocuments(
            env.APPWRITE_DATABASE_ID,
            collectionId,
            [
                Query.equal('driveId', driveId),
                Query.limit(100),
                Query.offset(offset),
            ],
        ).catch(() => ({ documents: [] as Array<{ $id: string }> }));

        const docs = result.documents || [];
        hasMore = docs.length === 100;
        offset += docs.length;

        await Promise.allSettled(
            docs.map((doc) =>
                databases.deleteDocument(env.APPWRITE_DATABASE_ID, collectionId, String(doc.$id))),
        );
    }
}

export function registerCascadeDeleteJobs(): void {
    jobQueue.register('cascade-delete', async (data: unknown) => {
        const payload = data as CascadeDeletePayload;
        if (payload.target !== 'drive' || !payload.driveId) return;

        await Promise.allSettled([
            deleteByDrive(env.COLLECTION_APPLICATIONS, payload.driveId),
            deleteByDrive(env.COLLECTION_INTERVIEWS, payload.driveId),
            deleteByDrive(env.COLLECTION_PLACEMENT_RECORDS, payload.driveId),
        ]);
    });
}
