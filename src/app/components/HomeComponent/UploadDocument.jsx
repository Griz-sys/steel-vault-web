'use client';

import React from 'react';
import FileTransferPanel from './FileTransferPanel';

export default function DocumentTable() {
  return (
    <div className="w-full max-w-7xl mx-auto p-4">
      <div className="flex justify-center mb-2">
        <FileTransferPanel useManualEmailContent />
      </div>
    </div>
  );
}
