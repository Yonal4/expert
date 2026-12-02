import type { IndustryId } from './types';

export interface IndustryDefinition {
  id: IndustryId;
  code: string;
  name: string;
  shortName: string;
  headline: string;
  summary: string;
  buyerProfiles: string[];
  workflows: string[];
  documentClassifications: string[];
  humanControlBoundary: string;
  regulatoryReadinessNote: string;
  deterministicRulePackVersion: string;
  deterministicRules: Array<{
    ruleId: string;
    title: string;
    description: string;
  }>;
}

export const INDUSTRY_DEFINITIONS: Record<IndustryId, IndustryDefinition> = {
  trade: {
    id: 'trade',
    code: '01',
    name: 'EXPERTOS Trade',
    shortName: 'Trade',
    headline: 'Global import/export documentation & shipment exception resolution',
    summary:
      'Cross-checks purchase orders, commercial invoices, packing lists, and shipping instructions to identify field discrepancies, missing compliance evidence, and deadline risks.',
    buyerProfiles: ['Exporters', 'Importers', 'Freight Forwarders', 'Customs Brokers'],
    workflows: [
      'PO / Invoice / Packing List Cross-Check',
      'Shipment Instruction Verification',
      'HS Classification & Origin Evidence Check',
      'Letter of Credit Document Discrepancy Review',
    ],
    documentClassifications: [
      'Purchase Order',
      'Commercial Invoice',
      'Packing List',
      'Shipping Instruction',
      'Bill of Lading',
      'Certificate of Origin',
      'Customs Entry Summary',
    ],
    humanControlBoundary:
      'Trade specialists must confirm document exceptions, HS classification interpretations, sanctions screening judgments, and any final customs declaration or counterparty amendment.',
    regulatoryReadinessNote:
      'Customs, sanctions, export-control, and product classification requirements vary by jurisdiction and transaction. Cite approved sources and escalate restricted determinations.',
    deterministicRulePackVersion: 'trade-rules-v1.0',
    deterministicRules: [
      {
        ruleId: 'TRD-001',
        title: 'Trade Document Pack Completeness',
        description: 'Verifies presence of Purchase Order, Commercial Invoice, and Packing List before clearance.',
      },
      {
        ruleId: 'TRD-002',
        title: 'Line-Item Subtotal & Invoice Total Arithmetic',
        description: 'Checks that extracted quantity × unit price matches invoice total within currency rounding tolerance.',
      },
      {
        ruleId: 'TRD-003',
        title: 'Cross-Document Quantity & Currency Alignment',
        description: 'Compares total quantities, gross weights, and currency codes across PO, Invoice, and Packing List.',
      },
      {
        ruleId: 'TRD-004',
        title: 'Incoterms & HS Code Format Check',
        description: 'Validates presence of recognized Incoterms 2020 code and 6–10 digit HS tariff formatting.',
      },
    ],
  },
  claims: {
    id: 'claims',
    code: '02',
    name: 'EXPERTOS Claims',
    shortName: 'Claims',
    headline: 'Insurance claim intake, policy evidence analysis & missing-item triage',
    summary:
      'Organizes claim packets, builds incident chronologies, checks evidence checklists against policy wording, and prepares neutral summaries for authorized claims staff.',
    buyerProfiles: ['Insurers', 'Insurance Brokers', 'Third-Party Administrators'],
    workflows: [
      'First Notice of Loss (FNOL) Intake & Triage',
      'Policy Wording & Endorsement Evidence Check',
      'Missing Documentation Outreach Draft',
      'Claim Chronology & Reserve Review Prep',
    ],
    documentClassifications: [
      'Claim Form (FNOL)',
      'Policy Schedule & Wording',
      'Loss Adjuster Report',
      'Repair / Valuation Estimate',
      'Police / Incident Report',
      'Claimant Correspondence',
    ],
    humanControlBoundary:
      'Authorized claims professionals retain sole authority over coverage determinations, liability assessments, reserve setting, settlement approvals, and formal denial notices.',
    regulatoryReadinessNote:
      'Licensing, claims handling timeframes, privacy, and unfair-claims-practices rules vary by jurisdiction and product line.',
    deterministicRulePackVersion: 'claims-rules-v1.0',
    deterministicRules: [
      {
        ruleId: 'CLM-001',
        title: 'Claim Evidence Checklist Completeness',
        description: 'Verifies Claim Form, Policy Wording reference, and supporting loss evidence are attached.',
      },
      {
        ruleId: 'CLM-002',
        title: 'Policy Coverage Period Verification',
        description: 'Determines whether extracted incident date falls between policy effective and expiration dates.',
      },
      {
        ruleId: 'CLM-003',
        title: 'Claimed Amount vs Deductible & Sublimit Check',
        description: 'Computes net claimed exposure against extracted policy deductible and coverage limit.',
      },
    ],
  },
  medical: {
    id: 'medical',
    code: '03',
    name: 'EXPERTOS Medical',
    shortName: 'Medical',
    headline: 'Medical billing document extraction, claim completeness & denial appeal prep',
    summary:
      'Structures billing packets, validates required claim fields, organizes payer denial reasons, and drafts appeal workups for qualified coding and billing personnel.',
    buyerProfiles: ['Revenue-Cycle Firms', 'Medical Billing Companies', 'Provider Groups'],
    workflows: [
      'Pre-Submission Claim Completeness Audit',
      'Eligibility & Prior Authorization Verification',
      'CPT / ICD-10 Coding Support & Cross-Check',
      'Denial Categorization & Appeal Packet Draft',
    ],
    documentClassifications: [
      'CMS-1500 / UB-04 Claim',
      'Explanation of Benefits (EOB / ERA)',
      'Payer Denial Letter',
      'Clinical Encounter Note',
      'Eligibility Verification Record',
      'Appeal Draft Package',
    ],
    humanControlBoundary:
      'Qualified medical billing and coding specialists must review all codes and claim submissions; licensed clinicians retain all clinical and medical-necessity decisions.',
    regulatoryReadinessNote:
      'HIPAA Security Rule safeguards (access controls, audit logs, BAA, transmission and encryption controls) apply before processing live electronic protected health information (ePHI).',
    deterministicRulePackVersion: 'medical-rules-v1.0',
    deterministicRules: [
      {
        ruleId: 'MED-001',
        title: 'Claim Packet Required Identifiers',
        description: 'Checks presence of Patient/Member ID, Service Date, Rendering Provider NPI format, and Payer reference.',
      },
      {
        ruleId: 'MED-002',
        title: 'CPT & ICD-10 Syntax Validation',
        description: 'Verifies extracted procedure (5-char CPT/HCPCS) and diagnosis (ICD-10-CM) code patterns.',
      },
      {
        ruleId: 'MED-003',
        title: 'Billed vs Allowed & Patient Responsibility Math',
        description: 'Checks arithmetic consistency across billed amount, payer paid amount, adjustments, and balance.',
      },
    ],
  },
  finance: {
    id: 'finance',
    code: '04',
    name: 'EXPERTOS Finance',
    shortName: 'Finance',
    headline: 'Tax records, invoice reconciliation, bookkeeping workpapers & cited research',
    summary:
      'Processes invoices, receipts, and ledger extracts, flags reconciliation variances, prepares structured workpapers, and retrieves jurisdiction-cited tax guidance.',
    buyerProfiles: ['Accounting Firms', 'Tax Practices', 'Corporate Finance Teams', 'SMEs'],
    workflows: [
      'AP / AR Invoice & Receipt Reconciliation',
      'Month-End Close & Ledger Variance Check',
      'Tax Workpaper & Supporting Schedule Prep',
      'Jurisdiction Tax Rule Research with Citations',
    ],
    documentClassifications: [
      'Vendor Invoice',
      'Expense Receipt',
      'Bank / Card Statement',
      'General Ledger Export',
      'Tax Filing / Form (W-2, 1099, VAT)',
      'Reconciliation Workpaper',
    ],
    humanControlBoundary:
      'Qualified accountants and licensed tax professionals must review all tax filings, statutory interpretations, journal postings, and material financial reporting decisions.',
    regulatoryReadinessNote:
      'Tax practices must maintain Written Information Security Plan (WISP) safeguards, strict client data separation, and documented access audit trails.',
    deterministicRulePackVersion: 'finance-rules-v1.0',
    deterministicRules: [
      {
        ruleId: 'FIN-001',
        title: 'Invoice Subtotal, Tax & Total Arithmetic',
        description: 'Verifies net amount + tax amount equals gross invoice total within 0.01 currency tolerance.',
      },
      {
        ruleId: 'FIN-002',
        title: 'Ledger Debit / Credit Balance Check',
        description: 'Verifies total debits equal total credits across extracted journal or reconciliation entries.',
      },
      {
        ruleId: 'FIN-003',
        title: 'Tax Workpaper Supporting Evidence Check',
        description: 'Flags unsubstantiated deductions or missing vendor tax IDs / jurisdiction codes.',
      },
    ],
  },
};

export const INDUSTRY_LIST: IndustryDefinition[] = [
  INDUSTRY_DEFINITIONS.trade,
  INDUSTRY_DEFINITIONS.claims,
  INDUSTRY_DEFINITIONS.medical,
  INDUSTRY_DEFINITIONS.finance,
];
