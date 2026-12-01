import { Navigate } from "react-router";
import { useCurrentUser } from "@/hooks/useCurrentUser";

export default function DashboardHomeRedirect() {
  const { user } = useCurrentUser(); // the dashboard layout only renders once the user is known
  const type = String(user?.userType || '').toLowerCase();
  // Admin and employees use the same dashboard for now
  return <Navigate to={type === 'client' ? '/clients/view-files' : '/dashboard/home/dashboard'} replace />;
}
