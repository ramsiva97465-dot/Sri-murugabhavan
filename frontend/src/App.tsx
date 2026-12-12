import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { Layout } from './components/Layout';
import { ModuleWorkspace } from './components/ModuleWorkspace';
import { PwaStatusBanner } from './components/PwaStatusBanner';
import { AuthProvider, ProtectedRoute } from './lib/auth';
import { ToastProvider } from './lib/toast';
import { DailyClosingPage } from './pages/DailyClosingPage';
import { DashboardPage } from './pages/DashboardPage';
import { ExpensesPage } from './pages/ExpensesPage';
import { FunctionsPage } from './pages/FunctionsPage';
import { FunctionSheetPage } from './pages/FunctionSheetPage';
import { IncomePage } from './pages/IncomePage';
import { LoginPage } from './pages/LoginPage';
import { MealManagementPage } from './pages/MealManagementPage';
import { MonthlyReportsPage } from './pages/MonthlyReportsPage';
import { PayrollPage } from './pages/PayrollPage';
import { RecipesPage } from './pages/RecipesPage';
import { SettingsPage } from './pages/SettingsPage';
import { StaffAndAttendancePage } from './pages/StaffAndAttendancePage';
import { StockPage } from './pages/StockPage';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      refetchOnWindowFocus: false,
    },
  },
});

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <ToastProvider>
          <PwaStatusBanner />
          <BrowserRouter>
            <Routes>
              <Route path="/login" element={<LoginPage />} />
              <Route
                path="/functions"
                element={
                  <ProtectedRoute>
                    <FunctionsPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/functions/:orderId"
                element={
                  <ProtectedRoute>
                    <FunctionSheetPage />
                  </ProtectedRoute>
                }
              />
              <Route
                element={
                  <ProtectedRoute>
                    <Layout />
                  </ProtectedRoute>
                }
              >
                <Route path="/" element={<DashboardPage />} />
                <Route path="/expenses" element={<ExpensesPage />} />
                <Route path="/staff-attendance" element={<StaffAndAttendancePage initialTab="attendance" />} />
                <Route path="/staff" element={<StaffAndAttendancePage initialTab="staff" />} />
                <Route path="/attendance" element={<StaffAndAttendancePage initialTab="attendance" />} />
              </Route>

              {/* Separate standalone workspaces for More menu modules */}
              <Route
                element={
                  <ProtectedRoute>
                    <ModuleWorkspace />
                  </ProtectedRoute>
                }
              >
                <Route path="/stock" element={<StockPage />} />
                <Route path="/reports" element={<MonthlyReportsPage />} />
                <Route path="/income" element={<IncomePage />} />
                <Route path="/closing" element={<DailyClosingPage />} />
                <Route path="/payroll" element={<PayrollPage />} />
                <Route path="/settings" element={<SettingsPage />} />
                <Route path="/recipes-meals" element={<MealManagementPage />} />
                <Route path="/recipes" element={<RecipesPage />} />
                <Route path="/meals" element={<MealManagementPage />} />
              </Route>
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </BrowserRouter>
        </ToastProvider>
      </AuthProvider>
    </QueryClientProvider>
  );
}
export default App;
