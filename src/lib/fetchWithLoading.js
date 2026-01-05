import { loadingAPI } from '@/stores/loadingStore';

function withApiOrigin(input) {
  try {
    const origin = process.env.NEXT_PUBLIC_API_ORIGIN || '';
    if (!origin) return input;
    if (typeof input !== 'string') return input;
    // Only rewrite relative API paths, e.g., "/api/..."
    if (input.startsWith('/api/')) {
      const trimmed = origin.endsWith('/') ? origin.slice(0, -1) : origin;
      return `${trimmed}${input}`;
    }
    return input;
  } catch {
    return input;
  }
}

export async function fetchWithLoading(input, init) {
  try {
    loadingAPI.inc();
    const finalInput = withApiOrigin(input);
    const res = await fetch(finalInput, init);
    return res;
  } finally {
    loadingAPI.dec();
  }
}
