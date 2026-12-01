'use client';

import { useEffect } from 'react';
import { usePathname } from '@/lib/navigation';
import useDrawingStore from '../../stores/useDrawingStore';

// Any route under this prefix is part of the publish-drawing flow
// (PublishDrawing -> HybridPublishDrawings -> TransmittalForm) and is allowed
// to keep the in-progress submittal state in useDrawingStore.
const PUBLISH_FLOW_PREFIX = '/dashboard/project/project/publish_drawings';

// Mounted once at the dashboard layout level. Whenever the user navigates to
// any page outside the publish-drawing flow, clear the drawing store so that
// re-entering the flow later always starts from a clean slate instead of
// showing a stale/old submittal.
export default function DrawingStoreResetWatcher() {
  const pathname = usePathname();
  const resetStore = useDrawingStore((s) => s.resetStore);

  useEffect(() => {
    if (!pathname || !pathname.startsWith(PUBLISH_FLOW_PREFIX)) {
      resetStore();
    }
  }, [pathname, resetStore]);

  return null;
}
