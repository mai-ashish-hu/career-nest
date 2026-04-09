import { databases } from '../config/appwrite';
import { env } from '../config/env';
import { ID, Query } from 'node-appwrite';
import { NotFoundError } from '../utils/errors';
import { CreateDriveInput, UpdateDriveInput } from '@careernest/shared';
import { companyService } from './company.service';

function extractLinkedCompanyId(companyRef: unknown): string | null {
    if (!companyRef) return null;
    if (Array.isArray(companyRef)) {
        const first = companyRef[0];
        if (!first) return null;
        if (typeof first === 'string') return first;
        if (typeof first === 'object' && first !== null && '$id' in first) {
            return String(first.$id);
        }
        return null;
    }
    if (typeof companyRef === 'string') return companyRef;
    if (typeof companyRef === 'object' && companyRef !== null && '$id' in companyRef) {
        return String(companyRef.$id);
    }
    return null;
}

export class DriveService {
    private readonly databaseId = env.APPWRITE_DATABASE_ID;
    private readonly collectionId = env.COLLECTION_DRIVES;

    async create(tenantId: string, data: CreateDriveInput) {
        await companyService.getById(data.companies, null);

        const drive = await databases.createDocument(
            this.databaseId,
            this.collectionId,
            ID.unique(),
            {
                tenantId,
                colleges: tenantId,
                companies: data.companies,
                title: data.title,
                status: data.status || 'open',
                jobLevel: data.jobLevel,
                jobType: data.jobType,
                experience: data.experience,
                ctcPeriod: data.ctcPeriod,
                location: data.location,
                vacancies: data.vacancies,
                description: data.description || '',
                salary: data.salary,
                deadline: data.deadline,
                department: data.department,
                studyingYear: data.studyingYear,
                ...(data.externalLink ? { externalLink: data.externalLink } : {}),
                CGPA: data.CGPA,
                Backlogs: data.Backlogs,
            }
        );

        return drive;
    }

    async getById(driveId: string, tenantId?: string | null, companyId?: string | null) {
        try {
            const drive = await databases.getDocument(this.databaseId, this.collectionId, driveId);
            const linkedCompanyId = extractLinkedCompanyId((drive as any).companies);

            // Verify the drive belongs to this tenant (colleges relationship or tenantId string)
            if (tenantId) {
                const colleges = (drive as any).colleges;
                const directMatch =
                    (drive as any).tenantId === tenantId ||
                    (Array.isArray(colleges) && colleges.some((c: any) => (c.$id || c) === tenantId)) ||
                    (colleges && (colleges.$id || colleges) === tenantId);

                if (!directMatch) {
                    // Fallback: verify via the linked company's tenant membership
                    if (linkedCompanyId) {
                        await companyService.getById(linkedCompanyId, tenantId).catch(() => {
                            throw new NotFoundError('Drive');
                        });
                    } else {
                        throw new NotFoundError('Drive');
                    }
                }
            }

            if (companyId && linkedCompanyId !== companyId) {
                throw new NotFoundError('Drive');
            }

            return drive;
        } catch {
            throw new NotFoundError('Drive');
        }
    }

    async list(tenantId: string, page: number, limit: number, filters: { companyId?: string } = {}) {
        // Build base queries — pagination applied at the DB level (no in-memory slicing)
        const base: string[] = [
            Query.limit(limit),
            Query.offset((page - 1) * limit),
            Query.orderDesc('$createdAt'),
        ];

        if (filters.companyId) {
            base.push(Query.equal('companies', filters.companyId));
        }

        // Primary: colleges relationship (canonical schema)
        try {
            const result = await databases.listDocuments(this.databaseId, this.collectionId, [
                Query.equal('colleges', tenantId),
                ...base,
            ]);
            return { drives: result.documents, total: result.total };
        } catch { /* fall through */ }

        // Fallback: tenantId string field (legacy schema)
        try {
            const result = await databases.listDocuments(this.databaseId, this.collectionId, [
                Query.equal('tenantId', tenantId),
                ...base,
            ]);
            return { drives: result.documents, total: result.total };
        } catch {
            return { drives: [], total: 0 };
        }
    }

    async listForCompany(tenantId: string, companyId: string, page: number, limit: number) {
        return this.list(tenantId, page, limit, { companyId });
    }

    async update(driveId: string, tenantId: string, data: UpdateDriveInput, companyId?: string | null) {
        await this.getById(driveId, tenantId, companyId);

        const updateData: Record<string, unknown> = {};
        if (data.title !== undefined) updateData.title = data.title;
        if (data.status !== undefined) updateData.status = data.status;
        if (data.jobLevel !== undefined) updateData.jobLevel = data.jobLevel;
        if (data.jobType !== undefined) updateData.jobType = data.jobType;
        if (data.experience !== undefined) updateData.experience = data.experience;
        if (data.ctcPeriod !== undefined) updateData.ctcPeriod = data.ctcPeriod;
        if (data.location !== undefined) updateData.location = data.location;
        if (data.vacancies !== undefined) updateData.vacancies = data.vacancies;
        if (data.description !== undefined) updateData.description = data.description;
        if (data.salary !== undefined) updateData.salary = data.salary;
        if (data.deadline !== undefined) updateData.deadline = data.deadline;
        if (data.department !== undefined) updateData.department = data.department;
        if (data.studyingYear !== undefined) updateData.studyingYear = data.studyingYear;
        if (data.externalLink !== undefined) updateData.externalLink = data.externalLink;
        if (data.CGPA !== undefined) updateData.CGPA = data.CGPA;
        if (data.Backlogs !== undefined) updateData.Backlogs = data.Backlogs;

        return await databases.updateDocument(this.databaseId, this.collectionId, driveId, updateData);
    }

    /**
     * Permanently deletes a drive document after verifying tenant/company ownership.
     *
     * NOTE: Cascade deletion of applications is intentionally not performed here.
     * Existing application documents referencing this driveId will remain in the
     * database but will no longer be able to resolve drive details. If cascade
     * deletion is required in the future, add it here before the deleteDocument call.
     */
    async delete(driveId: string, tenantId: string, companyId?: string | null) {
        await this.getById(driveId, tenantId, companyId);
        await databases.deleteDocument(this.databaseId, this.collectionId, driveId);
    }
}

export const driveService = new DriveService();
