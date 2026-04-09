// Server-side (SSR/Node): use API_URL env var (can be docker-internal or public DO URL).
// Client-side (browser): always use the same-origin /api proxy route so portal
// cookies stay httpOnly and split deployments keep working without exposing
// bearer tokens to browser JavaScript.
const API_BASE = (() => {
    if (typeof window === 'undefined') {
        // Node.js / Remix SSR — server-to-server call
        return `${process.env.API_URL ?? ''}/api/v1`;
    }
    // Browser — go through the Remix proxy route on the same origin
    return '/api/v1';
})();

interface FetchOptions extends RequestInit { token?: string; }

/** Shape of every API response from the CareerNest server */
interface ApiResponseShape {
    success: boolean;
    data?: unknown;
    message?: string;
    error?: { code: string; message: string; details?: unknown[] };
}

async function apiFetch<T>(endpoint: string, options: FetchOptions = {}): Promise<T> {
    const { token, ...fetchOptions } = options;
    const headers: Record<string, string> = { 'Content-Type': 'application/json', ...options.headers as Record<string, string> };
    if (token) headers['Authorization'] = `Bearer ${token}`;
    const url = `${API_BASE}${endpoint}`;
    // In the browser, include credentials so session cookies are forwarded
    // through the proxy. This allows API calls without explicit bearer tokens.
    const credentials = typeof window !== 'undefined' ? 'same-origin' as const : undefined;
    const response = await fetch(url, { ...fetchOptions, headers, credentials });
    let data: ApiResponseShape;
    try {
        data = await response.json() as ApiResponseShape;
    } catch {
        throw new ApiClientError(
            `Server returned non-JSON response (HTTP ${response.status})`,
            'INVALID_RESPONSE',
            response.status,
        );
    }
    if (!response.ok) throw new ApiClientError(data?.error?.message || 'An error occurred', data?.error?.code || 'UNKNOWN', response.status, data?.error?.details);
    return data as unknown as T;
}

export class ApiClientError extends Error {
    constructor(message: string, public code: string, public status: number, public details?: unknown[]) { super(message); }
}

export const api = {
    auth: {
        login: (email: string, password: string) => apiFetch('/auth/login', { method: 'POST', body: JSON.stringify({ email, password }) }),
        logout: (token: string) => apiFetch('/auth/logout', { method: 'POST', token }),
        me: (token: string) => apiFetch('/auth/me', { token }),
    },
    tenants: {
        list: (token: string, params?: string) => apiFetch(`/tenants${params ? `?${params}` : ''}`, { token }),
        getById: (token: string, id: string) => apiFetch(`/tenants/${id}`, { token }),
        create: (token: string, data: unknown) => apiFetch('/tenants', { method: 'POST', body: JSON.stringify(data), token }),
        update: (token: string, id: string, data: unknown) => apiFetch(`/tenants/${id}`, { method: 'PATCH', body: JSON.stringify(data), token }),
        delete: (token: string, id: string) => apiFetch(`/tenants/${id}`, { method: 'DELETE', token }),
        getTeamMembers: (token: string, id: string) => apiFetch(`/tenants/${id}/team`, { token }),
        listDepartments: (token: string, id: string) => apiFetch(`/tenants/${id}/departments`, { token }),
        createDepartment: (token: string, id: string, data: unknown) => apiFetch(`/tenants/${id}/departments`, { method: 'POST', body: JSON.stringify(data), token }),
        deleteDepartment: (token: string, id: string, departmentId: string) => apiFetch(`/tenants/${id}/departments/${departmentId}`, { method: 'DELETE', token }),
        listStudents: (token: string, id: string, params?: string) => apiFetch(`/tenants/${id}/students${params ? `?${params}` : ''}`, { token }),
    },
    companies: {
        list: (token: string, params?: string) => apiFetch(`/companies${params ? `?${params}` : ''}`, { token }),
        getById: (token: string, id: string) => apiFetch(`/companies/${id}`, { token }),
        create: (token: string, data: unknown) => apiFetch('/companies', { method: 'POST', body: JSON.stringify(data), token }),
        update: (token: string, id: string, data: unknown) => apiFetch(`/companies/${id}`, { method: 'PATCH', body: JSON.stringify(data), token }),
        delete: (token: string, id: string) => apiFetch(`/companies/${id}`, { method: 'DELETE', token }),
    },
    drives: {
        list: (token: string, params?: string) => apiFetch(`/drives${params ? `?${params}` : ''}`, { token }),
        getById: (token: string, id: string) => apiFetch(`/drives/${id}`, { token }),
        create: (token: string, data: unknown) => apiFetch('/drives', { method: 'POST', body: JSON.stringify(data), token }),
        update: (token: string, id: string, data: unknown) => apiFetch(`/drives/${id}`, { method: 'PATCH', body: JSON.stringify(data), token }),
        delete: (token: string, id: string) => apiFetch(`/drives/${id}`, { method: 'DELETE', token }),
        getApplications: (token: string, driveId: string, params?: string) =>
            apiFetch(`/drives/${driveId}/applications${params ? `?${params}` : ''}`, { token }),
    },
    applications: {
        list: (token: string, params?: string) => apiFetch(`/applications${params ? `?${params}` : ''}`, { token }),
        getById: (token: string, id: string) => apiFetch(`/applications/${id}`, { token }),
        create: (token: string, data: unknown) => apiFetch('/applications', { method: 'POST', body: JSON.stringify(data), token }),
        updateStage: (token: string, id: string, stage: string) => apiFetch(`/applications/${id}/stage`, { method: 'PATCH', body: JSON.stringify({ stage }), token }),
    },
    students: {
        list: (token: string, params?: string) => apiFetch(`/students${params ? `?${params}` : ''}`, { token }),
        getById: (token: string, id: string) => apiFetch(`/students/${id}`, { token }),
        getMyProfile: (token: string) => apiFetch('/students/me', { token }),
        updateMyProfile: (token: string, data: unknown) => apiFetch('/students/me/profile', { method: 'PATCH', body: JSON.stringify(data), token }),
        uploadProfileAsset: (token: string, data: unknown) => apiFetch('/students/me/profile/upload', { method: 'POST', body: JSON.stringify(data), token }),
        searchDirectory: (token: string, params?: string) => apiFetch(`/students/directory${params ? `?${params}` : ''}`, { token }),
        getDirectoryProfile: (token: string, id: string) => apiFetch(`/students/directory/${id}`, { token }),
        create: (token: string, data: unknown) => apiFetch('/students', { method: 'POST', body: JSON.stringify(data), token }),
        bulkCreate: (token: string, data: unknown) => apiFetch('/students/bulk', { method: 'POST', body: JSON.stringify(data), token }),
        update: (token: string, id: string, data: unknown) => apiFetch(`/students/${id}`, { method: 'PATCH', body: JSON.stringify(data), token }),
    },
    campusChat: {
        listChannels: (token: string) => apiFetch('/campus-chat/channels', { token }),
        listMessages: (token: string, channelId: string) => apiFetch(`/campus-chat/messages?channelId=${encodeURIComponent(channelId)}`, { token }),
        sendMessage: (token: string, data: unknown) => apiFetch('/campus-chat/messages', { method: 'POST', body: JSON.stringify(data), token }),
    },
    collegeCampusChat: {
        listChannels: (token: string) => apiFetch('/college-campus-chat/channels', { token }),
        listMessages: (token: string, channelId: string) => apiFetch(`/college-campus-chat/messages?channelId=${encodeURIComponent(channelId)}`, { token }),
        createChannel: (token: string, data: unknown) => apiFetch('/college-campus-chat/channels', { method: 'POST', body: JSON.stringify(data), token }),
    },
    courses: {
        list: (token: string, params?: string) => apiFetch(`/courses${params ? `?${params}` : ''}`, { token }),
        getById: (token: string, id: string) => apiFetch(`/courses/${id}`, { token }),
        create: (token: string, data: unknown) => apiFetch('/courses', { method: 'POST', body: JSON.stringify(data), token }),
        update: (token: string, id: string, data: unknown) => apiFetch(`/courses/${id}`, { method: 'PATCH', body: JSON.stringify(data), token }),
        delete: (token: string, id: string) => apiFetch(`/courses/${id}`, { method: 'DELETE', token }),
        // Sections
        listSections: (token: string, courseId: string) => apiFetch(`/courses/${courseId}/sections`, { token }),
        createSection: (token: string, courseId: string, data: unknown) => apiFetch(`/courses/${courseId}/sections`, { method: 'POST', body: JSON.stringify(data), token }),
        getSection: (token: string, courseId: string, sectionId: string) => apiFetch(`/courses/${courseId}/sections/${sectionId}`, { token }),
        updateSection: (token: string, courseId: string, sectionId: string, data: unknown) => apiFetch(`/courses/${courseId}/sections/${sectionId}`, { method: 'PATCH', body: JSON.stringify(data), token }),
        deleteSection: (token: string, courseId: string, sectionId: string) => apiFetch(`/courses/${courseId}/sections/${sectionId}`, { method: 'DELETE', token }),
        reorderSections: (token: string, courseId: string, data: unknown) => apiFetch(`/courses/${courseId}/sections/reorder`, { method: 'PUT', body: JSON.stringify(data), token }),
        // Chat
        listChatMessages: (token: string, courseId: string, params?: string) => apiFetch(`/courses/${courseId}/chat${params ? `?${params}` : ''}`, { token }),
        sendChatMessage: (token: string, courseId: string, data: unknown) => apiFetch(`/courses/${courseId}/chat`, { method: 'POST', body: JSON.stringify(data), token }),
    },
    interviews: {
        list: (token: string, params?: string) => apiFetch(`/interviews${params ? `?${params}` : ''}`, { token }),
        getById: (token: string, id: string) => apiFetch(`/interviews/${id}`, { token }),
        create: (token: string, data: unknown) => apiFetch('/interviews', { method: 'POST', body: JSON.stringify(data), token }),
        update: (token: string, id: string, data: unknown) => apiFetch(`/interviews/${id}`, { method: 'PATCH', body: JSON.stringify(data), token }),
        cancel: (token: string, id: string) => apiFetch(`/interviews/${id}`, { method: 'DELETE', token }),
        getRoomDetails: (token: string, roomId: string) => apiFetch(`/interviews/room/${roomId}`, { token }),
        join: (token: string, id: string) => apiFetch(`/interviews/${id}/join`, { method: 'POST', body: JSON.stringify({}), token }),
        extend: (token: string, id: string, addedMinutes: 30 | 45 | 60) =>
            apiFetch(`/interviews/${id}/extend`, { method: 'POST', body: JSON.stringify({ addedMinutes }), token }),
        executeCode: (token: string, data: { language: string; code: string; stdin?: string; input?: string }) =>
            apiFetch('/interviews/execute-code', { method: 'POST', body: JSON.stringify(data), token }),
    },
    interviewSignal: {
        getAblyToken: (token: string, roomId: string) =>
            apiFetch(`/interview-signal/rooms/${roomId}/ably-token`, { token }),
    },
    announcements: {
        list: (token: string, params?: string) => apiFetch(`/announcements${params ? `?${params}` : ''}`, { token }),
        getById: (token: string, id: string) => apiFetch(`/announcements/${id}`, { token }),
        create: (token: string, data: unknown) => apiFetch('/announcements', { method: 'POST', body: JSON.stringify(data), token }),
        update: (token: string, id: string, data: unknown) => apiFetch(`/announcements/${id}`, { method: 'PATCH', body: JSON.stringify(data), token }),
        delete: (token: string, id: string) => apiFetch(`/announcements/${id}`, { method: 'DELETE', token }),
    },
    analytics: {
        placement: (token: string) => apiFetch('/analytics/placement', { token }),
    },
    admin: {
        stats: (token: string) => apiFetch('/admin/stats', { token }),
        tenantWiseStats: (token: string) => apiFetch('/admin/stats/tenants', { token }),
        listUsers: (token: string, params?: string) => apiFetch(`/admin/users${params ? `?${params}` : ''}`, { token }),
        getUserById: (token: string, id: string) => apiFetch(`/admin/users/${id}`, { token }),
        createUser: (token: string, data: unknown) => apiFetch('/admin/users', { method: 'POST', body: JSON.stringify(data), token }),
        updateUserStatus: (token: string, id: string, status: string) => apiFetch(`/admin/users/${id}/status`, { method: 'PATCH', body: JSON.stringify({ status }), token }),
        listCompanies: (token: string, params?: string) => apiFetch(`/admin/companies${params ? `?${params}` : ''}`, { token }),
        updateCompanyStatus: (token: string, id: string, status: string) => apiFetch(`/admin/companies/${id}/status`, { method: 'PATCH', body: JSON.stringify({ status }), token }),
        listDrives: (token: string, params?: string) => apiFetch(`/admin/drives${params ? `?${params}` : ''}`, { token }),
        listAuditLogs: (token: string, params?: string) => apiFetch(`/admin/audit-logs${params ? `?${params}` : ''}`, { token }),
        listPlacements: (token: string, params?: string) => apiFetch(`/admin/placements${params ? `?${params}` : ''}`, { token }),
    },
};
