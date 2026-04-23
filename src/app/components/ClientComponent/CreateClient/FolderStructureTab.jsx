'use client';
import React, { useEffect, useState, useRef } from 'react';
import { FaFolder, FaFileArchive, FaFileAlt, FaTimes, FaInfoCircle } from 'react-icons/fa';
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

  // Load Zustand data on mount or when resetForm is called
 // Load existing Zustand data only once on mount
   useEffect(() => {
    if (folderStructure?.mainZip || folderStructure?.sections?.length) {
      setMainZip(folderStructure.mainZip || '');
      setSections(folderStructure.sections || []);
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

  const addSection = (type) => {
    setSections((prev) => [
      ...prev,
      {
        type,
        name: '',
        fileType: 'Uploaded',
        fileDetails: { ...defaultFileDetails },
      },
    ]);
  };

  const updateSection = (index, key, value) => {
    setSections((prev) =>
      prev.map((section, i) =>
        i === index ? { ...section, [key]: value } : section
      )
    );
  };

  const updateFileDetail = (index, field, value) => {
    setSections((prev) =>
      prev.map((section, i) =>
        i === index
          ? {
              ...section,
              fileDetails: {
                ...section.fileDetails,
                [field]: value,
              },
            }
          : section
      )
    );
  };

  const removeSection = (index) => {
    setSections((prev) => prev.filter((_, i) => i !== index));
  };

  return (
    <div className="p-6 space-y-4 text-sm">
      {/* MAIN ZIP */}
      <div className="flex items-center space-x-4">
        <label className="font-semibold whitespace-nowrap flex items-center gap-2">
          MAIN ZIP
          <FaInfoCircle
            className="text-blue-500 cursor-pointer"
            title={
              "Define how Uploaded (drawings) and Extra files are routed: " +
              "each ADD FILES rule filters by Source (Uploaded/Extra), then Electronic Name, " +
              "then Extension, then Item Category (Shop/Erection/Part for Uploaded). " +
              "Rules are applied in that priority and each file goes to exactly one folder. " +
              "Files not matched by any rule are placed in an Other/ folder in the final ZIP."
            }
          />
        </label>
        <input
          value={mainZip}
          onChange={(e) => setMainZip(e.target.value)}
          className="border rounded px-3 py-1 w-60"
          placeholder="Enter main ZIP name"
        />
        <div className="space-x-2">
          <button onClick={() => addSection('folder')} className="bg-yellow-100 px-2 py-1 border rounded text-xs">Add Folder</button>
          <button onClick={() => addSection('zip')} className="bg-blue-100 px-2 py-1 border rounded text-xs">Add Zip</button>
          <button onClick={() => addSection('file')} className="bg-green-100 px-2 py-1 border rounded text-xs">Add File</button>
        </div>
      </div>

      {/* SECTION RENDER */}
      {sections.map((section, index) => (
        <div key={index} className="ml-8 space-y-2">
          {(section.type === 'folder' || section.type === 'zip') && (
            <div className="space-y-2">
              <div className="flex items-center space-x-2">
                {section.type === 'folder' ? (
                  <FaFolder className="text-yellow-500" />
                ) : (
                  <FaFileArchive className="text-blue-500" />
                )}
                <label className="font-semibold">{section.type.toUpperCase()}</label>
                <input
                  value={section.name}
                  onChange={(e) => updateSection(index, 'name', e.target.value)}
                  className="border rounded px-2 py-1 w-48"
                  placeholder={`Enter ${section.type} name`}
                />
                <button onClick={() => removeSection(index)} className="text-red-600">
                  <FaTimes />
                </button>
              </div>
              <div className="ml-6 space-x-2">
                <button onClick={() => addSection('folder')} className="bg-yellow-100 px-2 py-1 border rounded text-xs">Add Folder</button>
                <button onClick={() => addSection('zip')} className="bg-blue-100 px-2 py-1 border rounded text-xs">Add Zip</button>
                <button onClick={() => addSection('file')} className="bg-green-100 px-2 py-1 border rounded text-xs">Add File</button>
              </div>
            </div>
          )}

          {section.type === 'file' && (
            <div className="space-y-4">
              <div className="flex items-center space-x-2">
                <FaFileAlt className="text-green-500" />
                <label className="font-semibold">ADD FILES</label>
                <button onClick={() => removeSection(index)} className="text-red-600">
                  <FaTimes />
                </button>
              </div>

              <div className="grid grid-cols-4 gap-4 mt-2">
                <label>Item Category (Uploaded)</label>
                <select
                  className="border rounded px-2 py-1"
                  value={section.fileDetails.category}
                  onChange={(e) => updateFileDetail(index, 'category', e.target.value)}
                >
                  <option value="">Item Category</option>
                  <option value="All">ALL</option>
                  <option value="Shop Drawing">SHOP DRAWING</option>
                  <option value="Erection Drawing">ANCHOR BOLT & ERECTION DRAWINGS</option>
                  <option value="Part Drawing">PART DRAWING</option>
                  <option value="VOID">VOID</option>
                  <option value="HOLD">HOLD</option>
                </select>

                <label>Size</label>
                <select
                  className="border rounded px-2 py-1"
                  value={section.fileDetails.size}
                  onChange={(e) => updateFileDetail(index, 'size', e.target.value)}
                >
                  <option value="A1">A1</option>
                  <option value="A2">A2</option>
                  <option value="A3">A3</option>
                  <option value="A4">A4</option>
                </select>

                <label>Extension</label>
                <select
                  className="border rounded px-2 py-1"
                  value={section.fileDetails.extension}
                  onChange={(e) => updateFileDetail(index, 'extension', e.target.value)}
                >
                  <option value="All">All</option>
                  <option value="pdf">pdf</option>
                  <option value="dxf">dxf</option>
                  <option value="nc">nc</option>
                  <option value="nc1">nc1</option>
                  <option value="kss">kss</option>
                  <option value="xml">xml</option>
                  <option value="smlx">smlx</option>
                  <option value="eje">eje</option>
                  <option value="xsr">xsr</option>
                  <option value="dwg">dwg</option>
                  <option value="xls">xls</option>
                  <option value="db1">db1</option>
                  <option value="ifc">ifc</option>
                  <option value="tbp">tbp</option>
                  <option value="zip">zip</option>
                  <option value="stp">stp</option>
                  <option value="bswx">bswx</option>
                  <option value="step">step</option>
                  <option value="xfr">xfr</option>
                  <option value="sfr">sfr</option>
                  <option value="nwc">nwc</option>
                  <option value="nwd">nwd</option>
                  <option value="rvt">rvt</option>
                  <option value="doc">doc</option>
                  <option value="agtx">agtx</option>
                  <option value="xcr">xcr</option>
                  <option value="pfxt">pfxt</option>
                  <option value="epm">epm</option>
                  <option value="enc">enc</option>
                  <option value="txt">txt</option>
                  <option value="calc">txt</option>
                </select>

                <label>Electronic Name</label>
                <select
                  className="border rounded px-2 py-1"
                  value={section.fileDetails.electronicName}
                  onChange={(e) => updateFileDetail(index, 'electronicName', e.target.value)}
                >
                  <option value="All">All</option>
                  <option value="FabTrol">FabTrol</option>
                  <option value="FabSuite">FabSuite</option>
                  <option value="Bolt List">Bolt List</option>
                  <option value="ABM">ABM</option>
                  <option value="3D Model">3D Model</option>
                  <option value="shop bolt">shop bolt</option>
                  <option value="field bolt">field bolt</option>
                  <option value="Hardware">Hardware</option>
                  <option value="Hold">Hold</option>
                  <option value="Paint">Paint</option>
                  <option value="MODEL">MODEL</option>
                  <option value="Drawing_List">Drawing_List</option>
                  <option value="FieldBolt">FieldBolt</option>
                  <option value="Field Shop">Field Shop</option>
                  <option value="Field">Field</option>
                  <option value="Material List">Material List</option>
                  <option value="Shop">Shop</option>
                  <option value="BOLT">BOLT</option>
                  <option value="STUD">STUD</option>
                  <option value="EPM">EPM</option>
                  <option value="rvt">rvt</option>
                  <option value="bswx">bswx</option>
                  <option value="nwc">nwc</option>
                  <option value="nwd">nwd</option>
                  <option value="Stud List">Stud List</option>
                  <option value="AML">AML</option>
                  <option value="Count List">Count List</option>
                  <option value="Member count">Member count</option>
                  <option value="Material List 2">Material List</option>
                  <option value="Hardware list">Hardware list</option>
                  <option value="Paint list">Paint list</option>
                  <option value="Transmittal">Transmittal</option>
                  <option value="Tekla Model">Tekla Model</option>
                  {/* New Electronic Name options */}
                  <option value="BFA">BFA</option>
                  <option value="Trans">Trans</option>
                  <option value="Hold List">Hold List</option>
                  <option value="VOID Log">VOID Log</option>
                  <option value="Engineering Calc">Engineering Calc</option>
                  <option value="Other">Other</option>
                  <option value="Rail dxf">Rail dxf</option>
                  <option value="ZEMAN">ZEMAN</option>
                  <option value="Assembly list">Assembly list</option>
                  <option value="Drawing list">Drawing list</option>
                  <option value="Perf">Perf</option>
                  <option value="VOID">VOID</option>
                  <option value="CAMBER">CAMBER</option>
                  <option value="Batch Print">Batch Print</option>
                  <option value="Calcs">Calcs</option>
                  <option value="DBA">DBA</option>
                  <option value="Part Mark">Part Mark</option>
                  <option value="Fabstation">Fabstation</option>
                  <option value="E">E</option>
                  <option value="AB">AB</option>
                  <option value="EM">EM</option>
                  <option value="STATION">STATION</option>
                </select>
              </div>

              <div className="flex items-center gap-6 mt-2">
                {['Uploaded', 'Extra'].map((label) => (
                  <label key={label} className="flex items-center space-x-1">
                    <input
                      type="radio"
                      name={`fileType-${index}`} // isolate by index
                      value={label}
                      checked={section.fileType === label}
                      onChange={(e) => updateSection(index, 'fileType', e.target.value)}
                    />
                    <span>{label}</span>
                  </label>
                ))}
              </div>
            </div>
          )}
        </div>
      ))}
    </div>
  );
};

export default FolderStructure;
