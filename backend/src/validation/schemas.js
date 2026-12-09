import { z } from "zod";
import { TWINGO_COLORS } from "../rules/catalog.js";

const colorIds = TWINGO_COLORS.map((c) => c.id);

export const passwordSchema = z
  .string()
  .min(8, "Le mot de passe doit contenir au moins 8 caractères")
  .max(128, "Le mot de passe est trop long (max 128 caractères)");

export const usernameSchema = z
  .string()
  .trim()
  .min(2, "Le pseudo doit contenir au moins 2 caractères")
  .max(24, "Le pseudo ne peut pas dépasser 24 caractères")
  .regex(/^[a-zA-Z0-9À-ÿ _-]+$/, "Le pseudo contient des caractères non autorisés");

export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .email("Adresse email invalide")
  .max(120, "Email trop long");

export const registerSchema = z.object({
  username: usernameSchema,
  email: emailSchema,
  password: passwordSchema,
  favoriteColor: z.enum(colorIds).optional().default("indien"),
});

export const loginSchema = z.object({
  identifier: z.string().trim().min(2, "Email ou pseudo requis").max(120),
  password: z.string().min(1, "Mot de passe requis").max(128),
});

export const updateProfileSchema = z
  .object({
    username: usernameSchema.optional(),
    email: emailSchema.optional(),
    favoriteColor: z.enum(colorIds).optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: "Aucune modification fournie",
  });

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, "Mot de passe actuel requis").max(128),
  newPassword: passwordSchema,
});

export const deleteAccountSchema = z.object({
  password: z.string().min(1, "Confirme ton mot de passe pour supprimer ton compte").max(128),
});

export const createRoomSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, "Le nom de la salle doit contenir au moins 2 caractères")
    .max(40, "Le nom de la salle est trop long (max 40 caractères)"),
  password: z
    .string()
    .min(4, "Le mot de passe de la salle doit contenir au moins 4 caractères")
    .max(64, "Mot de passe de salle trop long"),
  requirePhoto: z.boolean().optional().default(false),
});

export const joinRoomSchema = z.object({
  code: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9]{5,8}$/, "Code de salle invalide"),
  password: z.string().min(1, "Mot de passe de la salle requis").max(64),
});

export const updateRoomSettingsSchema = z.object({
  name: z.string().trim().min(2).max(40).optional(),
  requirePhoto: z.boolean().optional(),
  newPassword: z.string().min(4).max(64).optional(),
});

export const addCaptureSchema = z.object({
  ruleId: z.string().trim().min(1, "Règle requise").max(40),
  streakCount: z.number().int().min(2).max(10).nullable().optional(),
  photoFilename: z
    .string()
    .regex(/^[0-9a-f-]{36}\.(jpg|png|webp)$/i, "Nom de photo invalide")
    .nullable()
    .optional(),
  note: z.string().trim().max(120).nullable().optional(),
});

export const voteSchema = z.object({
  vote: z.enum(["keep", "reject"]),
});
