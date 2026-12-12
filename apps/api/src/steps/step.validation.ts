import { HttpError, decimal, integer, object, optional, string, validate, withDefault } from '@carnet/framework';

export interface StepInput {
  title: string;
  description: string;
  /** Position voulue, à partir de 1 ; absente : à la fin du carnet. */
  position?: number | undefined;
  latitude?: number | undefined;
  longitude?: number | undefined;
}

const positionRule = integer({ min: 1, max: 2147483647 });

const createSchema = object<StepInput>({
  title: string({ min: 1, max: 200, pattern: /\S/u }),
  description: withDefault(string({ max: 5000 }), ''),
  position: optional(positionRule),
  latitude: optional(decimal({ min: -90, max: 90 })),
  longitude: optional(decimal({ min: -180, max: 180 })),
});

const moveSchema = object<{ position: number }>({ position: positionRule });

/** Champ texte du formulaire converti en nombre ; NaN si ce n'est pas un nombre (refusé par le validateur). */
function numberField(value: FormDataEntryValue | null): number | undefined {
  if (value === null || value === '') {
    return undefined;
  }
  return typeof value === 'string' ? Number(value) : NaN;
}

const textField = (value: FormDataEntryValue | null): unknown => value ?? undefined;

/** Champs du formulaire multipart d'ajout d'une étape. */
export function validateStepForm(form: FormData): StepInput {
  const input = validate(createSchema, {
    title: textField(form.get('title')),
    description: textField(form.get('description')),
    position: numberField(form.get('position')),
    latitude: numberField(form.get('latitude')),
    longitude: numberField(form.get('longitude')),
  });
  // La base exige les deux coordonnées ou aucune.
  if ((input.latitude === undefined) !== (input.longitude === undefined)) {
    const missing = input.latitude === undefined ? '$.latitude' : '$.longitude';
    throw new HttpError(422, 'VALIDATION_ERROR', 'Données invalides', {
      [missing]: 'Latitude et longitude vont ensemble',
    });
  }
  return input;
}

export function validateMove(input: unknown): number {
  return validate(moveSchema, input).position;
}

export function validateStepId(raw: string | undefined): number {
  const id = /^\d+$/.test(raw ?? '') ? Number(raw) : NaN;
  if (!Number.isInteger(id) || id < 1 || id > 2147483647) {
    throw new HttpError(404, 'NOT_FOUND', 'Étape introuvable');
  }
  return id;
}
