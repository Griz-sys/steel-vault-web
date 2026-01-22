"use client";

import { useEffect, useState, useRef } from "react";
import { useParams } from "next/navigation";
import TableComponent from "@/app/components/Table";
export default function DocumentLogPage() {
  const { id } = useParams();
  const [logs, setLogs] = useState([]);
  const [filtered, setFiltered] = useState([]);
  const [downloadProgress, setDownloadProgress] = useState({}); // { [rowId]: percent }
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

            // Keep main transmittal files, employee uploads, and client uploads
            const isTransmittalType = logType === 'TRANSMITTAL' || logType === 'TRANSMITTAL_ZIP';
            const isTransmittalPath = pathLower.includes('/transmittals/');
            const isEmployeeUpload = logType === 'EMPLOYEE_UPLOAD' || logType === 'NAVIGATE_EXISTING';
            const isClientUpload = logType === 'CLIENT_UPLOAD';
            return isTransmittalType || isTransmittalPath || isEmployeeUpload || isClientUpload;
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

  return (
    <div className="p-6">
      <h2 className="text-xl font-bold mb-4">Document Log for Project {id}</h2>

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
