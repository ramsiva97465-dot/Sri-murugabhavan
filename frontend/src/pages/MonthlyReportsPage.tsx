import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { CalendarHeart, ChevronLeft, ChevronRight, Download, FileText, Printer, Receipt, TrendingUp, Users } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { exportToExcelCsv, printToPdf } from '../lib/export';
import {
  formatCurrency,
  formatDateDisplay,
  todayIsoDate,
} from '../lib/format';
import type {
  AttendanceRecord,
  ExpenseRecord,
  FunctionOrder,
} from '../lib/types';
import { EmptyState, LoadingState, PageHeader, StatusBadge } from '../components/UiPrimitives';

type ReportPeriod = 'daily' | 'weekly' | 'monthly';
type ReportSection = 'expenses' | 'attendance' | 'functions' | 'profit';

interface DailyCalcStored {
  date: string;
  cashAmount?: number;
  gpayAmount?: number;
  todayTotal: number;
}

function loadDailyCalcs(): Record<string, DailyCalcStored> {
  try {
    const raw = localStorage.getItem('sm_daily_revenue_calc_v1');
    return raw ? (JSON.parse(raw) as Record<string, DailyCalcStored>) : {};
  } catch {
    return {};
  }
}

function shiftReportDate(iso: string, deltaDays: number): string {
  const d = new Date(`${iso}T00:00:00`);
  d.setDate(d.getDate() + deltaDays);
  const offsetMs = d.getTimezoneOffset() * 60_000;
  return new Date(d.getTime() - offsetMs).toISOString().slice(0, 10);
}

interface AttendanceReportRow {
  staffId: string;
  staffCode: string;
  fullName: string;
  designation: string;
  present: number;
  absent: number;
  halfDay: number;
  leave: number;
  totalMarkedDays: number;
}

function formatLocalIso(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getDateRange(period: ReportPeriod, anchorDate: string): { fromDate: string; toDate: string } {
  if (period === 'daily') {
    return { fromDate: anchorDate, toDate: anchorDate };
  }
  if (period === 'weekly') {
    const d = new Date(`${anchorDate}T00:00:00`);
    const daySinceMonday = (d.getDay() + 6) % 7;
    const monday = new Date(d);
    monday.setDate(d.getDate() - daySinceMonday);
    const sunday = new Date(monday);
    sunday.setDate(monday.getDate() + 6);
    const monthStart = new Date(d.getFullYear(), d.getMonth(), 1);
    const monthEnd = new Date(d.getFullYear(), d.getMonth() + 1, 0);
    return {
      fromDate: formatLocalIso(monday < monthStart ? monthStart : monday),
      toDate: formatLocalIso(sunday > monthEnd ? monthEnd : sunday),
    };
  }
  return { fromDate: `${anchorDate.slice(0, 8)}01`, toDate: anchorDate };
}

export function MonthlyReportsPage() {
  const [period, setPeriod] = useState<ReportPeriod>('daily');
  const [anchorDate, setAnchorDate] = useState(todayIsoDate());
  const [section, setSection] = useState<ReportSection>('profit');
  const [showAllMonthlyDays, setShowAllMonthlyDays] = useState(false);

  const { fromDate, toDate } = getDateRange(period, anchorDate);
  const selectedYearMonth = anchorDate.slice(0, 7);
  const [ymYear, ymMonth] = selectedYearMonth.split('-').map(Number);
  const daysInSelectedMonth = new Date(ymYear, ymMonth, 0).getDate();
  const monthAllDates = Array.from({ length: daysInSelectedMonth }, (_, i) =>
    `${selectedYearMonth}-${String(i + 1).padStart(2, '0')}`,
  );
  const monthStartIso = monthAllDates[0];
  const monthEndIso = monthAllDates[monthAllDates.length - 1];

  const expenseReportQuery = useQuery({
    queryKey: ['reports-expenses-summary', fromDate, toDate, 'DAILY'],
    queryFn: () =>
      apiRequest<{
        grandTotal: string;
        byCategory: Array<{ categoryName: string; totalAmount: string; count: number }>;
      }>(`/expenses/report?fromDate=${fromDate}&toDate=${toDate}&scope=DAILY`),
  });

  const expensesListQuery = useQuery({
    queryKey: ['reports-expenses-list', fromDate, toDate, 'DAILY'],
    enabled: section === 'expenses' || section === 'profit',
    queryFn: () =>
      apiRequest<ExpenseRecord[]>(`/expenses?fromDate=${fromDate}&toDate=${toDate}&scope=DAILY&limit=100`),
  });

  const monthlyExpenseReportQuery = useQuery({
    queryKey: ['reports-monthly-expenses-summary', monthStartIso, monthEndIso],
    enabled: section === 'expenses' || section === 'profit',
    queryFn: () =>
      apiRequest<{ grandTotal: string; totalExpensesCount: number }>(
        `/expenses/report?fromDate=${monthStartIso}&toDate=${monthEndIso}&scope=MONTHLY`,
      ),
  });

  const monthlyExpensesListQuery = useQuery({
    queryKey: ['reports-monthly-expenses-list', monthStartIso, monthEndIso],
    enabled: section === 'expenses',
    queryFn: () =>
      apiRequest<ExpenseRecord[]>(
        `/expenses?fromDate=${monthStartIso}&toDate=${monthEndIso}&scope=MONTHLY&limit=100`,
      ),
  });

  const functionsQuery = useQuery({
    queryKey: ['reports-functions'],
    queryFn: () => apiRequest<FunctionOrder[]>('/functions?limit=100'),
  });

  const attendanceReportQuery = useQuery({
    queryKey: ['reports-attendance-summary', fromDate, toDate],
    queryFn: () =>
      apiRequest<{ staffSummary: AttendanceReportRow[] }>(
        `/attendance/report?fromDate=${fromDate}&toDate=${toDate}`,
      ),
  });

  const attendanceListQuery = useQuery({
    queryKey: ['reports-attendance-list', fromDate, toDate],
    enabled: section === 'attendance',
    queryFn: () =>
      apiRequest<AttendanceRecord[]>(`/attendance?fromDate=${fromDate}&toDate=${toDate}&limit=100`),
  });

  // Payment method totals for Expenses
  const expMethodMap = new Map<string, number>();
  for (const exp of expensesListQuery.data?.data ?? []) {
    expMethodMap.set(exp.paymentMethod, (expMethodMap.get(exp.paymentMethod) ?? 0) + Number(exp.amount));
  }

  // Function orders filtered in period
  const allOrders = functionsQuery.data?.data ?? [];
  const periodOrders = allOrders.filter((o) => {
    const d = o.eventDate.slice(0, 10);
    return d >= fromDate && d <= toDate;
  });
  const activeOrders = periodOrders.filter((o) => o.status !== 'CANCELLED');
  const totalFuncCollected = activeOrders.reduce((s, o) => s + Number(o.totalPaid), 0);
  const totalFuncOutstanding = activeOrders.reduce((s, o) => s + Number(o.outstandingBalance), 0);

  const handleExportExpenses = () => {
    const rows = (expenseReportQuery.data?.data.byCategory ?? []).map((c) => [
      c.categoryName,
      c.count,
      c.totalAmount,
    ]);
    exportToExcelCsv(`expenses-${fromDate}-to-${toDate}.csv`, ['Category', 'Entries', 'Total'], rows);
  };

  const totalExpensesCount = (expenseReportQuery.data?.data.byCategory ?? []).reduce(
    (s, c) => s + c.count,
    0,
  );
  const attSummary = attendanceReportQuery.data?.data.staffSummary ?? [];
  const totalAttPresent = attSummary.reduce((s, r) => s + r.present, 0);
  const totalAttAbsent = attSummary.reduce((s, r) => s + r.absent, 0);

  // Profit Tracker aggregation (Sales from Daily Closing + Function Collected vs Expenses)
  const dailyCalcsMap = loadDailyCalcs();
  const expenseByDateMap = new Map<string, number>();
  for (const exp of expensesListQuery.data?.data ?? []) {
    const d = exp.expenseDate.slice(0, 10);
    expenseByDateMap.set(d, (expenseByDateMap.get(d) ?? 0) + Number(exp.amount));
  }
  const profitDatesSet = new Set<string>();
  for (const d of Object.keys(dailyCalcsMap)) {
    if (d >= fromDate && d <= toDate) profitDatesSet.add(d);
  }
  for (const d of expenseByDateMap.keys()) {
    if (d >= fromDate && d <= toDate) profitDatesSet.add(d);
  }
  const profitRows = Array.from(profitDatesSet)
    .sort((a, b) => b.localeCompare(a))
    .map((d) => {
      const c = dailyCalcsMap[d];
      const sales = c ? Number(c.todayTotal || 0) : 0;
      const cash = c ? Number(c.cashAmount ?? c.todayTotal ?? 0) : 0;
      const gpay = c ? Number(c.gpayAmount ?? 0) : 0;
      const exp = expenseByDateMap.get(d) ?? 0;
      return {
        date: d,
        cash,
        gpay,
        sales,
        expenses: exp,
        profit: sales - exp,
      };
    });

  const profitSalesTotal = profitRows.reduce((s, r) => s + r.sales, 0);
  const profitExpensesTotal = Number(expenseReportQuery.data?.data.grandTotal ?? 0);
  const profitNetBalance = profitSalesTotal - profitExpensesTotal;

  const handleExportProfit = () => {
    const rows = profitRows.map((r) => [
      r.date,
      r.cash.toFixed(2),
      r.gpay.toFixed(2),
      r.sales.toFixed(2),
      r.expenses.toFixed(2),
      r.profit.toFixed(2),
    ]);
    exportToExcelCsv(
      `profit-${fromDate}-to-${toDate}.csv`,
      ['Date', 'Cash', 'GPay', 'Total Sales', 'Expenses', 'Net Profit'],
      rows,
    );
  };

  return (
    <div className="mx-auto max-w-4xl space-y-4 sm:space-y-5">
      <PageHeader
        title="Reports"
        subtitle={`${formatDateDisplay(fromDate)} to ${formatDateDisplay(toDate)}`}
        actions={
          <>
            {section === 'expenses' && (
              <button type="button" onClick={handleExportExpenses} className="btn-secondary">
                <Download className="h-4 w-4 text-ember-secondary" />
                <span>Export</span>
              </button>
            )}
            {section === 'profit' && (
              <button type="button" onClick={handleExportProfit} className="btn-secondary">
                <Download className="h-4 w-4 text-ember-secondary" />
                <span>Export</span>
              </button>
            )}
            <button type="button" onClick={printToPdf} className="btn-secondary">
              <Printer className="h-4 w-4 text-ember-secondary" />
              <span>Print</span>
            </button>
          </>
        }
      />

      {/* Period & Date Controls */}
      <div className="no-print card-surface p-3.5 sm:p-4">
        <div className="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-center">
          <div className="grid grid-cols-3 gap-1 rounded-xl border border-ember-border bg-[#FAF7F2] p-1">
            {(
              [
                { id: 'daily', label: 'Daily' },
                { id: 'weekly', label: 'Weekly' },
                { id: 'monthly', label: 'Monthly' },
              ] as Array<{ id: ReportPeriod; label: string }>
            ).map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => setPeriod(p.id)}
                className={`min-h-[38px] rounded-lg px-2 py-1.5 text-xs font-semibold transition-colors ${
                  period === p.id
                    ? 'bg-ember-card text-ember-primary shadow-sm'
                    : 'text-ember-muted hover:text-ember-text'
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 sm:justify-end">
            <span className="text-xs font-medium text-ember-muted">
              {period === 'daily' ? 'Date' : period === 'weekly' ? 'Week ending' : 'Month of'}
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                aria-label="Previous day"
                onClick={() => setAnchorDate((d) => shiftReportDate(d, -1))}
                className="flex h-9 w-9 items-center justify-center rounded-lg border border-ember-border bg-ember-bg text-ember-text hover:bg-ember-cream/60"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <input
                id="report-anchor-date"
                type="date"
                aria-label="Report date"
                value={anchorDate}
                onChange={(e) => setAnchorDate(e.target.value)}
                className="input-field h-9 w-auto py-1 text-xs sm:text-sm"
              />
              <button
                type="button"
                aria-label="Next day"
                onClick={() => setAnchorDate((d) => shiftReportDate(d, 1))}
                className="flex h-9 w-9 items-center justify-center rounded-lg border border-ember-border bg-ember-bg text-ember-text hover:bg-ember-cream/60"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* 4 Clickable Summary Tabs */}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <button
          type="button"
          onClick={() => setSection('profit')}
          className={`card-surface rounded-2xl p-3 text-left transition-colors ${
            section === 'profit'
              ? 'border-ember-primary bg-ember-primary/5 ring-1 ring-ember-primary/30'
              : 'hover:border-ember-primary/40'
          }`}
        >
          <div className="flex items-center justify-between">
            <p className="text-[11px] font-medium text-ember-muted">Profit</p>
            <TrendingUp className="h-3.5 w-3.5 text-ember-muted" />
          </div>
          <p
            className={`num-cell mt-0.5 text-base font-bold ${
              profitNetBalance >= 0 ? 'text-[#3F7658]' : 'text-ember-error'
            }`}
          >
            {profitNetBalance < 0 ? '−' : ''}
            {formatCurrency(Math.abs(profitNetBalance))}
          </p>
        </button>
        <button
          type="button"
          onClick={() => setSection('expenses')}
          className={`card-surface rounded-2xl p-3 text-left transition-colors ${
            section === 'expenses'
              ? 'border-ember-primary bg-ember-primary/5 ring-1 ring-ember-primary/30'
              : 'hover:border-ember-primary/40'
          }`}
        >
          <div className="flex items-center justify-between">
            <p className="text-[11px] font-medium text-ember-muted">Expenses</p>
            <Receipt className="h-3.5 w-3.5 text-ember-muted" />
          </div>
          <p className="num-cell mt-0.5 text-base font-bold text-ember-primary">
            {formatCurrency(expenseReportQuery.data?.data.grandTotal)}
          </p>
        </button>
        <button
          type="button"
          onClick={() => setSection('attendance')}
          className={`card-surface rounded-2xl p-3 text-left transition-colors ${
            section === 'attendance'
              ? 'border-ember-primary bg-ember-primary/5 ring-1 ring-ember-primary/30'
              : 'hover:border-ember-primary/40'
          }`}
        >
          <div className="flex items-center justify-between">
            <p className="text-[11px] font-medium text-ember-muted">Attendance</p>
            <Users className="h-3.5 w-3.5 text-ember-muted" />
          </div>
          <p className="num-cell mt-0.5 text-base font-bold text-ember-text">
            {totalAttPresent} / {attSummary.reduce((s, r) => s + r.totalMarkedDays, 0)}
          </p>
        </button>
        <button
          type="button"
          onClick={() => setSection('functions')}
          className={`card-surface rounded-2xl p-3 text-left transition-colors ${
            section === 'functions'
              ? 'border-ember-primary bg-ember-primary/5 ring-1 ring-ember-primary/30'
              : 'hover:border-ember-primary/40'
          }`}
        >
          <div className="flex items-center justify-between">
            <p className="text-[11px] font-medium text-ember-muted">Functions</p>
            <CalendarHeart className="h-3.5 w-3.5 text-ember-muted" />
          </div>
          <p className="num-cell mt-0.5 text-base font-bold text-[#3F7658]">
            {formatCurrency(totalFuncCollected)}
          </p>
        </button>
      </div>

      {/* B. Expense Report */}
      {section === 'expenses' && (
        <div className="space-y-4">
          {expenseReportQuery.isLoading && <LoadingState />}
          <div className="card-surface grid grid-cols-2 divide-x divide-ember-border/60 overflow-hidden rounded-2xl text-center">
            <div className="bg-[#FAF7F2] p-3.5">
              <p className="text-[11px] font-medium text-ember-muted">Total Expenses</p>
              <p className="num-cell mt-0.5 text-lg font-semibold text-ember-text">
                {formatCurrency(expenseReportQuery.data?.data.grandTotal)}
              </p>
            </div>
            <div className="bg-ember-card p-3.5">
              <p className="text-[11px] font-medium text-ember-muted">Entries</p>
              <p className="num-cell mt-0.5 text-lg font-semibold text-ember-text">
                {totalExpensesCount}
              </p>
            </div>
          </div>

          {(expenseReportQuery.data?.data.byCategory ?? []).length > 0 && (
            <div className="card-surface overflow-hidden rounded-2xl">
              <div className="border-b border-ember-border/60 bg-[#FAF7F2] px-4 py-2.5 text-xs font-semibold uppercase tracking-wider text-ember-muted">
                By Category
              </div>
              <div className="divide-y divide-ember-border/60">
                {(expenseReportQuery.data?.data.byCategory ?? []).map((c) => (
                  <div key={c.categoryName} className="flex items-center justify-between gap-3 px-4 py-3 text-sm">
                    <div className="min-w-0">
                      <span className="font-semibold text-ember-text">{c.categoryName}</span>
                      <span className="ml-2 text-xs text-ember-muted">({c.count})</span>
                    </div>
                    <span className="num-cell shrink-0 font-semibold">{formatCurrency(c.totalAmount)}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {expMethodMap.size > 0 && (
            <div className="card-surface overflow-hidden rounded-2xl">
              <div className="border-b border-ember-border/60 bg-[#FAF7F2] px-4 py-2.5 text-xs font-semibold uppercase tracking-wider text-ember-muted">
                By Payment Method
              </div>
              <div className="divide-y divide-ember-border/60">
                {Array.from(expMethodMap.entries()).map(([method, amt]) => (
                  <div key={method} className="flex items-center justify-between px-4 py-2.5 text-xs sm:text-sm">
                    <span className="font-medium text-ember-muted">{method}</span>
                    <span className="num-cell font-semibold text-ember-text">{formatCurrency(amt)}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {(expensesListQuery.data?.data ?? []).length > 0 && (
            <div className="card-surface overflow-hidden rounded-2xl">
              <div className="border-b border-ember-border/60 bg-[#FAF7F2] px-4 py-2.5 text-xs font-semibold uppercase tracking-wider text-ember-muted">
                Expense Entries
              </div>
              <div className="divide-y divide-ember-border/60">
                {(expensesListQuery.data?.data ?? []).map((exp) => (
                  <div key={exp.id} className="flex items-center justify-between gap-3 px-4 py-3 text-sm">
                    <div className="min-w-0">
                      <p className="truncate font-medium text-ember-text">{exp.description}</p>
                      <p className="text-xs text-ember-muted">
                        {formatDateDisplay(exp.expenseDate)} · {exp.category.name} · {exp.paymentMethod}
                      </p>
                    </div>
                    <span className="num-cell shrink-0 font-semibold">{formatCurrency(exp.amount)}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Separate Monthly Expenses (1 to 30/31) */}
          <div className="card-surface overflow-hidden rounded-2xl">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-ember-border/60 bg-[#FAF7F2] px-4 py-3">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-ember-primary">
                  Monthly Expenses ({selectedYearMonth})
                </p>
                <p className="text-[11px] text-ember-muted">
                  Separate from daily closing · {monthlyExpenseReportQuery.data?.data.totalExpensesCount ?? 0} entries
                </p>
              </div>
              <div className="flex items-center gap-2">
                <span className="num-cell text-sm font-bold text-ember-text">
                  {formatCurrency(monthlyExpenseReportQuery.data?.data.grandTotal)}
                </span>
                <button
                  type="button"
                  onClick={() => setShowAllMonthlyDays((v) => !v)}
                  className="rounded-lg border border-ember-border bg-white px-2 py-1 text-[11px] font-medium text-ember-muted hover:text-ember-text"
                >
                  {showAllMonthlyDays ? 'Entries Only' : `All ${daysInSelectedMonth} Days`}
                </button>
              </div>
            </div>
            {(() => {
              const allMonthlyItems = monthlyExpensesListQuery.data?.data ?? [];
              const datesToShow = showAllMonthlyDays
                ? monthAllDates
                : monthAllDates.filter((dayIso) =>
                    allMonthlyItems.some((e) => e.expenseDate.slice(0, 10) === dayIso),
                  );
              if (datesToShow.length === 0) {
                return (
                  <p className="px-4 py-4 text-center text-xs text-ember-muted">
                    No separate monthly expenses recorded for {selectedYearMonth}.
                  </p>
                );
              }
              return (
                <div className="divide-y divide-ember-border/50">
                  {datesToShow.map((dayIso) => {
                    const dayItems = allMonthlyItems.filter(
                      (e) => e.expenseDate.slice(0, 10) === dayIso,
                    );
                    const dayTotal = dayItems.reduce((s, e) => s + Number(e.amount), 0);
                    return (
                      <div key={dayIso} className="px-4 py-2 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-medium text-ember-text">{formatDateDisplay(dayIso)}</span>
                          <span className="num-cell font-semibold text-ember-text">
                            {dayTotal > 0 ? formatCurrency(dayTotal) : '—'}
                          </span>
                        </div>
                        {dayItems.length > 0 && (
                          <div className="mt-1 space-y-0.5 pl-3 text-[11px] text-ember-muted">
                            {dayItems.map((it) => (
                              <div key={it.id} className="flex justify-between gap-2">
                                <span>
                                  {it.description} ({it.category.name} · {it.paymentMethod})
                                </span>
                                <span className="num-cell">{formatCurrency(it.amount)}</span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              );
            })()}
          </div>
        </div>
      )}

      {/* C. Staff Attendance Report */}
      {section === 'attendance' && (
        <div className="space-y-4">
          {attendanceReportQuery.isLoading && <LoadingState />}
          {attSummary.length === 0 ? (
            <EmptyState title="No attendance records for this period" />
          ) : (
            <>
              <div className="card-surface grid grid-cols-3 divide-x divide-ember-border/60 overflow-hidden rounded-2xl text-center">
                <div className="bg-[#FAF7F2] p-3">
                  <p className="text-[11px] font-medium text-ember-muted">Staff</p>
                  <p className="num-cell mt-0.5 text-lg font-semibold text-ember-text">
                    {attSummary.length}
                  </p>
                </div>
                <div className="bg-[#3F7658]/5 p-3">
                  <p className="text-[11px] font-medium text-ember-muted">Total Present</p>
                  <p className="num-cell mt-0.5 text-lg font-semibold text-[#3F7658]">
                    {totalAttPresent}
                  </p>
                </div>
                <div className="bg-[#B9433D]/5 p-3">
                  <p className="text-[11px] font-medium text-ember-muted">Total Absent</p>
                  <p className="num-cell mt-0.5 text-lg font-semibold text-ember-error">
                    {totalAttAbsent}
                  </p>
                </div>
              </div>

              <div className="card-surface overflow-hidden rounded-2xl">
                <div className="border-b border-ember-border/60 bg-[#FAF7F2] px-4 py-2.5 text-xs font-semibold uppercase tracking-wider text-ember-muted">
                  Staff Summary
                </div>
                <div className="divide-y divide-ember-border/60">
                  {attSummary.map((row) => (
                    <div key={row.staffId} className="flex items-center justify-between gap-3 px-4 py-3 text-sm">
                      <div className="min-w-0">
                        <p className="truncate font-semibold text-ember-text">{row.fullName}</p>
                        <p className="truncate text-xs text-ember-muted">{row.designation}</p>
                      </div>
                      <div className="flex shrink-0 items-center gap-3 text-xs">
                        <span className="rounded-full bg-[#3F7658]/10 px-2.5 py-1 font-semibold text-[#3F7658]">
                          P: {row.present}
                        </span>
                        <span className="rounded-full bg-[#B9433D]/10 px-2.5 py-1 font-semibold text-ember-error">
                          A: {row.absent}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </>
          )}

          {(attendanceListQuery.data?.data ?? []).length > 0 && (
            <div className="card-surface overflow-hidden rounded-2xl">
              <div className="border-b border-ember-border/60 bg-[#FAF7F2] px-4 py-2.5 text-xs font-semibold uppercase tracking-wider text-ember-muted">
                Recent Attendance Log
              </div>
              <div className="divide-y divide-ember-border/60">
                {(attendanceListQuery.data?.data ?? []).slice(0, 20).map((rec) => (
                  <div key={rec.id} className="flex items-center justify-between gap-3 px-4 py-2.5 text-xs">
                    <div className="min-w-0">
                      <span className="font-semibold text-ember-text">{rec.staff?.fullName ?? 'Staff'}</span>
                      <span className="ml-2 text-ember-muted">{formatDateDisplay(rec.attendanceDate)}</span>
                    </div>
                    <StatusBadge status={rec.status} />
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* E. Function Orders Report */}
      {section === 'functions' && (
        <div className="space-y-4">
          {functionsQuery.isLoading && <LoadingState />}
          <div className="card-surface grid grid-cols-3 divide-x divide-ember-border/60 overflow-hidden rounded-2xl text-center">
            <div className="bg-[#FAF7F2] p-3">
              <p className="text-[11px] font-medium text-ember-muted">Orders</p>
              <p className="num-cell mt-0.5 text-lg font-semibold text-ember-text">
                {periodOrders.length}
              </p>
            </div>
            <div className="bg-[#3F7658]/5 p-3">
              <p className="text-[11px] font-medium text-ember-muted">Collected</p>
              <p className="num-cell mt-0.5 truncate text-sm font-semibold text-[#3F7658] sm:text-base">
                {formatCurrency(totalFuncCollected)}
              </p>
            </div>
            <div className="bg-[#D49A53]/10 p-3">
              <p className="text-[11px] font-medium text-ember-muted">Pending</p>
              <p className="num-cell mt-0.5 truncate text-sm font-semibold text-ember-primary sm:text-base">
                {formatCurrency(totalFuncOutstanding)}
              </p>
            </div>
          </div>

          {periodOrders.length === 0 ? (
            <EmptyState title="No function orders in this period" />
          ) : (
            <div className="space-y-2.5">
              {periodOrders.map((o) => (
                <div key={o.id} className="card-surface space-y-2.5 p-4 text-sm">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate font-semibold text-ember-text">{o.customerName}</p>
                      <p className="text-xs text-ember-muted">
                        {formatDateDisplay(o.eventDate)} · {o.eventType} · {o.guestCount} Members
                      </p>
                    </div>
                    <StatusBadge status={o.status} />
                  </div>
                  <div className="grid grid-cols-3 gap-2 rounded-xl border border-ember-border/60 bg-ember-bg p-2.5 text-center text-xs">
                    <div>
                      <p className="text-ember-muted">Total</p>
                      <p className="num-cell font-semibold">{formatCurrency(o.agreedTotal)}</p>
                    </div>
                    <div>
                      <p className="text-ember-muted">Paid</p>
                      <p className="num-cell font-semibold text-ember-success">{formatCurrency(o.totalPaid)}</p>
                    </div>
                    <div>
                      <p className="text-ember-muted">Due</p>
                      <p className="num-cell font-semibold text-ember-primary">{formatCurrency(o.outstandingBalance)}</p>
                    </div>
                  </div>
                  <div className="flex justify-end">
                    <Link
                      to={`/functions/${o.id}`}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-ember-primary hover:underline"
                    >
                      <FileText className="h-3.5 w-3.5" />
                      <span>Open Function Report</span>
                    </Link>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* F. Profit & Month-End Balance Tracker */}
      {section === 'profit' && (
        <div className="space-y-4">
          <div className="card-surface grid grid-cols-3 divide-x divide-ember-border/60 overflow-hidden rounded-2xl text-center">
            <div className="bg-[#FAF7F2] p-3">
              <p className="text-[11px] font-medium text-ember-muted">Total Sales</p>
              <p className="num-cell mt-0.5 text-sm font-bold text-ember-primary sm:text-base">
                {formatCurrency(profitSalesTotal)}
              </p>
            </div>
            <div className="bg-ember-error/5 p-3">
              <p className="text-[11px] font-medium text-ember-muted">Total Expenses</p>
              <p className="num-cell mt-0.5 text-sm font-bold text-ember-error sm:text-base">
                − {formatCurrency(profitExpensesTotal)}
              </p>
            </div>
            <div className="bg-[#3F7658]/10 p-3">
              <p className="text-[11px] font-medium text-ember-muted">Net Profit</p>
              <p
                className={`num-cell mt-0.5 text-sm font-bold sm:text-base ${
                  profitNetBalance >= 0 ? 'text-[#3F7658]' : 'text-ember-error'
                }`}
              >
                {profitNetBalance < 0 ? '−' : ''}
                {formatCurrency(Math.abs(profitNetBalance))}
              </p>
            </div>
          </div>

          {totalFuncCollected > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-ember-border/80 bg-[#FAF7F2] px-3.5 py-2 text-xs text-ember-muted">
              <span>Function Orders Collected:</span>
              <span className="num-cell font-semibold text-[#3F7658]">
                + {formatCurrency(totalFuncCollected)}
              </span>
            </div>
          )}

          {Number(monthlyExpenseReportQuery.data?.data.grandTotal ?? 0) > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-ember-border/80 bg-[#FAF7F2] px-3.5 py-2 text-xs text-ember-muted">
              <span>Separate Monthly Expenses ({selectedYearMonth}):</span>
              <span className="num-cell font-semibold text-ember-text">
                {formatCurrency(monthlyExpenseReportQuery.data?.data.grandTotal)}
              </span>
            </div>
          )}

          {profitRows.length === 0 ? (
            <EmptyState
              title="No sales or expense records for this period"
              description="Save daily Cash + GPay sales in Daily Closing or add expenses to see your profit breakdown."
            />
          ) : (
            <div className="card-surface overflow-hidden rounded-2xl">
              <table className="w-full text-left text-xs sm:text-sm">
                <thead className="table-header">
                  <tr>
                    <th className="px-3 py-2.5">Date</th>
                    <th className="px-3 py-2.5 text-right">Sales</th>
                    <th className="px-3 py-2.5 text-right">Expenses</th>
                    <th className="px-3 py-2.5 text-right">Profit</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-ember-border/60">
                  {profitRows.map((r) => (
                    <tr key={r.date} className="table-row">
                      <td className="px-3 py-2.5 font-medium">{formatDateDisplay(r.date)}</td>
                      <td className="num-cell px-3 py-2.5 text-right">
                        <div className="font-semibold text-ember-text">{formatCurrency(r.sales)}</div>
                        {(r.cash > 0 || r.gpay > 0) && (
                          <div className="text-[10px] text-ember-muted">
                            C: {formatCurrency(r.cash)} · G: {formatCurrency(r.gpay)}
                          </div>
                        )}
                      </td>
                      <td className="num-cell px-3 py-2.5 text-right text-ember-error">
                        − {formatCurrency(r.expenses)}
                      </td>
                      <td
                        className={`num-cell px-3 py-2.5 text-right font-bold ${
                          r.profit >= 0 ? 'text-[#3F7658]' : 'text-ember-error'
                        }`}
                      >
                        {r.profit < 0 ? '−' : ''}
                        {formatCurrency(Math.abs(r.profit))}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
