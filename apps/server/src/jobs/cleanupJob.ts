import { Query, type Models } from 'node-appwrite';
import { databases, storage } from '../config/appwrite';
import { env } from '../config/env';
import logger from '../config/logger';
import { extractStorageProxyTarget } from '../utils/media-access';
import { jobQueue } from './queue';

type FileLike = Pick<Models.File, '$createdAt' | '$id'>;

type CleanupPlan = {
    candidates: string[];
    referencedCount: number;
    scannedCount: number;
    skippedRecentCount: number;
};

type BucketCleanupSummary = CleanupPlan & {
    bucketId: string;
    deletedCount: number;
};

type CleanupSummary = {
    buckets: BucketCleanupSummary[];
    deletedCount: number;
    referencedCount: number;
    scannedCount: number;
    skippedRecentCount: number;
};

const DOCUMENT_PAGE_SIZE = 100;
const FILE_PAGE_SIZE = 100;

function normalizeText(value: unknown): string {
    return typeof value === 'string' ? value.trim() : '';
}

function addReferencedFile(
    references: Map<string, Set<string>>,
    bucketId: string,
    fileId: string,
) {
    const normalizedBucketId = normalizeText(bucketId);
    const normalizedFileId = normalizeText(fileId);
    if (!normalizedBucketId || !normalizedFileId) return;

    let bucketReferences = references.get(normalizedBucketId);
    if (!bucketReferences) {
        bucketReferences = new Set<string>();
        references.set(normalizedBucketId, bucketReferences);
    }

    bucketReferences.add(normalizedFileId);
}

function addProxyReferencedFile(
    references: Map<string, Set<string>>,
    value: unknown,
) {
    const target = extractStorageProxyTarget(value);
    if (!target) return;
    addReferencedFile(references, target.bucketId, target.fileId);
}

function getFileCreatedAtMs(file: FileLike): number {
    const timestamp = Date.parse(file.$createdAt);
    return Number.isFinite(timestamp) ? timestamp : 0;
}

export function buildCleanupPlan(
    files: FileLike[],
    referencedFileIds: Set<string>,
    graceWindowMs: number,
    nowMs = Date.now(),
): CleanupPlan {
    let referencedCount = 0;
    let skippedRecentCount = 0;
    const candidates: string[] = [];

    for (const file of files) {
        if (referencedFileIds.has(file.$id)) {
            referencedCount += 1;
            continue;
        }

        const fileAgeMs = nowMs - getFileCreatedAtMs(file);
        if (fileAgeMs < graceWindowMs) {
            skippedRecentCount += 1;
            continue;
        }

        candidates.push(file.$id);
    }

    return {
        candidates,
        referencedCount,
        scannedCount: files.length,
        skippedRecentCount,
    };
}

async function listAllDocuments(
    collectionId: string,
    select: string[],
): Promise<Array<Record<string, unknown>>> {
    const documents: Array<Record<string, unknown>> = [];
    let offset = 0;

    while (true) {
        try {
            const result = await databases.listDocuments(
                env.APPWRITE_DATABASE_ID,
                collectionId,
                [
                    Query.limit(DOCUMENT_PAGE_SIZE),
                    Query.offset(offset),
                    Query.select(select),
                ],
            );

            documents.push(...(result.documents as Array<Record<string, unknown>>));
            if (result.documents.length < DOCUMENT_PAGE_SIZE) {
                break;
            }
            offset += result.documents.length;
        } catch (error) {
            logger.warn(
                { err: error, collectionId },
                'Skipping document scan during orphaned file cleanup',
            );
            break;
        }
    }

    return documents;
}

async function listBucketFiles(bucketId: string): Promise<FileLike[]> {
    const files: FileLike[] = [];
    let offset = 0;

    while (true) {
        try {
            const result = await storage.listFiles({
                bucketId,
                queries: [
                    Query.limit(FILE_PAGE_SIZE),
                    Query.offset(offset),
                ],
            });

            files.push(...result.files.map((file) => ({
                $createdAt: file.$createdAt,
                $id: file.$id,
            })));

            if (result.files.length < FILE_PAGE_SIZE) {
                break;
            }
            offset += result.files.length;
        } catch (error) {
            logger.warn(
                { err: error, bucketId },
                'Skipping storage bucket during orphaned file cleanup',
            );
            break;
        }
    }

    return files;
}

async function collectReferencedStorageTargets(): Promise<Map<string, Set<string>>> {
    const references = new Map<string, Set<string>>();

    const [
        legacyStudents,
        profileDocs,
        achievementDocs,
        experienceDocs,
        courses,
        courseSections,
    ] = await Promise.all([
        listAllDocuments(env.COLLECTION_STUDENTS, ['profilePicture']),
        listAllDocuments(env.COLLECTION_STUDENT_PROFILES, ['profilePicture']),
        listAllDocuments(env.COLLECTION_STUDENT_ACHIEVEMENTS, ['certificateUrl']),
        listAllDocuments(env.COLLECTION_STUDENT_EXPERIENCE, ['certificateUrl']),
        listAllDocuments(env.COLLECTION_COURSES, ['videoFileId']),
        listAllDocuments(env.COLLECTION_COURSE_SECTIONS, ['videoFileId']),
    ]);

    for (const document of legacyStudents) {
        addProxyReferencedFile(references, document.profilePicture);
    }

    for (const document of profileDocs) {
        addProxyReferencedFile(references, document.profilePicture);
    }

    for (const document of achievementDocs) {
        addProxyReferencedFile(references, document.certificateUrl);
    }

    for (const document of experienceDocs) {
        addProxyReferencedFile(references, document.certificateUrl);
    }

    for (const document of courses) {
        addReferencedFile(
            references,
            env.APPWRITE_BUCKET_COURSE_VIDEOS,
            normalizeText(document.videoFileId),
        );
    }

    for (const document of courseSections) {
        addReferencedFile(
            references,
            env.APPWRITE_BUCKET_COURSE_VIDEOS,
            normalizeText(document.videoFileId),
        );
    }

    return references;
}

async function cleanupBucket(
    bucketId: string,
    referencedFileIds: Set<string>,
    graceWindowMs: number,
    nowMs: number,
): Promise<BucketCleanupSummary> {
    const files = await listBucketFiles(bucketId);
    const plan = buildCleanupPlan(files, referencedFileIds, graceWindowMs, nowMs);
    let deletedCount = 0;

    for (const fileId of plan.candidates) {
        try {
            await storage.deleteFile({ bucketId, fileId });
            deletedCount += 1;
        } catch (error) {
            logger.warn(
                { err: error, bucketId, fileId },
                'Failed to delete orphaned storage file',
            );
        }
    }

    return {
        ...plan,
        bucketId,
        deletedCount,
    };
}

export async function cleanupOrphanedStorageFiles(nowMs = Date.now()): Promise<CleanupSummary> {
    const graceWindowMs = Math.max(env.ORPHANED_FILE_GRACE_HOURS, 1) * 60 * 60 * 1000;
    const referencedTargets = await collectReferencedStorageTargets();
    const bucketIds = [
        env.APPWRITE_BUCKET_PROFILE_PHOTOS,
        env.APPWRITE_BUCKET_CERTIFICATES,
        env.APPWRITE_BUCKET_COURSE_VIDEOS,
    ];

    const buckets = await Promise.all(
        bucketIds.map((bucketId) =>
            cleanupBucket(
                bucketId,
                referencedTargets.get(bucketId) || new Set<string>(),
                graceWindowMs,
                nowMs,
            )),
    );

    return {
        buckets,
        deletedCount: buckets.reduce((sum, bucket) => sum + bucket.deletedCount, 0),
        referencedCount: buckets.reduce((sum, bucket) => sum + bucket.referencedCount, 0),
        scannedCount: buckets.reduce((sum, bucket) => sum + bucket.scannedCount, 0),
        skippedRecentCount: buckets.reduce((sum, bucket) => sum + bucket.skippedRecentCount, 0),
    };
}

export function registerCleanupJobs(): void {
    jobQueue.register('cleanup-orphaned-files', async () => {
        if (!env.ORPHANED_FILE_CLEANUP_ENABLED) {
            logger.info('Skipping orphaned file cleanup because it is disabled');
            return;
        }

        const summary = await cleanupOrphanedStorageFiles();
        logger.info(summary, 'Completed orphaned file cleanup');
    });
}
