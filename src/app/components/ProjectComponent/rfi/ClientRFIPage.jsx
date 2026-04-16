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

export default function ClientRFIPage() {
  const { data: session } = useSession();

  // View: "projects" | "rfi-list" | "respond"
  const [view, setView] = useState("projects");
  const [projects, setProjects] = useState([]);
  const [selectedProject, setSelectedProject] = useState(null);
  const [rfis, setRfis] = useState([]);
  const [selectedRfi, setSelectedRfi] = useState(null);
  const [loadingProjects, setLoadingProjects] = useState(true);
  const [loadingRfis, setLoadingRfis] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [successMsg, setSuccessMsg] = useState("");
  const [user, setUser] = useState(null);

  // Respond form
  const [answer, setAnswer] = useState("");
  const [responseFile, setResponseFile] = useState(null);

  // Load projects assigned to current client PM
  useEffect(() => {
    const load = async () => {
      try {
        setLoadingProjects(true);
        
        // Get current user info
        const userRes = await fetch("/api/users/me");
        const userData = userRes.ok ? await userRes.json() : null;
        setUser(userData);
        
        // Get all projects
        const res = await fetch("/api/projects");
        let data = res.ok ? await res.json() : [];
        
        // Filter projects assigned to this client PM
        if (userData && userData.id) {
          const uid = Number(userData.id);
          data = (Array.isArray(data) ? data : []).filter(p => {
            // Support numeric or string stored clientPm
            const pm = p?.clientPm ?? p?.clientPM ?? p?.clientpm ?? p?.client_pm;
            return pm != null && Number(pm) === uid;
          });
        }
        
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
    setView("rfi-list");
    loadRfis(project.id);
  };

  const handleOpenRespond = (rfi) => {
    setSelectedRfi(rfi);
    setAnswer("");
    setResponseFile(null);
    setError("");
    setView("respond");
  };

  const handleSubmitResponse = async (e) => {
    e.preventDefault();
    if (!answer.trim()) {
      setError("Answer is required.");
      return;
    }
    setError("");
    setSubmitting(true);

    try {
      let responseAttachments = [];

      // Upload response file if provided
      if (responseFile) {
        const urlRes = await fetch("/api/upload-url", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            filename: responseFile.name,
            contentType: responseFile.type || "application/octet-stream",
            projectId: selectedProject.id,
          }),
        });

        if (urlRes.ok) {
          const { uploadUrl, destinationPath } = await urlRes.json();
          await fetch(uploadUrl, {
            method: "PUT",
            headers: { "Content-Type": responseFile.type || "application/octet-stream" },
            body: responseFile,
          });
          responseAttachments = [{ name: responseFile.name, path: destinationPath, type: "response" }];
        }
      }

      const res = await fetch(`/api/rfi/${selectedRfi.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          answer: answer.trim(),
          responseAttachments,
          status: "RESPONDED",
        }),
      });

      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error || "Failed to submit response");
      }

      setSuccessMsg("Response submitted! The team has been notified.");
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
          <p className="text-sm text-gray-500 mt-1">Select a project to view RFIs and respond</p>
        </div>
        {loadingProjects ? (
          <div className="flex items-center gap-2 text-gray-500 mt-8"><Loader2 className="animate-spin w-4 h-4" /> Loading projects…</div>
        ) : projects.length === 0 ? (
          <div className="text-center py-16 text-gray-400"><FolderOpen className="w-12 h-12 mx-auto mb-2 text-gray-300" /><p>No projects found.</p></div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {projects.map((p) => (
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
    const askedCount = rfis.filter((r) => r.status === "ASKED").length;
    const respondedCount = rfis.filter((r) => r.status === "RESPONDED").length;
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
        </div>

        <div className="grid grid-cols-3 gap-3 mb-5">
          {[
            { label: "Total RFIs", value: rfis.length, Icon: ClipboardList, iconClass: "text-blue-500", color: "bg-blue-50 border-blue-200" },
            { label: "Pending Response", value: askedCount, Icon: Clock, iconClass: "text-yellow-500", color: "bg-yellow-50 border-yellow-200" },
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
            <p className="font-medium">No RFIs for this project yet.</p>
          </div>
        ) : (
          <div className="border rounded-xl overflow-hidden shadow-sm">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-gray-800 text-white">
                  {["RFI No", "Date", "Remark / Question", "Status", "Your Answer", "Files", "Action"].map((h) => (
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
                      {rfi.answer ? <p className="line-clamp-2">{rfi.answer}</p> : <span className="text-gray-300 italic text-xs">Not yet responded</span>}
                    </td>
                    <td className="px-4 py-3"><RFIAttachments attachments={rfi.attachments} /></td>
                    <td className="px-4 py-3">
                      {rfi.status === "ASKED" ? (
                        <button
                          onClick={() => handleOpenRespond(rfi)}
                          className="bg-teal-600 text-white px-3 py-1.5 rounded-lg text-xs hover:bg-teal-700 font-medium transition"
                        >
                          Respond
                        </button>
                      ) : (
                        <span className="text-xs text-gray-400">—</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    );
  }

  // ── RESPOND FORM ──
  return (
    <div className="p-6 max-w-2xl mx-auto">
      <div className="flex items-center gap-3 mb-6">
        <button onClick={() => { setView("rfi-list"); setError(""); }} className="text-sm text-teal-700 hover:text-teal-900 font-medium">← Back</button>
        <span className="text-gray-300">/</span>
        <div>
          <h2 className="text-xl font-bold text-gray-800">Respond to RFI #{selectedRfi?.rfinumber}</h2>
          <p className="text-xs text-gray-500">{selectedProject?.name}</p>
        </div>
      </div>

      {/* RFI details card */}
      <div className="border rounded-xl p-5 bg-blue-50 border-blue-200 mb-5 space-y-2">
        <h3 className="text-xs font-semibold text-blue-700 uppercase tracking-wide mb-3">RFI Details</h3>
        <div className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
          <div><span className="font-semibold text-gray-600">RFI No:</span> <span className="text-gray-800">{selectedRfi?.rfinumber}</span></div>
          <div><span className="font-semibold text-gray-600">Date:</span> <span className="text-gray-800">{selectedRfi?.date ? new Date(selectedRfi.date).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" }) : "—"}</span></div>
        </div>
        <div className="mt-2">
          <p className="text-xs font-semibold text-gray-600 mb-1">Remark / Question:</p>
          <p className="text-sm text-gray-800 bg-white rounded-lg p-3 border">{selectedRfi?.remark || "—"}</p>
        </div>
        {selectedRfi?.attachments && Array.isArray(selectedRfi.attachments) && selectedRfi.attachments.length > 0 && (
          <div className="mt-2">
            <p className="text-xs font-semibold text-gray-600 mb-1">Attached Files:</p>
            <RFIAttachments attachments={selectedRfi.attachments} />
          </div>
        )}
      </div>

      {error && (
        <div className="mb-4 p-3 bg-red-50 border border-red-300 text-red-700 rounded-lg text-sm flex items-center gap-2"><AlertTriangle className="w-4 h-4 shrink-0" /> {error}</div>
      )}

      <form onSubmit={handleSubmitResponse} className="bg-white border rounded-xl shadow-sm overflow-hidden">
        <div className="bg-gray-50 border-b px-6 py-3">
          <h3 className="font-semibold text-gray-700 text-sm">Your Response</h3>
        </div>
        <div className="p-6 space-y-5">
          <div>
            <label className="block text-xs font-semibold text-gray-600 mb-1.5 uppercase tracking-wide">
              Answer <span className="text-red-500">*</span>
            </label>
            <textarea
              value={answer}
              onChange={(e) => setAnswer(e.target.value)}
              className="w-full border rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-teal-400 resize-none"
              rows={5}
              placeholder="Type your response here…"
              required
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-gray-600 mb-1.5 uppercase tracking-wide">
              Response Attachment <span className="text-gray-400 font-normal normal-case">(Optional)</span>
            </label>
            <div
              className="border-2 border-dashed rounded-lg p-4 text-center bg-gray-50 hover:bg-gray-100 transition cursor-pointer"
              onClick={() => document.getElementById("rfi-response-file").click()}
            >
              <Paperclip className="w-6 h-6 mx-auto text-gray-400" />
              <p className="text-sm text-gray-600 mt-1">{responseFile ? responseFile.name : "Click to attach a response file"}</p>
              {responseFile && <p className="text-xs text-gray-400 mt-0.5">{(responseFile.size / 1024).toFixed(1)} KB</p>}
              <input id="rfi-response-file" type="file" className="hidden" onChange={(e) => setResponseFile(e.target.files?.[0] || null)} />
            </div>
            {responseFile && (
              <button type="button" onClick={() => setResponseFile(null)} className="mt-1 text-xs text-red-500 hover:underline">Remove file</button>
            )}
          </div>
        </div>

        <div className="px-6 py-4 bg-gray-50 border-t flex gap-3">
          <button
            type="submit"
            disabled={submitting}
            className="bg-teal-700 text-white px-6 py-2 rounded-lg text-sm hover:bg-teal-800 transition font-medium disabled:opacity-50"
          >
            {submitting ? "Submitting…" : "Submit Response"}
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
      <p className="text-xs text-gray-400 mt-3 text-center">The project team will be notified via email upon your response.</p>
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
