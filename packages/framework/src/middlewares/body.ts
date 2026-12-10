import type { IncomingMessage } from 'node:http';
import type { Middleware } from '../http/context.ts';
import { HttpError } from '../http/errors.ts';
import { stateKey } from '../http/state.ts';

/** Corps JSON analysé, typé `unknown` : à valider avant usage. */
export const requestBody = stateKey<unknown>('body');

export interface BodyOptions {
  readonly maxBytes: number;
}

const isJson = (contentType: string | undefined): boolean => /^application\/json\s*(;|$)/i.test(contentType ?? '');

const tooLarge = (maxBytes: number): HttpError =>
  new HttpError(413, 'PAYLOAD_TOO_LARGE', `Corps trop volumineux (maximum ${maxBytes} octets)`);

function readRaw(request: IncomingMessage, maxBytes: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    const onData = (chunk: Buffer): void => {
      size += chunk.length;
      if (size > maxBytes) {
        // On jette la suite au lieu de couper la connexion : le client reçoit bien le 413.
        request.off('data', onData);
        request.resume();
        reject(tooLarge(maxBytes));
        return;
      }
      chunks.push(chunk);
    };
    request.on('data', onData);
    request.once('end', () => resolve(Buffer.concat(chunks)));
    request.once('error', reject);
  });
}

/** Lit les corps JSON (taille limitée) ; les autres types, comme le multipart, ne sont pas lus. */
export function jsonBody(options: BodyOptions): Middleware {
  return async (context, next) => {
    const { request } = context;
    if (!isJson(request.headers['content-type'])) {
      return next();
    }
    if (Number(request.headers['content-length']) > options.maxBytes) {
      request.resume();
      throw tooLarge(options.maxBytes);
    }
    const raw = await readRaw(request, options.maxBytes);
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw.toString('utf8'));
    } catch {
      throw new HttpError(400, 'INVALID_JSON', "Le corps n'est pas un JSON valide");
    }
    context.state.set(requestBody, parsed);
    return next();
  };
}
