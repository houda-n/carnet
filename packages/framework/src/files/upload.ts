import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import type { IncomingMessage } from 'node:http';
import { join } from 'node:path';
import { HttpError } from '../http/errors.ts';

// les réglages viennent de la config (upload.directory upload.maxBytes upload.allowedTypes)
export interface UploadOptions {
  readonly directory: string;
  readonly maxBytes: number;
  readonly allowedTypes: readonly string[];
}

// ce que je renvoie au contrôleur pour qu'il associe le fichier à une entité métier
export interface UploadedFile {
  readonly fileName: string;
  readonly type: string;
  readonly size: number;
}

// je reconnais le type grâce aux premiers octets du fichier et pas grâce à ce que le client annonce
const SIGNATURES = [
  { type: 'image/png', extension: '.png', offset: 0, bytes: [0x89, 0x50, 0x4e, 0x47] },
  { type: 'image/jpeg', extension: '.jpg', offset: 0, bytes: [0xff, 0xd8, 0xff] },
  { type: 'image/gif', extension: '.gif', offset: 0, bytes: [0x47, 0x49, 0x46, 0x38] },
  { type: 'image/webp', extension: '.webp', offset: 8, bytes: [0x57, 0x45, 0x42, 0x50] },
  { type: 'application/pdf', extension: '.pdf', offset: 0, bytes: [0x25, 0x50, 0x44, 0x46] },
];

const badRequest = (message: string): HttpError => new HttpError(400, 'BAD_REQUEST', message);

// je lis le corps morceau par morceau et je m'arrête dès que la taille max est dépassée
const readBody = async (request: IncomingMessage, maxBytes: number): Promise<Buffer> => {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    const part: Buffer = chunk;
    size += part.length;
    if (size > maxBytes) {
      throw new HttpError(413, 'PAYLOAD_TOO_LARGE', `Fichier trop volumineux (maximum ${maxBytes} octets)`);
    }
    chunks.push(part);
  }
  return Buffer.concat(chunks);
};

// je récupère le séparateur dans l'en-tête content-type
const readBoundary = (contentType: string | undefined): string | null => {
  const match = /^multipart\/form-data;.*boundary="?([^";]+)"?/i.exec(contentType ?? '');
  return match?.[1] ?? null;
};

// je cherche la première partie du formulaire qui contient un fichier
const findFilePart = (body: Buffer, boundary: string): Buffer | null => {
  const delimiter = Buffer.from(`--${boundary}`);
  const nextDelimiter = Buffer.from(`\r\n--${boundary}`);
  let start = body.indexOf(delimiter);
  while (start !== -1) {
    // je saute le séparateur et le retour à la ligne qui le suit
    const headersStart = start + delimiter.length + 2;
    const headersEnd = body.indexOf('\r\n\r\n', headersStart);
    if (headersEnd === -1) {
      return null;
    }
    const end = body.indexOf(nextDelimiter, headersEnd);
    if (end === -1) {
      return null;
    }
    const headers = body.subarray(headersStart, headersEnd).toString('utf8');
    if (headers.includes('filename=')) {
      return body.subarray(headersEnd + 4, end);
    }
    start = end + 2;
  }
  return null;
};

const detectType = (content: Buffer) => {
  for (const signature of SIGNATURES) {
    const start = content.subarray(signature.offset, signature.offset + signature.bytes.length);
    if (start.equals(Buffer.from(signature.bytes))) {
      return signature;
    }
  }
  return null;
};

// je reçois un fichier envoyé en multipart/form-data et je l'enregistre dans le répertoire de stockage
async function storeUpload(
  content: Buffer,
  options: UploadOptions
): Promise<UploadedFile> {
  const signature = detectType(content);

  if (
    signature === null ||
    !options.allowedTypes.includes(signature.type)
  ) {
    throw new HttpError(
      415,
      'UNSUPPORTED_MEDIA_TYPE',
      'Type de fichier non autorisé',
      {
        allowed: options.allowedTypes,
      }
    );
  }

  const fileName =
    `${randomUUID()}${signature.extension}`;

  await mkdir(options.directory, {
    recursive: true,
  });

  await writeFile(
    join(options.directory, fileName),
    content
  );

  return {
    fileName,
    type: signature.type,
    size: content.length,
  };
}

// Fonction existante : conserve la compatibilité
// avec les avatars et les photos des étapes.
export const saveUpload = async (
  request: IncomingMessage,
  options: UploadOptions
): Promise<UploadedFile> => {
  const boundary = readBoundary(
    request.headers['content-type']
  );

  if (boundary === null) {
    throw badRequest(
      'Le corps doit être envoyé en multipart/form-data'
    );
  }

  const body = await readBody(
    request,
    options.maxBytes
  );

  const content = findFilePart(body, boundary);

  if (content === null) {
    throw badRequest(
      'Aucun fichier dans la requête'
    );
  }

  return storeUpload(content, options);
};

// Nouveau : formulaire complet avec fichier et données.
export async function saveFormUpload<T>(
  request: IncomingMessage,
  options: UploadOptions,
  fileField: string,
  validateFields: (form: FormData) => T
): Promise<{
  data: T;
  file: UploadedFile;
}> {
  const contentType =
    request.headers['content-type'];

  if (
    contentType === undefined ||
    readBoundary(contentType) === null
  ) {
    throw badRequest(
      'Un formulaire multipart est attendu'
    );
  }

  const body = await readBody(
    request,
    options.maxBytes
  );

  let form: FormData;

  try {
    form = await new Response(
      new Uint8Array(body),
      {
        headers: {
          'content-type': contentType,
        },
      }
    ).formData();
  } catch {
    throw badRequest(
      'Formulaire multipart invalide'
    );
  }

  const files = form.getAll(fileField);
  const file = files[0];

  if (
    typeof file !== 'object' ||
    files.length !== 1
  ) {
    throw badRequest(
      'Un fichier est obligatoire'
    );
  }

  // Valider les données avant d'écrire le fichier.
  const data = validateFields(form);

  const saved = await storeUpload(
    Buffer.from(await file.arrayBuffer()),
    options
  );

  return {
    data,
    file: saved,
  };
}