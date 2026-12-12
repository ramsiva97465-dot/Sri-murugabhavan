import { AdvanceStatus, type Prisma, SalaryStatus } from '@prisma/client';
import { prisma } from '../../database/prisma';
import {
  ConflictError,
  NotFoundError,
  UnprocessableEntityError,
  ValidationError,
} from '../../common/errors/app-error';
import type { ActorContext } from '../../common/types/actor';
import { parseUtcDate } from '../../common/utils/date';
import { addDecimal, subtractDecimal, toDecimal } from '../../common/utils/decimal';
import { buildPaginationMeta, parsePagination } from '../../common/utils/pagination';
import { auditService } from '../audit/audit.service';
import type {
  AddDeductionInput,
  AllocateAdvanceInput,
  CreateAdvanceInput,
  GenerateSalaryInput,
  ListAdvancesQuery,
  ListSalariesQuery,
  ListSalaryPaymentsQuery,
  RecordSalaryPaymentInput,
} from './payroll.schema';

export class PayrollService {
  async createAdvance(actor: ActorContext, input: CreateAdvanceInput) {
    const staff = await prisma.staff.findFirst({
      where: { id: input.staffId, restaurantId: actor.restaurantId },
    });

    if (!staff) {
      throw new NotFoundError('Staff member not found', 'STAFF_NOT_FOUND');
    }

    if (!staff.isActive) {
      throw new UnprocessableEntityError(
        `Cannot issue advance to inactive staff member "${staff.fullName}"`,
        'STAFF_INACTIVE',
      );
    }

    const amount = toDecimal(input.amount);
    const advanceDate = parseUtcDate(input.advanceDate, 'advanceDate');

    return prisma.$transaction(async (tx) => {
      const created = await tx.staffAdvance.create({
        data: {
          staffId: staff.id,
          amount,
          remainingAmount: amount,
          advanceDate,
          paymentMethod: input.paymentMethod,
          referenceNumber: input.referenceNumber ?? null,
          status: AdvanceStatus.OPEN,
          notes: input.notes ?? null,
        },
        include: {
          staff: { select: { id: true, staffCode: true, fullName: true } },
        },
      });

      await auditService.log(
        {
          actorId: actor.ownerId,
          actorEmail: actor.email,
          action: 'STAFF_ADVANCE_CREATE',
          entityType: 'StaffAdvance',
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

  async listAdvances(restaurantId: string, query: ListAdvancesQuery) {
    const { page, limit, skip } = parsePagination(query.page, query.limit);
    const where: Prisma.StaffAdvanceWhereInput = {
      staff: { restaurantId },
      ...(query.staffId ? { staffId: query.staffId } : {}),
      ...(query.status ? { status: query.status } : {}),
    };

    const [items, total] = await Promise.all([
      prisma.staffAdvance.findMany({
        where,
        skip,
        take: limit,
        orderBy: { advanceDate: 'desc' },
        include: {
          staff: { select: { id: true, staffCode: true, fullName: true } },
        },
      }),
      prisma.staffAdvance.count({ where }),
    ]);

    return { items, meta: buildPaginationMeta(page, limit, total) };
  }

  async generateSalaryRecord(actor: ActorContext, input: GenerateSalaryInput) {
    const staff = await prisma.staff.findFirst({
      where: { id: input.staffId, restaurantId: actor.restaurantId },
    });

    if (!staff) {
      throw new NotFoundError('Staff member not found', 'STAFF_NOT_FOUND');
    }

    const existing = await prisma.salaryRecord.findUnique({
      where: {
        staffId_salaryYear_salaryMonth: {
          staffId: staff.id,
          salaryYear: input.salaryYear,
          salaryMonth: input.salaryMonth,
        },
      },
    });

    if (existing) {
      throw new ConflictError(
        `Salary record already exists for ${staff.fullName} for ${input.salaryYear}-${String(input.salaryMonth).padStart(2, '0')}`,
        'DUPLICATE_SALARY_RECORD',
      );
    }

    let baseSalary = input.baseSalary ? toDecimal(input.baseSalary) : toDecimal(0);
    if (!input.baseSalary) {
      const monthStart = new Date(Date.UTC(input.salaryYear, input.salaryMonth - 1, 1));
      const nextMonthStart = new Date(Date.UTC(input.salaryYear, input.salaryMonth, 1));
      const monthAttendances = await prisma.attendance.findMany({
        where: {
          staffId: staff.id,
          attendanceDate: { gte: monthStart, lt: nextMonthStart },
        },
        select: { status: true },
      });
      const presentDays = monthAttendances.filter((a) => a.status === 'PRESENT').length;
      const halfDays = monthAttendances.filter((a) => a.status === 'HALF_DAY').length;
      const workedDays = presentDays + halfDays * 0.5;
      const perDay =
        Number(staff.perDaySalary) > 0
          ? Number(staff.perDaySalary)
          : Number(staff.monthlySalary) / 30;
      baseSalary = toDecimal((workedDays * perDay).toFixed(2));
    }
    let totalDeductions = toDecimal(0);
    const deductionsData = (input.deductions ?? []).map((d) => {
      const amt = toDecimal(d.amount);
      totalDeductions = addDecimal(totalDeductions, amt);
      return {
        amount: amt,
        reason: d.reason,
        deductionDate: parseUtcDate(d.deductionDate, 'deductionDate'),
      };
    });

    const netPayable = subtractDecimal(baseSalary, totalDeductions);
    if (netPayable.isNegative()) {
      throw new ValidationError('Total deductions cannot exceed base salary');
    }

    const status = netPayable.isZero() ? SalaryStatus.PAID : SalaryStatus.PENDING;

    return prisma.$transaction(async (tx) => {
      const created = await tx.salaryRecord.create({
        data: {
          staffId: staff.id,
          salaryYear: input.salaryYear,
          salaryMonth: input.salaryMonth,
          baseSalary,
          totalDeductions,
          totalAdvanceAllocated: toDecimal(0),
          netPayable,
          totalPaid: toDecimal(0),
          outstandingBalance: netPayable,
          status,
          notes: input.notes ?? null,
          ...(deductionsData.length > 0 ? { deductions: { create: deductionsData } } : {}),
        },
        include: {
          staff: { select: { id: true, staffCode: true, fullName: true, designation: true } },
          deductions: true,
          advanceAllocations: true,
          payments: true,
        },
      });

      await auditService.log(
        {
          actorId: actor.ownerId,
          actorEmail: actor.email,
          action: 'SALARY_RECORD_CREATE',
          entityType: 'SalaryRecord',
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

  async listSalaryRecords(restaurantId: string, query: ListSalariesQuery) {
    const { page, limit, skip } = parsePagination(query.page, query.limit);
    const where: Prisma.SalaryRecordWhereInput = {
      staff: { restaurantId },
      ...(query.staffId ? { staffId: query.staffId } : {}),
      ...(query.salaryYear ? { salaryYear: query.salaryYear } : {}),
      ...(query.salaryMonth ? { salaryMonth: query.salaryMonth } : {}),
      ...(query.status ? { status: query.status } : {}),
    };

    const [items, total] = await Promise.all([
      prisma.salaryRecord.findMany({
        where,
        skip,
        take: limit,
        orderBy: [{ salaryYear: 'desc' }, { salaryMonth: 'desc' }, { staff: { fullName: 'asc' } }],
        include: {
          staff: { select: { id: true, staffCode: true, fullName: true, designation: true } },
        },
      }),
      prisma.salaryRecord.count({ where }),
    ]);

    return { items, meta: buildPaginationMeta(page, limit, total) };
  }

  async getSalaryRecordById(restaurantId: string, id: string) {
    const record = await prisma.salaryRecord.findFirst({
      where: { id, staff: { restaurantId } },
      include: {
        staff: { select: { id: true, staffCode: true, fullName: true, designation: true } },
        deductions: { orderBy: { deductionDate: 'asc' } },
        advanceAllocations: { include: { staffAdvance: true } },
        payments: { orderBy: { paymentDate: 'asc' } },
      },
    });

    if (!record) {
      throw new NotFoundError('Salary record not found', 'SALARY_RECORD_NOT_FOUND');
    }

    return record;
  }

  async addDeduction(actor: ActorContext, salaryRecordId: string, input: AddDeductionInput) {
    const record = await prisma.salaryRecord.findFirst({
      where: { id: salaryRecordId, staff: { restaurantId: actor.restaurantId } },
    });

    if (!record) {
      throw new NotFoundError('Salary record not found', 'SALARY_RECORD_NOT_FOUND');
    }

    const amount = toDecimal(input.amount);
    if (amount.greaterThan(record.outstandingBalance)) {
      throw new ValidationError(
        `Deduction amount (${amount.toFixed(2)}) exceeds outstanding salary balance (${record.outstandingBalance.toFixed(2)})`,
      );
    }

    const newTotalDeductions = addDecimal(record.totalDeductions, amount);
    const newNetPayable = subtractDecimal(record.netPayable, amount);
    const newOutstanding = subtractDecimal(record.outstandingBalance, amount);
    const newStatus = newOutstanding.isZero()
      ? SalaryStatus.PAID
      : toDecimal(record.totalPaid).greaterThan(0)
        ? SalaryStatus.PARTIAL
        : SalaryStatus.PENDING;

    return prisma.$transaction(async (tx) => {
      const deduction = await tx.salaryDeduction.create({
        data: {
          salaryRecordId: record.id,
          amount,
          reason: input.reason,
          deductionDate: parseUtcDate(input.deductionDate, 'deductionDate'),
        },
      });

      const updated = await tx.salaryRecord.update({
        where: { id: record.id },
        data: {
          totalDeductions: newTotalDeductions,
          netPayable: newNetPayable,
          outstandingBalance: newOutstanding,
          status: newStatus,
        },
        include: {
          deductions: true,
          advanceAllocations: true,
          payments: true,
        },
      });

      await auditService.log(
        {
          actorId: actor.ownerId,
          actorEmail: actor.email,
          action: 'SALARY_DEDUCTION_ADD',
          entityType: 'SalaryRecord',
          entityId: record.id,
          requestId: actor.requestId,
          beforeData: {
            totalDeductions: record.totalDeductions,
            netPayable: record.netPayable,
            outstandingBalance: record.outstandingBalance,
          },
          afterData: {
            deductionId: deduction.id,
            totalDeductions: updated.totalDeductions,
            netPayable: updated.netPayable,
            outstandingBalance: updated.outstandingBalance,
          },
          ipAddress: actor.ipAddress,
          userAgent: actor.userAgent,
        },
        tx,
      );

      return updated;
    });
  }

  async allocateAdvance(actor: ActorContext, salaryRecordId: string, input: AllocateAdvanceInput) {
    return prisma.$transaction(async (tx) => {
      const record = await tx.salaryRecord.findFirst({
        where: { id: salaryRecordId, staff: { restaurantId: actor.restaurantId } },
      });

      if (!record) {
        throw new NotFoundError('Salary record not found', 'SALARY_RECORD_NOT_FOUND');
      }

      const advance = await tx.staffAdvance.findFirst({
        where: { id: input.staffAdvanceId, staffId: record.staffId },
      });

      if (!advance) {
        throw new NotFoundError(
          'Staff advance not found for this staff member',
          'STAFF_ADVANCE_NOT_FOUND',
        );
      }

      const allocatedAmount = toDecimal(input.allocatedAmount);
      if (allocatedAmount.greaterThan(advance.remainingAmount)) {
        throw new ValidationError(
          `Allocated amount (${allocatedAmount.toFixed(2)}) exceeds advance remaining balance (${advance.remainingAmount.toFixed(2)})`,
        );
      }

      if (allocatedAmount.greaterThan(record.outstandingBalance)) {
        throw new ValidationError(
          `Allocated amount (${allocatedAmount.toFixed(2)}) exceeds outstanding salary balance (${record.outstandingBalance.toFixed(2)})`,
        );
      }

      const newAdvanceRemaining = subtractDecimal(advance.remainingAmount, allocatedAmount);
      const newAdvanceStatus = newAdvanceRemaining.isZero()
        ? AdvanceStatus.RECOVERED
        : AdvanceStatus.PARTIALLY_RECOVERED;

      const newTotalAdvanceAllocated = addDecimal(record.totalAdvanceAllocated, allocatedAmount);
      const newNetPayable = subtractDecimal(record.netPayable, allocatedAmount);
      const newOutstanding = subtractDecimal(record.outstandingBalance, allocatedAmount);
      const newSalaryStatus = newOutstanding.isZero()
        ? SalaryStatus.PAID
        : toDecimal(record.totalPaid).greaterThan(0)
          ? SalaryStatus.PARTIAL
          : SalaryStatus.PENDING;

      await tx.staffAdvance.update({
        where: { id: advance.id },
        data: {
          remainingAmount: newAdvanceRemaining,
          status: newAdvanceStatus,
        },
      });

      const allocation = await tx.salaryAdvanceAllocation.create({
        data: {
          salaryRecordId: record.id,
          staffAdvanceId: advance.id,
          allocatedAmount,
        },
      });

      const updatedSalary = await tx.salaryRecord.update({
        where: { id: record.id },
        data: {
          totalAdvanceAllocated: newTotalAdvanceAllocated,
          netPayable: newNetPayable,
          outstandingBalance: newOutstanding,
          status: newSalaryStatus,
        },
        include: {
          deductions: true,
          advanceAllocations: { include: { staffAdvance: true } },
          payments: true,
        },
      });

      await auditService.log(
        {
          actorId: actor.ownerId,
          actorEmail: actor.email,
          action: 'SALARY_ADVANCE_ALLOCATE',
          entityType: 'SalaryRecord',
          entityId: record.id,
          requestId: actor.requestId,
          beforeData: {
            outstandingBalance: record.outstandingBalance,
            advanceRemaining: advance.remainingAmount,
          },
          afterData: {
            allocationId: allocation.id,
            outstandingBalance: updatedSalary.outstandingBalance,
            advanceRemaining: newAdvanceRemaining,
          },
          ipAddress: actor.ipAddress,
          userAgent: actor.userAgent,
        },
        tx,
      );

      return updatedSalary;
    });
  }

  async recordSalaryPayment(
    actor: ActorContext,
    salaryRecordId: string,
    input: RecordSalaryPaymentInput,
  ) {
    return prisma.$transaction(async (tx) => {
      const record = await tx.salaryRecord.findFirst({
        where: { id: salaryRecordId, staff: { restaurantId: actor.restaurantId } },
      });

      if (!record) {
        throw new NotFoundError('Salary record not found', 'SALARY_RECORD_NOT_FOUND');
      }

      if (record.status === SalaryStatus.PAID || toDecimal(record.outstandingBalance).isZero()) {
        throw new ConflictError('Salary record is already fully paid', 'SALARY_ALREADY_PAID');
      }

      const amount = toDecimal(input.amount);
      if (amount.greaterThan(record.outstandingBalance)) {
        throw new ValidationError(
          `Payment amount (${amount.toFixed(2)}) exceeds outstanding salary balance (${record.outstandingBalance.toFixed(2)})`,
        );
      }

      const newTotalPaid = addDecimal(record.totalPaid, amount);
      const newOutstanding = subtractDecimal(record.outstandingBalance, amount);
      const newStatus = newOutstanding.isZero() ? SalaryStatus.PAID : SalaryStatus.PARTIAL;

      const payment = await tx.salaryPayment.create({
        data: {
          salaryRecordId: record.id,
          amount,
          paymentDate: parseUtcDate(input.paymentDate, 'paymentDate'),
          paymentMethod: input.paymentMethod,
          referenceNumber: input.referenceNumber ?? null,
          notes: input.notes ?? null,
        },
      });

      const updatedSalary = await tx.salaryRecord.update({
        where: { id: record.id },
        data: {
          totalPaid: newTotalPaid,
          outstandingBalance: newOutstanding,
          status: newStatus,
        },
        include: {
          staff: { select: { id: true, staffCode: true, fullName: true } },
          payments: { orderBy: { paymentDate: 'asc' } },
        },
      });

      await auditService.log(
        {
          actorId: actor.ownerId,
          actorEmail: actor.email,
          action: 'SALARY_PAYMENT_CREATE',
          entityType: 'SalaryPayment',
          entityId: payment.id,
          requestId: actor.requestId,
          beforeData: {
            totalPaid: record.totalPaid,
            outstandingBalance: record.outstandingBalance,
            status: record.status,
          },
          afterData: {
            payment,
            totalPaid: updatedSalary.totalPaid,
            outstandingBalance: updatedSalary.outstandingBalance,
            status: updatedSalary.status,
          },
          ipAddress: actor.ipAddress,
          userAgent: actor.userAgent,
        },
        tx,
      );

      return updatedSalary;
    });
  }

  async getPendingSalariesReport(restaurantId: string) {
    const records = await prisma.salaryRecord.findMany({
      where: {
        staff: { restaurantId },
        status: { in: [SalaryStatus.PENDING, SalaryStatus.PARTIAL] },
      },
      orderBy: [{ salaryYear: 'asc' }, { salaryMonth: 'asc' }],
      include: {
        staff: { select: { id: true, staffCode: true, fullName: true, designation: true } },
      },
    });

    let totalOutstanding = toDecimal(0);
    for (const r of records) {
      totalOutstanding = addDecimal(totalOutstanding, r.outstandingBalance);
    }

    return {
      count: records.length,
      totalOutstanding: totalOutstanding.toFixed(2),
      items: records,
    };
  }

  async listSalaryPayments(restaurantId: string, query: ListSalaryPaymentsQuery) {
    const { page, limit, skip } = parsePagination(query.page, query.limit);

    const where: Prisma.SalaryPaymentWhereInput = {
      salaryRecord: {
        staff: {
          restaurantId,
          ...(query.staffId ? { id: query.staffId } : {}),
        },
      },
      ...(query.paymentMethod ? { paymentMethod: query.paymentMethod } : {}),
      ...(query.fromDate || query.toDate
        ? {
            paymentDate: {
              ...(query.fromDate ? { gte: parseUtcDate(query.fromDate, 'fromDate') } : {}),
              ...(query.toDate ? { lte: parseUtcDate(query.toDate, 'toDate') } : {}),
            },
          }
        : {}),
    };

    const [items, total] = await Promise.all([
      prisma.salaryPayment.findMany({
        where,
        skip,
        take: limit,
        orderBy: { paymentDate: 'desc' },
        include: {
          salaryRecord: {
            select: {
              id: true,
              salaryYear: true,
              salaryMonth: true,
              staff: { select: { id: true, staffCode: true, fullName: true } },
            },
          },
        },
      }),
      prisma.salaryPayment.count({ where }),
    ]);

    return { items, meta: buildPaginationMeta(page, limit, total) };
  }
}

export const payrollService = new PayrollService();
