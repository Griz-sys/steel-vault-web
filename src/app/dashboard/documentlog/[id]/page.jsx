"use client";

import { useEffect, useState, useRef } from "react";
import { useParams, useRouter } from "next/navigation";
import TableComponent from "@/app/components/Table";
import ExcelJS from "exceljs";
import { saveAs } from "file-saver";
import { Loader2 } from "lucide-react";
export default function DocumentLogPage() {
  const { id } = useParams();
  const router = useRouter();
  const [logs, setLogs] = useState([]);
  const [filtered, setFiltered] = useState([]);
  const [downloadProgress, setDownloadProgress] = useState({}); // { [rowId]: percent }
  const [completeLogLoading, setCompleteLogLoading] = useState(false);
  const [completeLogError, setCompleteLogError] = useState(null);
  const [project, setProject] = useState(null);
  const progressTimeouts = useRef({});

  useEffect(() => {
    async function fetchLogs() {
      try {
        const res = await fetch("/api/document-logs");
        const data = await res.json();
        // Filter logs for this project id and keep only main transmittal entries
        const filteredLogs = (Array.isArray(data) ? data : [])
          .filter((log) => String(log.projectId) === String(id))
          .filter((log) => {
            const logType = String(log.logType || '').toUpperCase();
            const pathLower = String(log.storagePath || '').toLowerCase();
            const nameLower = String(log.fileName || '').toLowerCase();

            // Exclude excel and .log files and purely operational logs
            const isExcelOrLogExt = /\.(xlsx?|log)$/.test(pathLower) || /\.(xlsx?|log)$/.test(nameLower);
            const isOperationalLogType = logType === 'EXCEL_PARSE' || logType === 'DRAWING_PUBLISH';
            if (isExcelOrLogExt || isOperationalLogType) return false;

            // Keep main transmittal files, employee uploads, admin uploads, and client uploads
            const isTransmittalType = logType === 'TRANSMITTAL' || logType === 'TRANSMITTAL_ZIP';
            const isTransmittalPath = pathLower.includes('/transmittals/');
            const isEmployeeUpload = logType === 'EMPLOYEE_UPLOAD' || logType === 'NAVIGATE_EXISTING';
            const isAdminUpload = logType === 'ADMIN_UPLOAD';
            const isClientUpload = logType === 'CLIENT_UPLOAD';
            return isTransmittalType || isTransmittalPath || isEmployeeUpload || isAdminUpload || isClientUpload;
          })
          .map((log) => {
            let submittal = log.submittal ?? log.submittalName;
            // Infer submittal from storage path if not set
            if (!submittal && typeof log.storagePath === 'string') {
              // Try patterns: .../packages/{submittal}/... or .../design-drawings/... or .../{folder}/...
              const pkgMatch = log.storagePath.match(/\/packages\/([^\/]+)\//i);
              const designMatch = log.storagePath.match(/\/design-drawings\//i);
              const transmittalMatch = log.storagePath.match(/\/transmittals\//i);
              
              if (pkgMatch && pkgMatch[1]) {
                submittal = pkgMatch[1];
              } else if (designMatch) {
                submittal = 'Design Drawings';
              } else if (transmittalMatch) {
                submittal = 'Transmittals';
              } else {
                // Try to extract folder name from path
                const pathParts = log.storagePath.split('/').filter(p => p);
                if (pathParts.length >= 3) {
                  // Typical: clients/{id}/project-{id}/{folder}/file.pdf
                  const possibleFolder = pathParts[pathParts.length - 2];
                  submittal = possibleFolder || 'General';
                }
              }
            }
            return { 
              ...log, 
              submittal: submittal || 'Uncategorized',
              formattedDate: new Date(log.uploadedAt).toLocaleString(),
              formattedIssueDate: log.issueDate ? new Date(log.issueDate).toLocaleDateString() : null
            };
          })
          // Sort by submittal folder first, then by date
          .sort((a, b) => {
            const folderCompare = (a.submittal || '').localeCompare(b.submittal || '');
            if (folderCompare !== 0) return folderCompare;
            return new Date(b.uploadedAt) - new Date(a.uploadedAt);
          });
        setLogs(filteredLogs);
        setFiltered(filteredLogs);
      } catch (e) {
        setLogs([]);
        setFiltered([]);
      }
    }
    if (id) fetchLogs();
  }, [id]);

  // Fetch project details for the heading
  useEffect(() => {
    async function fetchProject() {
      try {
        const res = await fetch("/api/projects");
        const data = await res.json();
        if (Array.isArray(data)) {
          const proj = data.find((p) => String(p.id) === String(id));
          if (proj) setProject(proj);
        }
      } catch (e) {
        console.error("Failed to fetch project:", e);
      }
    }
    if (id) fetchProject();
  }, [id]);

  const headers = [
    "File Name",
    "Log Type",
    "Submittal/Folder",
    "Issue Date",
    "Uploaded At",
  ];
  const keys = [
    "fileName",
    "logType",
    "submittal",
    "formattedIssueDate",
    "formattedDate",
  ];

  // Download handler: fetch signed URL and trigger download
  // Download with progress bar using XHR
  const handleDownload = async (row) => {
    if (!row.storagePath) return;
    setDownloadProgress((prev) => ({ ...prev, [row.id]: 0 }));
    try {
      const res = await fetch(`/api/gcs-signed-url?path=${encodeURIComponent(row.storagePath)}`);
      const data = await res.json();
      if (data.url) {
        const xhr = new XMLHttpRequest();
        xhr.open('GET', data.url, true);
        xhr.responseType = 'blob';
        xhr.onprogress = (event) => {
          if (event.lengthComputable) {
            setDownloadProgress((prev) => ({ ...prev, [row.id]: Math.round((event.loaded / event.total) * 100) }));
          }
        };
        xhr.onload = () => {
          if (xhr.status === 200) {
            const url = window.URL.createObjectURL(xhr.response);
            const a = document.createElement('a');
            a.href = url;
            a.download = row.fileName || 'file';
            document.body.appendChild(a);
            a.click();
            setTimeout(() => window.URL.revokeObjectURL(url), 1000);
            document.body.removeChild(a);
          } else {
            alert('Download failed.');
          }
          setDownloadProgress((prev) => ({ ...prev, [row.id]: undefined }));
        };
        xhr.onerror = () => {
          alert('Download failed.');
          setDownloadProgress((prev) => ({ ...prev, [row.id]: undefined }));
        };
        xhr.send();
      } else {
        alert('Failed to get download link.');
        setDownloadProgress((prev) => ({ ...prev, [row.id]: undefined }));
      }
    } catch (e) {
      alert('Download failed.');
      setDownloadProgress((prev) => ({ ...prev, [row.id]: undefined }));
    }
  };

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

  // Helper: normalize category into section header labels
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

  // Helper: format Date/ISO string as DD-MMM-YY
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

  // Download Complete Log directly
  const handleDownloadCompleteLog = async () => {
    if (!id) {
      setCompleteLogError("No project ID provided");
      return;
    }

    setCompleteLogLoading(true);
    setCompleteLogError(null);

    try {
      // Fetch project details
      const resProj = await fetch("/api/projects", { cache: "no-store" });
      if (!resProj.ok) throw new Error("Failed to fetch projects");
      const projects = await resProj.json();
      const project = projects.find((p) => String(p.id) === String(id));
      if (!project) throw new Error("Project not found");

      // Fetch ALL drawings for this project
      const qpAll = new URLSearchParams({
        projectId: String(id),
        all: "1",
      });

      const resAll = await fetch(
        `/api/project-drawings?${qpAll.toString()}`,
        {
          cache: "no-store",
        }
      );

      if (!resAll.ok) throw new Error("Failed to fetch drawings");
      const rowsAll = (await resAll.json()) || [];

      if (!Array.isArray(rowsAll) || rowsAll.length === 0) {
        setCompleteLogError("No drawings found for this project");
        setCompleteLogLoading(false);
        return;
      }

      // Deduplicate by ProjectDrawing.id
      const seenKeys = new Set();
      const deduped = [];
      rowsAll.forEach((row) => {
        const key =
          row.id != null ? `id:${row.id}` : `k:${row.drgNo}::${row.revision}`;
        if (!seenKeys.has(key)) {
          seenKeys.add(key);
          deduped.push(row);
        }
      });

      // Build Excel workbook
      const wb = new ExcelJS.Workbook();
      const ws = wb.addWorksheet("Drawing Complete Log");

      // Top header block from Project
      const projectTitle =
        project?.name || project?.description || project?.projectNo || "";
      const fabricatorName =
        project?.jobName || project?.client?.name || project?.clientName || "";
      const fabricatorJobNo =
        project?.projectNo || project?.ClientprojectNo || project?.clientProjectNo || "";
      const fabricatorCoordinator =
        project?.clientPM?.name || project?.clientPm?.name || "";
      const solTeamLeader =
        project?.solTL?.name || project?.teamLeader || project?.teamLead || "";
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

      // Blank row
      ws.addRow([]);

      // Columns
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

      // Group by category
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
      categoryBuckets.forEach((_, cat) => {
        if (!categoryOrder.includes(cat)) categoryOrder.push(cat);
      });

      let snCounter = 1;

      categoryOrder.forEach((catHeader) => {
        const bucket = categoryBuckets.get(catHeader) || [];
        if (!bucket.length) return;

        const section = ws.addRow([catHeader]);
        section.font = { bold: true };
        section.alignment = { vertical: "middle", horizontal: "center" };
        ws.mergeCells(`A${section.number}:N${section.number}`);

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
            row.serial_no != null && row.serial_no !== 0
              ? row.serial_no
              : snCounter++;
          const remark = row.remark || row.status || "";
          const remarkUp = remark.toUpperCase();
          let description = row.description || row.title || row.item || row.desc || "";
          const descUp = description.toUpperCase();
          const isVoid =
            row.void === true ||
            remarkUp.includes("[VOID]") ||
            remarkUp === "VOID" ||
            descUp.includes("[VOID]");
          const isHold =
            row.hold === true ||
            remarkUp.includes("[HOLD]") ||
            remarkUp === "HOLD" ||
            descUp.includes("[HOLD]");
          if (isVoid && !descUp.includes("[VOID]"))
            description = `${description} [VOID]`.trim();
          else if (isHold && !descUp.includes("[HOLD]"))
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

          const added = ws.addRow([
            sn, description, drawingNo, assyQty, rev, finish,
            dateApproval, dateFabField, remark, mod, det, chk, sheetSize, revRemark,
          ]);

          added.alignment = { vertical: "middle", horizontal: "left", wrapText: true };
          added.eachCell((cell, colNumber) => {
            if (colNumber <= 14) {
              cell.border = {
                top: { style: "thin" },
                left: { style: "thin" },
                bottom: { style: "thin" },
                right: { style: "thin" },
              };
              if (isVoid || isHold) {
                cell.font = { color: { argb: "FFFF0000" } };
              }
            }
          });
        });
      });

      // Generate and download
      const buffer = await wb.xlsx.writeBuffer();
      const blob = new Blob([buffer], {
        type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      });

      const dateStr = new Date().toISOString().slice(0, 10).replace(/-/g, "");
      const projectNameSafe = (project?.name || project?.projectNo || "Project")
        .replace(/[<>:"/\\|?*\u0000-\u001F]/g, "")
        .trim()
        .replace(/\s+/g, " ");

      const fileName = `${dateStr}_${projectNameSafe}_Complete_Log.xlsx`;
      saveAs(blob, fileName);

      setCompleteLogLoading(false);
    } catch (err) {
      setCompleteLogError(err.message || "Failed to generate Complete Log");
      console.error(err);
      setCompleteLogLoading(false);
    }
  };

  return (
    <div className="p-6">
      <div className="flex items-center justify-between mb-6">
        <h2 className="text-xl font-bold">
          {project 
            ? `${project.solProjectNo} - ${project.name} (${project.clientProjectNo || project.ClientprojectNo || 'N/A'})`
            : `Document Log for Project ${id}`
          }
        </h2>
        <button
          onClick={handleDownloadCompleteLog}
          disabled={completeLogLoading}
          className="bg-[#176993] hover:bg-[#145a80] text-white px-4 py-2 rounded text-sm font-semibold flex items-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {completeLogLoading ? (
            <>
              <Loader2 className="animate-spin w-4 h-4" />
              Generating...
            </>
          ) : (
            <>
            
              Download Complete Log
            </>
          )}
        </button>
      </div>

      {completeLogError && (
        <div className="mb-4 p-4 bg-red-100 border border-red-400 text-red-700 rounded text-sm">
          {completeLogError}
        </div>
      )}

      <TableComponent
        headers={headers}
        keys={keys}
        data={filtered}
        customColumns={[
          {
            header: 'Size (KB)',
            render: (row) => {
              if (row.size === null || row.size === undefined) return '-';
              const num = Number(row.size);
              if (!Number.isFinite(num) || num <= 0) return '-';
              const kb = num / 1024;
              return kb.toLocaleString(undefined, { maximumFractionDigits: 1 });
            },
          },
          {
            header: 'Download',
            render: (row) => {
              // Check if this is a downloadable file or just an operational log
              const isDownloadable = row.storagePath && 
                !row.storagePath.startsWith('processed/') && 
                !row.storagePath.startsWith('operations/') &&
                row.logType !== 'EXCEL_PARSE' &&
                row.logType !== 'DRAWING_PUBLISH';
              
              return isDownloadable ? (
                <div style={{ minWidth: 120 }}>
                  <button
                    onClick={() => handleDownload(row)}
                    className="text-blue-600 underline mr-2"
                    disabled={downloadProgress[row.id] !== undefined && downloadProgress[row.id] < 100}
                  >
                    {downloadProgress[row.id] !== undefined && downloadProgress[row.id] < 100 ? 'Downloading...' : 'Download'}
                  </button>
                  {downloadProgress[row.id] !== undefined && downloadProgress[row.id] < 100 && (
                    <div style={{ width: 100, display: 'inline-block', verticalAlign: 'middle' }}>
                      <div style={{ background: '#e5e7eb', borderRadius: 4, height: 8, width: '100%' }}>
                        <div style={{ background: '#176993', height: 8, borderRadius: 4, width: `${downloadProgress[row.id]}%`, transition: 'width 0.2s' }} />
                      </div>
                      <div style={{ fontSize: 10, color: '#176993', textAlign: 'right' }}>{downloadProgress[row.id]}%</div>
                    </div>
                  )}
                </div>
              ) : (
                <span className="text-gray-500 italic">
                  {row.logType === 'EXCEL_PARSE' ? 'Excel Parse Log' : 
                   row.logType === 'DRAWING_PUBLISH' ? 'Publish Operation' : 
                   'Not Available'}
                </span>
              );
            },
          },
        ]}
      />

    </div>
  );
}
