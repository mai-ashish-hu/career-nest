import { databases } from '../config/appwrite';
import { env } from '../config/env';
import logger from '../config/logger';
import { ID, Query } from 'node-appwrite';
import { NotFoundError, ConflictError } from '../utils/errors';
import { ApplicationStage } from '@careernest/shared';
import { scoringService } from './scoring.service';
import { driveService } from './drive.service';
import { jobQueue } from '../jobs/queue';

export class ApplicationService {
    private readonly databaseId = env.APPWRITE_DATABASE_ID;
    private readonly collectionId = env.COLLECTION_APPLICATIONS;

    public async getStudentIdsForDepartment(tenantId: string, departmentId: string): Promise<string[]> {
        if (!departmentId) return [];

        // Query by canonical 'departments' relationship with tenant filter
        try {
            const result = await databases.listDocuments(this.databaseId, env.COLLECTION_STUDENTS, [
                Query.equal('colleges', tenantId),
                Query.equal('departments', departmentId),
                Query.limit(200), // reasonable upper bound per department
                Query.select(['$id']),
            ]);
            return result.documents.map((doc: any) => doc.$id as string);
        } catch { /* fall through */ }

        // Fallback: legacy 'departements' typo
        try {
            const result = await databases.listDocuments(this.databaseId, env.COLLECTION_STUDENTS, [
                Query.equal('colleges', tenantId),
                Query.equal('departements', departmentId),
                Query.limit(200),
                Query.select(['$id']),
            ]);
            return result.documents.map((doc: any) => doc.$id as string);
        } catch {
            return [];
        }
    }

    async create(tenantId: string, studentId: string, driveId: string, formData: Record<string, unknown> = {}) {
        // Check for duplicate application
        const existing = await databases.listDocuments(this.databaseId, this.collectionId, [
            Query.equal('tenantId', tenantId),
            Query.equal('driveId', driveId),
            Query.equal('studentId', studentId),
            Query.limit(1),
        ]);

        if (existing.total > 0) {
            throw new ConflictError('You have already applied to this drive');
        }

        // Get drive — driveService.getById verifies tenant ownership via company relationship
        const drive = await driveService.getById(driveId, tenantId);

        // Check drive status (only block if status is explicitly non-open)
        if (drive.status && drive.status !== 'open') {
            throw new ConflictError('This drive is not currently accepting applications');
        }

        // Check deadline
        if (new Date(drive.deadline as string) < new Date()) {
            throw new ConflictError('Application deadline has passed');
        }

        // Create application
        const application = await databases.createDocument(
            this.databaseId,
            this.collectionId,
            ID.unique(),
            {
                tenantId,
                driveId,
                studentId,
                stage: 'applied',
                appliedAt: new Date().toISOString(),
                phoneNumber: (formData.phoneNumber as string) || '',
                currentCity: (formData.currentCity as string) || '',
                degree: (formData.degree as string) || '',
                branch: (formData.branch as string) || '',
                academicYear: formData.academicYear ? Number(formData.academicYear) : null,
                graduationYear: formData.graduationYear ? Number(formData.graduationYear) : null,
                cgpa: (formData.cgpa as string) || null,
                hasBacklogs: formData.hasBacklogs === true || formData.hasBacklogs === 'true',
                backlogCount: formData.backlogCount ? Number(formData.backlogCount) : 0,
                skills: Array.isArray(formData.skills) && (formData.skills as string[]).length > 0
                    ? formData.skills
                    : null,
                coverLetter: (formData.coverLetter as string) || null,
                resumeFileId: (formData.resumeFileId as string) || null,
                agreedToTerms: true,
            }
        );

        // Persist optional related sections (fire-and-forget; failures don't block the application)
        this.createRelatedDocuments(application.$id, tenantId, formData).catch((err) =>
            logger.error({ applicationId: application.$id, err }, 'Failed to create related application documents')
        );

        return application;
    }

    private async createRelatedDocuments(applicationId: string, tenantId: string, formData: Record<string, unknown>) {
        const now = new Date().toISOString();
        const tasks: Promise<unknown>[] = [];

        const projects = Array.isArray(formData.projects) ? formData.projects as any[] : [];
        for (const proj of projects) {
            if (!proj.title) continue;
            tasks.push(
                databases.createDocument(this.databaseId, env.COLLECTION_APPLICATION_PROJECTS, ID.unique(), {
                    applicationId,
                    tenantId,
                    title: proj.title || '',
                    description: proj.description || '',
                    technologies: proj.technologies || '',
                    projectLink: proj.projectLink || '',
                    createdAt: now,
                } as Record<string, any>)
            );
        }

        const achievements = Array.isArray(formData.achievements) ? formData.achievements as any[] : [];
        for (const ach of achievements) {
            if (!ach.title) continue;
            tasks.push(
                databases.createDocument(this.databaseId, env.COLLECTION_APPLICATION_ACHIEVEMENTS, ID.unique(), {
                    applicationId,
                    tenantId,
                    title: ach.title || '',
                    description: ach.description || '',
                    date: ach.date || '',
                    createdAt: now,
                } as Record<string, any>)
            );
        }

        const experiences = Array.isArray(formData.experiences) ? formData.experiences as any[] : [];
        for (const exp of experiences) {
            if (!exp.companyName || !exp.role) continue;
            tasks.push(
                databases.createDocument(this.databaseId, env.COLLECTION_APPLICATION_EXPERIENCES, ID.unique(), {
                    applicationId,
                    tenantId,
                    companyName: exp.companyName || '',
                    role: exp.role || '',
                    description: exp.description || '',
                    startDate: exp.startDate || '',
                    endDate: exp.endDate || '',
                    createdAt: now,
                } as Record<string, any>)
            );
        }

        await Promise.allSettled(tasks);
    }

    async getById(applicationId: string, tenantId?: string | null) {
        try {
            const application = await databases.getDocument(this.databaseId, this.collectionId, applicationId);

            if (tenantId && application.tenantId !== tenantId) {
                throw new NotFoundError('Application');
            }

            return application;
        } catch {
            throw new NotFoundError('Application');
        }
    }

    async getByIdWithDetails(applicationId: string, tenantId?: string | null) {
        const application = await this.getById(applicationId, tenantId);

        const [projectsRes, achievementsRes, experiencesRes] = await Promise.allSettled([
            databases.listDocuments(this.databaseId, env.COLLECTION_APPLICATION_PROJECTS, [
                Query.equal('applicationId', applicationId),
                Query.limit(50),
            ]),
            databases.listDocuments(this.databaseId, env.COLLECTION_APPLICATION_ACHIEVEMENTS, [
                Query.equal('applicationId', applicationId),
                Query.limit(50),
            ]),
            databases.listDocuments(this.databaseId, env.COLLECTION_APPLICATION_EXPERIENCES, [
                Query.equal('applicationId', applicationId),
                Query.limit(50),
            ]),
        ]);

        return {
            ...application,
            projects: projectsRes.status === 'fulfilled' ? projectsRes.value.documents : [],
            achievements: achievementsRes.status === 'fulfilled' ? achievementsRes.value.documents : [],
            experiences: experiencesRes.status === 'fulfilled' ? experiencesRes.value.documents : [],
        };
    }

    async list(
        tenantId: string,
        page: number,
        limit: number,
        filters: { driveId?: string; studentId?: string; stage?: string; department?: string } = {}
    ) {
        let allowedStudentIds: string[] | null = null;

        if (filters.department) {
            allowedStudentIds = await this.getStudentIdsForDepartment(tenantId, filters.department);

            // No eligible students → return empty early
            if (!allowedStudentIds || allowedStudentIds.length === 0) {
                return { applications: [], total: 0 };
            }
        }

        const queries = [
            Query.equal('tenantId', tenantId),
            Query.limit(limit),
            Query.offset((page - 1) * limit),
            Query.orderDesc('appliedAt'),
        ];

        if (filters.driveId) queries.push(Query.equal('driveId', filters.driveId));
        if (filters.studentId) queries.push(Query.equal('studentId', filters.studentId));
        if (filters.stage) queries.push(Query.equal('stage', filters.stage));
        if (allowedStudentIds) queries.push(Query.equal('studentId', allowedStudentIds));

        const result = await databases.listDocuments(this.databaseId, this.collectionId, queries);

        // Enrich each application with basic student info (name, email, departmentName)
        const studentIds = [...new Set(
            result.documents.map((doc: any) => doc.studentId as string).filter(Boolean)
        )];

        const studentMap = new Map<string, { name: string; email: string; departmentName: string }>();
        if (studentIds.length > 0) {
            // Fetch each student document individually — Appwrite $id filter is unreliable
            await Promise.allSettled(
                studentIds.map(async (sid) => {
                    try {
                        const s = await databases.getDocument(this.databaseId, env.COLLECTION_STUDENTS, sid);
                        studentMap.set(sid, {
                            name: (s as any).name || '',
                            email: (s as any).email || '',
                            departmentName: (s as any).departmentName || (s as any).departements?.name || '',
                        });
                    } catch { /* student doc not found — skip */ }
                })
            );
        }

        const enriched = result.documents.map((doc: any) => {
            const student = studentMap.get(doc.studentId) || { name: '', email: '', departmentName: '' };
            return { ...doc, studentName: student.name, studentEmail: student.email, studentDepartment: student.departmentName };
        });

        return {
            applications: enriched,
            total: result.total,
        };
    }

    async updateStage(applicationId: string, tenantId: string, newStage: ApplicationStage, companyId?: string | null) {
        const application = await this.getById(applicationId, tenantId);

        if (companyId) {
            await driveService.getById(application.driveId as string, tenantId, companyId);
        }

        // Validate stage transition
        scoringService.validateStageTransition(
            application.stage as ApplicationStage,
            newStage
        );

        const updated = await databases.updateDocument(
            this.databaseId,
            this.collectionId,
            applicationId,
            { stage: newStage }
        );

        // If selected, create placement record
        if (newStage === 'selected') {
            await this.createPlacementRecord(tenantId, application);
        }

        // Queue stage-update email notification
        this.queueStageUpdateEmail(application, newStage).catch((err) =>
            logger.error({ applicationId, err, newStage }, 'Failed to queue stage update email')
        );

        return updated;
    }

    private async queueStageUpdateEmail(application: Record<string, unknown>, newStage: string) {
        try {
            const [student, drive] = await Promise.all([
                databases.getDocument(this.databaseId, env.COLLECTION_STUDENTS, application.studentId as string),
                databases.getDocument(this.databaseId, env.COLLECTION_DRIVES, application.driveId as string),
            ]);

            const companyRef = (drive as any).companies;
            const companyName = Array.isArray(companyRef)
                ? (companyRef[0]?.name || companyRef[0]?.companyName || 'Company')
                : (companyRef?.name || companyRef?.companyName || 'Company');

            const studentEmail = (student as any).email;
            const studentName = (student as any).name || 'Student';
            const driveName = (drive as any).jobRole || (drive as any).title || 'Drive';

            if (studentEmail) {
                await jobQueue.add('send-stage-update-email', {
                    studentEmail,
                    studentName,
                    driveName,
                    companyName,
                    newStage,
                });
            }
        } catch (err) {
            logger.error({ applicationId: application.$id, err, newStage }, 'Could not resolve stage update email data');
        }
    }

    private async createPlacementRecord(tenantId: string, application: Record<string, unknown>) {
        try {
            const drive = await databases.getDocument(
                this.databaseId,
                env.COLLECTION_DRIVES,
                application.driveId as string
            );

            // Extract company ID from the 'companies' relationship field
            const companyRef = (drive as any).companies;
            const companyId = Array.isArray(companyRef)
                ? (companyRef[0]?.$id || companyRef[0])
                : (companyRef?.$id || companyRef || null);

            await databases.createDocument(
                this.databaseId,
                env.COLLECTION_PLACEMENT_RECORDS,
                ID.unique(),
                {
                    tenantId,
                    studentId: application.studentId,
                    driveId: application.driveId,
                    companyId,
                    ctcOffered: drive.salary,          // drive uses 'salary', not 'CTC'
                    placedAt: new Date().toISOString(),
                }
            );

            // Update student isPlaced status (studentId is the student document ID)
            if (application.studentId) {
                await databases.updateDocument(
                    this.databaseId,
                    env.COLLECTION_STUDENTS,
                    application.studentId as string,
                    { isPlaced: true }
                );
            }
        } catch (error) {
            logger.error({ applicationId: application.$id, err: error }, 'Failed to create placement record');
        }
    }
}

export const applicationService = new ApplicationService();
