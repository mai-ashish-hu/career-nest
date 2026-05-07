import { databases } from '../config/appwrite';
import { env } from '../config/env';
import { ID, Query } from 'node-appwrite';
import { NotFoundError } from '../utils/errors';
import { InterviewAvailability, InterviewAvailabilityRoleScope, InterviewAvailabilityType } from '@careernest/shared';

export interface CreateInterviewAvailabilityInput {
    tenantId: string;
    companyId?: string;
    userId?: string;
    externalEmail?: string;
    roleScope: InterviewAvailabilityRoleScope;
    availabilityType: InterviewAvailabilityType;
    weekday?: number;
    date?: string;
    startMinute: number;
    endMinute: number;
    timezone: string;
    effectiveFrom?: string;
    effectiveTo?: string;
    capacity?: number;
    source: 'manual' | 'calendar_import' | 'default_policy' | 'bulk_upload';
    availabilityRulesJson?: string;
    updatedBy: string;
}

export class InterviewAvailabilityService {
    private readonly databaseId = env.APPWRITE_DATABASE_ID;
    private readonly collectionId = env.COLLECTION_INTERVIEW_AVAILABILITY;

    async create(data: CreateInterviewAvailabilityInput) {
        const availabilityId = ID.unique();
        const availability = await databases.createDocument(this.databaseId, this.collectionId, availabilityId, {
            tenantId: data.tenantId,
            companyId: data.companyId || '',
            userId: data.userId || '',
            externalEmail: data.externalEmail || '',
            roleScope: data.roleScope,
            availabilityType: data.availabilityType,
            weekday: data.weekday ?? null,
            date: data.date || '',
            startMinute: data.startMinute,
            endMinute: data.endMinute,
            timezone: data.timezone,
            effectiveFrom: data.effectiveFrom || '',
            effectiveTo: data.effectiveTo || '',
            capacity: data.capacity ?? 1,
            status: 'active',
            source: data.source,
            availabilityRulesJson: data.availabilityRulesJson || '',
            updatedBy: data.updatedBy,
        });
        return availability as unknown as InterviewAvailability;
    }

    async getById(id: string, tenantId?: string) {
        try {
            const availability = await databases.getDocument(this.databaseId, this.collectionId, id) as unknown as InterviewAvailability;
            if (tenantId && availability.tenantId !== tenantId) {
                throw new NotFoundError('Interview availability');
            }
            return availability;
        } catch {
            throw new NotFoundError('Interview availability');
        }
    }

    async listByTenant(tenantId: string, page: number, limit: number) {
        const result = await databases.listDocuments(this.databaseId, this.collectionId, [
            Query.equal('tenantId', tenantId),
            Query.limit(limit),
            Query.offset((page - 1) * limit),
            Query.orderDesc('$createdAt'),
        ]);
        return { availabilities: result.documents as unknown as InterviewAvailability[], total: result.total };
    }

    async disable(id: string, tenantId: string) {
        const availability = await this.getById(id, tenantId);
        return await databases.updateDocument(this.databaseId, this.collectionId, id, {
            status: 'disabled',
            updatedBy: availability.updatedBy,
        } as unknown as Record<string, unknown>) as unknown as InterviewAvailability;
    }
}

export const interviewAvailabilityService = new InterviewAvailabilityService();