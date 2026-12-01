'use client';
import { useParams } from '@/lib/navigation';

export default function LatestSubmissionPage() {
  const { slug } = useParams();

  return (
  <div>latest submission page</div>
  );
}
