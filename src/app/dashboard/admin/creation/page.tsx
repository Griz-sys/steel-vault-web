"use client";

import React, { useEffect, useMemo, useState } from "react";
import { PlusCircle } from "lucide-react";
import { AddProjectDialog } from "./AddProjectDialog";
import { AddClientDialog } from "./AddClientDialog";
import { AddTeamLeadDialog } from "./AddTeamLeadDialog";
import { AddClientPMDialog } from "./AddClientPMDialog";
import { AddSolClientManagerDialog } from "./AddSolClientManagerDialog";
// package UI removed: no import
import useSWR from "swr";

const fetcher = (url: string) => fetch(url).then((r) => r.json());

// Component to display password in view modal
function ViewUserPassword({ viewItem, userId }) {
  const [passwordCopied, setPasswordCopied] = useState(false);
  const [showPasswordReset, setShowPasswordReset] = useState(false);
  const [newPassword, setNewPassword] = useState("");
  const [saving, setSaving] = useState(false);

  const currentPassword = viewItem?.item?.password;

  function generatePassword() {
    const chars =
      "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
    let res = "";
    for (let i = 0; i < 10; i++)
      res += chars[Math.floor(Math.random() * chars.length)];
    return res;
  }

  const handleCopyPassword = async () => {
    try {
      await navigator.clipboard.writeText(currentPassword || "");
      setPasswordCopied(true);
      setTimeout(() => setPasswordCopied(false), 1500);
    } catch (e) {
      // ignore
    }
  };

  const handleResetPassword = async () => {
    if (!newPassword) {
      alert("Please enter a password");
      return;
    }

    setSaving(true);
    try {
      const res = await fetch(`/api/users/${userId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password: newPassword }),
      });

      if (!res.ok) {
        const err = await res.json();
        alert(`Failed to change password: ${err.error || "Unknown error"}`);
        return;
      }

      const updated = await res.json();
      setShowPasswordReset(false);
      setNewPassword("");
      // Update viewItem with new password
      viewItem.item = { ...viewItem.item, ...updated };
    } catch (e) {
      alert(`Error: ${e.message || "Unknown error"}`);
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <p>
        <span className="font-semibold">ID:</span> {viewItem.item?.id}
      </p>
      <p>
        <span className="font-semibold">Name:</span> {viewItem.item?.name}
      </p>
      {viewItem.item?.email && (
        <p>
          <span className="font-semibold">Website:</span> {viewItem.item.email}
        </p>
      )}
      {viewItem.item?.contactNo && (
        <p>
          <span className="font-semibold">Contact:</span>{" "}
          {viewItem.item.contactNo}
        </p>
      )}
      {viewItem.item?.userType && (
        <p>
          <span className="font-semibold">User Type:</span>{" "}
          {viewItem.item.userType}
        </p>
      )}
      {viewItem.item?.clientId && (
        <p>
          <span className="font-semibold">Client ID:</span>{" "}
          {viewItem.item.clientId}
        </p>
      )}
      {viewItem.item?.createdAt && (
        <p>
          <span className="font-semibold">Created:</span>{" "}
          {new Date(viewItem.item.createdAt).toLocaleString()}
        </p>
      )}
      {Array.isArray(viewItem.item?.teaminfo) &&
        viewItem.item.teaminfo.length > 0 && (
          <div className="mt-2">
            <div className="font-semibold">Team Members</div>
            <ul className="list-disc pl-5 text-sm">
              {viewItem.item.teaminfo.map((m, i) => (
                <li key={i}>
                  {(m.name || "") + (m.role ? ` — ${m.role}` : "")}
                </li>
              ))}
            </ul>
          </div>
        )}

      {/* Team leads' and SOL client managers' passwords are managed in the HRMS: no password box here. */}
      {viewItem.type !== "tl" && viewItem.type !== "solcm" && (
      <div className="mt-3 p-3 border rounded bg-blue-50">
        <div className="font-semibold text-sm mb-2">Password</div>

        {!showPasswordReset && currentPassword && (
          <div className="space-y-2">
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={currentPassword}
                readOnly
                className="flex-1 px-2 py-1 border rounded bg-white text-sm font-mono"
              />
              <button
                onClick={handleCopyPassword}
                className="px-2 py-1 bg-blue-600 text-white text-xs rounded hover:bg-blue-700"
              >
                {passwordCopied ? "Copied!" : "Copy"}
              </button>
            </div>
            <button
              onClick={() => {
                setShowPasswordReset(true);
                setNewPassword(generatePassword());
              }}
              className="text-xs text-blue-600 hover:underline"
            >
              Change Password
            </button>
          </div>
        )}

        {!showPasswordReset && !currentPassword && (
          <button
            onClick={() => {
              setShowPasswordReset(true);
              setNewPassword(generatePassword());
            }}
            className="text-xs text-blue-600 hover:underline"
          >
            Set Password
          </button>
        )}

        {showPasswordReset && (
          <div className="space-y-2">
            <input
              type="text"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="w-full px-2 py-1 border rounded text-sm font-mono"
            />
            <div className="flex gap-2">
              <button
                onClick={() => setNewPassword(generatePassword())}
                className="px-2 py-1 bg-gray-200 text-xs rounded hover:bg-gray-300"
              >
                Generate
              </button>
              <button
                onClick={handleResetPassword}
                disabled={saving}
                className="px-2 py-1 bg-green-600 text-white text-xs rounded hover:bg-green-700 disabled:opacity-50"
              >
                {saving ? "Saving..." : "Save"}
              </button>
              <button
                onClick={() => setShowPasswordReset(false)}
                className="px-2 py-1 bg-gray-200 text-xs rounded hover:bg-gray-300"
              >
                Cancel
              </button>
            </div>
          </div>
        )}
      </div>
      )}
    </>
  );
}

export default function AdminConsole() {
  // Dialog open flags
  const [openAdd, setOpenAdd] = useState(false);
  const [openAddClient, setOpenAddClient] = useState(false);
  const [openAddTL, setOpenAddTL] = useState(false);
  const [openAddClientPM, setOpenAddClientPM] = useState(false);
  const [openAddSolCM, setOpenAddSolCM] = useState(false);

  // Edit states
  const [editClient, setEditClient] = useState(null);
  const [editProject, setEditProject] = useState(null);
  const [editTL, setEditTL] = useState(null);
  const [editClientPM, setEditClientPM] = useState(null);
  const [editSolCM, setEditSolCM] = useState(null);

  // View state (for all four categories)
  const [viewItem, setViewItem] = useState<any>(null);

  // Search inputs
  const [clientSearch, setClientSearch] = useState("");
  const [projectSearch, setProjectSearch] = useState("");
  const [tlSearch, setTlSearch] = useState("");
  const [clientPmSearch, setClientPmSearch] = useState("");
  const [solCMSearch, setSolCMSearch] = useState("");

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

  const {
    data: solCMsData,
    isLoading: loadingSolCMs,
    mutate: mutateSolCMs,
  } = useSWR("/api/users?userType=sol_client_manager", fetcher);
  const solCMsList = solCMsData ?? [];

  const loadingLists = useMemo(
    () => ({
      clients: loadingClients,
      projects: loadingProjects,
      tls: loadingTls,
      clientpms: loadingClientPMs,
      solcms: loadingSolCMs,
    }),
    [loadingClients, loadingProjects, loadingTls, loadingClientPMs, loadingSolCMs],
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
          {onEdit && (
            <button
              onClick={() => onEdit(item.id)}
              className="text-sm text-blue-600 hover:underline"
            >
              Edit
            </button>
          )}
          {onDelete && (
            <button
              onClick={() => onDelete(item.id)}
              className="text-sm text-red-600 hover:underline"
            >
              Delete
            </button>
          )}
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
      try {
        const res = await fetch(`/api/users/${id}`);
        if (res.ok) {
          const data = await res.json();
          setEditTL(data);
        } else {
          setEditTL(findItem(tlsList));
        }
      } catch (e) {
        setEditTL(findItem(tlsList));
      }
      setOpenAddTL(true);
    }
    if (type === "clientpm") {
      setEditClientPM(findItem(clientPMsList));
      setOpenAddClientPM(true);
    }
    if (type === "solcm") {
      setEditSolCM(findItem(solCMsList));
      setOpenAddSolCM(true);
    }
  };

  const handleView = async (
    type: "client" | "project" | "tl" | "clientpm" | "solcm",
    id: string | number | bigint,
  ) => {
    const findItem = (list: any[]) =>
      list.find((x) => String(x.id) === String(id)) || null;
    if (type === "client") {
      const item = findItem(clientsList);
      if (item) setViewItem({ type, item });
    }
    if (type === "project") {
      const item = findItem(projectsList);
      if (item) setViewItem({ type, item });
    }
    if (type === "tl") {
      try {
        const res = await fetch(`/api/users/${id}`);
        if (res.ok) {
          const data = await res.json();
          setViewItem({ type, item: data });
        } else {
          const item = findItem(tlsList);
          if (item) setViewItem({ type, item });
        }
      } catch (e) {
        const item = findItem(tlsList);
        if (item) setViewItem({ type, item });
      }
    }
    if (type === "clientpm") {
      try {
        const res = await fetch(`/api/users/${id}`);
        if (res.ok) {
          const data = await res.json();
          setViewItem({ type, item: data });
        } else {
          const item = findItem(clientPMsList);
          if (item) setViewItem({ type, item });
        }
      } catch (e) {
        const item = findItem(clientPMsList);
        if (item) setViewItem({ type, item });
      }
    }
    if (type === "solcm") {
      try {
        const res = await fetch(`/api/users/${id}`);
        if (res.ok) {
          const data = await res.json();
          setViewItem({ type, item: data });
        } else {
          const item = findItem(solCMsList);
          if (item) setViewItem({ type, item });
        }
      } catch (e) {
        const item = findItem(solCMsList);
        if (item) setViewItem({ type, item });
      }
    }
  };

  const handleDelete = async (
    type: "client" | "project" | "tl" | "clientpm" | "solcm",
    id: string | number | bigint,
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
      if (type === "solcm") await mutateSolCMs();
    } catch (err) {
      console.error("DELETE exception:", err);
      alert(`Error: ${err.message || "Unknown error"}`);
    }
  };

  // Filter helpers
  const filterList = (list, search) =>
    list.filter((x) =>
      String(x.name || "").toLowerCase().includes(String(search).toLowerCase()),
    );

  // Cards show the first LIST_LIMIT matches; search reaches the rest.
  const LIST_LIMIT = 10;
  const showFirst = (list, render) => (
    <>
      {list.slice(0, LIST_LIMIT).map(render)}
      {list.length > LIST_LIMIT && (
        <div className="text-xs text-gray-500 py-2 text-center">
          Showing {LIST_LIMIT} of {list.length}. Search to find others.
        </div>
      )}
    </>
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
                return showFirst(filtered, (c) =>
                  miniCard(
                    c,
                    (id) => handleEdit("client", id),
                    (id) => handleDelete("client", id),
                    (id) => handleView("client", id),
                  ),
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
                return showFirst(filtered, (p) => (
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
              <p className="text-xs text-gray-500">View team leads</p>
            </div>
            {/* Team leads are HRMS employees, managed in the HRMS: view only here.
            <button
              onClick={() => {
                setEditTL(null);
                setOpenAddTL(true);
              }}
              className="flex items-center gap-2 text-sm text-blue-600"
            >
              <PlusCircle className="w-4 h-4" /> New
            </button>
            */}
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
                return showFirst(filtered, (t) =>
                  miniCard(
                    t,
                    null, // view only: (id) => handleEdit("tl", id),
                    null, // view only: (id) => handleDelete("tl", id),
                    (id) => handleView("tl", id),
                  ),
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
                return showFirst(filtered, (m) =>
                  miniCard(
                    m,
                    (id) => handleEdit("clientpm", id),
                    (id) => handleDelete("clientpm", id),
                    (id) => handleView("clientpm", id),
                  ),
                );
              })()
            )}
          </div>
        </div>

        {/* SOL Client Managers Card */}
        <div className="bg-white rounded-lg shadow p-4 flex flex-col">
          <div className="flex items-center justify-between mb-3">
            <div>
              <h2 className="font-semibold">SOL Client Managers</h2>
              <p className="text-xs text-gray-500">
                Add or manage SOL client managers
              </p>
            </div>
            <button
              onClick={() => {
                setEditSolCM(null);
                setOpenAddSolCM(true);
              }}
              className="flex items-center gap-2 text-sm text-teal-600"
            >
              <PlusCircle className="w-4 h-4" /> New
            </button>
          </div>

          <input
            placeholder="Search SOL client managers..."
            value={solCMSearch}
            onChange={(e) => setSolCMSearch(e.target.value)}
            className="mb-3 px-3 py-2 border rounded text-sm"
          />

          <div className="overflow-auto" style={{ maxHeight: 300 }}>
            {loadingLists.solcms ? (
              <div className="text-sm text-gray-500">Loading...</div>
            ) : (
              (() => {
                const filtered = filterList(solCMsList, solCMSearch);
                if (filtered.length === 0)
                  return <div className="text-sm text-gray-500">No items</div>;
                return showFirst(filtered, (m) =>
                  miniCard(
                    m,
                    (id) => handleEdit("solcm", id),
                    (id) => handleDelete("solcm", id), // removes the role only; the HRMS account stays
                    (id) => handleView("solcm", id),
                  ),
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
                  {viewItem.type === "solcm" && "SOL Client Manager"}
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
                  <p>
                    <span className="font-semibold">ID:</span>{" "}
                    {viewItem.item?.id}
                  </p>
                  <p>
                    <span className="font-semibold">Name:</span>{" "}
                    {viewItem.item?.name}
                  </p>
                  {viewItem.item?.email && (
                    <p>
                      <span className="font-semibold">Website:</span>{" "}
                      {viewItem.item.email}
                    </p>
                  )}
                  {viewItem.item?.contactNo && (
                    <p>
                      <span className="font-semibold">Contact:</span>{" "}
                      {viewItem.item.contactNo}
                    </p>
                  )}
                </>
              )}

              {viewItem.type === "project" && (
                <>
                  <p>
                    <span className="font-semibold">ID:</span>{" "}
                    {viewItem.item?.id}
                  </p>
                  <p>
                    <span className="font-semibold">Name:</span>{" "}
                    {viewItem.item?.name}
                  </p>
                  {viewItem.item?.solProjectNo && (
                    <p>
                      <span className="font-semibold">SOL Project No:</span>{" "}
                      {viewItem.item.solProjectNo}
                    </p>
                  )}
                  {viewItem.item?.client && (
                    <p>
                      <span className="font-semibold">Client:</span>{" "}
                      {viewItem.item.client.name} (ID: {viewItem.item.client.id}
                      )
                    </p>
                  )}
                  {viewItem.item?.solTL && (
                    <p>
                      <span className="font-semibold">Team Lead:</span>{" "}
                      {viewItem.item.solTL.name}
                    </p>
                  )}
                  {viewItem.item?.clientPM && (
                    <p>
                      <span className="font-semibold">Client PM:</span>{" "}
                      {viewItem.item.clientPM.name}
                    </p>
                  )}
                  {viewItem.item?.status && (
                    <p>
                      <span className="font-semibold">Status:</span>{" "}
                      {viewItem.item.status}
                    </p>
                  )}
                </>
              )}

              {(viewItem.type === "tl" || viewItem.type === "clientpm" || viewItem.type === "solcm") && (
                <ViewUserPassword
                  viewItem={viewItem}
                  userId={viewItem.item?.id}
                />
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
          try {
            let res: Response;

            if (editProject && editProject.id) {
              res = await fetch(`/api/projects/${editProject.id}`, {
                method: "PATCH",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(p),
              });
            } else {
              res = await fetch("/api/projects", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(p),
              });
            }

            if (!res.ok) {
              let msg = "Failed to save project";
              try {
                const data = await res.json();
                if (data?.error) msg = String(data.error);
              } catch {}

              if (res.status === 409 && msg.includes("SOL Project No")) {
                // Backend enforces unique solProjectNo; surface a clear popup in the UI.
                alert("SOL Project No should be unique");
                return;
              }

              alert(msg);
              return;
            }

            setEditProject(null);
            setOpenAdd(false);
            mutateProjects();
          } catch (err) {
            alert("Failed to save project");
          }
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
          try {
            let res: Response;
            if (editTL && editTL.id) {
              res = await fetch(`/api/users/${editTL.id}`, {
                method: "PATCH",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ ...data, userType: "employee" }),
              });
            } else {
              res = await fetch("/api/users", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ ...data, userType: "employee" }),
              });
            }

            if (!res.ok) {
              let msg = "Failed to save Team Lead";
              try {
                const body = await res.json();
                if (body?.error) msg = body.error;
              } catch {}
              alert(msg);
              return;
            }

            let created = null;
            try {
              created = await res.json();
            } catch {}

            setEditTL(null);
            setOpenAddTL(false);
            mutateTls();

            // If the response included a plaintext password (on create or update),
            // open the view modal so admin can copy it immediately.
            if (created) {
              setViewItem({ type: "tl", item: created });
            }
          } catch (err: any) {
            alert(err?.message || "Failed to save Team Lead");
          }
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

      {/* Add SOL Client Manager Dialog */}
      <AddSolClientManagerDialog
        hideTrigger={true}
        open={openAddSolCM}
        onOpenChange={(v) => {
          setOpenAddSolCM(v);
          if (!v) setEditSolCM(null);
        }}
        initialData={editSolCM}
        isEdit={!!editSolCM}
        onAdded={async (data) => {
          try {
            let res: Response;
            if (editSolCM && editSolCM.id) {
              res = await fetch(`/api/users/${editSolCM.id}`, {
                method: "PATCH",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ ...data, userType: "sol_client_manager" }),
              });
            } else {
              res = await fetch("/api/users", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ ...data, userType: "sol_client_manager" }),
              });
            }

            if (!res.ok) {
              let msg = "Failed to save SOL Client Manager";
              try {
                const body = await res.json();
                if (body?.error) msg = body.error;
              } catch {}
              alert(msg);
              return;
            }

            let created = null;
            try { created = await res.json(); } catch {}

            setEditSolCM(null);
            setOpenAddSolCM(false);
            mutateSolCMs();

            if (created) {
              setViewItem({ type: "solcm", item: created });
            }
          } catch (err: any) {
            alert(err?.message || "Failed to save SOL Client Manager");
          }
        }}
      />
    </div>
  );
}
