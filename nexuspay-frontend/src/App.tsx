import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { DashboardLayout } from './layouts/DashboardLayout';
import { PublicLayout } from './layouts/PublicLayout';

// Providers
import { ToastProvider } from './context/ToastContext';
import { AuthProvider } from './context/AuthContext';
import { ProtectedRoute } from './components/ProtectedRoute';

// Pages
import { PaymentsAtScale } from './pages/PaymentsAtScale';
import { DashboardOverview } from './pages/DashboardOverview';
import { TransactionsExplorer } from './pages/TransactionsExplorer';
import { BillingSubscriptions } from './pages/BillingSubscriptions';
import { DisputesRefunds } from './pages/DisputesRefunds';
import { DeveloperPortal } from './pages/DeveloperPortal';
import { SecurityCompliance } from './pages/SecurityCompliance';
import { Login } from './pages/Login';
import { Register } from './pages/Register';
import { Payments } from './pages/Payments';
import { Balances } from './pages/Balances';
import { Logs } from './pages/Logs';
import { Webhooks } from './pages/Webhooks';

function App() {
  return (
    <ToastProvider>
      <AuthProvider>
        <BrowserRouter>
          <Routes>
            {/* Public Routes */}
            <Route element={<PublicLayout />}>
              <Route path="/" element={<PaymentsAtScale />} />
              <Route path="/login" element={<Login />} />
              <Route path="/register" element={<Register />} />
            </Route>

            {/* Dashboard Routes (Protected) */}
            <Route element={<ProtectedRoute />}>
              <Route element={<DashboardLayout />}>
                <Route path="/dashboard" element={<DashboardOverview />} />
                <Route path="/transactions" element={<TransactionsExplorer />} />
                <Route path="/billing" element={<BillingSubscriptions />} />
                <Route path="/disputes" element={<DisputesRefunds />} />
                <Route path="/developer" element={<DeveloperPortal />} />
                <Route path="/security" element={<SecurityCompliance />} />
                <Route path="/payments" element={<Payments />} />
                <Route path="/balances" element={<Balances />} />
                <Route path="/logs" element={<Logs />} />
                <Route path="/webhooks" element={<Webhooks />} />
              </Route>
            </Route>
            
            {/* Catch all */}
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </BrowserRouter>
      </AuthProvider>
    </ToastProvider>
  );
}

export default App;
