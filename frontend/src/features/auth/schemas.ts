import { z } from 'zod';

/**
 * Client-side validation mirrors the contract rules. Messages are contract *field codes*;
 * <FormField> translates them (errors:fields.* / errors:fieldSpecific.<field>.*).
 */
export const emailSchema = z
  .string()
  .trim()
  .min(1, 'required')
  .max(254, 'too_long')
  .email('invalid_email');

export const usernameSchema = z
  .string()
  .trim()
  .min(1, 'required')
  .min(3, 'too_short')
  .max(30, 'too_long')
  .regex(/^[a-zA-Z0-9_.]+$/, 'invalid_format');

export const passwordSchema = z
  .string()
  .min(1, 'required')
  .min(8, 'too_short')
  .max(128, 'too_long')
  .refine((v) => /\p{L}/u.test(v) && /\d/.test(v), 'weak_password');

export const loginSchema = z.object({
  identifier: z.string().trim().min(1, 'required'),
  password: z.string().min(1, 'required'),
});
export type LoginValues = z.infer<typeof loginSchema>;

export const registerSchema = z.object({
  full_name: z.string().trim().max(120, 'too_long'),
  username: usernameSchema,
  email: emailSchema,
  password: passwordSchema,
});
export type RegisterValues = z.infer<typeof registerSchema>;

export const forgotSchema = z.object({ email: emailSchema });
export type ForgotValues = z.infer<typeof forgotSchema>;

export const resetSchema = z
  .object({ new_password: passwordSchema, confirm: z.string().min(1, 'required') })
  .refine((v) => v.new_password === v.confirm, {
    path: ['confirm'],
    message: 'passwords_mismatch',
  });
export type ResetValues = z.infer<typeof resetSchema>;
