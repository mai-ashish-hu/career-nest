import { createCookieSessionStorage } from '@remix-run/node';
import { env } from '../config/env';

const portalIds = ['admin', 'college', 'student', 'company'] as const;

type PortalSessionShape = {
    token?: string;
    user?: unknown;
};

const storages = new Map<string, ReturnType<typeof createCookieSessionStorage<PortalSessionShape>>>();

function getStorage(portalId: string) {
    let storage = storages.get(portalId);
    if (!storage) {
        storage = createCookieSessionStorage({
            cookie: {
                name: `__careernest_${portalId}_session`,
                httpOnly: true,
                path: '/',
                sameSite: 'lax',
                secrets: [env.SESSION_SECRET],
                secure: env.NODE_ENV === 'production',
            },
        });
        storages.set(portalId, storage);
    }
    return storage;
}

/**
 * Extract a portal session token from cookies.
 *
 * When `portalHint` is provided (via the X-Portal-Id header), ONLY that
 * portal's cookie is checked. This prevents privilege confusion when
 * multiple portal cookies exist in the same browser.
 *
 * Without a hint, falls back to iterating all portals (legacy behavior),
 * but this path should be avoided in production.
 */
export async function extractPortalSessionToken(cookieHeader?: string, portalHint?: string): Promise<string | null> {
    if (!cookieHeader) return null;

    // If a portal hint is provided, only check that specific portal's cookie
    if (portalHint && portalIds.includes(portalHint as typeof portalIds[number])) {
        try {
            const session = await getStorage(portalHint).getSession(cookieHeader);
            const token = session.get('token');
            if (typeof token === 'string' && token.trim()) {
                return token;
            }
        } catch {
            // Cookie parse failure
        }
        return null;
    }

    // Legacy fallback: iterate all portals (kept for backwards compatibility)
    for (const portalId of portalIds) {
        try {
            const session = await getStorage(portalId).getSession(cookieHeader);
            const token = session.get('token');
            if (typeof token === 'string' && token.trim()) {
                return token;
            }
        } catch {
            // Ignore parse failures for other portal cookies.
        }
    }

    return null;
}
