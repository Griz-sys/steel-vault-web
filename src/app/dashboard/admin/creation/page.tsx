"use client";

import React, { useEffect, useMemo, useState } from "react";
import { PlusCircle } from "lucide-react";
import { AddProjectDialog } from "./AddProjectDialog";
import { AddClientDialog } from "./AddClientDialog";
import { AddTeamLeadDialog } from "./AddTeamLeadDialog";
import { AddClientPMDialog } from "./AddClientPMDialog";
// package UI removed: no import
import useSWR from "swr";

const fetcher = (url: string) => fetch(url).then((r) => r.json());

export default function AdminConsole() {
  // Dialog open flags
  const [openAdd, setOpenAdd] = useState(false);
  const [openAddClient, setOpenAddClient] = useState(false);
  const [openAddTL, setOpenAddTL] = useState(false);
  const [openAddClientPM, setOpenAddClientPM] = useState(false);

  // Edit states
  const [editClient, setEditClient] = useState(null);
  const [editProject, setEditProject] = useState(null);
  const [editTL, setEditTL] = useState(null);
  const [editClientPM, setEditClientPM] = useState(null);

  // View state (for all four categories)
  const [viewItem, setViewItem] = useState<any>(null);

  // Search inputs
  const [clientSearch, setClientSearch] = useState("");
  const [projectSearch, setProjectSearch] = useState("");
  const [tlSearch, setTlSearch] = useState("");
  const [clientPmSearch, setClientPmSearch] = useState("");

  // SWR-backed lists from backend
  const {
    data: clientsData,
    isLoading: loadingClients,
    mutate: mutateClients,
  } = useSWR("/api/clients", fetcher);
  const clientsList = clientsData ?? [];

  const {
    data: projectsData,
    isLoading: loadingProjects,
    mutate: mutateProjects,
  } = useSWR("/api/projects", fetcher);
  const projectsList = projectsData ?? [];

  const {
    data: tlsData,
    isLoading: loadingTls,
    mutate: mutateTls,
  } = useSWR("/api/users?userType=employee", fetcher);
  const tlsList = tlsData ?? [];

  const {
    data: clientPMsData,
    isLoading: loadingClientPMs,
    mutate: mutateClientPMs,
  } = useSWR("/api/users?userType=client", fetcher);
  const clientPMsList = clientPMsData ?? [];

  const loadingLists = useMemo(
    () => ({
      clients: loadingClients,
      projects: loadingProjects,
      tls: loadingTls,
      clientpms: loadingClientPMs,
    }),
    [loadingClients, loadingProjects, loadingTls, loadingClientPMs]
  );

  // Mini card renderer
  function miniCard(item, onEdit, onDelete, onView?) {
    return (
      <div
        key={item.id}
        className="flex items-center justify-between px-3 py-2 border-b last:border-b-0"
      >
        <div className="truncate">{item.name}</div>
        <div className="flex gap-2">
          {onView && (
            <button
              onClick={() => onView(item.id)}
              className="text-sm text-gray-600 hover:underline"
            >
              View
            </button>
          )}
          <button
            onClick={() => onEdit(item.id)}
            className="text-sm text-blue-600 hover:underline"
          >
            Edit
          </button>
          <button
            onClick={() => onDelete(item.id)}
            className="text-sm text-red-600 hover:underline"
          >
            Delete
          </button>
        </div>
      </div>
    );
  }

  // Placeholder handlers
  const handleEdit = async (type, id) => {
    const findItem = (list) =>
      list.find((x) => String(x.id) === String(id)) || null;
    if (type === "client") {
      setEditClient(findItem(clientsList));
      setOpenAddClient(true);
    }
    if (type === "project") {
      try {
        const res = await fetch(`/api/projects/${id}`);
        if (res.ok) {
          const data = await res.json();
          setEditProject(data);
          setOpenAdd(true);
        } else {
          const fallback = findItem(projectsList);
          setEditProject(fallback);
          setOpenAdd(true);
        }
      } catch (e) {
        const fallback = findItem(projectsList);
        setEditProject(fallback);
        setOpenAdd(true);
      }
    }
    if (type === "tl") {
      setEditTL(findItem(tlsList));
      setOpenAddTL(true);
    }
    if (type === "clientpm") {
      setEditClientPM(findItem(clientPMsList));
      setOpenAddClientPM(true);
    }
  };

  const handleView = (type: "client" | "project" | "tl" | "clientpm", id: string | number | bigint) => {
    const findItem = (list: any[]) => list.find((x) => String(x.id) === String(id)) || null;
    if (type === "client") {
      const item = findItem(clientsList);
      if (item) setViewItem({ type, item });
    }
    if (type === "project") {
      const item = findItem(projectsList);
      if (item) setViewItem({ type, item });
    }
    if (type === "tl") {
      const item = findItem(tlsList);
      if (item) setViewItem({ type, item });
    }
    if (type === "clientpm") {
      const item = findItem(clientPMsList);
      if (item) setViewItem({ type, item });
    }
  };

  const handleDelete = async (
    type: "client" | "project" | "tl" | "clientpm",
    id: string | number | bigint
  ) => {
    console.log(`Delete called: type=${type}, id=${id}, id type=${typeof id}`);

    if (!confirm(`Are you sure you want to delete this ${type}?`)) {
      return;
    }

    const routeBase =
      type === "client"
        ? "/api/clients"
        : type === "project"
        ? "/api/projects"
        : "/api/users";

    const url = `${routeBase}/${id}`;
    console.log(`DELETE request to: ${url}`);

    try {
      const res = await fetch(url, { method: "DELETE" });
      console.log(`DELETE response status: ${res.status}`);

      if (!res.ok) {
        const data = await res.json();
        console.error("DELETE failed:", data);
        alert(`Cannot delete: ${data.error || "Unknown error"}`);
        return;
      }

      // Refresh the appropriate list
      if (type === "client") await mutateClients();
      if (type === "project") await mutateProjects();
      if (type === "tl") await mutateTls();
      if (type === "clientpm") await mutateClientPMs();
    } catch (err) {
      console.error("DELETE exception:", err);
      alert(`Error: ${err.message || "Unknown error"}`);
    }
  };

  // Filter helpers
  const filterList = (list, search) =>
    list.filter((x) =>
      x.name.toLowerCase().includes(String(search).toLowerCase())
    );

  return (
    <div>
      <div className="mb-6">
        <h1 className="text-3xl font-bold">Admin Console</h1>
        <p className="text-sm text-gray-600 mt-2">
          Manage core admin entities: clients, projects, team leads and client
          PMs.
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {/* Clients Card */}
        <div className="bg-white rounded-lg shadow p-4 flex flex-col">
          <div className="flex items-center justify-between mb-3">
            <div>
              <h2 className="font-semibold">Clients</h2>
              <p className="text-xs text-gray-500">Add or manage clients</p>
            </div>
            <button
              onClick={() => setOpenAddClient(true)}
              className="flex items-center gap-2 text-sm text-blue-600"
            >
              <PlusCircle className="w-4 h-4" /> New
            </button>
          </div>

          <input
            placeholder="Search clients..."
            value={clientSearch}
            onChange={(e) => setClientSearch(e.target.value)}
            className="mb-3 px-3 py-2 border rounded text-sm"
          />

          <div className="overflow-auto" style={{ maxHeight: 300 }}>
            {loadingLists.clients ? (
              <div className="text-sm text-gray-500">Loading...</div>
            ) : (
              (() => {
                const filtered = filterList(clientsList, clientSearch);
                if (filtered.length === 0)
                  return <div className="text-sm text-gray-500">No items</div>;
                return filtered.map((c) =>
                  miniCard(
                    c,
                    (id) => handleEdit("client", id),
                    (id) => handleDelete("client", id),
                    (id) => handleView("client", id)
                  )
                );
              })()
            )}
          </div>
        </div>

        {/* Projects Card */}
        <div className="bg-white rounded-lg shadow p-4 flex flex-col">
          <div className="flex items-center justify-between mb-3">
            <div>
              <h2 className="font-semibold">Projects</h2>
              <p className="text-xs text-gray-500">Add or manage projects</p>
            </div>
            <button
              onClick={() => {
                setEditProject(null);
                setOpenAdd(true);
              }}
              className="flex items-center gap-2 text-sm text-blue-600"
            >
              <PlusCircle className="w-4 h-4" /> New
            </button>
          </div>

          <input
            placeholder="Search projects..."
            value={projectSearch}
            onChange={(e) => setProjectSearch(e.target.value)}
            className="mb-3 px-3 py-2 border rounded text-sm"
          />

          <div className="overflow-auto" style={{ maxHeight: 300 }}>
            {loadingLists.projects ? (
              <div className="text-sm text-gray-500">Loading...</div>
            ) : (
              (() => {
                const filtered = filterList(projectsList, projectSearch);
                if (filtered.length === 0)
                  return <div className="text-sm text-gray-500">No items</div>;
                return filtered.map((p) => (
                  <div
                    key={p.id}
                    className="flex items-center justify-between px-3 py-2 border-b last:border-b-0"
                  >
                    <div className="truncate">{p.name}</div>
                    <div className="flex items-center gap-2">
                      <button
                        onClick={() => handleView("project", p.id)}
                        className="text-sm text-gray-600 hover:underline"
                      >
                        View
                      </button>
                      <button
                        onClick={() => handleEdit("project", p.id)}
                        className="text-sm text-blue-600 hover:underline"
                      >
                        Edit
                      </button>
                      <button
                        onClick={() => handleDelete("project", p.id)}
                        className="text-sm text-red-600 hover:underline"
                      >
                        Delete
                      </button>
                    </div>
                  </div>
                ));
              })()
            )}
          </div>
        </div>

        {/* Team Leads Card */}
        <div className="bg-white rounded-lg shadow p-4 flex flex-col">
          <div className="flex items-center justify-between mb-3">
            <div>
              <h2 className="font-semibold">Team Leads</h2>
              <p className="text-xs text-gray-500">Add or manage team leads</p>
            </div>
            <button
              onClick={() => {
                setEditTL(null);
                setOpenAddTL(true);
              }}
              className="flex items-center gap-2 text-sm text-blue-600"
            >
              <PlusCircle className="w-4 h-4" /> New
            </button>
          </div>

          <input
            placeholder="Search team leads..."
            value={tlSearch}
            onChange={(e) => setTlSearch(e.target.value)}
            className="mb-3 px-3 py-2 border rounded text-sm"
          />

          <div className="overflow-auto" style={{ maxHeight: 300 }}>
            {loadingLists.tls ? (
              <div className="text-sm text-gray-500">Loading...</div>
            ) : (
              (() => {
                const filtered = filterList(tlsList, tlSearch);
                if (filtered.length === 0)
                  return <div className="text-sm text-gray-500">No items</div>;
                return filtered.map((t) =>
                  miniCard(
                    t,
                    (id) => handleEdit("tl", id),
                    (id) => handleDelete("tl", id),
                    (id) => handleView("tl", id)
                  )
                );
              })()
            )}
          </div>
        </div>

        {/* Client PMs Card */}
        <div className="bg-white rounded-lg shadow p-4 flex flex-col">
          <div className="flex items-center justify-between mb-3">
            <div>
              <h2 className="font-semibold">Client PMs</h2>
              <p className="text-xs text-gray-500">
                Add or manage client project managers
              </p>
            </div>
            <button
              onClick={() => setOpenAddClientPM(true)}
              className="flex items-center gap-2 text-sm text-blue-600"
            >
              <PlusCircle className="w-4 h-4" /> New
            </button>
          </div>

          <input
            placeholder="Search client PMs..."
            value={clientPmSearch}
            onChange={(e) => setClientPmSearch(e.target.value)}
            className="mb-3 px-3 py-2 border rounded text-sm"
          />

          <div className="overflow-auto" style={{ maxHeight: 300 }}>
            {loadingLists.clientpms ? (
              <div className="text-sm text-gray-500">Loading...</div>
            ) : (
              (() => {
                const filtered = filterList(clientPMsList, clientPmSearch);
                if (filtered.length === 0)
                  return <div className="text-sm text-gray-500">No items</div>;
                return filtered.map((m) =>
                  miniCard(
                    m,
                    (id) => handleEdit("clientpm", id),
                    (id) => handleDelete("clientpm", id),
                    (id) => handleView("clientpm", id)
                  )
                );
              })()
            )}
          </div>
        </div>
      </div>

      {/* Dialog placeholders */}
      {viewItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40">
          <div className="bg-white rounded-lg shadow-lg max-w-lg w-full p-4">
            <div className="flex items-center justify-between mb-3">
              <div>
                <h3 className="text-lg font-semibold">
                  View {viewItem.type === "client" && "Client"}
                  {viewItem.type === "project" && "Project"}
                  {viewItem.type === "tl" && "Team Lead"}
                  {viewItem.type === "clientpm" && "Client PM"}
                </h3>
                <p className="text-xs text-gray-500">Read-only details.</p>
              </div>
              <button
                onClick={() => setViewItem(null)}
                className="text-sm text-gray-500 hover:text-gray-700"
              >
                Close
              </button>
            </div>

            <div className="space-y-1 text-sm text-gray-800 max-h-[60vh] overflow-auto">
              {viewItem.type === "client" && (
                <>
                  <p><span className="font-semibold">ID:</span> {viewItem.item?.id}</p>
                  <p><span className="font-semibold">Name:</span> {viewItem.item?.name}</p>
                  {viewItem.item?.email && (
                    <p><span className="font-semibold">Email:</span> {viewItem.item.email}</p>
                  )}
                  {viewItem.item?.contactNo && (
                    <p><span className="font-semibold">Contact:</span> {viewItem.item.contactNo}</p>
                  )}
                </>
              )}

              {viewItem.type === "project" && (
                <>
                  <p><span className="font-semibold">ID:</span> {viewItem.item?.id}</p>
                  <p><span className="font-semibold">Name:</span> {viewItem.item?.name}</p>
                  {viewItem.item?.solProjectNo && (
                    <p><span className="font-semibold">SOL Project No:</span> {viewItem.item.solProjectNo}</p>
                  )}
                  {viewItem.item?.client && (
                    <p><span className="font-semibold">Client:</span> {viewItem.item.client.name} (ID: {viewItem.item.client.id})</p>
                  )}
                  {viewItem.item?.solTL && (
                    <p><span className="font-semibold">Team Lead:</span> {viewItem.item.solTL.name}</p>
                  )}
                  {viewItem.item?.clientPM && (
                    <p><span className="font-semibold">Client PM:</span> {viewItem.item.clientPM.name}</p>
                  )}
                  {viewItem.item?.status && (
                    <p><span className="font-semibold">Status:</span> {viewItem.item.status}</p>
                  )}
                </>
              )}

              {(viewItem.type === "tl" || viewItem.type === "clientpm") && (
                <>
                  <p><span className="font-semibold">ID:</span> {viewItem.item?.id}</p>
                  <p><span className="font-semibold">Name:</span> {viewItem.item?.name}</p>
                  {viewItem.item?.email && (
                    <p><span className="font-semibold">Email:</span> {viewItem.item.email}</p>
                  )}
                  {viewItem.item?.contactNo && (
                    <p><span className="font-semibold">Contact:</span> {viewItem.item.contactNo}</p>
                  )}
                  {viewItem.item?.userType && (
                    <p><span className="font-semibold">User Type:</span> {viewItem.item.userType}</p>
                  )}
                  {viewItem.item?.clientId && (
                    <p><span className="font-semibold">Client ID:</span> {viewItem.item.clientId}</p>
                  )}
                  {viewItem.item?.createdAt && (
                    <p><span className="font-semibold">Created:</span> {new Date(viewItem.item.createdAt).toLocaleString()}</p>
                  )}
                  <p className="text-xs text-red-600 mt-2">
                    Password is securely stored and cannot be viewed. Use edit/reset flows to change it.
                  </p>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Dialog placeholders */}
      {/* Add Project Dialog (wired to Projects "New" button) */}
      <AddProjectDialog
        open={openAdd}
        onOpenChange={(v) => {
          setOpenAdd(v);
          if (!v) setEditProject(null);
        }}
        isEdit={!!editProject}
        initialData={editProject}
        hideTrigger={true}
        onProjectAdded={async (p) => {
          if (editProject && editProject.id) {
            await fetch(`/api/projects/${editProject.id}`, {
              method: "PATCH",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(p),
            });
          } else {
            await fetch("/api/projects", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(p),
            });
          }
          setEditProject(null);
          setOpenAdd(false);
          mutateProjects();
        }}
      />

      {/* Add Client Dialog (wired to Clients "New" button) */}
      <AddClientDialog
        open={openAddClient}
        onOpenChange={(v) => {
          setOpenAddClient(v);
          if (!v) setEditClient(null);
        }}
        isEdit={!!editClient}
        initialData={editClient}
        hideTrigger={true}
        onClientAdded={async (c) => {
          if (editClient && editClient.id) {
            await fetch(`/api/clients/${editClient.id}`, {
              method: "PATCH",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(c),
            });
          } else {
            await fetch("/api/clients", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(c),
            });
          }
          setEditClient(null);
          setOpenAddClient(false);
          mutateClients();
        }}
      />

      {/* Add Team Lead Dialog (wired to Team Leads "New" button) */}
      <AddTeamLeadDialog
        hideTrigger={true}
        open={openAddTL}
        onOpenChange={(v) => setOpenAddTL(v)}
        initialData={editTL}
        isEdit={!!editTL}
        onAdded={async (data) => {
          if (editTL && editTL.id) {
            await fetch(`/api/users/${editTL.id}`, {
              method: "PATCH",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ ...data, userType: "employee" }),
            });
          } else {
            await fetch("/api/users", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ ...data, userType: "employee" }),
            });
          }
          setEditTL(null);
          setOpenAddTL(false);
          mutateTls();
        }}
      />

      {/* Add Client PM Dialog (wired to Client PMs "New" button) */}
      <AddClientPMDialog
        hideTrigger={true}
        open={openAddClientPM}
        onOpenChange={(v) => setOpenAddClientPM(v)}
        initialData={editClientPM}
        isEdit={!!editClientPM}
        onRequestAddClient={() => setOpenAddClient(true)}
        onAdded={async (data) => {
          try {
            let res: Response;
            if (editClientPM && editClientPM.id) {
              res = await fetch(`/api/users/${editClientPM.id}`, {
                method: "PATCH",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ ...data, userType: "client" }),
              });
            } else {
              res = await fetch("/api/users", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ ...data, userType: "client" }),
              });
            }

            if (!res.ok) {
              let msg = "Failed to save Client PM";
              try {
                const body = await res.json();
                if (body?.error) msg = body.error;
              } catch {
                // ignore JSON parse errors
              }
              alert(msg);
              return;
            }

            setEditClientPM(null);
            setOpenAddClientPM(false);
            mutateClientPMs();
          } catch (err: any) {
            alert(err?.message || "Failed to save Client PM");
          }
        }}
      />
    </div>
  );
}
