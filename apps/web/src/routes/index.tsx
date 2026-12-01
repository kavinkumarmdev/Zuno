import React from 'react';
import { createBrowserRouter, Navigate } from 'react-router-dom';
import { AppLayout } from '../components/layout/AppLayout';
import { LoginPage } from '../pages/auth/LoginPage';
import { RegisterPage } from '../pages/auth/RegisterPage';
import { DashboardPage } from '../pages/dashboard/DashboardPage';
import { AiCopilotPage } from '../pages/ai/AiCopilotPage';
import { AiTrainerPage } from '../pages/ai/AiTrainerPage';
import { HrPage } from '../pages/hr/HrPage';
import { InventoryPage } from '../pages/inventory/InventoryPage';
import { FinancePage } from '../pages/finance/FinancePage';
import { MobileAttendancePage } from '../pages/attendance/MobileAttendancePage';
import { PayrollPage } from '../pages/payroll/PayrollPage';
import { SmartImportPage } from '../pages/imports/SmartImportPage';
import { UsersBiometricsPage } from '../pages/admin/UsersBiometricsPage';
import { ErrorBoundary } from '../components/ui/ErrorBoundary';

export const router = createBrowserRouter([
  {
    path: '/login',
    element: <LoginPage />,
    errorElement: <ErrorBoundary />,
  },
  {
    path: '/register',
    element: <RegisterPage />,
    errorElement: <ErrorBoundary />,
  },
  {
    path: '/',
    element: <AppLayout />,
    errorElement: <ErrorBoundary />,
    children: [
      {
        index: true,
        element: <Navigate to="/ai" replace />,
      },
      {
        path: 'dashboard',
        element: <DashboardPage />,
      },
      {
        path: 'ai',
        element: <AiCopilotPage />,
      },
      {
        path: 'ai-trainer',
        element: <AiTrainerPage />,
      },
      {
        path: 'attendance',
        element: <MobileAttendancePage />,
      },
      {
        path: 'hr',
        element: <HrPage />,
      },
      {
        path: 'payroll',
        element: <PayrollPage />,
      },
      {
        path: 'inventory',
        element: <InventoryPage />,
      },
      {
        path: 'finance',
        element: <FinancePage />,
      },
      {
        path: 'imports',
        element: <SmartImportPage />,
      },
      {
        path: 'users',
        element: <UsersBiometricsPage />,
      },
      {
        path: '*',
        element: <Navigate to="/ai" replace />,
      },
    ],
  },
  {
    path: '*',
    element: <Navigate to="/login" replace />,
  },
]);
