import JSZip from "jszip";

// Normalize the client-specific folderStructure JSON into a predictable shape
// Expected canonical shape:
// { mainZip: string, sections: Array<Node> }
// Node: { type: 'folder' | 'zip' | 'file', name?, fileType?, fileDetails?, children? }
export function normalizeClientFolderStructure(raw) {
  if (!raw || typeof raw !== "object") return null;

  let mainZip = "";
  let sections = [];

  if (Array.isArray(raw.sections) || typeof raw.mainZip === "string") {
    mainZip = raw.mainZip || "";
    sections = Array.isArray(raw.sections) ? raw.sections : [];
  } else if (Array.isArray(raw.children) || typeof raw.name === "string") {
    // Legacy shape: { name, children }
    mainZip = raw.name || "";
    sections = Array.isArray(raw.children) ? raw.children : [];
  } else {
    return null;
  }

  const normalizeNodes = (nodes) => {
    if (!Array.isArray(nodes)) return [];
    return nodes.map((n) => {
      const node = n || {};
      // Ensure children is always an array for folder/zip nodes
      if (node.type === "folder" || node.type === "zip") {
        return {
          ...node,
          children: Array.isArray(node.children)
            ? normalizeNodes(node.children)
            : [],
        };
      }
      return { ...node };
    });
  };

  return {
    mainZip,
    sections: normalizeNodes(sections),
  };
}

// Normalize item category labels (rules and files) to canonical shop/erection/part buckets
// Accepts codes (A/G/W), full labels, and legacy variants.
const normalizeItemCategoryLabel = (cat) => {
  const c = (cat || "").toString().trim();
  if (!c) return "";
  const up = c.toUpperCase();
  if (up === "ALL") return "all";
  // Special routing categories - exact match preserved
  if (up === "VOID") return "void";
  if (up === "HOLD") return "hold";
  // Direct codes
  if (up === "A") return "shop drawing";
  if (up === "G") return "erection drawing";
  if (up === "W") return "part drawing";
  // Shop / Fabrication
  if (up.startsWith("SHOP") || up.startsWith("FABRICATION") || up === "S") {
    return "shop drawing";
  }
  // Erection / Anchor bolt & erection
  if (
    up.startsWith("ERECTION") ||
    up.includes("ANCHOR BOLT") ||
    up.includes("ERECTION DRAWING") ||
    up === "E" ||
    up === "GA" ||
    up.includes("GENERAL ARRANGEMENT")
  ) {
    return "erection drawing";
  }
  // Part / Component
  if (up.includes("PART") || up.includes("COMPONENT") || up === "P") {
    return "part drawing";
  }
  // Fallback to lowercased raw label
  return c.toLowerCase();
};

// Core matching function as per spec.
// rule: { source: 'Uploaded' | 'Extra', electronicName?, extension?, itemCategory? }
// file: { source: 'Uploaded' | 'Extra', name, extension, itemCategory? }
export function matchFile(rule, file) {
  if (!rule || !file) return false;

  const sourceRaw = (rule.source || "").toString().toLowerCase();
  const fileSource = (file.source || "").toString().toLowerCase();

  // Enforce valid sources: Uploaded / Extra only; ignore Others
  if (sourceRaw === "uploaded" || sourceRaw === "extra") {
    if (fileSource !== sourceRaw) return false;
  } else if (sourceRaw) {
    // Any other configured source (e.g., "others") never matches
    return false;
  }

  const fileName = (file.name || "").toString().toLowerCase();
  const fileExt = (file.extension || "").toString().toLowerCase();
  const fileCatRaw = (file.itemCategory || "").toString();

  const electronicNameRaw = (rule.electronicName || "").toString().trim();
  const extensionRaw = (rule.extension || "").toString().trim().toLowerCase();
  const itemCategoryRaw = (rule.itemCategory || "").toString().trim();

  // 1) Electronic Name has highest priority (case-insensitive, partial)
  if (electronicNameRaw && electronicNameRaw.toLowerCase() !== "all") {
    const token = electronicNameRaw.toLowerCase();
    if (!fileName.includes(token)) return false;
    return true;
  }

  // 2) Extension (lowercase, without dot). Acts as a filter.
  //    - If an extension is configured, the file must match it.
  //    - Whether the rule matches overall may still depend on itemCategory.
  let extensionMatches = true;
  if (extensionRaw && extensionRaw !== "all") {
    if (!fileExt || fileExt !== extensionRaw) return false;
    extensionMatches = true;
  }

  // 3) Item Category (Uploaded only). Case-insensitive, ALL means no filter.
  if (itemCategoryRaw && itemCategoryRaw.toLowerCase() !== "all") {
    // Category applies only to Uploaded drawings
    if (fileSource !== "uploaded") return false;
    const normRuleCat = normalizeItemCategoryLabel(itemCategoryRaw);
    if (!normRuleCat || normRuleCat === "all") return extensionMatches;
    const normFileCat = normalizeItemCategoryLabel(fileCatRaw);
    if (!normFileCat || normFileCat !== normRuleCat) return false;
    return extensionMatches;
  }

  // 4) If only extension was configured (and matched), or no criteria set -> include file
  if (extensionRaw && extensionRaw !== "all") return extensionMatches;
  return true;
}

// Build ZIP recursively from client folderStructure JSON and a flat list of files.
// - rootZip: JSZip instance for the final archive
// - rawStructure: as stored in DB (any supported shape)
// - files: Array<{ source, name, extension, itemCategory?, file }>
// Returns: { usedIndices: Set<number> }
export async function buildZipFromStructure(rootZip, rawStructure, files) {
  const allFiles = Array.isArray(files) ? files : [];
  const usedIndices = new Set();

  const structure = normalizeClientFolderStructure(rawStructure);
  if (!structure) {
    return { usedIndices };
  }

  const rootFolder = structure.mainZip
    ? rootZip.folder(structure.mainZip)
    : rootZip;

  const buildRuleFromNode = (node) => {
    const fileDetails = node.fileDetails || {};
    const rawSource = (node.fileType || "").toString().toLowerCase();
    let source = null;
    if (rawSource === "uploaded") source = "Uploaded";
    else if (rawSource === "extra" || rawSource === "extras") source = "Extra";
    else if (rawSource === "others") source = "Others"; // will be ignored by matchFile

    const electronicName = (fileDetails.electronicName || "").toString().trim();
    const extension = (fileDetails.extension || "").toString().trim().toLowerCase();
    const itemCategory = (fileDetails.category || "").toString().trim();

    return {
      source,
      electronicName,
      extension,
      itemCategory,
    };
  };

  // Helper: Check if a node (and its subtree) will have any matching files
  const hasMatchingFiles = (nodes) => {
    if (!Array.isArray(nodes) || !nodes.length) return false;

    for (const node of nodes) {
      if (!node || !node.type) continue;

      if (node.type === "folder" || node.type === "zip") {
        // Recursively check children
        if (hasMatchingFiles(node.children || [])) return true;
      } else if (node.type === "file") {
        const rule = buildRuleFromNode(node);

        // Check if any file matches this rule
        for (let i = 0; i < allFiles.length; i += 1) {
          if (usedIndices.has(i)) continue;
          const f = allFiles[i];
          if (!f || !f.file) continue;

          if (matchFile(rule, f)) {
            return true;
          }
        }
      }
    }

    return false;
  };

  const walk = async (parentZip, nodes) => {
    if (!Array.isArray(nodes) || !nodes.length) return;

    for (const node of nodes) {
      if (!node || !node.type) continue;

      if (node.type === "folder") {
        // Only create folder if it or its children have matching files
        if (hasMatchingFiles(node.children || [])) {
          const folderName = (node.name || "Folder").toString().trim() || "Folder";
          const folder = parentZip.folder(folderName);
          await walk(folder, node.children || []);
        }
      } else if (node.type === "zip") {
        // Only create nested zip if it or its children have matching files
        if (hasMatchingFiles(node.children || [])) {
          const nestedZip = new JSZip();
          await walk(nestedZip, node.children || []);
          
          // Only add the zip if it has content
          if (Object.keys(nestedZip.files).length > 0) {
            const zipName = ((node.name || "Archive").toString().trim() || "Archive") + ".zip";
            const content = await nestedZip.generateAsync({ type: "blob" });
            parentZip.file(zipName, content);
          }
        }
      } else if (node.type === "file") {
        const rule = buildRuleFromNode(node);

        // Iterate through all files; first match wins, and each file can be added only once.
        for (let i = 0; i < allFiles.length; i += 1) {
          if (usedIndices.has(i)) continue;
          const f = allFiles[i];
          if (!f || !f.file) continue;

          if (matchFile(rule, f)) {
            const safeName = (f.name || "file").toString();
            parentZip.file(safeName, f.file);
            usedIndices.add(i);
          }
        }
      }
    }
  };

  await walk(rootFolder, structure.sections || []);

  return { usedIndices };
}
