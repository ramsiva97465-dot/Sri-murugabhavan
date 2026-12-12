import { z } from 'zod';
import { isoDateRegex, isoDateSchemaMessage } from '../../common/utils/date';

const moneyInputSchema = z
  .union([z.number(), z.string()])
  .transform((val) => (typeof val === 'number' ? val.toString() : val.trim()))
  .refine((val) => /^\d+(\.\d{1,2})?$/.test(val), {
    message: 'Amount must be a non-negative number with up to 2 decimal places',
  });

export const staffUuidParamSchema = z.object({
  id: z.string().uuid('Invalid staff ID'),
});

export const listStaffQuerySchema = z.object({
  page: z.coerce.number().int().positive().default(1),
  limit: z.coerce.number().int().positive().max(100).default(20),
  isActive: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional(),
  search: z.string().trim().max(100).optional(),
});

export const createStaffSchema = z.object({
  staffCode: z.string().trim().min(1, 'Staff code is required').max(30),
  fullName: z.string().trim().min(1, 'Full name is required').max(150),
  phone: z.string().trim().min(5, 'Phone number is required').max(30),
  address: z.string().trim().max(500).optional().nullable(),
  designation: z.string().trim().min(1, 'Designation is required').max(100),
  joiningDate: z.string().regex(isoDateRegex, isoDateSchemaMessage),
  monthlySalary: moneyInputSchema,
  perDaySalary: moneyInputSchema.optional(),
  notes: z.string().trim().max(1000).optional().nullable(),
});

export const updateStaffSchema = z.object({
  fullName: z.string().trim().min(1).max(150).optional(),
  phone: z.string().trim().min(5).max(30).optional(),
  address: z.string().trim().max(500).optional().nullable(),
  designation: z.string().trim().min(1).max(100).optional(),
  joiningDate: z.string().regex(isoDateRegex, isoDateSchemaMessage).optional(),
  monthlySalary: moneyInputSchema.optional(),
  perDaySalary: moneyInputSchema.optional(),
  notes: z.string().trim().max(1000).optional().nullable(),
});

export const staffHistoryQuerySchema = z.object({
  year: z.coerce.number().int().min(2000).max(2100).optional(),
  month: z.coerce.number().int().min(1).max(12).optional(),
});

export type ListStaffQuery = z.infer<typeof listStaffQuerySchema>;
export type CreateStaffInput = z.infer<typeof createStaffSchema>;
export type UpdateStaffInput = z.infer<typeof updateStaffSchema>;
export type StaffHistoryQuery = z.infer<typeof staffHistoryQuerySchema>;
