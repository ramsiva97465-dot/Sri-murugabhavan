import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { ChevronLeft, ChevronRight, Phone, Plus } from 'lucide-react';
import {
  apiRequest,
  getApiErrorMessage,
  getApiValidationDetails,
  newIdempotencyKey,
} from '../lib/api';
import { formatCurrency, formatDateDisplay, todayIsoDate } from '../lib/format';
import { useToast } from '../lib/toast';
import type { PaymentMethod, SalaryRecord, StaffMember } from '../lib/types';
import {
  ConfirmDialog,
  EmptyState,
  ErrorState,
  LoadingState,
  Modal,
  PageHeader,
  StatusBadge,
} from '../components/UiPrimitives';

const QUICK_DESIGNATIONS = ['Master Cook', 'Cook', 'Helper', 'Server', 'Cleaner', 'Cashier'];
const PAYMENT_METHODS: PaymentMethod[] = ['CASH', 'UPI', 'BANK_TRANSFER', 'CHEQUE', 'OTHER'];
const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

export function StaffPage({ embedded = false }: { embedded?: boolean }) {
  const { showToast } = useToast();
  const queryClient = useQueryClient();

  const [search, setSearch] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<StaffMember | null>(null);
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [designation, setDesignation] = useState('');
  const [joiningDate, setJoiningDate] = useState(todayIsoDate());
  const [monthlySalary, setMonthlySalary] = useState('');
  const [perDaySalary, setPerDaySalary] = useState('');
  const [perDayManuallyEdited, setPerDayManuallyEdited] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const now = new Date();
  const [deactivateTarget, setDeactivateTarget] = useState<StaffMember | null>(null);
  const [activateTarget, setActivateTarget] = useState<StaffMember | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<StaffMember | null>(null);
  const [deleteStep, setDeleteStep] = useState<1 | 2>(1);
  const [historyStaffId, setHistoryStaffId] = useState<string | null>(null);
  const [summaryYear, setSummaryYear] = useState(now.getFullYear());
  const [summaryMonth, setSummaryMonth] = useState(now.getMonth() + 1);
  const [detailAction, setDetailAction] = useState<'none' | 'advance' | 'pay'>('none');
  const [advAmount, setAdvAmount] = useState('');
  const [advDate, setAdvDate] = useState(todayIsoDate());
  const [advMethod, setAdvMethod] = useState<PaymentMethod>('CASH');
  const [payAmount, setPayAmount] = useState('');
  const [payDate, setPayDate] = useState(todayIsoDate());
  const [payMethod, setPayMethod] = useState<PaymentMethod>('CASH');

  const openStaffSummary = (staffId: string) => {
    setHistoryStaffId(staffId);
    setSummaryYear(now.getFullYear());
    setSummaryMonth(now.getMonth() + 1);
    setDetailAction('none');
    setAdvAmount('');
    setPayAmount('');
  };

  const shiftSummaryMonth = (delta: number) => {
    const d = new Date(summaryYear, summaryMonth - 1 + delta, 1);
    setSummaryYear(d.getFullYear());
    setSummaryMonth(d.getMonth() + 1);
    setDetailAction('none');
  };

  const staffQuery = useQuery({
    queryKey: ['staff', search],
    queryFn: () => {
      const params = new URLSearchParams({ limit: '100' });
      if (search.trim()) params.set('search', search.trim());
      return apiRequest<StaffMember[]>(`/staff?${params.toString()}`);
    },
  });

  const historyQuery = useQuery({
    queryKey: ['staff-history', historyStaffId, summaryYear, summaryMonth],
    enabled: Boolean(historyStaffId),
    queryFn: () =>
      apiRequest<{
        staff: StaffMember;
        recentAttendances: Array<{ id: string; attendanceDate: string; status: string }>;
        salaryRecords: Array<{
          id: string;
          salaryYear: number;
          salaryMonth: number;
          baseSalary: string;
          totalAdvanceAllocated: string;
          netPayable: string;
          totalPaid: string;
          outstandingBalance: string;
          status: string;
        }>;
        advances: Array<{ id: string; advanceDate: string; amount: string; remainingAmount: string; status: string }>;
        monthlySummary: {
          year: number;
          month: number;
          attendance: {
            presentDays: number;
            halfDays: number;
            absentDays: number;
            leaveDays: number;
            totalMarkedDays: number;
          };
          payroll: {
            salaryRecordId: string | null;
            salaryStatus: string;
            monthlySalary: number;
            perDaySalary: number;
            workedDays: number;
            earnedSalary: number;
            totalDeductions: number;
            advanceDeducted: number;
            salaryPaid: number;
            openAdvanceBalance: number;
            totalAdvanceThisMonth: number;
            rawOutstandingBalance: number;
            monthEndBalance: number;
            excessAdvance: number;
          };
        };
      }>(`/staff/${historyStaffId}/history?year=${summaryYear}&month=${summaryMonth}`),
  });

  const issueAdvanceMutation = useMutation({
    mutationFn: () =>
      apiRequest('/payroll/advances', {
        method: 'POST',
        idempotencyKey: newIdempotencyKey(),
        body: JSON.stringify({
          staffId: historyStaffId,
          amount: advAmount,
          advanceDate: advDate,
          paymentMethod: advMethod,
        }),
      }),
    onSuccess: () => {
      showToast('Advance issued');
      setAdvAmount('');
      setDetailAction('none');
      void queryClient.invalidateQueries({ queryKey: ['staff-history'] });
      void queryClient.invalidateQueries({ queryKey: ['payroll-advances'] });
      void queryClient.invalidateQueries({ queryKey: ['payroll-salaries'] });
    },
    onError: (err) => showToast(getApiErrorMessage(err, 'Failed to issue advance'), 'error'),
  });

  const settleMonthEndMutation = useMutation({
    mutationFn: async (opts: { payAfterDeduct: boolean }) => {
      const detail = historyQuery.data?.data;
      if (!detail || !historyStaffId) throw new Error('Staff data not loaded');

      let salaryId = detail.monthlySummary.payroll.salaryRecordId;
      let remainingSalary = detail.monthlySummary.payroll.rawOutstandingBalance;

      if (!salaryId) {
        const created = await apiRequest<SalaryRecord>('/payroll/salaries', {
          method: 'POST',
          idempotencyKey: newIdempotencyKey(),
          body: JSON.stringify({
            staffId: historyStaffId,
            salaryYear: summaryYear,
            salaryMonth: summaryMonth,
          }),
        });
        salaryId = created.data.id;
        remainingSalary = Number(created.data.outstandingBalance);
      }

      const openAdvances = detail.advances.filter((a) => Number(a.remainingAmount) > 0);
      for (const adv of openAdvances) {
        if (remainingSalary <= 0) break;
        const advRem = Number(adv.remainingAmount);
        const alloc = Math.min(advRem, remainingSalary);
        if (alloc <= 0) continue;
        const updated = await apiRequest<SalaryRecord>(`/payroll/salaries/${salaryId}/allocate-advance`, {
          method: 'POST',
          body: JSON.stringify({
            staffAdvanceId: adv.id,
            allocatedAmount: alloc.toFixed(2),
          }),
        });
        remainingSalary = Number(updated.data.outstandingBalance);
      }

      if (opts.payAfterDeduct && Number(payAmount) > 0) {
        await apiRequest(`/payroll/salaries/${salaryId}/payments`, {
          method: 'POST',
          idempotencyKey: newIdempotencyKey(),
          body: JSON.stringify({
            amount: payAmount,
            paymentDate: payDate,
            paymentMethod: payMethod,
          }),
        });
      }
    },
    onSuccess: (_data, vars) => {
      showToast(vars.payAfterDeduct ? 'Advance deducted & salary paid' : 'Advance deducted from salary');
      setPayAmount('');
      setDetailAction('none');
      void queryClient.invalidateQueries({ queryKey: ['staff-history'] });
      void queryClient.invalidateQueries({ queryKey: ['payroll-advances'] });
      void queryClient.invalidateQueries({ queryKey: ['payroll-salaries'] });
    },
    onError: (err) => showToast(getApiErrorMessage(err, 'Failed to settle month-end salary'), 'error'),
  });

  const saveMutation = useMutation({
    mutationFn: () => {
      if (editing) {
        return apiRequest<StaffMember>(`/staff/${editing.id}`, {
          method: 'PATCH',
          body: JSON.stringify({
            fullName,
            phone,
            designation,
            joiningDate,
            monthlySalary,
            ...(perDaySalary.trim() ? { perDaySalary: perDaySalary.trim() } : {}),
          }),
        });
      }
      const generatedCode = `STF-${Date.now().toString().slice(-6)}`;
      return apiRequest<StaffMember>('/staff', {
        method: 'POST',
        idempotencyKey: newIdempotencyKey(),
        body: JSON.stringify({
          staffCode: generatedCode,
          fullName,
          phone,
          designation,
          joiningDate,
          monthlySalary,
          ...(perDaySalary.trim() ? { perDaySalary: perDaySalary.trim() } : {}),
        }),
      });
    },
    onSuccess: () => {
      showToast(editing ? 'Staff updated' : 'Staff member added');
      setModalOpen(false);
      setEditing(null);
      setFieldErrors({});
      void queryClient.invalidateQueries({ queryKey: ['staff'] });
      void queryClient.invalidateQueries({ queryKey: ['attendance-active-staff'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard-attendance-today'] });
    },
    onError: (err) => {
      const { fieldErrors: mapped } = getApiValidationDetails(err);
      if (Object.keys(mapped).length > 0) {
        setFieldErrors(mapped);
      }
      showToast(getApiErrorMessage(err, 'Failed to save staff'), 'error');
    },
  });

  const deactivateMutation = useMutation({
    mutationFn: (id: string) =>
      apiRequest<StaffMember>(`/staff/${id}/deactivate`, { method: 'POST' }),
    onSuccess: () => {
      setDeactivateTarget(null);
      showToast('Staff member deactivated · ஊழியர் இடைநிறுத்தப்பட்டார்');
      void queryClient.invalidateQueries({ queryKey: ['staff'] });
      void queryClient.invalidateQueries({ queryKey: ['attendance-active-staff'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard-attendance-today'] });
    },
    onError: (err) => {
      showToast(getApiErrorMessage(err, 'Failed to deactivate'), 'error');
    },
  });

  const activateMutation = useMutation({
    mutationFn: (id: string) =>
      apiRequest<StaffMember>(`/staff/${id}/activate`, { method: 'POST' }),
    onSuccess: () => {
      setActivateTarget(null);
      showToast('Staff member activated · ஊழியர் மீண்டும் செயல்படுத்தப்பட்டார்');
      void queryClient.invalidateQueries({ queryKey: ['staff'] });
      void queryClient.invalidateQueries({ queryKey: ['attendance-active-staff'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard-attendance-today'] });
    },
    onError: (err) => {
      showToast(getApiErrorMessage(err, 'Failed to activate'), 'error');
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) =>
      apiRequest<{ id: string; deleted: boolean }>(`/staff/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      setDeleteTarget(null);
      setDeleteStep(1);
      setModalOpen(false);
      setEditing(null);
      showToast('Staff member deleted · ஊழியர் நீக்கப்பட்டார்');
      void queryClient.invalidateQueries({ queryKey: ['staff'] });
      void queryClient.invalidateQueries({ queryKey: ['attendance-active-staff'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard-attendance-today'] });
    },
    onError: (err) => {
      showToast(getApiErrorMessage(err, 'Failed to delete staff member'), 'error');
    },
  });

  const staffList = staffQuery.data?.data ?? [];

  const addStaffButton = (
    <button
      type="button"
      onClick={() => {
        setEditing(null);
        setFullName('');
        setPhone('');
        setDesignation('');
        setJoiningDate(todayIsoDate());
        setMonthlySalary('');
        setPerDaySalary('');
        setPerDayManuallyEdited(false);
        setFieldErrors({});
        setModalOpen(true);
      }}
      className="btn-primary"
    >
      <Plus className="h-4 w-4" />
      <span>Add Staff</span>
    </button>
  );

  return (
    <div className="space-y-3">
      {!embedded ? (
        <PageHeader
          title="Staff"
          subtitle="Employees and monthly salaries"
          actions={addStaffButton}
        />
      ) : null}

      <div className="flex items-center gap-2">
        <input
          type="text"
          placeholder="Search staff..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="input-field min-w-0 flex-1"
        />
        {embedded && <div className="shrink-0">{addStaffButton}</div>}
      </div>

      {staffQuery.isLoading && <LoadingState />}
      {staffQuery.isError && <ErrorState message="Failed to load staff list" />}
      {!staffQuery.isLoading && staffList.length === 0 && (
        <EmptyState title="No staff members found" description="Add your first employee to track attendance and payroll." />
      )}

      {staffList.length > 0 && (
        <>
          {/* Mobile Card List */}
          <div className="space-y-2 md:hidden">
            {staffList.map((s) => (
              <div
                key={s.id}
                onClick={() => openStaffSummary(s.id)}
                className="card-surface cursor-pointer space-y-2.5 p-3 transition-colors hover:border-ember-primary/50"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#0B5226]/10 text-xs font-semibold text-[#0B5226]">
                      {s.fullName
                        .split(' ')
                        .slice(0, 2)
                        .map((w) => w[0]?.toUpperCase() ?? '')
                        .join('')}
                    </div>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-ember-text">{s.fullName}</p>
                      <div className="flex flex-wrap items-center gap-x-1.5 text-xs text-ember-muted">
                        <span className="truncate">{s.designation}</span>
                        <span>·</span>
                        <a
                          href={`tel:${s.phone}`}
                          onClick={(e) => e.stopPropagation()}
                          className="inline-flex items-center gap-1 font-medium text-ember-primary hover:underline"
                        >
                          <Phone className="h-3 w-3 shrink-0" />
                          <span>{s.phone}</span>
                        </a>
                      </div>
                    </div>
                  </div>
                  <div className="shrink-0 text-right">
                    <p className="num-cell text-sm font-semibold text-ember-text">
                      {formatCurrency(s.monthlySalary)}
                    </p>
                    <p className={`text-[11px] font-medium ${s.isActive ? 'text-[#3F7658]' : 'text-ember-muted'}`}>
                      {s.isActive ? 'Active' : 'Inactive'}
                    </p>
                  </div>
                </div>
                <div className="grid grid-cols-3 gap-1.5 border-t border-ember-border/50 pt-2">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      openStaffSummary(s.id);
                    }}
                    className="btn-sm-secondary justify-center py-1 text-xs"
                  >
                    Salary
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setEditing(s);
                      setFullName(s.fullName);
                      setPhone(s.phone);
                      setDesignation(s.designation);
                      setJoiningDate(formatDateDisplay(s.joiningDate));
                      setMonthlySalary(s.monthlySalary);
                      const pDay =
                        s.perDaySalary && Number(s.perDaySalary) > 0
                          ? s.perDaySalary
                          : s.monthlySalary
                            ? (Number(s.monthlySalary) / 30).toFixed(2)
                            : '';
                      setPerDaySalary(pDay);
                      setPerDayManuallyEdited(Boolean(s.perDaySalary && Number(s.perDaySalary) > 0));
                      setFieldErrors({});
                      setModalOpen(true);
                    }}
                    className="btn-sm-secondary justify-center py-1 text-xs"
                  >
                    Edit
                  </button>
                  {s.isActive ? (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setDeactivateTarget(s);
                      }}
                      className="btn-sm-secondary justify-center border-ember-error/30 py-1 text-xs text-ember-error"
                    >
                      Deactivate
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setActivateTarget(s);
                      }}
                      className="btn-sm-secondary justify-center border-[#3F7658]/40 py-1 text-xs text-[#3F7658]"
                    >
                      Activate
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>

          {/* Desktop Table */}
          <div className="card-surface hidden overflow-x-auto md:block">
          <table className="w-full text-left text-sm">
            <thead className="table-header">
              <tr>
                <th className="px-4 py-3">Full Name</th>
                <th className="px-4 py-3">Designation</th>
                <th className="px-4 py-3">Phone</th>
                <th className="px-4 py-3 text-right">Monthly Salary</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-ember-border/60">
              {staffList.map((s) => (
                <tr
                  key={s.id}
                  onClick={() => openStaffSummary(s.id)}
                  className="cursor-pointer transition-colors hover:bg-[#FAF7F2]"
                >
                  <td className="px-4 py-3 font-semibold">{s.fullName}</td>
                  <td className="px-4 py-3">{s.designation}</td>
                  <td className="px-4 py-3">{s.phone}</td>
                  <td className="px-4 py-3 text-right font-semibold">
                    {formatCurrency(s.monthlySalary)}
                  </td>
                  <td className="px-4 py-3">
                    <StatusBadge
                      status={s.isActive ? 'Active' : 'Inactive'}
                      tone={s.isActive ? 'green' : 'neutral'}
                    />
                  </td>
                  <td className="px-4 py-3 text-right space-x-2">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        openStaffSummary(s.id);
                      }}
                      className="rounded-lg border border-ember-border px-2.5 py-1 text-xs font-semibold"
                    >
                      Salary
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setEditing(s);
                        setFullName(s.fullName);
                        setPhone(s.phone);
                        setDesignation(s.designation);
                        setJoiningDate(formatDateDisplay(s.joiningDate));
                        setMonthlySalary(s.monthlySalary);
                        const pDay =
                          s.perDaySalary && Number(s.perDaySalary) > 0
                            ? s.perDaySalary
                            : s.monthlySalary
                              ? (Number(s.monthlySalary) / 30).toFixed(2)
                              : '';
                        setPerDaySalary(pDay);
                        setPerDayManuallyEdited(Boolean(s.perDaySalary && Number(s.perDaySalary) > 0));
                        setFieldErrors({});
                        setModalOpen(true);
                      }}
                      className="rounded-lg border border-ember-border px-2.5 py-1 text-xs font-semibold"
                    >
                      Edit
                    </button>
                    {s.isActive ? (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setDeactivateTarget(s);
                        }}
                        className="rounded-lg border border-ember-error/30 px-2.5 py-1 text-xs font-semibold text-ember-error"
                      >
                        Deactivate
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setActivateTarget(s);
                        }}
                        className="rounded-lg border border-[#3F7658]/40 px-2.5 py-1 text-xs font-semibold text-[#3F7658]"
                      >
                        Activate
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        </>
      )}

      <Modal
        open={modalOpen}
        title={editing ? 'Edit Staff Member' : 'Add Staff Member'}
        onClose={() => {
          setModalOpen(false);
          setFieldErrors({});
        }}
      >
        <form
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            const nextErrors: Record<string, string> = {};
            if (!fullName.trim()) nextErrors.fullName = 'Full name is required';
            if (!phone.trim() || phone.trim().length < 5) {
              nextErrors.phone = 'Phone number must be at least 5 characters';
            }
            if (!designation.trim()) nextErrors.designation = 'Designation is required';
            if (!joiningDate) nextErrors.joiningDate = 'Joining date is required';
            if (!monthlySalary.trim() || !/^\d+(\.\d{1,2})?$/.test(monthlySalary.trim())) {
              nextErrors.monthlySalary = 'Monthly salary must be a valid non-negative amount';
            }
            if (Object.keys(nextErrors).length > 0) {
              setFieldErrors(nextErrors);
              showToast(Object.values(nextErrors)[0], 'error');
              return;
            }
            setFieldErrors({});
            saveMutation.mutate();
          }}
          className="space-y-4"
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="staff-full-name" className="block text-xs font-semibold">
                Full Name *
              </label>
              <input
                id="staff-full-name"
                type="text"
                value={fullName}
                onChange={(e) => {
                  setFullName(e.target.value);
                  if (fieldErrors.fullName) setFieldErrors((p) => ({ ...p, fullName: '' }));
                }}
                className="mt-1 w-full rounded-lg border border-ember-border px-3 py-2 text-sm"
                required
              />
              {fieldErrors.fullName && (
                <p role="alert" className="mt-1 text-xs font-medium text-ember-primary">
                  {fieldErrors.fullName}
                </p>
              )}
            </div>
            <div>
              <label htmlFor="staff-phone" className="block text-xs font-semibold">
                Phone *
              </label>
              <input
                id="staff-phone"
                type="text"
                inputMode="tel"
                value={phone}
                onChange={(e) => {
                  setPhone(e.target.value);
                  if (fieldErrors.phone) setFieldErrors((p) => ({ ...p, phone: '' }));
                }}
                className="mt-1 w-full rounded-lg border border-ember-border px-3 py-2 text-sm"
                required
              />
              {fieldErrors.phone && (
                <p role="alert" className="mt-1 text-xs font-medium text-ember-primary">
                  {fieldErrors.phone}
                </p>
              )}
            </div>
            <div>
              <label htmlFor="staff-designation" className="block text-xs font-semibold">
                Designation *
              </label>
              <input
                id="staff-designation"
                type="text"
                placeholder="e.g., Master Cook, Server"
                value={designation}
                onChange={(e) => {
                  setDesignation(e.target.value);
                  if (fieldErrors.designation) setFieldErrors((p) => ({ ...p, designation: '' }));
                }}
                className="mt-1 w-full rounded-lg border border-ember-border px-3 py-2 text-sm"
                required
              />
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {QUICK_DESIGNATIONS.map((role) => (
                  <button
                    key={role}
                    type="button"
                    onClick={() => {
                      setDesignation(role);
                      if (fieldErrors.designation)
                        setFieldErrors((p) => ({ ...p, designation: '' }));
                    }}
                    className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition-colors ${
                      designation === role
                        ? 'border-ember-primary bg-ember-primary/10 text-ember-primary'
                        : 'border-ember-border bg-ember-bg text-ember-muted hover:text-ember-text'
                    }`}
                  >
                    {role}
                  </button>
                ))}
              </div>
              {fieldErrors.designation && (
                <p role="alert" className="mt-1 text-xs font-medium text-ember-primary">
                  {fieldErrors.designation}
                </p>
              )}
            </div>
            <div>
              <label htmlFor="staff-joining-date" className="block text-xs font-semibold">
                Joining Date *
              </label>
              <input
                id="staff-joining-date"
                type="date"
                value={joiningDate}
                onChange={(e) => {
                  setJoiningDate(e.target.value);
                  if (fieldErrors.joiningDate) setFieldErrors((p) => ({ ...p, joiningDate: '' }));
                }}
                className="mt-1 w-full rounded-lg border border-ember-border px-3 py-2 text-sm"
                required
              />
              {fieldErrors.joiningDate && (
                <p role="alert" className="mt-1 text-xs font-medium text-ember-primary">
                  {fieldErrors.joiningDate}
                </p>
              )}
            </div>
            <div>
              <label htmlFor="staff-salary" className="block text-xs font-semibold">
                Monthly Salary (₹) *
              </label>
              <input
                id="staff-salary"
                type="number"
                inputMode="decimal"
                step="0.01"
                value={monthlySalary}
                onChange={(e) => {
                  const val = e.target.value;
                  setMonthlySalary(val);
                  if (!perDayManuallyEdited) {
                    const num = Number(val);
                    setPerDaySalary(val && !Number.isNaN(num) && num > 0 ? (num / 30).toFixed(2) : '');
                  }
                  if (fieldErrors.monthlySalary)
                    setFieldErrors((p) => ({ ...p, monthlySalary: '' }));
                }}
                className="mt-1 w-full rounded-lg border border-ember-border px-3 py-2 text-sm"
                required
              />
              {fieldErrors.monthlySalary && (
                <p role="alert" className="mt-1 text-xs font-medium text-ember-primary">
                  {fieldErrors.monthlySalary}
                </p>
              )}
            </div>
            <div>
              <label htmlFor="staff-per-day-salary" className="block text-xs font-semibold">
                Per Day Salary (₹)
              </label>
              <input
                id="staff-per-day-salary"
                type="number"
                inputMode="decimal"
                step="0.01"
                value={perDaySalary}
                onChange={(e) => {
                  setPerDaySalary(e.target.value);
                  setPerDayManuallyEdited(e.target.value.trim().length > 0);
                  if (fieldErrors.perDaySalary)
                    setFieldErrors((p) => ({ ...p, perDaySalary: '' }));
                }}
                placeholder="Auto: Monthly ÷ 30"
                className="mt-1 w-full rounded-lg border border-ember-border px-3 py-2 text-sm"
              />
              {fieldErrors.perDaySalary && (
                <p role="alert" className="mt-1 text-xs font-medium text-ember-primary">
                  {fieldErrors.perDaySalary}
                </p>
              )}
            </div>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            {editing ? (
              <button
                type="button"
                onClick={() => {
                  setDeleteTarget(editing);
                  setDeleteStep(1);
                }}
                className="rounded-lg border border-ember-error/40 bg-ember-error/10 px-3.5 py-2 text-sm font-semibold text-ember-error hover:bg-ember-error/15"
              >
                Delete · நீக்கு
              </button>
            ) : (
              <span />
            )}
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setModalOpen(false)} className="rounded-lg border px-4 py-2 text-sm font-semibold">
                Cancel
              </button>
              <button type="submit" disabled={saveMutation.isPending} className="rounded-lg bg-ember-primary hover:bg-ember-primary-hover px-4 py-2 text-sm font-semibold text-white">
                Save
              </button>
            </div>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(historyStaffId)}
        title={
          historyQuery.data
            ? `${historyQuery.data.data.staff.fullName} · ${historyQuery.data.data.staff.designation}`
            : 'Staff Monthly Summary'
        }
        onClose={() => {
          setHistoryStaffId(null);
          setDetailAction('none');
        }}
      >
        {historyQuery.isLoading && <LoadingState />}
        {historyQuery.data && (() => {
          const { attendance, payroll } = historyQuery.data.data.monthlySummary;
          const monthLabel = `${MONTH_NAMES[summaryMonth - 1]} ${summaryYear}`;
          const totalAdvanceTaken = payroll.advanceDeducted + payroll.openAdvanceBalance;

          return (
            <div className="space-y-4 text-sm">
              {/* Month Switcher */}
              <div className="flex items-center justify-between rounded-xl border border-ember-border bg-[#FAF7F2] px-3 py-2">
                <button
                  type="button"
                  onClick={() => shiftSummaryMonth(-1)}
                  className="flex h-8 w-8 items-center justify-center rounded-lg border border-ember-border bg-white text-ember-text hover:bg-ember-bg"
                  aria-label="Previous month"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <span className="font-semibold text-ember-text">{monthLabel}</span>
                <button
                  type="button"
                  onClick={() => shiftSummaryMonth(1)}
                  className="flex h-8 w-8 items-center justify-center rounded-lg border border-ember-border bg-white text-ember-text hover:bg-ember-bg"
                  aria-label="Next month"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>

              {/* Attendance Summary for the Month */}
              <div className="rounded-xl border border-ember-border/80 bg-[#FAF7F2] p-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wide text-ember-muted">
                    Attendance ({MONTH_NAMES[summaryMonth - 1]})
                  </span>
                  <span className="text-xs text-ember-muted">
                    {attendance.totalMarkedDays} days marked
                  </span>
                </div>
                <div className="mt-2 grid grid-cols-4 gap-2 text-center">
                  <div className="rounded-lg bg-[#3F7658]/10 px-2 py-2">
                    <p className="num-cell text-lg font-bold text-[#3F7658]">
                      {attendance.presentDays}
                    </p>
                    <p className="text-[11px] font-medium text-[#3F7658]">Present</p>
                  </div>
                  <div className="rounded-lg bg-[#D49A53]/15 px-2 py-2">
                    <p className="num-cell text-lg font-bold text-[#9A6320]">
                      {attendance.halfDays}
                    </p>
                    <p className="text-[11px] font-medium text-[#9A6320]">Half Day</p>
                  </div>
                  <div className="rounded-lg bg-ember-error/10 px-2 py-2">
                    <p className="num-cell text-lg font-bold text-ember-error">
                      {attendance.absentDays}
                    </p>
                    <p className="text-[11px] font-medium text-ember-error">Absent</p>
                  </div>
                  <div className="rounded-lg bg-black/5 px-2 py-2">
                    <p className="num-cell text-lg font-bold text-ember-text">
                      {attendance.leaveDays}
                    </p>
                    <p className="text-[11px] font-medium text-ember-muted">Leave</p>
                  </div>
                </div>
              </div>

              {/* Month-End Salary & Advance Balance */}
              <div className="rounded-xl border border-ember-border bg-white p-3.5 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wide text-ember-muted">
                    Month-End Salary Calculation
                  </span>
                  <StatusBadge
                    status={
                      payroll.salaryStatus === 'NOT_GENERATED'
                        ? 'Pending'
                        : payroll.salaryStatus
                    }
                    tone={
                      payroll.salaryStatus === 'PAID'
                        ? 'green'
                        : payroll.salaryStatus === 'PARTIAL'
                          ? 'amber'
                          : 'neutral'
                    }
                  />
                </div>
                <div className="space-y-1.5 pt-1 text-xs sm:text-sm">
                  <div className="flex justify-between">
                    <span className="text-ember-muted">Monthly Salary (மாத சம்பளம்)</span>
                    <span className="num-cell font-semibold text-ember-text">
                      {formatCurrency(payroll.monthlySalary)}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-ember-muted">Per Day Salary (நாள் சம்பளம்)</span>
                    <span className="num-cell font-semibold text-ember-text">
                      {formatCurrency(payroll.perDaySalary)}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-ember-muted">
                      Earned Salary ({attendance.presentDays} Present + {attendance.halfDays} Half = {payroll.workedDays} days)
                    </span>
                    <span className="num-cell font-semibold text-ember-text">
                      {formatCurrency(payroll.earnedSalary)}
                    </span>
                  </div>
                  {payroll.totalDeductions > 0 && (
                    <div className="flex justify-between text-ember-error">
                      <span>Other Deductions</span>
                      <span className="num-cell font-medium">
                        − {formatCurrency(payroll.totalDeductions)}
                      </span>
                    </div>
                  )}
                  {totalAdvanceTaken > 0 && (
                    <div className="flex justify-between text-amber-800">
                      <span>
                        Advance Taken
                        {payroll.advanceDeducted > 0 && payroll.openAdvanceBalance > 0
                          ? ` (${formatCurrency(payroll.advanceDeducted)} deducted, ${formatCurrency(payroll.openAdvanceBalance)} pending)`
                          : payroll.advanceDeducted > 0
                            ? ' (deducted)'
                            : ' (to deduct at month-end)'}
                      </span>
                      <span className="num-cell font-semibold">
                        − {formatCurrency(totalAdvanceTaken)}
                      </span>
                    </div>
                  )}
                  <div className="flex justify-between">
                    <span className="text-ember-muted">Salary Paid So Far (கொடுத்தது)</span>
                    <span className="num-cell font-semibold text-[#3F7658]">
                      − {formatCurrency(payroll.salaryPaid)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between border-t border-ember-border pt-2">
                    <span className="font-bold text-ember-text">Month-End Balance (பாக்கி)</span>
                    <span
                      className={`num-cell text-base font-bold ${
                        payroll.monthEndBalance === 0 ? 'text-[#3F7658]' : 'text-ember-primary'
                      }`}
                    >
                      {formatCurrency(payroll.monthEndBalance)}
                    </span>
                  </div>
                  {payroll.excessAdvance > 0 && (
                    <p className="rounded-lg bg-amber-50 px-2.5 py-1.5 text-xs font-medium text-amber-800">
                      Advance exceeds salary by {formatCurrency(payroll.excessAdvance)} (carries forward).
                    </p>
                  )}
                </div>

                {/* Quick Actions */}
                <div className="flex flex-wrap gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => {
                      setAdvDate(todayIsoDate());
                      setDetailAction(detailAction === 'advance' ? 'none' : 'advance');
                    }}
                    className="btn-sm-secondary flex-1 justify-center"
                  >
                    + Give Advance (முன்பணம்)
                  </button>
                  {payroll.monthEndBalance > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setPayAmount(payroll.monthEndBalance.toFixed(2));
                        setPayDate(todayIsoDate());
                        setDetailAction(detailAction === 'pay' ? 'none' : 'pay');
                      }}
                      className="btn-primary flex-1 justify-center py-2 text-xs"
                    >
                      Pay Balance (சம்பளம் கொடு)
                    </button>
                  )}
                  {payroll.monthEndBalance === 0 &&
                    payroll.openAdvanceBalance > 0 &&
                    payroll.rawOutstandingBalance > 0 && (
                      <button
                        type="button"
                        disabled={settleMonthEndMutation.isPending}
                        onClick={() => settleMonthEndMutation.mutate({ payAfterDeduct: false })}
                        className="btn-primary flex-1 justify-center py-2 text-xs"
                      >
                        {settleMonthEndMutation.isPending ? 'Deducting...' : 'Deduct Advance'}
                      </button>
                    )}
                </div>

                {detailAction === 'advance' && (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      issueAdvanceMutation.mutate();
                    }}
                    className="mt-2 space-y-2 rounded-lg border border-ember-border bg-[#FAF7F2] p-3"
                  >
                    <p className="text-xs font-semibold text-ember-text">Issue Advance</p>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                      <input
                        type="number" inputMode="decimal"
                        step="0.01"
                        min="1"
                        placeholder="Amount (₹)"
                        value={advAmount}
                        onChange={(e) => setAdvAmount(e.target.value)}
                        className="input-field text-xs"
                        required
                      />
                      <input
                        type="date"
                        value={advDate}
                        onChange={(e) => setAdvDate(e.target.value)}
                        className="input-field text-xs"
                        required
                      />
                      <select
                        value={advMethod}
                        onChange={(e) => setAdvMethod(e.target.value as PaymentMethod)}
                        className="input-field text-xs"
                      >
                        {PAYMENT_METHODS.map((m) => (
                          <option key={m} value={m}>
                            {m}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setDetailAction('none')}
                        className="btn-sm-secondary"
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        disabled={issueAdvanceMutation.isPending}
                        className="btn-primary py-1.5 text-xs"
                      >
                        {issueAdvanceMutation.isPending ? 'Saving...' : 'Save Advance'}
                      </button>
                    </div>
                  </form>
                )}

                {detailAction === 'pay' && (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      settleMonthEndMutation.mutate({ payAfterDeduct: true });
                    }}
                    className="mt-2 space-y-2 rounded-lg border border-ember-border bg-[#FAF7F2] p-3"
                  >
                    <p className="text-xs font-semibold text-ember-text">
                      {payroll.openAdvanceBalance > 0
                        ? `Deduct ${formatCurrency(Math.min(payroll.openAdvanceBalance, payroll.rawOutstandingBalance))} Advance & Pay Salary`
                        : 'Pay Month-End Salary'}
                    </p>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                      <input
                        type="number" inputMode="decimal"
                        step="0.01"
                        min="0.01"
                        max={payroll.monthEndBalance}
                        placeholder="Amount (₹)"
                        value={payAmount}
                        onChange={(e) => setPayAmount(e.target.value)}
                        className="input-field text-xs"
                        required
                      />
                      <input
                        type="date"
                        value={payDate}
                        onChange={(e) => setPayDate(e.target.value)}
                        className="input-field text-xs"
                        required
                      />
                      <select
                        value={payMethod}
                        onChange={(e) => setPayMethod(e.target.value as PaymentMethod)}
                        className="input-field text-xs"
                      >
                        {PAYMENT_METHODS.map((m) => (
                          <option key={m} value={m}>
                            {m}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setDetailAction('none')}
                        className="btn-sm-secondary"
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        disabled={settleMonthEndMutation.isPending}
                        className="btn-primary py-1.5 text-xs"
                      >
                        {settleMonthEndMutation.isPending ? 'Processing...' : 'Confirm Payment'}
                      </button>
                    </div>
                  </form>
                )}
              </div>

              {/* Advances History */}
              <div>
                <h4 className="font-bold">Advances ({historyQuery.data.data.advances.length})</h4>
                {historyQuery.data.data.advances.length === 0 ? (
                  <p className="mt-1 text-xs text-ember-muted">No advances recorded.</p>
                ) : (
                  <div className="mt-1 space-y-1">
                    {historyQuery.data.data.advances.map((adv) => (
                      <div key={adv.id} className="flex justify-between rounded border px-3 py-2 text-xs">
                        <span>{formatDateDisplay(adv.advanceDate)}</span>
                        <span>
                          Amount: {formatCurrency(adv.amount)} | Pending: {formatCurrency(adv.remainingAmount)} ({adv.status})
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Salary Records */}
              <div>
                <h4 className="font-bold">Salary Records ({historyQuery.data.data.salaryRecords.length})</h4>
                {historyQuery.data.data.salaryRecords.length === 0 ? (
                  <p className="mt-1 text-xs text-ember-muted">No salary records generated yet.</p>
                ) : (
                  <div className="mt-1 space-y-1">
                    {historyQuery.data.data.salaryRecords.map((sr) => (
                      <div key={sr.id} className="flex justify-between rounded border px-3 py-2 text-xs">
                        <span>
                          {sr.salaryYear}-{String(sr.salaryMonth).padStart(2, '0')}
                        </span>
                        <span>
                          Paid: {formatCurrency(sr.totalPaid)} | Adv: {formatCurrency(sr.totalAdvanceAllocated)} | Due: {formatCurrency(sr.outstandingBalance)} ({sr.status})
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          );
        })()}
      </Modal>

      <ConfirmDialog
        open={Boolean(deactivateTarget)}
        title="Deactivate Staff Member?"
        message={`Deactivate ${deactivateTarget?.fullName ?? ''}? Historical attendance and salary records will remain intact.`}
        confirmLabel="Deactivate"
        destructive
        loading={deactivateMutation.isPending}
        onCancel={() => setDeactivateTarget(null)}
        onConfirm={() => deactivateTarget && deactivateMutation.mutate(deactivateTarget.id)}
      />

      <ConfirmDialog
        open={Boolean(activateTarget)}
        title="Activate Staff Member? · ஊழியரை செயல்படுத்தவா?"
        message={`Reactivate ${activateTarget?.fullName ?? ''}? They will appear in active staff and daily attendance again.`}
        confirmLabel="Activate · செயல்படுத்து"
        loading={activateMutation.isPending}
        onCancel={() => setActivateTarget(null)}
        onConfirm={() => activateTarget && activateMutation.mutate(activateTarget.id)}
      />

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title={
          deleteStep === 1
            ? 'Delete Staff Member? (1/2) · ஊழியரை நீக்கவா?'
            : 'Final Confirmation (2/2) · இறுதி உறுதிப்படுத்தல்'
        }
        message={
          deleteStep === 1
            ? `Are you sure you want to delete ${deleteTarget?.fullName ?? ''}?`
            : `Permanently delete ${deleteTarget?.fullName ?? ''} and all their attendance, advance, and salary history? This cannot be undone.`
        }
        confirmLabel={
          deleteStep === 1 ? 'Yes, Continue · தொடர்' : 'Delete Permanently · நிரந்தரமாக நீக்கு'
        }
        destructive
        loading={deleteMutation.isPending}
        onCancel={() => {
          setDeleteTarget(null);
          setDeleteStep(1);
        }}
        onConfirm={() => {
          if (!deleteTarget) return;
          if (deleteStep === 1) {
            setDeleteStep(2);
          } else {
            deleteMutation.mutate(deleteTarget.id);
          }
        }}
      />
    </div>
  );
}
