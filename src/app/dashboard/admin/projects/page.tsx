"use client";

import React, { useMemo, useState } from "react";
import useSWR from "swr";
import { useCurrentUser } from "@/hooks/useCurrentUser";

const fetcher = (url: string) => fetch(url).then((r) => r.json());

export default function AdminProjectsPage() {
  const { data: clientsData } = useSWR("/api/clients", fetcher);
  const clients = Array.isArray(clientsData) ? clientsData : [];
  const clientsMap = (clients || []).reduce((acc: any, c: any) => {
    acc[String(c.id)] = c;
    return acc;
  }, {} as any);

  const {
    data: projectsData,
    mutate: mutateProjects,
    isLoading: loadingProjects,
  } = useSWR("/api/projects", fetcher);
  const projects = Array.isArray(projectsData) ? projectsData : [];

  const { user: currentUser, isLoading: loadingUser } = useCurrentUser();

  const [clientFilter, setClientFilter] = useState<string>("");
  const [search, setSearch] = useState<string>("");

  const filteredProjects = useMemo(() => {
    let list = projects;
    // If the current user is a team lead (and not admin), restrict visible projects
    const isAdmin =
      String(currentUser?.userType || "").toLowerCase() === "admin";
    const rawType = String(currentUser?.userType || "").toLowerCase();
    const looksLikeTL =
      rawType.includes("team") || rawType.includes("lead") || rawType === "tl";
    const hasAssignment = currentUser
      ? list.some((p: any) => Number(p?.solTLId) === Number(currentUser.id))
      : false;
    if (currentUser && !isAdmin && (looksLikeTL || hasAssignment)) {
      list = list.filter(
        (p: any) => Number(p?.solTLId) === Number(currentUser.id)
      );
    }
    if (clientFilter)
      list = list.filter(
        (p: any) => String(p.clientId) === String(clientFilter)
      );
    if (search)
      list = list.filter((p: any) =>
        (p.name ?? "").toLowerCase().includes(search.toLowerCase())
      );
    return list;
  }, [projects, clientFilter, search]);

  return (
    <div className="p-6">
      <div className="mb-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="flex items-center gap-3">
          <select
            value={clientFilter}
            onChange={(e) => setClientFilter(e.target.value)}
            className="border rounded px-3 py-2 text-sm bg-white"
            aria-label="Filter by client"
          >
            <option value="">All Clients</option>
            {clients.map((c: any) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search projects..."
            className="border rounded px-3 py-2 text-sm w-72"
            aria-label="Search projects"
          />
        </div>
        <div className="text-sm text-gray-500">
          {filteredProjects.length} project
          {filteredProjects.length !== 1 ? "s" : ""}
        </div>
      </div>

      {loadingProjects ? (
        <div className="text-sm text-gray-500">Loading projects...</div>
      ) : filteredProjects.length === 0 ? (
        <div className="text-sm text-gray-500">No projects</div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {filteredProjects.map((p: any) => (
            <ProjectRow
              key={p.id}
              project={p}
              clientsMap={clientsMap}
              currentUser={currentUser}
              onChanged={() => mutateProjects()}
            />
          ))}
        </div>
      )}
    </div>
  );
}

function ProjectRow({
  project,
  clientsMap,
  currentUser,
  onChanged,
}: {
  project: any;
  clientsMap?: any;
  currentUser?: any;
  onChanged: () => void;
}) {
  const [open, setOpen] = useState(false);
  const client = clientsMap ? clientsMap[String(project.clientId)] : null;
  const isAdmin = String(currentUser?.userType || "").toLowerCase() === "admin";
  const isAssignedTL =
    currentUser && Number(project?.solTLId) === Number(currentUser.id);
  return (
    <div className="bg-white rounded-lg shadow-sm hover:shadow-md transition-shadow duration-150 overflow-hidden">
      <div className="p-4">
        <div className="flex items-start justify-between gap-3">
          <div className="flex-1">
            <div className="text-lg font-semibold text-slate-800">
              {project.name}
            </div>
            <div className="text-xs text-gray-500 mt-1">
              #{project.projectNo} • SOL {project.solProjectNo}
            </div>
            {client && (
              <div className="text-xs text-gray-400 mt-1">
                Client:{" "}
                <span className="text-sm text-gray-700">{client.name}</span>
              </div>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button
              className={`text-sm px-2 py-1 rounded border ${
                isAdmin || isAssignedTL
                  ? "bg-sky-50 text-sky-700"
                  : "bg-gray-100 text-gray-400 cursor-not-allowed"
              }`}
              onClick={() => {
                if (isAdmin || isAssignedTL) setOpen(!open);
              }}
              aria-expanded={open}
              disabled={!(isAdmin || isAssignedTL)}
              title={
                isAdmin || isAssignedTL
                  ? open
                    ? "Hide packages"
                    : "View packages"
                  : "You are not assigned to this project"
              }
            >
              {open ? "Hide Packages" : "View Packages"}
            </button>
          </div>
        </div>
      </div>
      {open && <PackagesPanel projectId={project.id} onChanged={onChanged} />}
    </div>
  );
}

function PackagesPanel({
  projectId,
  onChanged,
}: {
  projectId: any;
  onChanged: () => void;
}) {
  const {
    data: packagesData,
    mutate,
    isLoading,
  } = useSWR(`/api/project-packages/${projectId}`, fetcher);
  const packages = Array.isArray(packagesData) ? packagesData : [];
  const [modalOpen, setModalOpen] = useState(false);

  return (
    <div className="border-t bg-slate-50">
      <div className="p-3">
        <div className="flex items-center justify-between mb-2">
          <div className="text-sm font-semibold">Packages</div>
          <button
            className="text-sm bg-white border text-slate-700 px-2 py-1 rounded hover:bg-gray-50"
            onClick={() => setModalOpen(true)}
          >
            + Add
          </button>
        </div>

        {isLoading ? (
          <div className="text-sm text-gray-500">Loading...</div>
        ) : packages.length === 0 ? (
          <div className="text-sm text-gray-500">No packages yet</div>
        ) : (
          <div className="grid gap-2">
            {packages.map((pkg: any) => (
              <div
                key={pkg.id}
                className="bg-white border rounded px-3 py-2 flex items-center justify-between"
              >
                <div>
                  <div className="text-sm font-medium text-slate-700">
                    {pkg.name}
                  </div>
                  <div className="text-xs text-gray-400 mt-1">
                    #{pkg.packagenumber ?? "—"}
                    {pkg.status ? ` • ${pkg.status}` : ""}
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <div className="text-xs text-gray-400">{pkg.tentativedate ?? ""}</div>
                  <button
                    type="button"
                    className="text-sm px-2 py-1 rounded bg-red-600 text-white hover:bg-red-700"
                    onClick={async () => {
                      if (!confirm(`Delete package ${pkg.name || pkg.packagenumber || pkg.id}? This will fail if drawings are linked.`)) return;
                      try {
                        const r = await fetch(`/api/project-packages?id=${pkg.id}`, { method: 'DELETE' });
                        const data = await r.json().catch(() => null);
                        if (!r.ok) throw new Error(data?.error || `Request failed (${r.status})`);
                        await mutate();
                        onChanged();
                        alert('Package deleted');
                      } catch (e) {
                        alert('Delete failed: ' + (e?.message || e));
                      }
                    }}
                    title="Delete package"
                    />
                </div>
              </div>
            ))}
          </div>
        )}

        {modalOpen && (
          <AddPackageModal
            projectId={projectId}
            onClose={() => setModalOpen(false)}
            onAdded={async () => {
              setModalOpen(false);
              await mutate();
              onChanged();
            }}
          />
        )}
      </div>
    </div>
  );
}

function AddPackageModal({
  projectId,
  onClose,
  onAdded,
}: {
  projectId: any;
  onClose: () => void;
  onAdded: () => void;
}) {
  const [name, setName] = useState("");
  const [packagenumber, setPackagenumber] = useState("");
  const [tentativedate, setTentativedate] = useState("");
  const [status, setStatus] = useState("");
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    const payload = {
      projectid: projectId,
      name,
      packagenumber: packagenumber || null,
      tentativedate: tentativedate || null,
      status: status || null,
      notes: notes || null,
    };
    try {
      setSaving(true);
      // First try the endpoint used by existing deployments
      let res = await fetch("/api/project-packages", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        // Fallback to /api/packages for environments that expose only that route
        res = await fetch("/api/packages", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
      }
      if (!res.ok) {
        const t = await res.text().catch(() => "");
        throw new Error(t || "Failed to create package");
      }
      await res.json();
      onAdded();
    } catch (err) {
      console.error(err);
      alert(String(err?.message || "Error creating package"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-4">
      <div className="fixed inset-0 bg-black/40" onClick={onClose} />
      <div className="relative w-full max-w-md bg-white rounded shadow p-4">
        <div className="flex items-center justify-between mb-2">
          <div>
            <h3 className="text-lg font-semibold">Add Package</h3>
            <div className="text-xs text-gray-500">
              Create a new package for this project
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-sm text-gray-500"
          >
            Close
          </button>
        </div>
        <form onSubmit={submit} className="space-y-3">
          <div>
            <label className="block text-xs text-gray-600 mb-1">Name *</label>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full px-3 py-2 border rounded"
            />
          </div>
          <div>
            <label className="block text-xs text-gray-600 mb-1">
              Package Number
            </label>
            <input
              value={packagenumber}
              onChange={(e) => setPackagenumber(e.target.value)}
              className="w-full px-3 py-2 border rounded"
            />
          </div>
          <div>
            <label className="block text-xs text-gray-600 mb-1">
              Tentative Date
            </label>
            <input
              type="date"
              value={tentativedate}
              onChange={(e) => setTentativedate(e.target.value)}
              className="w-full px-3 py-2 border rounded"
            />
          </div>
          <div>
            <label className="block text-xs text-gray-600 mb-1">Status</label>
            <input
              value={status}
              onChange={(e) => setStatus(e.target.value)}
              className="w-full px-3 py-2 border rounded"
            />
          </div>
          <div>
            <label className="block text-xs text-gray-600 mb-1">Notes</label>
            <textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="w-full px-3 py-2 border rounded h-24"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1 bg-gray-100 rounded"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-3 py-1 bg-green-600 text-white rounded"
            >
              {saving ? "Saving..." : "Add"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
