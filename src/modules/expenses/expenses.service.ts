import { ExpenseScope, type Prisma } from '@prisma/client';
import { prisma } from '../../database/prisma';
import {
  ConflictError,
  NotFoundError,
  UnprocessableEntityError,
} from '../../common/errors/app-error';
import type { ActorContext } from '../../common/types/actor';
import { parseUtcDate, todayBusinessDate } from '../../common/utils/date';
import { addDecimal, toDecimal } from '../../common/utils/decimal';
import { buildPaginationMeta, parsePagination } from '../../common/utils/pagination';
import { auditService } from '../audit/audit.service';
import type {
  CreateExpenseCategoryInput,
  CreateExpenseInput,
  ExpenseReportQuery,
  ListExpensesQuery,
  UpdateExpenseCategoryInput,
  UpdateExpenseInput,
} from './expenses.schema';

export class ExpensesService {
  async createCategory(actor: ActorContext, input: CreateExpenseCategoryInput) {
    const existing = await prisma.expenseCategory.findUnique({
      where: {
        restaurantId_name: {
          restaurantId: actor.restaurantId,
          name: input.name,
        },
      },
    });

    if (existing) {
      throw new ConflictError(
        `Expense category "${input.name}" already exists`,
        'DUPLICATE_EXPENSE_CATEGORY',
      );
    }

    return prisma.$transaction(async (tx) => {
      const created = await tx.expenseCategory.create({
        data: {
          restaurantId: actor.restaurantId,
          name: input.name,
          description: input.description ?? null,
        },
      });

      await auditService.log(
        {
          actorId: actor.ownerId,
          actorEmail: actor.email,
          action: 'EXPENSE_CATEGORY_CREATE',
          entityType: 'ExpenseCategory',
          entityId: created.id,
          requestId: actor.requestId,
          afterData: created,
          ipAddress: actor.ipAddress,
          userAgent: actor.userAgent,
        },
        tx,
      );

      return created;
    });
  }

  async listCategories(restaurantId: string) {
    return prisma.expenseCategory.findMany({
      where: { restaurantId },
      orderBy: { name: 'asc' },
    });
  }

  async updateCategory(actor: ActorContext, id: string, input: UpdateExpenseCategoryInput) {
    const existing = await prisma.expenseCategory.findFirst({
      where: { id, restaurantId: actor.restaurantId },
    });

    if (!existing) {
      throw new NotFoundError('Expense category not found', 'EXPENSE_CATEGORY_NOT_FOUND');
    }

    return prisma.$transaction(async (tx) => {
      const updated = await tx.expenseCategory.update({
        where: { id: existing.id },
        data: {
          ...(input.name !== undefined ? { name: input.name } : {}),
          ...(input.description !== undefined ? { description: input.description } : {}),
          ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
        },
      });

      await auditService.log(
        {
          actorId: actor.ownerId,
          actorEmail: actor.email,
          action: 'EXPENSE_CATEGORY_UPDATE',
          entityType: 'ExpenseCategory',
          entityId: updated.id,
          requestId: actor.requestId,
          beforeData: existing,
          afterData: updated,
          ipAddress: actor.ipAddress,
          userAgent: actor.userAgent,
        },
        tx,
      );

      return updated;
    });
  }

  async createExpense(actor: ActorContext, input: CreateExpenseInput) {
    const category = await prisma.expenseCategory.findFirst({
      where: { id: input.categoryId, restaurantId: actor.restaurantId },
    });

    if (!category) {
      throw new NotFoundError('Expense category not found', 'EXPENSE_CATEGORY_NOT_FOUND');
    }

    if (!category.isActive) {
      throw new UnprocessableEntityError(
        `Expense category "${category.name}" is inactive`,
        'EXPENSE_CATEGORY_INACTIVE',
      );
    }

    const amount = toDecimal(input.amount);
    const expenseDate = parseUtcDate(input.expenseDate, 'expenseDate');

    return prisma.$transaction(async (tx) => {
      const created = await tx.expense.create({
        data: {
          restaurantId: actor.restaurantId,
          categoryId: category.id,
          expenseDate,
          amount,
          paymentMethod: input.paymentMethod,
          scope: input.scope ?? ExpenseScope.DAILY,
          referenceNumber: input.referenceNumber ?? null,
          paidTo: input.paidTo ?? null,
          description: input.description,
          notes: input.notes ?? null,
        },
        include: { category: true },
      });

      await auditService.log(
        {
          actorId: actor.ownerId,
          actorEmail: actor.email,
          action: 'EXPENSE_CREATE',
          entityType: 'Expense',
          entityId: created.id,
          requestId: actor.requestId,
          afterData: created,
          ipAddress: actor.ipAddress,
          userAgent: actor.userAgent,
        },
        tx,
      );

      return created;
    });
  }

  async updateExpense(actor: ActorContext, id: string, input: UpdateExpenseInput) {
    const existing = await prisma.expense.findFirst({
      where: { id, restaurantId: actor.restaurantId },
      include: { category: true },
    });

    if (!existing) {
      throw new NotFoundError('Expense not found', 'EXPENSE_NOT_FOUND');
    }

    const expenseDateIso = existing.expenseDate.toISOString().slice(0, 10);
    if (existing.scope === ExpenseScope.DAILY && expenseDateIso < todayBusinessDate()) {
      throw new UnprocessableEntityError(
        'Expenses for past dates are locked after 11:59 PM and cannot be modified',
        'EXPENSE_DATE_LOCKED',
      );
    }

    if (input.categoryId !== undefined && input.categoryId !== existing.categoryId) {
      const category = await prisma.expenseCategory.findFirst({
        where: { id: input.categoryId, restaurantId: actor.restaurantId },
      });
      if (!category) {
        throw new NotFoundError('Expense category not found', 'EXPENSE_CATEGORY_NOT_FOUND');
      }
      if (!category.isActive) {
        throw new UnprocessableEntityError(
          `Expense category "${category.name}" is inactive`,
          'EXPENSE_CATEGORY_INACTIVE',
        );
      }
    }

    return prisma.$transaction(async (tx) => {
      const updated = await tx.expense.update({
        where: { id: existing.id },
        data: {
          ...(input.categoryId !== undefined ? { categoryId: input.categoryId } : {}),
          ...(input.amount !== undefined ? { amount: toDecimal(input.amount) } : {}),
          ...(input.paymentMethod !== undefined ? { paymentMethod: input.paymentMethod } : {}),
          ...(input.referenceNumber !== undefined ? { referenceNumber: input.referenceNumber } : {}),
          ...(input.paidTo !== undefined ? { paidTo: input.paidTo } : {}),
          ...(input.description !== undefined ? { description: input.description } : {}),
          ...(input.notes !== undefined ? { notes: input.notes } : {}),
        },
        include: { category: true },
      });

      await auditService.log(
        {
          actorId: actor.ownerId,
          actorEmail: actor.email,
          action: 'EXPENSE_UPDATE',
          entityType: 'Expense',
          entityId: updated.id,
          requestId: actor.requestId,
          beforeData: existing,
          afterData: updated,
          ipAddress: actor.ipAddress,
          userAgent: actor.userAgent,
        },
        tx,
      );

      return updated;
    });
  }

  async deleteExpense(actor: ActorContext, id: string) {
    const existing = await prisma.expense.findFirst({
      where: { id, restaurantId: actor.restaurantId },
      include: { category: true },
    });

    if (!existing) {
      throw new NotFoundError('Expense not found', 'EXPENSE_NOT_FOUND');
    }

    const expenseDateIso = existing.expenseDate.toISOString().slice(0, 10);
    if (existing.scope === ExpenseScope.DAILY && expenseDateIso < todayBusinessDate()) {
      throw new UnprocessableEntityError(
        'Expenses for past dates are locked after 11:59 PM and cannot be deleted',
        'EXPENSE_DATE_LOCKED',
      );
    }

    await prisma.$transaction(async (tx) => {
      await tx.expense.delete({
        where: { id: existing.id },
      });

      await auditService.log(
        {
          actorId: actor.ownerId,
          actorEmail: actor.email,
          action: 'EXPENSE_DELETE',
          entityType: 'Expense',
          entityId: existing.id,
          requestId: actor.requestId,
          beforeData: existing,
          ipAddress: actor.ipAddress,
          userAgent: actor.userAgent,
        },
        tx,
      );
    });

    return { id: existing.id, deleted: true };
  }

  async listExpenses(restaurantId: string, query: ListExpensesQuery) {
    const { page, limit, skip } = parsePagination(query.page, query.limit);
    const where: Prisma.ExpenseWhereInput = {
      restaurantId,
      scope: query.scope ?? ExpenseScope.DAILY,
      ...(query.categoryId ? { categoryId: query.categoryId } : {}),
      ...(query.paymentMethod ? { paymentMethod: query.paymentMethod } : {}),
      ...(query.fromDate || query.toDate
        ? {
            expenseDate: {
              ...(query.fromDate ? { gte: parseUtcDate(query.fromDate, 'fromDate') } : {}),
              ...(query.toDate ? { lte: parseUtcDate(query.toDate, 'toDate') } : {}),
            },
          }
        : {}),
      ...(query.search
        ? {
            OR: [
              { description: { contains: query.search, mode: 'insensitive' } },
              { paidTo: { contains: query.search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    const [items, total] = await Promise.all([
      prisma.expense.findMany({
        where,
        skip,
        take: limit,
        orderBy: [{ expenseDate: 'desc' }, { createdAt: 'desc' }],
        include: { category: true },
      }),
      prisma.expense.count({ where }),
    ]);

    return { items, meta: buildPaginationMeta(page, limit, total) };
  }

  async getExpenseReport(restaurantId: string, query: ExpenseReportQuery) {
    const expenses = await prisma.expense.findMany({
      where: {
        restaurantId,
        scope: query.scope ?? ExpenseScope.DAILY,
        ...(query.categoryId ? { categoryId: query.categoryId } : {}),
        ...(query.fromDate || query.toDate
          ? {
              expenseDate: {
                ...(query.fromDate ? { gte: parseUtcDate(query.fromDate, 'fromDate') } : {}),
                ...(query.toDate ? { lte: parseUtcDate(query.toDate, 'toDate') } : {}),
              },
            }
          : {}),
      },
      include: { category: true },
      orderBy: { expenseDate: 'desc' },
    });

    let grandTotal = toDecimal(0);
    const byDateMap = new Map<string, { date: string; totalAmount: Prisma.Decimal; count: number }>();
    const byCategoryMap = new Map<
      string,
      { categoryId: string; categoryName: string; totalAmount: Prisma.Decimal; count: number }
    >();

    for (const exp of expenses) {
      grandTotal = addDecimal(grandTotal, exp.amount);

      const dateStr = exp.expenseDate.toISOString().slice(0, 10);
      const dateBucket = byDateMap.get(dateStr);
      if (!dateBucket) {
        byDateMap.set(dateStr, { date: dateStr, totalAmount: toDecimal(exp.amount), count: 1 });
      } else {
        dateBucket.totalAmount = addDecimal(dateBucket.totalAmount, exp.amount);
        dateBucket.count += 1;
      }

      const catBucket = byCategoryMap.get(exp.categoryId);
      if (!catBucket) {
        byCategoryMap.set(exp.categoryId, {
          categoryId: exp.categoryId,
          categoryName: exp.category.name,
          totalAmount: toDecimal(exp.amount),
          count: 1,
        });
      } else {
        catBucket.totalAmount = addDecimal(catBucket.totalAmount, exp.amount);
        catBucket.count += 1;
      }
    }

    return {
      fromDate: query.fromDate ?? null,
      toDate: query.toDate ?? null,
      totalExpensesCount: expenses.length,
      grandTotal: grandTotal.toFixed(2),
      byDate: Array.from(byDateMap.values()).map((d) => ({
        ...d,
        totalAmount: d.totalAmount.toFixed(2),
      })),
      byCategory: Array.from(byCategoryMap.values()).map((c) => ({
        ...c,
        totalAmount: c.totalAmount.toFixed(2),
      })),
    };
  }
}

export const expensesService = new ExpensesService();
