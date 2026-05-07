import { PassThrough } from 'node:stream';
import type { AppLoadContext, EntryContext } from '@remix-run/node';
import { createReadableStreamFromReadable } from '@remix-run/node';
import { RemixServer } from '@remix-run/react';
import * as Sentry from '@sentry/remix';
import * as isbotModule from 'isbot';
import { renderToPipeableStream } from 'react-dom/server';
import { toSentryScopedUser } from '@careernest/lib/sentry';
import { getUserSession } from '~/auth.server';
import { sentry } from '~/sentry';

const ABORT_DELAY = 5_000;

sentry.initServer();

export default async function handleRequest(
    request: Request,
    responseStatusCode: number,
    responseHeaders: Headers,
    remixContext: EntryContext,
    _loadContext: AppLoadContext,
) {
    const { user } = await getUserSession(request);
    sentry.applyUserContext(toSentryScopedUser(user));

    const prohibitOutOfOrderStreaming = isBotRequest(request.headers.get('user-agent')) || remixContext.isSpaMode;

    return prohibitOutOfOrderStreaming
        ? handleBotRequest(request, responseStatusCode, responseHeaders, remixContext)
        : handleBrowserRequest(request, responseStatusCode, responseHeaders, remixContext);
}

export async function handleError(
    error: unknown,
    { request }: { request: Request },
): Promise<void> {
    const { user } = await getUserSession(request);
    sentry.applyUserContext(toSentryScopedUser(user));
    await Sentry.captureRemixServerException(error, 'remix.server', request);
}

function isBotRequest(userAgent: string | null) {
    if (!userAgent) {
        return false;
    }

    if ('isbot' in isbotModule && typeof isbotModule.isbot === 'function') {
        return isbotModule.isbot(userAgent);
    }

    if ('default' in isbotModule && typeof isbotModule.default === 'function') {
        return isbotModule.default(userAgent);
    }

    return false;
}

function handleBotRequest(
    request: Request,
    responseStatusCode: number,
    responseHeaders: Headers,
    remixContext: EntryContext,
) {
    return new Promise<Response>((resolve, reject) => {
        let shellRendered = false;
        const { pipe, abort } = renderToPipeableStream(
            <RemixServer
                abortDelay={ABORT_DELAY}
                context={remixContext}
                url={request.url}
            />,
            {
                onAllReady() {
                    shellRendered = true;
                    const body = new PassThrough();
                    const stream = createReadableStreamFromReadable(body);

                    responseHeaders.set('Content-Type', 'text/html');

                    resolve(new Response(stream, {
                        headers: responseHeaders,
                        status: responseStatusCode,
                    }));

                    pipe(body);
                },
                onError(streamError: unknown) {
                    responseStatusCode = 500;

                    if (shellRendered) {
                        console.error(streamError);
                    }
                },
                onShellError(shellError: unknown) {
                    reject(shellError);
                },
            },
        );

        setTimeout(abort, ABORT_DELAY);
    });
}

function handleBrowserRequest(
    request: Request,
    responseStatusCode: number,
    responseHeaders: Headers,
    remixContext: EntryContext,
) {
    return new Promise<Response>((resolve, reject) => {
        let shellRendered = false;
        const { pipe, abort } = renderToPipeableStream(
            <RemixServer
                abortDelay={ABORT_DELAY}
                context={remixContext}
                url={request.url}
            />,
            {
                onError(streamError: unknown) {
                    responseStatusCode = 500;

                    if (shellRendered) {
                        console.error(streamError);
                    }
                },
                onShellError(shellError: unknown) {
                    reject(shellError);
                },
                onShellReady() {
                    shellRendered = true;
                    const body = new PassThrough();
                    const stream = createReadableStreamFromReadable(body);

                    responseHeaders.set('Content-Type', 'text/html');

                    resolve(new Response(stream, {
                        headers: responseHeaders,
                        status: responseStatusCode,
                    }));

                    pipe(body);
                },
            },
        );

        setTimeout(abort, ABORT_DELAY);
    });
}
