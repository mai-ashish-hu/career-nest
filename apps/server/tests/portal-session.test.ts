import { createCookieSessionStorage } from '@remix-run/node';
import { describe, expect, it } from 'vitest';
import { env } from '../src/config/env';
import { extractPortalSessionToken } from '../src/utils/portal-session';

function createPortalStorage(portalId: string) {
    return createCookieSessionStorage<{ token?: string }>({
        cookie: {
            httpOnly: true,
            name: `__careernest_${portalId}_session`,
            path: '/',
            sameSite: 'lax',
            secrets: [env.SESSION_SECRET],
            secure: env.NODE_ENV === 'production',
        },
    });
}

async function createPortalCookie(portalId: string, token: string) {
    const storage = createPortalStorage(portalId);
    const session = await storage.getSession();
    session.set('token', token);
    const setCookie = await storage.commitSession(session);
    return setCookie.split(';')[0];
}

describe('portal session token extraction', () => {
    it('extracts the token for the hinted portal only', async () => {
        const studentCookie = await createPortalCookie('student', 'student-token');
        const adminCookie = await createPortalCookie('admin', 'admin-token');
        const cookieHeader = `${adminCookie}; ${studentCookie}`;

        const token = await extractPortalSessionToken(cookieHeader, 'student');

        expect(token).toBe('student-token');
    });

    it('falls back across portals when no hint is provided', async () => {
        const companyCookie = await createPortalCookie('company', 'company-token');

        const token = await extractPortalSessionToken(companyCookie);

        expect(token).toBe('company-token');
    });
});
