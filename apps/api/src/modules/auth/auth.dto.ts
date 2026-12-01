import { z } from 'zod';

export const password = z
  .string()
  .min(8, 'Password must be at least 8 characters')
  .max(100)
  .regex(/[A-Za-z]/, 'Password must contain a letter')
  .regex(/\d/, 'Password must contain a number');

export const playingRole = z.enum(['BATTER', 'BOWLER', 'ALL_ROUNDER', 'WICKETKEEPER']);
export const battingStyle = z.enum(['RIGHT_HANDED', 'LEFT_HANDED']);
export const bowlingStyle = z.enum(['PACE', 'MEDIUM', 'SPIN', 'OTHER', 'NONE']);

export const RegisterSchema = z.object({
  email: z.string().email().max(200),
  username: z.string().min(3).max(30).regex(/^[a-zA-Z0-9_]+$/, 'Only letters, numbers and _'),
  password,
  fullName: z.string().min(2).max(100),
  phone: z.string().max(20).optional(),
  locale: z.enum(['en', 'bn']).optional(),
  inviteCode: z.string().max(20).optional(),
  institutionId: z.string().optional(),
  departmentId: z.string().optional(),
  hostelId: z.string().optional(),
  batch: z.string().max(20).optional(),
  studentId: z.string().max(40).optional(),
  playingRole: playingRole.optional(),
  battingStyle: battingStyle.optional(),
  bowlingStyle: bowlingStyle.optional(),
});
export type RegisterDto = z.infer<typeof RegisterSchema>;

export const LoginSchema = z.object({ identifier: z.string().min(1).max(200), password: z.string().min(1).max(100) });
export const EmailSchema = z.object({ email: z.string().email() });
export const TokenSchema = z.object({ token: z.string().min(10) });
export const ResetSchema = z.object({ token: z.string().min(10), password });
export const ChangePasswordSchema = z.object({ currentPassword: z.string(), newPassword: password });
