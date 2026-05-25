"use client";

import React, { useEffect, useState } from "react";
import ExcelJS from "exceljs";
import { saveAs } from "file-saver";
import { useSearchParams } from "next/navigation";

// Exact copy from TransmittalForm
const mmToInches = (val) => {
  if (!val) return '';
  const s = String(val).trim().toUpperCase();
  const convertDim = (mm) => {
    const n = Number(mm);
    if (isNaN(n)) return null;
    if (n >= 870 && n <= 930) return '36"';
    if (n >= 570 && n <= 680) return '24"';
    if (n >= 420 && n <= 480) return '18"';
    if (n >= 390 && n <= 450) return '17"';
    if (n >= 240 && n <= 300) return '11"';
    if (n >= 180 && n <= 240) return '8.5"';
    return null;
  };
  const match = s.match(/^(\d+)\s*[X×]\s*(\d+)$/);
  if (match) {
    const w = convertDim(match[1]);
    const h = convertDim(match[2]);
    if (w && h) return `${w}x${h}`;
    if (w || h) return `${w || match[1]}x${h || match[2]}`;
  }
  const single = convertDim(s);
  if (single) return single;
  return s;
};

const CompleteLog = () => {
  const searchParams = useSearchParams();
  const projectId = searchParams.get("projectId");

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [projectData, setProjectData] = useState(null);

  useEffect(() => {
    const fetchProjectData = async () => {
      if (!projectId) {
        setError("No project ID provided");
        return;
      }
      try {
        const res = await fetch("/api/projects", { cache: "no-store" });
        if (!res.ok) throw new Error("Failed to fetch projects");
        const projects = await res.json();
        const project = projects.find((p) => String(p.id) === String(projectId));
        if (!project) throw new Error("Project not found");
        setProjectData(project);
      } catch (err) {
        setError(err.message || "Failed to load project data");
        console.error(err);
      }
    };
    fetchProjectData();
  }, [projectId]);

  // Exact copy from TransmittalForm.createCompleteLogBlob
  const normalizeCategoryHeader = (rawCat) => {
    const c = (rawCat || "").toString().trim();
    if (!c) return "OTHER";
    const up = c.toUpperCase();
    if (up === "G") return "ANCHOR BOLT & ERECTION DRAWINGS";
    if (up === "M" || up === "A") return "SHOP DRAWINGS";
    if (up === "W") return "PART DRAWINGS";
    if (up.startsWith("SHOP") || up.startsWith("FABRICATION") || up === "S")
      return "SHOP DRAWINGS";
    if (
      up.startsWith("ERECTION") ||
      up.includes("ANCHOR BOLT") ||
      up.includes("ERECTION DRAWING") ||
      up === "E" ||
      up === "GA" ||
      up.includes("GENERAL ARRANGEMENT")
    )
      return "ANCHOR BOLT & ERECTION DRAWINGS";
    if (up.includes("PART") || up.includes("COMPONENT") || up === "P")
      return "PART DRAWINGS";
    return "OTHER";
  };

  // Exact copy from TransmittalForm.createCompleteLogBlob
  const formatDateDdmmyy = (value) => {
    if (!value) return "";
    let d = null;
    if (value instanceof Date) {
      d = value;
    } else if (typeof value === "string") {
      const parsed = new Date(value);
      if (!isNaN(parsed)) d = parsed;
    }
    if (!d) return "";
    const dd = String(d.getDate()).padStart(2, "0");
    const months = ["JAN","FEB","MAR","APR","MAY","JUN","JUL","AUG","SEP","OCT","NOV","DEC"];
    const mmm = months[d.getMonth()] || "";
    const yy = String(d.getFullYear()).slice(-2);
    return `${dd}-${mmm}-${yy}`;
  };

  const handleDownloadCompleteLog = async () => {
    if (!projectId) {
      setError("No project ID provided");
      return;
    }

    setLoading(true);
    setError(null);

    try {
      // Fetch ALL drawings for this project (all revisions)
      const qpAll = new URLSearchParams({ projectId: String(projectId), all: "1" });

      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 60000);

      let rowsAll = [];
      try {
        const resAll = await fetch(`/api/project-drawings?${qpAll.toString()}`, {
          cache: "no-store",
          signal: controller.signal,
        });
        clearTimeout(timeoutId);
        if (resAll.ok) {
          const text = await resAll.text();
          if (text) rowsAll = JSON.parse(text) || [];
        } else {
          throw new Error(`Failed to fetch drawings (${resAll.status})`);
        }
      } catch (fetchErr) {
        clearTimeout(timeoutId);
        if (fetchErr.name === "AbortError") throw new Error("Timeout fetching drawings (>60s)");
        throw fetchErr;
      }

      if (!Array.isArray(rowsAll) || rowsAll.length === 0) {
        setError("No drawings found for this project");
        setLoading(false);
        return;
      }

      // Deduplicate by drgNo::revision::category (exact match from TransmittalForm)
      const seenKeys = new Set();
      const deduped = [];
      rowsAll.forEach((row) => {
        const dr = (row.drgNo || row.drawingNo || "").toString().trim();
        const rev = (row.revision || row.rev || "").toString().trim();
        const cat = (row.category || "").toString().trim();
        const key = `${dr}::${rev}::${cat}`;
        if (!seenKeys.has(key)) {
          seenKeys.add(key);
          deduped.push(row);
        }
      });

      // Fetch project for header (already in state, use projectData)
      const project = projectData;

      const wb = new ExcelJS.Workbook();
      const ws = wb.addWorksheet("Drawing Complete Log");

      // Top header block (exact match from TransmittalForm.createCompleteLogBlob)
      const projectTitle = project?.name || project?.description || project?.projectNo || "";
      const fabricatorName = project?.jobName || project?.client?.name || project?.clientName || "";
      const fabricatorJobNo = project?.projectNo || project?.ClientprojectNo || project?.clientProjectNo || "";
      const fabricatorCoordinator = project?.clientPM?.name || project?.clientPm?.name || "";
      const solTeamLeader = project?.solTL?.name || project?.teamLeader || project?.teamLead || "";
      const solJobNo = project?.solProjectNo || project?.solJobNo || "";

      const headerLines = [
        projectTitle || "",
        `FABRICATOR NAME : ${fabricatorName || ""}`,
        `FABRICATOR JOB NO : ${fabricatorJobNo || ""}`,
        `FABRICATOR CO-ORDINATOR : ${fabricatorCoordinator || ""}`,
        `SOL TEAM Leader : ${solTeamLeader || ""}`,
        `SOL JOB NO : ${solJobNo || ""}`,
      ];

      headerLines.forEach((text) => {
        const row = ws.addRow([text]);
        row.font = { bold: true };
        row.alignment = { vertical: "middle", horizontal: "center" };
        ws.mergeCells(`A${row.number}:N${row.number}`);
      });

      // Blank row between header block and table
      ws.addRow([]);

      // Columns (exact match from TransmittalForm.createCompleteLogBlob)
      ws.columns = [
        { key: "sn", width: 4 },
        { key: "description", width: 22 },
        { key: "drawingNo", width: 14 },
        { key: "assyQty", width: 7 },
        { key: "rev", width: 4 },
        { key: "finish", width: 8 },
        { key: "dateSentForApproval", width: 12 },
        { key: "dateSentForFabField", width: 12 },
        { key: "remark", width: 14 },
        { key: "mod", width: 5 },
        { key: "det", width: 5 },
        { key: "chk", width: 5 },
        { key: "sheetSize", width: 7 },
        { key: "revRemark", width: 11 },
      ];
      ws.pageSetup = {
        paperSize: 9,
        orientation: "portrait",
        fitToPage: true,
        fitToWidth: 1,
        fitToHeight: 0,
        margins: { left: 0.4, right: 0.4, top: 0.6, bottom: 0.6, header: 0.3, footer: 0.3 },
      };

      const headerRow = ws.addRow([
        "S.N",
        "Description",
        "Drawing No",
        "ASS'Y Qty",
        "Rev",
        "Finish",
        "Date Sent for Approval",
        "Date Sent for Fab/Field",
        "Remark",
        "MOD",
        "DET",
        "CHK",
        "Sheet Size",
        "Rev Remark",
      ]);
      headerRow.font = { bold: true };
      headerRow.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
      // Cell-level borders on header (exact match from TransmittalForm)
      headerRow.eachCell((cell, colNumber) => {
        if (colNumber <= 14) {
          cell.border = {
            top: { style: "thin" },
            left: { style: "thin" },
            bottom: { style: "thin" },
            right: { style: "thin" },
          };
        }
      });

      // Group by category then sort in desired order (exact match from TransmittalForm)
      const categoryBuckets = new Map();
      deduped.forEach((row) => {
        const header = normalizeCategoryHeader(row.category);
        if (!categoryBuckets.has(header)) categoryBuckets.set(header, []);
        categoryBuckets.get(header).push(row);
      });

      const desiredOrder = ["ANCHOR BOLT & ERECTION DRAWINGS", "SHOP DRAWINGS", "PART DRAWINGS", "OTHER"];
      const categoryOrder = [];
      desiredOrder.forEach((cat) => {
        if (categoryBuckets.has(cat)) categoryOrder.push(cat);
      });

      let snCounter = 1;

      categoryOrder.forEach((catHeader) => {
        const bucket = categoryBuckets.get(catHeader) || [];
        if (!bucket.length) return;

        // Section header row (exact match from TransmittalForm)
        const section = ws.addRow([catHeader]);
        section.font = { bold: true };
        section.alignment = { vertical: "middle", horizontal: "center" };
        ws.mergeCells(`A${section.number}:N${section.number}`);

        // Sort within category: by drgNo ASC, then revision ASC
        bucket.sort((a, b) => {
          const aDr = (a.drgNo || a.drawingNo || "").toString();
          const bDr = (b.drgNo || b.drawingNo || "").toString();
          const drCmp = aDr.localeCompare(bDr, undefined, { numeric: true });
          if (drCmp !== 0) return drCmp;
          const aRev = (a.revision || a.rev || "").toString();
          const bRev = (b.revision || b.rev || "").toString();
          return aRev.localeCompare(bRev, undefined, { numeric: true });
        });

        bucket.forEach((row) => {
          const sn =
            row.serial_no != null && row.serial_no !== 0 ? row.serial_no : snCounter++;
          const remark = row.remark || row.status || "";
          const remarkUp = remark.toUpperCase();
          let description = row.description || row.title || row.item || row.desc || "";
          if (remarkUp.includes("[VOID]") && !description.toUpperCase().includes("[VOID]"))
            description = `${description} [VOID]`.trim();
          else if (remarkUp.includes("[HOLD]") && !description.toUpperCase().includes("[HOLD]"))
            description = `${description} [HOLD]`.trim();
          const drawingNo = row.drgNo || row.drawingNo || "";
          const assyQty = typeof row.assy_qty === "number" ? row.assy_qty : "";
          const rev = row.revision || row.rev || "";
          const finish = row.finish && row.finish.trim() ? row.finish.trim() : "";
          const dateApproval = formatDateDdmmyy(row.date_sent_for_approval);
          const dateFabField = formatDateDdmmyy(row.date_sent_for_fab_field);
          const mod = row.mod || row.modBy || row.modeler || "";
          const det = row.det || row.detailer || "";
          const chk = row.chk || row.checker || "";
          const sheetSize = mmToInches(row.sheet_size || row.sheetName || row.sheetSize || "") || "";
          const revRemark = row.rev_remark || row.revRemarks || "";

          const cellValues = [
            sn, description, drawingNo, assyQty, rev, finish,
            dateApproval, dateFabField, remark, mod, det, chk, sheetSize, revRemark,
          ];

          const added = ws.addRow(cellValues);
          added.alignment = { vertical: "middle", horizontal: "left", wrapText: true };

          // Cell-level borders on data rows (exact match from TransmittalForm)
          added.eachCell((cell, colNumber) => {
            if (colNumber <= 14) {
              cell.border = {
                top: { style: "thin" },
                left: { style: "thin" },
                bottom: { style: "thin" },
                right: { style: "thin" },
              };
            }
          });
        });
      });

      const buffer = await wb.xlsx.writeBuffer();
      const blob = new Blob([buffer], {
        type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      });

      const dateStr = new Date().toISOString().slice(0, 10).replace(/-/g, "");
      const projectNameSafe = (project?.name || project?.projectNo || "Project")
        .replace(/[<>:"/\\|?* -]/g, "")
        .trim()
        .replace(/\s+/g, " ");

      saveAs(blob, `${dateStr}_${projectNameSafe}_Complete_Log.xlsx`);
      setLoading(false);
    } catch (err) {
      setError(err.message || "Failed to generate Complete Log");
      console.error(err);
      setLoading(false);
    }
  };

  return (
    <div className="p-6">
      <div className="flex items-center justify-between mb-6">
        <h2 className="text-2xl font-bold">
          {projectData?.name || projectData?.projectNo || "Project Complete Log"}
        </h2>
        <button
          onClick={handleDownloadCompleteLog}
          disabled={loading || !projectId}
          className="bg-teal-800 hover:bg-teal-900 text-white px-6 py-2 rounded text-sm font-semibold disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-2"
        >
          {loading ? (
            <>
              <span className="animate-spin">⏳</span>
              Generating...
            </>
          ) : (
            <>
              <span>📥</span>
              Download Complete Log
            </>
          )}
        </button>
      </div>

      {error && (
        <div className="mb-4 p-4 bg-red-100 border border-red-400 text-red-700 rounded">
          {error}
        </div>
      )}

      {projectData && (
        <div className="grid grid-cols-2 md:grid-cols-3 gap-4 bg-gray-50 p-4 rounded mb-6 text-sm">
          <div>
            <span className="text-gray-600 font-semibold">Project Name:</span>
            <p className="text-gray-800">{projectData.name || "-"}</p>
          </div>
          <div>
            <span className="text-gray-600 font-semibold">Project No:</span>
            <p className="text-gray-800">{projectData.projectNo || "-"}</p>
          </div>
          <div>
            <span className="text-gray-600 font-semibold">SOL Project No:</span>
            <p className="text-gray-800">{projectData.solProjectNo || "-"}</p>
          </div>
          <div>
            <span className="text-gray-600 font-semibold">Fabricator:</span>
            <p className="text-gray-800">
              {projectData.client?.name || projectData.clientName || "-"}
            </p>
          </div>
          <div>
            <span className="text-gray-600 font-semibold">Team Leader:</span>
            <p className="text-gray-800">
              {projectData.solTL?.name || projectData.teamLeader || "-"}
            </p>
          </div>
          <div>
            <span className="text-gray-600 font-semibold">Client PM:</span>
            <p className="text-gray-800">
              {projectData.clientPM?.name || projectData.clientPm?.name || "-"}
            </p>
          </div>
        </div>
      )}

      <div className="p-4 bg-blue-50 border border-blue-200 rounded text-sm text-blue-700">
        <p className="font-semibold mb-2">ℹ️ What is Complete Log?</p>
        <p>
          The Complete Log contains every single revision of all drawings for
          this project. It includes the entire history grouped by drawing type
          (Anchor Bolt & Erection Drawings, Shop Drawings, Part Drawings), with
          all revisions sorted chronologically.
        </p>
      </div>
    </div>
  );
};

export default CompleteLog;
