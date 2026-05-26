"use client";

import { useState, useEffect, useCallback } from "react";
import { useSession } from "next-auth/react";
import {
  Clock, CheckCircle2, Lock, Loader2, FolderOpen,
  ClipboardList, Inbox, FileText, Paperclip, AlertTriangle,
} from "lucide-react";

const STATUS_COLORS = {
  ASKED: "bg-yellow-100 text-yellow-800 border border-yellow-300",
  RESPONDED: "bg-green-100 text-green-800 border border-green-300",
  CLOSED: "bg-gray-100 text-gray-600 border border-gray-300",
};

function StatusIcon({ status, className = "w-3.5 h-3.5" }) {
  if (status === "ASKED") return <Clock className={className} />;
  if (status === "RESPONDED") return <CheckCircle2 className={className} />;
  if (status === "CLOSED") return <Lock className={className} />;
  return null;
}

export default function EmployeeRFIPage() {
  const { data: session } = useSession();

  const [view, setView] = useState("projects");
  const [projects, setProjects] = useState([]);
  const [selectedProject, setSelectedProject] = useState(null);
  const [rfis, setRfis] = useState([]);
  const [loadingProjects, setLoadingProjects] = useState(true);
  const [loadingRfis, setLoadingRfis] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [successMsg, setSuccessMsg] = useState("");
  const [searchQuery, setSearchQuery] = useState("");

  const [form, setForm] = useState({ rfinumber: "", remark: "", status: "ASKED" });
  const [attachmentFile, setAttachmentFile] = useState(null);

  // Load projects — all for admin/sol_client_manager, TL-scoped for employees
  useEffect(() => {
    const load = async () => {
      try {
        setLoadingProjects(true);
        const meRes = await fetch("/api/users/me");
        const me = meRes.ok ? await meRes.json() : null;
        const userType = String(me?.userType || "").toLowerCase();
        const fetchAll = userType === "admin" || userType === "sol_client_manager";
        const res = await fetch(fetchAll ? "/api/projects" : "/api/projects?scope=tl");
        const data = res.ok ? await res.json() : [];
        setProjects(Array.isArray(data) ? data : []);
      } catch {
        setProjects([]);
      } finally {
        setLoadingProjects(false);
      }
    };
    load();
  }, []);

  const loadRfis = useCallback(async (projectId) => {
    try {
      setLoadingRfis(true);
      const res = await fetch(`/api/rfi?projectId=${projectId}`);
      const data = res.ok ? await res.json() : [];
      setRfis(Array.isArray(data) ? data : []);
    } catch {
      setRfis([]);
    } finally {
      setLoadingRfis(false);
    }
  }, []);

  const handleSelectProject = (project) => {
    setSelectedProject(project);
    setSuccessMsg("");
    setSearchQuery("");
    setView("rfi-list");
    loadRfis(project.id);
  };

  const filteredProjects = projects.filter((p) => {
    const q = searchQuery.toLowerCase();
    return (
      (p.name || "").toLowerCase().includes(q) ||
      (p.solProjectNo || "").toLowerCase().includes(q) ||
      (p.projectNo || "").toLowerCase().includes(q)
    );
  });

  const askedCount = rfis.filter((r) => r.status === "ASKED").length;
  const respondedCount = rfis.filter((r) => r.status === "RESPONDED").length;

  const handleRaiseRFI = async (e) => {
    e.preventDefault();
    if (!form.rfinumber.trim() || !form.remark.trim()) {
      setError("RFI Number and Remark are required.");
      return;
    }
    setError("");
    setSubmitting(true);

    try {
      let attachments = [];

      // Upload file if provided
      if (attachmentFile) {
        const urlRes = await fetch("/api/upload-url", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            filename: attachmentFile.name,
            contentType: attachmentFile.type || "application/octet-stream",
            projectId: selectedProject.id,
          }),
        });

        if (urlRes.ok) {
          const { uploadUrl, destinationPath } = await urlRes.json();
          await fetch(uploadUrl, {
            method: "PUT",
            headers: { "Content-Type": attachmentFile.type || "application/octet-stream" },
            body: attachmentFile,
          });
          attachments = [{ name: attachmentFile.name, path: destinationPath }];
        }
      }

      const res = await fetch("/api/rfi", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          projectId: selectedProject.id,
          rfinumber: form.rfinumber.trim(),
          remark: form.remark.trim(),
          status: form.status,
          attachments,
        }),
      });

      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error || "Failed to raise RFI");
      }

      setSuccessMsg("RFI raised successfully! Client PM has been notified.");
      setForm({ rfinumber: "", remark: "", status: "ASKED" });
      setAttachmentFile(null);
      // Refresh list
      await loadRfis(selectedProject.id);
      setView("rfi-list");
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  // ── PROJECTS LIST ──
  if (view === "projects") {
    return (
      <div className="p-6 max-w-5xl mx-auto">
        <div className="mb-6">
          <h1 className="text-2xl font-bold text-gray-800">RFI Management</h1>
          <p className="text-sm text-gray-500 mt-1">Select a project to view or raise RFIs</p>
        </div>
        <div className="mb-4">
          <input
            type="text"
            placeholder="Search projects…"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full sm:w-80 border rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-teal-400"
          />
        </div>
        {loadingProjects ? (
          <div className="flex items-center gap-2 text-gray-500 mt-8"><Loader2 className="animate-spin w-4 h-4" /> Loading projects…</div>
        ) : filteredProjects.length === 0 ? (
          <div className="text-center py-16 text-gray-400"><FolderOpen className="w-12 h-12 mx-auto mb-2 text-gray-300" /><p>No projects found.</p></div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {filteredProjects.map((p) => (
              <button
                key={p.id}
                onClick={() => handleSelectProject(p)}
                className="text-left border rounded-xl p-4 hover:shadow-md hover:border-teal-400 transition-all bg-white group"
              >
                <div className="flex items-start justify-between">
                  <div className="flex-1 min-w-0">
                    <p className="font-semibold text-gray-800 truncate group-hover:text-teal-700">{p.name || p.projectName}</p>
                    <p className="text-xs text-gray-500 mt-0.5">{p.solProjectNo || p.projectNo || "No project number"}</p>
                  </div>
                  <span className={`ml-2 px-2 py-0.5 rounded text-xs font-medium shrink-0 ${
                    p.status === "ACTIVE" ? "bg-green-100 text-green-700" : "bg-gray-100 text-gray-600"
                  }`}>{p.status || "—"}</span>
                </div>
                <div className="mt-3 flex items-center gap-1 text-xs text-teal-600 font-medium">View RFIs →</div>
              </button>
            ))}
          </div>
        )}
      </div>
    );
  }

  // ── RFI LIST ──
  if (view === "rfi-list") {
    return (
      <div className="p-6 max-w-6xl mx-auto">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
          <div className="flex items-center gap-3 min-w-0">
            <button
              onClick={() => { setView("projects"); setSelectedProject(null); setSuccessMsg(""); }}
              className="shrink-0 text-sm text-teal-700 hover:text-teal-900 font-medium"
            >← Projects</button>
            <span className="text-gray-300">/</span>
            <h1 className="text-lg font-bold text-gray-800 truncate">{selectedProject?.name}</h1>
          </div>
          <button
            onClick={() => { setSuccessMsg(""); setError(""); setView("raise"); }}
            className="shrink-0 bg-teal-700 text-white px-4 py-2 rounded-lg text-sm hover:bg-teal-800 font-medium"
          >+ New RFI</button>
        </div>

        <div className="grid grid-cols-3 gap-3 mb-5">
          {[
            { label: "Total RFIs", value: rfis.length, Icon: ClipboardList, iconClass: "text-blue-500", color: "bg-blue-50 border-blue-200" },
            { label: "Awaiting Response", value: askedCount, Icon: Clock, iconClass: "text-yellow-500", color: "bg-yellow-50 border-yellow-200" },
            { label: "Responded", value: respondedCount, Icon: CheckCircle2, iconClass: "text-green-500", color: "bg-green-50 border-green-200" },
          ].map((s) => (
            <div key={s.label} className={`border rounded-xl p-4 ${s.color}`}>
              <s.Icon className={`w-7 h-7 ${s.iconClass}`} />
              <p className="text-2xl font-bold text-gray-800 mt-1">{s.value}</p>
              <p className="text-xs text-gray-500">{s.label}</p>
            </div>
          ))}
        </div>

        {successMsg && (
          <div className="mb-4 p-3 bg-green-50 border border-green-300 text-green-800 rounded-lg text-sm flex items-center gap-2"><CheckCircle2 className="w-4 h-4 shrink-0" /> {successMsg}</div>
        )}

        {loadingRfis ? (
          <div className="flex items-center gap-2 text-gray-500 mt-8"><Loader2 className="animate-spin w-4 h-4" /> Loading RFIs…</div>
        ) : rfis.length === 0 ? (
          <div className="text-center py-16 text-gray-400 border rounded-xl bg-gray-50">
            <Inbox className="w-12 h-12 mx-auto mb-2 text-gray-300" />
            <p className="font-medium">No RFIs yet for this project.</p>
            <button onClick={() => setView("raise")} className="mt-4 bg-teal-700 text-white px-4 py-2 rounded-lg text-sm hover:bg-teal-800">Raise First RFI</button>
          </div>
        ) : (
          <div className="border rounded-xl overflow-hidden shadow-sm">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-gray-800 text-white">
                  {["RFI No", "Date Raised", "Remark / Question", "Status", "Client Answer", "Answered On", "Files"].map((h) => (
                    <th key={h} className="px-4 py-3 text-left font-semibold">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {rfis.map((rfi) => (
                  <tr key={rfi.id} className="bg-white hover:bg-gray-50 transition">
                    <td className="px-4 py-3 font-semibold text-teal-700 whitespace-nowrap">{rfi.rfinumber}</td>
                    <td className="px-4 py-3 text-gray-600 whitespace-nowrap">
                      {rfi.date ? new Date(rfi.date).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" }) : "—"}
                    </td>
                    <td className="px-4 py-3 text-gray-700 max-w-xs"><p className="line-clamp-2">{rfi.remark || "—"}</p></td>
                    <td className="px-4 py-3">
                      <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold ${STATUS_COLORS[rfi.status] || "bg-gray-100 text-gray-600"}`}>
                        <StatusIcon status={rfi.status} /> {rfi.status || "—"}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-gray-600 max-w-xs">
                      {rfi.answer ? <p className="line-clamp-2">{rfi.answer}</p> : <span className="text-gray-300 italic text-xs">Awaiting response</span>}
                    </td>
                    <td className="px-4 py-3 text-gray-600 whitespace-nowrap">
                      {rfi.answereddate ? new Date(rfi.answereddate).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" }) : "—"}
                    </td>
                    <td className="px-4 py-3"><RFIAttachments attachments={rfi.attachments} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    );
  }

  // ── RAISE RFI FORM ──
  return (
    <div className="p-6 max-w-2xl mx-auto">
      <div className="flex items-center gap-3 mb-6">
        <button
          onClick={() => { setView("rfi-list"); setError(""); }}
          className="text-sm text-teal-700 hover:text-teal-900 font-medium"
        >← Back</button>
        <span className="text-gray-300">/</span>
        <div>
          <h2 className="text-xl font-bold text-gray-800">Raise New RFI</h2>
          <p className="text-xs text-gray-500">{selectedProject?.name}</p>
        </div>
      </div>

      {error && (
        <div className="mb-4 p-3 bg-red-50 border border-red-300 text-red-700 rounded-lg text-sm flex items-center gap-2"><AlertTriangle className="w-4 h-4 shrink-0" /> {error}</div>
      )}

      <form onSubmit={handleRaiseRFI} className="bg-white border rounded-xl shadow-sm overflow-hidden">
        <div className="bg-gray-50 border-b px-6 py-3">
          <h3 className="font-semibold text-gray-700 text-sm">RFI Details</h3>
        </div>
        <div className="p-6 space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-gray-600 mb-1.5 uppercase tracking-wide">
                RFI Number <span className="text-red-500">*</span>
              </label>
              <input
                type="text"
                value={form.rfinumber}
                onChange={(e) => setForm((f) => ({ ...f, rfinumber: e.target.value }))}
                className="w-full border rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-teal-400"
                placeholder="e.g. RFI-001"
                required
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-gray-600 mb-1.5 uppercase tracking-wide">Status</label>
              <select
                value={form.status}
                onChange={(e) => setForm((f) => ({ ...f, status: e.target.value }))}
                className="w-full border rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-teal-400 bg-white"
              >
                <option value="ASKED">ASKED</option>
                <option value="CLOSED">CLOSED</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-gray-600 mb-1.5 uppercase tracking-wide">
              Remark / Question <span className="text-red-500">*</span>
            </label>
            <textarea
              value={form.remark}
              onChange={(e) => setForm((f) => ({ ...f, remark: e.target.value }))}
              className="w-full border rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-teal-400 resize-none"
              rows={5}
              placeholder="Describe the request for information in detail…"
              required
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-gray-600 mb-1.5 uppercase tracking-wide">
              Attachment <span className="text-gray-400 font-normal normal-case">(Optional)</span>
            </label>
            <div
              className="border-2 border-dashed rounded-lg p-4 text-center bg-gray-50 hover:bg-gray-100 transition cursor-pointer"
              onClick={() => document.getElementById("rfi-file-input").click()}
            >
              <Paperclip className="w-6 h-6 mx-auto text-gray-400" />
              <p className="text-sm text-gray-600 mt-1">
                {attachmentFile ? attachmentFile.name : "Click to attach a file"}
              </p>
              {attachmentFile && <p className="text-xs text-gray-400 mt-0.5">{(attachmentFile.size / 1024).toFixed(1)} KB</p>}
              <input
                id="rfi-file-input"
                type="file"
                className="hidden"
                onChange={(e) => setAttachmentFile(e.target.files?.[0] || null)}
              />
            </div>
            {attachmentFile && (
              <button type="button" onClick={() => setAttachmentFile(null)} className="mt-1 text-xs text-red-500 hover:underline">
                Remove file
              </button>
            )}
          </div>
        </div>

        <div className="px-6 py-4 bg-gray-50 border-t flex gap-3">
          <button
            type="submit"
            disabled={submitting}
            className="bg-teal-700 text-white px-6 py-2 rounded-lg text-sm hover:bg-teal-800 transition font-medium disabled:opacity-50"
          >
            {submitting ? "Submitting…" : "Submit RFI"}
          </button>
          <button
            type="button"
            onClick={() => { setView("rfi-list"); setError(""); }}
            className="bg-white border text-gray-700 px-6 py-2 rounded-lg text-sm hover:bg-gray-100 transition"
          >
            Cancel
          </button>
        </div>
      </form>
      <p className="text-xs text-gray-400 mt-3 text-center">The client PM will be notified via email upon submission.</p>
    </div>
  );
}

function RFIAttachments({ attachments }) {
  if (!attachments || !Array.isArray(attachments) || attachments.length === 0) {
    return <span className="text-gray-300 text-xs">—</span>;
  }
  return (
    <div className="space-y-1">
      {attachments.map((a, i) => {
        const name = a?.name || `File ${i + 1}`;
        const path = a?.path || (typeof a === "string" ? a : null);
        if (!path) return <span key={i} className="text-gray-400 text-xs">{name}</span>;
        return (
          <a
            key={i}
            href={`/api/download-link?path=${encodeURIComponent(path)}`}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center gap-1 text-blue-600 hover:text-blue-800 hover:underline text-xs"
          >
            <FileText className="w-3.5 h-3.5 shrink-0" /> {name}
          </a>
        );
      })}
    </div>
  );
}
