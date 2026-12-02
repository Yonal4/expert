import crypto from 'node:crypto';
import type {
  CaseRecord,
  DocumentRecord,
  KnowledgeArticle,
} from '../../shared/types';
import { saveUploadedFile } from '../data/store';
import { runDeterministicValidations } from './validators';

/**
 * Generates explicitly marked SYNTHETIC evaluation records ONLY when an administrator
 * explicitly requests a synthetic evaluation test pack in Knowledge / Evaluations.
 * Never loaded automatically into customer workspaces.
 */
export function buildSyntheticEvaluationPack(
  orgId: string,
  actorUserId: string,
  actorName: string
): {
  cases: CaseRecord[];
  documents: DocumentRecord[];
  knowledgeArticles: KnowledgeArticle[];
} {
  const now = new Date().toISOString();
  const caseId = `case_${crypto.randomUUID()}`;
  const poDocId = `doc_${crypto.randomUUID()}`;
  const invDocId = `doc_${crypto.randomUUID()}`;
  const packDocId = `doc_${crypto.randomUUID()}`;

  const poCsv = [
    'PO_Number,Buyer,Supplier,SKU,Description,Quantity,Unit_Price_USD,Total_USD,Incoterms,HS_Code',
    'SYNTH-PO-901,Northstar Industrial Components,Pacific Precision Metals,VALVE-440,Stainless Steel Manifold Valve,500,42.00,21000.00,FOB Shanghai,8481.80',
  ].join('\n');

  const invCsv = [
    'Invoice_Number,PO_Reference,Supplier,SKU,Description,Quantity,Unit_Price_USD,Total_USD,Incoterms,HS_Code',
    'SYNTH-INV-772,SYNTH-PO-901,Pacific Precision Metals,VALVE-440,Stainless Steel Manifold Valve,480,42.00,21000.00,FOB Shanghai,8481.80',
  ].join('\n');

  const packCsv = [
    'Packing_List_ID,Invoice_Reference,SKU,Quantity,Cartons,Gross_Weight_KG',
    'SYNTH-PL-310,SYNTH-INV-772,VALVE-440,480,24,1152.0',
  ].join('\n');

  const poStorage = saveUploadedFile(orgId, 'SYNTHETIC_PO_901.csv', Buffer.from(poCsv, 'utf8'));
  const invStorage = saveUploadedFile(orgId, 'SYNTHETIC_Commercial_Invoice_772.csv', Buffer.from(invCsv, 'utf8'));
  const packStorage = saveUploadedFile(orgId, 'SYNTHETIC_Packing_List_310.csv', Buffer.from(packCsv, 'utf8'));

  const poDoc: DocumentRecord = {
    id: poDocId,
    orgId,
    caseId,
    industry: 'trade',
    fileName: 'SYNTHETIC_PO_901.csv',
    mimeType: 'text/csv',
    kind: 'spreadsheet',
    sizeBytes: Buffer.byteLength(poCsv, 'utf8'),
    classification: 'Purchase Order',
    extractionStatus: 'extracted',
    summary: '[SYNTHETIC TEST PACK] Purchase Order for 500 units of VALVE-440 at $42.00/unit ($21,000.00 FOB Shanghai).',
    storageFileName: poStorage,
    uploadedByUserId: actorUserId,
    uploadedByName: actorName,
    uploadedAt: now,
    extractedFacts: [
      {
        id: `fact_${crypto.randomUUID()}`,
        fieldKey: 'quantity',
        fieldLabel: 'Ordered Quantity',
        value: '500 units',
        numericValue: 500,
        unit: 'units',
        sourceDocumentId: poDocId,
        sourceDocumentName: 'SYNTHETIC_PO_901.csv',
        sourceLocation: 'Row 2 · Column Quantity',
        confidence: 'high',
      },
      {
        id: `fact_${crypto.randomUUID()}`,
        fieldKey: 'incoterm',
        fieldLabel: 'Incoterms 2020',
        value: 'FOB Shanghai',
        sourceDocumentId: poDocId,
        sourceDocumentName: 'SYNTHETIC_PO_901.csv',
        sourceLocation: 'Row 2 · Column Incoterms',
        confidence: 'high',
      },
      {
        id: `fact_${crypto.randomUUID()}`,
        fieldKey: 'hs_code',
        fieldLabel: 'HS Tariff Code',
        value: '8481.80',
        sourceDocumentId: poDocId,
        sourceDocumentName: 'SYNTHETIC_PO_901.csv',
        sourceLocation: 'Row 2 · Column HS_Code',
        confidence: 'high',
      },
    ],
    history: [
      {
        id: `dh_${crypto.randomUUID()}`,
        timestamp: now,
        actorName,
        action: 'Synthetic Test Pack Imported',
        detail: 'Loaded synthetic Purchase Order fixture for deterministic rule testing.',
      },
    ],
  };

  const invDoc: DocumentRecord = {
    id: invDocId,
    orgId,
    caseId,
    industry: 'trade',
    fileName: 'SYNTHETIC_Commercial_Invoice_772.csv',
    mimeType: 'text/csv',
    kind: 'spreadsheet',
    sizeBytes: Buffer.byteLength(invCsv, 'utf8'),
    classification: 'Commercial Invoice',
    extractionStatus: 'extracted',
    summary: '[SYNTHETIC TEST PACK] Commercial Invoice billing 480 units at $42.00/unit yet stating $21,000.00 total.',
    storageFileName: invStorage,
    uploadedByUserId: actorUserId,
    uploadedByName: actorName,
    uploadedAt: now,
    extractedFacts: [
      {
        id: `fact_${crypto.randomUUID()}`,
        fieldKey: 'quantity',
        fieldLabel: 'Invoiced Quantity',
        value: '480 units',
        numericValue: 480,
        unit: 'units',
        sourceDocumentId: invDocId,
        sourceDocumentName: 'SYNTHETIC_Commercial_Invoice_772.csv',
        sourceLocation: 'Row 2 · Column Quantity',
        confidence: 'high',
      },
      {
        id: `fact_${crypto.randomUUID()}`,
        fieldKey: 'unit_price',
        fieldLabel: 'Unit Price',
        value: '$42.00',
        numericValue: 42,
        unit: 'USD',
        sourceDocumentId: invDocId,
        sourceDocumentName: 'SYNTHETIC_Commercial_Invoice_772.csv',
        sourceLocation: 'Row 2 · Column Unit_Price_USD',
        confidence: 'high',
      },
      {
        id: `fact_${crypto.randomUUID()}`,
        fieldKey: 'invoice_total',
        fieldLabel: 'Invoice Total',
        value: '$21,000.00',
        numericValue: 21000,
        unit: 'USD',
        sourceDocumentId: invDocId,
        sourceDocumentName: 'SYNTHETIC_Commercial_Invoice_772.csv',
        sourceLocation: 'Row 2 · Column Total_USD',
        confidence: 'high',
      },
    ],
    history: [
      {
        id: `dh_${crypto.randomUUID()}`,
        timestamp: now,
        actorName,
        action: 'Synthetic Test Pack Imported',
        detail: 'Loaded synthetic Commercial Invoice fixture with intentional quantity/total discrepancy.',
      },
    ],
  };

  const packDoc: DocumentRecord = {
    id: packDocId,
    orgId,
    caseId,
    industry: 'trade',
    fileName: 'SYNTHETIC_Packing_List_310.csv',
    mimeType: 'text/csv',
    kind: 'spreadsheet',
    sizeBytes: Buffer.byteLength(packCsv, 'utf8'),
    classification: 'Packing List',
    extractionStatus: 'extracted',
    summary: '[SYNTHETIC TEST PACK] Packing List confirming 480 units packed across 24 cartons (1,152.0 kg gross).',
    storageFileName: packStorage,
    uploadedByUserId: actorUserId,
    uploadedByName: actorName,
    uploadedAt: now,
    extractedFacts: [
      {
        id: `fact_${crypto.randomUUID()}`,
        fieldKey: 'quantity',
        fieldLabel: 'Packed Quantity',
        value: '480 units',
        numericValue: 480,
        unit: 'units',
        sourceDocumentId: packDocId,
        sourceDocumentName: 'SYNTHETIC_Packing_List_310.csv',
        sourceLocation: 'Row 2 · Column Quantity',
        confidence: 'high',
      },
    ],
    history: [
      {
        id: `dh_${crypto.randomUUID()}`,
        timestamp: now,
        actorName,
        action: 'Synthetic Test Pack Imported',
        detail: 'Loaded synthetic Packing List fixture.',
      },
    ],
  };

  const tradeCase: CaseRecord = {
    id: caseId,
    orgId,
    referenceCode: 'SYNTH-TRD-001',
    title: '[Synthetic Evaluation] Valve Shipment Quantity & Invoice Variance',
    industry: 'trade',
    workflowType: 'PO / Invoice / Packing List Cross-Check',
    status: 'exception_flagged',
    priority: 'high',
    assignedUserId: actorUserId,
    assignedUserName: actorName,
    dueDate: new Date(Date.now() + 86400000 * 3).toISOString().slice(0, 10),
    counterpartyName: 'Pacific Precision Metals (Synthetic)',
    jurisdiction: 'US / CN',
    summary:
      'Synthetic evaluation case testing deterministic cross-document checks between PO (500 units), Commercial Invoice (480 units billed at 500-unit total), and Packing List (480 units).',
    isSyntheticEvaluation: true,
    validationResults: [],
    createdByUserId: actorUserId,
    createdAt: now,
    updatedAt: now,
  };

  const docs = [poDoc, invDoc, packDoc];
  tradeCase.validationResults = runDeterministicValidations(tradeCase, docs);

  const knowledgeArticle: KnowledgeArticle = {
    id: `kn_${crypto.randomUUID()}`,
    orgId,
    industry: 'trade',
    title: 'SOP-TRD-04: Resolving Quantity Short-Shipments vs Commercial Invoice Totals',
    category: 'sop',
    jurisdiction: 'Global / US Customs',
    version: '1.0',
    status: 'approved',
    content:
      'When Packing List and Commercial Invoice show fewer units shipped than the Purchase Order, operators must verify whether the invoice total reflects the original PO amount or the actual shipped quantity. Never authorize customs release or wire settlement until a revised Commercial Invoice or Credit Note is confirmed by a Trade Supervisor.',
    sourceReference: 'Internal Trade Operations Manual §4.2 (Synthetic Evaluation Pack)',
    approvedByName: actorName,
    updatedAt: now,
  };

  return {
    cases: [tradeCase],
    documents: docs,
    knowledgeArticles: [knowledgeArticle],
  };
}
