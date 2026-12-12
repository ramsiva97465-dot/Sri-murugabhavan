import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { BarChart3, Calculator, CalendarHeart, ChevronRight, Receipt, Users } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { formatCurrency, todayIsoDate } from '../lib/format';
import type {
  AttendanceRecord,
  ExpenseRecord,
  FoodItem,
  MealCode,
  StaffMember,
} from '../lib/types';
import { ErrorState, LoadingState } from '../components/UiPrimitives';

interface DailyFoodReport {
  businessDate: string;
  sessions: Array<{
    sessionId: string;
    mealCode: MealCode;
    mealName: string;
    mealTamilName: string;
    status: string;
    entries: Array<{ entryId: string }>;
  }>;
}

interface ExpenseSummary {
  grandTotal: string;
  totalExpensesCount: number;
}

interface StockDashboardSummary {
  lowStockCount: number;
}

export function DashboardPage() {
  const today = todayIsoDate();

  const dailyFoodQuery = useQuery({
    queryKey: ['dashboard-daily-food', today],
    queryFn: () => apiRequest<DailyFoodReport>(`/reports/food/daily?date=${today}`),
  });

  const todayExpensesReportQuery = useQuery({
    queryKey: ['dashboard-expenses-today-report', today],
    queryFn: () =>
      apiRequest<ExpenseSummary>(`/expenses/report?fromDate=${today}&toDate=${today}`),
  });

  const todayExpensesListQuery = useQuery({
    queryKey: ['dashboard-expenses-today-list', today],
    queryFn: () =>
      apiRequest<ExpenseRecord[]>(`/expenses?fromDate=${today}&toDate=${today}&limit=4`),
  });

  const staffQuery = useQuery({
    queryKey: ['dashboard-staff-active'],
    queryFn: () => apiRequest<StaffMember[]>('/staff?isActive=true&limit=100'),
  });

  const attendanceQuery = useQuery({
    queryKey: ['dashboard-attendance-today', today],
    queryFn: () => apiRequest<AttendanceRecord[]>(`/attendance?date=${today}&limit=100`),
  });

  const unconfiguredUnitsQuery = useQuery({
    queryKey: ['dashboard-unconfigured-units'],
    queryFn: () =>
      apiRequest<FoodItem[], { total: number }>('/food-items?unitConfigured=false&isActive=true&limit=100'),
  });

  const stockQuery = useQuery({
    queryKey: ['dashboard-stock-summary'],
    queryFn: () => apiRequest<StockDashboardSummary>('/inventory/dashboard'),
  });

  const isLoading = dailyFoodQuery.isLoading;
  const hasError = dailyFoodQuery.isError;

  // Secondary sections fall back to ₹0 / 0 counts, which would look like real data
  // when their request actually failed. Name them so the owner knows what is missing.
  const secondaryQueries = [
    { label: 'expenses', query: todayExpensesReportQuery },
    { label: 'expense list', query: todayExpensesListQuery },
    { label: 'stock', query: stockQuery },
    { label: 'food unit setup', query: unconfiguredUnitsQuery },
  ];
  const failedSections = secondaryQueries.filter((q) => q.query.isError);

  const sessions = dailyFoodQuery.data?.data.sessions ?? [];
  const closedMealsCount = sessions.filter((s) => s.status === 'CLOSED').length;

  const activeStaffCount = (staffQuery.data?.data ?? []).length;
  const attendanceRecords = attendanceQuery.data?.data ?? [];
  const presentCount = attendanceRecords.filter((a) => a.status === 'PRESENT').length;
  const absentCount = attendanceRecords.filter((a) => a.status === 'ABSENT').length;
  const unmarkedStaffCount = Math.max(0, activeStaffCount - attendanceRecords.length);

  const todayExpenses = todayExpensesListQuery.data?.data ?? [];
  const unconfiguredCount =
    unconfiguredUnitsQuery.data?.meta?.total ?? unconfiguredUnitsQuery.data?.data.length ?? 0;
  const lowStockCount = stockQuery.data?.data.lowStockCount ?? 0;

  const pendingItems: Array<{ label: string; detail: string; to: string }> = [];
  if (closedMealsCount < 3) {
    pendingItems.push({
      label: 'Close daily meal sessions',
      detail: `${3 - closedMealsCount} meal session(s) not closed yet`,
      to: '/closing',
    });
  }
  if (unmarkedStaffCount > 0) {
    pendingItems.push({
      label: 'Mark staff attendance',
      detail: `${unmarkedStaffCount} staff member(s) pending today`,
      to: '/attendance',
    });
  }
  if (lowStockCount > 0) {
    pendingItems.push({
      label: 'Low stock ingredients',
      detail: `${lowStockCount} ingredient(s) below reorder level`,
      to: '/stock',
    });
  }
  if (unconfiguredCount > 0) {
    pendingItems.push({
      label: 'Configure food units',
      detail: `${unconfiguredCount} food item(s) need unit setup`,
      to: '/meals',
    });
  }

  const formattedWeekday = new Date().toLocaleDateString('en-IN', {
    weekday: 'long',
  });

  const hour = new Date().getHours();
  const greeting =
    hour < 12
      ? 'Good morning · காலை வணக்கம்'
      : hour < 17
        ? 'Good afternoon · மதிய வணக்கம்'
        : 'Good evening · மாலை வணக்கம்';

  return (
    <div className="mx-auto max-w-3xl space-y-5 py-1 sm:space-y-6">
      {/* 1. Header (no duplication of top app bar) */}
      <header className="flex items-baseline justify-between gap-2">
        <h1 className="text-xl font-semibold tracking-tight text-ember-text">
          {greeting}
        </h1>
        <p className="text-xs font-medium text-ember-muted">{formattedWeekday}</p>
      </header>

      {isLoading && <LoadingState message="Loading today's overview..." />}
      {hasError && (
        <ErrorState
          message="Unable to load today's overview."
          onRetry={() => void dailyFoodQuery.refetch()}
        />
      )}

      {!isLoading && !hasError && failedSections.length > 0 && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-ember-accent bg-ember-primary/5 p-3.5 text-sm text-ember-text"
        >
          <span>
            Some figures could not be loaded ({failedSections.map((f) => f.label).join(', ')})
            and may show as zero.
          </span>
          <button
            type="button"
            className="btn-sm-primary"
            onClick={() => failedSections.forEach((f) => void f.query.refetch())}
          >
            Retry
          </button>
        </div>
      )}

      {!isLoading && !hasError && (
        <div className="space-y-5 sm:space-y-6">
          {/* 1. Quick Actions — 1-Tap Access to Everything */}
          <section aria-label="Quick Actions" className="space-y-2.5">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-ember-muted">
              Quick Actions
            </h2>
            <div className="grid grid-cols-2 gap-2.5 sm:gap-3">
              <Link
                to="/expenses"
                className="card-surface flex items-center gap-3 rounded-2xl p-3.5 transition-colors hover:border-ember-primary/50 hover:bg-ember-cream/30"
              >
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-ember-primary/10 text-ember-primary">
                  <Receipt className="h-5 w-5" />
                </span>
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-ember-text">Expenses</p>
                  <p className="truncate text-[11px] text-ember-muted">செலவுகள்</p>
                </div>
              </Link>

              <Link
                to="/closing"
                className="card-surface flex items-center gap-3 rounded-2xl p-3.5 transition-colors hover:border-ember-primary/50 hover:bg-ember-cream/30"
              >
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#C58A36]/15 text-[#9A6820]">
                  <Calculator className="h-5 w-5" />
                </span>
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-ember-text">Daily Closing</p>
                  <p className="truncate text-[11px] font-medium text-ember-muted">
                    வருவாய் &amp; கணக்கு
                  </p>
                </div>
              </Link>

              <Link
                to="/staff-attendance"
                className="card-surface flex items-center gap-3 rounded-2xl p-3.5 transition-colors hover:border-ember-primary/50 hover:bg-ember-cream/30"
              >
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#3F7658]/10 text-[#3F7658]">
                  <Users className="h-5 w-5" />
                </span>
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-ember-text">Attendance</p>
                  <p className="truncate text-[11px] text-ember-muted">
                    {presentCount} வருகை · {unmarkedStaffCount} பாக்கி
                  </p>
                </div>
              </Link>

              <Link
                to="/functions"
                className="card-surface flex items-center gap-3 rounded-2xl p-3.5 transition-colors hover:border-ember-primary/50 hover:bg-ember-cream/30"
              >
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-ember-primary/10 text-ember-primary">
                  <CalendarHeart className="h-5 w-5" />
                </span>
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-ember-text">Functions</p>
                  <p className="truncate text-[11px] text-ember-muted">விசேஷ ஆர்டர்</p>
                </div>
              </Link>
            </div>

            <Link
              to="/reports"
              className="card-surface flex items-center justify-between gap-3 rounded-2xl px-4 py-3 transition-colors hover:border-ember-primary/50 hover:bg-ember-cream/30"
            >
              <div className="flex items-center gap-3">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#FAF7F2] text-ember-primary">
                  <BarChart3 className="h-4 w-4" />
                </span>
                <div>
                  <p className="text-sm font-semibold text-ember-text">View Reports</p>
                  <p className="text-[11px] text-ember-muted">Food, Expenses, Attendance &amp; Functions</p>
                </div>
              </div>
              <ChevronRight className="h-4 w-4 shrink-0 text-ember-muted" />
            </Link>
          </section>

          {/* 2. Today's Expenses */}
          <section aria-label="Daily Expenses" className="space-y-2.5">
            <div className="flex items-center justify-between">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-ember-muted">
                Today&apos;s Expenses
              </h2>
              <Link to="/expenses" className="text-xs font-semibold text-ember-primary hover:underline">
                + Add Expense
              </Link>
            </div>
            <div className="card-surface divide-y divide-ember-border/60 rounded-2xl">
              <div className="flex items-center justify-between px-4 py-3.5">
                <span className="text-sm text-ember-muted">Today&apos;s Total</span>
                <span className="num-cell text-base font-semibold text-ember-text">
                  {formatCurrency(todayExpensesReportQuery.data?.data.grandTotal)}
                </span>
              </div>
              {todayExpenses.length === 0 ? (
                <p className="px-4 py-3 text-xs text-ember-muted">No expenses recorded today.</p>
              ) : (
                todayExpenses.slice(0, 3).map((exp) => (
                  <Link
                    key={exp.id}
                    to="/expenses"
                    className="flex items-center justify-between gap-3 px-4 py-3 text-sm hover:bg-ember-cream/25"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-medium text-ember-text">{exp.description}</p>
                      <p className="text-xs text-ember-muted">{exp.category.name}</p>
                    </div>
                    <span className="num-cell shrink-0 font-semibold text-ember-text">
                      {formatCurrency(exp.amount)}
                    </span>
                  </Link>
                ))
              )}
            </div>
          </section>

          {/* 4. Today's Staff Attendance */}
          <section aria-label="Staff Attendance" className="space-y-2.5">
            <div className="flex items-center justify-between">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-ember-muted">
                Today&apos;s Staff
              </h2>
              <Link to="/staff-attendance" className="text-xs font-semibold text-ember-primary hover:underline">
                {unmarkedStaffCount > 0 ? 'Mark Attendance →' : 'View Attendance →'}
              </Link>
            </div>
            <Link
              to="/staff-attendance"
              className="card-surface grid grid-cols-3 divide-x divide-ember-border/60 overflow-hidden rounded-2xl text-center transition-colors hover:border-ember-primary/50"
            >
              <div className="bg-[#3F7658]/5 p-3">
                <p className="text-[11px] font-medium text-ember-muted">Present</p>
                <p className="num-cell mt-0.5 text-lg font-semibold text-[#3F7658]">{presentCount}</p>
              </div>
              <div className="bg-[#B9433D]/5 p-3">
                <p className="text-[11px] font-medium text-ember-muted">Absent</p>
                <p className="num-cell mt-0.5 text-lg font-semibold text-ember-error">{absentCount}</p>
              </div>
              <div className="bg-[#D49A53]/10 p-3">
                <p className="text-[11px] font-medium text-ember-muted">Pending</p>
                <p className="num-cell mt-0.5 text-lg font-semibold text-ember-text">{unmarkedStaffCount}</p>
              </div>
            </Link>
          </section>
        </div>
      )}
    </div>
  );
}
