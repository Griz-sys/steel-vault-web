# Void Items Handling - Comprehensive Research

## Overview
The system handles voided items through two mechanisms:
1. **Automatic void detection** - when [VOID] appears in PDF filenames
2. **Manual void marking** - when user clicks "Void Item" button

---

## 1. AUTOMATIC [VOID] DETECTION (Filename-based)

### Location
**File**: [src/app/components/ProjectComponent/HybridPublishDrawings/HybridPublishDrawings.jsx](src/app/components/ProjectComponent/HybridPublishDrawings/HybridPublishDrawings.jsx#L219-L232)

### How It Works
```jsx
// Auto-void rows where any attached PDF filename contains [VOID] (case-insensitive)
const autoVoided = new Set();
enrichedDrawings.forEach((drawing, idx) => {
  const hasVoidFile = (drawing.attachedPdfs || []).some(
    (f) => f?.name && f.name.toUpperCase().includes('[VOID]')
  );
  if (hasVoidFile) autoVoided.add(idx);
});
if (autoVoided.size > 0) {
  setVoidedRows(prev => {
    const merged = new Set(prev);
    autoVoided.forEach(idx => merged.add(idx));
    return merged;
  });
}
```

### Key Details
- **Trigger**: Any file with `[VOID]` in the filename (case-insensitive)
- **Scope**: Runs on `useEffect` whenever `approvedDrawings` changes
- **No remark modification**: Just sets the `void` flag to `true`
- **Display impact**: Shows [VOID] badge next to item name in table

---

## 2. MANUAL VOID MARKING (Button-based)

### Location
**File**: [src/app/components/ProjectComponent/HybridPublishDrawings/HybridPublishDrawings.jsx](src/app/components/ProjectComponent/HybridPublishDrawings/HybridPublishDrawings.jsx#L380-L410)

### How It Works
```jsx
// "Void Item" button
<button
  className="bg-teal-800 text-white px-4 py-2 rounded text-sm"
  onClick={() => {
    setVoidedRows(prev => {
      const updated = new Set(prev);
      selectedRows.forEach(idx => updated.add(idx));
      return updated;
    });
  }}
>
  Void Item
</button>

// "Unvoid Item" button
<button
  className="bg-teal-800 text-white px-4 py-2 rounded text-sm"
  onClick={() => {
    setVoidedRows(prev => {
      const updated = new Set(prev);
      selectedRows.forEach(idx => updated.delete(idx));
      return updated;
    });
  }}
>
  Unvoid Item
</button>
```

### Key Details
- **Trigger**: User selects rows and clicks "Void Item" or "Unvoid Item"
- **Action**: Adds/removes row index from `voidedRows` Set
- **No data modification**: Only affects UI state and subsequent exports
- **Reversible**: Can click "Unvoid Item" to undo

---

## 3. REMARK FIELD MODIFICATIONS BASED ON VOID STATUS

### Location
**File**: [src/app/components/ProjectComponent/TransmittalForm.jsx](src/app/components/ProjectComponent/TransmittalForm.jsx#L360)

### How Remark is Set
When preparing table data, the remark field is constructed as:

```jsx
// From TransmittalForm.jsx line 360
tableDrawings = selectedDrawings.map((d, i) => {
  return {
    // ... other fields
    remark: (() => { 
      const base = d.remark || d.status || ""; 
      return d.void ? [base, "[VOID]"].filter(Boolean).join(" ") : base; 
    })(),
    void: d.void || false,
    // ... other fields
  };
});
```

### Behavior
| Void Status | Remark Output | Notes |
|-------------|---------------|-------|
| `void: false` | Original remark value | Uses `d.remark` or `d.status` as-is |
| `void: true` | `"{original} [VOID]"` | Appends "[VOID]" to existing remark |
| `void: true` + empty remark | `"[VOID]"` | Only "[VOID]" if no base remark |

### Example
```
Original remark:     "ISSUED FOR APPROVAL"
Voided remark:       "ISSUED FOR APPROVAL [VOID]"
```

---

## 4. VOID STATUS IN LOG GENERATION AND EXPORTS

### 4.1 Transmittal Log (PDF)

**Location**: [src/app/components/ProjectComponent/TransmittalForm.jsx](src/app/components/ProjectComponent/TransmittalForm.jsx#L1313-1330)

#### Void Items Excluded from Counts
```jsx
// Calculate revision-based COUNTS for "WE ARE SENDING YOU" section
let newItemForApprovalQty = 0;
let newItemForFabFieldQty = 0;
let revisedItemForApprovalQty = 0;
let revisedItemForFabFieldQty = 0;

(tableDrawings || []).forEach((d) => {
  if (d.void) return; // ⬅️ VOID ITEMS SKIPPED - do not count deleted items
  const cls = classifyRevisionForTransmittal(d.rev);
  if (cls === "newApproval") newItemForApprovalQty += 1;
  else if (cls === "newFab") newItemForFabFieldQty += 1;
  else if (cls === "revApproval") revisedItemForApprovalQty += 1;
  else if (cls === "revFab") revisedItemForFabFieldQty += 1;
});
```

**Impact**: Voided items are NOT counted in "WE ARE SENDING YOU" categories

#### Description Field in PDF Table
```jsx
let grouped = {};
tableDrawings.forEach((item) => {
  // Voided items get [VOID] suffix in description
  const desc = item.void ? `${item.desc} [VOID]` : item.desc;
  if (!grouped[desc]) grouped[desc] = { drawingNos: [], items: [] };
  grouped[desc].drawingNos.push(item.drawingNo);
  grouped[desc].items.push(item);
});
```

**Impact**: PDF table shows `"Drawing Name [VOID]"` for voided items

---

### 4.2 Transmittal Excel Export

**Location**: [src/app/components/ProjectComponent/TransmittalForm.jsx](src/app/components/ProjectComponent/TransmittalForm.jsx#L2250-2270)

```jsx
const tableSheetData = tableDrawings.map((item, i) => [
  i + 1,
  item.void ? `${item.desc} [VOID]` : item.desc,  // ⬅️ [VOID] suffix
  item.drawingNo,
  item.rev,
  item.dateSentForApproval,
  item.dateReceivedBFA,
  item.dateSentForFab,
  item.remark,  // ⬅️ Already has [VOID] appended from line 360
  item.detailer,
  item.checker,
  item.sheetSize,
  item.itemQty,
]);
```

**Impact**: 
- Description column: `"Item Name [VOID]"`
- Remark column: `"Original Remark [VOID]"` (from remark field construction)

---

### 4.3 Submittal Log (Excel)

**Location**: [src/app/components/ProjectComponent/TransmittalForm.jsx](src/app/components/ProjectComponent/TransmittalForm.jsx#L1600-1800)

#### Data Preparation
```jsx
const uiRows = (tableDrawings || []).map((d) => {
  const dr = String(d.drawingNo || d.drgNo || "").trim();
  const rv = String(d.rev || "").trim();
  // ... data mapping
  return {
    drgNo: dr,
    description: src.description || src.item || d.desc || "",
    // ... other fields
    remark: d.remark || src.remark || src.status || "",
    // ... more fields
  };
});
```

**Key Difference from Transmittal**: Submittal Log uses raw remark without automatic [VOID] suffix appending

#### Column Structure
Same as Complete Log:
```
S.N | Description | Drawing No | ASS'Y Qty | Rev | Finish | 
Date Sent for Approval | Date Sent for Fab/Field | Remark | MOD | DET | CHK | Sheet Size | Rev Remark
```

---

### 4.4 Complete Log (Excel)

**Location**: [src/app/components/ProjectComponent/TransmittalForm.jsx](src/app/components/ProjectComponent/TransmittalForm.jsx#L1400-1550)

#### Processing
- Combines all project history from database (`rowsAll`) + current session rows (`uiRows`)
- Deduplicates by `drgNo::rev::cat` key
- **Void items are NOT filtered out** - they appear in the Complete Log

#### Implementation
```jsx
// Combine: all project history + current session rows, then dedupe
const combined = [...rowsAll, ...uiRows];
const seenKeys = new Set();
const deduped = [];
combined.forEach((row) => {
  const dr = (row.drgNo || row.drawingNo || "").toString().trim();
  const rev = (row.revision || row.rev || "").toString().trim();
  const cat = (row.category || "").toString().trim();
  const key = `${dr}::${rev}::${cat}`;
  if (!seenKeys.has(key)) {
    seenKeys.add(key);
    deduped.push(row);  // ⬅️ All items included, even if void
  }
});
```

---

## 5. DIFFERENCES BY LOG TYPE

### Summary Table

| Aspect | Transmittal Log (PDF) | Transmittal Excel | Submittal Log | Complete Log |
|--------|----------------------|-------------------|---------------|--------------|
| **Void Items Included** | Yes (with [VOID] in description) | Yes | Yes | Yes |
| **Void in Remark** | Auto-appended "[VOID]" | Auto-appended "[VOID]" | No auto-append | No auto-append |
| **Count in "WE ARE SENDING YOU"** | ❌ EXCLUDED | N/A | N/A | N/A |
| **Description Suffix** | `[VOID]` added | `[VOID]` added | Not added | Not added |
| **Source Data** | Current session only | Current session only | Current session only | DB history + session |
| **Table Grouping** | By description | Row-per-item | Row-per-item | By category then item |

---

## 6. API HANDLERS & DATABASE UPDATES

### void Flag in Database

**Location**: [src/lib/jobs/projectDrawingsJob.js](src/lib/jobs/projectDrawingsJob.js#L610-620)

When a new revision supersedes old ones, the old versions are marked as VOID:

```js
async supersedePreviousVersions(tx, prevRows, newId) {
  if (!prevRows.length) return 0;

  const ids = prevRows.map((r) => Number(r.id)).filter(Boolean);
  if (!ids.length) return 0;

  const idParams = ids.map((_, i) => `$${i + 1}`).join(",");
  await tx.$executeRawUnsafe(
    `UPDATE "ProjectDrawing" SET superseded_by = $${
      ids.length + 1
    }, status = 'VOID', "updatedAt" = NOW() WHERE id IN (${idParams})`,
    ...ids,
    newId
  );

  return ids.length;
}
```

**What happens**:
- When a new revision is created, previous revisions are marked with `status = 'VOID'`
- Also sets `superseded_by` field to point to the new drawing ID
- This is automatic database cleanup, separate from user manual voiding

---

## 7. STORE ACTIONS (useDrawingStore)

### Location
**File**: [src/stores/useDrawingStore.jsx](src/stores/useDrawingStore.jsx#L112-127)

```jsx
// ===== Drawing Void Logic =====
voidItems: (drgNos) =>
  set((state) => ({
    drawings: (state.drawings || []).map((d) =>
      drgNos.includes(d.drgNo) ? { ...d, void: true } : d
    ),
  })),

unvoidItems: (drgNos) =>
  set((state) => ({
    drawings: (state.drawings || []).map((d) =>
      drgNos.includes(d.drgNo) ? { ...d, void: false } : d
    ),
  })),

clearLogName: (type) => {
  if (type === 'transmittal') {
    set({ transmittalName: '' });
  } else if (type === 'submittal') {
    set({ submittalName: '' });
  } else if (type === 'complete') {
    set({ completeName: '' });
  }
},
```

**Methods**:
- `voidItems(drgNos)` - Mark drawings as void
- `unvoidItems(drgNos)` - Mark drawings as non-void
- `clearLogName(type)` - Clear log names for different log types

---

## 8. UI DISPLAY OF VOIDED ITEMS

### HybridPublishDrawings Component

**Row styling**:
```jsx
<tr className={`${isVoided ? 'bg-red-50' : ''} even:bg-gray-50`}>
```

**Item name display**:
```jsx
{isVoided && (
  <span className=" px-2 py-0.5 rounded bg-red-400 text-white text-xs font-bold">
    [VOID]
  </span>
)}
```

**Table styling in TransmittalForm**:
```jsx
<tr key={item.id} className={item.void ? "bg-red-200" : ""}>
  <td className="p-2">
    {item.void ? `${item.desc} [VOID]` : item.desc}
  </td>
```

---

## 9. KEY FLOW DIAGRAM

```
HybridPublishDrawings.jsx
    ↓
[1] Auto-detect: Check if any PDF filename contains [VOID]
    └─→ Auto-set void=true for those rows
    
[2] Manual: User clicks "Void Item" button
    └─→ Add selected rows to voidedRows Set
    
[3] Pass void status to TransmittalForm
    ├─→ tableDrawings[].void = true/false
    └─→ Also pass approvedDrawings with void flag
    
[4] In TransmittalForm.jsx
    ├─→ Construct remark: append "[VOID]" if void=true
    ├─→ In PDF: Skip void items from "WE ARE SENDING YOU" counts
    │   but include them in description table with [VOID] suffix
    ├─→ In Excel Transmittal: Include with [VOID] in description + remark
    ├─→ In Submittal Log: Include as-is (no [VOID] auto-append to remark)
    └─→ In Complete Log: Include with full history
    
[5] Database (projectDrawingsJob.js)
    └─→ When new revision created: Previous revisions auto-marked VOID
```

---

## 10. CRITICAL DIFFERENCES: AUTOMATIC vs MANUAL VOID

| Aspect | Automatic (Filename) | Manual (Button) |
|--------|----------------------|-----------------|
| **Trigger** | [VOID] in PDF filename | User selection + button click |
| **Remark Change** | ❌ No (only sets flag) | ❌ No (only sets flag) |
| **Timing** | useEffect on approvedDrawings change | User interaction |
| **Database Update** | ❌ No direct DB update at this stage | ❌ No direct DB update at this stage |
| **Logs Impact** | [VOID] in description, excluded from counts | [VOID] in description, excluded from counts |
| **Reversible** | Would require re-uploading without [VOID] | ✅ Yes (Unvoid button) |
| **Field Modified** | `void` flag only | `void` flag only |

---

## 11. REMARK FIELD BEHAVIOR ACROSS DIFFERENT ENTRY POINTS

### Where remark comes from:
1. **TransmittalForm (line 360)**:
   ```jsx
   remark: (() => { 
     const base = d.remark || d.status || ""; 
     return d.void ? [base, "[VOID]"].filter(Boolean).join(" ") : base; 
   })(),
   ```
   - If void: appends "[VOID]"
   - If not void: uses as-is

2. **Database publish (line 1887)**:
   ```jsx
   remark: d.void ? d.remark : (src.remark || src.status || d.remark || ""),
   ```
   - If void: keeps existing remark (doesn't modify)
   - If not void: tries to pull from source (Excel data)

3. **Log generation (Submittal/Complete)**:
   ```jsx
   remark: d.remark || src.remark || src.status || "",
   ```
   - Uses remark as-is, no [VOID] append

---

## SUMMARY

1. **[VOID] in filename** → Auto-void triggered in HybridPublishDrawings
2. **Manual "Void Item" button** → Updates local state, creates [VOID] badge
3. **Remark field** → "[VOID]" appended ONLY in Transmittal exports (PDF/Excel), NOT in Submittal/Complete logs
4. **Void items excluded** → From "WE ARE SENDING YOU" category counts in Transmittal PDF
5. **Void items included** → In all table/log data with [VOID] indicator in description/remark
6. **Database VOID status** → Set automatically when revisions are superseded (separate mechanism)
