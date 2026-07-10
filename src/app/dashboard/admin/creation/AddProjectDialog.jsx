"use client";

import React, { useEffect, useState } from "react";
import { PlusCircle } from "lucide-react";

// AddProjectDialog (frontend-only, JS)
// Notes:
// - All backend logic is replaced with TODO placeholders
// - Uses plain HTML inputs + Tailwind to avoid hard dependency on shadcn paths
// - You can replace inputs/buttons with shadcn/ui components by swapping elements

export function AddProjectDialog({
  onProjectAdded,
  initialData = null,
  trigger = null,
  isEdit = false,
  open,
  onOpenChange,
  hideTrigger = false,
}) {
  const [localOpen, setLocalOpen] = useState(false);
  const dialogOpen = typeof open === "boolean" ? open : localOpen;
  const setDialogOpen = (v) => {
    if (typeof onOpenChange === "function") onOpenChange(v);
    else setLocalOpen(v);
  };

  const [loading, setLoading] = useState(false);

  // Date states
  const [startDateState, setStartDateState] = useState(null);
  const [endDateState, setEndDateState] = useState(null);
  const [expectedCompletion, setExpectedCompletion] = useState(null);
  const [estimationDate, setEstimationDate] = useState(null);

  // Local date formatter to avoid external dependency
  const formatDate = (d) => {
    if (!d) return "";
    try {
      return new Date(d).toISOString().slice(0, 10);
    } catch (e) {
      return "";
    }
  };

  // Lists
  const [clients, setClients] = useState([]);
  const [employees, setEmployees] = useState([]);
  const [clientPMs, setClientPMs] = useState([]);

  // formData
  const [formData, setFormData] = useState({
    projectNo: "",
    solProjectNo: "",
    name: "",
    description: "",
    clientId: "",
    solTLId: "",
    clientPmIds: [],
    status: "",
    priority: "",
    progress: "",
    branch: "",
    startDate: "",
    endDate: "",
    expectedCompletion: "",
    estimationDate: "",
    totalDays: "",
    totalProjectHours: "",
    actualProjectHours: "",
    totalSheetQty: "",
    weightTonnage: "",
    projectComplexity: "",
    projectType: "",
    projectSubType: "",
  });

  // Reset form on open for Add New; populate for Edit
  const initialBlank = {
    projectNo: "",
    solProjectNo: "",
    name: "",
    description: "",
    clientId: "",
    solTLId: "",
    clientPmIds: [],
    status: "",
    priority: "",
    progress: "",
    branch: "",
    startDate: "",
    endDate: "",
    expectedCompletion: "",
    estimationDate: "",
    totalDays: "",
    totalProjectHours: "",
    actualProjectHours: "",
    totalSheetQty: "",
    weightTonnage: "",
    projectComplexity: "",
    projectType: "",
    projectSubType: "",
  };

  useEffect(() => {
    if (!dialogOpen) return;
    if (isEdit && initialData) {
      const mapped = {
        projectNo: initialData.projectNo ?? "",
        solProjectNo: initialData.solProjectNo ?? "",
        name: initialData.name ?? "",
        description: initialData.description ?? "",
        clientId: initialData.clientId ?? (initialData.client ? initialData.client.id : ""),
        solTLId: initialData.solTLId ?? (initialData.solTL ? initialData.solTL.id : ""),
        clientPmIds: Array.isArray(initialData.clientPMs) && initialData.clientPMs.length
          ? initialData.clientPMs.map((pm) => pm.id)
          : (initialData.clientPm ? [initialData.clientPm] : (initialData.clientPM ? [initialData.clientPM.id] : [])),
        status: initialData.status ?? "",
        priority: initialData.priority ?? "",
        progress: initialData.progress ?? "",
        branch: initialData.branch ?? "",
        totalDays: initialData.totalDays ?? "",
        totalProjectHours: initialData.totalProjectHours ?? "",
        actualProjectHours: initialData.actualProjectHours ?? "",
        totalSheetQty: initialData.totalSheetQty ?? "",
        weightTonnage: initialData.weightTonnage ?? "",
        projectComplexity: initialData.projectComplexity ?? "",
        projectType: initialData.projectType ?? "",
        projectSubType: initialData.projectSubType ?? "",
        startDate: initialData.startDate ? formatDate(initialData.startDate) : "",
        endDate: initialData.endDate ? formatDate(initialData.endDate) : "",
        expectedCompletion: initialData.expectedCompletion ? formatDate(initialData.expectedCompletion) : "",
        estimationDate: initialData.estimationDate ? formatDate(initialData.estimationDate) : "",
      };
      setFormData(mapped);
      setStartDateState(initialData.startDate ? new Date(initialData.startDate) : null);
      setEndDateState(initialData.endDate ? new Date(initialData.endDate) : null);
      setExpectedCompletion(initialData.expectedCompletion ? new Date(initialData.expectedCompletion) : null);
      setEstimationDate(initialData.estimationDate ? new Date(initialData.estimationDate) : null);
    } else {
      setFormData({ ...initialBlank });
      setStartDateState(null);
      setEndDateState(null);
      setExpectedCompletion(null);
      setEstimationDate(null);
    }
  }, [dialogOpen, isEdit, initialData]);

  // Load real lists from server
  useEffect(() => {
    if (!dialogOpen) return;
    let mounted = true;
    const load = async () => {
      setLoading(true);
      try {
        const [cRes, eRes, pmRes] = await Promise.all([
          fetch('/api/clients'),
          fetch('/api/users?userType=employee'),
          fetch('/api/users?userType=client'),
        ]);
        const [cJson, eJson, pmJson] = await Promise.all([cRes.ok ? cRes.json() : [], eRes.ok ? eRes.json() : [], pmRes.ok ? pmRes.json() : []]);
        if (!mounted) return;
        setClients(Array.isArray(cJson) ? cJson.map((x) => ({ id: x.id, name: x.name })) : []);
        setEmployees(Array.isArray(eJson) ? eJson.map((x) => ({ id: x.id, name: x.name })) : []);
        // keep clientId so we can filter PMs by client
        setClientPMs(Array.isArray(pmJson) ? pmJson.map((x) => ({ id: x.id, name: x.name, clientId: x.clientId })) : []);
      } catch (err) {
        console.warn('Failed to load lists for project dialog', err);
        setClients([]);
        setEmployees([]);
        setClientPMs([]);
      } finally {
        if (mounted) setLoading(false);
      }
    };
    load();
    return () => { mounted = false; };
  }, [dialogOpen]);

  function handleChange(e) {
    const { name, value } = e.target;
    setFormData((d) => {
      const next = { ...d, [name]: value };
      // when client changes, clear any previously selected Client PMs
      if (name === "clientId") {
        next.clientPmIds = [];
      }
      return next;
    });
  }

  function toggleClientPm(id) {
    setFormData((d) => {
      const has = d.clientPmIds.includes(id);
      return {
        ...d,
        clientPmIds: has
          ? d.clientPmIds.filter((x) => x !== id)
          : [...d.clientPmIds, id],
      };
    });
  }

  function handleDateChange(key, v) {
    setFormData((d) => ({ ...d, [key]: v ? formatDate(v) : "" }));
    if (key === "startDate") setStartDateState(v);
    if (key === "endDate") setEndDateState(v);
    if (key === "expectedCompletion") setExpectedCompletion(v);
    if (key === "estimationDate") setEstimationDate(v);
  }

  // Ensure values passed to DOM inputs are safe (strings), avoid passing objects
  const safe = (key) => {
    const v = formData[key];
    if (v === undefined || v === null) return "";
    if (typeof v === "object") return "";
    return v;
  };

  function handleSubmit(e) {
    e.preventDefault();
    // Build a clean payload: remove empty strings, coerce numbers and dates
    const payload = {};
    for (const k of Object.keys(formData)) {
      const v = formData[k];
      if (v === undefined || v === null) continue;
      if (typeof v === 'string' && v.trim() === '') continue;
      payload[k] = v;
    }
    // Coerce numeric fields
    if (payload.progress !== undefined) payload.progress = Number(payload.progress);
    if (payload.totalDays !== undefined) payload.totalDays = Number(payload.totalDays);
    // Coerce IDs
    if (payload.clientId !== undefined) payload.clientId = Number(payload.clientId);
    if (payload.solTLId !== undefined) payload.solTLId = Number(payload.solTLId);
    // clientPmIds is already an array of numbers (see toggleClientPm); always
    // send it explicitly so edits can clear the assignment down to zero PMs.
    payload.clientPmIds = Array.isArray(formData.clientPmIds)
      ? formData.clientPmIds.map((id) => Number(id))
      : [];
    // Dates already stored as yyyy-mm-dd strings; convert to ISO if present
    for (const dkey of ['startDate','endDate','expectedCompletion','estimationDate']) {
      if (payload[dkey]) {
        const dt = new Date(payload[dkey]);
        if (!Number.isNaN(dt.getTime())) payload[dkey] = dt.toISOString();
        else delete payload[dkey];
      }
    }
    onProjectAdded && onProjectAdded(payload);
    setDialogOpen(false);
  }

  function title() {
    return isEdit ? "Edit Project" : "Add New Project";
  }

  const selectedClientId = formData.clientId ? Number(formData.clientId) : null;
  const filteredClientPMs = selectedClientId
    ? clientPMs.filter((pm) => pm.clientId != null && Number(pm.clientId) === selectedClientId)
    : clientPMs;

  return (
    <div>
      {!hideTrigger && (
        <div>
          {trigger ? (
            <div onClick={() => setDialogOpen(true)}>{trigger}</div>
          ) : (
            <button
              onClick={() => setDialogOpen(true)}
              className="inline-flex items-center gap-2 px-3 py-1.5 rounded bg-blue-600 text-white text-sm"
            >
              <PlusCircle className="w-4 h-4" /> New Project
            </button>
          )}
        </div>
      )}

      {dialogOpen && (
        <div className="fixed inset-0 z-50 flex items-start justify-center p-4 sm:items-center">
          <div className="fixed inset-0 bg-black/40" onClick={() => setDialogOpen(false)} />

          <div className="relative w-full max-w-4xl bg-white rounded-lg shadow-lg overflow-auto max-h-[90vh] z-10">
            <form onSubmit={handleSubmit} className="p-6 space-y-4">
              <div className="flex items-start justify-between">
                <div>
                  <h3 className="text-lg font-semibold">{title()}</h3>
                  <p className="text-sm text-gray-500">Create or update project details.</p>
                </div>
                <div>
                  <button type="button" onClick={() => setDialogOpen(false)} className="text-sm text-gray-500">Close</button>
                </div>
              </div>

              {/* Top Section */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-gray-600 mb-1">
                    Client Project No <span className="text-red-600">*</span>
                  </label>
                  <input name="projectNo" value={safe('projectNo')} onChange={handleChange} required className="w-full px-3 py-2 border rounded" />
                </div>
                <div>
                  <label className="block text-xs text-gray-600 mb-1">SOL Project No *</label>
                  <input name="solProjectNo" value={safe('solProjectNo')} onChange={handleChange} required className="w-full px-3 py-2 border rounded" />
                </div>
              </div>

              {/* Project Name */}
              <div>
                <label className="block text-xs text-gray-600 mb-1">Project Name *</label>
                <input name="name" value={safe('name')} onChange={handleChange} required className="w-full px-3 py-2 border rounded" />
              </div>

              {/* Client & Location */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-gray-600 mb-1">Client</label>
                  <select name="clientId" value={safe('clientId')} onChange={handleChange} className="w-full px-3 py-2 border rounded">
                    <option value="">Select client</option>
                    {clients.map((c) => (
                      <option key={c.id} value={c.id}>{c.name}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs text-gray-600 mb-1">Location</label>
                  <select name="branch" value={safe('branch')} onChange={handleChange} className="w-full px-3 py-2 border rounded">
                    <option value="">Select location</option>
                    <option value="Noida">Noida</option>
                    <option value="Mysore">Mysore</option>
                    <option value="Kannur">Kannur</option>
                    <option value="Dehradun">Dehradun</option>
                  </select>
                </div>
              </div>

              {/* Team Lead & Client PM */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-gray-600 mb-1">Team Lead</label>
                  <div className="border rounded">
                    <select name="solTLId" value={safe('solTLId')} onChange={handleChange} className="w-full px-3 py-2">
                      <option value="">Select team lead</option>
                      {employees.map((e) => (
                        <option key={e.id} value={e.id}>{e.name}</option>
                      ))}
                    </select>
                  </div>
                </div>
                <div>
                  <label className="block text-xs text-gray-600 mb-1">
                    Client PM {formData.clientPmIds.length ? `(${formData.clientPmIds.length} selected)` : ""}
                  </label>
                  <div className="border rounded max-h-32 overflow-auto p-2 space-y-1">
                    {!filteredClientPMs.length && (
                      <p className="text-xs text-gray-400">
                        {selectedClientId ? "No Client PMs found for this client" : "Select a client first"}
                      </p>
                    )}
                    {filteredClientPMs.map((p) => (
                      <label key={p.id} className="flex items-center gap-2 text-sm cursor-pointer">
                        <input
                          type="checkbox"
                          checked={formData.clientPmIds.includes(Number(p.id))}
                          onChange={() => toggleClientPm(Number(p.id))}
                        />
                        {p.name}
                      </label>
                    ))}
                  </div>
                  <p className="text-xs text-gray-400 mt-1">
                    Selected PMs can all see this project and will all receive submittal emails.
                  </p>
                </div>
              </div>

              {/* Dates Section */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs text-gray-600 mb-1">Start Date</label>
                  {/* TODO: replace with Popover + Calendar from shadcn */}
                  <input
                    type="date"
                    value={safe('startDate')}
                    onChange={(e) => handleDateChange("startDate", e.target.value ? new Date(e.target.value) : null)}
                    className="w-full px-3 py-2 border rounded"
                  />
                </div>
                <div>
                  <label className="block text-xs text-gray-600 mb-1">End Date</label>
                  <input
                    type="date"
                    value={safe('endDate')}
                    onChange={(e) => handleDateChange("endDate", e.target.value ? new Date(e.target.value) : null)}
                    className="w-full px-3 py-2 border rounded"
                  />
                </div>
                <div>
                  <label className="block text-xs text-gray-600 mb-1">Expected Completion</label>
                  <input
                    type="date"
                    value={safe('expectedCompletion')}
                    onChange={(e) => handleDateChange("expectedCompletion", e.target.value ? new Date(e.target.value) : null)}
                    className="w-full px-3 py-2 border rounded"
                  />
                </div>
              </div>

              {/* Progress & Status*/}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs text-gray-600 mb-1">Progress (%)</label>
                  <input name="progress" type="number" value={safe('progress')} onChange={handleChange} className="w-full px-3 py-2 border rounded" />
                </div>
                <div>
                  <label className="block text-xs text-gray-600 mb-1">Status</label>
                  <select name="status" value={safe('status')} onChange={handleChange} className="w-full px-3 py-2 border rounded">
                    <option value="">Select status</option>
                    <option value="active">Active</option>
                    <option value="on-hold">On Hold</option>
                    <option value="completed">Completed</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs text-gray-600 mb-1">Priority</label>
                  <select name="priority" value={safe('priority')} onChange={handleChange} className="w-full px-3 py-2 border rounded">
                    <option value="">Select priority</option>
                    <option value="low">Low</option>
                    <option value="medium">Medium</option>
                    <option value="high">High</option>
                  </select>
                </div>
              </div>

              {/* Type / Sub type */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-gray-600 mb-1">Project Type</label>
                  <input name="projectType" value={safe('projectType')} onChange={handleChange} className="w-full px-3 py-2 border rounded" />
                </div>
                <div>
                  <label className="block text-xs text-gray-600 mb-1">Project Sub Type</label>
                  <input name="projectSubType" value={safe('projectSubType')} onChange={handleChange} className="w-full px-3 py-2 border rounded" />
                </div>
              </div>

              {/* Weight & Sheets */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-gray-600 mb-1">Weight (Tonnage)</label>
                  <input name="weightTonnage" value={safe('weightTonnage')} onChange={handleChange} className="w-full px-3 py-2 border rounded" />
                </div>
                <div>
                  <label className="block text-xs text-gray-600 mb-1">Total Sheet Qty</label>
                  <input name="totalSheetQty" value={safe('totalSheetQty')} onChange={handleChange} className="w-full px-3 py-2 border rounded" />
                </div>
              </div>

              {/* Project Hours & Total Days */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs text-gray-600 mb-1">Total Project Hours</label>
                  <input name="totalProjectHours" value={safe('totalProjectHours')} onChange={handleChange} className="w-full px-3 py-2 border rounded" />
                </div>
                <div>
                  <label className="block text-xs text-gray-600 mb-1">Actual Project Hours</label>
                  <input name="actualProjectHours" value={safe('actualProjectHours')} onChange={handleChange} className="w-full px-3 py-2 border rounded" />
                </div>
                <div>
                  <label className="block text-xs text-gray-600 mb-1">Total Days</label>
                  <input name="totalDays" value={safe('totalDays')} onChange={handleChange} className="w-full px-3 py-2 border rounded" />
                </div>
              </div>

              {/* Estimation Date */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-gray-600 mb-1">Estimation Date</label>
                  <input
                    type="date"
                    value={safe('estimationDate')}
                    onChange={(e) => handleDateChange("estimationDate", e.target.value ? new Date(e.target.value) : null)}
                    className="w-full px-3 py-2 border rounded"
                  />
                </div>
              </div>

              {/* Description */}
              <div>
                <label className="block text-xs text-gray-600 mb-1">Description</label>
                <textarea name="description" value={safe('description')} onChange={handleChange} className="w-full px-3 py-2 border rounded h-28"></textarea>
              </div>

              {/* Footer Buttons */}
              <div className="flex items-center justify-end gap-3">
                <button type="button" onClick={() => setDialogOpen(false)} className="px-3 py-1.5 rounded bg-gray-100">Cancel</button>
                <button type="submit" className="px-3 py-1.5 rounded bg-blue-600 text-white">{isEdit ? "Save" : "Add Project"}</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
