import { InterviewAnalyticsSnapshotType, InterviewAnalyticsSnapshot } from '@careernest/shared';
import { databases } from '../config/appwrite';
import { env } from '../config/env';
import { Query } from 'node-appwrite';

export class InterviewAnalyticsService {
    private readonly databaseId = env.APPWRITE_DATABASE_ID;
    private readonly collectionId = env.COLLECTION_INTERVIEW_ANALYTICS_SNAPSHOTS;

    /**
     * Get funnel data (daily snapshots with pipeline/round/interview/feedback counts)
     */
    async getFunnel(tenantId: string, companyId?: string) {
        const queries = [
            Query.equal('tenantId', tenantId),
            Query.equal('snapshotType', 'daily'),
            Query.orderDesc('metricDate'),
            Query.limit(30), // Last 30 days
        ];

        if (companyId) {
            queries.push(Query.equal('companyId', companyId));
        }

        const result = await databases.listDocuments(this.databaseId, this.collectionId, queries);

        return {
            snapshotType: 'daily' as InterviewAnalyticsSnapshotType,
            data: result.documents.map((doc: any) => ({
                metricDate: doc.metricDate,
                metrics: JSON.parse(doc.metricsJson || '{}'),
                generatedAt: doc.generatedAt,
            })),
        };
    }

    /**
     * Get round summary analytics
     */
    async getRounds(tenantId: string, companyId?: string) {
        const queries = [
            Query.equal('tenantId', tenantId),
            Query.equal('snapshotType', 'round_summary'),
            Query.orderDesc('metricDate'),
            Query.limit(30),
        ];

        if (companyId) {
            queries.push(Query.equal('companyId', companyId));
        }

        const result = await databases.listDocuments(this.databaseId, this.collectionId, queries);

        return {
            snapshotType: 'round_summary' as InterviewAnalyticsSnapshotType,
            data: result.documents.map((doc: any) => ({
                metricDate: doc.metricDate,
                metrics: JSON.parse(doc.metricsJson || '{}'),
                dimensions: JSON.parse(doc.dimensionsJson || '{}'),
                generatedAt: doc.generatedAt,
            })),
        };
    }

    /**
     * Get interviewer performance analytics
     */
    async getInterviewers(tenantId: string, companyId?: string) {
        const queries = [
            Query.equal('tenantId', tenantId),
            Query.equal('snapshotType', 'interviewer_summary'),
            Query.orderDesc('metricDate'),
            Query.limit(30),
        ];

        if (companyId) {
            queries.push(Query.equal('companyId', companyId));
        }

        const result = await databases.listDocuments(this.databaseId, this.collectionId, queries);

        return {
            snapshotType: 'interviewer_summary' as InterviewAnalyticsSnapshotType,
            data: result.documents.map((doc: any) => ({
                metricDate: doc.metricDate,
                metrics: JSON.parse(doc.metricsJson || '{}'),
                dimensions: JSON.parse(doc.dimensionsJson || '{}'),
                generatedAt: doc.generatedAt,
            })),
        };
    }

    /**
     * Get time-to-hire metrics (weekly aggregates)
     */
    async getTimeToHire(tenantId: string, companyId?: string) {
        const queries = [
            Query.equal('tenantId', tenantId),
            Query.equal('snapshotType', 'weekly'),
            Query.orderDesc('metricDate'),
            Query.limit(13), // Last 13 weeks
        ];

        if (companyId) {
            queries.push(Query.equal('companyId', companyId));
        }

        const result = await databases.listDocuments(this.databaseId, this.collectionId, queries);

        return {
            snapshotType: 'weekly' as InterviewAnalyticsSnapshotType,
            data: result.documents.map((doc: any) => ({
                metricDate: doc.metricDate,
                periodStart: doc.periodStart,
                periodEnd: doc.periodEnd,
                metrics: JSON.parse(doc.metricsJson || '{}'),
                generatedAt: doc.generatedAt,
            })),
        };
    }

    /**
     * Get all snapshots for a given type within date range
     */
    async getSnapshotsByType(
        tenantId: string,
        snapshotType: InterviewAnalyticsSnapshotType,
        companyId?: string,
        startDate?: string,
        endDate?: string
    ) {
        const queries = [
            Query.equal('tenantId', tenantId),
            Query.equal('snapshotType', snapshotType),
            Query.orderDesc('metricDate'),
            Query.limit(100),
        ];

        if (companyId) {
            queries.push(Query.equal('companyId', companyId));
        }

        if (startDate) {
            queries.push(Query.greaterThanEqual('metricDate', startDate));
        }

        if (endDate) {
            queries.push(Query.lessThanEqual('metricDate', endDate));
        }

        const result = await databases.listDocuments(this.databaseId, this.collectionId, queries);

        return result.documents.map((doc: any) => ({
            id: doc.$id,
            metricDate: doc.metricDate,
            periodStart: doc.periodStart,
            periodEnd: doc.periodEnd,
            metrics: JSON.parse(doc.metricsJson || '{}'),
            dimensions: JSON.parse(doc.dimensionsJson || '{}'),
            generatedAt: doc.generatedAt,
        }));
    }
}

export const interviewAnalyticsService = new InterviewAnalyticsService();