import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { ChevronLeft, ChevronRight, Lock, Pencil, Plus, Trash2 } from 'lucide-react';
import {
  apiRequest,
  getApiErrorMessage,
  getApiValidationDetails,
  newIdempotencyKey,
} from '../lib/api';
import { formatCurrency, formatDateDisplay, todayIsoDate } from '../lib/format';
import { useToast } from '../lib/toast';
import type { ExpenseCategory, ExpenseRecord, PaymentMethod } from '../lib/types';
import {
  EmptyState,
  ErrorState,
  LoadingState,
  Modal,
  PageHeader,
} from '../components/UiPrimitives';

const PAYMENT_METHODS: PaymentMethod[] = ['CASH', 'UPI', 'BANK_TRANSFER', 'CHEQUE', 'OTHER'];

function getMonthDates(yearMonth: string): { fromDate: string; toDate: string; allDates: string[] } {
  const [yStr, mStr] = yearMonth.split('-');
  const y = Number(yStr);
  const m = Number(mStr);
  const daysInMonth = new Date(y, m, 0).getDate();
  const allDates: string[] = [];
  for (let day = 1; day <= daysInMonth; day++) {
    allDates.push(`${yearMonth}-${String(day).padStart(2, '0')}`);
  }
  return {
    fromDate: allDates[0],
    toDate: allDates[allDates.length - 1],
    allDates,
  };
}

function shiftYearMonth(yearMonth: string, delta: number): string {
  const [yStr, mStr] = yearMonth.split('-');
  const d = new Date(Number(yStr), Number(mStr) - 1 + delta, 1);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

export function ExpensesPage() {
  const { showToast } = useToast();
  const queryClient = useQueryClient();

  const today = todayIsoDate();
  const [period, setPeriod] = useState<'daily' | 'monthly'>('daily');
  const [selectedMonth, setSelectedMonth] = useState(() => today.slice(0, 7));
  const scope: 'DAILY' | 'MONTHLY' = period === 'monthly' ? 'MONTHLY' : 'DAILY';
  const monthInfo = getMonthDates(selectedMonth);
  const fromDate = period === 'daily' ? today : monthInfo.fromDate;
  const toDate = period === 'daily' ? today : monthInfo.toDate;

  const [addModalOpen, setAddModalOpen] = useState(false);
  const [editingExpense, setEditingExpense] = useState<ExpenseRecord | null>(null);
  const [deletingExpense, setDeletingExpense] = useState<ExpenseRecord | null>(null);

  // Add expense form
  const [categoryId, setCategoryId] = useState('');
  const [expenseDate, setExpenseDate] = useState(todayIsoDate());
  const [amount, setAmount] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('CASH');
  const [paidTo, setPaidTo] = useState('');
  const [description, setDescription] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  const categoriesQuery = useQuery({
    queryKey: ['expense-categories'],
    queryFn: () => apiRequest<ExpenseCategory[]>('/expenses/categories'),
  });

  const expensesQuery = useQuery({
    queryKey: ['expenses', fromDate, toDate, scope],
    queryFn: () => {
      const params = new URLSearchParams({ fromDate, toDate, scope, limit: '100' });
      return apiRequest<ExpenseRecord[]>(
        `/expenses?${params.toString()}`,
      );
    },
  });

  const reportQuery = useQuery({
    queryKey: ['expenses-report', fromDate, toDate, scope],
    queryFn: () => {
      const params = new URLSearchParams({ fromDate, toDate, scope });
      return apiRequest<{
        grandTotal: string;
        totalExpensesCount: number;
      }>(`/expenses/report?${params.toString()}`);
    },
  });

  const createMutation = useMutation({
    mutationFn: () =>
      apiRequest<ExpenseRecord>('/expenses', {
        method: 'POST',
        idempotencyKey: newIdempotencyKey(),
        body: JSON.stringify({
          categoryId: categoryId || activeCategories[0]?.id,
          expenseDate,
          amount,
          paymentMethod,
          scope,
          paidTo: paidTo || null,
          description,
        }),
      }),
    onSuccess: () => {
      showToast('Expense recorded');
      setAddModalOpen(false);
      setAmount('');
      setDescription('');
      setPaidTo('');
      setFieldErrors({});
      void queryClient.invalidateQueries({ queryKey: ['expenses'] });
      void queryClient.invalidateQueries({ queryKey: ['expenses-report'] });
    },
    onError: (err) => {
      const { fieldErrors: mapped } = getApiValidationDetails(err);
      if (Object.keys(mapped).length > 0) {
        setFieldErrors(mapped);
      }
      showToast(getApiErrorMessage(err, 'Failed to save expense'), 'error');
    },
  });

  const updateMutation = useMutation({
    mutationFn: (id: string) =>
      apiRequest<ExpenseRecord>(`/expenses/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          categoryId: categoryId || activeCategories[0]?.id,
          amount,
          paymentMethod,
          paidTo: paidTo || null,
          description,
        }),
      }),
    onSuccess: () => {
      showToast('Expense updated · செலவு திருத்தப்பட்டது');
      setAddModalOpen(false);
      setEditingExpense(null);
      setAmount('');
      setDescription('');
      setPaidTo('');
      setFieldErrors({});
      void queryClient.invalidateQueries({ queryKey: ['expenses'] });
      void queryClient.invalidateQueries({ queryKey: ['expenses-report'] });
    },
    onError: (err) => {
      const { fieldErrors: mapped } = getApiValidationDetails(err);
      if (Object.keys(mapped).length > 0) {
        setFieldErrors(mapped);
      }
      showToast(getApiErrorMessage(err, 'Failed to update expense'), 'error');
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) =>
      apiRequest<{ id: string; deleted: boolean }>(`/expenses/${id}`, {
        method: 'DELETE',
      }),
    onSuccess: () => {
      showToast('Expense deleted · செலவு நீக்கப்பட்டது');
      setDeletingExpense(null);
      void queryClient.invalidateQueries({ queryKey: ['expenses'] });
      void queryClient.invalidateQueries({ queryKey: ['expenses-report'] });
    },
    onError: (err) => {
      showToast(getApiErrorMessage(err, 'Failed to delete expense'), 'error');
    },
  });

  const openAddModal = (defaultDate?: string) => {
    setEditingExpense(null);
    const fallbackDate =
      period === 'monthly'
        ? selectedMonth === today.slice(0, 7)
          ? today
          : monthInfo.fromDate
        : today;
    setExpenseDate(defaultDate ?? fallbackDate);
    setCategoryId(activeCategories[0]?.id ?? '');
    setAmount('');
    setPaymentMethod('CASH');
    setPaidTo('');
    setDescription('');
    setFieldErrors({});
    setAddModalOpen(true);
  };

  const openEditModal = (exp: ExpenseRecord) => {
    setEditingExpense(exp);
    setExpenseDate(exp.expenseDate.slice(0, 10));
    setCategoryId(exp.categoryId);
    setAmount(String(exp.amount));
    setPaymentMethod(exp.paymentMethod);
    setPaidTo(exp.paidTo ?? '');
    setDescription(exp.description);
    setFieldErrors({});
    setAddModalOpen(true);
  };

  const activeCategories = (categoriesQuery.data?.data ?? []).filter((c) => c.isActive);
  const expenses = expensesQuery.data?.data ?? [];

  return (
    <div>
      <PageHeader
        title="Expenses"
        subtitle="செலவுகள் · Track daily spending"
        actions={
          <button
            type="button"
            onClick={() => openAddModal()}
            className="btn-primary"
          >
            <Plus className="h-4 w-4" />
            <span>{period === 'monthly' ? 'Add Monthly (மாத செலவு)' : 'Add (செலவு சேர்)'}</span>
          </button>
        }
      />

      <Modal
        open={addModalOpen}
        title={
          editingExpense
            ? 'Edit Expense · செலவு திருத்து'
            : period === 'monthly'
              ? 'Add Monthly Expense · மாதாந்திர செலவு'
              : 'Add Daily Expense · தினசரி செலவு'
        }
        onClose={() => {
          setAddModalOpen(false);
          setEditingExpense(null);
          setFieldErrors({});
        }}
      >
        <form
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            const nextErrors: Record<string, string> = {};
            if (!amount.trim() || !/^\d+(\.\d{1,2})?$/.test(amount.trim()) || Number(amount) <= 0) {
              nextErrors.amount = 'Amount must be a positive number with up to 2 decimal places';
            }
            if (!(categoryId || activeCategories[0]?.id)) {
              nextErrors.categoryId = 'Please select an expense category';
            }
            if (!description.trim()) {
              nextErrors.description = 'Description is required';
            }
            if (Object.keys(nextErrors).length > 0) {
              setFieldErrors(nextErrors);
              showToast(Object.values(nextErrors)[0], 'error');
              return;
            }
            setFieldErrors({});
            if (editingExpense) {
              updateMutation.mutate(editingExpense.id);
            } else {
              createMutation.mutate();
            }
          }}
          className="space-y-4"
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="exp-amount" className="mb-1 block text-xs font-semibold text-ember-muted">
                Amount (₹) *
              </label>
              <input
                id="exp-amount"
                type="number"
                inputMode="decimal"
                step="0.01"
                min="0.01"
                placeholder="0.00"
                value={amount}
                onChange={(e) => {
                  setAmount(e.target.value);
                  if (fieldErrors.amount) setFieldErrors((p) => ({ ...p, amount: '' }));
                }}
                className="input-field"
                required
              />
              {fieldErrors.amount && (
                <p role="alert" className="mt-1 text-xs font-medium text-ember-primary">
                  {fieldErrors.amount}
                </p>
              )}
            </div>
            <div>
              <label htmlFor="exp-category" className="mb-1 block text-xs font-semibold text-ember-muted">
                Category *
              </label>
              <select
                id="exp-category"
                value={categoryId || activeCategories[0]?.id || ''}
                onChange={(e) => {
                  setCategoryId(e.target.value);
                  if (fieldErrors.categoryId) setFieldErrors((p) => ({ ...p, categoryId: '' }));
                }}
                className="input-field"
                required
              >
                {activeCategories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
              {fieldErrors.categoryId && (
                <p role="alert" className="mt-1 text-xs font-medium text-ember-primary">
                  {fieldErrors.categoryId}
                </p>
              )}
            </div>
          </div>

          <div>
            <label htmlFor="exp-description" className="mb-1 block text-xs font-semibold text-ember-muted">
              Description *
            </label>
            <input
              id="exp-description"
              type="text"
              placeholder="e.g., Vegetables, Gas cylinder"
              value={description}
              onChange={(e) => {
                setDescription(e.target.value);
                if (fieldErrors.description) setFieldErrors((p) => ({ ...p, description: '' }));
              }}
              className="input-field"
              required
            />
            {fieldErrors.description && (
              <p role="alert" className="mt-1 text-xs font-medium text-ember-primary">
                {fieldErrors.description}
              </p>
            )}
          </div>

          <div className="grid gap-3 rounded-lg border border-ember-border/80 bg-ember-bg p-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-ember-muted">Date</label>
              <input
                type="date"
                value={expenseDate}
                disabled={Boolean(editingExpense)}
                onChange={(e) => setExpenseDate(e.target.value)}
                className="input-field disabled:opacity-60"
                required
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-ember-muted">Method</label>
              <select
                value={paymentMethod}
                onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}
                className="input-field"
              >
                {PAYMENT_METHODS.map((pm) => (
                  <option key={pm} value={pm}>
                    {pm}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-ember-muted">Paid To</label>
              <input
                type="text"
                placeholder="Optional"
                value={paidTo}
                onChange={(e) => setPaidTo(e.target.value)}
                className="input-field"
              />
            </div>
          </div>

          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <button
              type="button"
              onClick={() => {
                setAddModalOpen(false);
                setEditingExpense(null);
              }}
              className="btn-secondary"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={createMutation.isPending || updateMutation.isPending || activeCategories.length === 0}
              className="btn-primary"
            >
              {createMutation.isPending || updateMutation.isPending
                ? 'Saving...'
                : editingExpense
                  ? 'Update Expense · புதுப்பி'
                  : 'Save Expense'}
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(deletingExpense)}
        title="Delete Expense · செலவை நீக்கவா?"
        onClose={() => setDeletingExpense(null)}
      >
        <div className="space-y-4">
          <p className="text-sm text-ember-text">
            Are you sure you want to delete{' '}
            <span className="font-semibold">{deletingExpense?.description}</span> (
            <span className="font-semibold">{formatCurrency(deletingExpense?.amount)}</span>)?
          </p>
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <button
              type="button"
              onClick={() => setDeletingExpense(null)}
              className="btn-secondary"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={deleteMutation.isPending}
              onClick={() => deletingExpense && deleteMutation.mutate(deletingExpense.id)}
              className="btn-primary bg-ember-error hover:bg-ember-error/90"
            >
              {deleteMutation.isPending ? 'Deleting...' : 'Delete · நீக்கு'}
            </button>
          </div>
        </div>
      </Modal>

      {/* Daily / Monthly Switcher */}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="grid w-full grid-cols-2 gap-1 rounded-xl border border-ember-border bg-[#FAF7F2] p-1 shadow-xs sm:max-w-xs">
          {(
            [
              { id: 'daily', label: 'Daily (தினசரி)' },
              { id: 'monthly', label: 'Monthly (மாதம்)' },
            ] as const
          ).map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => setPeriod(p.id)}
              className={`min-h-[38px] rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                period === p.id
                  ? 'bg-ember-card text-ember-primary shadow-sm'
                  : 'text-ember-muted hover:text-ember-text'
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>

        {period === 'monthly' && (
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              aria-label="Previous month"
              onClick={() => setSelectedMonth((m) => shiftYearMonth(m, -1))}
              className="flex h-9 w-9 items-center justify-center rounded-lg border border-ember-border bg-white text-ember-text hover:bg-ember-cream/40"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <input
              type="month"
              aria-label="Select month"
              value={selectedMonth}
              onChange={(e) => {
                if (e.target.value) setSelectedMonth(e.target.value);
              }}
              className="input-field h-9 w-auto py-1 text-xs sm:text-sm"
            />
            <button
              type="button"
              aria-label="Next month"
              onClick={() => setSelectedMonth((m) => shiftYearMonth(m, 1))}
              className="flex h-9 w-9 items-center justify-center rounded-lg border border-ember-border bg-white text-ember-text hover:bg-ember-cream/40"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        )}
      </div>

      {period === 'monthly' && (
        <div className="mb-3 rounded-xl border border-ember-border/80 bg-[#FAF7F2] px-3.5 py-2 text-xs text-ember-muted">
          <strong className="text-ember-text">Monthly Expenses (தனி கணக்கு):</strong> Separate from Daily Closing — amounts added here do not affect daily cash closing.
        </div>
      )}

      {/* Compact Summary Strip */}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-ember-border/60 pb-3 text-sm">
        <span className="text-ember-muted">
          {reportQuery.data?.data.totalExpensesCount ?? 0} entries ({fromDate} to {toDate})
        </span>
        <span className="num-cell font-semibold text-ember-text">
          Total: {formatCurrency(reportQuery.data?.data.grandTotal)}
        </span>
      </div>

      {expensesQuery.isLoading && <LoadingState />}
      {expensesQuery.isError && (
        <ErrorState
          message="Failed to load expenses"
          onRetry={() => void expensesQuery.refetch()}
        />
      )}
      {period === 'daily' && expensesQuery.isSuccess && expenses.length === 0 && (
        <EmptyState title="No daily expenses today" description="Add today's shop expenses above." />
      )}

      {period === 'monthly' && expensesQuery.isSuccess && (
        <div className="card-surface overflow-hidden rounded-2xl">
          <div className="divide-y divide-ember-border/60">
            {monthInfo.allDates.map((dayIso) => {
              const dayExpenses = expenses.filter((e) => e.expenseDate.slice(0, 10) === dayIso);
              const dayTotal = dayExpenses.reduce((s, e) => s + Number(e.amount), 0);
              return (
                <div key={dayIso} className="px-4 py-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="num-cell inline-flex h-6 w-6 items-center justify-center rounded-md bg-[#FAF7F2] text-xs font-bold text-ember-primary">
                        {dayIso.slice(8, 10)}
                      </span>
                      <span className="text-xs font-semibold text-ember-text">
                        {formatDateDisplay(dayIso)}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      {dayTotal > 0 ? (
                        <span className="num-cell text-xs font-bold text-ember-text">
                          {formatCurrency(dayTotal)}
                        </span>
                      ) : (
                        <span className="text-xs text-ember-muted">—</span>
                      )}
                      <button
                        type="button"
                        aria-label={`Add monthly expense on ${dayIso}`}
                        title={`Add on ${dayIso}`}
                        onClick={() => openAddModal(dayIso)}
                        className="inline-flex h-6 w-6 items-center justify-center rounded-md border border-ember-border bg-[#FAF7F2] text-ember-primary hover:bg-ember-cream"
                      >
                        <Plus className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                  {dayExpenses.length > 0 && (
                    <div className="mt-2 space-y-1.5 pl-8">
                      {dayExpenses.map((exp) => (
                        <div
                          key={exp.id}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-ember-border/60 bg-[#FAF7F2]/60 px-3 py-1.5 text-xs"
                        >
                          <div className="min-w-0">
                            <span className="font-semibold text-ember-text">{exp.description}</span>
                            <span className="ml-1.5 text-ember-muted">
                              ({exp.category.name} · {exp.paymentMethod})
                            </span>
                          </div>
                          <div className="flex items-center gap-2">
                            <span className="num-cell font-bold text-ember-text">
                              {formatCurrency(exp.amount)}
                            </span>
                            <button
                              type="button"
                              aria-label={`Edit ${exp.description}`}
                              onClick={() => openEditModal(exp)}
                              className="inline-flex h-6 w-6 items-center justify-center rounded border border-ember-border bg-white text-ember-text hover:bg-ember-cream"
                            >
                              <Pencil className="h-3 w-3" />
                            </button>
                            <button
                              type="button"
                              aria-label={`Delete ${exp.description}`}
                              onClick={() => setDeletingExpense(exp)}
                              className="inline-flex h-6 w-6 items-center justify-center rounded border border-ember-error/30 bg-ember-error/10 text-ember-error hover:bg-ember-error/15"
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {period === 'daily' && expenses.length > 0 && (
        <>
          {/* Mobile Card List */}
          <div className="space-y-2.5 md:hidden">
            {expenses.map((exp) => {
              const isSameDay = exp.expenseDate.slice(0, 10) >= today;
              return (
                <div key={exp.id} className="card-surface p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="font-semibold text-ember-text">{exp.description}</p>
                      <p className="mt-0.5 text-xs text-ember-muted">
                        {exp.category.name} · {formatDateDisplay(exp.expenseDate)}
                      </p>
                    </div>
                    <div className="shrink-0 text-right">
                      <p className="num-cell font-semibold text-ember-text">
                        {formatCurrency(exp.amount)}
                      </p>
                      <p className="mt-0.5 text-[11px] font-medium text-ember-muted">
                        {exp.paymentMethod}
                      </p>
                    </div>
                  </div>
                  <div className="mt-2.5 flex items-center justify-end gap-2 border-t border-ember-border/50 pt-2">
                    {isSameDay ? (
                      <>
                        <button
                          type="button"
                          onClick={() => openEditModal(exp)}
                          className="inline-flex items-center gap-1 rounded-lg border border-ember-border bg-[#FAF7F2] px-2.5 py-1 text-xs font-semibold text-ember-text hover:bg-ember-cream"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                          <span>Edit</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeletingExpense(exp)}
                          className="inline-flex items-center gap-1 rounded-lg border border-ember-error/30 bg-ember-error/10 px-2.5 py-1 text-xs font-semibold text-ember-error hover:bg-ember-error/15"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          <span>Delete</span>
                        </button>
                      </>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-[11px] text-ember-muted">
                        <Lock className="h-3 w-3" />
                        <span>Locked</span>
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Desktop Table */}
          <div className="card-surface hidden overflow-x-auto md:block">
            <table className="w-full text-left text-sm">
              <thead className="table-header">
                <tr>
                  <th className="px-4 py-3">Date</th>
                  <th className="px-4 py-3">Category</th>
                  <th className="px-4 py-3">Description</th>
                  <th className="px-4 py-3">Method</th>
                  <th className="px-4 py-3 text-right">Amount</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-ember-border/60">
                {expenses.map((exp) => {
                  const isSameDay = exp.expenseDate.slice(0, 10) >= today;
                  return (
                    <tr key={exp.id} className="table-row">
                      <td className="px-4 py-3">{formatDateDisplay(exp.expenseDate)}</td>
                      <td className="px-4 py-3 font-medium">{exp.category.name}</td>
                      <td className="px-4 py-3">{exp.description}</td>
                      <td className="px-4 py-3">{exp.paymentMethod}</td>
                      <td className="num-cell px-4 py-3 text-right font-bold">
                        {formatCurrency(exp.amount)}
                      </td>
                      <td className="px-4 py-3 text-right">
                        {isSameDay ? (
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              aria-label={`Edit ${exp.description}`}
                              title="Edit expense · திருத்து"
                              onClick={() => openEditModal(exp)}
                              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-ember-border bg-[#FAF7F2] text-ember-text hover:bg-ember-cream"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              aria-label={`Delete ${exp.description}`}
                              title="Delete expense · நீக்கு"
                              onClick={() => setDeletingExpense(exp)}
                              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-ember-error/30 bg-ember-error/10 text-ember-error hover:bg-ember-error/15"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        ) : (
                          <span
                            title="Locked after 11:59 PM"
                            className="inline-flex items-center gap-1 text-xs text-ember-muted"
                          >
                            <Lock className="h-3.5 w-3.5" />
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
