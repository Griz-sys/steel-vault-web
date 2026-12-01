import { Navigate } from "react-router";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import Dashboard from "../components/HomeComponent/Dashboard";

export default function DashboardPage() {
  const { user } = useCurrentUser(); // the dashboard layout only renders once the user is known
  const type = String(user?.userType || '').toLowerCase();
  if (type === 'client') {
    // Keep clients inside dashboard so they see the sidebar
    return <Navigate to="/dashboard/home/dashboard" replace />;
  }
  // Admins, employees and unknown roles all land on the main dashboard for now
  return <Dashboard />;
}
