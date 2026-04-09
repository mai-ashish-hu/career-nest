import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import SentryCli from '@sentry/cli';

const PORTALS = new Set(['admin', 'college', 'student', 'company']);
const portal = process.argv[2];

if (!PORTALS.has(portal)) {
    console.error('[sentry] Expected a portal argument: admin | college | student | company');
    process.exit(1);
}

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const workspaceDir = path.join(rootDir, `apps/web-${portal}`);
const clientBuildPath = path.join(workspaceDir, 'build/client');
const serverBuildPath = path.join(workspaceDir, 'build/server');
const sentryAuthToken = process.env.SENTRY_AUTH_TOKEN || '';
const sentryOrg = process.env.SENTRY_ORG || '';
const sentryProject = firstNonEmpty(
    process.env[`SENTRY_PROJECT_${portal.toUpperCase()}`],
    process.env.SENTRY_PROJECT,
);
const sentryRelease = firstNonEmpty(
    process.env.SENTRY_RELEASE,
    process.env.VERCEL_GIT_COMMIT_SHA,
    process.env.DO_GIT_COMMIT_SHA,
    process.env.SOURCE_VERSION,
    process.env.GITHUB_SHA,
    process.env.COMMIT_SHA,
    process.env.npm_package_version,
);
const clientUrlPrefix = normalizeUrlPrefix(process.env.SENTRY_URL_PREFIX || '~/');
const serverUrlPrefix = `~/_server/${portal}`;

if (!sentryAuthToken) {
    console.info(`[sentry:${portal}] Skipping source map upload because SENTRY_AUTH_TOKEN is not set.`);
    process.exit(0);
}

const missingEnv = [];
if (!sentryOrg) missingEnv.push('SENTRY_ORG');
if (!sentryProject) {
    missingEnv.push(`SENTRY_PROJECT_${portal.toUpperCase()} or SENTRY_PROJECT`);
}
if (!sentryRelease) {
    missingEnv.push('SENTRY_RELEASE or a CI commit SHA variable');
}

if (missingEnv.length > 0) {
    console.error(`[sentry:${portal}] Missing required env: ${missingEnv.join(', ')}`);
    process.exit(1);
}

if (!fs.existsSync(clientBuildPath)) {
    console.error(`[sentry:${portal}] Missing build output: ${clientBuildPath}`);
    process.exit(1);
}

const sentry = new SentryCli(null, {
    org: sentryOrg,
    project: sentryProject,
    url: process.env.SENTRY_URL,
});

const sentryCliPath = SentryCli.getPath();

try {
    injectDebugIds(sentryCliPath, clientBuildPath);

    if (fs.existsSync(serverBuildPath)) {
        injectDebugIds(sentryCliPath, serverBuildPath);
    }

    try {
        await sentry.releases.new(sentryRelease);
    } catch (error) {
        if (!releaseAlreadyExists(error)) {
            throw error;
        }
    }

    await sentry.releases.uploadSourceMaps(sentryRelease, {
        include: [clientBuildPath],
        live: 'rejectOnError',
        urlPrefix: clientUrlPrefix,
        useArtifactBundle: true,
    });

    if (fs.existsSync(serverBuildPath)) {
        await sentry.releases.uploadSourceMaps(sentryRelease, {
            include: [serverBuildPath],
            live: 'rejectOnError',
            urlPrefix: serverUrlPrefix,
            useArtifactBundle: true,
        });
    }

    await sentry.releases.finalize(sentryRelease);

    deleteSourcemaps(clientBuildPath);

    if (fs.existsSync(serverBuildPath)) {
        deleteSourcemaps(serverBuildPath);
    }

    console.info(`[sentry:${portal}] Uploaded source maps for release ${sentryRelease}.`);
} catch (error) {
    console.error(`[sentry:${portal}] Failed to upload source maps.`);
    console.error(error);
    process.exit(1);
}

function firstNonEmpty(...values) {
    for (const value of values) {
        if (typeof value === 'string' && value.trim() !== '') {
            return value.trim();
        }
    }

    return '';
}

function normalizeUrlPrefix(value) {
    const trimmed = value.trim();
    if (!trimmed) {
        return '~/';
    }

    return trimmed.endsWith('/') ? trimmed : `${trimmed}/`;
}

function injectDebugIds(cliPath, buildPath) {
    execFileSync(cliPath, ['sourcemaps', 'inject', buildPath], {
        stdio: 'inherit',
    });
}

function deleteSourcemaps(targetDir) {
    for (const entry of fs.readdirSync(targetDir, { withFileTypes: true })) {
        const entryPath = path.join(targetDir, entry.name);

        if (entry.isDirectory()) {
            deleteSourcemaps(entryPath);
            continue;
        }

        if (entry.isFile() && entry.name.endsWith('.map')) {
            fs.unlinkSync(entryPath);
        }
    }
}

function releaseAlreadyExists(error) {
    const message = error instanceof Error ? error.message : String(error);
    return /already exists/i.test(message);
}
