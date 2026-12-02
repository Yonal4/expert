import crypto from 'node:crypto';
import type {
  CaseRecord,
  DeterministicValidationResult,
  DocumentRecord,
  ExtractedFact,
} from '../../shared/types';

function findFact(docs: DocumentRecord[], keys: string[]): ExtractedFact | undefined {
  for (const doc of docs) {
    for (const fact of doc.extractedFacts) {
      const normalizedKey = fact.fieldKey.toLowerCase();
      const normalizedLabel = fact.fieldLabel.toLowerCase();
      if (keys.some((k) => normalizedKey.includes(k) || normalizedLabel.includes(k))) {
        return fact;
      }
    }
  }
  return undefined;
}

function findFactsByDocClass(
  docs: DocumentRecord[],
  classSubstring: string,
  keys: string[]
): ExtractedFact[] {
  const matches: ExtractedFact[] = [];
  for (const doc of docs) {
    if (!doc.classification.toLowerCase().includes(classSubstring.toLowerCase())) continue;
    for (const fact of doc.extractedFacts) {
      const normalizedKey = fact.fieldKey.toLowerCase();
      const normalizedLabel = fact.fieldLabel.toLowerCase();
      if (keys.some((k) => normalizedKey.includes(k) || normalizedLabel.includes(k))) {
        matches.push(fact);
      }
    }
  }
  return matches;
}

function parseNum(fact?: ExtractedFact): number | null {
  if (!fact) return null;
  if (typeof fact.numericValue === 'number' && !Number.isNaN(fact.numericValue)) {
    return fact.numericValue;
  }
  const cleaned = fact.value.replace(/[^0-9.-]/g, '');
  if (!cleaned) return null;
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) ? parsed : null;
}

export function runDeterministicValidations(
  caseRecord: CaseRecord,
  documents: DocumentRecord[]
): DeterministicValidationResult[] {
  const now = new Date().toISOString();
  const results: DeterministicValidationResult[] = [];

  if (documents.length === 0) {
    results.push({
      id: `val_${crypto.randomUUID()}`,
      ruleId: 'CORE-000',
      ruleTitle: 'Source Document Presence',
      category: 'completeness',
      severity: 'warning',
      message: 'No source documents attached to this case yet.',
      details: 'Upload or link at least one source document so deterministic field checks can execute.',
      sourceEvidence: [],
      evaluatedAt: now,
    });
    return results;
  }

  const classifications = documents.map((d) => d.classification.toLowerCase());

  if (caseRecord.industry === 'trade') {
    const hasPO = classifications.some((c) => c.includes('purchase order'));
    const hasInvoice = classifications.some((c) => c.includes('commercial invoice') || c.includes('invoice'));
    const hasPacking = classifications.some((c) => c.includes('packing list'));

    const missingDocs: string[] = [];
    if (!hasPO) missingDocs.push('Purchase Order');
    if (!hasInvoice) missingDocs.push('Commercial Invoice');
    if (!hasPacking) missingDocs.push('Packing List');

    results.push({
      id: `val_${crypto.randomUUID()}`,
      ruleId: 'TRD-001',
      ruleTitle: 'Trade Document Pack Completeness',
      category: 'completeness',
      severity: missingDocs.length === 0 ? 'pass' : 'fail',
      message:
        missingDocs.length === 0
          ? 'Core trade pack complete (PO, Commercial Invoice, Packing List present).'
          : `Missing required trade documents: ${missingDocs.join(', ')}.`,
      details:
        missingDocs.length === 0
          ? `Verified ${documents.length} attached source document(s).`
          : 'Export/import clearance review requires PO, Commercial Invoice, and Packing List.',
      sourceEvidence: documents.map((d) => `${d.fileName} (${d.classification})`),
      evaluatedAt: now,
    });

    // TRD-002: Quantity x Unit Price = Total
    const qtyFact = findFactsByDocClass(documents, 'invoice', ['quantity', 'total_qty', 'units'])[0] || findFact(documents, ['quantity', 'total_qty']);
    const unitPriceFact = findFactsByDocClass(documents, 'invoice', ['unit_price', 'unit price'])[0] || findFact(documents, ['unit_price', 'unit price']);
    const totalFact = findFactsByDocClass(documents, 'invoice', ['total_amount', 'invoice_total', 'total'])[0] || findFact(documents, ['invoice_total', 'total_amount']);

    const qtyNum = parseNum(qtyFact);
    const unitPriceNum = parseNum(unitPriceFact);
    const totalNum = parseNum(totalFact);

    if (qtyNum !== null && unitPriceNum !== null && totalNum !== null) {
      const computed = Math.round(qtyNum * unitPriceNum * 100) / 100;
      const diff = Math.abs(computed - totalNum);
      results.push({
        id: `val_${crypto.randomUUID()}`,
        ruleId: 'TRD-002',
        ruleTitle: 'Line-Item Subtotal & Invoice Total Arithmetic',
        category: 'arithmetic',
        severity: diff <= 0.05 ? 'pass' : 'fail',
        message:
          diff <= 0.05
            ? `Invoice arithmetic verified: ${qtyNum} × ${unitPriceNum} = ${computed.toFixed(2)}.`
            : `Invoice arithmetic mismatch: ${qtyNum} × ${unitPriceNum} = ${computed.toFixed(2)}, but extracted total is ${totalNum.toFixed(2)}.`,
        details: `Variance computed deterministically: ${diff.toFixed(2)}.`,
        sourceEvidence: [qtyFact, unitPriceFact, totalFact]
          .filter((f): f is ExtractedFact => Boolean(f))
          .map((f) => `${f.sourceDocumentName} · ${f.sourceLocation}`),
        evaluatedAt: now,
      });
    } else {
      results.push({
        id: `val_${crypto.randomUUID()}`,
        ruleId: 'TRD-002',
        ruleTitle: 'Line-Item Subtotal & Invoice Total Arithmetic',
        category: 'arithmetic',
        severity: 'warning',
        message: 'Insufficient numeric fields extracted to verify invoice arithmetic.',
        details: 'Run extraction on the Commercial Invoice to extract quantity, unit price, and total.',
        sourceEvidence: [],
        evaluatedAt: now,
      });
    }

    // TRD-003: Cross-document quantity alignment
    const poQty = findFactsByDocClass(documents, 'purchase order', ['quantity', 'qty', 'units'])[0];
    const invQty = findFactsByDocClass(documents, 'invoice', ['quantity', 'qty', 'units'])[0];
    const packQty = findFactsByDocClass(documents, 'packing', ['quantity', 'qty', 'units'])[0];

    const poQtyN = parseNum(poQty);
    const invQtyN = parseNum(invQty);
    const packQtyN = parseNum(packQty);
    const presentQtys = [
      poQtyN !== null ? { label: 'PO', val: poQtyN, src: poQty! } : null,
      invQtyN !== null ? { label: 'Invoice', val: invQtyN, src: invQty! } : null,
      packQtyN !== null ? { label: 'Packing List', val: packQtyN, src: packQty! } : null,
    ].filter((x): x is { label: string; val: number; src: ExtractedFact } => x !== null);

    if (presentQtys.length >= 2) {
      const allMatch = presentQtys.every((item) => item.val === presentQtys[0].val);
      results.push({
        id: `val_${crypto.randomUUID()}`,
        ruleId: 'TRD-003',
        ruleTitle: 'Cross-Document Quantity Alignment',
        category: 'cross_document',
        severity: allMatch ? 'pass' : 'fail',
        message: allMatch
          ? `Quantities align across ${presentQtys.map((q) => q.label).join(', ')} (${presentQtys[0].val} units).`
          : `Quantity mismatch detected: ${presentQtys.map((q) => `${q.label}=${q.val}`).join(' vs ')}.`,
        details: allMatch
          ? 'Cross-document unit comparison succeeded without variance.'
          : 'Supervisor confirmation or counterparty amendment is required before shipment release.',
        sourceEvidence: presentQtys.map((q) => `${q.src.sourceDocumentName} · ${q.src.sourceLocation}`),
        evaluatedAt: now,
      });
    }

    // TRD-004: Incoterms & HS code check
    const incotermFact = findFact(documents, ['incoterm']);
    const hsFact = findFact(documents, ['hs_code', 'hs code', 'tariff']);
    const validIncoterm = incotermFact
      ? /\b(EXW|FCA|CPT|CIP|DAP|DPU|DDP|FAS|FOB|CFR|CIF)\b/i.test(incotermFact.value)
      : false;
    const validHs = hsFact ? /^\d{4}(\.\d{2}){0,3}$|^\d{6,10}$/.test(hsFact.value.replace(/\s+/g, '')) : false;

    results.push({
      id: `val_${crypto.randomUUID()}`,
      ruleId: 'TRD-004',
      ruleTitle: 'Incoterms & HS Code Format Check',
      category: 'compliance_check',
      severity: validIncoterm && validHs ? 'pass' : 'warning',
      message:
        validIncoterm && validHs
          ? `Recognized Incoterm (${incotermFact?.value}) and HS code (${hsFact?.value}) verified.`
          : `Review required: ${!validIncoterm ? 'Incoterms 2020 code missing/unrecognized. ' : ''}${!validHs ? '6–10 digit HS tariff code missing/unverified.' : ''}`.trim(),
      details: 'HS classification remains subject to qualified trade specialist confirmation.',
      sourceEvidence: [incotermFact, hsFact]
        .filter((f): f is ExtractedFact => Boolean(f))
        .map((f) => `${f.sourceDocumentName} · ${f.sourceLocation}`),
      evaluatedAt: now,
    });
  } else if (caseRecord.industry === 'claims') {
    const hasClaimForm = classifications.some((c) => c.includes('claim form') || c.includes('fnol'));
    const hasPolicy = classifications.some((c) => c.includes('policy'));

    results.push({
      id: `val_${crypto.randomUUID()}`,
      ruleId: 'CLM-001',
      ruleTitle: 'Claim Evidence Checklist Completeness',
      category: 'completeness',
      severity: hasClaimForm && hasPolicy ? 'pass' : 'fail',
      message:
        hasClaimForm && hasPolicy
          ? 'Core claim form and policy wording documents are attached.'
          : `Missing core claim packet item(s): ${[!hasClaimForm && 'Claim Form (FNOL)', !hasPolicy && 'Policy Schedule / Wording'].filter(Boolean).join(', ')}.`,
      details: 'Claims triage requires both the claimant notice and governing policy schedule.',
      sourceEvidence: documents.map((d) => `${d.fileName} (${d.classification})`),
      evaluatedAt: now,
    });

    const incidentDateFact = findFact(documents, ['incident_date', 'loss_date', 'date_of_loss']);
    const effectiveDateFact = findFact(documents, ['effective_date', 'policy_start']);
    const expiryDateFact = findFact(documents, ['expiry_date', 'expiration_date', 'policy_end']);

    if (incidentDateFact && effectiveDateFact && expiryDateFact) {
      const inc = Date.parse(incidentDateFact.value);
      const eff = Date.parse(effectiveDateFact.value);
      const exp = Date.parse(expiryDateFact.value);
      if (!Number.isNaN(inc) && !Number.isNaN(eff) && !Number.isNaN(exp)) {
        const inPeriod = inc >= eff && inc <= exp;
        results.push({
          id: `val_${crypto.randomUUID()}`,
          ruleId: 'CLM-002',
          ruleTitle: 'Policy Coverage Period Verification',
          category: 'compliance_check',
          severity: inPeriod ? 'pass' : 'fail',
          message: inPeriod
            ? `Incident date (${incidentDateFact.value}) falls within active policy period (${effectiveDateFact.value} to ${expiryDateFact.value}).`
            : `Incident date (${incidentDateFact.value}) is outside extracted policy dates (${effectiveDateFact.value} to ${expiryDateFact.value}).`,
          details: 'Coverage determinations remain exclusively with authorized claims staff.',
          sourceEvidence: [incidentDateFact, effectiveDateFact, expiryDateFact].map(
            (f) => `${f.sourceDocumentName} · ${f.sourceLocation}`
          ),
          evaluatedAt: now,
        });
      }
    }

    const claimedFact = findFact(documents, ['claimed_amount', 'loss_amount', 'estimate_total']);
    const deductibleFact = findFact(documents, ['deductible']);
    const claimedNum = parseNum(claimedFact);
    const deductibleNum = parseNum(deductibleFact);

    if (claimedNum !== null && deductibleNum !== null) {
      const netExposure = Math.max(0, claimedNum - deductibleNum);
      results.push({
        id: `val_${crypto.randomUUID()}`,
        ruleId: 'CLM-003',
        ruleTitle: 'Claimed Amount vs Deductible Calculation',
        category: 'arithmetic',
        severity: claimedNum > deductibleNum ? 'pass' : 'warning',
        message: `Estimated net exposure after deductible: ${netExposure.toFixed(2)} (Claimed ${claimedNum.toFixed(2)} − Deductible ${deductibleNum.toFixed(2)}).`,
        details: 'Reserve and settlement authority require licensed claims handler approval.',
        sourceEvidence: [claimedFact!, deductibleFact!].map(
          (f) => `${f.sourceDocumentName} · ${f.sourceLocation}`
        ),
        evaluatedAt: now,
      });
    }
  } else if (caseRecord.industry === 'medical') {
    const memberFact = findFact(documents, ['member_id', 'patient_id', 'subscriber']);
    const dosFact = findFact(documents, ['date_of_service', 'service_date']);
    const npiFact = findFact(documents, ['npi', 'provider_npi']);

    const missingFields = [
      !memberFact && 'Member/Patient ID',
      !dosFact && 'Date of Service',
      !npiFact && 'Provider NPI',
    ].filter(Boolean);

    results.push({
      id: `val_${crypto.randomUUID()}`,
      ruleId: 'MED-001',
      ruleTitle: 'Claim Packet Required Identifiers',
      category: 'completeness',
      severity: missingFields.length === 0 ? 'pass' : 'fail',
      message:
        missingFields.length === 0
          ? 'Required billing identifiers present (Member ID, Date of Service, Provider NPI).'
          : `Missing required billing identifier(s): ${missingFields.join(', ')}.`,
      details: 'Incomplete identifiers risk immediate clearinghouse rejection.',
      sourceEvidence: [memberFact, dosFact, npiFact]
        .filter((f): f is ExtractedFact => Boolean(f))
        .map((f) => `${f.sourceDocumentName} · ${f.sourceLocation}`),
      evaluatedAt: now,
    });

    const cptFact = findFact(documents, ['cpt', 'procedure_code']);
    const icdFact = findFact(documents, ['icd', 'diagnosis_code']);
    const validCpt = cptFact ? /\b[A-Z0-9]{5}\b/.test(cptFact.value) : false;
    const validIcd = icdFact ? /\b[A-TV-Z][0-9][0-9AB](\.[0-9A-TV-Z]{1,4})?\b/i.test(icdFact.value) : false;

    results.push({
      id: `val_${crypto.randomUUID()}`,
      ruleId: 'MED-002',
      ruleTitle: 'CPT & ICD-10 Syntax Validation',
      category: 'compliance_check',
      severity: validCpt && validIcd ? 'pass' : 'warning',
      message:
        validCpt && validIcd
          ? `Extracted CPT (${cptFact?.value}) and ICD-10 (${icdFact?.value}) formats validated.`
          : `Coding verification needed: ${!validCpt ? 'CPT/HCPCS format unverified. ' : ''}${!validIcd ? 'ICD-10-CM syntax unverified.' : ''}`.trim(),
      details: 'Final medical coding and clinical necessity decisions remain with qualified coders and clinicians.',
      sourceEvidence: [cptFact, icdFact]
        .filter((f): f is ExtractedFact => Boolean(f))
        .map((f) => `${f.sourceDocumentName} · ${f.sourceLocation}`),
      evaluatedAt: now,
    });

    const billedFact = findFact(documents, ['billed_amount', 'total_charge']);
    const paidFact = findFact(documents, ['paid_amount', 'payer_paid']);
    const adjFact = findFact(documents, ['adjustment', 'contractual_adj']);
    const respFact = findFact(documents, ['patient_responsibility', 'patient_balance']);

    const b = parseNum(billedFact);
    const p = parseNum(paidFact);
    const a = parseNum(adjFact);
    const r = parseNum(respFact);

    if (b !== null && p !== null && a !== null && r !== null) {
      const diff = Math.abs(b - (p + a + r));
      results.push({
        id: `val_${crypto.randomUUID()}`,
        ruleId: 'MED-003',
        ruleTitle: 'Billed vs Allowed & Patient Responsibility Math',
        category: 'arithmetic',
        severity: diff <= 0.05 ? 'pass' : 'fail',
        message:
          diff <= 0.05
            ? `ERA/EOB reconciliation balanced: ${b.toFixed(2)} = ${p.toFixed(2)} + ${a.toFixed(2)} + ${r.toFixed(2)}.`
            : `EOB reconciliation variance of ${diff.toFixed(2)} detected across billed, paid, adjustment, and patient balance.`,
        details: 'Appeals or write-offs require qualified billing specialist approval.',
        sourceEvidence: [billedFact!, paidFact!, adjFact!, respFact!].map(
          (f) => `${f.sourceDocumentName} · ${f.sourceLocation}`
        ),
        evaluatedAt: now,
      });
    }
  } else if (caseRecord.industry === 'finance') {
    const netFact = findFact(documents, ['subtotal', 'net_amount']);
    const taxFact = findFact(documents, ['tax_amount', 'vat', 'sales_tax']);
    const grossFact = findFact(documents, ['total_amount', 'gross_total', 'invoice_total']);

    const net = parseNum(netFact);
    const tax = parseNum(taxFact);
    const gross = parseNum(grossFact);

    if (net !== null && tax !== null && gross !== null) {
      const diff = Math.abs(net + tax - gross);
      results.push({
        id: `val_${crypto.randomUUID()}`,
        ruleId: 'FIN-001',
        ruleTitle: 'Invoice Subtotal, Tax & Total Arithmetic',
        category: 'arithmetic',
        severity: diff <= 0.02 ? 'pass' : 'fail',
        message:
          diff <= 0.02
            ? `Financial arithmetic verified: ${net.toFixed(2)} + ${tax.toFixed(2)} = ${gross.toFixed(2)}.`
            : `Invoice total mismatch: ${net.toFixed(2)} + ${tax.toFixed(2)} = ${(net + tax).toFixed(2)}, extracted gross is ${gross.toFixed(2)}.`,
        details: 'Arithmetic verified deterministically outside the language model.',
        sourceEvidence: [netFact!, taxFact!, grossFact!].map(
          (f) => `${f.sourceDocumentName} · ${f.sourceLocation}`
        ),
        evaluatedAt: now,
      });
    }

    const debitFact = findFact(documents, ['total_debits', 'debit']);
    const creditFact = findFact(documents, ['total_credits', 'credit']);
    const deb = parseNum(debitFact);
    const cred = parseNum(creditFact);

    if (deb !== null && cred !== null) {
      const diff = Math.abs(deb - cred);
      results.push({
        id: `val_${crypto.randomUUID()}`,
        ruleId: 'FIN-002',
        ruleTitle: 'Ledger Debit / Credit Balance Check',
        category: 'arithmetic',
        severity: diff <= 0.01 ? 'pass' : 'fail',
        message:
          diff <= 0.01
            ? `Ledger balanced: Debits (${deb.toFixed(2)}) equal Credits (${cred.toFixed(2)}).`
            : `Out-of-balance ledger variance: Debits ${deb.toFixed(2)} vs Credits ${cred.toFixed(2)} (Δ ${diff.toFixed(2)}).`,
        details: 'Out-of-balance batches cannot be posted without accountant reconciliation.',
        sourceEvidence: [debitFact!, creditFact!].map(
          (f) => `${f.sourceDocumentName} · ${f.sourceLocation}`
        ),
        evaluatedAt: now,
      });
    }

    const taxIdFact = findFact(documents, ['tax_id', 'ein', 'vat_number', 'tin']);
    results.push({
      id: `val_${crypto.randomUUID()}`,
      ruleId: 'FIN-003',
      ruleTitle: 'Tax Workpaper Supporting Evidence Check',
      category: 'compliance_check',
      severity: taxIdFact ? 'pass' : 'warning',
      message: taxIdFact
        ? `Counterparty Tax/VAT identifier extracted (${taxIdFact.value}).`
        : 'Vendor Tax ID / VAT registration not detected in attached documents.',
      details: 'Qualified CPA or licensed tax practitioner must sign off on filings and workpapers.',
      sourceEvidence: taxIdFact ? [`${taxIdFact.sourceDocumentName} · ${taxIdFact.sourceLocation}`] : [],
      evaluatedAt: now,
    });
  }

  return results;
}
