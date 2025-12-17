'use client';

import React, { useEffect, useState, useRef } from 'react';
import { FaFolder, FaFileArchive, FaFileAlt, FaTimes } from 'react-icons/fa';
import useClientStore from '../../../../stores/clientStore';

const FolderStructure = () => {
  const folderStructure = useClientStore((state) => state.folderStructure);
  const setFolderStructure = useClientStore((state) => state.setFolderStructure);

  const [mainZip, setMainZip] = useState('');
  const [sections, setSections] = useState([]);
  const hasMounted = useRef(false);

  const defaultFileDetails = {
    category: '',
    size: 'A1',
    extension: 'pdf',
    electronicName: 'All',
  };

  useEffect(() => {
    if (folderStructure?.mainZip || folderStructure?.sections?.length) {
      setMainZip(folderStructure.mainZip || '');
      // Ensure legacy flat nodes get a children array
      const normalize = (nodes) => (Array.isArray(nodes)
        ? nodes.map((n) => ({ ...(n || {}), children: Array.isArray(n?.children) ? n.children : [] }))
        : []);
      setSections(normalize(folderStructure.sections || []));
    }
    hasMounted.current = true;
  }, []);

  useEffect(() => {
    if (hasMounted.current) {
      const isChanged =
        folderStructure.mainZip !== mainZip ||
        JSON.stringify(folderStructure.sections) !== JSON.stringify(sections);

      if (isChanged) {
        setFolderStructure({ mainZip, sections });
      }
    }
  }, [mainZip, sections]);

  // Helpers to update tree by path (path is array of indexes)
  const setAtPath = (nodes, path, updater) => {
    if (!path || path.length === 0) return updater(nodes);
    const [head, ...rest] = path;
    return nodes.map((n, i) => {
      if (i !== head) return n;
      if (rest.length === 0) return updater(n);
      return { ...n, children: setAtPath(n.children || [], rest, updater) };
    });
  };

  const addSection = (type, path = []) => {
    const newNode = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2,6)}`,
      type,
      name: '',
      fileType: 'Uploaded',
      fileDetails: { ...defaultFileDetails },
      children: [],
    };
    if (!path || path.length === 0) {
      setSections((prev) => [...prev, newNode]);
      return;
    }
    setSections((prev) => setAtPath(prev, path, (node) => ({ ...node, children: [...(node.children || []), newNode] })));
  };

  const updateSection = (path, key, value) => {
    if (!Array.isArray(path) || path.length === 0) return;
    setSections((prev) => setAtPath(prev, path, (node) => ({ ...node, [key]: value })));
  };

  const updateFileDetail = (path, field, value) => {
    if (!Array.isArray(path) || path.length === 0) return;
    setSections((prev) => setAtPath(prev, path, (node) => ({
      ...node,
      fileDetails: { ...(node.fileDetails || {}), [field]: value },
    })));
  };

  const removeSection = (path) => {
    if (!Array.isArray(path) || path.length === 0) return;
    if (path.length === 1) {
      const idx = path[0];
      setSections((prev) => prev.filter((_, i) => i !== idx));
      return;
    }
    const parentPath = path.slice(0, -1);
    const removeIdx = path[path.length - 1];
    setSections((prev) => setAtPath(prev, parentPath, (node) => ({
      ...node,
      children: (node.children || []).filter((_, i) => i !== removeIdx),
    })));
  };

  // When sections change, persist to store

  // Recursive render for tree nodes
  const renderNode = (node, path, depth = 0) => {
    const indent = { paddingLeft: depth * 18 };
    return (
      <div key={node.id || path.join('-')} style={indent} className="space-y-2">
        {(node.type === 'folder' || node.type === 'zip') && (
          <div className="space-y-2">
            <div className="flex items-center space-x-2 border-l-2 pl-3">
              {node.type === 'folder' ? (
                <FaFolder className="text-yellow-500" />
              ) : (
                <FaFileArchive className="text-blue-500" />
              )}
              <label className="font-semibold">{node.type.toUpperCase()}</label>
              <input
                value={node.name}
                onChange={(e) => updateSection(path, 'name', e.target.value)}
                className="border rounded px-2 py-1 w-48"
                placeholder={`Enter ${node.type} name`}
              />
              <button type="button" onClick={(e) => { e.preventDefault(); e.stopPropagation(); removeSection(path); }} className="text-red-600">
                <FaTimes />
              </button>
            </div>
            <div className="ml-6 space-x-2">
              <button type="button" onClick={(e) => { e.preventDefault(); e.stopPropagation(); addSection('folder', path); }} className="bg-yellow-100 px-2 py-1 border rounded text-xs">Add Folder</button>
              <button type="button" onClick={(e) => { e.preventDefault(); e.stopPropagation(); addSection('zip', path); }} className="bg-blue-100 px-2 py-1 border rounded text-xs">Add Zip</button>
              <button type="button" onClick={(e) => { e.preventDefault(); e.stopPropagation(); addSection('file', path); }} className="bg-green-100 px-2 py-1 border rounded text-xs">Add File</button>
            </div>
          </div>
        )}

        {node.type === 'file' && (
          <div className="space-y-4">
            <div className="flex items-center space-x-2 border-l-2 pl-3">
              <FaFileAlt className="text-green-500" />
              <label className="font-semibold">ADD FILES</label>
              <button type="button" onClick={(e) => { e.preventDefault(); e.stopPropagation(); removeSection(path); }} className="text-red-600">
                <FaTimes />
              </button>
            </div>

            <div className="grid grid-cols-4 gap-4 mt-2">
              <label>Item Category</label>
              <select
                className="border rounded px-2 py-1"
                value={node.fileDetails?.category || ''}
                onChange={(e) => updateFileDetail(path, 'category', e.target.value)}
              >
                <option value="">Item Category</option>
                <option value="Anchor Bolt">ANCHOR BOLT & ERECTION DRAWINGS</option>
                <option value="Fabrication">FABRICATION DRAWINGS</option>
              </select>

              <label>Size</label>
              <select
                className="border rounded px-2 py-1"
                value={node.fileDetails?.size || 'A1'}
                onChange={(e) => updateFileDetail(path, 'size', e.target.value)}
              >
                <option value="A1">A1</option>
                <option value="A2">A2</option>
                <option value="A3">A3</option>
              </select>

              <label>Extension</label>
              <select
                className="border rounded px-2 py-1"
                value={node.fileDetails?.extension || 'pdf'}
                onChange={(e) => updateFileDetail(path, 'extension', e.target.value)}
              >
                <option value="pdf">pdf</option>
                <option value="docx">docx</option>
                <option value="xlsx">xlsx</option>
              </select>

              <label>Electronic Name</label>
              <select
                className="border rounded px-2 py-1"
                value={node.fileDetails?.electronicName || 'All'}
                onChange={(e) => updateFileDetail(path, 'electronicName', e.target.value)}
              >
                <option value="All">All</option>
                <option value="Drawing">Drawing</option>
                <option value="Report">Report</option>
              </select>
            </div>

            <div className="flex items-center gap-6 mt-2">
              {['Uploaded', 'Extra', 'Others'].map((label) => (
                <label key={label} className="flex items-center space-x-1">
                  <input
                    type="radio"
                    name={`fileType-${path.join('-')}`} // isolate by path
                    value={label}
                    checked={node.fileType === label}
                    onChange={(e) => updateSection(path, 'fileType', e.target.value)}
                  />
                  <span>{label}</span>
                </label>
              ))}
            </div>
          </div>
        )}

        {/* Render children recursively */}
        {(node.children || []).map((child, ci) => renderNode(child, [...path, ci], depth + 1))}
      </div>
    );
  };

  return (
    <div className="p-6 space-y-4 text-sm">
      {/* MAIN ZIP */}
      <div className="flex items-center space-x-4">
        <label className="font-semibold whitespace-nowrap">MAIN ZIP</label>
        <input
          value={mainZip}
          onChange={(e) => setMainZip(e.target.value)}
          className="border rounded px-3 py-1 w-60"
          placeholder="Enter main ZIP name"
        />
          <div className="space-x-2">
            <button
              type="button"
              onClick={(e) => { e.preventDefault(); e.stopPropagation(); addSection('folder'); }}
              className="bg-yellow-100 px-2 py-1 border rounded text-xs"
            >Add Folder</button>
            <button
              type="button"
              onClick={(e) => { e.preventDefault(); e.stopPropagation(); addSection('zip'); }}
              className="bg-blue-100 px-2 py-1 border rounded text-xs"
            >Add Zip</button>
            <button
              type="button"
              onClick={(e) => { e.preventDefault(); e.stopPropagation(); addSection('file'); }}
              className="bg-green-100 px-2 py-1 border rounded text-xs"
            >Add File</button>
          </div>
      </div>
        {/* SECTION RENDER: recursive */}
        {sections.map((s, i) => renderNode(s, [i], 0))}
    </div>
  );
};

export default FolderStructure;
