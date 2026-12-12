import { AttendanceStatus, FunctionOrderStatus, PaymentMethod, PurchaseBillStatus, SalaryStatus } from '@prisma/client';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ConflictError,
  UnprocessableEntityError,
  ValidationError,
} from '../../src/common/errors/app-error';
import { todayBusinessDate } from '../../src/common/utils/date';
import { toDecimal } from '../../src/common/utils/decimal';
import { prisma } from '../../src/database/prisma';
import { attendanceService } from '../../src/modules/attendance/attendance.service';
import { expensesService } from '../../src/modules/expenses/expenses.service';
import { functionsService } from '../../src/modules/functions/functions.service';
import { payrollService } from '../../src/modules/payroll/payroll.service';
import { purchasesService } from '../../src/modules/purchases/purchases.service';
import { staffService } from '../../src/modules/staff/staff.service';

vi.mock('../../src/database/prisma', () => {
  const mockTx = {
    staff: { create: vi.fn(), update: vi.fn() },
    attendance: { create: vi.fn(), update: vi.fn(), delete: vi.fn() },
    staffAdvance: { create: vi.fn(), findFirst: vi.fn(), update: vi.fn() },
    salaryRecord: { create: vi.fn(), findFirst: vi.fn(), update: vi.fn() },
    salaryDeduction: { create: vi.fn() },
    salaryAdvanceAllocation: { create: vi.fn() },
    salaryPayment: { create: vi.fn() },
    functionOrder: { create: vi.fn(), findFirst: vi.fn(), update: vi.fn() },
    functionPayment: { create: vi.fn() },
    expenseCategory: { create: vi.fn(), update: vi.fn() },
    expense: { create: vi.fn(), update: vi.fn(), delete: vi.fn() },
    supplier: {
      create: vi.fn(),
      update: vi.fn(),
      findUniqueOrThrow: vi.fn(async () => ({
        id: 'sup-1',
        outstandingBalance: '1200.00',
      })),
    },
    purchaseBill: { create: vi.fn(), findFirst: vi.fn(), update: vi.fn() },
    purchasePayment: { create: vi.fn() },
    purchaseReturn: { create: vi.fn() },
    auditLog: { create: vi.fn() },
    // Row locks (SELECT ... FOR UPDATE) taken inside transactions.
    $queryRawUnsafe: vi.fn(),
  };

  return {
    prisma: {
      staff: { findUnique: vi.fn(), findFirst: vi.fn() },
      attendance: { findUnique: vi.fn(), findFirst: vi.fn() },
      salaryRecord: { findUnique: vi.fn(), findFirst: vi.fn() },
      functionOrder: { findFirst: vi.fn() },
      expenseCategory: { findUnique: vi.fn(), findFirst: vi.fn() },
      expense: { findFirst: vi.fn() },
      supplier: { findUnique: vi.fn(), findFirst: vi.fn() },
      purchaseBill: { findUnique: vi.fn(), findFirst: vi.fn() },
      auditLog: { create: vi.fn() },
      $transaction: vi.fn(async (cb: (tx: typeof mockTx) => Promise<unknown>) => cb(mockTx)),
      __mockTx: mockTx,
    },
  };
});

const actor = {
  ownerId: '11111111-1111-1111-1111-111111111111',
  email: 'owner@srimurugabhavan.local',
  restaurantId: '22222222-2222-2222-2222-222222222222',
  requestId: 'req-p3',
};

describe('Phase 3 Business Operations Unit Tests', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('Staff: rejects duplicate staffCode in same restaurant', async () => {
    vi.mocked(prisma.staff.findUnique).mockResolvedValue({ id: 'staff-1' } as never);
    await expect(
      staffService.createStaff(actor, {
        staffCode: 'STF-001',
        fullName: 'Kumar',
        phone: '9876543210',
        designation: 'Cook',
        joiningDate: '2026-01-01',
        monthlySalary: '18000',
      }),
    ).rejects.toThrow(ConflictError);
  });

  it('Attendance: rejects duplicate attendance for same staff and date', async () => {
    vi.mocked(prisma.staff.findFirst).mockResolvedValue({
      id: 'staff-1',
      fullName: 'Kumar',
      isActive: true,
    } as never);
    vi.mocked(prisma.attendance.findUnique).mockResolvedValue({ id: 'att-1' } as never);

    await expect(
      attendanceService.recordAttendance(actor, {
        staffId: 'staff-1',
        attendanceDate: todayBusinessDate(),
        status: AttendanceStatus.PRESENT,
      }),
    ).rejects.toThrow(ConflictError);
  });

  it('Attendance: rejects marking attendance for inactive staff', async () => {
    vi.mocked(prisma.staff.findFirst).mockResolvedValue({
      id: 'staff-1',
      fullName: 'Kumar',
      isActive: false,
    } as never);

    await expect(
      attendanceService.recordAttendance(actor, {
        staffId: 'staff-1',
        attendanceDate: todayBusinessDate(),
        status: AttendanceStatus.PRESENT,
      }),
    ).rejects.toThrow(UnprocessableEntityError);
  });

  it('Payroll: rejects duplicate salary record for same staff and month', async () => {
    vi.mocked(prisma.staff.findFirst).mockResolvedValue({
      id: 'staff-1',
      fullName: 'Kumar',
      monthlySalary: toDecimal('18000.00'),
    } as never);
    vi.mocked(prisma.salaryRecord.findUnique).mockResolvedValue({ id: 'sal-1' } as never);

    await expect(
      payrollService.generateSalaryRecord(actor, {
        staffId: 'staff-1',
        salaryYear: 2026,
        salaryMonth: 12,
      }),
    ).rejects.toThrow(ConflictError);
  });

  it('Payroll: rejects salary payment exceeding outstanding balance', async () => {
    const mockTx = (prisma as unknown as { __mockTx: { salaryRecord: { findFirst: ReturnType<typeof vi.fn> } } }).__mockTx;
    mockTx.salaryRecord.findFirst.mockResolvedValue({
      id: 'sal-1',
      status: SalaryStatus.PARTIAL,
      outstandingBalance: toDecimal('5000.00'),
    });

    await expect(
      payrollService.recordSalaryPayment(actor, 'sal-1', {
        amount: '6000.00',
        paymentDate: '2026-12-05',
        paymentMethod: PaymentMethod.CASH,
      }),
    ).rejects.toThrow(ValidationError);
  });

  it('Functions: rejects payment exceeding outstanding balance', async () => {
    const mockTx = (prisma as unknown as { __mockTx: { functionOrder: { findFirst: ReturnType<typeof vi.fn> } } }).__mockTx;
    mockTx.functionOrder.findFirst.mockResolvedValue({
      id: 'fn-1',
      status: FunctionOrderStatus.CONFIRMED,
      outstandingBalance: toDecimal('10000.00'),
    });

    await expect(
      functionsService.recordPayment(actor, 'fn-1', {
        amount: '15000.00',
        paymentType: 'ADVANCE',
        paymentDate: '2026-12-01',
        paymentMethod: PaymentMethod.UPI,
      }),
    ).rejects.toThrow(ValidationError);
  });

  it('Expenses: rejects expense on inactive category', async () => {
    vi.mocked(prisma.expenseCategory.findFirst).mockResolvedValue({
      id: 'cat-1',
      name: 'Old Category',
      isActive: false,
    } as never);

    await expect(
      expensesService.createExpense(actor, {
        categoryId: 'cat-1',
        expenseDate: '2026-12-01',
        amount: '500.00',
        paymentMethod: PaymentMethod.CASH,
        description: 'Misc',
      }),
    ).rejects.toThrow(UnprocessableEntityError);
  });

  it('Purchases: rejects purchase return exceeding bill outstanding balance', async () => {
    const mockTx = (prisma as unknown as { __mockTx: { purchaseBill: { findFirst: ReturnType<typeof vi.fn> } } }).__mockTx;
    mockTx.purchaseBill.findFirst.mockResolvedValue({
      id: 'bill-1',
      supplierId: 'sup-1',
      status: PurchaseBillStatus.PARTIAL,
      outstandingBalance: toDecimal('1200.00'),
      totalReturned: toDecimal('0.00'),
      supplier: { id: 'sup-1', outstandingBalance: toDecimal('1200.00') },
    });

    await expect(
      purchasesService.recordPurchaseReturn(actor, 'bill-1', {
        returnDate: '2026-12-01',
        returnAmount: '1500.00',
        reason: 'Damaged rice bags',
      }),
    ).rejects.toThrow(ValidationError);
  });

  it('Expenses: allows same-day edit and rejects past-date edit', async () => {
    const mockTx = (prisma as unknown as { __mockTx: { expense: { update: ReturnType<typeof vi.fn> } } }).__mockTx;
    const todayDate = new Date(`${todayBusinessDate()}T00:00:00.000Z`);
    vi.mocked(prisma.expense.findFirst).mockResolvedValueOnce({
      id: 'exp-1',
      restaurantId: actor.restaurantId,
      categoryId: 'cat-1',
      expenseDate: todayDate,
      amount: toDecimal('100.00'),
      description: 'Tea',
      category: { id: 'cat-1', name: 'Misc' },
    } as never);
    mockTx.expense.update.mockResolvedValueOnce({
      id: 'exp-1',
      amount: toDecimal('150.00'),
      description: 'Tea & snacks',
    });

    const updated = await expensesService.updateExpense(actor, 'exp-1', {
      amount: '150.00',
      description: 'Tea & snacks',
    });
    expect(updated.description).toBe('Tea & snacks');

    vi.mocked(prisma.expense.findFirst).mockResolvedValueOnce({
      id: 'exp-2',
      restaurantId: actor.restaurantId,
      categoryId: 'cat-1',
      scope: 'DAILY',
      expenseDate: new Date('2020-01-01T00:00:00.000Z'),
      amount: toDecimal('100.00'),
      description: 'Old',
      category: { id: 'cat-1', name: 'Misc' },
    } as never);

    await expect(
      expensesService.updateExpense(actor, 'exp-2', { description: 'Edited' }),
    ).rejects.toThrow(UnprocessableEntityError);
  });

  it('Expenses: allows same-day delete and rejects past-date delete', async () => {
    const mockTx = (prisma as unknown as { __mockTx: { expense: { delete: ReturnType<typeof vi.fn> } } }).__mockTx;
    const todayDate = new Date(`${todayBusinessDate()}T00:00:00.000Z`);
    vi.mocked(prisma.expense.findFirst).mockResolvedValueOnce({
      id: 'exp-1',
      restaurantId: actor.restaurantId,
      expenseDate: todayDate,
      category: { id: 'cat-1', name: 'Misc' },
    } as never);
    mockTx.expense.delete.mockResolvedValueOnce({ id: 'exp-1' });

    const res = await expensesService.deleteExpense(actor, 'exp-1');
    expect(res).toEqual({ id: 'exp-1', deleted: true });

    vi.mocked(prisma.expense.findFirst).mockResolvedValueOnce({
      id: 'exp-2',
      restaurantId: actor.restaurantId,
      scope: 'DAILY',
      expenseDate: new Date('2020-01-01T00:00:00.000Z'),
      category: { id: 'cat-1', name: 'Misc' },
    } as never);

    await expect(expensesService.deleteExpense(actor, 'exp-2')).rejects.toThrow(
      UnprocessableEntityError,
    );
  });

  it('Staff: reactivates an inactive staff member and rejects already active', async () => {
    const mockTx = (prisma as unknown as { __mockTx: { staff: { update: ReturnType<typeof vi.fn> } } }).__mockTx;
    vi.mocked(prisma.staff.findFirst).mockResolvedValueOnce({
      id: 'staff-1',
      restaurantId: actor.restaurantId,
      fullName: 'Kumar',
      isActive: false,
    } as never);
    mockTx.staff.update.mockResolvedValueOnce({
      id: 'staff-1',
      fullName: 'Kumar',
      isActive: true,
    });

    const reactivated = await staffService.activateStaff(actor, 'staff-1');
    expect(reactivated.isActive).toBe(true);

    vi.mocked(prisma.staff.findFirst).mockResolvedValueOnce({
      id: 'staff-1',
      restaurantId: actor.restaurantId,
      fullName: 'Kumar',
      isActive: true,
    } as never);

    await expect(staffService.activateStaff(actor, 'staff-1')).rejects.toThrow(ConflictError);
  });
});
