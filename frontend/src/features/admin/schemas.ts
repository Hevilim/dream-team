import { z } from 'zod';

/** Mirrors the contract rules; messages are contract field codes (translated by FormField). */
const email = z.string().trim().min(1, 'required').max(254, 'too_long').email('invalid_email');
const username = z
  .string()
  .trim()
  .min(1, 'required')
  .min(3, 'too_short')
  .max(30, 'too_long')
  .regex(/^[a-zA-Z0-9_.]+$/, 'invalid_format');
const password = z
  .string()
  .min(1, 'required')
  .min(8, 'too_short')
  .max(128, 'too_long')
  .refine((v) => /\p{L}/u.test(v) && /\d/.test(v), 'weak_password');
const fullName = z.string().trim().max(120, 'too_long');

export const userCreateSchema = z.object({
  full_name: fullName,
  username,
  email,
  password,
  role: z.enum(['member', 'manager', 'admin']),
});
export type UserCreateValues = z.infer<typeof userCreateSchema>;

export const userEditSchema = z.object({ full_name: fullName, username, email });
export type UserEditValues = z.infer<typeof userEditSchema>;

export const projectEditSchema = z
  .object({
    name: z.string().trim().min(1, 'required').min(2, 'too_short').max(120, 'too_long'),
    description: z.string().trim().max(2000, 'too_long'),
    start_date: z.string().min(1, 'required'),
    deadline: z.string().min(1, 'required'),
    status: z.enum(['active', 'archived']),
  })
  .refine((v) => !v.start_date || !v.deadline || v.deadline >= v.start_date, {
    path: ['deadline'],
    message: 'deadline_before_start',
  });
export type ProjectEditValues = z.infer<typeof projectEditSchema>;

/** A temporary password that satisfies the policy (letters + digits, no look-alike characters). */
export function generatePassword(length = 14): string {
  const letters = 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ';
  const digits = '23456789';
  const all = letters + digits;
  const random = new Uint32Array(length);
  crypto.getRandomValues(random);
  const chars = Array.from(random, (n) => all[n % all.length]);
  chars[0] = letters[random[0]! % letters.length];
  chars[length - 1] = digits[random[length - 1]! % digits.length];
  return chars.join('');
}
