'use client';
import { useParams } from '@/lib/navigation';
import ProjectIFCProgressChart from '../../../../../components/HomeComponent/dashboard/ProjectIFCProgressChart';

export default function ProjectIfcChartPage() {
  const { slug } = useParams();

  return (
   <ProjectIFCProgressChart />
  );
}
