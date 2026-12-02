import type { IndustryId } from './types';

export type ContractIndustry = 'trade' | 'insurance' | 'medical' | 'finance';

export type ContractStatus =
  | 'needs_information'
  | 'ready_for_review'
  | 'escalated'
  | 'cannot_determine';

export type ContractConfidence = 'high' | 'medium' | 'low';

export type FindingSeverity = 'info' | 'warning' | 'high' | 'critical';

export interface ContractExtractedField {
  field_name: string;
  extracted_value: string;
  source_document: string;
  page_or_section: string;
  evidence_text: string;
  confidence: ContractConfidence;
}

export interface ContractFinding {
  description: string;
  severity: FindingSeverity;
  related_fields: string[];
  evidence: string;
  recommended_next_step: string;
}

export interface ContractEvidence {
  source_document: string;
  page_or_section: string;
  excerpt: string;
}

export interface CommonIntelligenceResponse {
  industry: ContractIndustry;
  task_type: string;
  jurisdiction: string | null;
  status: ContractStatus;
  summary: string;
  extracted_fields: ContractExtractedField[];
  findings: ContractFinding[];
  missing_information: string[];
  evidence: ContractEvidence[];
  recommended_actions: string[];
  confidence: ContractConfidence;
  human_review_required: boolean;
  /** Always empty in model output. Decisions live in audited human review records. */
  human_decisions: string[];
  escalation_reason: string | null;
}

export function toContractIndustry(industry: IndustryId): ContractIndustry {
  return industry === 'claims' ? 'insurance' : industry;
}

export function fromContractIndustry(industry: ContractIndustry): IndustryId {
  return industry === 'insurance' ? 'claims' : industry;
}

export interface ContractValidationReport {
  valid: boolean;
  violations: string[];
}

export function validateCommonIntelligenceContract(
  output: CommonIntelligenceResponse
): ContractValidationReport {
  const violations: string[] = [];

  if (!['trade', 'insurance', 'medical', 'finance'].includes(output.industry)) {
    violations.push(`Invalid industry: ${String(output.industry)}`);
  }
  if (!output.task_type || typeof output.task_type !== 'string') {
    violations.push('task_type must be a non-empty string.');
  }
  if (
    !['needs_information', 'ready_for_review', 'escalated', 'cannot_determine'].includes(
      output.status
    )
  ) {
    violations.push(`Invalid status: ${String(output.status)}`);
  }
  if (!output.summary || typeof output.summary !== 'string') {
    violations.push('summary must be a non-empty string.');
  }
  if (!Array.isArray(output.extracted_fields)) {
    violations.push('extracted_fields must be an array.');
  } else {
    for (const [idx, field] of output.extracted_fields.entries()) {
      if (!field.field_name || !field.source_document || !field.page_or_section) {
        violations.push(`extracted_fields[${idx}] missing field_name, source_document, or page_or_section.`);
      }
      if (!['high', 'medium', 'low'].includes(field.confidence)) {
        violations.push(`extracted_fields[${idx}] has invalid confidence.`);
      }
    }
  }
  if (!Array.isArray(output.findings)) {
    violations.push('findings must be an array.');
  } else {
    for (const [idx, f] of output.findings.entries()) {
      if (!f.description || !f.evidence || !f.recommended_next_step) {
        violations.push(`findings[${idx}] missing description, evidence, or recommended_next_step.`);
      }
      if (!['info', 'warning', 'high', 'critical'].includes(f.severity)) {
        violations.push(`findings[${idx}] has invalid severity.`);
      }
    }
  }
  if (!Array.isArray(output.missing_information)) {
    violations.push('missing_information must be an array.');
  }
  if (!Array.isArray(output.evidence)) {
    violations.push('evidence must be an array.');
  }
  if (!Array.isArray(output.recommended_actions)) {
    violations.push('recommended_actions must be an array.');
  }
  if (!['high', 'medium', 'low'].includes(output.confidence)) {
    violations.push(`Invalid confidence: ${String(output.confidence)}`);
  }
  if (typeof output.human_review_required !== 'boolean') {
    violations.push('human_review_required must be a boolean.');
  }
  if (!Array.isArray(output.human_decisions) || output.human_decisions.length > 0) {
    violations.push('human_decisions must be an empty array; only a human reviewer can record decisions.');
  }
  if (output.status === 'escalated' && (!output.human_review_required || !output.escalation_reason)) {
    violations.push('Escalated status requires human_review_required=true and a non-null escalation_reason.');
  }

  return {
    valid: violations.length === 0,
    violations,
  };
}
