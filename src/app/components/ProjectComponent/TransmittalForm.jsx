"use client";

import React, { useRef, useState, useCallback, useEffect } from "react";
import * as XLSX from "xlsx";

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
import ExcelJS from "exceljs";
import JSZip from "jszip";
import { saveAs } from "file-saver";
import { uploadToGCSBackgroundJob } from "@/lib/uploadToGCS";
import { buildZipFromStructure } from "@/lib/clientZipStructure";
import { getClientPmNames, getClientPmEmails } from "@/lib/clientPmUtils";
import useDrawingStore from "../../../../src/stores/useDrawingStore";
import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";
import { useRouter } from "@/lib/navigation";
import { Loader2, Upload, Zap, CheckCircle2, RefreshCw, XCircle, Clock } from "lucide-react";

const TransmittalForm = () => {
  // Zustand store
  const {
    selectedDrawings,
    approvedDrawings,
    drawings: storeDrawings,
    approvedExtras,
    approvedModels,
    projectName,
    projectNo,
    selectedClientId,
    selectedProjectId,
    selectedPackage,
    selectedPackageId,
    selectedPackageName,
    sequenceNo,
    transmittalName,
    submittalName,
    completeName,
    zipName,
    generateLogName,
    clearLogName,
    setZipName,
    resetStore,
  } = useDrawingStore();

  const storeZipName = zipName;

  const router = useRouter();

  // Closing the publish result modal after a successful publish should clear
  // the in-progress submittal state entirely and send the user back to the
  // Publish Drawing page, so the next submittal starts from a clean slate.
  const handleClosePublishModal = () => {
    const wasSuccess = publishResult?.success;
    setShowPublishModal(false);
    if (wasSuccess) {
      resetStore();
      router.push("/dashboard/project/project/publish_drawings");
    }
  };

  // Modal state for viewing attachments
  const [showModal, setShowModal] = useState(false);
  const [modalFiles, setModalFiles] = useState([]);
  const [modalDrawingNo, setModalDrawingNo] = useState("");
  // Publish confirmation / print
  const [isPublishing, setIsPublishing] = useState(false);
  const [publishResult, setPublishResult] = useState(null);
  const [showPublishModal, setShowPublishModal] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [uploadPhase, setUploadPhase] = useState(null); // null | 'processing' | 'uploading'
  const [completeLogEnabled, setCompleteLogEnabled] = useState(false);
  const [uploadJobs, setUploadJobs] = useState([]); // Track multiple upload jobs
  const [currentFileIndex, setCurrentFileIndex] = useState(0);
  const [totalFiles, setTotalFiles] = useState(0);
  // Email fields - Auto-filled TO (TL + Client PM), optional CC
  const [autoToEmails, setAutoToEmails] = useState(""); // Auto-fetched TL and Client PM emails
  const [ccEmails, setCcEmails] = useState(""); // Additional CC recipients
  const [clientPmOptions, setClientPmOptions] = useState([]); // All Client PMs for the current client
  const [showCcPmDropdown, setShowCcPmDropdown] = useState(false);
  const [useCustomSubject, setUseCustomSubject] = useState(false);
  const [emailSubject, setEmailSubject] = useState("");
  const [emailBody, setEmailBody] = useState("");
  const [solTlEmail, setSolTlEmail] = useState("");
  const [sendEmail, setSendEmail] = useState(true);
  const [transmittalRemark, setTransmittalRemark] = useState("");

  // Fixed layout grid for jsPDF Letter of Transmittal (A4 portrait)
  const LEFT_X = 40;
  const LABEL_X = 40;
  const VALUE_X = 130;
  const RIGHT_LABEL_X = 330;
  const RIGHT_VALUE_X = 470;
  const LINE_GAP = 14;

  // Date logic from HybridPublishDrawings
  // Helper: format date as mm-dd-yyyy
  const formatToMmDdYyyy = (date = new Date()) => {
    const mm = String(date.getMonth() + 1).padStart(2, '0');
    const dd = String(date.getDate()).padStart(2, '0');
    const yyyy = date.getFullYear();
    return `${mm}-${dd}-${yyyy}`;
  };
  const normalizeToMmDdYyyy = (value) => {
    if (!value) return "";
    if (value instanceof Date && !Number.isNaN(value.getTime())) {
      return formatToMmDdYyyy(value);
    }

    const raw = String(value).trim();
    if (!raw) return "";

    const ymd = raw.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
    if (ymd) {
      const [, yyyy, mm, dd] = ymd;
      return `${mm.padStart(2, "0")}-${dd.padStart(2, "0")}-${yyyy}`;
    }

    const dmyOrMdy = raw.match(/^(\d{1,2})-(\d{1,2})-(\d{4})$/);
    if (dmyOrMdy) {
      const first = Number(dmyOrMdy[1]);
      const second = Number(dmyOrMdy[2]);
      const yyyy = dmyOrMdy[3];

      // If clearly DD-MM-YYYY (e.g., 27-02-2026), swap to MM-DD-YYYY.
      if (first > 12 && second <= 12) {
        return `${String(second).padStart(2, "0")}-${String(first).padStart(2, "0")}-${yyyy}`;
      }

      // Otherwise keep as MM-DD-YYYY.
      return `${String(first).padStart(2, "0")}-${String(second).padStart(2, "0")}-${yyyy}`;
    }

    const parsed = new Date(raw);
    if (!Number.isNaN(parsed.getTime())) return formatToMmDdYyyy(parsed);
    return raw;
  };
  const today = formatToMmDdYyyy();

  // --- Filename helpers (DDMMYY_ProjectName_Suffix) ---
  const getDateStr = () => {
    const d = new Date();
    const dd = String(d.getDate()).padStart(2, "0");
    const mm = String(d.getMonth() + 1).padStart(2, "0");
    const yy = String(d.getFullYear()).slice(-2);
    return `${dd}${mm}${yy}`;
  };
  const sanitizeProjectForFile = (name) =>
    String(name || "")
      // remove characters illegal on Windows/macOS file names but keep spaces
      .replace(/[<>:"/\\|?*\u0000-\u001F]/g, "")
      .trim()
      .replace(/\s+/g, " ");
  const makeLogBase = (suffix) => {
    const dateStr = getDateStr();
    const proj = sanitizeProjectForFile(projectName || projectNo || "Project");
    return `${dateStr}_${proj}_${suffix}`;
  };

  // --- Auto-fill Header Info from selected project ---
  useEffect(() => {
    let cancelled = false;

    const setIfEmpty = (ref, val) => {
      if (!ref?.current) return;
      // don't override if user already typed
      if (ref.current.value && String(ref.current.value).trim().length > 0)
        return;
      if (val == null) return;
      try {
        ref.current.value = String(val);
      } catch {}
    };

    const resolveAndFill = async () => {
      try {
        const res = await fetch("/api/projects", { cache: "no-store" });
        if (!res.ok) return;
        const list = await res.json();
        if (!Array.isArray(list)) return;

        // Try to match by id, projectNo, name
        const match = list.find((p) => {
          const idMatch =
            projectNo &&
            !isNaN(Number(projectNo)) &&
            Number(p.id) === Number(projectNo);
          const noMatch =
            projectNo && String(p.projectNo) === String(projectNo);
          const nameMatch =
            projectName &&
            (String(p.name) === String(projectName) ||
              String(p.projectName) === String(projectName));
          return idMatch || noMatch || nameMatch;
        });
        if (!match || cancelled) return;

        // Map common fields safely. These keys are guessed based on typical schema and earlier API includes.
        // 1) FABRICATOR JOB NO. -> Client Project Number (Project.projectNo, not SOL's projectNo)
        const clientProjNo =
          match?.projectNo ||
          match?.ClientprojectNo ||
          match?.clientProjectNo ||
          match?.client_project_no ||
          match?.clientProjNo ||
          match?.client_proj_no ||
          match?.client?.clientJobNo ||
          match?.fabricatorJobNo ||
          match?.jobNo ||
          match?.projectJobNo ||
          "";
        setIfEmpty(jobNoRef, clientProjNo);
        // 2) FABRICATOR CO-ORDINATOR -> prefer Project.clientPMs (joined names)
        const pmName =
          getClientPmNames(match) ||
          match.coordinator ||
          match.fabricatorCoordinator ||
          match.client?.coordinator ||
          match?.client?.contactPerson ||
          "";
        setIfEmpty(coordinatorRef, pmName);
        // 3) SOL PROJECT NO -> use solProjectNo
        setIfEmpty(
          solJobNoRef,
          match.solProjectNo || ""
        );
        // 4) FABRICATOR NAME -> Prefer Client.name; fallback to embedded project.client
        setIfEmpty(
          fabricatorNameRef,
          match.client?.name || match.fabricatorName || match.clientName || ""
        );
        // 5) SOL Team Leader
        setIfEmpty(
          teamLeaderRef,
          match.solTL?.name || match.teamLeader || match.teamLead || ""
        );
        // Last 4 fields (Transmittal Name, Submittal Name, Zip Name, Complete Name) are intentionally left manual.
      } catch (e) {
        console.warn(
          "Failed to prefill project header fields",
          e?.message || e
        );
      }
    };

    resolveAndFill();

    return () => {
      cancelled = true;
    };
  }, [projectNo, projectName]);

  // When client changes, fetch Client table to fill Fabricator Name = Client.name and Job No = Client.clientJobNo (if present)
  useEffect(() => {
    let cancelled = false;
    const loadClientName = async () => {
      if (selectedClientId == null) return;
      try {
        const res = await fetch("/api/clients", { cache: "no-store" });
        if (!res.ok) return;
        const list = await res.json();
        if (!Array.isArray(list)) return;
        const cid = Number(selectedClientId);
        const match = list.find((c) => Number(c.id) === cid);
        if (cancelled) return;
        // Always set if empty to avoid overwriting manual edits
        if (
          match?.name &&
          fabricatorNameRef?.current &&
          (!fabricatorNameRef.current.value ||
            fabricatorNameRef.current.value.trim().length === 0)
        ) {
          try {
            fabricatorNameRef.current.value = String(match.name);
          } catch {}
        }
        if (
          match?.clientJobNo &&
          jobNoRef?.current &&
          (!jobNoRef.current.value ||
            jobNoRef.current.value.trim().length === 0)
        ) {
          try {
            jobNoRef.current.value = String(match.clientJobNo);
          } catch {}
        }
      } catch {}
    };
    loadClientName();
    return () => {
      cancelled = true;
    };
  }, [selectedClientId]);

  // Auto-fetch TL and Client PM email addresses for mandatory TO field
  useEffect(() => {
    let cancelled = false;
    const fetchProjectEmails = async () => {
      if (!selectedProjectId) return;
      try {
        const res = await fetch("/api/projects", { cache: "no-store" });
        if (!res.ok) return;
        const list = await res.json();
        if (!Array.isArray(list)) return;
        const pid = Number(selectedProjectId);
        const project = list.find((p) => Number(p.id) === pid);
        if (cancelled || !project) return;

        const emails = [];
        // Add TL email
        if (project.solTL?.email) {
          emails.push(project.solTL.email);
        }
        // Add every assigned Client PM's email (project can have multiple)
        emails.push(...getClientPmEmails(project));

        // Persist TL email separately for PDF header (dynamic, never hardcoded)
        setSolTlEmail(project.solTL?.email || "");

        // Also populate coordinator/ATTN from clientPM name(s) if ref is empty
        if (coordinatorRef.current && !coordinatorRef.current.value) {
          coordinatorRef.current.value = getClientPmNames(project);
        }

        if (emails.length > 0) {
          setAutoToEmails(emails.join("; "));
        }
      } catch (e) {
        console.warn("Failed to fetch project emails for TO field", e?.message || e);
      }
    };
    fetchProjectEmails();
    return () => {
      cancelled = true;
    };
  }, [selectedProjectId]);

  // Fetch all Client PMs belonging to the current project's client, so the
  // user can pick additional ones (beyond the auto-filled one) to CC.
  useEffect(() => {
    let cancelled = false;
    const fetchClientPms = async () => {
      if (!selectedClientId) {
        setClientPmOptions([]);
        return;
      }
      try {
        const res = await fetch(
          `/api/users?userType=client&clientId=${encodeURIComponent(selectedClientId)}`,
          { cache: "no-store" }
        );
        if (!res.ok) return;
        const list = await res.json();
        if (cancelled || !Array.isArray(list)) return;
        setClientPmOptions(list.filter((u) => u?.email));
      } catch (e) {
        console.warn("Failed to fetch client PMs for CC dropdown", e?.message || e);
      }
    };
    fetchClientPms();
    return () => {
      cancelled = true;
    };
  }, [selectedClientId]);

  // Toggle a Client PM's email in/out of the CC field, keeping the checkbox
  // state derived directly from ccEmails so manual edits stay in sync.
  const isCcPmSelected = (email) => {
    const list = String(ccEmails || "")
      .split(";")
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);
    return list.includes(String(email || "").trim().toLowerCase());
  };

  // Client PMs already covered by the auto-filled TO field shouldn't clutter
  // the CC dropdown as an option.
  const isAlreadyInTo = (email) => {
    const list = String(autoToEmails || "")
      .split(";")
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);
    return list.includes(String(email || "").trim().toLowerCase());
  };

  const toggleCcPm = (email) => {
    if (!email) return;
    const list = String(ccEmails || "")
      .split(";")
      .map((s) => s.trim())
      .filter(Boolean);
    const idx = list.findIndex(
      (e) => e.toLowerCase() === email.trim().toLowerCase()
    );
    if (idx >= 0) {
      list.splice(idx, 1);
    } else {
      list.push(email.trim());
    }
    setCcEmails(list.join("; "));
  };

  // Let the user drop the TL or Client PM out of the mandatory TO field
  // (e.g. if they don't want to notify one of them for this submittal).
  const removeToEmail = (email) => {
    const list = String(autoToEmails || "")
      .split(";")
      .map((s) => s.trim())
      .filter(Boolean)
      .filter((e) => e.toLowerCase() !== String(email || "").trim().toLowerCase());
    setAutoToEmails(list.join("; "));
  };

  // Map approvedDrawings to the table format you need, with date logic
  const tableDrawings = selectedDrawings.map((d, i) => {
    const rev = d.rev || "";
    const isNumericRev = /^\d+$/.test(rev);
    const isAlphaRev = /^[a-zA-Z]+$/.test(rev);

    return {
      id: i + 1,
      desc: d.itemName || d.item || "-",
      drawingNo: d.drawingNo || d.drgNo || "-",
      rev: rev,
      dateSentForApproval: isAlphaRev
        ? today
        : normalizeToMmDdYyyy(d.approvalDate || d.dateSentForApproval || ""),
      dateReceivedBFA: normalizeToMmDdYyyy(d.bfaDate || ""),
      dateSentForFab: isNumericRev
        ? today
        : normalizeToMmDdYyyy(d.fabDate || d.dateSentForFab || ""),
      remark: (() => {
        const base = d.remark || d.status || "";
        if (d.void && !base.toUpperCase().includes("[VOID]")) return [base, "[VOID]"].filter(Boolean).join(" ");
        if (d.hold && !base.toUpperCase().includes("[HOLD]")) return [base, "[HOLD]"].filter(Boolean).join(" ");
        return base;
      })(),
      void: d.void || false,
      hold: d.hold || false,
      detailer: d.detailer || "AHE",
      checker: d.checker || "SOH",
      sheetSize: mmToInches(d.sheetSize || d.sheet_size) || "11\"x17\"",
      itemQty: typeof d.assy_qty === "number" ? d.assy_qty : "-", // Show number or "-" if empty
      finish: d.finish && d.finish.trim() ? d.finish : "-", // Show finish or "-" if empty
      revRemark: d.rev_remark || d.revRemark || d.revRemarks || "", // Rev remark from Excel column
      attachedPdfs: d.attachedPdfs || [],
      category: typeof d.category === 'string' ? d.category.trim() : (d.category || ""), // For ZIP folder - properly trim Excel category
    };
  });
  


  // Helper: classify a revision into transmittal categories
  //  - "0"        -> NEW ITEM FOR FAB (numeric new for fabrication)
  //  - "A"        -> NEW ITEM FOR APPROVAL (letter new for approval)
  //  - "1", "2", "3", ... -> REVISED ITEM FOR FAB (numeric revised for fabrication)
  //  - "B", "C", "D", ... -> REVISED ITEM FOR APPROVAL (letter revised for approval)
  const classifyRevisionForTransmittal = (revRaw) => {
    const rev = String(revRaw ?? "").trim().toUpperCase();
    if (!rev) return null;

    // New items
    if (rev === "0") return "newFab"; // New item for FAB
    if (rev === "A") return "newApproval"; // New item for approval

    // Revised items
    if (/^\d+$/.test(rev)) return "revFab"; // 1,2,3,... revised for FAB
    if (/^[B-Z]$/.test(rev)) return "revApproval"; // B,C,D,... revised for approval

    return null;
  };

  // Build a flat list of files (Uploaded + Extra) for ZIP routing
  const buildSubmissionFiles = () => {
    const files = [];

    const mapCategoryCodeToItemCategory = (cat) => {
      const raw = (cat || "").toString().trim();
      if (!raw) return "";
      const up = raw.toUpperCase();
      // New fixed codes from Excel:
      // G -> Anchor Bolt & Erection Drawing
      // M / A -> Shop Drawing
      // W -> Part Drawing
      if (up === "G") return "Anchor Bolt & Erection Drawing";
      if (up === "M" || up === "A") return "Shop Drawing";
      if (up === "W") return "Part Drawing";
      // Legacy text labels from Excel (same logic as normalizeCategory)
      if (up.startsWith("SHOP") || up === "S" || up.startsWith("FABRICATION")) {
        return "Shop Drawing";
      }
      if (
        up.startsWith("ERECTION") ||
        up.includes("ANCHOR BOLT") ||
        up.includes("ERECTION DRAWING") ||
        up === "E" ||
        up === "GA" ||
        up.includes("GENERAL ARRANGEMENT")
      ) {
        return "Anchor Bolt & Erection Drawing";
      }
      if (up.includes("PART") || up.includes("COMPONENT") || up === "P") {
        return "Part Drawing";
      }
      return "";
    };

    // Uploaded drawings (with attachedPdfs)
    (tableDrawings || []).forEach((d) => {
      const itemCategory = mapCategoryCodeToItemCategory(d.category);
      const attachments = Array.isArray(d.attachedPdfs)
        ? d.attachedPdfs
        : [];

      attachments.forEach((entry) => {
        const f = entry?.file || entry;
        if (!(f instanceof File)) return;
        const name = f.name || "";
        const ext = (name.split(".").pop() || "").toLowerCase();
        // Route [VOID] and [HOLD] files to their own special folders
        const nameUpper = name.toUpperCase();
        let resolvedCategory = itemCategory;
        if (nameUpper.includes("[VOID]") || d.void) resolvedCategory = "VOID";
        else if (nameUpper.includes("[HOLD]") || d.hold) resolvedCategory = "HOLD";
        files.push({
          source: "Uploaded",
          file: f,
          name,
          extension: ext,
          itemCategory: resolvedCategory,
        });
      });
    });

    const addExtras = (list) => {
      const arr = Array.isArray(list) ? list : [];
      arr.forEach((entry) => {
        const f = entry?.file || entry;
        if (!(f instanceof File)) return;
        const name = f.name || "";
        const ext = (name.split(".").pop() || "").toLowerCase();
        files.push({
          source: "Extra",
          file: f,
          name,
          extension: ext,
          itemCategory: "",
        });
      });
    };

    addExtras(approvedExtras);
    addExtras(approvedModels);

    return files;
  };

  // Refs for header info
  const jobNoRef = useRef();
  const coordinatorRef = useRef();
  // This ref now holds SOL Project No
  const solJobNoRef = useRef();
  const fabricatorNameRef = useRef();
  const teamLeaderRef = useRef();
  const zipNameRef = useRef();
  const completeNameRef = useRef();

  // Download handler
  // const handleDownload = async () => {
  //   // --- Get header info values from refs ---
  //   const fabricatorJobNo = jobNoRef.current?.value || '';
  //   const fabricatorCoordinator = coordinatorRef.current?.value || '';
  //   const solJobNo = solJobNoRef.current?.value || '';
  //   const fabricatorName = fabricatorNameRef.current?.value || '';
  //   const solTeamLeader = teamLeaderRef.current?.value || '';
  //   const zipName = zipNameRef.current?.value || '';

  //   // --- Calculate COUNT of drawings for "WE ARE SENDING YOU" section ---
  //   let newItemForApprovalQty = 0;
  //   let newItemForFabFieldQty = 0;
  //   let deletedItemQty = 0;
  //   let revisedItemForApprovalQty = 0; // Placeholder for future logic
  //   let revisedItemForFabFieldQty = 0; // Placeholder for future logic

  //   tableDrawings.forEach(d => {
  //     const hasDateSentForApproval = d.dateSentForApproval && d.dateSentForApproval.trim() !== '';
  //     const hasDateSentForFab = d.dateSentForFab && d.dateSentForFab.trim() !== '';

  //     if (d.void) {
  //       deletedItemQty++;
  //     } else if (hasDateSentForApproval) {
  //       newItemForApprovalQty++;
  //     } else if (hasDateSentForFab) {
  //       newItemForFabFieldQty++;
  //     }
  //   });

  //   const totalQty = tableDrawings.length;

  //   // --- PDF EXPORT ---
  //   const doc = new jsPDF('p', 'pt', 'a4');
  //   let y = 40;

  //   // --- Letterhead ---
  //   doc.setFontSize(14);
  //   doc.text('STRUCTURES ONLINE', 40, y);
  //   doc.setFontSize(10);
  //   doc.text('C 56A/27, Sec-62, Noida-201307', 40, y + 15);
  //   doc.text('Tel:+911202403056, www.structuresonline.net', 40, y + 30);
  //   doc.text('E:mail: mahesh_teli@sol-mail.net', 40, y + 45);

  //   // --- Title ---
  //   doc.setFontSize(16);
  //   doc.text('LETTER OF TRANSMITTAL', 350, y + 10);

  //   // --- Header Info Block from Form Inputs ---
  //   y += 80;
  //   const todayDate = new Date();
  //   const formattedDate = `${String(todayDate.getMonth() + 1).padStart(2, '0')}-${String(todayDate.getDate()).padStart(2, '0')}-${todayDate.getFullYear()}`;

  //   doc.setFontSize(10);
  //   doc.setFont('helvetica', 'normal');

  //   // Left column of header

  //   addToZipByExtension(extras);
  //   addToZipByExtension(models);

  //   // Add the PDF to the root of the ZIP
  //   zip.file(`${zipName || 'Transmittal'}.pdf`, pdfBlob);

  //   // Generate and download the ZIP
  //   const content = await zip.generateAsync({ type: "blob" });
  //   alert("Download completed!");
  //   saveAs(content, `${zipName || 'Drawing'}.zip`);
  // };

  // Shared DTO mapper: normalize a ProjectDrawing row from /api/project-drawings
  const mapProjectDrawing = (row) => {
    if (!row) return null;
    const drawingNo = row.drgNo || row.drawingNo || row.drawingnumber || "";
    const revision = row.revision || row.rev || row.rev_mark || "";
    const title = row.title || row.item || row.description || "";
    const sheetName = row.sheet_name || drawingNo || "";
    const sheetQty = typeof row.assy_qty === "number" ? row.assy_qty : ""; // Keep empty if null/undefined
    const drawingType = row.category || row.drawingType || "";
    const status = row.status || "";
    // issuedFor is not a dedicated column; prefer rev_remark, then remark
    const issuedFor = row.rev_remark || row.issuedFor || row.remark || "";
    const submittalNo = row.submittalNo || row.submittal_no || null;
    const transmittalNo = row.transmittalNo || row.transmittal_no || null;
    const remarks = row.remarks || row.remark || "";
    const fileNames = [];

    // 1) Direct columns
    if (row.fileName) fileNames.push(row.fileName);
    if (Array.isArray(row.fileNames)) fileNames.push(...row.fileNames);

    // 2) metadata/meta JSON (old and new jobs store fileNames here)
    let metadata = row.metadata;
    let meta = row.meta;
    try {
      if (typeof metadata === "string") metadata = JSON.parse(metadata);
    } catch {}
    try {
      if (typeof meta === "string") meta = JSON.parse(meta);
    } catch {}
    const pushFrom = (src) => {
      if (!src) return;
      if (Array.isArray(src.fileNames)) {
        src.fileNames.forEach((n) => {
          if (n && !fileNames.includes(n)) fileNames.push(String(n));
        });
      }
      if (src.fileName && !fileNames.includes(src.fileName)) {
        fileNames.push(String(src.fileName));
      }
    };
    pushFrom(metadata);
    pushFrom(meta);

    return {
      raw: row,
      drawingNo,
      revision,
      title,
      sheetName,
      sheetQty,
      drawingType,
      status,
      issuedFor,
      submittalNo,
      transmittalNo,
      issueDate: row.issueDate || row.createdAt || null,
      remarks,
      fileNames,
    };
  };

  // Helper to create Complete Log Excel and return as Blob
  // Rule: Complete Log must contain everything in the Submittal Log
  // PLUS all DB history for the project.
  const createCompleteLogBlob = async (projectIdNum, pkgIdResolved) => {
    let rowsAll = [];
    try {
      if (projectIdNum) {
        const qpAll = new URLSearchParams({
          projectId: String(projectIdNum),
          all: "1",
        });
        
        // Add AbortController with 60 second timeout to prevent hanging
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 60000);
        
        try {
          const resAll = await fetch(`/api/project-drawings?${qpAll.toString()}`, {
            cache: "no-store",
            signal: controller.signal,
          });
          clearTimeout(timeoutId);
          
          if (resAll.ok) {
            const text = await resAll.text();
            if (text) {
              rowsAll = JSON.parse(text) || [];
            }
          } else {
            console.warn(`Failed to fetch drawings for Complete Log: ${resAll.status}`);
          }
        } catch (fetchErr) {
          clearTimeout(timeoutId);
          if (fetchErr.name === 'AbortError') {
            console.error("Timeout fetching drawings for Complete Log (>60s)");
          } else {
            console.error("Failed to fetch drawings for Complete Log", fetchErr?.message || fetchErr);
          }
        }
      }
    } catch (e) {
      console.error("Failed to fetch drawings for Complete Log (all)", e);
    }

    // Also incorporate current on-screen table (parsed Excel) as submittal source
    // so newly uploaded/selected drawings are included even before DB persists them.
    // rowsAll (all=1, project-level) already contains all prior DB history;
    // no need for a separate package-filtered DB fetch here.
    const drawingMetaMap = new Map();
    (storeDrawings || []).forEach((src) => {
      const dr = String(src.drgNo || src.drawingNo || "").trim();
      const rv = String(src.rev || src.revision || "").trim();
      if (!dr) return;
      const key = `${dr}::${rv}`;
      drawingMetaMap.set(key, src);
    });

    const uiRows = (tableDrawings || []).map((d) => {
      const dr = String(d.drawingNo || d.drgNo || "").trim();
      const rv = String(d.rev || "").trim();
      const key = `${dr}::${rv}`;
      const src = drawingMetaMap.get(key) || {};
      const baseDesc = src.description || src.item || d.desc || "";
      let description = baseDesc;
      if (d.void && !baseDesc.toUpperCase().includes("[VOID]")) description = `${baseDesc} [VOID]`.trim();
      else if (d.hold && !baseDesc.toUpperCase().includes("[HOLD]")) description = `${baseDesc} [HOLD]`.trim();
      const base = d.remark || src.remark || src.status || "";
      let remark = base;
      if (d.void && !remark.toUpperCase().includes("[VOID]")) {
        remark = [remark, "[VOID]"].filter(Boolean).join(" ");
      } else if (d.hold && !remark.toUpperCase().includes("[HOLD]")) {
        remark = [remark, "[HOLD]"].filter(Boolean).join(" ");
      }

      return {
        drgNo: dr,
        description: description,
        assy_qty:
          typeof src.assy_qty === "number"
            ? src.assy_qty
            : d.itemQty === "-" ? "" : d.itemQty ?? src.assy_qty ?? "",
        category: d.category,
        revision: rv,
        finish: src.finish || d.finish || "",
        date_sent_for_approval:
          src.date_sent_for_approval || d.dateSentForApproval || null,
        date_sent_for_fab_field:
          src.date_sent_for_fab_field || d.dateSentForFab || null,
        remark: remark,
        mod: src.mod || src.modBy || src.modeler || "",
        det: src.det || src.detailer || d.detailer || "",
        chk: src.chk || src.checker || d.checker || "",
        sheet_size: mmToInches(src.sheet_size || src.sheetSize || d.sheetSize || "") || "",
        rev_remark: src.rev_remark || src.revRemarks || "",
        void: d.void || false,
        hold: d.hold || false,
      };
    });

    // uiRows go first so current-transmittal annotations ([VOID]/[HOLD]) take priority
    // over any matching DB row that hasn't been annotated yet. DB-only rows (not in the
    // current transmittal) are appended after and fill in the history.
    // NOTE: do NOT use the DB id as the key — id-based dedup prevents cross-dedup
    // between DB rows (which have an id) and UI rows (which have no id).
    const combined = [...uiRows, ...(Array.isArray(rowsAll) ? rowsAll : [])];
    const seenKeys = new Set();
    const deduped = [];
    combined.forEach((row) => {
      const dr = (row.drgNo || row.drawingNo || "").toString().trim();
      const rev = (row.revision || row.rev || "").toString().trim();
      const cat = (row.category || "").toString().trim();
      const key = `${dr}::${rev}::${cat}`;
      if (!seenKeys.has(key)) {
        seenKeys.add(key);
        deduped.push(row);
      }
    });

    // Fetch Project for top header block
    let project = null;
    try {
      if (projectIdNum) {
        const resProj = await fetch("/api/projects", { cache: "no-store" });
        if (resProj.ok) {
          const list = await resProj.json();
          if (Array.isArray(list)) {
            const pid = Number(projectIdNum);
            project = list.find((p) => Number(p.id) === pid) || null;
          }
        }
      }
    } catch (e) {
      console.error("Failed to fetch project for Complete Log header", e);
    }

    // Helper: normalize category into section header labels
    const normalizeCategoryHeader = (rawCat) => {
      const c = (rawCat || "").toString().trim();
      if (!c) return "OTHER";
      const up = c.toUpperCase();
      // Codes
      if (up === "G") return "ANCHOR BOLT & ERECTION DRAWINGS";
      if (up === "M" || up === "A") return "SHOP DRAWINGS";
      if (up === "W") return "PART DRAWINGS";
      // Text labels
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
      const months = [
        "JAN",
        "FEB",
        "MAR",
        "APR",
        "MAY",
        "JUN",
        "JUL",
        "AUG",
        "SEP",
        "OCT",
        "NOV",
        "DEC",
      ];
      const mmm = months[d.getMonth()] || "";
      const yy = String(d.getFullYear()).slice(-2);
      return `${dd}-${mmm}-${yy}`;
    };

    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet("Drawing Complete Log");

    // Top header block from Project (before table)
    const projectTitle =
      project?.name || project?.description || project?.projectNo || "";
    const fabricatorName =
      project?.jobName || project?.client?.name || project?.clientName || "";
    const fabricatorJobNo =
      project?.projectNo ||
      project?.ClientprojectNo ||
      project?.clientProjectNo ||
      "";
    const fabricatorCoordinator = getClientPmNames(project);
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

    // Blank row between header block and table
    ws.addRow([]);

    // Columns and header (match Drawing-1 exactly)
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
    // Apply borders only to columns A-N (1-14)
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

    // Group drawings by category header, preserving category order as they appear
    const categoryOrder = [];
    const categoryBuckets = new Map();
    deduped.forEach((row) => {
      const header = normalizeCategoryHeader(row.category);
      if (!categoryBuckets.has(header)) {
        categoryBuckets.set(header, []);
      }
      categoryBuckets.get(header).push(row);
    });

    // Sort categories in desired order
    const desiredOrder = ["ANCHOR BOLT & ERECTION DRAWINGS", "SHOP DRAWINGS", "PART DRAWINGS", "OTHER"];
    desiredOrder.forEach((cat) => {
      if (categoryBuckets.has(cat)) {
        categoryOrder.push(cat);
      }
    });

    let snCounter = 1;

    categoryOrder.forEach((catHeader) => {
      const bucket = categoryBuckets.get(catHeader) || [];
      if (!bucket.length) return;

      // Section header row for this category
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
          row.serial_no != null && row.serial_no !== 0
            ? row.serial_no
            : snCounter++;
        const description =
          row.description ||
          row.title ||
          row.item ||
          row.desc ||
          "";
        const drawingNo = row.drgNo || row.drawingNo || "";
        const assyQty =
          typeof row.assy_qty === "number" ? row.assy_qty : ""; // Keep empty if null/undefined
        const rev = row.revision || row.rev || "";
        const finish = row.finish && row.finish.trim() ? row.finish.trim() : ""; // Empty string if no finish
        const dateApproval = formatDateDdmmyy(row.date_sent_for_approval);
        const dateFabField = formatDateDdmmyy(row.date_sent_for_fab_field);
        const remark = row.remark || row.status || "";
        const mod = row.mod || row.modBy || row.modeler || "";
        const det = row.det || row.detailer || "";
        const chk = row.chk || row.checker || "";
        const sheetSize = mmToInches(row.sheet_size || row.sheetName || row.sheetSize || "") || "";
        const revRemark = row.rev_remark || row.revRemarks || "";

        const cellValues = [
          sn,
          description,
          drawingNo,
          assyQty,
          rev,
          finish,
          dateApproval,
          dateFabField,
          remark,
          mod,
          det,
          chk,
          sheetSize,
          revRemark,
        ];
        
        const added = ws.addRow(cellValues);

        added.alignment = {
          vertical: "middle",
          horizontal: "left",
          wrapText: true,
        };

        const isVoidOrHold =
          row.void || row.hold ||
          (remark).toUpperCase().includes("[VOID]") ||
          (remark).toUpperCase().includes("[HOLD]") ||
          (description).toUpperCase().includes("[VOID]") ||
          (description).toUpperCase().includes("[HOLD]");

        // Apply borders only to columns A-N (1-14)
        added.eachCell((cell, colNumber) => {
          if (colNumber <= 14) {
            cell.border = {
              top: { style: "thin" },
              left: { style: "thin" },
              bottom: { style: "thin" },
              right: { style: "thin" },
            };
            if (isVoidOrHold) {
              cell.font = { color: { argb: "FFFF0000" } };
            }
          }
        });
      });
    });

    const buffer = await wb.xlsx.writeBuffer();
    return new Blob([buffer], {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    });
  };

  // Helper: create Submittal Log Excel and return Blob
  // Format is aligned with the Complete Log table, but
  // uses only the current submittal rows (no full history).
  const createSubmittalLogBlob = async (projectIdNum, pkgIdResolved) => {
    // If we don't have a valid projectId, still return an empty sheet
    if (!projectIdNum) {
      const wb = new ExcelJS.Workbook();
      wb.addWorksheet("Drawing Submittal Log");
      const buffer = await wb.xlsx.writeBuffer();
      return new Blob([buffer], {
        type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      });
    }

    // Submittal log = only the files being submitted in this session.
    // Do NOT fetch from DB — that would pull in prior submissions to the same package.
    const drawingMetaMap = new Map();
    (storeDrawings || []).forEach((src) => {
      const dr = String(src.drgNo || src.drawingNo || "").trim();
      const rv = String(src.rev || src.revision || "").trim();
      if (!dr) return;
      const key = `${dr}::${rv}`;
      drawingMetaMap.set(key, src);
    });

    const uiRows = (tableDrawings || []).map((d) => {
      const dr = String(d.drawingNo || d.drgNo || "").trim();
      const rv = String(d.rev || "").trim();
      const key = `${dr}::${rv}`;
      const src = drawingMetaMap.get(key) || {};
      const baseDesc = src.description || src.item || d.desc || "";
      let description = baseDesc;
      if (d.void && !baseDesc.toUpperCase().includes("[VOID]")) description = `${baseDesc} [VOID]`.trim();
      else if (d.hold && !baseDesc.toUpperCase().includes("[HOLD]")) description = `${baseDesc} [HOLD]`.trim();
      const base = d.remark || src.remark || src.status || "";
      let remark = base;
      if (d.void && !remark.toUpperCase().includes("[VOID]")) {
        remark = [remark, "[VOID]"].filter(Boolean).join(" ");
      } else if (d.hold && !remark.toUpperCase().includes("[HOLD]")) {
        remark = [remark, "[HOLD]"].filter(Boolean).join(" ");
      }

      return {
        drgNo: dr,
        description: description,
        assy_qty:
          typeof src.assy_qty === "number"
            ? src.assy_qty
            : d.itemQty === "-" ? "" : d.itemQty ?? src.assy_qty ?? "",
        category: d.category,
        revision: rv,
        finish: src.finish || d.finish || "",
        date_sent_for_approval:
          src.date_sent_for_approval || d.dateSentForApproval || null,
        date_sent_for_fab_field:
          src.date_sent_for_fab_field || d.dateSentForFab || null,
        remark: remark,
        mod: src.mod || src.modBy || src.modeler || "",
        det: src.det || src.detailer || d.detailer || "",
        chk: src.chk || src.checker || d.checker || "",
        sheet_size: mmToInches(src.sheet_size || src.sheetSize || d.sheetSize || "") || "",
        rev_remark: src.rev_remark || src.revRemarks || "",
        void: d.void || false,
        hold: d.hold || false,
      };
    });

    // Fetch Project for top header block (reuse Complete Log header style)
    let project = null;
    try {
      if (projectIdNum) {
        const resProj = await fetch("/api/projects", { cache: "no-store" });
        if (resProj.ok) {
          const list = await resProj.json();
          if (Array.isArray(list)) {
            const pid = Number(projectIdNum);
            project = list.find((p) => Number(p.id) === pid) || null;
          }
        }
      }
    } catch (e) {
      console.error("Failed to fetch project for Submittal Log header", e);
    }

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
      const months = [
        "JAN",
        "FEB",
        "MAR",
        "APR",
        "MAY",
        "JUN",
        "JUL",
        "AUG",
        "SEP",
        "OCT",
        "NOV",
        "DEC",
      ];
      const mmm = months[d.getMonth()] || "";
      const yy = String(d.getFullYear()).slice(-2);
      return `${dd}-${mmm}-${yy}`;
    };

    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet("Drawing Submittal Log");

    // Top header block from Project (before table) – same layout as Complete Log
    const projectTitle =
      project?.name || project?.description || project?.projectNo || "";
    const fabricatorName =
      project?.jobName || project?.client?.name || project?.clientName || "";
    const fabricatorJobNo =
      project?.projectNo ||
      project?.ClientprojectNo ||
      project?.clientProjectNo ||
      "";
    const fabricatorCoordinator = getClientPmNames(project);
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

    // Blank row between header block and table
    ws.addRow([]);

    // Columns and header: aligned with Complete Log table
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
    // Apply borders only to columns A-N (1-14)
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

    // Helper: normalize category into section header labels (same as Complete Log)
    const normalizeCategoryHeaderForSubmittal = (rawCat) => {
      const c = (rawCat || "").toString().trim();
      if (!c) return "OTHER";
      const up = c.toUpperCase();
      // Codes
      if (up === "G") return "ANCHOR BOLT & ERECTION DRAWINGS";
      if (up === "M" || up === "A") return "SHOP DRAWINGS";
      if (up === "W") return "PART DRAWINGS";
      // Text labels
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

    // Group drawings by category header, preserving category order as they appear
    const categoryOrder = [];
    const categoryBuckets = new Map();
    (uiRows || []).forEach((row) => {
      const header = normalizeCategoryHeaderForSubmittal(row.category);
      if (!categoryBuckets.has(header)) {
        categoryBuckets.set(header, []);
      }
      categoryBuckets.get(header).push(row);
    });

    // Sort categories in desired order
    const desiredOrder = ["ANCHOR BOLT & ERECTION DRAWINGS", "SHOP DRAWINGS", "PART DRAWINGS", "OTHER"];
    desiredOrder.forEach((cat) => {
      if (categoryBuckets.has(cat)) {
        categoryOrder.push(cat);
      }
    });

    let snCounter = 1;

    categoryOrder.forEach((catHeader) => {
      const bucket = categoryBuckets.get(catHeader) || [];
      if (!bucket.length) return;

      // Section header row for this category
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
          row.serial_no != null && row.serial_no !== 0
            ? row.serial_no
            : snCounter++;
        const description =
          row.description ||
          row.title ||
          row.item ||
          row.desc ||
          "";
        const drawingNo = row.drgNo || row.drawingNo || "";
        const assyQty =
          typeof row.assy_qty === "number" ? row.assy_qty : ""; // Keep empty if null/undefined
        const rev = row.revision || row.rev || "";
        const finish = row.finish && row.finish.trim() ? row.finish.trim() : ""; // Empty string if no finish
        const dateApproval = formatDateDdmmyy(row.date_sent_for_approval);
        const dateFabField = formatDateDdmmyy(row.date_sent_for_fab_field);
        const remark = row.remark || row.status || "";
        const mod = row.mod || row.modBy || row.modeler || "";
        const det = row.det || row.detailer || row.detailer_name || "";
        const chk = row.chk || row.checker || "";
        const sheetSize = mmToInches(row.sheet_size || row.sheetName || row.sheetSize || "") || "";
        const revRemark = row.rev_remark || row.revRemarks || "";

        const cellValues = [
          sn,
          description,
          drawingNo,
          assyQty,
          rev,
          finish,
          dateApproval,
          dateFabField,
          remark,
          mod,
          det,
          chk,
          sheetSize,
          revRemark,
        ];

        const added = ws.addRow(cellValues);

        added.alignment = {
          vertical: "middle",
          horizontal: "left",
          wrapText: true,
        };

        const isVoidOrHold =
          row.void || row.hold ||
          (remark).toUpperCase().includes("[VOID]") ||
          (remark).toUpperCase().includes("[HOLD]") ||
          (description).toUpperCase().includes("[VOID]") ||
          (description).toUpperCase().includes("[HOLD]");

        // Apply borders only to columns A-N (1-14)
        added.eachCell((cell, colNumber) => {
          if (colNumber <= 14) {
            cell.border = {
              top: { style: "thin" },
              left: { style: "thin" },
              bottom: { style: "thin" },
              right: { style: "thin" },
            };
            if (isVoidOrHold) {
              cell.font = { color: { argb: "FFFF0000" } };
            }
          }
        });
      });
    });

    const buffer = await wb.xlsx.writeBuffer();
    return new Blob([buffer], {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    });
  };

  // Helper: generate ZIP using client-specific folderStructure JSON + logs
  const generateZipWithDrawings = async (zipBaseName, pdfBlob, projectIdNum, pkgIdResolved) => {
    const zip = new JSZip();
    const safeBase = zipBaseName || makeLogBase("DrawingTransmittalLog");
    const files = buildSubmissionFiles();

    // Load client-specific folderStructure JSON
    let folderStructure = null;
    try {
      if (selectedClientId) {
        const res = await fetch(
          `/api/client-folder-structure?clientId=${selectedClientId}`,
          { cache: "no-store" }
        );
        if (res.ok) {
          const data = await res.json();
          folderStructure = data?.folderStructure || data || null;
        }
      }
    } catch (err) {
      console.error("Failed to load client folderStructure:", err);
    }

    // 1) Route files through JSON-defined structure (folders + nested ZIPs)
    let usedIndices = new Set();
    try {
      const result = await buildZipFromStructure(zip, folderStructure, files);
      if (result && result.usedIndices instanceof Set) {
        usedIndices = result.usedIndices;
      }
    } catch (err) {
      console.error("Error while building ZIP from folderStructure:", err);
    }

    // 2) Any unmatched files -> Other/ at ZIP root (with console warning)
    // Only create the Other folder if there are actually unmatched files
    const unmatchedFiles = [];
    if (files.length) {
      files.forEach((f, idx) => {
        if (!usedIndices.has(idx)) {
          unmatchedFiles.push(f);
        }
      });
    }
    
    // Only create "Other" folder if there are unmatched files
    if (unmatchedFiles.length) {
      const otherFolder = zip.folder("Other");
      unmatchedFiles.forEach((f) => {
        otherFolder.file(f.name, f.file);
      });
      const unmatchedNames = unmatchedFiles.map(f => f.name);
      console.warn(
        "Some files did not match any folderStructure rule. Placed under Other/:",
        unmatchedNames
      );
    }

    // 3) Logs at ZIP root (do not rely on hard-coded folders)
    // Only include each log if its corresponding checkbox is selected
    if (transmittalName) {
      zip.file(`${safeBase}_Transmittal.pdf`, pdfBlob);
    }

    if (submittalName) {
      const submittalBlob = await createSubmittalLogBlob(projectIdNum, pkgIdResolved);
      zip.file(`${safeBase}_Submittal_Log.xlsx`, submittalBlob);
    }

    if (completeName) {
      const completeBlob = await createCompleteLogBlob(projectIdNum, pkgIdResolved);
      zip.file(`${safeBase}_Complete_Log.xlsx`, completeBlob);
    }

    return await zip.generateAsync({ type: "blob" });
  };

  const handleDownload = async () => {
    // --- Get header info values from refs ---
    const fabricatorJobNo = jobNoRef.current?.value || "";
    const fabricatorCoordinator = coordinatorRef.current?.value || "";
    const solProjectNo = solJobNoRef.current?.value || "";
    const fabricatorName = fabricatorNameRef.current?.value || "";
    const solTeamLeader = teamLeaderRef.current?.value || "";
    const zipName = zipNameRef.current?.value || storeZipName || "";

    // --- Calculate revision-based COUNTS for "WE ARE SENDING YOU" section ---
    let newItemForApprovalQty = 0;
    let newItemForFabFieldQty = 0;
    let revisedItemForApprovalQty = 0;
    let revisedItemForFabFieldQty = 0;
    let deletedItemQty = 0;
    let holdItemQty = 0;

    (tableDrawings || []).forEach((d) => {
      if (d.void) { deletedItemQty += 1; return; }
      if (d.hold) { holdItemQty += 1; return; }
      const cls = classifyRevisionForTransmittal(d.rev);
      if (cls === "newApproval") newItemForApprovalQty += 1;
      else if (cls === "newFab") newItemForFabFieldQty += 1;
      else if (cls === "revApproval") revisedItemForApprovalQty += 1;
      else if (cls === "revFab") revisedItemForFabFieldQty += 1;
    });

    const totalQty =
      newItemForApprovalQty +
      newItemForFabFieldQty +
      revisedItemForApprovalQty +
      revisedItemForFabFieldQty +
      deletedItemQty +
      holdItemQty;

    // --- PDF EXPORT: Letter of Transmittal (fixed grid layout) ---
    const doc = new jsPDF("p", "pt", "a4");

    const pageWidth = doc.internal.pageSize.getWidth();
    const marginTop = 40;

    const todayDate = new Date();
    const formattedDate = `${String(
      todayDate.getMonth() + 1
    ).padStart(2, "0")}-${String(todayDate.getDate()).padStart(2, "0")}-${todayDate.getFullYear()}`;

    // Safely derive header values from refs/store
    const fabricatorJobNoSafe = fabricatorJobNo || String(projectNo || "");
    const fabricatorNameSafe = fabricatorName || "";
    const clientCompany = fabricatorNameSafe;
    const clientAttn = fabricatorCoordinator || "";
    const solName = teamLeaderRef.current?.value || "";
    const solEmail = solTlEmail || "";
    const transmittalNoSafe = transmittalName || zipName || "";
    const sequenceNoSafe =
      sequenceNo ||
      selectedPackageName ||
      (selectedPackageId != null ? String(selectedPackageId) : "");

    // ===== HEADER (locked positions) =====
    let y = marginTop;

    // Top-left stacked
    doc.setFont("helvetica", "bold");
    doc.setFontSize(14);
    doc.text("STRUCTURES ONLINE", LEFT_X, y);

    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    y += LINE_GAP + 1;
    doc.text("C 56A/27, Sec-62, Noida-201307", LEFT_X, y);
    y += LINE_GAP;
    doc.text("Tel:+911202400356 | www.structuresonline.net", LEFT_X, y);
    y += LINE_GAP;
    // E-mail label and value aligned to VALUE_X
    doc.text("E-mail:", LABEL_X, y);
    doc.text(solEmail || "", VALUE_X, y);

    const headerBottomY = y;

    // Top-right title
    doc.setFont("helvetica", "bold");
    doc.setFontSize(18);
    const titleY = marginTop + 10;
    doc.text("LETTER OF TRANSMITTAL", 555, titleY, { align: "right" });

    // ===== PROJECT INFO BLOCK (form-style) =====
    const projectTopY = headerBottomY + 30;
    doc.setFontSize(11);

    // Left column
    let yLeft = projectTopY;
    doc.setFont("helvetica", "bold");
    doc.text("TO:", LABEL_X, yLeft);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(10);
    doc.text(clientCompany || "", VALUE_X, yLeft);

    yLeft += LINE_GAP;
    doc.setFont("helvetica", "bold");
    doc.setFontSize(11);
    doc.text("ATTN:", LABEL_X, yLeft);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(10);
    doc.text(clientAttn || "", VALUE_X, yLeft);

    yLeft += LINE_GAP;
    doc.setFont("helvetica", "bold");
    doc.setFontSize(11);
    doc.text("PROJECT NAME:", LABEL_X, yLeft);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(10);
    doc.text(projectName || "", VALUE_X, yLeft);

    // Right column
    let yRight = projectTopY;
    doc.setFont("helvetica", "bold");
    doc.setFontSize(11);
    doc.text("DATE:", RIGHT_LABEL_X, yRight);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(10);
    doc.text(formattedDate, RIGHT_VALUE_X, yRight);

    yRight += LINE_GAP;
    doc.setFont("helvetica", "bold");
    doc.setFontSize(11);
    doc.text("FABRICATOR JOB NO:", RIGHT_LABEL_X, yRight);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(10);
    doc.text(fabricatorJobNoSafe, RIGHT_VALUE_X, yRight);

    yRight += LINE_GAP;
    doc.setFont("helvetica", "bold");
    doc.setFontSize(11);
    doc.text("ISSUED BY:", RIGHT_LABEL_X, yRight);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(10);
    doc.text(solName || "", RIGHT_VALUE_X, yRight);

    yRight += LINE_GAP;
    doc.setFont("helvetica", "bold");
    doc.setFontSize(11);
    doc.text("SEQUENCE NO:", RIGHT_LABEL_X, yRight);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(10);
    doc.text(sequenceNoSafe || "", RIGHT_VALUE_X, yRight);

    yRight += LINE_GAP;
    doc.setFont("helvetica", "bold");
    doc.setFontSize(11);
    doc.text("SOL JOB NO:", RIGHT_LABEL_X, yRight);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(10);
    doc.text(solProjectNo || "", RIGHT_VALUE_X, yRight);

    const projectBlockBottomY = Math.max(yLeft, yRight);

    // ===== WE ARE SENDING YOU (revision-derived) =====
    const checkbox = (count) => (count > 0 ? "[x]" : "[ ]");
    const weTopY = projectBlockBottomY + 25;

    doc.setFont("helvetica", "bold");
    doc.setFontSize(11);
    doc.text("WE ARE SENDING YOU:", LEFT_X, weTopY);

    const checkboxLines = [
      { qty: newItemForApprovalQty, label: "NEW ITEM FOR APPROVAL" },
      { qty: newItemForFabFieldQty, label: "NEW ITEM FOR FAB/FIELD" },
      { qty: revisedItemForApprovalQty, label: "REVISED ITEM FOR APPROVAL" },
      { qty: revisedItemForFabFieldQty, label: "REVISED ITEM FOR FAB/FIELD" },
      { qty: deletedItemQty, label: "DELETED ITEM" },
      { qty: holdItemQty, label: "HOLD ITEM" },
    ];

    let yCheck = weTopY + LINE_GAP * 1.5;
    doc.setFont("helvetica", "normal");
    doc.setFontSize(10);

    checkboxLines.forEach(({ qty, label }) => {
      const mark = checkbox(qty);
      doc.text(`${mark}  ${label}`, LABEL_X, yCheck);
      doc.text("Drg Qty:", RIGHT_LABEL_X, yCheck);
      doc.text(String(qty), RIGHT_VALUE_X, yCheck);
      yCheck += LINE_GAP;
    });

    // Total line
    doc.setFont("helvetica", "bold");
    doc.setFontSize(10);
    doc.text("Total Drg Qty:", RIGHT_LABEL_X, yCheck + LINE_GAP);
    doc.text(String(totalQty), RIGHT_VALUE_X, yCheck + LINE_GAP);

    let currentY = yCheck + LINE_GAP * 2;

    // TRANSMITTAL REMARK section
    autoTable(doc, {
      startY: currentY,
      head: [[{ content: "TRANSMITTAL REMARK", styles: { halign: "center", fillColor: [200, 200, 200], textColor: [0, 0, 0], fontStyle: "bold" } }]],
      body: [[transmittalRemark || ""]],
      styles: { fontSize: 10, cellPadding: 4 },
      headStyles: { valign: "middle" },
      theme: "grid",
      tableWidth: pageWidth - LEFT_X * 2,
      margin: { left: LEFT_X },
    });
    currentY = doc.lastAutoTable.finalY + 8;

    // Separate tables per revision category
    const groupByTitle = (categoryItems) => {
      const g = {};
      categoryItems.forEach((item) => {
        const key = item.desc || "";
        if (!g[key]) g[key] = { drawingNos: [], revRemark: item.revRemark || "" };
        g[key].drawingNos.push(item.drawingNo);
      });
      return g;
    };

    const tableCategories = [
      { label: "NEW ITEM FOR APPROVAL", items: (tableDrawings || []).filter(d => !d.void && !d.hold && classifyRevisionForTransmittal(d.rev) === "newApproval"), color: [0, 112, 192] },
      { label: "NEW ITEM FOR FAB/FIELD", items: (tableDrawings || []).filter(d => !d.void && !d.hold && classifyRevisionForTransmittal(d.rev) === "newFab"), color: [0, 112, 192] },
      { label: "REVISED ITEM FOR APPROVAL", items: (tableDrawings || []).filter(d => !d.void && !d.hold && classifyRevisionForTransmittal(d.rev) === "revApproval"), color: [0, 112, 192] },
      { label: "REVISED ITEM FOR FABRICATION", items: (tableDrawings || []).filter(d => !d.void && !d.hold && classifyRevisionForTransmittal(d.rev) === "revFab"), color: [0, 112, 192] },
      { label: "DELETED ITEM", items: (tableDrawings || []).filter(d => d.void), color: [184, 134, 11] },
      { label: "HOLD ITEM", items: (tableDrawings || []).filter(d => d.hold), color: [180, 83, 9] },
    ];

    tableCategories.forEach(({ label, items, color }) => {
      if (items.length === 0) return;
      const grp = groupByTitle(items);
      const tableData = Object.entries(grp).map(([desc, { drawingNos, revRemark }]) => [
        revRemark,
        desc,
        drawingNos.join(", "),
        drawingNos.length,
      ]);
      autoTable(doc, {
        startY: currentY,
        head: [
          [{ content: label, colSpan: 4, styles: { halign: "center", fillColor: color, textColor: [255, 255, 255], fontStyle: "bold" } }],
          [
            { content: "REV. REMARK", styles: { fillColor: [52, 73, 94], textColor: [255, 255, 255], fontStyle: "bold" } },
            { content: "SHEET TITLE", styles: { fillColor: [52, 73, 94], textColor: [255, 255, 255], fontStyle: "bold" } },
            { content: "SHEET NAME", styles: { fillColor: [52, 73, 94], textColor: [255, 255, 255], fontStyle: "bold" } },
            { content: "SHEET QTY", styles: { fillColor: [52, 73, 94], textColor: [255, 255, 255], fontStyle: "bold" } },
          ],
        ],
        body: tableData,
        styles: { fontSize: 10, cellPadding: 4 },
        headStyles: { valign: "middle" },
        columnStyles: { 3: { halign: "center" } },
        theme: "grid",
      });
      currentY = doc.lastAutoTable.finalY + 8;
    });

    const pdfBlob = doc.output("blob");

    // --- EXCEL EXPORT ---
    const wb = XLSX.utils.book_new();
    const headerSheetData = [
      [
        "FABRICATOR JOB NO.:",
        fabricatorJobNo,
        "FABRICATOR NAME:",
        fabricatorName,
      ],
      [
        "FABRICATOR CO-ORDINATOR:",
        fabricatorCoordinator,
        "SOL Team Leader:",
        solTeamLeader,
      ],
      ["SOL PROJECT NO.:", solProjectNo, "PROJECT NAME:", projectName],
      [],
      [
        "S.No",
        "Description",
        "Drawing No",
        "Rev",
        "Date Sent for Approval",
        "Date Received BFA",
        "Date Sent For Fab/Field",
        "Remark",
        "Detailer",
        "Checker",
        "Sheet Size",
        "Item Qty",
      ],
    ];

    const tableSheetData = tableDrawings.map((item, i) => [
      i + 1,
      item.void ? `${item.desc} [VOID]` : item.hold ? `${item.desc} [HOLD]` : item.desc,
      item.drawingNo,
      item.rev,
      item.dateSentForApproval,
      item.dateReceivedBFA,
      item.dateSentForFab,
      item.remark,
      item.detailer,
      item.checker,
      item.sheetSize,
      item.itemQty,
    ]);

    const finalSheetData = [...headerSheetData, ...tableSheetData];
    const ws = XLSX.utils.aoa_to_sheet(finalSheetData);
    XLSX.utils.book_append_sheet(wb, ws, "Transmittal");

    const excelBlob = new Blob(
      [XLSX.write(wb, { bookType: "xlsx", type: "array" })],
      {
        type: "application/octet-stream",
      }
    );

    // --- Persist selected drawing filenames to ProjectDrawing (so SQL has latest fileName) ---
    try {
      // Resolve numeric clientId
      const clientIdNum =
        selectedClientId != null && /^\d+$/.test(String(selectedClientId))
          ? Number(selectedClientId)
          : null;
      // Resolve numeric projectId (prefer selectedProjectId; fallback by matching projectNo)
      let projectIdNum =
        selectedProjectId != null && /^\d+$/.test(String(selectedProjectId))
          ? Number(selectedProjectId)
          : null;
      if (!projectIdNum) {
        try {
          const pres = await fetch("/api/projects", {
            method: "GET",
            headers: { "Content-Type": "application/json" },
          });
          if (pres.ok) {
            const pj = await pres.json();
            const found = (pj || []).find(
              (p) =>
                String(p.projectNo) === String(projectNo) ||
                String(p.name) === String(projectNo) ||
                String(p.projectName) === String(projectNo) ||
                String(p.id) === String(projectNo)
            );
            if (found) projectIdNum = Number(found.id);
          }
        } catch {}
      }

      // Helper: normalize category like TL screen
      const normalizeCategory = (cat) => {
        const c = String(cat || "")
          .trim()
          .toUpperCase();
        if (!c) return "";
        if (c === "A" || c === "G" || c === "W") return c;
        if (c.startsWith("SHOP") || c === "S") return "A";
        if (
          c.startsWith("ERECTION") ||
          c === "E" ||
          c === "GA" ||
          c.includes("GENERAL")
        )
          return "G";
        if (c.includes("PART") || c.includes("COMPONENT") || c === "P")
          return "W";
        return c[0] || "";
      };

      // Helper: resolve packageId from API if not numeric
      const resolvePackageId = async (projId) => {
        // If store already has a numeric ID, use it
        if (
          selectedPackageId != null &&
          /^\d+$/.test(String(selectedPackageId))
        ) {
          return Number(selectedPackageId);
        }
        // Otherwise try to find by name/number for this project
        if (!projId) return undefined;
        try {
          const resp = await fetch(
            `/api/packages?projectId=${Number(projId)}`,
            { cache: "no-store" }
          );
          if (!resp.ok) return undefined;
          const list = await resp.json();
          const needle = String(selectedPackageName || "")
            .trim()
            .toLowerCase();
          if (!needle) return undefined;
          const match = (list || []).find((p) => {
            const nm = String(p?.name || "")
              .trim()
              .toLowerCase();
            const pn = String(p?.packageNumber || "")
              .trim()
              .toLowerCase();
            return (nm && nm === needle) || (pn && pn === needle);
          });
          return match?.id != null ? Number(match.id) : undefined;
        } catch {
          return undefined;
        }
      };

      // Build entries from the on-screen table (ALL rows, not just with attachments)
      let entriesToUpsert = (tableDrawings || [])
        .map((d) => ({
          drgNo: d.drgNo || "",
          // Preserve the raw category parsed from Excel (trimmed). Do not normalize here
          // so that the exact value from the sheet (e.g. "M" or "G") is preserved.
          category: typeof d.category === "string" ? d.category.trim() : d.category ?? "",
          revision: d.rev || null,
          fileNames: (d.attachedPdfs || [])
            .map((f) => f?.name || f?.file?.name || "")
            .filter(Boolean),
          issueDate: formatToMmDdYyyy(),
        }))
        .filter((e) => e.drgNo);

      // NOTE: Publish job is already handled via /api/jobs/enqueue above
      // Removed duplicate /api/project-drawings call to prevent double processing
    } catch {}

    // --- ZIP LOGIC (logs only) ---
    // Resolve projectId and packageId for DB-backed logs
    let projectIdNum =
      selectedProjectId != null && /^\d+$/.test(String(selectedProjectId))
        ? Number(selectedProjectId)
        : null;
    if (!projectIdNum) {
      try {
        const pres = await fetch("/api/projects", {
          method: "GET",
          headers: { "Content-Type": "application/json" },
        });
        if (pres.ok) {
          const pj = await pres.json();
          const found = (pj || []).find(
            (p) =>
              String(p.projectNo) === String(projectNo) ||
              String(p.name) === String(projectNo) ||
              String(p.projectName) === String(projectNo) ||
              String(p.id) === String(projectNo)
          );
          if (found) projectIdNum = Number(found.id);
        }
      } catch {}
    }

    let pkgIdResolved = null;
    if (projectIdNum) {
      try {
        const resp = await fetch(
          `/api/packages?projectId=${Number(projectIdNum)}`,
          { cache: "no-store" }
        );
        if (resp.ok) {
          const list = await resp.json();
          const needle = String(selectedPackageName || "")
            .trim()
            .toLowerCase();
          const match = (list || []).find((p) => {
            const nm = String(p?.name || "")
              .trim()
              .toLowerCase();
            const pn = String(p?.packageNumber || "")
              .trim()
              .toLowerCase();
            return (nm && nm === needle) || (pn && pn === needle);
          });
          if (match?.id != null) pkgIdResolved = Number(match.id);
        }
      } catch {}
    }

    const zipContent = await generateZipWithDrawings(
      zipName,
      pdfBlob,
      projectIdNum,
      pkgIdResolved ?? undefined
    );
    alert("Download completed!");
    saveAs(zipContent, `${zipName || "Drawing"}.zip`);
  };
  // Publish: upsert to DB and upload the ZIP to storage
  const handlePublish = async () => {
    const zipName = zipNameRef.current?.value || storeZipName || "";

    try {
      setUploadProgress(0);
      setUploadPhase("processing");
      setIsPublishing(true);

      // Validate required data before creating files
      let clientId = selectedClientId;
      if (!clientId || !Number.isFinite(Number(clientId))) {
        throw new Error(
          "Please select a client in the PublishDrawing page before publishing."
        );
      }

      // Determine numeric projectId
      let projectIdToSend = null;
      try {
        const pres = await fetch("/api/projects", {
          method: "GET",
          headers: { "Content-Type": "application/json" },
        });
        if (pres.ok) {
          const pj = await pres.json();
          const found = (pj || []).find(
            (p) =>
              String(p.projectNo) === String(projectNo) ||
              String(p.name) === String(projectNo) ||
              String(p.projectName) === String(projectNo) ||
              String(p.id) === String(projectNo)
          );
          if (found) projectIdToSend = found.id;
        }
      } catch {}

      if (!projectIdToSend || !Number.isFinite(Number(projectIdToSend))) {
        throw new Error(`Unable to determine project ID from "${projectNo}".`);
      }

      // Confirm project & package before proceeding
      const pkgDisplay =
        selectedPackageName ||
        (selectedPackageId != null ? `#${selectedPackageId}` : "None");
      const confirmed = window.confirm(
        `Confirm publish to:\n- Project: ${projectName} (ID ${projectIdToSend})\n- Package: ${pkgDisplay}\n\nProceed?`
      );
      if (!confirmed) {
        setIsPublishing(false);
        return;
      }

      // Normalizers
      const normalizeToken = (s) =>
        String(s || "")
          .toUpperCase()
          .replace(/[^A-Z0-9]/g, "");
      const stripFrTrSuffix = (token) => {
        if (!token) return token;
        const up = token.toUpperCase();
        if (up.endsWith("FR") || up.endsWith("TR")) return up.slice(0, -2);
        return up;
      };
      const normalizeCategory = (cat) => {
        const c = String(cat || "")
          .trim()
          .toUpperCase();
        if (!c) return "";
        if (c === "A" || c === "G" || c === "W") return c;
        if (c.startsWith("SHOP") || c === "S") return "A";
        if (
          c.startsWith("ERECTION") ||
          c === "E" ||
          c === "GA" ||
          c.includes("GENERAL")
        )
          return "G";
        if (c.includes("PART") || c.includes("COMPONENT") || c === "P")
          return "W";
        return c[0] || "";
      };
      const normalizeDrawingKey = (drgNo, cat) => {
        const normDr = stripFrTrSuffix(normalizeToken(drgNo));
        const normCat = normalizeCategory(cat);
        return { normDr, normCat, key: `${normDr}::${normCat}` };
      };

      // Build lookup from original parsed drawings (storeDrawings) to pull
      // extended Excel metadata (description, finish, MOD/DET/CHK, sheet size, rev remarks, etc.)
      const drawingMetaMap = new Map();
      (storeDrawings || []).forEach((src) => {
        const dr = String(src.drgNo || src.drawingNo || "").trim();
        const rv = String(src.rev || src.revision || "").trim();
        if (!dr) return;
        const key = `${dr}::${rv}`;
        drawingMetaMap.set(key, src);
      });

      // Build entries for upsert from the on-screen table (ALL rows, not only with attachments)
      const entriesToUpsert = (tableDrawings || [])
        .map((d) => {
          const drgNo = d.drawingNo || d.drgNo || d.drawingNo || "";
          // Keep raw category from Excel (trimmed) so it's preserved in DB
          const rawCategory = typeof d.category === "string" ? d.category.trim() : (d.category ?? "");
          // Debug logging for category flow
          console.log(`[TransmittalForm] Processing drawing ${drgNo}: original category = ${JSON.stringify(d.category)}, rawCategory = ${JSON.stringify(rawCategory)}`);
          // Use normalized values only for internal matching; do not overwrite payload category
          const categoryForMatch = normalizeCategory(rawCategory || "");
          const { normDr } = normalizeDrawingKey(drgNo, categoryForMatch);
          const drawingToSend = drgNo; // keep original; DB will upsert on (project, drawing, category)

          const drKey = String(drawingToSend || "").trim();
          const rvKey = String(d.rev || "").trim();
          const metaKey = `${drKey}::${rvKey}`;
          const src = drawingMetaMap.get(metaKey) || {};

          return {
            drgNo: drawingToSend,
            category: rawCategory,
            revision: d.rev || null,
            fileNames: (d.attachedPdfs || [])
              .map((f) => f.name || f.file?.name || "")
              .filter(Boolean),
            issueDate: formatToMmDdYyyy(),
            // Extended metadata from parsed Excel / UI
            description: (() => {
              const base = src.description || src.item || d.desc || "";
              if (d.void && !base.toUpperCase().includes("[VOID]")) return `${base} [VOID]`.trim();
              if (d.hold && !base.toUpperCase().includes("[HOLD]")) return `${base} [HOLD]`.trim();
              return base;
            })(),
            assy_qty:
              typeof src.assy_qty === "number"
                ? src.assy_qty
                : d.itemQty === "-" ? "" : d.itemQty ?? src.assy_qty ?? "",
            finish: src.finish || "",
            date_sent_for_approval:
              src.date_sent_for_approval || d.dateSentForApproval || null,
            date_sent_for_fab_field:
              src.date_sent_for_fab_field || d.dateSentForFab || null,
            remark: d.remark || src.remark || src.status || "",
            mod: src.mod || src.modBy || src.modeler || "",
            det: src.det || src.detailer || d.detailer || "",
            chk: src.chk || src.checker || d.checker || "",
            sheet_size: mmToInches(src.sheet_size || src.sheetSize || d.sheetSize || "") || "",
            rev_remark: src.rev_remark || src.revRemarks || "",
          };
        })
        .filter((e) => e.drgNo);

      // Resolve numeric package id reliably (by id or by name via /api/packages)
      const resolvePackageId = async (projId) => {
        if (
          selectedPackageId != null &&
          /^\d+$/.test(String(selectedPackageId))
        )
          return Number(selectedPackageId);
        if (!projId) return undefined;
        try {
          const resp = await fetch(
            `/api/packages?projectId=${Number(projId)}`,
            { cache: "no-store" }
          );
          if (!resp.ok) return undefined;
          const list = await resp.json();
          const needle = String(selectedPackageName || "")
            .trim()
            .toLowerCase();
          if (!needle) return undefined;
          const match = (list || []).find((p) => {
            const nm = String(p?.name || "")
              .trim()
              .toLowerCase();
            const pn = String(p?.packageNumber || "")
              .trim()
              .toLowerCase();
            return (nm && nm === needle) || (pn && pn === needle);
          });
          return match?.id != null ? Number(match.id) : undefined;
        } catch {
          return undefined;
        }
      };
      const pkgIdResolved = await resolvePackageId(projectIdToSend);

      if (entriesToUpsert.length > 0) {
        console.log(`[TransmittalForm] Checking if ${entriesToUpsert.length} drawings need publishing`);
        
        // Check if drawings are already published to avoid duplicate publish-jobs
        // This prevents the second publish-job when drawings were already processed from PublishDrawing component
        try {
          const checkResp = await fetch(`/api/project-drawings?projectId=${projectIdToSend}&packageId=${pkgIdResolved || ''}&all=false`);
          const existingDrawings = checkResp.ok ? await checkResp.json() : [];
          
          // Filter out entries that already exist with the same drgNo and revision
          const existingMap = new Set();
          (existingDrawings || []).forEach(d => {
            if (d.drgNo && d.revision) {
              existingMap.add(`${d.drgNo}:${d.revision}`);
            }
          });
          
          const newEntries = entriesToUpsert.filter(entry => {
            const key = `${entry.drgNo || ''}:${entry.revision || ''}`;
            return !existingMap.has(key);
          });
          
          if (newEntries.length > 0) {
            console.log(`[TransmittalForm] Publishing ${newEntries.length} new drawings (${entriesToUpsert.length - newEntries.length} already exist)`);
            
            // Enqueue publish-job only for truly new drawings
            const enqueueResp = await fetch("/api/jobs/enqueue", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                type: "publish-job",
                payload: {
                  clientId: Number(clientId),
                  projectId: Number(projectIdToSend),
                  packageId: pkgIdResolved,
                  drawings: newEntries,
                },
              }),
            });
            if (!enqueueResp.ok) throw new Error("Failed to enqueue publish-job");
            const { jobId: publishJobId } = await enqueueResp.json();
            console.log(`[TransmittalForm] Enqueued publish-job ${publishJobId} for ${newEntries.length} new drawings`);
          } else {
            console.log("[TransmittalForm] All drawings already exist, skipping publish-job");
          }
        } catch (error) {
          console.warn("[TransmittalForm] Failed to check existing drawings, proceeding with publish-job:", error);
          
          // Fallback: still enqueue the job if check fails
          const enqueueResp = await fetch("/api/jobs/enqueue", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              type: "publish-job",
              payload: {
                clientId: Number(clientId),
                projectId: Number(projectIdToSend),
                packageId: pkgIdResolved,
                drawings: entriesToUpsert,
              },
            }),
          });
          if (!enqueueResp.ok) throw new Error("Failed to enqueue publish-job");
          const { jobId: publishJobId } = await enqueueResp.json();
          console.log(`[TransmittalForm] Enqueued fallback publish-job ${publishJobId}`);
        }
      } else {
        console.log(
          "[TransmittalForm] No drawings with files selected to publish; skipping publish-job enqueue."
        );
      }

      // Generate PDF and Excel logs for the transmittal
      setUploadPhase("processing");
      const fabricatorJobNo = jobNoRef.current?.value || "";
      const fabricatorCoordinator = coordinatorRef.current?.value || "";
      const solProjectNo = solJobNoRef.current?.value || "";
      const fabricatorName = fabricatorNameRef.current?.value || "";
      const solTeamLeader = teamLeaderRef.current?.value || "";

      // Calculate drawing quantities (revision-based categories)
      let newItemForApprovalQty = 0;
      let newItemForFabFieldQty = 0;
      let revisedItemForApprovalQty = 0;
      let revisedItemForFabFieldQty = 0;
      let deletedItemQty = 0;
      let holdItemQty = 0;

      (tableDrawings || []).forEach((d) => {
        if (d.void) { deletedItemQty += 1; return; }
        if (d.hold) { holdItemQty += 1; return; }
        const cls = classifyRevisionForTransmittal(d.rev);
        if (cls === "newApproval") newItemForApprovalQty += 1;
        else if (cls === "newFab") newItemForFabFieldQty += 1;
        else if (cls === "revApproval") revisedItemForApprovalQty += 1;
        else if (cls === "revFab") revisedItemForFabFieldQty += 1;
      });

      // Generate PDF - Letter of Transmittal (fixed grid layout, same as handleDownload)
      const doc = new jsPDF("p", "pt", "a4");

      const pageWidth = doc.internal.pageSize.getWidth();
      const marginTop = 40;

      const todayDate = new Date();
      const formattedDate = `${String(
        todayDate.getMonth() + 1
      ).padStart(2, "0")}-${String(todayDate.getDate()).padStart(2, "0")}-${todayDate.getFullYear()}`;

      const fabricatorJobNoSafe = fabricatorJobNo || String(projectNo || "");
      const fabricatorNameSafe = fabricatorName || "";
      const clientCompany = fabricatorNameSafe;
      const clientAttn = fabricatorCoordinator || "";
      const solName = teamLeaderRef.current?.value || "";
      const solEmail = solTlEmail || "";
      const transmittalNoSafe = transmittalName || zipName || "";
      const sequenceNoSafe =
        sequenceNo ||
        selectedPackageName ||
        (selectedPackageId != null ? String(selectedPackageId) : "");

      // ===== HEADER (locked positions) =====
      let y = marginTop;

      // Top-left stacked
      doc.setFont("helvetica", "bold");
      doc.setFontSize(14);
      doc.text("STRUCTURES ONLINE", LEFT_X, y);

      doc.setFont("helvetica", "normal");
      doc.setFontSize(9);
      y += LINE_GAP + 1;
      doc.text("C 56A/27, Sec-62, Noida-201307", LEFT_X, y);
      y += LINE_GAP;
      doc.text("Tel:+911202400356 | www.structuresonline.net", LEFT_X, y);
      y += LINE_GAP;
      doc.text("E-mail:", LABEL_X, y);
      doc.text(solEmail || "", VALUE_X, y);

      const headerBottomY = y;

      // Top-right title
      doc.setFont("helvetica", "bold");
      doc.setFontSize(18);
      const titleY = marginTop + 10;
      doc.text("LETTER OF TRANSMITTAL", 555, titleY, { align: "right" });

      // ===== PROJECT INFO BLOCK (form-style) =====
      const projectTopY = headerBottomY + 30;
      doc.setFontSize(11);

      // Left column
      let yLeft = projectTopY;
      doc.setFont("helvetica", "bold");
      doc.text("TO:", LABEL_X, yLeft);
      doc.setFont("helvetica", "normal");
      doc.setFontSize(10);
      doc.text(clientCompany || "", VALUE_X, yLeft);

      yLeft += LINE_GAP;
      doc.setFont("helvetica", "bold");
      doc.setFontSize(11);
      doc.text("ATTN:", LABEL_X, yLeft);
      doc.setFont("helvetica", "normal");
      doc.setFontSize(10);
      doc.text(clientAttn || "", VALUE_X, yLeft);

      yLeft += LINE_GAP;
      doc.setFont("helvetica", "bold");
      doc.setFontSize(11);
      doc.text("PROJECT NAME:", LABEL_X, yLeft);
      doc.setFont("helvetica", "normal");
      doc.setFontSize(10);
      doc.text(projectName || "", VALUE_X, yLeft);

      // Right column
      let yRight = projectTopY;
      doc.setFont("helvetica", "bold");
      doc.setFontSize(11);
      doc.text("DATE:", RIGHT_LABEL_X, yRight);
      doc.setFont("helvetica", "normal");
      doc.setFontSize(10);
      doc.text(formattedDate, RIGHT_VALUE_X, yRight);

      yRight += LINE_GAP;
      doc.setFont("helvetica", "bold");
      doc.setFontSize(11);
      doc.text("FABRICATOR JOB NO:", RIGHT_LABEL_X, yRight);
      doc.setFont("helvetica", "normal");
      doc.setFontSize(10);
      doc.text(fabricatorJobNoSafe, RIGHT_VALUE_X, yRight);

      yRight += LINE_GAP;
      doc.setFont("helvetica", "bold");
      doc.setFontSize(11);
      doc.text("ISSUED BY:", RIGHT_LABEL_X, yRight);
      doc.setFont("helvetica", "normal");
      doc.setFontSize(10);
      doc.text(solName || "", RIGHT_VALUE_X, yRight);

      yRight += LINE_GAP;
      doc.setFont("helvetica", "bold");
      doc.setFontSize(11);
      doc.text("SEQUENCE NO:", RIGHT_LABEL_X, yRight);
      doc.setFont("helvetica", "normal");
      doc.setFontSize(10);
      doc.text(sequenceNoSafe || "", RIGHT_VALUE_X, yRight);

      yRight += LINE_GAP;
      doc.setFont("helvetica", "bold");
      doc.setFontSize(11);
      doc.text("SOL JOB NO:", RIGHT_LABEL_X, yRight);
      doc.setFont("helvetica", "normal");
      doc.setFontSize(10);
      doc.text(solProjectNo || "", RIGHT_VALUE_X, yRight);

      const projectBlockBottomY = Math.max(yLeft, yRight);

      // ===== WE ARE SENDING YOU (revision-derived) =====
      const checkbox = (count) => (count > 0 ? "[x]" : "[ ]");
      const weTopY = projectBlockBottomY + 25;

      doc.setFont("helvetica", "bold");
      doc.setFontSize(11);
      doc.text("WE ARE SENDING YOU:", LEFT_X, weTopY);

      const checkboxLines = [
        { qty: newItemForApprovalQty, label: "NEW ITEM FOR APPROVAL" },
        { qty: newItemForFabFieldQty, label: "NEW ITEM FOR FAB/FIELD" },
        { qty: revisedItemForApprovalQty, label: "REVISED ITEM FOR APPROVAL" },
        { qty: revisedItemForFabFieldQty, label: "REVISED ITEM FOR FAB/FIELD" },
        { qty: deletedItemQty, label: "DELETED ITEM" },
        { qty: holdItemQty, label: "HOLD ITEM" },
      ];

      let yCheck = weTopY + LINE_GAP * 1.5;
      doc.setFont("helvetica", "normal");
      doc.setFontSize(10);

      checkboxLines.forEach(({ qty, label }) => {
        const mark = checkbox(qty);
        doc.text(`${mark}  ${label}`, LABEL_X, yCheck);
        doc.text("Drg Qty:", RIGHT_LABEL_X, yCheck);
        doc.text(String(qty), RIGHT_VALUE_X, yCheck);
        yCheck += LINE_GAP;
      });

      const totalQtyForPdf =
        newItemForApprovalQty +
        newItemForFabFieldQty +
        revisedItemForApprovalQty +
        revisedItemForFabFieldQty +
        deletedItemQty +
        holdItemQty;

      doc.setFont("helvetica", "bold");
      doc.setFontSize(10);
      doc.text("Total Drg Qty:", RIGHT_LABEL_X, yCheck + LINE_GAP);
      doc.text(String(totalQtyForPdf), RIGHT_VALUE_X, yCheck + LINE_GAP);

      let currentY = yCheck + LINE_GAP * 2;

      // TRANSMITTAL REMARK section
      autoTable(doc, {
        startY: currentY,
        head: [[{ content: "TRANSMITTAL REMARK", styles: { halign: "center", fillColor: [200, 200, 200], textColor: [0, 0, 0], fontStyle: "bold" } }]],
        body: [[transmittalRemark || ""]],
        styles: { fontSize: 10, cellPadding: 4 },
        headStyles: { valign: "middle" },
        theme: "grid",
        tableWidth: pageWidth - LEFT_X * 2,
        margin: { left: LEFT_X },
      });
      currentY = doc.lastAutoTable.finalY + 8;

      // Separate tables per revision category
      const groupByTitle = (categoryItems) => {
        const g = {};
        categoryItems.forEach((item) => {
          const key = item.desc || "";
          if (!g[key]) g[key] = { drawingNos: [], revRemark: item.revRemark || "" };
          g[key].drawingNos.push(item.drawingNo);
        });
        return g;
      };

      const tableCategories = [
        { label: "NEW ITEM FOR APPROVAL", items: (tableDrawings || []).filter(d => !d.void && !d.hold && classifyRevisionForTransmittal(d.rev) === "newApproval"), color: [0, 112, 192] },
        { label: "NEW ITEM FOR FAB/FIELD", items: (tableDrawings || []).filter(d => !d.void && !d.hold && classifyRevisionForTransmittal(d.rev) === "newFab"), color: [0, 112, 192] },
        { label: "REVISED ITEM FOR APPROVAL", items: (tableDrawings || []).filter(d => !d.void && !d.hold && classifyRevisionForTransmittal(d.rev) === "revApproval"), color: [0, 112, 192] },
        { label: "REVISED ITEM FOR FABRICATION", items: (tableDrawings || []).filter(d => !d.void && !d.hold && classifyRevisionForTransmittal(d.rev) === "revFab"), color: [0, 112, 192] },
        { label: "DELETED ITEM", items: (tableDrawings || []).filter(d => d.void), color: [184, 134, 11] },
        { label: "HOLD ITEM", items: (tableDrawings || []).filter(d => d.hold), color: [180, 83, 9] },
      ];

      tableCategories.forEach(({ label, items, color }) => {
        if (items.length === 0) return;
        const grp = groupByTitle(items);
        const tableData = Object.entries(grp).map(([desc, { drawingNos, revRemark }]) => [
          revRemark,
          desc,
          drawingNos.join(", "),
          drawingNos.length,
        ]);
        autoTable(doc, {
          startY: currentY,
          head: [
            [{ content: label, colSpan: 4, styles: { halign: "center", fillColor: color, textColor: [255, 255, 255], fontStyle: "bold" } }],
            [
              { content: "REV. REMARK", styles: { fillColor: [52, 73, 94], textColor: [255, 255, 255], fontStyle: "bold" } },
              { content: "SHEET TITLE", styles: { fillColor: [52, 73, 94], textColor: [255, 255, 255], fontStyle: "bold" } },
              { content: "SHEET NAME", styles: { fillColor: [52, 73, 94], textColor: [255, 255, 255], fontStyle: "bold" } },
              { content: "SHEET QTY", styles: { fillColor: [52, 73, 94], textColor: [255, 255, 255], fontStyle: "bold" } },
            ],
          ],
          body: tableData,
          styles: { fontSize: 10, cellPadding: 4 },
          headStyles: { valign: "middle" },
          columnStyles: { 3: { halign: "center" } },
          theme: "grid",
        });
        currentY = doc.lastAutoTable.finalY + 8;
      });

      const pdfBlob = doc.output("blob");

      // Generate Excel
      const wb = XLSX.utils.book_new();
      const headerSheetData = [
        [
          "FABRICATOR JOB NO.:",
          fabricatorJobNo,
          "FABRICATOR NAME:",
          fabricatorName,
        ],
        [
          "FABRICATOR CO-ORDINATOR:",
          fabricatorCoordinator,
          "SOL Team Leader:",
          solTeamLeader,
        ],
        ["SOL PROJECT NO.:", solProjectNo, "PROJECT NAME:", projectName],
        [],
        [
          "S.No",
          "Description",
          "Drawing No",
          "Rev",
          "Date Sent for Approval",
          "Date Received BFA",
          "Date Sent For Fab/Field",
          "Remark",
          "Detailer",
          "Checker",
          "Sheet Size",
          "Item Qty",
        ],
      ];

      const tableSheetData = tableDrawings.map((item, i) => [
        i + 1,
        item.void ? `${item.desc} [VOID]` : item.hold ? `${item.desc} [HOLD]` : item.desc,
        item.drawingNo,
        item.rev,
        item.dateSentForApproval,
        item.dateReceivedBFA,
        item.dateSentForFab,
        item.remark,
        item.detailer,
        item.checker,
        item.sheetSize,
        item.itemQty,
      ]);

      // --- Build logs-only ZIP (Transmittal PDF + DB-backed Excel logs) ---
      setUploadPhase("uploading");
      console.log("[TransmittalForm] Generating logs ZIP...");

      // Resolve projectId and packageId for DB-backed logs
      let projectIdNum =
        projectIdToSend != null && /^\d+$/.test(String(projectIdToSend))
          ? Number(projectIdToSend)
          : null;
      if (!projectIdNum) {
        try {
          const pres = await fetch("/api/projects", {
            method: "GET",
            headers: { "Content-Type": "application/json" },
          });
          if (pres.ok) {
            const pj = await pres.json();
            const found = (pj || []).find(
              (p) =>
                String(p.projectNo) === String(projectNo) ||
                String(p.name) === String(projectNo) ||
                String(p.projectName) === String(projectNo) ||
                String(p.id) === String(projectNo)
            );
            if (found) projectIdNum = Number(found.id);
          }
        } catch {}
      }

      let pkgIdResolvedForLogs = pkgIdResolved ?? null;
      if (!pkgIdResolvedForLogs && projectIdNum) {
        try {
          const resp = await fetch(
            `/api/packages?projectId=${Number(projectIdNum)}`,
            { cache: "no-store" }
          );
          if (resp.ok) {
            const list = await resp.json();
            const needle = String(selectedPackageName || "")
              .trim()
              .toLowerCase();
            const match = (list || []).find((p) => {
              const nm = String(p?.name || "")
                .trim()
                .toLowerCase();
              const pn = String(p?.packageNumber || "")
                .trim()
                .toLowerCase();
              return (nm && nm === needle) || (pn && pn === needle);
            });
            if (match?.id != null) pkgIdResolvedForLogs = Number(match.id);
          }
        } catch {}
      }

      const zipBlob = await generateZipWithDrawings(
        zipName,
        pdfBlob,
        projectIdNum,
        pkgIdResolvedForLogs ?? undefined
      );
      console.log("[TransmittalForm] Logs ZIP generated, size:", zipBlob.size);

      // Upload ZIP to S3
      setUploadProgress(50);
      const finalZipName = zipName || "Drawing";
      const zipFileName = `${finalZipName}.zip`;
      
      // Create a File object from the blob
      const zipFile = new File([zipBlob], zipFileName, { type: "application/zip" });

      // Upload ZIP using background job. linkEntries lets the upload job
      // stamp documentLogId onto these exact ProjectDrawing rows itself
      // (server-side, in the same job that creates the DocumentLog record),
      // so "which zip is this file in" is set reliably without depending on
      // a second client-side call after the job finishes.
      const jobRes = await uploadToGCSBackgroundJob(zipFile, {
        clientId: Number(clientId),
        projectId: Number(projectIdToSend),
        packageId: pkgIdResolved || undefined,
        subFolder: 'transmittals',
        fileType: 'Transmittal ZIP',
        logType: 'TRANSMITTAL',
        linkEntries: entriesToUpsert.map((e) => ({ drgNo: e.drgNo, revision: e.revision })),
      });

      if (!jobRes || !jobRes.jobId) {
        throw new Error("Failed to enqueue ZIP upload job");
      }

      // Poll for upload completion
      console.log("[TransmittalForm] Polling ZIP upload job:", jobRes.jobId);
      let zipStoragePath = null;
      for (;;) {
        const s = await fetch(`/api/jobs/${jobRes.jobId}`);
        if (!s.ok) throw new Error('Job status fetch failed');
        const js = await s.json();
        const job = js && js.job ? js.job : js;
        if (!job) throw new Error('No job');

        if (job.status === 'succeeded') {
          const result = job.result || {};
          zipStoragePath = result?.record?.storagePath || result?.storagePath || result?.objectPath || null;
          console.log("[TransmittalForm] ZIP uploaded successfully to:", zipStoragePath);
          break;
        }
        if (job.status === 'failed') {
          throw new Error(job.error || 'ZIP upload job failed');
        }

        setUploadProgress(Math.min(95, 50 + (job.progress || 0) / 2));
        await new Promise((r) => setTimeout(r, 1200));
      }

      setUploadProgress(100);

      // Show success result
      setPublishResult({
        success: true,
        data: {
          storagePath: zipStoragePath,
          fileName: zipFileName,
        },
        summary: {
          name: zipFileName,
          projectId: projectIdToSend,
          storagePath: zipStoragePath,
        },
      });
      setShowPublishModal(true);

      // Send email only if checkbox is enabled
      if (sendEmail) {
        // Mandatory email notification to TL and Client PM, plus optional CC
        const toRecipients = String(autoToEmails || "").trim();
        const ccRecipients = String(ccEmails || "").trim();
        
        if (!toRecipients) {
          alert(
            "Cannot publish: No email addresses found for TL or Client PM. Please ensure project has assigned TL and Client PM with email addresses."
          );
          setPublishResult({ success: false, error: "Missing TL/Client PM email addresses" });
          setShowPublishModal(true);
          return;
        }

        // Combine TO and CC for sending
        const allRecipients = [toRecipients, ccRecipients].filter(Boolean).join("; ");
        
        try {
        let clientNameSafe = undefined;
        try {
          const cres = await fetch("/api/clients", { cache: "no-store" });
          if (cres.ok) {
            const clist = await cres.json();
            const c = (clist || []).find(
              (x) => String(x.id) === String(selectedClientId)
            );
            if (c?.name) clientNameSafe = c.name;
          }
        } catch {}
        // Derive submittal metadata for standard email template
        const safePackage = selectedPackage || null;
        const submittalNo = safePackage?.packageNumber || undefined;
        const submittalTitle = safePackage?.name || undefined;

        const resp = await fetch("/api/send-email", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            to: allRecipients,
            // Use standard Steel Vault submittal email template
            emailType: "SUBMITTAL_STANDARD",
            // Allow optional custom subject when enabled
            subject:
              useCustomSubject && emailSubject?.trim()
                ? emailSubject.trim()
                : undefined,
            text: emailBody || undefined,
            clientName: clientNameSafe || undefined,
            projectName: projectName || undefined,
            projectJobNo: fabricatorJobNo || undefined,
            submittalName: selectedPackageName || undefined,
            submittalNo: submittalNo,
            submittalTitle: submittalTitle,
            storagePath: (zipStoragePath || "").replace(/^(gs|s3):\/\/[^/]+\//, ""),
          }),
        });
        const respJson = await resp.json().catch(() => ({}));
        if (resp.ok && respJson?.sent === true) {
          const count =
            Number(respJson?.to ?? 0) ||
            allRecipients
              .split(/[;,]/)
              .map((s) => s.trim())
              .filter(Boolean).length;
          setPublishResult((prev) => ({
            ...(prev || {}),
            email: { sent: true, to: count },
          }));
          alert(`Email sent successfully to ${count} recipient(s).`);
        } else {
          const errMsg =
            respJson?.error || resp.statusText || "Unknown error";
          setPublishResult((prev) => ({
            ...(prev || {}),
            email: { sent: false, error: errMsg },
          }));
          alert(`Failed to send email: ${errMsg}`);
        }
      } catch (e) {
        const msg = e?.message || String(e);
        console.warn("Email notification failed:", msg);
        setPublishResult((prev) => ({
          ...(prev || {}),
          email: { sent: false, error: msg },
        }));
        alert(`Failed to send email: ${msg}`);
      }
      } // end if (sendEmail)
    } catch (e) {
      console.error("Publish failed:", e);
      let errorMessage = e?.message || String(e);
      if (e?.message?.includes("NetworkError")) {
        errorMessage =
          "Network connection failed. Please check your internet connection and try again.";
      } else if (e?.message?.includes("fetch")) {
        errorMessage =
          "Failed to connect to server. Please ensure the development server is running.";
      }
      setPublishResult({ success: false, error: errorMessage });
      setShowPublishModal(true);
    } finally {
      setIsPublishing(false);
      setUploadPhase(null);
    }
  };

  // Modal open/close handlers

  const handleViewAttachment = useCallback((drawing) => {
    setModalFiles(drawing.attachedPdfs || []);
    setModalDrawingNo(drawing.drawingNo);
    setShowModal(true);
  }, []);

  const closeModal = useCallback(() => {
    setShowModal(false);
    setModalFiles([]);
    setModalDrawingNo("");
  }, []);

  return (
    <div className="p-6 text-gray-800 space-y-4">
      <h1 className="text-center font-bold text-xl">{projectName}</h1>

      {/* Header Info */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4 text-sm">
        <div>
          <label>FABRICATOR JOB NO.:</label>
          <input ref={jobNoRef} className="border w-full px-2 py-1 rounded" />
        </div>
        <div>
          <label>FABRICATOR CO-ORDINATOR:</label>
          <input
            ref={coordinatorRef}
            className="border w-full px-2 py-1 rounded font-semibold"
          />
        </div>
        <div>
          <label>SOL PROJECT NO:</label>
          <input
            ref={solJobNoRef}
            className="border w-full px-2 py-1 rounded"
          />
        </div>
        <div>
          <label>FABRICATOR NAME:</label>
          <input
            ref={fabricatorNameRef}
            className="border w-full px-2 py-1 rounded"
          />
        </div>
        <div>
          <label>SOL Team Leader:</label>
          <input
            ref={teamLeaderRef}
            className="border w-full px-2 py-1 rounded"
          />
        </div>
        <div>
          <label>Transmittal Name:</label>
          <input
            value={transmittalName}
            readOnly
            className="border w-full px-2 py-1 rounded bg-gray-100"
          />
        </div>
        <div>
          <label>Submittal Name:</label>
          <input
            value={submittalName}
            readOnly
            className="border w-full px-2 py-1 rounded bg-gray-100"
          />
        </div>
        <div>
          <label>Zip Name:</label>
          <input
            value={zipName}
            onChange={(e) => setZipName(e.target.value)}
            ref={zipNameRef}
            className="border w-full px-2 py-1 rounded"
          />
        </div>
        <div>
          <label>Complete Name:</label>
          <input
            value={completeName}
            readOnly
            className="border w-full px-2 py-1 rounded bg-gray-100"
          />
        </div>
      </div>

      <div className="mt-3">
        <label className="text-sm font-semibold">Transmittal Remark:</label>
        <textarea
          value={transmittalRemark}
          onChange={(e) => setTransmittalRemark(e.target.value)}
          className="border w-full px-2 py-1 rounded text-sm"
          rows={2}
          placeholder="e.g. FOR FABRICATION"
        />
      </div>

      {/* Drawing Table */}
      <div className="overflow-x-auto border rounded mb-6">
        <table className="w-full text-sm">
          <thead className="bg-cyan-800 text-white text-left">
            <tr>
              {[
                "S.No",
                "Description",
                "Drawing No",
                "Rev",
                "Date Sent for Approval",
                "Date Received BFA",
                "Date Sent For Fab./Field",
                "Remark",
                "Detailer",
                "Checker",
                "Sheet Size",
                "Item Qty",
                "Finish",
                "Attachment",
              ].map((header) => (
                <th key={header} className="p-4">
                  {header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {tableDrawings.map((item, i) => (
              <tr key={item.id} className={item.void ? "bg-red-200" : item.hold ? "bg-amber-100" : ""}>
                <td className="p-2 text-center">{i + 1}</td>
                <td className="p-2">
                  {item.void ? `${item.desc} [VOID]` : item.hold ? `${item.desc} [HOLD]` : item.desc}
                </td>
                <td className="p-2 text-center">{item.drawingNo}</td>
                <td className="p-2 text-center">{item.rev}</td>
                <td className="p-2 text-center">{item.dateSentForApproval}</td>
                <td className="p-2 text-center">{item.dateReceivedBFA}</td>
                <td className="p-2 text-center">{item.dateSentForFab}</td>
                <td className="p-2">
                  {item.remark || "-"}
                </td>
                <td className="p-2 text-center">{item.detailer}</td>
                <td className="p-2 text-center">{item.checker}</td>
                <td className="p-2 text-center">{item.sheetSize}</td>
                <td className="p-2 text-center">{item.itemQty}</td>
                <td className="p-2 text-center">{item.finish}</td>
                <td className="p-2 text-center">
                  {item.attachedPdfs && item.attachedPdfs.length > 0 ? (
                    <span
                      className="text-blue-500 underline cursor-pointer"
                      onClick={() => handleViewAttachment(item)}
                    >
                      View
                    </span>
                  ) : (
                    ""
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Checkboxes */}
      <div className="flex flex-wrap items-center gap-4 text-sm mt-4">
        <label className="flex items-center gap-1">
          <input
            type="checkbox"
            onChange={(e) =>
              e.target.checked
                ? generateLogName("transmittal")
                : clearLogName("transmittal")
            }
          />{" "}
          Transmittal Log
        </label>
        <label className="flex items-center gap-1">
          <input
            type="checkbox"
            onChange={(e) =>
              e.target.checked
                ? generateLogName("submittal")
                : clearLogName("submittal")
            }
          />{" "}
          Submittal Log
        </label>
        <label className="flex items-center gap-1">
          <input
            type="checkbox"
            onChange={(e) =>
              e.target.checked
                ? generateLogName("complete")
                : clearLogName("complete")
            }
          />{" "}
          Complete Log
        </label>
      </div>

      {/* Email Section */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mt-4">
        <div className="md:col-span-1">
          <label className="text-sm font-semibold">
            TO (Auto-fetched - TL & Client PM):
          </label>
          <div
            className="w-full border p-2 rounded bg-gray-100 flex flex-wrap gap-1 min-h-[42px]"
            title="Automatically populated from project's TL and Client PM email addresses. Click x to exclude someone from this submittal's email."
          >
            {String(autoToEmails || "")
              .split(";")
              .map((e) => e.trim())
              .filter(Boolean).length === 0 && (
              <span className="text-sm text-gray-400">
                Auto-fetched from project
              </span>
            )}
            {String(autoToEmails || "")
              .split(";")
              .map((e) => e.trim())
              .filter(Boolean)
              .map((email) => (
                <span
                  key={email}
                  className="inline-flex items-center gap-1 bg-white border rounded px-2 py-0.5 text-xs"
                >
                  {email}
                  <button
                    type="button"
                    onClick={() => removeToEmail(email)}
                    className="text-red-600 hover:text-red-800 font-bold leading-none"
                    title={`Remove ${email} from TO`}
                  >
                    ×
                  </button>
                </span>
              ))}
          </div>
          <label className="text-sm mt-2 block">
            CC (Optional - Additional Recipients):
          </label>
          <input
            value={ccEmails}
            onChange={(e) => setCcEmails(e.target.value)}
            className="w-full border p-2 rounded"
            placeholder="email1@example.com; email2@example.com"
          />
          <div className="relative mt-1">
            <button
              type="button"
              className="text-xs border rounded px-2 py-1 bg-gray-50 hover:bg-gray-100"
              onClick={() => setShowCcPmDropdown((v) => !v)}
              disabled={!clientPmOptions.filter((pm) => !isAlreadyInTo(pm.email)).length}
              title="Add other Client PMs of this client to CC"
            >
              + Add Client PM to CC{" "}
              {clientPmOptions.filter((pm) => !isAlreadyInTo(pm.email)).length
                ? `(${clientPmOptions.filter((pm) => !isAlreadyInTo(pm.email)).length})`
                : ""}
            </button>
            {showCcPmDropdown && clientPmOptions.length > 0 && (
              <div className="absolute z-20 mt-1 w-full max-h-48 overflow-auto border rounded bg-white shadow-lg text-sm">
                {clientPmOptions
                  .filter((pm) => !isAlreadyInTo(pm.email))
                  .map((pm) => (
                    <label
                      key={pm.id}
                      className="flex items-center gap-2 px-2 py-1 hover:bg-gray-50 cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        checked={isCcPmSelected(pm.email)}
                        onChange={() => toggleCcPm(pm.email)}
                      />
                      <span className="truncate">
                        {pm.name || pm.email}{" "}
                        <span className="text-gray-500">({pm.email})</span>
                      </span>
                    </label>
                  ))}
              </div>
            )}
          </div>
        </div>
        <div className="md:col-span-2 grid grid-cols-1 gap-4">
          <div>
            <label className="text-sm flex items-center gap-2">
              <input
                type="checkbox"
                className="h-4 w-4"
                checked={sendEmail}
                onChange={(e) => setSendEmail(e.target.checked)}
              />
              Send Email on Publish
            </label>
          </div>
          <div>
            <label className="text-sm flex items-center gap-2">
              <input
                type="checkbox"
                className="h-4 w-4"
                checked={useCustomSubject}
                onChange={(e) => {
                  setUseCustomSubject(e.target.checked);
                  if (e.target.checked) {
                    const fabricatorJobNo = jobNoRef.current?.value || '';
                    const template = `${fabricatorJobNo} - ${projectName}`;
                    setEmailSubject(template);
                  }
                }}
                disabled={!sendEmail}
              />
              Use custom subject
            </label>
            <input
              value={emailSubject}
              onChange={(e) => setEmailSubject(e.target.value)}
              className="w-full border p-2 rounded mt-1 disabled:bg-gray-100 disabled:cursor-not-allowed"
              placeholder="Enter custom email subject (optional)"
              disabled={!useCustomSubject || !sendEmail}
            />
          </div>
          <div>
            <label className="text-sm">Body</label>
            <textarea
              value={emailBody}
              onChange={(e) => setEmailBody(e.target.value)}
              className="w-full border p-2 rounded min-h-[120px]"
              placeholder="Write your email message here..."
            />
          </div>
        </div>
      </div>

      {/* Buttons */}
      <div className="mt-4 flex gap-2 flex-wrap">
        <button
          onClick={async () => {
            setIsPublishing(true);
            await handlePublish();
          }}
          className="bg-teal-800 text-white px-4 py-2 rounded text-sm hover:bg-teal-900"
          disabled={isPublishing}
        >
          {isPublishing ? "Publishing..." : "Publish"}
        </button>
        
        <button
          className="bg-teal-800 text-white px-4 py-2 rounded text-sm hover:bg-teal-900 disabled:opacity-50 disabled:cursor-not-allowed"
          onClick={handleDownload}
          disabled={
            !tableDrawings.some(
              (d) => Array.isArray(d.attachedPdfs) && d.attachedPdfs.length > 0
            ) &&
            !Array.isArray(approvedExtras)?.length &&
            !Array.isArray(approvedModels)?.length
          }
          title={
            !tableDrawings.some(
              (d) => Array.isArray(d.attachedPdfs) && d.attachedPdfs.length > 0
            ) &&
            !Array.isArray(approvedExtras)?.length &&
            !Array.isArray(approvedModels)?.length
              ? "Attach at least one drawing or approved attachment first"
              : undefined
          }
        >
          Download
        </button>

        <button
          className="bg-red-600 text-white px-4 py-2 rounded hover:bg-red-700"
          onClick={() =>
            router.push(
              "/dashboard/project/project/publish_drawings/hybrid_publish_drawings"
            )
          }
        >
          Back For Correction
        </button>
      </div>

      {/* Enhanced Progress UI for Publish */}
      {isPublishing && (
        <div className="mt-4 p-4 bg-gray-50 rounded-lg border">
          <div className="flex items-center justify-between mb-2">
            <span className="text-sm font-medium text-gray-700 flex items-center gap-2">
              {uploadPhase === "processing" ? <><Loader2 className="animate-spin w-4 h-4" /> Processing...</> :
               uploadPhase === "uploading" ? <><Upload className="w-4 h-4" /> Uploading Files</> :
               <><Zap className="w-4 h-4" /> Publishing</>}
            </span>
            <span className="text-sm text-gray-600">
              {uploadPhase === "uploading" && totalFiles > 0 ? 
                `${currentFileIndex}/${totalFiles} files` : 
                `${uploadProgress}%`}
            </span>
          </div>
          
          {uploadPhase === "processing" ? (
            <div className="w-full bg-gray-200 rounded-full h-2 overflow-hidden">
              <div className="h-2 w-full bg-gradient-to-r from-blue-300 via-blue-500 to-blue-300 animate-pulse"></div>
            </div>
          ) : (
            <div className="w-full bg-gray-200 rounded-full h-2">
              <div
                className="bg-blue-500 h-2 rounded-full transition-all duration-300"
                style={{ width: `${uploadProgress}%` }}
              ></div>
            </div>
          )}
          
          {uploadPhase === "uploading" && uploadJobs.length > 0 && (
            <div className="mt-2 space-y-1">
              {uploadJobs.slice(-3).map((job) => (
                <div key={job.jobId} className="flex items-center justify-between text-xs">
                  <span className="truncate flex-1 mr-2">{job.fileName}</span>
                  <span className={`px-2 py-1 rounded text-xs ${
                    job.status === 'succeeded' ? 'bg-green-100 text-green-700' :
                    job.status === 'running' ? 'bg-blue-100 text-blue-700' :
                    job.status === 'failed' ? 'bg-red-100 text-red-700' :
                    'bg-gray-100 text-gray-700'
                  }`}>
                    {job.status === 'succeeded' ? <CheckCircle2 className="w-3.5 h-3.5" /> :
                     job.status === 'running' ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> :
                     job.status === 'failed' ? <XCircle className="w-3.5 h-3.5" /> :
                     <Clock className="w-3.5 h-3.5" />}
                  </span>
                </div>
              ))}
              {uploadJobs.length > 3 && (
                <div className="text-xs text-gray-500 text-center">
                  +{uploadJobs.length - 3} more files...
                </div>
              )}
            </div>
          )}
          
          <div className="text-xs text-gray-600 mt-2">
            {uploadPhase === "processing" ? "Preparing files and saving records..." :
             uploadPhase === "uploading" ? "Uploading files to cloud storage..." :
             "Please wait while we process your request..."}
          </div>
        </div>
      )}

      {/* Publish confirmation modal (printable) */}
      {showPublishModal && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex justify-center items-center z-50">
          <div className="bg-white border rounded-md w-[600px] p-4 shadow-lg relative">
            <button
              onClick={handleClosePublishModal}
              className="absolute top-0 right-0 bg-red-600 text-white px-2 py-1 text-xs rounded-bl-md"
            >
              ✕
            </button>
            <h2 className="font-bold mb-2">Publish Result</h2>
            {publishResult?.success ? (
              <div className="space-y-3">
                <div className="flex items-center gap-2">
                  <span className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-green-100 text-green-700">
                    ✓
                  </span>
                  <p className="font-medium text-green-700">
                    Publish succeeded
                  </p>
                </div>
                <div className="border rounded-md overflow-hidden">
                  <div className="bg-gray-50 px-3 py-2 text-sm font-medium">
                    Summary
                  </div>
                  <div className="p-3 text-sm">
                    <div className="grid grid-cols-2 gap-y-2">
                      <div className="text-gray-500">Name</div>
                      <div
                        className="font-medium truncate"
                        title={
                          publishResult?.summary?.name ||
                          publishResult?.data?.record?.fileName
                        }
                      >
                        {publishResult?.summary?.name ||
                          publishResult?.data?.record?.fileName ||
                          "-"}
                      </div>
                      <div className="text-gray-500">Client ID</div>
                      <div className="font-medium">
                        {publishResult?.summary?.clientId ?? "-"}
                      </div>
                      <div className="text-gray-500">Project ID</div>
                      <div className="font-medium">
                        {publishResult?.summary?.projectId ?? "-"}
                      </div>
                      <div className="text-gray-500">Upload time</div>
                      <div className="font-medium">
                        {publishResult?.summary?.uploadTime
                          ? new Date(
                              publishResult.summary.uploadTime
                            ).toLocaleString()
                          : "-"}
                      </div>
                    </div>
                    {publishResult?.data?.record?.storagePath && (
                      <div className="mt-3 text-xs text-gray-500">
                        <span className="mr-1">Storage:</span>
                        <span className="font-mono break-all">
                          {publishResult.data.record.storagePath}
                        </span>
                      </div>
                    )}
                  </div>
                </div>
                {publishResult?.email && (
                  <div className="mt-1 text-sm">
                    {publishResult.email.sent ? (
                      <p className="text-green-700">
                        Email: Sent to {publishResult.email.to || 0}{" "}
                        recipient(s).
                      </p>
                    ) : (
                      <p className="text-red-700">
                        Email: Failed
                        {publishResult.email.error
                          ? ` — ${publishResult.email.error}`
                          : ""}
                      </p>
                    )}
                  </div>
                )}
              </div>
            ) : (
              <div>
                <p className="mb-2 text-red-600">Publish failed.</p>
                <pre className="text-xs bg-gray-100 p-2 rounded">
                  {publishResult?.error}
                </pre>
                {publishResult?.email && (
                  <div className="mt-3 text-sm">
                    {publishResult.email.sent ? (
                      <p className="text-green-700">
                        Email: Sent to {publishResult.email.to || 0}{" "}
                        recipient(s).
                      </p>
                    ) : (
                      <p className="text-red-700">
                        Email: Failed
                        {publishResult.email.error
                          ? ` — ${publishResult.email.error}`
                          : ""}
                      </p>
                    )}
                  </div>
                )}
              </div>
            )}
            <div className="flex justify-end gap-2 mt-4">
              <button
                onClick={() => window.print()}
                className="bg-blue-700 text-white px-4 py-1 text-sm rounded"
              >
                Print
              </button>
              <button
                onClick={handleClosePublishModal}
                className="bg-gray-400 text-white px-4 py-1 text-sm rounded"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Attachment Modal */}
      {showModal && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex justify-center items-center z-50">
          <div className="bg-white border rounded-md w-[600px] p-4 shadow-lg relative">
            <button
              onClick={closeModal}
              className="absolute top-0 right-0 bg-red-600 text-white px-2 py-1 text-xs rounded-bl-md"
            >
              ✕
            </button>
            <h2 className="font-bold mb-2">
              Attachments for Drawing {modalDrawingNo}
            </h2>
            <table className="w-full border">
              <thead>
                <tr className="bg-cyan-800 text-white text-sm">
                  <th className="p-2 text-left font-semibold">Name</th>
                  <th className="p-2 text-left font-semibold">Download</th>
                </tr>
              </thead>
              <tbody>
                {modalFiles.map((file, idx) => (
                  <tr key={file.name || idx} className="border-t text-sm">
                    <td className="p-2">{file.name}</td>
                    <td className="p-2">
                      <button
                        className="text-blue-600 underline"
                        onClick={() => {
                          const blobOrFile = file.file || file;
                          if (blobOrFile) {
                            const url = URL.createObjectURL(blobOrFile);
                            const a = document.createElement("a");
                            a.href = url;
                            a.download = file.name;
                            document.body.appendChild(a);
                            a.click();
                            document.body.removeChild(a);
                            URL.revokeObjectURL(url);
                          }
                        }}
                      >
                        Download
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="flex justify-end mt-4">
              <button
                onClick={closeModal}
                className="bg-gray-400 text-white px-4 py-1 text-sm rounded"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default TransmittalForm;
