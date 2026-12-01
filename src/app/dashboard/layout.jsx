import { Navigate, Outlet } from "react-router";
import { useCurrentUser } from "@/hooks/useCurrentUser";

import Navbar from "../components/navbar";
import Footer from "../components/footer";
import Sidebar from "../components/sidebar";
import DrawingStoreResetWatcher from "../components/DrawingStoreResetWatcher";

export default function DashboardLayout() {
  // 🔐 Protect dashboard pages (the HRMS API checks every request; this only redirects)
  const { user, isLoading } = useCurrentUser();
  if (isLoading) return null;
  if (!user) return <Navigate to="/" replace />; // redirect to login/home if not logged in

  return (
    <div className="flex flex-col h-screen w-full">
      <DrawingStoreResetWatcher />
      <Navbar isLoggedIn={true} adminOnly={false} />
      <div className="flex flex-1 overflow-hidden">
        <Sidebar initialUserType={user.userType || null} />
        <main className="flex-1 bg-white overflow-hidden">
          <div className="h-full w-full overflow-auto p-4"><Outlet /></div>
        </main>
      </div>
      <Footer />
    </div>
  );
}
