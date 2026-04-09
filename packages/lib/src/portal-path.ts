function ensureLeadingSlash(value: string): string {
    return value.startsWith('/') ? value : `/${value}`;
}

export function normalizeBasePath(value: string | null | undefined): string {
    const trimmed = (value || '').trim();
    if (!trimmed || trimmed === '/') return '';
    const withLeadingSlash = ensureLeadingSlash(trimmed);
    return withLeadingSlash.replace(/\/+$/, '');
}

export function withBasePath(pathname: string, basePath = normalizeBasePath(process.env.APP_BASE_PATH)): string {
    if (!pathname) return basePath || '/';
    if (/^[a-z]+:\/\//i.test(pathname)) return pathname;
    const normalizedPathname = ensureLeadingSlash(pathname);
    const normalizedBasePath = normalizeBasePath(basePath);

    // Remix basename already applies the mounted portal prefix for redirects,
    // links, and navigation. Returning an already-prefixed path here causes
    // duplicated locations like /student/student/login in production.
    if (!normalizedBasePath) return normalizedPathname;
    if (normalizedPathname === normalizedBasePath) return normalizedPathname;
    if (normalizedPathname.startsWith(`${normalizedBasePath}/`)) return normalizedPathname;

    return normalizedPathname;
}
