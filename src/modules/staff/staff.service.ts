import type { Prisma } from '@prisma/client';
import { prisma } from '../../database/prisma';
import { ConflictError, NotFoundError } from '../../common/errors/app-error';
import type { ActorContext } from '../../common/types/actor';
import { parseUtcDate } from '../../common/utils/date';
import { toDecimal } from '../../common/utils/decimal';
import { buildPaginationMeta, parsePagination } from '../../common/utils/pagination';
import { auditService } from '../audit/audit.service';
import type { CreateStaffInput, ListStaffQuery, UpdateStaffInput } from './staff.schema';

export class StaffService {
  async createStaff(actor: ActorContext, input: CreateStaffInput) {
    const existing = await prisma.staff.findUnique({
      where: {
        restaurantId_staffCode: {
          restaurantId: actor.restaurantId,
          staffCode: input.staffCode,
        },
      },
    });

    if (existing) {
      throw new ConflictError(
        `Staff member with code "${input.staffCode}" already exists`,
        'DUPLICATE_STAFF_CODE',
      );
    }

    const monthlySalary = toDecimal(input.monthlySalary);
    const perDaySalary = input.perDaySalary
      ? toDecimal(input.perDaySalary)
      : toDecimal((Number(input.monthlySalary) / 30).toFixed(2));
    const joiningDate = parseUtcDate(input.joiningDate, 'joiningDate');

    return prisma.$transaction(async (tx) => {
      const created = await tx.staff.create({
        data: {
          restaurantId: actor.restaurantId,
          staffCode: input.staffCode,
          fullName: input.fullName,
          phone: input.phone,
          address: input.address ?? null,
          designation: input.designation,
          joiningDate,
          monthlySalary,
          perDaySalary,
          isActive: true,
          notes: input.notes ?? null,
        },
      });

      await auditService.log(
        {
          actorId: actor.ownerId,
          actorEmail: actor.email,
          action: 'STAFF_CREATE',
          entityType: 'Staff',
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

  async listStaff(restaurantId: string, query: ListStaffQuery) {
    const { page, limit, skip } = parsePagination(query.page, query.limit);
    const where: Prisma.StaffWhereInput = {
      restaurantId,
      ...(query.isActive !== undefined ? { isActive: query.isActive } : {}),
      ...(query.search
        ? {
            OR: [
              { fullName: { contains: query.search, mode: 'insensitive' } },
              { staffCode: { contains: query.search, mode: 'insensitive' } },
              { designation: { contains: query.search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    const [items, total] = await Promise.all([
      prisma.staff.findMany({
        where,
        skip,
        take: limit,
        orderBy: { fullName: 'asc' },
      }),
      prisma.staff.count({ where }),
    ]);

    return { items, meta: buildPaginationMeta(page, limit, total) };
  }

  async getStaffById(restaurantId: string, id: string) {
    const staff = await prisma.staff.findFirst({
      where: { id, restaurantId },
    });

    if (!staff) {
      throw new NotFoundError('Staff member not found', 'STAFF_NOT_FOUND');
    }

    return staff;
  }

  async updateStaff(actor: ActorContext, id: string, input: UpdateStaffInput) {
    const existing = await prisma.staff.findFirst({
      where: { id, restaurantId: actor.restaurantId },
    });

    if (!existing) {
      throw new NotFoundError('Staff member not found', 'STAFF_NOT_FOUND');
    }

    return prisma.$transaction(async (tx) => {
      const updated = await tx.staff.update({
        where: { id: existing.id },
        data: {
          ...(input.fullName !== undefined ? { fullName: input.fullName } : {}),
          ...(input.phone !== undefined ? { phone: input.phone } : {}),
          ...(input.address !== undefined ? { address: input.address } : {}),
          ...(input.designation !== undefined ? { designation: input.designation } : {}),
          ...(input.joiningDate !== undefined
            ? { joiningDate: parseUtcDate(input.joiningDate, 'joiningDate') }
            : {}),
          ...(input.monthlySalary !== undefined
            ? { monthlySalary: toDecimal(input.monthlySalary) }
            : {}),
          ...(input.perDaySalary !== undefined
            ? { perDaySalary: toDecimal(input.perDaySalary) }
            : {}),
          ...(input.notes !== undefined ? { notes: input.notes } : {}),
        },
      });

      await auditService.log(
        {
          actorId: actor.ownerId,
          actorEmail: actor.email,
          action: 'STAFF_UPDATE',
          entityType: 'Staff',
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

  private async setStaffActiveState(actor: ActorContext, id: string, nextActive: boolean) {
    const existing = await prisma.staff.findFirst({
      where: { id, restaurantId: actor.restaurantId },
    });

    if (!existing) {
      throw new NotFoundError('Staff member not found', 'STAFF_NOT_FOUND');
    }

    if (existing.isActive === nextActive) {
      throw new ConflictError(
        nextActive ? 'Staff member is already active' : 'Staff member is already inactive',
        nextActive ? 'STAFF_ALREADY_ACTIVE' : 'STAFF_ALREADY_INACTIVE',
      );
    }

    return prisma.$transaction(async (tx) => {
      const updated = await tx.staff.update({
        where: { id: existing.id },
        data: { isActive: nextActive },
      });

      await auditService.log(
        {
          actorId: actor.ownerId,
          actorEmail: actor.email,
          action: nextActive ? 'STAFF_ACTIVATE' : 'STAFF_DEACTIVATE',
          entityType: 'Staff',
          entityId: updated.id,
          requestId: actor.requestId,
          beforeData: { isActive: existing.isActive },
          afterData: { isActive: nextActive },
          ipAddress: actor.ipAddress,
          userAgent: actor.userAgent,
        },
        tx,
      );

      return updated;
    });
  }

  async deactivateStaff(actor: ActorContext, id: string) {
    return this.setStaffActiveState(actor, id, false);
  }

  async activateStaff(actor: ActorContext, id: string) {
    return this.setStaffActiveState(actor, id, true);
  }

  async deleteStaff(actor: ActorContext, id: string) {
    const existing = await prisma.staff.findFirst({
      where: { id, restaurantId: actor.restaurantId },
    });

    if (!existing) {
      throw new NotFoundError('Staff member not found', 'STAFF_NOT_FOUND');
    }

    await prisma.$transaction(async (tx) => {
      const salaryRecords = await tx.salaryRecord.findMany({
        where: { staffId: existing.id },
        select: { id: true },
      });
      const salaryRecordIds = salaryRecords.map((r) => r.id);

      if (salaryRecordIds.length > 0) {
        await tx.salaryAdvanceAllocation.deleteMany({
          where: { salaryRecordId: { in: salaryRecordIds } },
        });
        await tx.salaryDeduction.deleteMany({
          where: { salaryRecordId: { in: salaryRecordIds } },
        });
        await tx.salaryPayment.deleteMany({
          where: { salaryRecordId: { in: salaryRecordIds } },
        });
        await tx.salaryRecord.deleteMany({
          where: { staffId: existing.id },
        });
      }

      await tx.staffAdvance.deleteMany({
        where: { staffId: existing.id },
      });
      await tx.attendance.deleteMany({
        where: { staffId: existing.id },
      });
      await tx.staff.delete({
        where: { id: existing.id },
      });

      await auditService.log(
        {
          actorId: actor.ownerId,
          actorEmail: actor.email,
          action: 'STAFF_DELETE',
          entityType: 'Staff',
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

  async getStaffHistory(restaurantId: string, id: string, year?: number, month?: number) {
    const staff = await prisma.staff.findFirst({
      where: { id, restaurantId },
    });

    if (!staff) {
      throw new NotFoundError('Staff member not found', 'STAFF_NOT_FOUND');
    }

    const now = new Date();
    const targetYear = year ?? now.getFullYear();
    const targetMonth = month ?? now.getMonth() + 1;
    const monthStart = new Date(Date.UTC(targetYear, targetMonth - 1, 1));
    const nextMonthStart = new Date(Date.UTC(targetYear, targetMonth, 1));

    const [attendances, monthAttendances, salaryRecords, advances, auditLogs] = await Promise.all([
      prisma.attendance.findMany({
        where: { staffId: staff.id },
        orderBy: { attendanceDate: 'desc' },
        take: 31,
      }),
      prisma.attendance.findMany({
        where: {
          staffId: staff.id,
          attendanceDate: { gte: monthStart, lt: nextMonthStart },
        },
        orderBy: { attendanceDate: 'desc' },
      }),
      prisma.salaryRecord.findMany({
        where: { staffId: staff.id },
        orderBy: [{ salaryYear: 'desc' }, { salaryMonth: 'desc' }],
        include: { payments: true, deductions: true, advanceAllocations: true },
      }),
      prisma.staffAdvance.findMany({
        where: { staffId: staff.id },
        orderBy: { advanceDate: 'desc' },
      }),
      prisma.auditLog.findMany({
        where: { entityType: 'Staff', entityId: staff.id },
        orderBy: { createdAt: 'desc' },
        take: 50,
      }),
    ]);

    let presentDays = 0;
    let halfDays = 0;
    let absentDays = 0;
    let leaveDays = 0;
    for (const a of monthAttendances) {
      if (a.status === 'PRESENT') presentDays += 1;
      else if (a.status === 'HALF_DAY') halfDays += 1;
      else if (a.status === 'ABSENT') absentDays += 1;
      else if (a.status === 'LEAVE') leaveDays += 1;
    }

    const monthSalaryRecord =
      salaryRecords.find(
        (sr) => sr.salaryYear === targetYear && sr.salaryMonth === targetMonth,
      ) ?? null;

    const monthlySalary = Number(monthSalaryRecord?.baseSalary ?? staff.monthlySalary);
    const perDaySalary =
      Number(staff.perDaySalary) > 0
        ? Number(staff.perDaySalary)
        : Number((Number(staff.monthlySalary) / 30).toFixed(2));
    const workedDays = Number((presentDays + halfDays * 0.5).toFixed(1));
    const earnedSalary = Number((workedDays * perDaySalary).toFixed(2));
    const totalDeductions = Number(monthSalaryRecord?.totalDeductions ?? 0);
    const advanceDeducted = Number(monthSalaryRecord?.totalAdvanceAllocated ?? 0);
    const salaryPaid = Number(monthSalaryRecord?.totalPaid ?? 0);
    const openAdvanceBalance = advances.reduce(
      (sum, adv) => sum + Number(adv.remainingAmount || 0),
      0,
    );
    const totalAdvanceThisMonth = advances
      .filter((adv) => {
        const d = new Date(adv.advanceDate);
        return d >= monthStart && d < nextMonthStart;
      })
      .reduce((sum, adv) => sum + Number(adv.amount || 0), 0);

    const rawOutstandingBalance = monthSalaryRecord
      ? Number(monthSalaryRecord.outstandingBalance)
      : earnedSalary;
    const monthEndBalance = Math.max(0, Number((rawOutstandingBalance - openAdvanceBalance).toFixed(2)));
    const excessAdvance = Math.max(0, Number((openAdvanceBalance - rawOutstandingBalance).toFixed(2)));

    return {
      staff,
      recentAttendances: attendances,
      salaryRecords,
      advances,
      auditLogs,
      monthlySummary: {
        year: targetYear,
        month: targetMonth,
        attendance: {
          presentDays,
          halfDays,
          absentDays,
          leaveDays,
          totalMarkedDays: monthAttendances.length,
        },
        payroll: {
          salaryRecordId: monthSalaryRecord?.id ?? null,
          salaryStatus: monthSalaryRecord?.status ?? 'NOT_GENERATED',
          monthlySalary,
          perDaySalary,
          workedDays,
          earnedSalary,
          totalDeductions,
          advanceDeducted,
          salaryPaid,
          openAdvanceBalance: Number(openAdvanceBalance.toFixed(2)),
          totalAdvanceThisMonth: Number(totalAdvanceThisMonth.toFixed(2)),
          rawOutstandingBalance: Number(rawOutstandingBalance.toFixed(2)),
          monthEndBalance,
          excessAdvance,
        },
      },
    };
  }
}

export const staffService = new StaffService();
