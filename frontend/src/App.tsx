import type { ReactNode } from "react";
import { useEffect } from "react";
import { Navigate, Route, Routes } from "react-router";

import { getToken } from "./lib/auth";
import DashboardPage from "./pages/DashboardPage";
import LoginPage from "./pages/LoginPage";
import TransactionsPage from "./pages/TransactionsPage";
import ProfilePage from "./pages/ProfilePage";
import SettingsPage from "./pages/SettingsPage";
import ResetPasswordPage from "./pages/ResetPasswordPage";
import GoalsPage from "./pages/GoalsPage";
import SessionExpirationWatcher from "./components/SessionExpirationWatcher";
import { applyMode, applyTheme, getSavedMode, getSavedTheme } from "./lib/preferences";

function Protected({ children }: { children: ReactNode }) {
  return getToken() ? <>{children}</> : <Navigate to="/login" replace />;
}

export default function App() {
  const token = getToken();

  useEffect(() => {
    applyTheme(getSavedTheme());
    applyMode(getSavedMode());
  }, []);

  return (
    <>
      <SessionExpirationWatcher />

      <Routes>
        <Route
          path="/"
          element={
            <Navigate to={token ? "/dashboard" : "/login"} replace />
          }
        />
        <Route path="/login" element={<LoginPage />} />
        <Route path="/reset-password" element={<ResetPasswordPage />} />
        <Route
          path="/dashboard"
          element={
            <Protected>
              <DashboardPage />
            </Protected>
          }
        />
        <Route
          path="/transactions"
          element={
            <Protected>
              <TransactionsPage />
            </Protected>
          }
        />
        <Route
          path="/goals"
          element={
            <Protected>
              <GoalsPage />
            </Protected>
          }
        />
        <Route
          path="/profile"
          element={
            <Protected>
              <ProfilePage />
            </Protected>
          }
        />
        <Route
          path="/settings"
          element={
            <Protected>
              <SettingsPage />
            </Protected>
          }
        />
        <Route
          path="*"
          element={
            <Navigate to={token ? "/dashboard" : "/login"} replace />
          }
        />
      </Routes>
    </>
  );
}
