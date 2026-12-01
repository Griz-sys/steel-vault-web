"use client";

import React, { useState, useRef, useCallback, useMemo } from "react";
import { useRouter } from "@/lib/navigation";
import useDrawingStore from "../../../stores/useDrawingStore";
import * as XLSX from "xlsx";
import JSZip from "jszip";
import { saveAs } from "file-saver";
import { Loader2 } from "lucide-react";

/* ================= Helpers & Constants (plain JS, no TS types) ================= */

const safeArr = (v) => (Array.isArray(v) ? v : []);

// Browser-safe ArrayBuffer → base64
const toBase64 = (arrayBuffer) => {
  try {
    // Prefer Buffer when available (Next.js/webpack may polyfill)
    if (typeof Buffer !== "undefined") {
      return Buffer.from(arrayBuffer).toString("base64");
    }
  } catch {}
  // Fallback: convert ArrayBuffer to binary string then btoa
  const bytes = new Uint8Array(arrayBuffer);
  let binary = "";
  const chunkSize = 0x8000; // avoid call stack limits
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode.apply(null, chunk);
  }
  return btoa(binary);
};

// Robust matcher: does a project belong to a given client id?
// Checks multiple common field variants to be resilient to schema drift.
const matchesClient = (proj, clientId) => {
  if (!proj) return false;
  const cid = String(clientId ?? "");
  if (!cid) return false;
  const cand = [
    proj.clientId,
    proj?.client?.id,
    proj.ownerId,
    // tolerate legacy/variant field names
    proj.client_id,
    proj.clientID,
    proj.clientid,
    proj.customerId,
    proj.owner_id,
    proj.ClientId,
    proj.ClientID,
    proj?.Client?.id,
  ];
  return cand.some((v) => v != null && String(v) === cid);
};

// Tiny info popover – same UX as Code #1
const InfoPopover = ({ title = "Info", children }) => {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);

  React.useEffect(() => {
    const onDocClick = (e) => {
      if (!ref.current) return;
      if (!ref.current.contains(e.target)) setOpen(false);
    };
    const onKey = (e) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDocClick);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDocClick);
      document.removeEventListener("keydown", onKey);
    };
  }, []);

  return (
    <div className="relative inline-block align-middle" ref={ref}>
      <button
        type="button"
        aria-label={`${title} help`}
        onClick={() => setOpen((v) => !v)}
        className="ml-2 inline-flex h-5 w-5 items-center justify-center rounded-full border border-gray-300 bg-white text-[11px] font-bold text-gray-700 hover:bg-gray-50 focus:outline-none focus:ring-2 focus:ring-teal-600"
        title={title}
      >
        i
      </button>
      {open && (
        <div className="absolute z-30 mt-2 w-80 max-w-[80vw] rounded-md border border-gray-200 bg-white text-gray-800 shadow-lg top-full left-0">
          <div className="absolute -top-1.5 left-4 h-3 w-3 rotate-45 bg-white border-l border-t border-gray-200" />
          <div className="p-3 text-xs leading-relaxed">
            <div className="mb-1 font-semibold">{title}</div>
            <div className="text-gray-700">{children}</div>
          </div>
        </div>
      )}
    </div>
  );
};

const formatOptions = [
  "Project-Drg-Revision",
  "Drg-Revision",
  "Drg",
  "Project-Drg(Revision)",
  "Project_Drg_Revision",
  "Drg_Revision",
  "Project_Drg(Revision)",
  "%Drg%#Revision#",
];

const formatRegexMap = {
  "Project-Drg-Revision": /^[\w\d]+-[\w\d]+-[\w\d]+\.pdf$/i,
  "Drg-Revision": /^[\w\d]+-[\w\d]+\.pdf$/i,
  Drg: /^[\w\d]+\.pdf$/i,
  "Project-Drg(Revision)": /^[\w\d]+-[\w\d]+\([\w\d]+\)\.pdf$/i,
  Project_Drg_Revision: /^[\w\d]+_[\w\d]+_[\w\d]+\.pdf$/i,
  Drg_Revision: /^[\w\d]+_[\w\d]+\.pdf$/i,
  "Project_Drg(Revision)": /^[\w\d]+_[\w\d]+\([\w\d]+\)\.pdf$/i,
  "%Drg%#Revision#": /^.+#.+#\.pdf$/i,
};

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
// Normalize category to canonical A/G/W when possible; otherwise empty or first letter uppercased
const normalizeCategory = (cat) => {
  const c = String(cat || "")
    .trim()
    .toUpperCase();
  if (!c) return "";
  // direct A/G/W
  if (c === "A" || c === "G" || c === "W") return c;
  // common synonyms
  if (c.startsWith("SHOP") || c === "S") return "A";
  if (
    c.startsWith("ERECTION") ||
    c === "E" ||
    c === "GA" ||
    c.includes("GENERAL")
  )
    return "G";
  if (c.includes("PART") || c.includes("COMPONENT") || c === "P") return "W";
  // fallback
  return c[0] || "";
};
const normalizeDrawingKey = (drgNo, cat) => {
  const normDr = stripFrTrSuffix(normalizeToken(drgNo));
  const normCat = normalizeCategory(cat);
  return { normDr, normCat, key: `${normDr}::${normCat}` };
};
const getLeadingToken = (name) => {
  const base = String(name || "");
  const start = base.search(/[A-Za-z0-9]/);
  if (start === -1) return "";
  let end = start;
  while (end < base.length && /[A-Za-z0-9]/.test(base[end])) end++;
  return base.slice(start, end).trim();
};

// Attach-conflict rule: prefer a trailing "-R<number>" / "_R<number>" style suffix, otherwise
// fall back to the last alphabetic character in the filename as the revision.
// Examples:
//   701FR7-R0.pdf  -> "0"
//   701FR7-R1.pdf  -> "1"
//   701FR7-A.pdf   -> "A"
//   CF1_RA [VOID].pdf -> "A" (ignores bracket content)
//   c1_R2 [PART].pdf -> "2" (ignores bracket content)
const extractRevisionFromFileName = (fileName) => {
  if (!fileName) return null;
  const base = fileName.replace(/\.[^.]+$/i, "");

  // First, remove everything inside brackets [] and trim spaces
  const cleanBase = base.replace(/\[.*?\]/g, "").trim();

  // Handle common shop-drawing pattern: "-R0", "-R1", etc. at the end
  const rNumericMatch = cleanBase.match(/[-_]R(\d+)\s*$/i);
  if (rNumericMatch) {
    // Use just the numeric portion so it matches Excel rev values like "0", "1", ...
    return rNumericMatch[1];
  }

  // Fallback: scan from end to find the last alphabetic character
  for (let i = cleanBase.length - 1; i >= 0; i--) {
    const ch = cleanBase[i];
    if ((ch >= "A" && ch <= "Z") || (ch >= "a" && ch <= "z")) {
      return ch.toUpperCase();
    }
  }

  return null; // no revision found
};

// Compare Excel rev (cell) to the extracted revision from filename; only this rule affects attach conflict
const checkRevisionMatch = (drawingRev, fileName) => {
  const revCellRaw = (drawingRev ?? "").toString().trim();
  const revCell = revCellRaw === "-" ? "" : revCellRaw;
  const lastAlpha = extractRevisionFromFileName(fileName);
  // If neither has a revision, it's fine
  if (!revCell && lastAlpha == null) return true;
  // If one is missing, mismatch
  if (!!revCell !== (lastAlpha != null)) return false;
  // Case-insensitive letter compare (Excel rev may be letter)
  return (
    String(revCell).trim().toUpperCase() ===
    String(lastAlpha).trim().toUpperCase()
  );
};

/* ================= Component ================= */

const PublishDrawing = () => {
  const router = useRouter();
  const {
    setProjectDetails,
    setSelectedClientId: setStoreSelectedClientId,
    setSelectedProjectId,
    setSelectedPackage,
    setApprovedDrawings,
    setApprovedExtras,
    setApprovedModels,
    setDrawings,
    setExtras,
    setModels,
    drawings,
    extras,
    models,
    projectNo,
    projectName,
    selectedClientId: storeClientId,
    selectedProjectId: storeProjectId,
    selectedPackageId: storePackageId,
  } = useDrawingStore();

  // Project name / SOL job no read from the uploaded Excel's info block, so
  // it can be cross-checked against the currently selected project.
  const [excelProjectName, setExcelProjectName] = useState("");
  const [excelSolJobNo, setExcelSolJobNo] = useState("");

  // Local/UI state — seed from store so selections survive back-navigation
  const [uploadedExcelFiles, setUploadedExcelFiles] = useState([]); // keep File[] for ZIP
  const [activeTab, setActiveTab] = useState("Drawings");
  const [excelFileData, setExcelFileData] = useState([]);
  const [excelProcessing, setExcelProcessing] = useState(false); // Track Excel processing state
  const [selectedExcelFileName, setSelectedExcelFileName] = useState(""); // Display selected file name
  const [excelProcessingStatus, setExcelProcessingStatus] = useState(""); // Status message
  const [projects, setProjects] = useState([]);
  const [allProjects, setAllProjects] = useState([]);
  const [baseProjects, setBaseProjects] = useState([]); // allowed projects for current user
  const [loadingProjects, setLoadingProjects] = useState(false);
  const [clients, setClients] = useState([]);
  const [loadingClients, setLoadingClients] = useState(false);
  const [user, setUser] = useState(null);
  const [selectedClientId, setSelectedClientId] = useState(() => storeClientId ?? null);
  const [selectedProjectId, setLocalSelectedProjectId] = useState(() => storeProjectId ?? null);
  const [packages, setPackages] = useState([]);
  const [selectedPackageId, setSelectedPackageId] = useState(() => storePackageId != null ? String(storePackageId) : "");
  const [showManagePackages, setShowManagePackages] = useState(false);

  // Previous submissions (per package) UI state
  const [prevOpen, setPrevOpen] = useState(false);
  const [prevLoading, setPrevLoading] = useState(false);
  const [prevError, setPrevError] = useState("");
  const [prevRows, setPrevRows] = useState([]);
  // Map of previous revisions for current package: key `${drawingNo}::${category}` -> revision
  const [prevRevMap, setPrevRevMap] = useState({});
  const [prevRevLoading, setPrevRevLoading] = useState(false);
  const [prevRevError, setPrevRevError] = useState("");
  const [prevRevHasFetched, setPrevRevHasFetched] = useState(false);

  // Fetch previous revisions for selected project/package and build a map
  React.useEffect(() => {
    let cancelled = false;
    const load = async () => {
      if (!selectedProjectId || !selectedPackageId) {
        setPrevRevMap({});
        setPrevRevError("");
        setPrevRevHasFetched(false);
        return;
      }
      setPrevRevLoading(true);
      setPrevRevError("");
      setPrevRevHasFetched(false);
      try {
        // Enqueue a validate-conflicts job which returns prevRevMap and rows when fetchAll=true
        const payload = {
          projectId: Number(selectedProjectId),
          packageId: Number(selectedPackageId),
          fetchAll: true,
        };
        const enq = await fetch("/api/jobs/enqueue", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ type: "validate-conflicts", payload }),
        });
        if (!enq.ok)
          throw new Error(
            `Failed to enqueue validate-conflicts (${enq.status})`
          );
        const { jobId } = await enq.json();
        let jobRes = null;
        // Poll for up to 60 seconds. Accept response shaped either `{ job }` or top-level job.
        for (let i = 0; i < 60; i++) {
          if (cancelled) break;
          await new Promise((r) => setTimeout(r, 1000));
          const s = await fetch(`/api/jobs/${jobId}`);
          if (!s.ok) continue;
          const j = await s.json();
          const job = j && j.job ? j.job : j;
          if (!job) continue;
          if (job.status === "succeeded") {
            jobRes = job;
            break;
          }
          if (job.status === "failed")
            throw new Error("validate-conflicts job failed");
        }
        if (!jobRes || !jobRes.result)
          throw new Error("validate-conflicts job timed out");
        const prev = jobRes.result.prevRevMap || {};
        const rows = Array.isArray(jobRes.result.rows)
          ? jobRes.result.rows
          : [];
        if (!cancelled) {
          setPrevRows(rows);
          setPrevRevMap(prev);
        }
      } catch (e) {
        if (!cancelled)
          setPrevRevError(e?.message || "Failed loading previous revisions");
      } finally {
        if (!cancelled) {
          setPrevRevLoading(false);
          setPrevRevHasFetched(true);
        }
      }
    };
    load();
    return () => {
      cancelled = true;
    };
  }, [selectedProjectId, selectedPackageId, drawings]);

  const [selectedRows, setSelectedRows] = useState(new Set()); // drawings table
  const [selectedAttachmentRows, setSelectedAttachmentRows] = useState(
    new Set()
  ); // attachments (extras + models)

  const [showModal, setShowModal] = useState(false);
  const [modalFiles, setModalFiles] = useState([]);
  const [modalDrawingId, setModalDrawingId] = useState(null);
  const [selectedModalFiles, setSelectedModalFiles] = useState(new Set());

  const [drawingExtras, setDrawingExtras] = useState([]); // history of matched PDFs
  const [selectedFormat, setSelectedFormat] = useState("");
  const [pendingExtraFiles, setPendingExtraFiles] = useState([]); // PDFs to attach to drawings

  const [pendingAttachments, setPendingAttachments] = useState([]); // staged Extras/3D (no cloud here)

  // Refs
  const excelInputRef = useRef(null);
  const pdfDrawingsInputRef = useRef(null);
  const attachmentsUploadRef = useRef(null);
  const pollTimersRef = useRef(new Set());

  // Cleanup any pending poll timers on unmount
  React.useEffect(() => {
    return () => {
      try {
        const timers = pollTimersRef.current;
        if (timers && timers.size) {
          timers.forEach((id) => clearTimeout(id));
          timers.clear()
        }
      } catch {}
    };
  }, []);

  // Strict step-order guards
  const canSelectProject =
    selectedClientId != null && String(selectedClientId) !== "";
  const canSelectPackage = !!selectedProjectId;
  const canUploadExcel = canSelectPackage; // require client + project + package before Excel
  const canAttachPDF =
    canSelectPackage && Array.isArray(drawings) && drawings.length > 0; // require drawings added from Excel

  /* ====== DrgNo variants map for matching ====== */
  const drgNoMap = useMemo(() => {
    const map = {};
    const list = Array.isArray(drawings) ? drawings : [];
    for (const row of list) {
      const raw = row?.drgNo;
      if (raw == null) continue;
      const base = String(raw).trim();
      if (!base || base === "-" || base.toLowerCase() === "na") continue;
      const variants = [
        normalizeToken(base),
        normalizeToken(base.replace(/[^\w\d]/g, "")),
        normalizeToken(base.replace(/[\s_-]/g, "")),
      ];
      for (const v of variants) {
        if (!v) continue;
        if (!map[v]) map[v] = [];
        map[v].push(row);
      }
    }
    return map;
  }, [drawings]);

  const inferCategoryFromFilename = useCallback((name) => {
    const n = String(name || "").toLowerCase();
    if (/(\bmain\s*part\b|\bpart\b|\bcomponent\b|\bprt\b)/i.test(n)) return "W"; // Part
    if (/(\berection\b|\bga\b|general\s*arrangement|\begd\b)/i.test(n))
      return "G"; // Erection
    return "A"; // Shop
  }, []);

  const resolveRowForToken = useCallback(
    (token, fileName) => {
      if (!token) return null;
      const candidates = drgNoMap[token];
      if (!candidates || candidates.length === 0) return null;
      if (candidates.length === 1) return candidates[0];

      const preferredCat = inferCategoryFromFilename(fileName);
      const orderFor = (pref) =>
        pref === "W"
          ? ["W", "A", "G"]
          : pref === "G"
          ? ["G", "A", "W"]
          : ["A", "W", "G"];
      const order = orderFor(preferredCat);
      const catOf = (row) =>
        String(row?.category || "")
          .trim()
          .toUpperCase();

      const grouped = candidates.reduce((acc, r) => {
        const c = catOf(r) || "";
        (acc[c] ||= []).push(r);
        return acc;
      }, {});

      for (const c of order) {
        if (grouped[c] && grouped[c].length) {
          const without = grouped[c].find(
            (r) => !Array.isArray(r.attachedPdfs) || r.attachedPdfs.length === 0
          );
          return without || grouped[c][0];
        }
      }
      const withoutAny = candidates.find(
        (r) => !Array.isArray(r.attachedPdfs) || r.attachedPdfs.length === 0
      );
      return withoutAny || candidates[0];
    },
    [drgNoMap, inferCategoryFromFilename]
  );

  const attachmentStats = useMemo(() => {
    const list = Array.isArray(drawings) ? drawings : [];
    const total = list.length;
    let attached = 0;
    for (const d of list) {
      if (Array.isArray(d.attachedPdfs) && d.attachedPdfs.length > 0)
        attached++;
    }
    const missing = Math.max(total - attached, 0);
    return { attached, total, missing };
  }, [drawings]);

  /* ====== Revision sequence validation (client-side only, using Rev column) ====== */
  const revisionConflicts = useMemo(() => {
    // If we're expecting DB previous revisions, wait until they load to avoid false warnings
    if (
      selectedProjectId &&
      selectedPackageId &&
      (prevRevLoading || !prevRevHasFetched)
    ) {
      return new Map();
    }
    // Group rows by normalized DrgNo
    const byDrg = new Map();
    safeArr(drawings).forEach((row) => {
      const key = normalizeToken(row?.drgNo || "");
      if (!key) return;
      if (!byDrg.has(key)) byDrg.set(key, []);
      byDrg.get(key).push(row);
    });

    const conflicts = new Map(); // rowId -> message

    const isLetter = (r) => /^[A-Za-z]$/.test(String(r || "").trim());
    const isNumber = (r) => /^\d+$/.test(String(r || "").trim());

    for (const [, rows] of byDrg.entries()) {
      // Collect existing revisions in this batch (letters and numbers)
      const letterSet = new Set();
      const numberSet = new Set();
      rows.forEach((r) => {
        const rev = String(r?.rev ?? "").trim();
        if (!rev || rev === "-") return;
        if (isLetter(rev)) letterSet.add(rev.toUpperCase());
        else if (isNumber(rev)) numberSet.add(rev);
      });

      rows.forEach((r) => {
        const revRaw = String(r?.rev ?? "").trim();
        const id = r?.id;
        if (!id) return;
        if (!revRaw || revRaw === "-") return; // no revision -> no conflict

        const dr = r?.drgNo ?? r?.drawingNo;
        const catRaw = r?.category ?? "";
        const { normDr, normCat } = normalizeDrawingKey(dr, catRaw);
        const prevDb =
          prevRevMap?.[`${normDr}::${normCat}`] ?? prevRevMap?.[normDr] ?? "";
        // If we rely on DB history, but it's not loaded, skip conflicts.
        if (
          selectedProjectId &&
          selectedPackageId &&
          (prevRevLoading || !prevRevHasFetched)
        )
          return;

        const revU = revRaw.toUpperCase();
        if (isLetter(revRaw)) {
          if (prevDb && /^[A-Za-z]$/.test(String(prevDb))) {
            // DB prev exists and is a letter: require immediate next
            const prevU = String(prevDb).trim().toUpperCase();
            // Same revision as what's already published: flag as a conflict
            // instead of silently skipping, so the user notices the re-upload.
            if (revU === prevU) {
              conflicts.set(id, `Revision '${revU}' has already been uploaded`);
              return;
            }
            if (revU.charCodeAt(0) !== prevU.charCodeAt(0) + 1) {
              conflicts.set(
                id,
                `Invalid progression from '${prevU}' to '${revU}'`
              );
            }
            return; // handled via DB
          }
          // No DB prev: validate within-batch minimal continuity
          if (revU === "A") return; // first allowed
          const prevLetter = String.fromCharCode(revU.charCodeAt(0) - 1);
          if (!letterSet.has(prevLetter)) {
            conflicts.set(
              id,
              `Missing previous revision ${prevLetter} before ${revU}`
            );
          }
        } else if (isNumber(revRaw)) {
          if (prevDb && /^\d+$/.test(String(prevDb))) {
            const prevNum = Number(prevDb);
            const curNum = Number(revRaw);
            // Same revision as what's already published: flag as a conflict
            // instead of silently skipping, so the user notices the re-upload.
            if (curNum === prevNum) {
              conflicts.set(id, `Revision '${revRaw}' has already been uploaded`);
              return;
            }
            if (curNum !== prevNum + 1) {
              conflicts.set(
                id,
                `Invalid progression from '${prevDb}' to '${revRaw}'`
              );
            }
            return; // handled via DB
          }
          // No DB prev: allow 0 or 1 as starting point; otherwise ensure immediate previous number exists in batch
          const curNum = Number(revRaw);
          if (curNum === 0 || curNum === 1) return;
          if (!numberSet.has(String(curNum - 1))) {
            conflicts.set(
              id,
              `Missing previous revision ${curNum - 1} before ${curNum}`
            );
          }
        } else {
          // Unknown format – flag softly
          conflicts.set(id, `Unrecognized revision '${revRaw}'`);
        }
      });
    }

    // Also compare against previous revision from DB for selected package (normalized DrgNo + category)
    const isValidStep = (prev, next) => {
      const p = (prev ?? "").toString().trim();
      const n = (next ?? "").toString().trim();

      // No information provided
      if (!p && !n) return true;

      // Starting a new sequence with a first revision
      if (!p && n)
        return (
          n.toUpperCase() === "A" ||
          (isNumber(n) && (Number(n) === 0 || Number(n) === 1))
        );

      // No new revision supplied – don't treat as conflict here
      if (p && !n) return true;

      // Identical from/to means this exact revision was already published;
      // flag it as a conflict so the re-upload doesn't pass silently.
      if (p && n && p === n) {
        return false;
      }

      // Normal progression rules
      if (isLetter(p) && isLetter(n))
        return (
          n.toUpperCase().charCodeAt(0) === p.toUpperCase().charCodeAt(0) + 1
        );
      if (isNumber(p) && isNumber(n)) return Number(n) === Number(p) + 1;

      // If formats differ, don't flag as conflict here
      return true;
    };
    safeArr(drawings).forEach((row) => {
      if (!row?.id) return;
      const dr = row?.drgNo ?? row?.drawingNo;
      if (!dr) return;
      const catKeyRaw = row?.category ?? "";
      const { normDr, normCat } = normalizeDrawingKey(dr, catKeyRaw);
      const prev =
        prevRevMap?.[`${normDr}::${normCat}`] ?? prevRevMap?.[normDr] ?? "";
      const next = row?.rev ?? "";
      if (!conflicts.has(row.id) && !isValidStep(prev, next)) {
        const isSameRevision =
          prev && next && String(prev).trim() === String(next).trim();
        conflicts.set(
          row.id,
          isSameRevision
            ? `Revision '${next}' has already been uploaded`
            : `Invalid progression from '${prev || "-"}' to '${next || "-"}'`
        );
      }
    });

    return conflicts; // Map of id -> message
  }, [
    drawings,
    prevRevMap,
    prevRevLoading,
    prevRevHasFetched,
    selectedProjectId,
    selectedPackageId,
  ]);

  /* ====== Project pickers (same as Code #1) ====== */
  const handleProjectChange = useCallback(
    (e) => {
      const selectedRaw = e.target.value;
      // Resolve selected project by matching against both projectNo and id (string/number tolerant)
      const selectedProject =
        projects.find(
          (p) =>
            String(p?.projectNo ?? "") === String(selectedRaw) ||
            String(p?.id ?? "") === String(selectedRaw)
        ) || null;

      // Update global store display fields
      useDrawingStore.setState({
        projectNo: selectedProject
          ? selectedProject.projectNo ?? selectedProject.id
          : selectedRaw,
        projectName: selectedProject
          ? selectedProject.name || selectedProject.projectName || ""
          : "",
      });

      // Resolve numeric project id
      const pidNum =
        selectedProject && selectedProject.id != null
          ? Number(selectedProject.id)
          : NaN;
      const pid = Number.isFinite(pidNum) ? pidNum : null;
      setLocalSelectedProjectId(pid);
      setSelectedProjectId(pid || null);

      // Load packages for this project
      if (pid) {
        fetch(`/api/packages?projectId=${pid}`)
          .then((r) => (r.ok ? r.json() : []))
          .then((arr) => setPackages(Array.isArray(arr) ? arr : []))
          .catch(() => setPackages([]));
        setSelectedPackageId("");
        setSelectedPackage(null);
      } else {
        setPackages([]);
        setSelectedPackageId("");
        setSelectedPackage(null);
      }
    },
    [projects]
  );

  React.useEffect(() => {
    let mounted = true;
    const fetchData = async () => {
      setLoadingProjects(true);
      setLoadingClients(true);
      try {
        // Prefer server-side filtering for projects to reduce client-side mismatches
        const results = await Promise.allSettled([
          fetch("/api/users/me", { cache: "no-store" }),
          // ask server to scope by TL when possible; server will use session for non-admins
          fetch("/api/projects?scope=tl", { cache: "no-store" }),
          fetch("/api/clients", { cache: "no-store" }),
        ]);

        const ures = results[0],
          pres = results[1],
          cres = results[2];
        let udata = null;
        if (ures.status === "fulfilled" && ures.value?.ok) {
          try {
            udata = await ures.value.json();
          } catch {
            udata = null;
          }
        }
        let plist = [];
        if (pres.status === "fulfilled" && pres.value?.ok) {
          try {
            plist = await pres.value.json();
          } catch {
            plist = [];
          }
        }
        let clist = [];
        if (cres.status === "fulfilled" && cres.value?.ok) {
          try {
            clist = await cres.value.json();
          } catch {
            clist = [];
          }
        }

        if (mounted) setAllProjects(plist || []);

        // Decide base projects for this user:
        // 1) If user has any projects where solTLId === user.id, treat as TL-mode (regardless of userType label)
        const tlIdNum = Number(udata?.id);
        const isSolCM = udata && String(udata.userType || "").toLowerCase() === "sol_client_manager";
        const tlProjects = (plist || []).filter(
          (p) => Number(p?.solTLId || p?.solTL?.id) === tlIdNum
        );
        if (
          udata &&
          !isSolCM &&
          String(udata.userType || "").toLowerCase() !== "admin" &&
          tlProjects.length > 0
        ) {
          const base = tlProjects;
          const tlClientIds = new Set(
            base
              .map((p) => Number(p?.clientId || p?.client?.id))
              .filter(Boolean)
          );
          let tlClientsArr = (clist || []).filter((c) =>
            tlClientIds.has(Number(c.id))
          );
          // Fallback: infer clients directly from projects if clients API is empty or filtering yields none
          if (!tlClientsArr.length) {
            const seen = new Set();
            tlClientsArr = base
              .map((p) => {
                const id = Number(p?.clientId || p?.client?.id);
                const name = p?.client?.name || `Client ${id}`;
                return id ? { id, name } : null;
              })
              .filter(Boolean)
              .filter((c) => {
                if (seen.has(c.id)) return false;
                seen.add(c.id);
                return true;
              });
          }
          if (mounted) {
            setBaseProjects(base);
            setClients(tlClientsArr);
            // If returning from downstream page, restore the previously selected client.
            // Otherwise auto-select the first client.
            const restoredClientId = storeClientId != null ? Number(storeClientId) : null;
            const restoredIsValid = restoredClientId != null && tlClientsArr.some((c) => Number(c.id) === restoredClientId);
            const activeClientId = restoredIsValid
              ? restoredClientId
              : tlClientsArr.length ? Number(tlClientsArr[0].id) : null;
            if (!restoredIsValid) {
              // Only update store when we've changed the selection
              setSelectedClientId(activeClientId);
              setStoreSelectedClientId(activeClientId);
            }
            setProjects(
              activeClientId != null
                ? base.filter(
                    (p) =>
                      Number(p.clientId) === activeClientId ||
                      Number(p?.client?.id) === activeClientId ||
                      Number(p?.ownerId) === activeClientId
                  )
                : base
            );
            // Restore previously selected project & packages when returning
            if (restoredIsValid && storeProjectId != null) {
              const pid = Number(storeProjectId);
              fetch(`/api/packages?projectId=${pid}`)
                .then((r) => (r.ok ? r.json() : []))
                .then((arr) => {
                  if (mounted) setPackages(Array.isArray(arr) ? arr : []);
                })
                .catch(() => { if (mounted) setPackages([]); });
            }
          }
        } else if (
          udata &&
          !isSolCM &&
          String(udata.userType || "").toLowerCase() !== "admin"
        ) {
          // 2) Client-mode: if user tied to a client, show only that client's projects
          const cid = udata.clientId || udata.client?.id || null;
          const base =
            cid != null
              ? (plist || []).filter(
                  (p) =>
                    Number(p.clientId) === Number(cid) ||
                    Number(p?.client?.id) === Number(cid) ||
                    Number(p?.ownerId) === Number(cid)
                )
              : plist || [];
          if (mounted) {
            setBaseProjects(base);
            // If clients API empty, infer clients from base
            if (clist && clist.length) setClients(clist);
            else {
              const seen = new Set();
              const inferred = base
                .map((p) => {
                  const id = Number(p?.clientId || p?.client?.id);
                  const name = p?.client?.name || `Client ${id}`;
                  return id ? { id, name } : null;
                })
                .filter(Boolean)
                .filter((c) => {
                  if (seen.has(c.id)) return false;
                  seen.add(c.id);
                  return true;
                });
              setClients(inferred);
            }
            setSelectedClientId(cid != null ? Number(cid) : null);
            setProjects(base);
          }
        } else {
          // 3) Admin / sol_client_manager: all projects
          // sol_client_manager: initial fetch used scope=tl which returns empty since they aren't a TL.
          // Re-fetch all projects without scope restriction.
          if (isSolCM) {
            try {
              const r = await fetch('/api/projects', { cache: 'no-store' });
              if (r.ok) {
                const arr = await r.json();
                if (Array.isArray(arr)) plist = arr;
              }
            } catch {}
          }
          if (mounted) {
            setBaseProjects(plist || []);
            if (clist && clist.length) setClients(clist);
            else {
              const seen = new Set();
              const inferred = (plist || [])
                .map((p) => {
                  const id = Number(p?.clientId || p?.client?.id);
                  const name = p?.client?.name || `Client ${id}`;
                  return id ? { id, name } : null;
                })
                .filter(Boolean)
                .filter((c) => {
                  if (seen.has(c.id)) return false;
                  seen.add(c.id);
                  return true;
                });
              setClients(inferred);
            }
            setProjects(plist || []);
          }
        }
        if (mounted) setUser(udata);

        if (
          selectedClientId != null &&
          udata &&
          !isSolCM &&
          udata.userType &&
          String(udata.userType).toLowerCase() !== "admin"
        ) {
          plist = (plist || []).filter(
            (p) =>
              Number(p.clientId) === Number(selectedClientId) ||
              Number(p?.client?.id) === Number(selectedClientId) ||
              Number(p?.ownerId) === Number(selectedClientId)
          );
        }

        if (mounted && !isSolCM) setProjects(plist || []);
      } catch (e) {
        console.warn("Failed to fetch user/projects/clients", e);
        if (mounted) setProjects([]);
      } finally {
        if (mounted) setLoadingProjects(false);
        if (mounted) setLoadingClients(false);
      }
    };
    fetchData();
    return () => {
      mounted = false;
    };
  }, []);

  React.useEffect(() => {
    if (selectedClientId == null || String(selectedClientId) === "") {
      setProjects(baseProjects || []);
      return;
    }
    const cid = String(selectedClientId);
    const isSolCMUser = user && String(user.userType || "").toLowerCase() === "sol_client_manager";
    // Try server-side filtered list first
    (async () => {
      try {
        // sol_client_manager is not a TL so scope=tl returns empty — fetch without it
        const projectsUrl = isSolCMUser
          ? `/api/projects?clientId=${encodeURIComponent(cid)}`
          : `/api/projects?clientId=${encodeURIComponent(cid)}&scope=tl`;
        const r = await fetch(projectsUrl, { cache: "no-store" });
        if (r.ok) {
          const arr = await r.json();
          if (Array.isArray(arr) && arr.length) {
            setProjects(arr);
            return;
          }
        }
      } catch {}
      const filtered = (baseProjects || []).filter((p) =>
        matchesClient(p, cid)
      );
      console.info("[PublishDrawing] Effect filter projects (fallback)", {
        clientId: cid,
        baseCount: (baseProjects || []).length,
        filteredCount: filtered.length,
      });
      setProjects(filtered.length ? filtered : baseProjects || []);
    })();
  }, [selectedClientId, baseProjects]);

  // Keep global store's selectedPackage in sync with local selection and loaded packages
  React.useEffect(() => {
    // When a package is selected locally, propagate the full object to the store
    if (selectedPackageId) {
      const pkg = (packages || []).find(
        (p) => String(p.id) === String(selectedPackageId)
      );
      setSelectedPackage(pkg || null);
    } else {
      setSelectedPackage(null);
    }
  }, [selectedPackageId, packages, setSelectedPackage]);

  // On mount, if the store already has a project selected (returning from downstream),
  // reload the packages list so the package dropdown repopulates correctly.
  React.useEffect(() => {
    if (storeProjectId == null) return;
    const pid = Number(storeProjectId);
    if (!Number.isFinite(pid)) return;
    fetch(`/api/packages?projectId=${pid}`)
      .then((r) => (r.ok ? r.json() : []))
      .then((arr) => setPackages(Array.isArray(arr) ? arr : []))
      .catch(() => setPackages([]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []); // intentionally run only on mount

  /* ====== Extras / 3D: stage locally ONLY (no cloud here) ====== */
  const handleFileChange = useCallback(
    (e) => {
      if (!useDrawingStore.getState().projectNo)
        return alert("Please select a Project No. first.");
      const files = Array.from(e.target.files || []);
      if (!files.length) return;
      const staged = files.map((file) => ({
        id: crypto.randomUUID(),
        name: file.name,
        size: file.size,
        type: file.type,
        fileType: "Extras", // treat all attachments uniformly; routing is handled later by extension + electronic name
        uploaded: true,
        uploadedAt: new Date().toISOString(),
        file, // keep actual File to put in ZIP later
      }));

      const merged = [...safeArr(extras), ...staged];
      const result = merged.map((f, idx) => ({ ...f, slno: idx + 1 }));
      setExtras(result);

      setSelectedAttachmentRows(new Set());

      if (e?.target) e.target.value = "";
    },
    [extras, models, setExtras, setModels]
  );

  const handleAttachPending = useCallback(
    (id) => {
      const item = pendingAttachments.find((p) => p.id === id);
      if (!item) return;

      if (item.fileType === "Extras") {
        setExtras((current) => {
          const merged = [...safeArr(current), item];
          return merged.map((f, idx) => ({ ...f, slno: idx + 1 }));
        });
      } else {
        setModels((current) => {
          const merged = [...safeArr(current), item];
          return merged.map((f, idx) => ({ ...f, slno: idx + 1 }));
        });
      }
      setPendingAttachments((prev) => safeArr(prev).filter((p) => p.id !== id));
    },
    [pendingAttachments, setExtras, setModels]
  );

  const handleAttachAllPending = useCallback(() => {
    const ready = safeArr(pendingAttachments);
    if (!ready.length) return;

    const toExtras = ready.filter((r) => r.fileType === "Extras");
    const toModels = ready.filter((r) => r.fileType === "3D Model");

    if (toExtras.length) {
      setExtras((current) => {
        const merged = [...safeArr(current), ...toExtras];
        return merged.map((f, idx) => ({ ...f, slno: idx + 1 }));
      });
    }
    if (toModels.length) {
      setModels((current) => {
        const merged = [...safeArr(current), ...toModels];
        return merged.map((f, idx) => ({ ...f, slno: idx + 1 }));
      });
    }
    setPendingAttachments([]);
  }, [pendingAttachments, setExtras, setModels]);

  const handleDeleteAttachments = useCallback(() => {
    if (!selectedAttachmentRows.size) return;
    const updatedExtras = safeArr(extras)
      .filter((item) => !selectedAttachmentRows.has(item.id))
      .map((item, i) => ({ ...item, slno: i + 1 }));
    const updatedModels = safeArr(models)
      .filter((item) => !selectedAttachmentRows.has(item.id))
      .map((item, i) => ({ ...item, slno: i + 1 }));
    setExtras(updatedExtras);
    setModels(updatedModels);
    setSelectedAttachmentRows(new Set());
  }, [extras, models, selectedAttachmentRows, setExtras, setModels]);

  /* ====== Excel upload & parse – keep File[] so we can ZIP ====== */
  const handleExcelUpload = useCallback(
    (e) => {
      // Enforce: client -> project -> package before uploading Excel
      if (selectedClientId == null) {
        alert("Please select a Client first.");
        if (e?.target) e.target.value = "";
        return;
      }
      if (!selectedProjectId) {
        alert("Please select a Project first.");
        if (e?.target) e.target.value = "";
        return;
      }
      if (!selectedPackageId) {
        alert("Please select a Package first.");
        if (e?.target) e.target.value = "";
        return;
      }
      if (!useDrawingStore.getState().projectNo) {
        alert("Please select a Project No. first.");
        if (e?.target) e.target.value = "";
        return;
      }

      const files = Array.from(e.target.files || []);
      if (!files.length) {
        if (e?.target) e.target.value = "";
        return;
      }

      // Update selected file name display
      if (files.length === 1) {
        setSelectedExcelFileName(files[0].name);
      } else {
        setSelectedExcelFileName(`${files.length} files selected`);
      }

      // Keep actual File objects to include in ZIP later
      setUploadedExcelFiles((prev) => [...safeArr(prev), ...files]);

      // Set processing state
      setExcelProcessing(true);
      setExcelProcessingStatus(`Processing ${files.length} file(s)...`);

      let processedCount = 0;
      let errorCount = 0;
      const totalFiles = files.length;

      // Enqueue parse-excel job on server so CPU parsing is offloaded to worker
      files.forEach(async (file) => {
        try {
          console.log(`[Excel Upload] Processing file: ${file.name} (${(file.size / 1024).toFixed(1)} KB)`);
          setExcelProcessingStatus(`Processing ${file.name}... (${processedCount + errorCount + 1}/${totalFiles})`);
          
          // Always enqueue parse-excel; worker does parsing on server
          const arrayBuffer = await file.arrayBuffer();
          const b64 = toBase64(arrayBuffer);
          const payload = {
            projectId: selectedProjectId,
            clientId: selectedClientId,
            originalName: file.name,
            uploaderId: user?.id || null,
            fileBase64: b64,
          };
          
          const resp = await fetch("/api/jobs/enqueue", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ type: "parse-excel", payload }),
          });
          
          if (!resp.ok) {
            const errorText = await resp.text();
            throw new Error(`Failed to enqueue parse job: ${resp.status} ${errorText || resp.statusText}`);
          }
          
          const result = await resp.json();
          if (!result || !result.jobId) {
            throw new Error("Invalid response from server: missing jobId");
          }
          
          const { jobId } = result;
          console.log(`[Excel Upload] Job enqueued: ${jobId} for file: ${file.name}`);

          // Robust poll with max attempts and cancellation
          let attempts = 0;
          const maxAttempts = 60; // ~1 minute
          const poll = async () => {
            attempts++;
            try {
              const s = await fetch(`/api/jobs/${jobId}`);
              if (!s.ok) {
                throw new Error(`Job status fetch failed: ${s.status} ${s.statusText}`);
              }
              const js = await s.json();
              const job = js && js.job ? js.job : js;
              if (!job) throw new Error("No job found in response");
              
              if (job.status === "succeeded") {
                const rows = job.result?.rows || [];
                console.log(`[Excel Upload] Successfully parsed ${rows.length} rows from ${file.name}`);
                setExcelFileData((prev) => [...prev, ...rows]);
                if (job.result?.excelProjectName) {
                  setExcelProjectName(job.result.excelProjectName);
                }
                if (job.result?.excelSolJobNo) {
                  setExcelSolJobNo(job.result.excelSolJobNo);
                }
                processedCount++;
                
                // Update status
                if (processedCount + errorCount === totalFiles) {
                  setExcelProcessingStatus(`✅ Processed ${processedCount} file(s) successfully`);
                  setExcelProcessing(false);
                  if (processedCount > 0) {
                    const fileNameEl = document.getElementById('excel-file-name');
                    if (fileNameEl) {
                      fileNameEl.textContent = `${file.name} - ${rows.length} rows parsed ✓`;
                      fileNameEl.className = 'text-sm text-green-600';
                    }
                  }
                } else {
                  setExcelProcessingStatus(`Processing... (${processedCount + errorCount + 1}/${totalFiles})`);
                }
                return; // done
              }
              
              if (job.status === "failed") {
                const errorMsg = job.error || "Parse job failed";
                console.error(`[Excel Upload] Job failed for ${file.name}:`, errorMsg);
                throw new Error(errorMsg);
              }
              
              if (attempts >= maxAttempts) {
                throw new Error(`Parse job timed out after ${maxAttempts} seconds`);
              }
              
              const id = setTimeout(poll, 1000);
              pollTimersRef.current.add(id);
            } catch (err) {
              console.error(`[Excel Upload] Poll error for ${file.name}:`, err);
              errorCount++;
              
              if (processedCount + errorCount === totalFiles) {
                setExcelProcessing(false);
                if (errorCount === totalFiles) {
                  setExcelProcessingStatus(`❌ All files failed to process`);
                  alert(`Failed to process Excel file: ${file.name}\n\nError: ${err.message}\n\nPlease check:\n1. File is a valid Excel file (.xls or .xlsx)\n2. File is not corrupted\n3. Worker is running on server\n4. Browser console for more details`);
                } else {
                  setExcelProcessingStatus(`⚠️ Processed ${processedCount} file(s), ${errorCount} failed`);
                  alert(`${processedCount} file(s) processed successfully, ${errorCount} file(s) had errors.\n\nLast error: ${err.message}`);
                }
              } else {
                setExcelProcessingStatus(`Processing... (${processedCount + errorCount + 1}/${totalFiles}) - Error: ${err.message}`);
              }
            }
          };
          poll();
        } catch (err) {
          console.error(`[Excel Upload] Enqueue failed for ${file.name}:`, err);
          errorCount++;
          
          if (processedCount + errorCount === totalFiles) {
            setExcelProcessing(false);
            setExcelProcessingStatus(`❌ Failed to process files`);
            alert(`Failed to process Excel file: ${file.name}\n\nError: ${err.message}\n\nPlease check:\n1. Network connection\n2. Server is running\n3. Worker is running\n4. Browser console (F12) for details`);
          } else {
            setExcelProcessingStatus(`Processing... (${processedCount + errorCount + 1}/${totalFiles}) - Error: ${err.message}`);
          }
        }
      });
    },
    [drawings.length, selectedClientId, selectedProjectId, selectedPackageId, user?.id]
  );

  const attachExcelToTable = useCallback(() => {
    if (!useDrawingStore.getState().projectNo)
      return alert("Please select a Project No. first.");
    if (!excelFileData.length)
      return alert("Please upload an Excel file first.");

    const updated = [...safeArr(drawings), ...safeArr(excelFileData)].map(
      (item, i) => ({
        ...item,
        slno: i + 1,
      })
    );
    setDrawings(updated);
    setExcelFileData([]);
    if (excelInputRef.current) excelInputRef.current.value = "";
  }, [excelFileData, drawings, setDrawings]);

  /* ====== Attach PDFs to drawing rows ====== */
  const extractDrgToken = (fileName, format) => {
    if (!fileName) return null;
    const base = fileName.replace(/\.pdf$/i, "");
    const untilParen = (str) => str.split("(")[0];
    try {
      switch (format) {
        case "Project-Drg-Revision": {
          const parts = base.split("-");
          return parts.length >= 2 ? normalizeToken(parts[1]) : null;
        }
        case "Drg-Revision": {
          const parts = base.split("-");
          return parts.length >= 1 ? normalizeToken(parts[0]) : null;
        }
        case "Drg": {
          return normalizeToken(base);
        }
        case "Project-Drg(Revision)": {
          const left = untilParen(base);
          const parts = left.split("-");
          return parts.length >= 2 ? normalizeToken(parts[1]) : null;
        }
        case "Project_Drg_Revision": {
          const parts = base.split("_");
          return parts.length >= 2 ? normalizeToken(parts[1]) : null;
        }
        case "Drg_Revision": {
          const parts = base.split("_");
          return parts.length >= 1 ? normalizeToken(parts[0]) : null;
        }
        case "Project_Drg(Revision)": {
          const left = untilParen(base);
          const parts = left.split("_");
          return parts.length >= 2 ? normalizeToken(parts[1]) : null;
        }
        case "%Drg%#Revision#": {
          if (base.includes("%")) {
            const first = base.indexOf("%");
            const second = base.indexOf("%", first + 1);
            if (first >= 0 && second > first)
              return normalizeToken(base.slice(first + 1, second));
          }
          const beforeHash = base.split("#")[0];
          return normalizeToken(beforeHash);
        }
        default:
          return null;
      }
    } catch {
      return null;
    }
  };

  const handleAttachFiles = useCallback(() => {
    // Enforce: Excel (drawings) must be attached before attaching PDFs; also package must be selected
    if (selectedClientId == null) return alert("Please select a Client first.");
    if (!selectedProjectId) return alert("Please select a Project first.");
    if (!selectedPackageId) return alert("Please select a Package first.");
    if (!useDrawingStore.getState().projectNo)
      return alert("Please select a Project No. first.");
    if (!Array.isArray(drawings) || drawings.length === 0)
      return alert("Please upload and attach Excel first to load drawings.");
    if (!selectedFormat)
      return alert("Please select a Format before attaching files.");
    if (!pendingExtraFiles.length)
      return alert("Please upload PDF files before attaching.");

    let regex = null;
    if (selectedFormat !== "No Format") regex = formatRegexMap[selectedFormat];

    const matchedFiles = [];
    const entriesToLog = [];
    const unmatchedFiles = [];

    const updatedDrawings = drawings.map((row) => ({
      ...row,
      attachedPdfs: row.attachedPdfs ? [...row.attachedPdfs] : [],
    }));

    pendingExtraFiles.forEach((file) => {
      const baseNoExt = file.name.replace(/\.pdf$/i, "");
      const normalizedBase = normalizeToken(baseNoExt);
      const matchesFormat = regex ? regex.test(file.name) : true;

      let targetRow = null;
      if (matchesFormat && selectedFormat && selectedFormat !== "No Format") {
        const tokenRaw = extractDrgToken(file.name, selectedFormat);
        const token = stripFrTrSuffix(tokenRaw);
        if (token) targetRow = resolveRowForToken(token, file.name);
      }

      // Also support "token before first separator"
      if (!targetRow) {
        const leading = getLeadingToken(baseNoExt) || baseNoExt;
        const preToken = stripFrTrSuffix(normalizeToken(leading));
        if (preToken) targetRow = resolveRowForToken(preToken, file.name);
      }

      // Try exact normalized filename
      if (!targetRow) targetRow = resolveRowForToken(normalizedBase, file.name);

      // Best contained variant
      if (!targetRow) {
        const keys = Object.keys(drgNoMap);
        let best = "";
        for (const k of keys) {
          if (normalizedBase.includes(k) && k.length > best.length) best = k;
        }
        if (best) targetRow = resolveRowForToken(best, file.name);
      }

      if (targetRow) {
        const idx = updatedDrawings.findIndex((r) => r.id === targetRow.id);
        if (idx >= 0) {
          const row = updatedDrawings[idx];
          row.attachedPdfs = [file]; // enforce single PDF per drawing: latest wins
          // Validate revision in filename vs Excel Rev cell
          try {
            const ok = checkRevisionMatch(row?.rev ?? "", file.name);
            if (!ok) {
              const fnRev = extractRevisionFromFileName(file.name);
              row.attachConflict = `Filename rev '${
                fnRev ?? "-"
              }' does not match Rev cell '${row?.rev ?? "-"}'`;
            } else {
              row.attachConflict = "";
            }
          } catch {}
          matchedFiles.push(file);
          // Collect entry for immediate DB logging
          const dNo = row?.drgNo || row?.drawingNo || "";
          const cat = normalizeCategory(row?.category || "");
          const rev = row?.rev || null;
          entriesToLog.push({
            drgNo: dNo,
            category: cat,
            revision: rev,
            fileNames: [file.name],
            issueDate: new Date().toISOString().slice(0, 10),
          });
        } else {
          unmatchedFiles.push(file.name);
        }
      } else {
        unmatchedFiles.push(file.name);
      }
    });

    if (matchedFiles.length === 0) {
      alert("No matching drawings found for attached PDF files.");
      return;
    }

    if (unmatchedFiles.length > 0) {
      alert(
        `Some files could not be matched with any DrgNo using the selected format:\n` +
          unmatchedFiles.map((f) => `- ${f}`).join("\n")
      );
    }

    setDrawings(updatedDrawings);
    setDrawingExtras((prev) => [...safeArr(prev), ...matchedFiles]);
    setPendingExtraFiles([]);
    if (pdfDrawingsInputRef.current) pdfDrawingsInputRef.current.value = "";

    // Note: Drawings are only staged locally here. They will be published to the database
    // when the user explicitly clicks "Publish" in TransmittalForm.jsx to avoid duplicates.
    console.log(`[PublishDrawing] Attached ${matchedFiles.length} PDFs to drawings. Drawings staged locally for publishing.`);
  }, [
    selectedFormat,
    pendingExtraFiles,
    drawings,
    drgNoMap,
    setDrawings,
    selectedClientId,
    selectedProjectId,
    selectedPackageId,
  ]);

  /* ====== Modal ====== */
  const openModal = useCallback((row) => {
    if (!row.attachedPdfs || row.attachedPdfs.length === 0) {
      alert(`No PDF attached for drawing ${row.drgNo}`);
      return;
    }
    setModalDrawingId(row.id ?? null);
    setModalFiles(row.attachedPdfs);
    setSelectedModalFiles(new Set(row.attachedPdfs.map((f) => f.name)));
    setShowModal(true);
  }, []);

  const closeModal = useCallback(() => {
    setShowModal(false);
    setModalFiles([]);
    setSelectedModalFiles(new Set());
  }, []);

  const handleModalCheckboxChange = useCallback((fileName) => {
    setSelectedModalFiles((prev) => {
      const updated = new Set(prev);
      if (updated.has(fileName)) updated.delete(fileName);
      else updated.add(fileName);
      return updated;
    });
  }, []);

  const handleSelectAllModal = useCallback(
    (e) => {
      if (e.target.checked) {
        setSelectedModalFiles(new Set(modalFiles.map((f) => f.name)));
      } else {
        setSelectedModalFiles(new Set());
      }
    },
    [modalFiles]
  );

  const handleDownloadSelected = useCallback(() => {
    if (!selectedModalFiles.size)
      return alert("Please select files to download.");
    modalFiles.forEach((file) => {
      if (selectedModalFiles.has(file.name)) {
        const url = URL.createObjectURL(file);
        const a = document.createElement("a");
        a.href = url;
        a.download = file.name;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
      }
    });
  }, [modalFiles, selectedModalFiles]);

  const handleRemoveModalFile = useCallback(
    (fileName) => {
      setModalFiles((prev) =>
        prev.filter((f) => (f?.name || f?.file?.name) !== fileName)
      );
      setDrawingExtras((prev) =>
        prev.filter((f) => (f?.name || f?.file?.name) !== fileName)
      );
      setSelectedModalFiles((prev) => {
        const updated = new Set(prev);
        updated.delete(fileName);
        return updated;
      });

      setDrawings((prev) =>
        prev.map((d) => {
          if (!modalDrawingId || d.id !== modalDrawingId) return d;
          const nextAttached = (d.attachedPdfs || []).filter(
            (f) => (f?.name || f?.file?.name) !== fileName
          );
          return { ...d, attachedPdfs: nextAttached };
        })
      );
    },
    [modalDrawingId, setDrawings]
  );

  /* ====== Category mapping ====== */
  const mapCategoryToType = useCallback((cat) => {
    const c = String(cat || "")
      .trim()
      .toUpperCase();
    // G -> Anchor Bolt & Erection Drawing
    if (c === "G") return "Anchor Bolt & Erection Drawing";
    // M / A -> Shop Drawing
    if (c === "M" || c === "A") return "Shop Drawing";
    // W -> Part drawing
    if (c === "W") return "Part Drawing";
    if (!c) return "-";
    return "Other";
  }, []);

  /* ====== Approve ====== */
  const handleSubmit = useCallback(() => {
    const st = useDrawingStore.getState();
    if (!st.projectNo || !st.projectName) {
      alert("Please select a project first.");
      return;
    }
    // If nothing is explicitly selected, default to all items to keep UX flowing
    const selectedDrawings =
      selectedRows.size > 0
        ? drawings.filter((d) => selectedRows.has(d.id))
        : safeArr(drawings);
    const allAttachments = [...safeArr(extras), ...safeArr(models)];
    const selectedAttachments =
      selectedAttachmentRows.size > 0
        ? allAttachments.filter((a) => selectedAttachmentRows.has(a.id))
        : allAttachments;
    const selectedExtras = selectedAttachments.filter(
      (a) => a.fileType === "Extras" || a.fileType === "Extra"
    );
    const selectedModels = selectedAttachments.filter(
      (a) => a.fileType === "3D Model"
    );

    if (
      safeArr(selectedDrawings).length +
        safeArr(selectedExtras).length +
        safeArr(selectedModels).length ===
      0
    ) {
      alert("No drawings or attachments available to approve.");
      return;
    }
    setProjectDetails(st.projectName, st.projectNo);
    setApprovedDrawings(selectedDrawings);
    setApprovedExtras(selectedExtras);
    setApprovedModels(selectedModels);
    router.push(
      "/dashboard/project/project/publish_drawings/hybrid_publish_drawings"
    );
  }, [
    drawings,
    extras,
    models,
    selectedRows,
    selectedAttachmentRows,
    setProjectDetails,
    setApprovedDrawings,
    setApprovedExtras,
    setApprovedModels,
    router,
  ]);

  /* ====== ZIP creation (Code #2 behavior) ======
     - Drawings -> Drawing/<Shop|Erection|Part|Other>/
     - Extras & 3D -> <EXT>/ at ZIP root (PDF, DWG, STEP, ...)
     - Excel -> Drawing/Excel/<EXT>/
  */
  const handleDownloadAllFiles = useCallback(async () => {
    // Guard: require at least one drawing PDF, attachment, model, or Excel file
    const hasAnyPdfDrawing = safeArr(drawings).some(
      (d) => Array.isArray(d.attachedPdfs) && d.attachedPdfs.length > 0
    );
    const hasAnyAttachmentOrModel =
      safeArr(extras).length > 0 || safeArr(models).length > 0;
    const hasAnyExcel =
      Array.isArray(uploadedExcelFiles) && uploadedExcelFiles.length > 0;

    if (!hasAnyPdfDrawing && !hasAnyAttachmentOrModel && !hasAnyExcel) {
      alert(
        "Please attach at least one drawing, attachment, model, or Excel file before downloading."
      );
      return;
    }
    const zip = new JSZip();
    const rootFolder = zip.folder("Drawing");

    const getCategoryFolder = (cat) => {
      const c = String(cat || "").trim();
      if (c === "A") return "Shop Drawings";
      if (c === "G") return "Erection Drawings";
      if (c === "W") return "Part Drawings";
      return "Other Drawings";
    };

    // 1) Drawings into category subfolders
    safeArr(drawings).forEach((d) => {
      if (d.attachedPdfs && d.attachedPdfs.length) {
        const folderName = getCategoryFolder(d.category?.toString().trim());
        const subFolder = rootFolder && rootFolder.folder(folderName);
        d.attachedPdfs.forEach((file) => {
          const f = file?.file || file;
          if (f instanceof File) {
            subFolder && subFolder.file(f.name, f);
          }
        });
      }
    });

    // 2) Extras & 3D at ZIP root grouped by extension
    const addToZipByExtensionAtRoot = (filesArray) => {
      const list = safeArr(filesArray);
      if (!list.length) return;
      list.forEach((entry) => {
        const f = entry?.file || (entry instanceof File ? entry : null);
        if (!f) return;
        const ext = (f.name.split(".").pop() || "UNKNOWN").toUpperCase();
        const extFolder = zip.folder(ext);
        extFolder && extFolder.file(f.name, f);
      });
    };
    addToZipByExtensionAtRoot(extras);
    addToZipByExtensionAtRoot(models);

    // 3) Excel files inside Drawing/Excel/<EXT>/
    if (uploadedExcelFiles && uploadedExcelFiles.length) {
      const excelBase = rootFolder && rootFolder.folder("Excel");
      uploadedExcelFiles.forEach((f) => {
        if (!f) return;
        const ext = (f.name.split(".").pop() || "UNKNOWN").toUpperCase(); // XLS / XLSX
        const excelExtFolder = excelBase && excelBase.folder(ext);
        (excelExtFolder || excelBase || rootFolder || zip).file(f.name, f);
      });
    }

    const content = await zip.generateAsync({ type: "blob" });
    saveAs(content, "Drawing.zip");
    alert("Download completed!");
  }, [drawings, extras, models, uploadedExcelFiles]);

  /* ====== Table renderers (same UX as Code #1) ====== */
  const renderTable = useCallback(
    (files = [], isDrawing = false, selection = null, onCheck = null) => {
      const normalized = Array.isArray(files)
        ? files
        : files && typeof files[Symbol.iterator] === "function"
        ? Array.from(files)
        : [];

      if (normalized.length === 0) {
        // For attachment tables with selection capability, show empty table structure
        if (!isDrawing && selection && onCheck) {
          // Show empty table with headers for attachments
          return (
            <div className="overflow-auto max-h-64 mt-2 border rounded-lg">
              <table className="min-w-full table-fixed border-collapse rounded-sm overflow-hidden">
                <thead>
                  <tr className="bg-cyan-800 text-white text-sm">
                    <th className="border px-2 py-1 rounded-tl-lg">S.No.</th>
                    <th className="border px-2 py-1">
                      <input type="checkbox" disabled checked={false} /> Select
                      All
                    </th>
                    <th className="border px-2 py-1">File Name</th>
                    <th className="border px-2 py-1">Type</th>
                    <th className="border px-2 py-1">Size</th>
                    <th className="border px-2 py-1">Upload Date</th>
                    <th className="border px-2 py-1">Status</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td
                      colSpan="7"
                      className="text-center text-red-600 font-semibold py-4"
                    >
                      No files uploaded
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          );
        }

        // Default empty state for other cases
        return (
          <div className="text-center text-red-600 font-semibold py-2">
            {isDrawing ? "No Drawings Are Available" : "No files uploaded"}
          </div>
        );
      }

      const isParsed = isDrawing && normalized[0] && "drgNo" in normalized[0];

      // For drawings, show conflicts first then missing attachments
      const viewFiles = (() => {
        if (!isDrawing) return normalized;
        const withIndex = normalized.map((f, i) => ({ f, i }));
        withIndex.sort((a, b) => {
          const aConflict = revisionConflicts.has(a.f?.id);
          const bConflict = revisionConflicts.has(b.f?.id);
          if (aConflict !== bConflict) return aConflict ? -1 : 1;

          const aHasAttachment =
            Array.isArray(a.f?.attachedPdfs) && a.f.attachedPdfs.length > 0;
          const bHasAttachment =
            Array.isArray(b.f?.attachedPdfs) && b.f.attachedPdfs.length > 0;
          if (aHasAttachment !== bHasAttachment) return aHasAttachment ? 1 : -1;

          return a.i - b.i;
        });
        return withIndex.map(({ f }) => f);
      })();

      return (
        <div className="overflow-auto max-h-64 mt-2 border rounded-lg">
          <table className="min-w-full table-fixed border-collapse rounded-sm overflow-hidden">
            <thead>
              <tr className="bg-cyan-800 text-white text-sm">
                <th className="border px-2 py-1 rounded-tl-lg">S.No.</th>
                {(isDrawing && isParsed) ||
                (!isDrawing && selection && onCheck) ? (
                  <th className="border px-2 py-1">
                    <input
                      type="checkbox"
                      checked={
                        selection instanceof Set &&
                        selection.size === viewFiles.length &&
                        viewFiles.length > 0
                      }
                      onChange={(e) =>
                        onCheck?.(
                          e.target.checked
                            ? new Set(viewFiles.map((f) => f.id))
                            : new Set()
                        )
                      }
                    />{" "}
                    Select All
                  </th>
                ) : null}
                {isDrawing ? (
                  <>
                    <th className="border px-2 py-1">DrgNo.</th>
                    <th className="border px-2 py-1">Item</th>
                    <th className="border px-2 py-1">Rev</th>
                    <th className="border px-2 py-1">Prev Rev</th>
                    <th className="border px-2 py-1">Modeler</th>
                    <th className="border px-2 py-1">Detailer</th>
                    <th className="border px-2 py-1">Checker</th>
                    <th className="border px-2 py-1">Status</th>
                    <th className="border px-2 py-1">Type</th>
                    <th className="border px-2 py-1">Attached</th>
                    <th className="border px-2 py-1">View</th>
                    <th className="border px-2 py-1">Drg Conflict</th>
                    <th className="border px-2 py-1">Attach Conflict</th>
                  </>
                ) : (
                  <>
                    <th className="border px-2 py-1">File Name</th>
                    <th className="border px-2 py-1">Type</th>
                    <th className="border px-2 py-1">Size</th>
                    <th className="border px-2 py-1">Upload Date</th>
                    <th className="border px-2 py-1">Status</th>
                  </>
                )}
              </tr>
            </thead>
            <tbody>
              {viewFiles.map((file, index) => {
                const hasRevisionConflict =
                  isDrawing && revisionConflicts.has(file?.id);
                const hasAttachConflict =
                  isDrawing && !!String(file?.attachConflict || "").trim();
                const revMessage = isDrawing
                  ? revisionConflicts.get(file?.id) || ""
                  : "";
                // Resolve prev revision: prefer filename-based match; fallback to drawing+category
                let prevRev = "";
                const firstPdfName =
                  Array.isArray(file?.attachedPdfs) &&
                  file.attachedPdfs.length > 0
                    ? file.attachedPdfs[0]?.name
                    : null;
                if (firstPdfName) {
                  const fnameKey = `file::${String(firstPdfName)
                    .trim()
                    .toLowerCase()}`;
                  prevRev = prevRevMap[fnameKey] ?? "";
                }
                if (!prevRev) {
                  const dr = isDrawing
                    ? file?.drgNo ?? file?.drawingNo ?? "-"
                    : "-";
                  const catKeyRaw = file?.category ?? "";
                  const { normDr, normCat } = normalizeDrawingKey(
                    dr,
                    catKeyRaw
                  );
                  prevRev =
                    prevRevMap[`${normDr}::${normCat}`] ??
                    prevRevMap[normDr] ??
                    "";
                }

                return (
                  <tr
                    key={file.id || `${file.name}-${index}`}
                    className={`text-center text-sm ${
                      hasAttachConflict
                        ? "bg-red-100"
                        : hasRevisionConflict
                        ? "bg-yellow-100"
                        : ""
                    }`}
                  >
                    <td className="border px-2 py-1">
                      {isDrawing ? index + 1 : file.slno || index + 1}
                    </td>
                    {((isDrawing && isParsed) ||
                      (!isDrawing && selection && onCheck)) && (
                      <td className="border px-2 py-1">
                        <input
                          type="checkbox"
                          checked={
                            selection instanceof Set && selection.has(file.id)
                          }
                          onChange={() => {
                            const updated =
                              selection instanceof Set
                                ? new Set(selection)
                                : new Set();
                            if (updated.has(file.id)) updated.delete(file.id);
                            else updated.add(file.id);
                            onCheck?.(updated);
                          }}
                        />
                      </td>
                    )}
                    {isDrawing ? (
                      <>
                        <td className="border px-2 py-1">
                          {isParsed ? file.drgNo : file.name}
                        </td>
                        <td className="border px-2 py-1">{file.item || "-"}</td>
                        <td className="border px-2 py-1">
                          {file.rev === "0" ? "0" : file.rev || "-"}
                        </td>
                        <td className="border px-2 py-1">
                          {prevRev || (prevRevLoading ? "..." : "NA")}
                        </td>
                        <td className="border px-2 py-1">
                          {file.modeler || "-"}
                        </td>
                        <td className="border px-2 py-1">
                          {file.detailer || "-"}
                        </td>
                        <td className="border px-2 py-1">
                          {file.checker || "-"}
                        </td>
                        <td className="border px-2 py-1">
                          {file.status || "-"}
                        </td>
                        <td className="border px-2 py-1">
                          {mapCategoryToType(file.category)}
                        </td>
                        <td className="border px-2 py-1">
                          {Array.isArray(file.attachedPdfs) &&
                          file.attachedPdfs.length > 0 ? (
                            <span
                              className="text-green-600 font-semibold"
                              title="Files attached"
                            >
                              ✓
                            </span>
                          ) : (
                            <span
                              className="text-red-600 font-semibold"
                              title="No files attached"
                            >
                              ✗
                            </span>
                          )}
                        </td>
                        <td
                          className="border px-2 py-1 text-blue-600 font-semibold cursor-pointer"
                          onClick={() => openModal(file)}
                        >
                          View
                        </td>
                        <td className="border px-2 py-1">
                          {hasRevisionConflict ? (
                            <span
                              className="text-red-600 text-xs font-semibold"
                              title={revMessage}
                            >
                              {revMessage}
                            </span>
                          ) : null}
                        </td>
                        <td className="border px-2 py-1">
                          <textarea
                            className="w-full text-xs resize-none"
                            value={file.attachConflict || ""}
                            onChange={(e) => {
                              setDrawings(
                                drawings.map((d) =>
                                  d.id === file.id
                                    ? { ...d, attachConflict: e.target.value }
                                    : d
                                )
                              );
                            }}
                          />
                        </td>
                      </>
                    ) : (
                      <>
                        <td className="border px-2 py-1">
                          {file.name || "Unknown File"}
                        </td>
                        <td className="border px-2 py-1">
                          {file.fileType || "Extra"}
                        </td>
                        <td className="border px-2 py-1">
                          {file.size && typeof file.size === "number"
                            ? `${(file.size / 1024).toFixed(1)} KB`
                            : "-"}
                        </td>
                        <td className="border px-2 py-1">
                          {file.uploadedAt
                            ? new Date(file.uploadedAt).toLocaleDateString()
                            : "-"}
                        </td>
                        <td className="border px-2 py-1">
                          {file.error ? (
                            <span
                              className="px-2 py-1 rounded text-xs font-semibold bg-red-100 text-red-800"
                              title={file.error}
                            >
                              Failed
                            </span>
                          ) : (
                            <span className="px-2 py-1 rounded text-xs font-semibold bg-green-100 text-green-800">
                              Attached
                            </span>
                          )}
                        </td>
                      </>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      );
    },
    [
      openModal,
      drawings,
      setDrawings,
      prevRevMap,
      prevRevLoading,
      revisionConflicts,
    ]
  );

  const handleDeleteSelected = useCallback(() => {
    const updated = drawings
      .filter((item) => !selectedRows.has(item.id))
      .map((item, i) => ({ ...item, slno: i + 1 }));
    setDrawings(updated);
    setSelectedRows(new Set());
  }, [drawings, selectedRows, setDrawings]);

  /* ================== Render ================== */

  return (
    <div className="p-4 max-w-full">
      {/* Header */}
      <div className="flex items-center space-x-4 mb-2">
        <label className="font-semibold">Client</label>
        <select
          value={selectedClientId != null ? String(selectedClientId) : ""}
          onChange={(e) => {
            const raw = e.target.value;
            const localId = raw || null; // hold as string for robust equality checks
            setSelectedClientId(localId);
            // Update store using numeric when applicable
            const storeId =
              localId != null && /^\d+$/.test(localId) ? Number(localId) : null;
            setStoreSelectedClientId(storeId);
            // Reset dependent selections
            setLocalSelectedProjectId(null);
            setSelectedProjectId(null);
            setSelectedPackageId("");
            setSelectedPackage(null);
            // Filter projects using string-safe equality across possible fields
            if (localId != null && localId !== "") {
              const filtered = (baseProjects || []).filter((p) => {
                const pid = String(p?.clientId ?? "");
                const pcid = String(p?.client?.id ?? "");
                const owner = String(p?.ownerId ?? "");
                return pid === localId || pcid === localId || owner === localId;
              });
              setProjects(filtered);
            } else {
              setProjects(baseProjects || []);
            }
          }}
          className="border rounded-md px-2 py-1 text-sm"
          disabled={loadingClients}
        >
          <option value="">
            {loadingClients ? "Loading Clients..." : "Select Client"}
          </option>
          {clients.map((c) => (
            <option key={c.id} value={String(c.id)}>
              {c.name || c.clientName || c.id}
            </option>
          ))}
        </select>

        

        <label className="font-semibold">Project No.</label>
        <select
          value={projectNo}
          onChange={handleProjectChange}
          className="border rounded-md px-2 py-1 text-sm"
          disabled={loadingProjects || !canSelectProject}
          title={!canSelectProject ? "Select Client first" : undefined}
        >
          <option value="">{loadingProjects ? "Loading..." : "Select"}</option>
          {projects.map((proj) => (
            <option
              key={proj.id || proj.projectNo}
              value={proj.projectNo || proj.id}
            >
              {proj.projectNo || proj.id} - {proj.name || proj.projectName}
            </option>
          ))}
        </select>

        {/* Package selector */}
        <label className="font-semibold">Package</label>
        <select
          value={selectedPackageId}
          onChange={(e) => {
            const pid = e.target.value;
            setSelectedPackageId(pid);
            const pkg = (packages || []).find(
              (p) => String(p.id) === String(pid)
            );
            setSelectedPackage(pkg || null);
          }}
          className="border rounded-md px-2 py-1 text-sm"
          disabled={!canSelectPackage || (packages || []).length === 0}
          title={!canSelectPackage ? "Select Project first" : undefined}
        >
          <option value="">
            {!selectedProjectId
              ? "Select project first"
              : (packages || []).length
              ? "Select package"
              : "No packages"}
          </option>
          {(packages || []).map((p) => (
            <option key={p.id} value={p.id}>
              {p.name || p.packageNumber || `Package ${p.id}`}
            </option>
          ))}
        </select>

        {/* Previous submissions button */}
        <button
          type="button"
          className="ml-2 px-2 py-1 text-xs rounded bg-gray-200 hover:bg-gray-300 disabled:opacity-50 disabled:cursor-not-allowed"
          disabled={!selectedProjectId || !selectedPackageId}
          onClick={async () => {
            if (!selectedProjectId || !selectedPackageId) return;
            setPrevOpen(true);
            setPrevLoading(true);
            setPrevError("");
            setPrevRows([]);
            try {
              // Include full history for modal view
              const url = `/api/project-drawings?projectId=${Number(
                selectedProjectId
              )}&packageId=${Number(selectedPackageId)}&all=1`;
              const r = await fetch(url);
              if (!r.ok) {
                const t = await r.text().catch(() => "");
                throw new Error(t || `Request failed (${r.status})`);
              }
              const data = await r.json();
              setPrevRows(Array.isArray(data) ? data : []);
            } catch (err) {
              setPrevError(
                err?.message || "Failed to load previous submissions"
              );
            } finally {
              setPrevLoading(false);
            }
          }}
          title="Show previous submissions for this package"
        >
          Previous
        </button>

        <button
          type="button"
          className="ml-2 px-2 py-1 text-xs rounded bg-red-600 text-white hover:bg-red-700"
          onClick={() => setShowManagePackages(true)}
          title="Manage packages"
        >
          Manage
        </button>

        {showManagePackages && (
          <div className="fixed inset-0 z-50 flex items-center justify-center">
            <div className="absolute inset-0 bg-black/40" onClick={() => setShowManagePackages(false)} />
            <div className="relative z-60 w-full max-w-xl bg-white rounded shadow-lg p-4">
              <div className="flex items-center justify-between mb-3">
                <div className="font-semibold">Manage Packages</div>
                <button className="text-sm px-2" onClick={() => setShowManagePackages(false)}>Close</button>
              </div>
              <div className="space-y-2 max-h-72 overflow-auto">
                {(packages || []).length === 0 && (
                  <div className="text-sm text-gray-600">No packages</div>
                )}
                {(packages || []).map((p) => (
                  <div key={p.id} className="flex items-center justify-between border rounded px-2 py-1">
                    <div className="text-sm">{p.name || p.packageNumber || `Package ${p.id}`}</div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        className="px-2 py-0.5 text-xs rounded bg-red-600 text-white hover:bg-red-700"
                        onClick={async () => {
                          const ok = confirm(`Delete package ${p.name || p.packageNumber || p.id}? This will fail if drawings are linked.`);
                          if (!ok) return;
                          try {
                            const r = await fetch(`/api/packages?id=${p.id}`, { method: 'DELETE' });
                            const data = await r.json().catch(() => null);
                            if (!r.ok) throw new Error(data?.error || `Request failed (${r.status})`);
                            setPackages((prev) => (Array.isArray(prev) ? prev.filter((x) => String(x.id) !== String(p.id)) : []));
                            // clear current selection if it was deleted
                            if (String(selectedPackageId) === String(p.id)) {
                              setSelectedPackageId('');
                              setSelectedPackage(null);
                            }
                          } catch (e) {
                            alert('Delete failed: ' + (e?.message || e));
                          }
                        }}
                      >
                        Delete
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        <label className="font-semibold">Project Name</label>
        <input
          type="text"
          value={projectName}
          readOnly
          className="border rounded-md px-2 py-1 bg-gray-100 text-sm w-60"
        />
      </div>

      {/* Excel project-name / SOL job cross-check, shown once an Excel is uploaded */}
      <div className="flex flex-wrap items-end gap-4 mb-2">
        <div className="flex flex-col">
          <label className="font-semibold text-sm mb-1">Excel Project Name</label>
          <input
            type="text"
            value={excelProjectName}
            readOnly
            placeholder="Upload Excel to see"
            className="border rounded-md px-2 py-1 bg-gray-100 text-sm w-60"
          />
        </div>

        <div className="flex flex-col">
          <label className="font-semibold text-sm mb-1">Excel SOL Job No</label>
          <input
            type="text"
            value={excelSolJobNo}
            readOnly
            placeholder="Upload Excel to see"
            className="border rounded-md px-2 py-1 bg-gray-100 text-sm w-40"
          />
        </div>
      </div>

      {excelProjectName &&
        projectName &&
        excelProjectName.trim().toLowerCase() !==
          projectName.trim().toLowerCase() && (
          <div className="mb-3 px-3 py-2 rounded bg-red-100 border border-red-400 text-red-700 text-sm font-medium">
            ⚠ Excel project name ("{excelProjectName}") does not match the
            selected project ("{projectName}"). Please double check you're
            uploading the right file.
          </div>
        )}

      {/* Tabs */}
      <div className="flex space-x-2 border rounded-sm rounded-b-none bg-gray-100">
        {["Drawings", "Attachments"].map((tab) => (
          <button
            key={tab}
            onClick={() => setActiveTab(tab)}
            className={`px-4 py-2 text-sm border-r ${
              activeTab === tab ? "bg-white font-semibold" : ""
            }`}
          >
            {tab} (
            {tab === "Drawings"
              ? drawings.length
              : safeArr(extras).length + safeArr(models).length}
            )
          </button>
        ))}
      </div>

      {/* Content */}
      <div className="bg-white p-4 border">
        {activeTab === "Drawings" && (
          <>
            <div className="space-y-4">
              {/* Excel Upload Box */}
              <div className="rounded-lg border border-gray-300 bg-gray-50 p-4 shadow-sm">
                <div className="text-sm font-semibold text-gray-700 mb-2 flex items-center">
                  Upload Excel (.xls, .xlsx)
                  <InfoPopover title="Excel upload rules">
                    <ul className="list-disc pl-5 space-y-1">
                      <li>Accepted: .xls, .xlsx (first sheet is read)</li>
                      <li>
                        Headers required: Dr No, Description, Rev, Rev Remarks,
                        Mod By, Dr By, Ch By, Category
                      </li>
                      <li>
                        Duplicate DrgNo entries are supported; Category decides
                        the Type
                      </li>
                      <li>
                        After upload, click “Attach .xls File” to add rows to
                        the table
                      </li>
                    </ul>
                  </InfoPopover>
                </div>
                <div className="flex gap-2 items-center flex-wrap">
                  {/* Hidden input, triggered by the Browse button for better browser compatibility */}
                  <input
                    type="file"
                    multiple
                    accept=".xls,.xlsx"
                    onChange={handleExcelUpload}
                    ref={excelInputRef}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      if (!canUploadExcel) {
                        alert(
                          "Select Client 	 Project 	 Package before uploading Excel"
                        );
                        return;
                      }
                      if (excelInputRef.current) {
                        excelInputRef.current.click();
                      }
                    }}
                    className="bg-teal-700 text-white px-4 py-1.5 text-sm rounded disabled:opacity-50 disabled:cursor-not-allowed"
                    title={
                      !canUploadExcel
                        ? "Select Client 	 Project 	 Package before uploading Excel"
                        : undefined
                    }
                  >
                    Browse Excel
                  </button>
                  <button
                    type="button"
                    onClick={attachExcelToTable}
                    disabled={!excelFileData.length || excelProcessing}
                    className="bg-teal-800 text-white px-4 py-1.5 text-sm rounded hover:bg-teal-900 disabled:opacity-50 disabled:cursor-not-allowed"
                    title="Attach uploaded Excel rows to the table"
                  >
                    Attach .xls File
                  </button>
                </div>
                {/* File name and status display */}
                <div className="mt-2 space-y-1">
                  {selectedExcelFileName && (
                    <div id="excel-file-name" className="text-sm text-gray-600">
                      {selectedExcelFileName}
                    </div>
                  )}
                  {excelProcessing && (
                    <div className="text-sm text-blue-600 flex items-center gap-2">
                      <Loader2 className="animate-spin w-4 h-4" />
                      {excelProcessingStatus || "Processing..."}
                    </div>
                  )}
                  {excelFileData.length > 0 && !excelProcessing && (
                    <div className="text-sm text-green-600">
                      ✓ {excelFileData.length} row(s) ready to attach
                    </div>
                  )}
                </div>
              </div>

              {/* PDF Attach Box */}
              <div className="rounded-lg border border-blue-200 bg-blue-50 p-4 shadow-sm">
                <div className="text-sm font-semibold text-blue-900 mb-2 flex items-center">
                  Attach PDF Drawings
                  <InfoPopover title="PDF attachment rules">
                    <ul className="list-disc pl-5 space-y-1">
                      <li>Accepted: .pdf</li>
                      <li>
                        Select a naming format; files must match it unless you
                        choose “No Format”
                      </li>
                      <li>
                        Matching uses the drawing token (before first symbol
                        like '-', ' ', '_', '['). Suffix FR/TR is ignored.
                      </li>
                      <li>
                        If same DrgNo appears in multiple categories, the
                        filename hints (main part/part/GA/erection) decide
                        target row.
                      </li>
                      <li>
                        Each drawing holds one PDF; the latest match replaces
                        the previous.
                      </li>
                    </ul>
                  </InfoPopover>
                </div>
                <div className="flex gap-2 items-center flex-wrap">
                  {/* Hidden PDF input; opened by Browse button to avoid issues on some hosted browsers */}
                  <input
                    type="file"
                    multiple
                    accept=".pdf"
                    ref={pdfDrawingsInputRef}
                    onChange={(e) => {
                      if (!canAttachPDF) {
                        alert(
                          "Please complete steps: Select Client 	 Project 	 Package and attach Excel to load drawings."
                        );
                        if (e?.target) e.target.value = "";
                        return;
                      }
                      const files = Array.from(e.target.files || []);
                      setPendingExtraFiles(files);
                    }}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      if (!canAttachPDF) {
                        alert(
                          "Please complete steps: Select Client 	 Project 	 Package and attach Excel to load drawings."
                        );
                        return;
                      }
                      if (pdfDrawingsInputRef.current) {
                        pdfDrawingsInputRef.current.click();
                      }
                    }}
                    className="bg-blue-700 text-white px-4 py-1.5 text-sm rounded disabled:opacity-50 disabled:cursor-not-allowed"
                    title={
                      !canAttachPDF
                        ? "Upload and attach Excel first to load drawings"
                        : undefined
                    }
                  >
                    Browse PDFs
                  </button>
                  <button
                    type="button"
                    className="bg-teal-800 text-white px-4 py-1.5 text-sm rounded disabled:opacity-50 disabled:cursor-not-allowed"
                    disabled={!canAttachPDF}
                    onClick={handleAttachFiles}
                  >
                    Attach Files
                  </button>
                  <select
                    value={selectedFormat}
                    onChange={(e) => {
                      const format = e.target.value;
                      setSelectedFormat(format);
                      if (!pendingExtraFiles.length || format === "No Format")
                        return;
                      const regex = formatRegexMap[format];
                      const invalid = pendingExtraFiles.filter(
                        (f) => !regex.test(f.name)
                      );
                      if (invalid.length > 0) {
                        alert(
                          `The following files do not match the selected format (${format}):\n` +
                            invalid.map((f) => `- ${f.name}`).join("\n")
                        );
                      }
                    }}
                    className="border px-2 py-1.5 text-sm rounded disabled:opacity-50 disabled:cursor-not-allowed"
                    disabled={!canAttachPDF}
                    title={
                      !canAttachPDF
                        ? "Complete previous steps first"
                        : undefined
                    }
                  >
                    <option value="">Select Format</option>
                    <option value="No Format">No Format</option>
                    {formatOptions.map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                  </select>
                </div>
                <p className="text-xs text-blue-900/70 mt-2">
                  Select the format that matches your file naming.
                </p>
              </div>
            </div>

            {/* Attached summary */}
            <div className="mt-3 mb-2 text-sm">
              <span className="font-semibold">Attached:</span>
              <span className="ml-1">
                {attachmentStats.attached} / {attachmentStats.total}
              </span>
              <span
                className={`ml-3 ${
                  attachmentStats.missing > 0
                    ? "text-red-600"
                    : "text-green-600"
                }`}
              >
                (Missing: {attachmentStats.missing})
              </span>
            </div>

            {/* Previous submissions modal only; inline section removed */}

            {renderTable(drawings, true, selectedRows, setSelectedRows)}
            {selectedRows.size > 0 && (
              <div className="flex justify-end mt-4">
                <button
                  onClick={handleDeleteSelected}
                  className="bg-red-600 text-white px-6 py-2 text-sm rounded"
                >
                  Delete Selected
                </button>
              </div>
            )}
          </>
        )}

        {activeTab === "Attachments" && (
          <>
            <div className="rounded-lg border border-amber-200 bg-amber-50 p-4 shadow-sm mb-2">
              <div className="text-sm font-semibold text-amber-900 mb-2">
                Upload Attachments
              </div>
              <div className="flex gap-3 items-center flex-wrap">
                <div className="flex items-center gap-2">
                  <span className="text-xs text-gray-700">Files:</span>
                  <input
                    type="file"
                    multiple
                    onChange={handleFileChange}
                    ref={attachmentsUploadRef}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      if (attachmentsUploadRef.current) {
                        attachmentsUploadRef.current.click();
                      }
                    }}
                    className="bg-amber-700 text-white px-3 py-1.5 text-xs rounded hover:bg-amber-800"
                  >
                    Browse Attachments
                  </button>
                </div>
              </div>
            </div>

            {renderTable(
              [...safeArr(extras), ...safeArr(models)],
              false,
              selectedAttachmentRows,
              setSelectedAttachmentRows
            )}
            {selectedAttachmentRows.size > 0 && (
              <div className="flex justify-end mt-4">
                <button
                  onClick={handleDeleteAttachments}
                  className="bg-red-600 text-white px-6 py-2 text-sm rounded"
                >
                  Delete Selected
                </button>
              </div>
            )}
          </>
        )}
      </div>

      {/* Determine if there is anything to download (drawings, attachments, models, or Excel) */}
      {/** This mirrors the guard in handleDownloadAllFiles so that the button is enabled
          whenever the ZIP will contain at least one file, including attachments-only cases. */}
      {(() => {
        return null;
      })()}

      {/* Bottom Left Buttons */}
      <div className="mt-4 flex justify-start">
        <button
          onClick={handleDownloadAllFiles}
          className="bg-teal-800 text-white px-4 py-2 rounded text-sm mr-2 disabled:opacity-50 disabled:cursor-not-allowed"
          disabled={
            attachmentStats.attached === 0 &&
            safeArr(extras).length === 0 &&
            safeArr(models).length === 0 &&
            (!Array.isArray(uploadedExcelFiles) ||
              uploadedExcelFiles.length === 0)
          }
          title={
            attachmentStats.attached === 0 &&
            safeArr(extras).length === 0 &&
            safeArr(models).length === 0 &&
            (!Array.isArray(uploadedExcelFiles) ||
              uploadedExcelFiles.length === 0)
              ? "Attach at least one drawing, attachment, model, or Excel file first"
              : undefined
          }
        >
          Download Drawing
        </button>
        <button
          onClick={handleSubmit}
          className="bg-teal-800 text-white px-4 py-2 rounded text-sm"
        >
          Approve
        </button>
      </div>

      {/* Modal */}
      {showModal && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex justify-center items-center z-50">
          <div className="bg-white border rounded-md w-[600px] p-4 shadow-lg relative">
            <button
              onClick={closeModal}
              className="absolute top-0 right-0 bg-red-600 text-white px-2 py-1 text-xs rounded-bl-md"
            >
              ✕
            </button>
            <table className="w-full border">
              <thead>
                <tr className="bg-cyan-800 text-white text-sm">
                  <th className="p-2 text-left">
                    <input
                      type="checkbox"
                      checked={selectedModalFiles.size === modalFiles.length}
                      onChange={handleSelectAllModal}
                    />
                    <span className="ml-2 font-semibold">Select All</span>
                  </th>
                  <th className="p-2 text-left font-semibold">Name</th>
                  <th className="p-2 text-left font-semibold">Description</th>
                  <th className="p-2 text-left font-semibold">Remove</th>
                </tr>
              </thead>
              <tbody>
                {modalFiles.map((file, idx) => (
                  <tr key={idx} className="border-t text-sm">
                    <td className="p-2">
                      <input
                        type="checkbox"
                        checked={selectedModalFiles.has(file.name)}
                        onChange={() => handleModalCheckboxChange(file.name)}
                      />
                    </td>
                    <td className="p-2">{file.name}</td>
                    <td className="p-2">
                      <textarea
                        className="border w-full px-1 py-1 text-xs"
                        value={file.name}
                        readOnly
                      />
                    </td>
                    <td
                      className="p-2 text-blue-600 cursor-pointer"
                      onClick={() => handleRemoveModalFile(file.name)}
                    >
                      Remove
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="flex justify-end mt-4 gap-2">
              <button
                onClick={handleDownloadSelected}
                className="bg-blue-700 text-white px-4 py-1 text-sm rounded"
              >
                Download
              </button>
              <button
                onClick={closeModal}
                className="bg-gray-400 text-white px-4 py-1 text-sm rounded"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Previous submissions Modal */}
      {prevOpen && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex justify-center items-center z-50">
          <div className="bg-white border rounded-md w-[720px] p-4 shadow-lg relative">
            <button
              onClick={() => setPrevOpen(false)}
              className="absolute top-0 right-0 bg-red-600 text-white px-2 py-1 text-xs rounded-bl-md"
            >
              ✕
            </button>
            <div className="mb-3">
              <div className="text-sm font-semibold">
                Previous submissions for package{" "}
                {String(selectedPackageId || "")}
              </div>
              {prevLoading && (
                <div className="text-xs text-gray-600 mt-1">Loading...</div>
              )}
              {prevError && (
                <div className="text-xs text-red-600 mt-1">{prevError}</div>
              )}
            </div>
            <div className="max-h-[60vh] overflow-auto border rounded">
              <table className="w-full text-sm">
                <thead>
                  <tr className="bg-cyan-800 text-white">
                    <th className="text-left px-2 py-1">#</th>
                    <th className="text-left px-2 py-1">Drawing No</th>
                    <th className="text-left px-2 py-1">Revision</th>
                    <th className="text-left px-2 py-1">Category</th>
                    <th className="text-left px-2 py-1">Updated</th>
                  </tr>
                </thead>
                <tbody>
                  {!prevLoading && (!prevRows || prevRows.length === 0) && (
                    <tr>
                      <td colSpan="5" className="text-center text-red-600 py-3">
                        No previous submissions found
                      </td>
                    </tr>
                  )}
                  {Array.isArray(prevRows) &&
                    prevRows.map((row, idx) => {
                      const dr = row?.drgNo ?? row?.drg_no ?? "-";
                      const rev = row?.revision ?? row?.rev ?? "-";
                      const cat = row?.category ?? row?.Category ?? "";
                      const upd =
                        row?.updatedAt ||
                        row?.updated_at ||
                        row?.lastAttachedAt ||
                        row?.lastattachedat ||
                        null;
                      const updStr = upd ? new Date(upd).toLocaleString() : "-";
                      return (
                        <tr key={row.id || idx} className="odd:bg-gray-50">
                          <td className="px-2 py-1">{idx + 1}</td>
                          <td className="px-2 py-1">{String(dr)}</td>
                          <td className="px-2 py-1">{String(rev)}</td>
                          <td className="px-2 py-1">{String(cat)}</td>
                          <td className="px-2 py-1">{updStr}</td>
                        </tr>
                      );
                    })}
                </tbody>
              </table>
            </div>
            <div className="flex justify-end mt-3">
              <button
                onClick={() => setPrevOpen(false)}
                className="bg-gray-500 text-white px-3 py-1 text-sm rounded"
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

export default PublishDrawing;

