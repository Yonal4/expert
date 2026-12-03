import React, { useEffect, useMemo, useState } from 'react';
import { FileSpreadsheet, FileText, Image as ImageIcon, RefreshCw, Search, Upload } from 'lucide-react';
import { INDUSTRY_DEFINITIONS, INDUSTRY_LIST } from '../../shared/industries';
import type { CaseRecord, DocumentRecord, IndustryId } from '../../shared/types';
import {
  EmptyState,
  ErrorBanner,
  ExtractionStatusTag,
  ProvenanceMarker,
} from '../components/ui/Primitives';
import { apiClient } from '../services/apiClient';

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const res = String(reader.result || '');
      const base64 = res.includes(',') ? res.split(',')[1] : res;
      resolve(base64);
    };
    reader.onerror = () => reject(new Error('Unable to read local file.'));
    reader.readAsDataURL(file);
  });
}

function parseCsvRows(text: string): string[][] {
  return text
    .trim()
    .split(/\r?\n/)
    .slice(0, 40)
    .map((line) => line.split(',').map((cell) => cell.trim().replace(/^"|"$/g, '')));
}

export function DocumentCenterView({
  documents,
  cases,
  initialSelectedDocId,
  onDocumentsChanged,
}: {
  documents: DocumentRecord[];
  cases: CaseRecord[];
  initialSelectedDocId: string | null;
  onDocumentsChanged: () => void;
}) {
  const [selectedDocId, setSelectedDocId] = useState<string | null>(initialSelectedDocId);
  const [searchQuery, setSearchQuery] = useState('');
  const [industryFilter, setIndustryFilter] = useState<string>('all');
  const [uploadIndustry, setUploadIndustry] = useState<IndustryId>('trade');
  const [uploadCaseId, setUploadCaseId] = useState<string>('');
  const [uploadClassification, setUploadClassification] = useState<string>(
    'Pending Classification'
  );
  const [uploading, setUploading] = useState(false);
  const [extractingId, setExtractingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [textPreview, setTextPreview] = useState<string | null>(null);
  const [loadingPreview, setLoadingPreview] = useState(false);

  const filteredDocs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return documents.filter((doc) => {
      if (industryFilter !== 'all' && doc.industry !== industryFilter) return false;
      if (q) {
        return (
          doc.fileName.toLowerCase().includes(q) ||
          doc.classification.toLowerCase().includes(q) ||
          doc.industry.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [documents, searchQuery, industryFilter]);

  const selectedDoc =
    filteredDocs.find((d) => d.id === selectedDocId) ||
    documents.find((d) => d.id === selectedDocId) ||
    filteredDocs[0] ||
    null;

  useEffect(() => {
    if (initialSelectedDocId) {
      setSelectedDocId(initialSelectedDocId);
    }
  }, [initialSelectedDocId]);

  useEffect(() => {
    let revokedUrl: string | null = null;
    if (!selectedDoc) {
      setPreviewUrl(null);
      setTextPreview(null);
      return;
    }

    setLoadingPreview(true);
    apiClient
      .fetchDocumentBlobUrl(selectedDoc.id)
      .then((res) => {
        revokedUrl = res.url;
        setPreviewUrl(res.url);
        setTextPreview(res.textPreview || null);
      })
      .catch(() => {
        setPreviewUrl(null);
        setTextPreview(null);
      })
      .finally(() => setLoadingPreview(false));

    return () => {
      if (revokedUrl) URL.revokeObjectURL(revokedUrl);
    };
  }, [selectedDoc?.id]);

  async function handleFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    setError(null);
    try {
      const base64 = await readFileAsBase64(file);
      const res = await apiClient.uploadDocument({
        fileName: file.name,
        mimeType: file.type || 'application/octet-stream',
        contentBase64: base64,
        industry: uploadIndustry,
        caseId: uploadCaseId || null,
        classification: uploadClassification,
        autoExtract: true,
      });
      setSelectedDocId(res.document.id);
      if (res.extractionWarning) {
        setError(
          `Uploaded "${res.document.fileName}", extraction notice: ${res.extractionWarning}`
        );
      }
      onDocumentsChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Document upload failed.');
    } finally {
      setUploading(false);
      e.target.value = '';
    }
  }

  async function handleReExtract(docId: string) {
    setExtractingId(docId);
    setError(null);
    try {
      await apiClient.extractDocument(docId);
      onDocumentsChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Document extraction failed.');
    } finally {
      setExtractingId(null);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 border-b border-slate-200/75 pb-6 lg:flex-row lg:items-end">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wider text-[#059669]">
            Evidence Repository
          </p>
          <h1 className="mt-1 font-display text-2xl font-bold tracking-tight text-[#111827]">
            Document Center & Viewer
          </h1>
          <p className="mt-1 text-sm text-[#64748B]">
            Upload PDFs, images, and spreadsheets with server-confined storage, structured
            extraction, source-location provenance, and version history.
          </p>
        </div>

        {/* Upload Controls */}
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Upload industry workspace"
            value={uploadIndustry}
            onChange={(e) => setUploadIndustry(e.target.value as IndustryId)}
            className="rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs text-[#111827]"
          >
            {INDUSTRY_LIST.map((ind) => (
              <option key={ind.id} value={ind.id}>
                {ind.shortName}
              </option>
            ))}
          </select>

          <select
            aria-label="Link to case"
            value={uploadCaseId}
            onChange={(e) => setUploadCaseId(e.target.value)}
            className="max-w-[180px] rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs text-[#111827]"
          >
            <option value="">Unassigned Document</option>
            {cases.map((c) => (
              <option key={c.id} value={c.id}>
                {c.referenceCode}
              </option>
            ))}
          </select>

          <select
            aria-label="Document classification"
            value={uploadClassification}
            onChange={(e) => setUploadClassification(e.target.value)}
            className="max-w-[190px] rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs text-[#111827]"
          >
            <option value="Pending Classification">Auto-Classify with AI</option>
            {INDUSTRY_DEFINITIONS[uploadIndustry].documentClassifications.map((cls) => (
              <option key={cls} value={cls}>
                {cls}
              </option>
            ))}
          </select>

          <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-[#059669] px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#047857] whitespace-nowrap">
            <Upload className="h-3.5 w-3.5" />
            <span>{uploading ? 'Uploading...' : 'Upload PDF / Image / CSV'}</span>
            <input
              type="file"
              accept=".pdf,.png,.jpg,.jpeg,.webp,.csv,.tsv,.txt,.json"
              onChange={handleFileSelect}
              disabled={uploading}
              className="sr-only"
            />
          </label>
        </div>
      </div>

      {error && <ErrorBanner message={error} onDismiss={() => setError(null)} />}

      {documents.length === 0 ? (
        <EmptyState
          title="No documents uploaded to this organization"
          description="Upload a PDF, scanned image, or CSV/TSV spreadsheet. EXPERTOS stores files in tenant-isolated server storage and extracts verifiable fields linked to page or row locations."
        />
      ) : (
        <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
          {/* Document List */}
          <div className="space-y-3 xl:col-span-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-sm font-semibold text-[#111827]">
                Organization Files ({filteredDocs.length})
              </h2>
              <select
                aria-label="Filter files by industry"
                value={industryFilter}
                onChange={(e) => setIndustryFilter(e.target.value)}
                className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] text-[#111827]"
              >
                <option value="all">All</option>
                {INDUSTRY_LIST.map((ind) => (
                  <option key={ind.id} value={ind.id}>
                    {ind.shortName}
                  </option>
                ))}
              </select>
            </div>

            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#94A3B8]" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search file name or classification..."
                className="w-full rounded-xl border border-slate-200 bg-white py-1.5 pl-8 pr-3 text-xs text-[#111827] placeholder-[#94A3B8] focus:border-[#059669] focus:outline-none"
              />
            </div>

            <div className="surface-card max-h-[640px] divide-y divide-slate-100 overflow-y-auto rounded-2xl">
              {filteredDocs.length === 0 ? (
                <p className="p-6 text-center text-xs text-[#64748B]">
                  No documents match your filter.
                </p>
              ) : (
                filteredDocs.map((doc) => {
                  const active = selectedDoc?.id === doc.id;
                  const Icon =
                    doc.kind === 'spreadsheet'
                      ? FileSpreadsheet
                      : doc.kind === 'image'
                        ? ImageIcon
                        : FileText;
                  return (
                    <button
                      key={doc.id}
                      type="button"
                      onClick={() => setSelectedDocId(doc.id)}
                      className={`flex w-full items-start gap-3 p-3.5 text-left transition-colors ${
                        active ? 'bg-emerald-500/[0.06]' : 'hover:bg-[#F8FAFC]'
                      }`}
                    >
                      <Icon
                        className={`mt-0.5 h-4 w-4 shrink-0 ${
                          active ? 'text-[#059669]' : 'text-[#64748B]'
                        }`}
                      />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium text-[#111827]">{doc.fileName}</p>
                        <p className="mt-0.5 text-xs text-[#64748B]">
                          {INDUSTRY_DEFINITIONS[doc.industry].shortName} · {doc.classification}
                        </p>
                        <div className="mt-2 flex items-center justify-between gap-2">
                          <ExtractionStatusTag status={doc.extractionStatus} />
                          <span className="font-mono text-[11px] text-[#94A3B8] tabular-nums">
                            {(doc.sizeBytes / 1024).toFixed(1)} KB
                          </span>
                        </div>
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </div>

          {/* Document Viewer & Extracted Facts */}
          {selectedDoc && (
            <div className="space-y-5 xl:col-span-8">
              <div className="surface-card rounded-2xl p-5">
                <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200/75 pb-4">
                  <div>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-[#64748B]">
                      <span>{INDUSTRY_DEFINITIONS[selectedDoc.industry].name}</span>
                      <span aria-hidden="true">·</span>
                      <span>{selectedDoc.classification}</span>
                      <span aria-hidden="true">·</span>
                      <span>Uploaded by {selectedDoc.uploadedByName}</span>
                    </div>
                    <h2 className="mt-1 font-display text-lg font-semibold text-[#111827]">
                      {selectedDoc.fileName}
                    </h2>
                  </div>
                  <div className="flex items-center gap-2.5">
                    <ExtractionStatusTag status={selectedDoc.extractionStatus} />
                    <button
                      type="button"
                      onClick={() => handleReExtract(selectedDoc.id)}
                      disabled={extractingId === selectedDoc.id}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-[#111827] transition-colors hover:bg-[#F8FAFC] disabled:opacity-60"
                    >
                      <RefreshCw
                        className={`h-3.5 w-3.5 ${
                          extractingId === selectedDoc.id ? 'animate-spin' : ''
                        }`}
                      />
                      <span>
                        {extractingId === selectedDoc.id ? 'Extracting...' : 'Run AI Extraction'}
                      </span>
                    </button>
                  </div>
                </div>

                {selectedDoc.summary && (
                  <p className="mt-3 text-sm text-[#475569]">{selectedDoc.summary}</p>
                )}

                {selectedDoc.extractionError && (
                  <div className="mt-3">
                    <ErrorBanner message={selectedDoc.extractionError} />
                  </div>
                )}

                {/* Document Preview Surface */}
                <div className="mt-4 overflow-hidden rounded-xl border border-slate-200/80 bg-[#F8FAFC]">
                  {loadingPreview ? (
                    <div className="p-8 text-center text-xs text-[#64748B]">
                      Loading authenticated file preview...
                    </div>
                  ) : selectedDoc.kind === 'image' && previewUrl ? (
                    <div className="flex justify-center p-4">
                      <img
                        src={previewUrl}
                        alt={selectedDoc.fileName}
                        referrerPolicy="no-referrer"
                        className="max-h-[420px] rounded-lg border border-slate-200 object-contain"
                      />
                    </div>
                  ) : selectedDoc.kind === 'pdf' && previewUrl ? (
                    <iframe
                      src={previewUrl}
                      title={selectedDoc.fileName}
                      className="h-[420px] w-full bg-white"
                    />
                  ) : textPreview ? (
                    selectedDoc.fileName.toLowerCase().endsWith('.csv') ? (
                      <div className="max-h-[340px] overflow-x-auto">
                        <table className="w-full text-left font-mono text-xs">
                          <tbody className="divide-y divide-slate-200/80">
                            {parseCsvRows(textPreview).map((row, rIdx) => (
                              <tr
                                key={rIdx}
                                className={rIdx === 0 ? 'bg-[#F1F5F9] font-semibold' : 'bg-white'}
                              >
                                {row.map((cell, cIdx) => (
                                  <td key={cIdx} className="px-3 py-2 whitespace-nowrap">
                                    {cell}
                                  </td>
                                ))}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    ) : (
                      <pre className="max-h-[340px] overflow-auto whitespace-pre-wrap p-4 font-mono text-xs text-[#111827]">
                        {textPreview}
                      </pre>
                    )
                  ) : (
                    <div className="p-8 text-center text-xs text-[#64748B]">
                      Preview unavailable for this binary format. Use AI extraction to inspect
                      structured fields.
                    </div>
                  )}
                </div>
              </div>

              {/* Extracted Structured Facts */}
              <div className="surface-card rounded-2xl p-5">
                <div className="flex items-center justify-between">
                  <h3 className="font-display text-sm font-semibold text-[#111827]">
                    Extracted Facts ({selectedDoc.extractedFacts.length})
                  </h3>
                  <ProvenanceMarker kind="extracted_fact" />
                </div>

                {selectedDoc.extractedFacts.length === 0 ? (
                  <p className="mt-3 text-xs text-[#64748B]">
                    No structured facts extracted yet. Click &ldquo;Run AI Extraction&rdquo; to
                    parse fields with source locations.
                  </p>
                ) : (
                  <div className="mt-3 overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-slate-200/75 text-[#64748B]">
                        <tr>
                          <th className="py-2 pr-3 font-medium">Field</th>
                          <th className="py-2 pr-3 font-medium">Value</th>
                          <th className="py-2 pr-3 font-medium">Source Location</th>
                          <th className="py-2 font-medium">Confidence</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {selectedDoc.extractedFacts.map((f) => (
                          <tr key={f.id}>
                            <td className="py-2.5 pr-3 font-medium text-[#111827]">
                              {f.fieldLabel}
                            </td>
                            <td className="py-2.5 pr-3 font-mono text-[#111827] tabular-nums">
                              {f.value}
                            </td>
                            <td className="py-2.5 pr-3 text-[#64748B]">{f.sourceLocation}</td>
                            <td className="py-2.5 capitalize text-[#64748B]">{f.confidence}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {/* Document History */}
              <div className="surface-card rounded-2xl p-5">
                <h3 className="font-display text-sm font-semibold text-[#111827]">
                  Document Audit History
                </h3>
                <div className="mt-3 space-y-2.5 text-xs">
                  {selectedDoc.history.map((h) => (
                    <div
                      key={h.id}
                      className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2 last:border-0 last:pb-0"
                    >
                      <div>
                        <span className="font-semibold text-[#111827]">{h.action}</span>
                        <span className="text-[#64748B]"> · {h.detail}</span>
                      </div>
                      <span className="font-mono text-[11px] text-[#94A3B8] tabular-nums">
                        {h.actorName} · {new Date(h.timestamp).toLocaleString()}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
