import * as XLSX from "xlsx";

export async function handleParseExcel(job, prisma) {
  const payload = job.payload || {};
  const b64 = payload.fileBase64;
  if (!b64) throw new Error("No fileBase64 in payload");
  const buf = Buffer.from(b64, "base64");
  const arr = new Uint8Array(buf).buffer;
  const wb = XLSX.read(arr, { type: "array" });
  const ws = wb.Sheets[wb.SheetNames[0]];
  const data = XLSX.utils.sheet_to_json(ws, { header: 1 });
  
  // Calculate file size for logging
  const fileSize = buf.length;
  const headerIndex = data.findIndex((row) =>
    row.some(
      (cell) => typeof cell === "string" && cell.toLowerCase().includes("dr no")
    )
  );

  // Pull PROJECT NAME / SOL JOB from the sheet's top info block (rows above
  // the "Dr No" table header), so the UI can cross-check them against the
  // currently selected project. Value is taken as the next non-empty cell
  // after the matching label in the same row.
  const extractLabeledValue = (rows, labelMatch) => {
    for (const row of rows) {
      if (!Array.isArray(row)) continue;
      const labelIdx = row.findIndex(
        (cell) => typeof cell === "string" && labelMatch(cell.trim().toLowerCase())
      );
      if (labelIdx === -1) continue;
      for (let i = labelIdx + 1; i < row.length; i++) {
        const val = row[i];
        if (val !== undefined && val !== null && String(val).trim() !== "") {
          return String(val).trim();
        }
      }
    }
    return "";
  };
  const headerBlock = headerIndex === -1 ? data : data.slice(0, headerIndex);
  const excelProjectName = extractLabeledValue(headerBlock, (c) =>
    c.includes("project name")
  );
  const excelSolJobNo = extractLabeledValue(
    headerBlock,
    (c) => c.includes("sol job")
  );

  if (headerIndex === -1) {
    return { rows: [], warning: "No header found", excelProjectName, excelSolJobNo };
  }
  const header = data[headerIndex].map((cell) =>
    typeof cell === "string" ? cell.trim().toLowerCase() : ""
  );
  const drgNoIndex = header.findIndex((col) => col.includes("dr no"));
  const itemIndex = header.findIndex((col) => col.includes("description"));
  // Robust revision column detection. Accepts 'rev', 'revision' in any case,
  // but purposely avoids columns that contain 'remark' (e.g. 'rev remarks').
  const revCandidates = ["rev", "revision"];
  let revIndex = -1;
  for (let i = 0; i < header.length; i++) {
    const col = header[i] || "";
    if (!col) continue;
    if (col.includes("remark")) continue; // skip remark columns
    for (const cand of revCandidates) {
      const re = new RegExp(`(^|[^a-zA-Z])${cand}([^a-zA-Z]|$)`);
      if (re.test(col)) {
        revIndex = i;
        break;
      }
    }
    if (revIndex !== -1) break;
  }
  if (revIndex === -1) {
    for (const cand of revCandidates) {
      const idx = header.findIndex((h) => h === cand);
      if (idx !== -1) {
        revIndex = idx;
        break;
      }
    }
  }
  // statusIndex looks for plain remarks column, explicitly excluding rev remark columns
  const statusIndex = header.findIndex(
    (col) =>
      (col.includes("remarks") || col.includes("remark")) &&
      !col.includes("rev")
  );
  // Rev remarks column: must contain both "rev" and "remark"
  const revRemarkIndex = header.findIndex(
    (col) => col.includes("rev") && col.includes("remark")
  );
  const modelerIndex = header.findIndex((col) => col.includes("mod by"));
  const detailerIndex = header.findIndex((col) => col.includes("dr by"));
  const checkerIndex = header.findIndex((col) => col.includes("ch by"));
  const categoryIndex = header.findIndex((col) => col.includes("category"));
  const sheetSizeIndex = header.findIndex(
    (col) => col.includes("drg") && col.includes("size")
  );
  // Detect qty column: matches "qty", "assy qty", "ass'y qty", "quantity", etc.
  const qtyIndex = header.findIndex((col) => col.includes("qty") || col.includes("quantity"));
  // Detect finish column
  const finishIndex = header.findIndex((col) => col.includes("finish"));
  const rows = data.slice(headerIndex + 1).filter((row) => row.length);
  const parsed = rows.map((row, i) => {
    const rawQty = qtyIndex !== -1 ? row[qtyIndex] : undefined;
    // If cell is empty, undefined, null, or empty string -> null
    // If cell has "0" (string) -> convert to number 0
    // If cell has numeric 0 from empty XLSX cell -> null
    let parsedQty = null;
    if (rawQty != null && rawQty !== '') {
      const numVal = Number(rawQty);
      // Only accept if: it's not NaN AND (it's not 0 OR the raw value was the string "0")
      if (!isNaN(numVal) && (numVal !== 0 || rawQty === "0")) {
        parsedQty = numVal;
      }
    }

    const rawFinish = finishIndex !== -1 ? row[finishIndex] : undefined;
    // Treat numeric 0 from empty cells as empty, but allow string "0"
    let finish = '';
    if (rawFinish != null && rawFinish !== '') {
      const strVal = String(rawFinish).trim();
      // If it's not numeric 0, or if raw value was string "0", keep it
      const numVal = Number(rawFinish);
      if (isNaN(numVal) || numVal !== 0 || rawFinish === "0") {
        finish = strVal;
      }
    }

    return {
      id: `job-${job.id}-${i}`,
      slno: i + 1,
      drgNo: (String(row[drgNoIndex] || "-") || "-").split("-")[0].trim() || "-",
      item: row[itemIndex] || "-",
      rev:
        row[revIndex] !== undefined &&
        row[revIndex] !== null &&
        row[revIndex] !== ""
          ? String(row[revIndex])
          : "-",
      modeler: row[modelerIndex] || "-",
      detailer: row[detailerIndex] || "-",
      checker: row[checkerIndex] || "-",
      status: row[statusIndex] || "-",
      category: row[categoryIndex] || "",
      sheetSize: sheetSizeIndex !== -1 && row[sheetSizeIndex] != null
        ? String(row[sheetSizeIndex]).trim()
        : '',
      assy_qty: parsedQty,
      finish: finish,
      rev_remark: revRemarkIndex !== -1 && row[revRemarkIndex] != null ? String(row[revRemarkIndex]).trim() : '',
      view: "View",
      attachedPdfs: [],
      conflict: "--- No approval sent before",
      attachConflict: "",
    };
  });

  console.log(
    `[handleParseExcel] Parsed ${parsed.length} rows from Excel file for job ${job.id}: `,
    parsed.slice(0, 5)
  );

  // Create DocumentLog entry for Excel parsing
  if (payload.clientId && payload.projectId && payload.originalName) {
    try {
      // Clamp file size for Prisma Int field
      let normSize = fileSize;
      const INT_MAX = 2147483647;
      if (normSize > INT_MAX) normSize = INT_MAX;

      await prisma.documentLog.create({
        data: {
          fileName: payload.originalName,
          clientId: Number(payload.clientId),
          projectId: Number(payload.projectId),
          storagePath: `processed/excel/${payload.originalName}`,
          size: normSize,
          logType: "EXCEL_PARSE",
        },
      });
      console.log(`[handleParseExcel] Created DocumentLog for Excel file: ${payload.originalName}`);
    } catch (logError) {
      console.warn(`[handleParseExcel] Failed to create DocumentLog:`, logError?.message || logError);
      // Non-critical, continue with processing
    }
  }

  return { rows: parsed, excelProjectName, excelSolJobNo };
}
