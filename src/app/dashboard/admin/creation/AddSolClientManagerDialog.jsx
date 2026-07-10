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
      setPassword(initialData.plainPassword || initialData.password || "");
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
    if (!name || !name.trim()) return;
    if (!email || !email.trim()) return;

    const payload = { name: name.trim(), email: email.trim(), password };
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
                    {isEdit ? "Password" : "Temporary Password"}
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
                      Reset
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
