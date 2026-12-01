import React, { useEffect, useRef, useState } from 'react';
import { FaEye, FaEdit, FaTrash } from 'react-icons/fa';
import { Link } from '@/lib/navigation';

const TableComponent = ({
  headers = [],
  keys = [],
  data = [],
  showActions = false,
  onView,
  onEdit,
  onDelete,
  actionHeaderText = "Action",
  cellClickHandlers = {},
  customColumns = [], 
  // Loading UX
  loading: loadingProp, // optional: parent-driven loading state
  emptyTimeoutMs = 8000, // how long to show Loading... before No data when length===0
}) => {
  const [currentPage, setCurrentPage] = useState(1);
  const rowsPerPage = 10;

  const totalPages = Math.ceil(data.length / rowsPerPage);
  const currentData = data.slice((currentPage - 1) * rowsPerPage, currentPage * rowsPerPage);

  // Local loading timeout fallback when parent doesn't provide loading
  const [timePassed, setTimePassed] = useState(false);
  const timerRef = useRef(null);

  useEffect(() => {
    // If there is data, ensure we are not in loading fallback
    if (Array.isArray(data) && data.length > 0) {
      if (timerRef.current) { clearTimeout(timerRef.current); timerRef.current = null; }
      setTimePassed(true);
      return;
    }
    // No data: start or reset timer
    setTimePassed(false);
    if (timerRef.current) { clearTimeout(timerRef.current); timerRef.current = null; }
    timerRef.current = setTimeout(() => setTimePassed(true), Math.max(0, Number(emptyTimeoutMs) || 0));
    return () => {
      if (timerRef.current) { clearTimeout(timerRef.current); timerRef.current = null; }
    };
  }, [Array.isArray(data) ? data.length : 0, emptyTimeoutMs]);

  const handlePageChange = (page) => {
    if (page >= 1 && page <= totalPages) setCurrentPage(page);
  };

  return (
    <div className="overflow-x-auto rounded-lg shadow-md">
      <table className="min-w-full divide-y divide-gray-200 bg-white">
        <thead className="bg-[#176993]">
          <tr>
            {headers.map((header, idx) => (
              <th key={idx} className="px-2 py-3 text-center text-sm font-medium text-white uppercase tracking-wider">
                {header}
              </th>
            ))}
            {customColumns.map((col, idx) => (
              <th key={`custom-head-${idx}`} className="px-4 py-3 text-center text-sm font-medium text-white uppercase tracking-wider">
                {col.header}
              </th>
            ))}
            {showActions && (
              <th className="px-4 py-3 text-center text-sm font-medium text-white uppercase tracking-wider">
                {actionHeaderText}
              </th>
            )}
          </tr>
        </thead>
        <tbody className="divide-y divide-gray-200">
          {currentData.length === 0 ? (
            <tr>
              <td colSpan={headers.length + customColumns.length + (showActions ? 1 : 0)} className="px-4 py-6 text-center text-gray-500">
                {loadingProp === true || (loadingProp === undefined && !timePassed)
                  ? 'Loading...'
                  : 'No data available.'}
              </td>
            </tr>
          ) : (
            currentData.map((row, rowIndex) => (
              <tr key={row.id || rowIndex} className="hover:bg-gray-50">
                {keys.map((key, cellIndex) => {
                  const handleClick = cellClickHandlers[key];
                  const raw = row[key];
                  let display = '-';
                  if (raw === null || raw === undefined) display = '-';
                  else if (typeof raw === 'object') {
                    if (raw.name) display = raw.name;
                    else display = JSON.stringify(raw);
                  } else display = String(raw);

                  return (
                    <td
                      key={cellIndex}
                      className={`px-4 py-3 text-center text-sm text-gray-700 ${
                        handleClick ? 'text-blue-600 underline cursor-pointer' : ''
                      }`}
                      onClick={() => handleClick && handleClick(row)}
                    >
                      {display}
                    </td>
                  );
                })}
                {customColumns.map((col, idx) => (
                  <td key={`custom-${idx}`} className="px-4 py-3 text-center text-sm text-gray-700">
                    {col.render(row)}
                  </td>
                ))}
                {showActions && (
                  <td className="px-4 py-3 text-center space-x-2">
                    {onView && <button onClick={() => onView(row)} className="text-blue-600 hover:text-blue-800" title="View"><FaEye /></button>}
                    {onEdit && <button onClick={() => onEdit(row)} className="text-yellow-500 hover:text-yellow-600" title="Edit"><FaEdit /></button>}
                    {onDelete && <button onClick={() => onDelete(row)} className="text-red-500 hover:text-red-600" title="Delete"><FaTrash /></button>}
                  </td>
                )}
              </tr>
            ))
          )}
        </tbody>
      </table>

      {/* Pagination */}
      {totalPages > 1 && (
        <div className="flex justify-center items-center mt-4 space-x-1">
          <button 
            onClick={() => handlePageChange(currentPage - 1)} 
            disabled={currentPage === 1} 
            className="px-4 py-2 bg-gray-200 text-gray-700 rounded hover:bg-gray-300 disabled:opacity-50 disabled:cursor-not-allowed transition"
          >
            Previous
          </button>
          
          {(() => {
            const pages = [];
            const showEllipsisThreshold = 7; // Show ellipsis if total pages > 7
            
            if (totalPages <= showEllipsisThreshold) {
              // Show all pages if total is small
              for (let i = 1; i <= totalPages; i++) {
                pages.push(
                  <button
                    key={i}
                    onClick={() => handlePageChange(i)}
                    className={`px-3 py-2 rounded transition ${
                      currentPage === i 
                        ? 'bg-[#176993] text-white font-semibold' 
                        : 'bg-gray-200 text-gray-700 hover:bg-gray-300'
                    }`}
                  >
                    {i}
                  </button>
                );
              }
            } else {
              // Smart pagination with ellipsis
              // Always show: first page, last page, current page ± 1
              const showFirst = currentPage > 3;
              const showLast = currentPage < totalPages - 2;
              
              if (showFirst) {
                pages.push(
                  <button
                    key={1}
                    onClick={() => handlePageChange(1)}
                    className="px-3 py-2 rounded bg-gray-200 text-gray-700 hover:bg-gray-300 transition"
                  >
                    1
                  </button>
                );
                if (currentPage > 4) {
                  pages.push(
                    <span key="ellipsis-start" className="px-2 py-2 text-gray-500">
                      ...
                    </span>
                  );
                }
              }
              
              // Show current page and neighbors
              const start = Math.max(1, currentPage - 1);
              const end = Math.min(totalPages, currentPage + 1);
              
              for (let i = start; i <= end; i++) {
                pages.push(
                  <button
                    key={i}
                    onClick={() => handlePageChange(i)}
                    className={`px-3 py-2 rounded transition ${
                      currentPage === i 
                        ? 'bg-[#176993] text-white font-semibold' 
                        : 'bg-gray-200 text-gray-700 hover:bg-gray-300'
                    }`}
                  >
                    {i}
                  </button>
                );
              }
              
              if (showLast) {
                if (currentPage < totalPages - 3) {
                  pages.push(
                    <span key="ellipsis-end" className="px-2 py-2 text-gray-500">
                      ...
                    </span>
                  );
                }
                pages.push(
                  <button
                    key={totalPages}
                    onClick={() => handlePageChange(totalPages)}
                    className="px-3 py-2 rounded bg-gray-200 text-gray-700 hover:bg-gray-300 transition"
                  >
                    {totalPages}
                  </button>
                );
              }
            }
            
            return pages;
          })()}
          
          <button 
            onClick={() => handlePageChange(currentPage + 1)} 
            disabled={currentPage === totalPages} 
            className="px-4 py-2 bg-gray-200 text-gray-700 rounded hover:bg-gray-300 disabled:opacity-50 disabled:cursor-not-allowed transition"
          >
            Next
          </button>
        </div>
      )}
    </div>
  );
};

export default TableComponent;
