"use client";

import { useState, useEffect } from "react";
import { Link } from "@/lib/navigation";
import { ChevronDown, ChevronRight } from "lucide-react";
import { useCurrentUser } from '@/hooks/useCurrentUser';

const SidebarItem = ({ label, href }) => (
  <Link
    href={href}
    className="flex items-center w-full px-3 py-2 text-sm text-gray-700 hover:bg-blue-50 hover:text-blue-600 rounded-lg transition-colors duration-200"
  >
    <span>{label}</span>
  </Link>
);

const CollapsibleGroup = ({ label, children, defaultOpen = false }) => {
  const [open, setOpen] = useState(defaultOpen);

  return (
    <div className="mb-2">
      <button
        onClick={() => setOpen(!open)}
        className="flex items-center justify-between w-full px-3 py-2 font-medium text-blue-50 bg-[#176993]  hover:bg-blue-300 rounded-lg transition-colors duration-200"
      >
        <span>{label}</span>
        {open ? (
          <ChevronDown className="h-4 w-4 text-gray-600" />
        ) : (
          <ChevronRight className="h-4 w-4 text-gray-600" />
        )}
      </button>
      <div
        className={`ml-4 mt-2 space-y-1 overflow-hidden transition-all duration-300 ${
          open ? "max-h-screen opacity-100" : "max-h-0 opacity-0"
        }`}
      >
        {children}
      </div>
    </div>
  );
};

export default function Sidebar({ initialUserType = null }) {
  const { user } = useCurrentUser();
  const [userType, setUserType] = useState(initialUserType ? String(initialUserType).toLowerCase().trim() : null);

  // If the current user has a userType, normalize and use it. React to user changes.
  useEffect(() => {
    const raw = user?.userType;
    if (raw) {
      setUserType(String(raw).toLowerCase().trim());
    }
  }, [user]);

  // If we still don't have a userType, try fetching current user info
  useEffect(() => {
    if (userType) return;
    const fetchMe = async () => {
      try {
        const res = await fetch('/api/users/me', { headers: { 'cache-control': 'no-cache' } });
        if (!res.ok) return;
        const data = await res.json();
        if (data && data.userType) setUserType(String(data.userType).toLowerCase().trim());
      } catch (e) {
        // ignore
      }
    };
    fetchMe();
  }, [userType]);

  const canShow = (section) => {
    const t = (userType || '').toLowerCase();
    // admin sees everything
    if (t === 'admin' || t.includes('admin')) return true;
    // sol_client_manager: Employee + Project + Clients sections
    if (t === 'sol_client_manager') return section === 'Employee' || section === 'Project' || section === 'Clients';
    if (t === 'client') {
      // Clients can only see Clients section (not Project)
      return section === 'Clients';
    }
    if (t.includes('employee')) {
      return ['Employee', 'Project'].includes(section);
    }
    // default: show only Employee links
    return section === 'Employee';
  };

  const defaultOpenFor = (section) => {
    const t = (userType || '').toLowerCase();
    if (t === 'admin' || t.includes('admin')) return section === 'Admin';
    if (t === 'sol_client_manager') return section === 'Employee';
    if (t === 'client') return section === 'Clients';
    if (t.includes('employee')) return section === 'Employee';
    return false;
  };

  return (
    <aside className="w-64 h-full p-2 bg-white-200  shadow-blue-400/50 overflow-y-auto">
      {/* Employee Section (formerly Home) */}
      {canShow('Employee') && (
        <CollapsibleGroup label="Employee" defaultOpen={defaultOpenFor('Employee')}>
          <SidebarItem label="Dashboard" href="/dashboard/home/dashboard" />
          {/* Employees, TLs and admins change their password in the HRMS.
          <SidebarItem
            label="Change Password"
            href="/dashboard/home/change_password"
          />
          */}
          <SidebarItem
            label="Upload & Download Documents"
            href="/dashboard/home/upload_documents"
          />
          <SidebarItem label="Project Packages" href="/dashboard/admin/projects" />
        </CollapsibleGroup>
      )}

      {/* Admin Section */}
      {canShow('Admin') && (
        <CollapsibleGroup label="Admin" defaultOpen={defaultOpenFor('Admin')}>
          <SidebarItem label="Admin Upload" href="/dashboard/admin/admin_upload" />
          <SidebarItem label="Creation" href="/dashboard/admin/creation" />
          <SidebarItem label="Project Packages" href="/dashboard/admin/projects" />
        </CollapsibleGroup>
      )}

      {/* Clients Section */}
      {canShow('Clients') && (
        <CollapsibleGroup label="Clients" defaultOpen={defaultOpenFor('Clients')}>
          <SidebarItem
            label="Dashboard"
            href="/dashboard/home/dashboard"
          />
          <SidebarItem
            label="Change Password"
            href="/clients/change-password"
          />
          <SidebarItem
            label="Design Drawing"
            href="/clients/design-drawing"
          />
          <SidebarItem
            label="RFI"
            href="/dashboard/clients/rfi"
          />
          
        </CollapsibleGroup>
      )}

      {/* Project Section */}
      {canShow('Project') && (
        <CollapsibleGroup label="Project" defaultOpen={defaultOpenFor('Project')}>
          
          {/* Project-specific actions 
            <SidebarItem
              label="Project Creation"
              href="/dashboard/project/project/project_estimation"
            />
            
            <SidebarItem
              label="View Project Summary"
              href="/dashboard/project/project/view_project_summary"
            />
             */}
            <SidebarItem
              label="View Published Drawings"
              href="/dashboard/project/project/view_published_drawings"
            />
            <SidebarItem
              label="Publish Drawings"
              href="/dashboard/project/project/publish_drawings"
            />
            <SidebarItem
              label="RFI"
              href="/dashboard/project/RFI/raise_rfi"
            />
            
          

         
        </CollapsibleGroup>
      )}
    </aside>
  );
}
