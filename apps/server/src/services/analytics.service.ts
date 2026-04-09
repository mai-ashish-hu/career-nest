import { databases } from '../config/appwrite';
import { env } from '../config/env';
import { Query } from 'node-appwrite';
import { PlacementAnalytics } from '@careernest/shared';
import { cache, analyticsCacheKey, ANALYTICS_CACHE_TTL } from '../utils/cache';

/** Safely count documents; returns 0 if collection/attribute doesn't exist. */
async function safeCount(db: string, collection: string, queries: string[]): Promise<number> {
    try {
        const res = await databases.listDocuments(db, collection, queries);
        return res.total;
    } catch {
        return 0;
    }
}

export class AnalyticsService {
    private readonly databaseId = env.APPWRITE_DATABASE_ID;

    /**
     * Extract department identifier from a student document.
     * Handles canonical 'departments', legacy 'departements', and fallback 'department'.
     */
    private extractDeptInfo(student: any): { id: string; name: string } {
        const dept = student.departments ?? student.departements ?? student.department;
        if (Array.isArray(dept) && dept.length > 0) {
            const first = dept[0];
            if (typeof first === 'object' && first !== null) {
                return { id: first.$id || '', name: first.departmentName || first.name || first.$id || '' };
            }
            return { id: String(first), name: String(first) };
        }
        if (typeof dept === 'object' && dept !== null) {
            return { id: dept.$id || '', name: dept.departmentName || dept.name || dept.$id || '' };
        }
        return { id: typeof dept === 'string' ? dept : '', name: typeof dept === 'string' ? dept : '' };
    }

    async getPlacementAnalytics(tenantId: string): Promise<PlacementAnalytics> {
        // Serve from Redis cache when available (15 min TTL)
        const cached = await cache.get<PlacementAnalytics>(analyticsCacheKey(tenantId));
        if (cached) return cached;

        // Use counts where possible instead of fetching entire collections
        const [totalStudents, placedStudents] = await Promise.all([
            safeCount(this.databaseId, env.COLLECTION_STUDENTS, [
                Query.equal('colleges', tenantId), Query.limit(1),
            ]),
            safeCount(this.databaseId, env.COLLECTION_STUDENTS, [
                Query.equal('colleges', tenantId), Query.equal('isPlaced', true), Query.limit(1),
            ]),
        ]);

        const placementPercentage = totalStudents > 0
            ? Math.round((placedStudents / totalStudents) * 1000) / 10
            : 0;

        // Department-wise stats — need to fetch students for grouping
        // Limit to a reasonable batch size with pagination
        const deptMap = new Map<string, { total: number; placed: number }>();
        let offset = 0;
        const batchSize = 200;
        let hasMore = true;

        while (hasMore) {
            let result;
            try {
                result = await databases.listDocuments(
                    this.databaseId,
                    env.COLLECTION_STUDENTS,
                    [
                        Query.equal('colleges', tenantId),
                        Query.limit(batchSize),
                        Query.offset(offset),
                        Query.orderDesc('$createdAt'),
                    ]
                );
            } catch {
                // If colleges attribute not queryable, try without tenant filter
                // This is a temporary fallback during schema migration
                break;
            }

            for (const student of result.documents) {
                const deptInfo = this.extractDeptInfo(student);
                const deptKey = deptInfo.name || 'Unknown';
                if (!deptMap.has(deptKey)) {
                    deptMap.set(deptKey, { total: 0, placed: 0 });
                }
                const stats = deptMap.get(deptKey)!;
                stats.total++;
                if ((student as any).isPlaced) stats.placed++;
            }

            offset += batchSize;
            hasMore = result.documents.length === batchSize;
        }

        const departmentStats = Array.from(deptMap.entries()).map(([department, stats]) => ({
            department,
            total: stats.total,
            placed: stats.placed,
            percentage: stats.total > 0 ? Math.round((stats.placed / stats.total) * 1000) / 10 : 0,
        }));

        // Drive conversion — paginate placement records to avoid hard limit(500) ceiling
        const driveConversion: PlacementAnalytics['driveConversion'] = [];
        try {
            const allRecords: any[] = [];
            let prOffset = 0;
            let prHasMore = true;
            while (prHasMore) {
                const batch = await databases.listDocuments(
                    this.databaseId,
                    env.COLLECTION_PLACEMENT_RECORDS,
                    [Query.equal('tenantId', tenantId), Query.limit(100), Query.offset(prOffset)]
                );
                allRecords.push(...batch.documents);
                prHasMore = batch.documents.length === 100;
                prOffset += 100;
            }
            const placementRecords = { documents: allRecords };

            // Group placements by driveId
            const driveGroups = new Map<string, { companyId: string; count: number }>();
            for (const record of placementRecords.documents) {
                const driveId = record.driveId as string;
                if (!driveId) continue;
                const existing = driveGroups.get(driveId);
                if (existing) {
                    existing.count++;
                } else {
                    driveGroups.set(driveId, {
                        companyId: (record.companyId as string) || '',
                        count: 1,
                    });
                }
            }

            // For each drive with placements, get application count and company name
            for (const [driveId, group] of driveGroups) {
                const [applied, companyName] = await Promise.all([
                    safeCount(this.databaseId, env.COLLECTION_APPLICATIONS, [
                        Query.equal('tenantId', tenantId),
                        Query.equal('driveId', driveId),
                        Query.limit(1),
                    ]),
                    (async () => {
                        if (!group.companyId) return 'Unknown';
                        try {
                            const company = await databases.getDocument(
                                this.databaseId,
                                env.COLLECTION_COMPANIES,
                                group.companyId
                            );
                            return (company.name as string) || 'Unknown';
                        } catch {
                            return 'Unknown';
                        }
                    })(),
                ]);

                driveConversion.push({
                    driveId,
                    company: companyName,
                    applied,
                    selected: group.count,
                    rate: applied > 0 ? Math.round((group.count / applied) * 10000) / 100 : 0,
                });
            }
        } catch {
            // Placement records collection might not exist yet
        }

        const result: PlacementAnalytics = {
            placementPercentage,
            totalStudents,
            placedStudents,
            departmentStats,
            driveConversion,
        };

        // Store in Redis for subsequent requests
        await cache.set(analyticsCacheKey(tenantId), result, ANALYTICS_CACHE_TTL);

        return result;
    }
}

export const analyticsService = new AnalyticsService();
