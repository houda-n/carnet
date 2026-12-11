/** Format d'erreur unique pour toute l'API (routeur, middlewares, validation, contrôleurs). */
export interface ErrorBody {
  readonly error: {
    readonly code: string;
    readonly message: string;
    readonly details?: Readonly<Record<string, unknown>>;
  };
}

export interface ErrorResponse { // reponse prete
  readonly status: number;
  readonly headers: Readonly<Record<string, string>>;
  readonly body: ErrorBody;
}

export class HttpError extends Error { // status
  override readonly name = 'HttpError';
  readonly status: number;
  readonly code: string;
  readonly details: Readonly<Record<string, unknown>> | undefined;
  readonly headers: Readonly<Record<string, string>>; // une reponse HTTP peut contenir des headers supplémentaires

  constructor(
    status: number,
    code: string,
    message: string,
    details?: Readonly<Record<string, unknown>>,
    headers: Readonly<Record<string, string>> = {},
  ) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
    this.headers = headers;
  }

  toBody(): ErrorBody { // fabrique le corps de la reponse d'erreur
    return {
      error: {
        code: this.code,
        message: this.message,
        ...(this.details === undefined ? {} : { details: this.details }),
      },
    };
  }
}

const GENERIC_MESSAGE = 'Erreur interne du serveur';

/**
 * Convertit n'importe quelle erreur en réponse normalisée.
 * Une erreur inattendue ne révèle son message que si `exposeInternals` est vrai (hors production).
 */
export function toErrorResponse(error: unknown, exposeInternals: boolean): ErrorResponse {
  if (error instanceof HttpError) {
    return { status: error.status, headers: error.headers, body: error.toBody() };
  }
  const message = exposeInternals && error instanceof Error ? error.message : GENERIC_MESSAGE;
  return { status: 500, headers: {}, body: { error: { code: 'INTERNAL_ERROR', message } } };
}
