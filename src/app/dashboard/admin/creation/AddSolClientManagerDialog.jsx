"use client";

import React, { useEffect, useState } from "react";
import { UserPlus } from "lucide-react";

export function AddSolClientManagerDialog({
  onAdded,
  trigger = null,
  open,
  onOpenChange,
  hideTrigger = false,
  isEdit = false,
  initialData = null,
}) {
  const [localOpen, setLocalOpen] = useState(false);
  const dialogOpen = typeof open === "boolean" ? open : localOpen;
  const setDialogOpen = (v) => {
    if (typeof onOpenChange === "function") onOpenChange(v);
    else setLocalOpen(v);
  };

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showingCopied, setShowingCopied] = useState(false);
  // Create: pick an existing HRMS employee (the role is granted to them; no new account).
  const [employees, setEmployees] = useState(null);
  const [search, setSearch] = useState("");
  const [selectedId, setSelectedId] = useState("");
  // Create: "employee" grants the role to an HRMS employee; "vaultOnly" makes a Steel Vault-only login.
  const [mode, setMode] = useState("employee");
  // Name, email and password are editable only for Steel Vault-only logins (HRMS owns the others).
  const ownFields = isEdit ? !!initialData?.vaultOnly : mode === "vaultOnly";

  useEffect(() => {
    if (isEdit || !dialogOpen) return;
    setSearch("");
    setSelectedId("");
    setMode("employee");
    let cancelled = false;
    fetch("/api/users?userType=employee")
      .then((r) => (r.ok ? r.json() : []))
      .then((rows) => { if (!cancelled) setEmployees(Array.isArray(rows) ? rows : []); })
      .catch(() => { if (!cancelled) setEmployees([]); });
    return () => { cancelled = true; };
  }, [dialogOpen, isEdit]);

  const query = search.trim().toLowerCase();
  const matches = (employees || [])
    .filter((u) => !query || [u.name, u.email, u.username, u.employeeCode].join(" ").toLowerCase().includes(query))
    .sort((a, b) => (a.name || "").localeCompare(b.name || ""));

  function generatePassword() {
    const chars = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
    let res = "";
    for (let i = 0; i < 10; i++) res += chars[Math.floor(Math.random() * chars.length)];
    return res;
  }

  useEffect(() => {
    if (isEdit && initialData) {
      setName(initialData.name || "");
      setEmail(initialData.email || "");
      setPassword(""); // empty = keep the current password
    }
  }, [isEdit, initialData]);

  useEffect(() => {
    if (!isEdit && dialogOpen) {
      setName("");
      setEmail("");
      setPassword(generatePassword());
    }
  }, [dialogOpen, isEdit]);

  const handleCopyPassword = async () => {
    try {
      await navigator.clipboard.writeText(password || "");
      setShowingCopied(true);
      setTimeout(() => setShowingCopied(false), 1500);
    } catch (e) {
      // ignore
    }
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    if (!isEdit && mode === "vaultOnly") {
      if (!name.trim() || !email.trim()) return;
      if (password.length < 8) { alert("Password must be at least 8 characters"); return; }
      if (onAdded) onAdded({ vaultOnly: true, name: name.trim(), email: email.trim(), password });
      setDialogOpen(false);
      return;
    }
    if (!isEdit) {
      const picked = (employees || []).find((u) => String(u.id) === selectedId);
      if (!picked) return;
      if (onAdded && typeof onAdded === "function") {
        onAdded({ userId: picked.id, name: picked.name || "", email: picked.email || "" });
      }
      setDialogOpen(false);
      return;
    }
    if (!name || !name.trim()) return;
    if (!email || !email.trim()) return;

    if (password && password.length < 8) { alert("Password must be at least 8 characters"); return; }
    const payload = { name: name.trim(), email: email.trim(), ...(password ? { password } : {}) };
    if (onAdded && typeof onAdded === "function") onAdded(payload);
    setDialogOpen(false);
  };

  return (
    <div>
      {!hideTrigger && (
        <div>
          {trigger ? (
            <div onClick={() => setDialogOpen(true)}>{trigger}</div>
          ) : (
            <button
              onClick={() => setDialogOpen(true)}
              className="inline-flex items-center gap-2 px-3 py-1.5 rounded bg-teal-600 text-white text-sm"
            >
              <UserPlus className="w-4 h-4" /> Add SOL Client Manager
            </button>
          )}
        </div>
      )}

      {dialogOpen && (
        <div className="fixed inset-0 z-50 flex items-start justify-center p-4 sm:items-center">
          <div className="fixed inset-0 bg-black/40" onClick={() => setDialogOpen(false)} />

          <div className="relative w-full max-w-md bg-white rounded-lg shadow-lg z-10">
            <form onSubmit={handleSubmit} className="flex flex-col max-h-[90vh]">
              <div className="p-6 space-y-4 overflow-auto">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-lg font-semibold">
                      {isEdit ? "Edit SOL Client Manager" : "Add SOL Client Manager"}
                    </h3>
                    <p className="text-sm text-gray-500">
                      Can view all employee dashboards and projects.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setDialogOpen(false)}
                    className="text-sm text-gray-500"
                  >
                    Close
                  </button>
                </div>

                {!isEdit && (
                  <div className="flex gap-4 text-sm">
                    <label className="flex items-center gap-1">
                      <input type="radio" checked={mode === "employee"} onChange={() => setMode("employee")} />
                      Existing HRMS employee
                    </label>
                    <label className="flex items-center gap-1">
                      <input type="radio" checked={mode === "vaultOnly"} onChange={() => setMode("vaultOnly")} />
                      Steel Vault-only login
                    </label>
                  </div>
                )}

                {!isEdit && mode === "employee" && (
                  <div>
                    <label htmlFor="solcm-search" className="block text-xs text-gray-600 mb-1">Employee *</label>
                    <input
                      id="solcm-search"
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      placeholder="Search by name, email or employee code"
                      className="w-full px-3 py-2 border rounded mb-2"
                    />
                    <select
                      aria-label="Employee"
                      size={8}
                      value={selectedId}
                      onChange={(e) => setSelectedId(e.target.value)}
                      className="w-full px-2 py-1 border rounded text-sm"
                      required
                    >
                      {employees === null && <option disabled value="">Loading employees…</option>}
                      {employees !== null && matches.length === 0 && (
                        <option disabled value="">No matching employees</option>
                      )}
                      {matches.map((u) => (
                        <option key={u.id} value={String(u.id)}>
                          {(u.employeeCode || u.username) ? `${u.employeeCode || u.username} · ` : ""}
                          {u.name || "(no name)"}{u.email ? ` (${u.email})` : ""}
                        </option>
                      ))}
                    </select>
                    <p className="text-xs text-gray-500 mt-1">
                      They keep their HRMS login. This only gives them the SOL client manager role.
                    </p>
                  </div>
                )}

                {isEdit && !ownFields && (
                  <p className="text-sm text-gray-600">
                    This person is an HRMS employee: their name, email and password are managed in the HRMS.
                  </p>
                )}

                {ownFields && (<>
                {!isEdit && (
                  <p className="text-xs text-gray-500">
                    Logs in to Steel Vault only. Not an HRMS employee and not listed in the HRMS.
                  </p>
                )}
                <div>
                  <label className="block text-xs text-gray-600 mb-1">Name *</label>
                  <input
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    className="w-full px-3 py-2 border rounded"
                    required
                  />
                </div>

                <div>
                  <label className="block text-xs text-gray-600 mb-1">Email *</label>
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="w-full px-3 py-2 border rounded"
                    required
                  />
                </div>

                <div>
                  <label className="block text-xs text-gray-600 mb-1">
                    {isEdit ? "New password (leave empty to keep the current one)" : "Password"}
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className="w-full px-3 py-2 border rounded font-mono text-sm"
                    />
                    <button
                      type="button"
                      onClick={() => setPassword(generatePassword())}
                      className="px-2 py-1 bg-gray-100 rounded text-sm whitespace-nowrap"
                    >
                      Generate
                    </button>
                    <button
                      type="button"
                      onClick={handleCopyPassword}
                      className="px-2 py-1 bg-gray-100 rounded text-sm"
                    >
                      {showingCopied ? "Copied!" : "Copy"}
                    </button>
                  </div>
                </div>
                </>)}
              </div>

              <div className="sticky bottom-0 bg-white p-4 flex items-center justify-end gap-3 border-t">
                <button
                  type="button"
                  onClick={() => setDialogOpen(false)}
                  className="px-3 py-1.5 rounded bg-gray-100"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-3 py-1.5 rounded bg-teal-600 text-white"
                >
                  {isEdit ? "Save" : "Add"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

export default AddSolClientManagerDialog;
