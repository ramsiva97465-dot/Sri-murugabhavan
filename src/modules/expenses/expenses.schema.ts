import { ExpenseScope, PaymentMethod } from '@prisma/client';
import { z } from 'zod';
import { isoDateRegex, isoDateSchemaMessage } from '../../common/utils/date';

const positiveMoneySchema = z
  .union([z.number(), z.string()])
  .transform((val) => (typeof val === 'number' ? val.toString() : val.trim()))
  .refine((val) => /^\d{1,10}(\.\d{1,2})?$/.test(val) && Number(val) > 0, {
    message: 'Amount must be a positive number with up to 2 decimal places',
  });

export const expenseUuidParamSchema = z.object({
  id: z.string().uuid('Invalid ID'),
});

export const createExpenseCategorySchema = z.object({
  name: z.string().trim().min(1, 'Category name is required').max(100),
  description: z.string().trim().max(255).optional().nullable(),
});

export const updateExpenseCategorySchema = z.object({
  name: z.string().trim().min(1).max(100).optional(),
  description: z.string().trim().max(255).optional().nullable(),
  isActive: z.boolean().optional(),
});

export const createExpenseSchema = z.object({
  categoryId: z.string().uuid('Valid categoryId is required'),
  expenseDate: z.string().regex(isoDateRegex, isoDateSchemaMessage),
  amount: positiveMoneySchema,
  paymentMethod: z.nativeEnum(PaymentMethod),
  scope: z.nativeEnum(ExpenseScope).default(ExpenseScope.DAILY),
  referenceNumber: z.string().trim().max(100).optional().nullable(),
  paidTo: z.string().trim().max(150).optional().nullable(),
  description: z.string().trim().min(1, 'Description is required').max(255),
  notes: z.string().trim().max(500).optional().nullable(),
});

export const updateExpenseSchema = z
  .object({
    categoryId: z.string().uuid('Valid categoryId is required').optional(),
    amount: positiveMoneySchema.optional(),
    paymentMethod: z.nativeEnum(PaymentMethod).optional(),
    referenceNumber: z.string().trim().max(100).optional().nullable(),
    paidTo: z.string().trim().max(150).optional().nullable(),
    description: z.string().trim().min(1, 'Description is required').max(255).optional(),
    notes: z.string().trim().max(500).optional().nullable(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one field must be provided to update',
  });

export const listExpensesQuerySchema = z.object({
  page: z.coerce.number().int().positive().default(1),
  limit: z.coerce.number().int().positive().max(100).default(20),
  categoryId: z.string().uuid().optional(),
  paymentMethod: z.nativeEnum(PaymentMethod).optional(),
  scope: z.nativeEnum(ExpenseScope).optional(),
  fromDate: z.string().regex(isoDateRegex, isoDateSchemaMessage).optional(),
  toDate: z.string().regex(isoDateRegex, isoDateSchemaMessage).optional(),
  search: z.string().trim().max(100).optional(),
});

export const expenseReportQuerySchema = z.object({
  fromDate: z.string().regex(isoDateRegex, isoDateSchemaMessage).optional(),
  toDate: z.string().regex(isoDateRegex, isoDateSchemaMessage).optional(),
  categoryId: z.string().uuid().optional(),
  scope: z.nativeEnum(ExpenseScope).optional(),
});

export type CreateExpenseCategoryInput = z.infer<typeof createExpenseCategorySchema>;
export type UpdateExpenseCategoryInput = z.infer<typeof updateExpenseCategorySchema>;
export type CreateExpenseInput = z.infer<typeof createExpenseSchema>;
export type UpdateExpenseInput = z.infer<typeof updateExpenseSchema>;
export type ListExpensesQuery = z.infer<typeof listExpensesQuerySchema>;
export type ExpenseReportQuery = z.infer<typeof expenseReportQuerySchema>;
