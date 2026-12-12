import { object, string, validate } from '@carnet/framework';

// une adresse simple avec quelque chose avant et après le @ et un point dans le domaine
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export interface RegisterInput {
  readonly email: string;
  readonly password: string;
  readonly name: string;
}

export interface LoginInput {
  readonly email: string;
  readonly password: string;
}

export interface ProfileInput {
  readonly name: string;
}

// je ne mets jamais le rôle dans le schéma donc un client ne peut pas se donner le rôle admin
// le validateur supprime toutes les clés que je n'ai pas déclarées
const registerSchema = object<RegisterInput>({
  email: string({ max: 255, pattern: EMAIL }),
  // bcrypt ne prend en compte que les 72 premiers octets donc je bloque au dessus
  password: string({ min: 8, max: 72 }),
  name: string({ min: 1, max: 100, pattern: /\S/ }),
});

// pour la connexion je ne vérifie pas le format de l'email
// un mauvais email et un mauvais mot de passe doivent donner la même réponse
const loginSchema = object<LoginInput>({
  email: string({ min: 1, max: 255 }),
  password: string({ min: 1, max: 72 }),
});

const profileSchema = object<ProfileInput>({
  name: string({ min: 1, max: 100, pattern: /\S/ }),
});

export function validateRegister(input: unknown): RegisterInput {
  return validate(registerSchema, input);
}

export function validateLogin(input: unknown): LoginInput {
  return validate(loginSchema, input);
}

export function validateProfile(input: unknown): ProfileInput {
  return validate(profileSchema, input);
}