// Next.js's navigation API (next/navigation, next/link) on top of React Router, so pages written
// for Next keep working unchanged. Only what the app uses is here.
import { useMemo } from 'react';
import { Link as RouterLink, useLocation, useNavigate, useSearchParams as useRouterSearchParams } from 'react-router';

export { useParams } from 'react-router';

export function useRouter() {
  const navigate = useNavigate();
  return useMemo(() => ({ push: (href) => navigate(href) }), [navigate]);
}

export function usePathname() {
  return useLocation().pathname;
}

export function useSearchParams() {
  return useRouterSearchParams()[0];
}

export function Link({ href, ...props }) {
  return <RouterLink to={href} {...props} />;
}
