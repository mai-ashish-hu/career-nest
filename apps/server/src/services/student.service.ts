import { databases, users as appwriteUsers } from '../config/appwrite';
import { env } from '../config/env';
import { Query } from 'node-appwrite';
import { NotFoundError, ValidationError, ServiceUnavailableError } from '../utils/errors';
import { CreateStudentInput, UpdateStudentInput } from '@careernest/shared';


/**
 * Compute the current academic year from enrollment year.
 * 4-year degree: diff 0-1 = 1st, 2 = 2nd, 3 = 3rd, 4 = 4th, >4 = graduate.
 */
function computeCurrentYear(enrollmentYear: number): string {
    const diff = new Date().getFullYear() - enrollmentYear;
    if (diff > 4) return 'graduate';
    if (diff === 4) return '4th';
    if (diff === 3) return '3rd';
    if (diff === 2) return '2nd';
    return '1st';
}

/**
 * Extract tenantId from a colleges relationship field.
 * Handles: array of objects [{$id}], array of strings, single object, or string.
 */
function extractTenantId(colleges: unknown): string | null {
    if (!colleges) return null;
    if (Array.isArray(colleges) && colleges.length > 0) {
        const first = colleges[0];
        return typeof first === 'string' ? first : (first?.$id ?? null);
    }
    if (typeof colleges === 'object' && colleges !== null) {
        return (colleges as any).$id ?? null;
    }
    if (typeof colleges === 'string') return colleges;
    return null;
}

export class StudentService {
    private readonly databaseId = env.APPWRITE_DATABASE_ID;
    private readonly collectionId = env.COLLECTION_STUDENTS;
    private readonly tenantContextCache = new Map<string, { tenantDocId: string; tag: string; collegeId?: string }>();

    private async resolveTenantContext(tenantRef: string): Promise<{ tenantDocId: string; tag: string; collegeId?: string }> {
        const cached = this.tenantContextCache.get(tenantRef);
        if (cached) return cached;

        const trimmedRef = tenantRef.trim();
        let tenant: any | null = null;

        // Try direct document ID
        try {
            tenant = await databases.getDocument(this.databaseId, env.COLLECTION_TENANTS, trimmedRef);
        } catch (error) {
            this.rethrowIfConnectivityError(error);
        }

        // Fallback: collegeId
        if (!tenant) {
            try {
                const byCollegeId = await databases.listDocuments(this.databaseId, env.COLLECTION_TENANTS, [
                    Query.equal('collegeId', trimmedRef),
                    Query.limit(1),
                ]);
                if (byCollegeId.total > 0) tenant = byCollegeId.documents[0];
            } catch (error) {
                this.rethrowIfConnectivityError(error);
            }
        }

        // Fallback: tag
        if (!tenant) {
            try {
                const byTag = await databases.listDocuments(this.databaseId, env.COLLECTION_TENANTS, [
                    Query.equal('tag', trimmedRef.toLowerCase()),
                    Query.limit(1),
                ]);
                if (byTag.total > 0) tenant = byTag.documents[0];
            } catch (error) {
                this.rethrowIfConnectivityError(error);
            }
        }

        if (!tenant) {
            throw new NotFoundError('Tenant');
        }

        const tag = String(tenant.tag || '').trim().toLowerCase();
        if (!tag) {
            throw new ValidationError('College tag is not configured. Please set the `tag` field in the college document.');
        }

        const context = {
            tenantDocId: String(tenant.$id || ''),
            tag,
            collegeId: typeof tenant.collegeId === 'string' ? tenant.collegeId : undefined,
        };

        if (!context.tenantDocId) throw new NotFoundError('Tenant');

        // Cache all known references
        this.tenantContextCache.set(context.tenantDocId, context);
        this.tenantContextCache.set(trimmedRef, context);
        if (context.collegeId) this.tenantContextCache.set(context.collegeId, context);

        return context;
    }

    private buildTenantIdAliases(tenantRef: string, context?: { tenantDocId: string; collegeId?: string }): Set<string> {
        const aliases = new Set<string>();
        const trimmedRef = tenantRef.trim();
        if (trimmedRef) aliases.add(trimmedRef);
        if (context?.tenantDocId) aliases.add(context.tenantDocId);
        if (context?.collegeId) aliases.add(context.collegeId);
        return aliases;
    }

    private isAppwriteConnectivityError(error: unknown): boolean {
        const message = String((error as any)?.message || (error as any)?.response?.message || '');
        const cause = (error as any)?.cause;
        const causeMessage = String(cause?.message || '');
        const causeCode = String(cause?.code || '');

        return message.includes('fetch failed')
            || ['EAI_AGAIN', 'ENOTFOUND', 'ECONNREFUSED', 'ETIMEDOUT'].includes(causeCode)
            || causeMessage.includes('EAI_AGAIN')
            || causeMessage.includes('ENOTFOUND');
    }

    private rethrowIfConnectivityError(error: unknown): void {
        if (this.isAppwriteConnectivityError(error)) {
            throw new ServiceUnavailableError('Unable to reach Appwrite right now. Please retry in a moment.');
        }
    }

    /**
     * Check whether a student document belongs to a given tenant.
     * Uses colleges relationship as primary, tenantId string as fallback.
     */
    private belongsToTenant(doc: any, tenantIds: Set<string>): boolean {
        const collegesTenantId = extractTenantId(doc.colleges);
        if (collegesTenantId && tenantIds.has(collegesTenantId)) return true;
        if (doc.tenantId && tenantIds.has(doc.tenantId)) return true;
        return false;
    }

    async create(tenantId: string, data: CreateStudentInput) {
        const tenantContext = await this.resolveTenantContext(tenantId);
        const studentId = data.studentId.trim();
        if (!studentId) throw new ValidationError('Student ID is required');

        // Step 1: Create Appwrite Auth user (userId = PRN)
        try {
            await appwriteUsers.create(
                studentId,
                data.email,
                undefined, // phone
                data.password,
                data.name,
            );
            // Add 'student' label so role resolution works
            await appwriteUsers.updateLabels(studentId, ['student']);
        } catch (error: any) {
            const msg = error?.message || error?.response?.message || '';
            if (!msg.includes('already exists')) {
                throw error;
            }
            // User already exists in Auth — continue to create DB document
        }

        // Step 2: Create student document (NO password stored)
        const payload: Record<string, unknown> = {
            name: data.name,
            email: data.email,
            enrollmentYear: data.enrollmentYear,
            currentYear: computeCurrentYear(data.enrollmentYear),
            phoneNumber: data.phoneNumber,
            address: data.address,
            tenantId: tenantContext.tenantDocId,
            colleges: tenantContext.tenantDocId,
        };

        // Set department relationship (many-to-one expects a single document ID)
        if (data.department) {
            payload.departments = data.department;
        }

        try {
            return await databases.createDocument(this.databaseId, this.collectionId, studentId, payload);
        } catch (error: any) {
            // If 'departments' attribute not found, try legacy 'departements'
            if (data.department && this.isUnknownAttributeError(error, 'departments')) {
                delete payload.departments;
                payload.departements = data.department;
                return await databases.createDocument(this.databaseId, this.collectionId, studentId, payload);
            }
            throw error;
        }
    }

    async bulkCreate(tenantId: string, students: CreateStudentInput[]) {
        const tenantContext = await this.resolveTenantContext(tenantId);
        const results: { success: any[]; failed: { email: string; error: string }[] } = {
            success: [],
            failed: [],
        };

        for (const data of students) {
            try {
                const studentId = data.studentId.trim();
                if (!studentId) throw new ValidationError('Student ID is required');

                // Step 1: Create Appwrite Auth user (userId = PRN)
                try {
                    await appwriteUsers.create(
                        studentId,
                        data.email,
                        undefined, // phone
                        data.password,
                        data.name,
                    );
                    await appwriteUsers.updateLabels(studentId, ['student']);
                } catch (error: any) {
                    const msg = error?.message || error?.response?.message || '';
                    if (!msg.includes('already exists')) {
                        throw error;
                    }
                }

                // Step 2: Create student document (NO password stored)
                const payload: Record<string, unknown> = {
                    name: data.name,
                    email: data.email,
                    enrollmentYear: data.enrollmentYear,
                    currentYear: computeCurrentYear(data.enrollmentYear),
                    phoneNumber: data.phoneNumber,
                    address: data.address,
                    tenantId: tenantContext.tenantDocId,
                    colleges: tenantContext.tenantDocId,
                };

                if (data.department) {
                    payload.departments = data.department;
                }

                try {
                    const student = await databases.createDocument(this.databaseId, this.collectionId, studentId, payload);
                    results.success.push(student);
                } catch (error: any) {
                    if (data.department && this.isUnknownAttributeError(error, 'departments')) {
                        delete payload.departments;
                        payload.departements = data.department;
                        const student = await databases.createDocument(this.databaseId, this.collectionId, studentId, payload);
                        results.success.push(student);
                    } else {
                        throw error;
                    }
                }
            } catch (err: any) {
                results.failed.push({
                    email: data.email || data.studentId.trim(),
                    error: err?.message || 'Unknown error',
                });
            }
        }

        return results;
    }

    async getByUserId(userId: string, tenantId?: string | null, email?: string) {
        let doc: any = null;

        // 1. Try document ID lookup
        try {
            doc = await databases.getDocument(this.databaseId, this.collectionId, userId);
        } catch (err: any) {
            if (err?.code !== 404 && err?.type !== 'document_not_found') throw err;
        }

        // 2. Fallback: email lookup
        if (!doc && email) {
            try {
                const docs = await databases.listDocuments(this.databaseId, this.collectionId, [
                    Query.equal('email', email),
                    Query.limit(1),
                ]);
                if (docs.total > 0) doc = docs.documents[0];
            } catch (err: any) {
                if (err?.code !== 400) throw err; // 400 = attribute might not exist
            }
        }

        if (!doc) throw new NotFoundError('Student profile');

        // 3. Verify tenant membership
        if (tenantId) {
            const tenantContext = await this.resolveTenantContext(tenantId).catch(() => undefined);
            const tenantIds = this.buildTenantIdAliases(tenantId, tenantContext);
            if (!this.belongsToTenant(doc, tenantIds)) {
                throw new NotFoundError('Student profile');
            }
        }

        return doc;
    }

    async getById(studentDocId: string, tenantId?: string | null) {
        try {
            const student = await databases.getDocument(this.databaseId, this.collectionId, studentDocId);

            if (tenantId) {
                const tenantContext = await this.resolveTenantContext(tenantId).catch(() => undefined);
                const tenantIds = this.buildTenantIdAliases(tenantId, tenantContext);
                if (!this.belongsToTenant(student as any, tenantIds)) {
                    throw new NotFoundError('Student');
                }
            }

            return student;
        } catch {
            throw new NotFoundError('Student');
        }
    }

    async list(tenantId: string, page: number, limit: number, filters: { department?: string } = {}) {
        const tenantContext = await this.resolveTenantContext(tenantId).catch(() => undefined);
        const tenantDocId = tenantContext?.tenantDocId || tenantId;

        // Build base queries with DB-level pagination (no in-memory slicing)
        const baseQueries: string[] = [
            Query.limit(limit),
            Query.offset((page - 1) * limit),
            Query.orderDesc('$createdAt'),
        ];

        if (filters.department) {
            // Try canonical 'departments' attribute first
            baseQueries.push(Query.equal('departments', filters.department));
        }

        // Primary path: colleges relationship (canonical schema)
        try {
            const result = await databases.listDocuments(this.databaseId, this.collectionId, [
                Query.equal('colleges', tenantDocId),
                ...baseQueries,
            ]);
            return { students: result.documents, total: result.total };
        } catch { /* fall through to legacy path */ }

        // Fallback: departements (legacy typo) with colleges
        if (filters.department) {
            const legacyQueries = baseQueries.filter((q) => !q.includes('"departments"'));
            try {
                const result = await databases.listDocuments(this.databaseId, this.collectionId, [
                    Query.equal('colleges', tenantDocId),
                    Query.equal('departements', filters.department),
                    ...legacyQueries.filter((q) => !q.includes('"departements"')),
                ]);
                return { students: result.documents, total: result.total };
            } catch { /* fall through */ }
        }

        // Last resort: tenantId string field (very old schema)
        try {
            const queries = baseQueries.filter((q) => !q.includes('"departments"') && !q.includes('"departements"'));
            const result = await databases.listDocuments(this.databaseId, this.collectionId, [
                Query.equal('tenantId', tenantDocId),
                ...queries,
            ]);
            return { students: result.documents, total: result.total };
        } catch {
            return { students: [], total: 0 };
        }
    }

    async listByIds(_tenantId: string, page: number, limit: number, ids: string[]) {
        if (ids.length === 0) {
            return { students: [], total: 0 };
        }

        // Batch fetch all requested IDs in a single query (no serial loop)
        // Appwrite supports $id IN [...] via Query.equal('$id', [...])
        const uniqueIds = [...new Set(ids)].slice(0, 100); // cap at 100 per Appwrite IN query limits

        try {
            const result = await databases.listDocuments(this.databaseId, this.collectionId, [
                Query.equal('$id', uniqueIds),
                Query.limit(limit),
                Query.offset((page - 1) * limit),
            ]);
            return { students: result.documents, total: result.total };
        } catch {
            return { students: [], total: 0 };
        }
    }

    async update(studentDocId: string, tenantId: string, data: UpdateStudentInput) {
        await this.getById(studentDocId, tenantId);

        const updateData: Record<string, unknown> = {};
        if (data.department !== undefined) updateData.departments = data.department;
        if (data.enrollmentYear !== undefined) updateData.enrollmentYear = data.enrollmentYear;
        if (data.phoneNumber !== undefined) updateData.phoneNumber = data.phoneNumber;
        if (data.address !== undefined) updateData.address = data.address;

        try {
            return await databases.updateDocument(this.databaseId, this.collectionId, studentDocId, updateData);
        } catch (error: any) {
            // Fallback for legacy 'departements' field
            if (data.department !== undefined && this.isUnknownAttributeError(error, 'departments')) {
                updateData.departements = updateData.departments;
                delete updateData.departments;
                return await databases.updateDocument(this.databaseId, this.collectionId, studentDocId, updateData);
            }
            throw error;
        }
    }

    private isUnknownAttributeError(error: any, attr: string): boolean {
        const message = error?.response?.message || error?.message || '';
        return typeof message === 'string' && message.includes(`Unknown attribute: "${attr}"`);
    }
}

export const studentService = new StudentService();
