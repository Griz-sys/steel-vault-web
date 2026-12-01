import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { createBrowserRouter, Navigate, Outlet, RouterProvider, ScrollRestoration } from 'react-router';
import './app/globals.css';
import Providers from './app/Providers';
import DashboardLayout from './app/dashboard/layout';
import { useCurrentUser } from './hooks/useCurrentUser';

// File-based routes, as in Next.js: src/app/a/[id]/page.jsx is served at /a/:id.
const pages = import.meta.glob(['./app/**/page.jsx', './app/**/page.tsx']);
const routes = Object.entries(pages).map(([file, load]) => ({
  path: file.replace(/^\.\/app/, '').replace(/\/page\.(jsx|tsx)$/, '').replace(/\[(\w+)\]/g, ':$1') || '/',
  lazy: async () => ({ Component: (await load()).default }),
}));
const isDashboard = (r) => r.path === '/dashboard' || r.path.startsWith('/dashboard/');

function Root() {
  return (
    <Providers>
      <div className="h-full">
        <Outlet />
      </div>
      <ScrollRestoration />
    </Providers>
  );
}

// The login page sends signed-in users to the dashboard (was middleware.js).
function LoginGate() {
  const { user, isLoading } = useCurrentUser();
  if (isLoading) return null;
  return user ? <Navigate to="/dashboard" replace /> : <Outlet />;
}

function NotFound() {
  return <div className="flex h-full items-center justify-center">404 | This page could not be found.</div>;
}

const router = createBrowserRouter([{
  element: <Root />,
  children: [
    { element: <LoginGate />, children: routes.filter((r) => r.path === '/') },
    ...routes.filter((r) => r.path !== '/' && !isDashboard(r)),
    { element: <DashboardLayout />, children: routes.filter(isDashboard) },
    { path: '*', element: <NotFound /> },
  ],
}]);

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <RouterProvider router={router} />
  </StrictMode>,
);
