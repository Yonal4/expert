import { GoogleGenAI, Type } from '@google/genai';
import { INDUSTRY_DEFINITIONS } from '../../shared/industries';
import {
  type CommonIntelligenceResponse,
  toContractIndustry,
} from '../../shared/intelligenceContract';
import type {
  ConfidenceLevel,
  DeterministicValidationResult,
  DocumentRecord,
  EvidenceReference,
  IndustryId,
  KnowledgeArticle,
} from '../../shared/types';
import { ENV_CONFIG } from '../config/env';
import { readUploadedFile } from '../data/store';
import { runSharedIntelligencePipeline } from '../intelligence/intelligenceEngine';

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY || ENV_CONFIG.geminiApiKey;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    const err = new Error(
      'GEMINI_API_KEY is not configured on the server. Add your Gemini API key in Settings > Secrets.'
    ) as Error & { statusCode?: number };
    err.statusCode = 503;
    throw err;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

export interface DocumentExtractionOutput {
  classification: string;
  summary: string;
  facts: Array<{
    fieldKey: string;
    fieldLabel: string;
    value: string;
    numericValue?: number;
    unit?: string;
    sourceLocation: string;
    confidence: ConfidenceLevel;
  }>;
}

export async function extractDocumentWithAI(params: {
  industry: IndustryId;
  fileName: string;
  mimeType: string;
  fileBuffer: Buffer;
}): Promise<DocumentExtractionOutput> {
  const ai = getGeminiClient();
  const industryDef = INDUSTRY_DEFINITIONS[params.industry];

  const promptText = `You are the document intelligence engine for ${industryDef.name}.
Analyze the provided file "${params.fileName}" (${params.mimeType}).
Classify it using one of these domain classifications when applicable: ${industryDef.documentClassifications.join(', ')}.
Extract key structured facts needed for deterministic cross-document and arithmetic validation.
Use canonical fieldKey names when matching fields appear:
- Trade: quantity, unit_price, invoice_total, total_amount, currency, incoterm, hs_code, po_number, invoice_number, shipment_date
- Claims: incident_date, effective_date, expiry_date, claimed_amount, deductible, policy_number, claimant_name
- Medical: member_id, date_of_service, npi, cpt, icd, billed_amount, paid_amount, adjustment, patient_responsibility
- Finance: subtotal, tax_amount, total_amount, total_debits, total_credits, tax_id, vendor_name, invoice_date
For every extracted fact, provide an exact sourceLocation (e.g., "Page 1, Line Item 2", "Row 2, Column Quantity", "Header Block") and an honest confidence level ("high", "moderate", or "low").`;

  const isTextLike =
    params.mimeType.startsWith('text/') ||
    params.mimeType === 'application/json' ||
    /\.(csv|tsv|txt|json)$/i.test(params.fileName);

  const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [];

  if (isTextLike) {
    const textContent = params.fileBuffer.toString('utf8').slice(0, 120000);
    parts.push({
      text: `${promptText}\n\n--- FILE CONTENT ---\n${textContent}`,
    });
  } else if (
    params.mimeType === 'application/pdf' ||
    params.mimeType.startsWith('image/')
  ) {
    parts.push({
      inlineData: {
        mimeType: params.mimeType,
        data: params.fileBuffer.toString('base64'),
      },
    });
    parts.push({ text: promptText });
  } else {
    parts.push({
      text: `${promptText}\n\nNote: Binary file format (${params.mimeType}), size ${params.fileBuffer.length} bytes. Extract any UTF-8 readable metadata:\n${params.fileBuffer.toString('utf8').slice(0, 20000)}`,
    });
  }

  const response = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: { parts },
    config: {
      systemInstruction:
        'Extract only verifiable facts present in the source file. Never fabricate missing fields or numbers.',
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          classification: { type: Type.STRING },
          summary: { type: Type.STRING },
          facts: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                fieldKey: { type: Type.STRING },
                fieldLabel: { type: Type.STRING },
                value: { type: Type.STRING },
                numericValue: { type: Type.NUMBER },
                unit: { type: Type.STRING },
                sourceLocation: { type: Type.STRING },
                confidence: { type: Type.STRING },
              },
              required: ['fieldKey', 'fieldLabel', 'value', 'sourceLocation', 'confidence'],
            },
          },
        },
        required: ['classification', 'summary', 'facts'],
      },
    },
  });

  const rawText = (response.text || '{}').trim();
  const parsed = JSON.parse(rawText) as {
    classification?: string;
    summary?: string;
    facts?: Array<{
      fieldKey: string;
      fieldLabel: string;
      value: string;
      numericValue?: number;
      unit?: string;
      sourceLocation: string;
      confidence?: string;
    }>;
  };

  return {
    classification: parsed.classification || 'Unclassified Document',
    summary: parsed.summary || 'Extraction completed.',
    facts: (parsed.facts || []).map((f) => ({
      fieldKey: f.fieldKey,
      fieldLabel: f.fieldLabel,
      value: f.value,
      numericValue: typeof f.numericValue === 'number' ? f.numericValue : undefined,
      unit: f.unit,
      sourceLocation: f.sourceLocation,
      confidence:
        f.confidence === 'high' || f.confidence === 'moderate' || f.confidence === 'low'
          ? f.confidence
          : 'moderate',
    })),
  };
}

export interface ExpertGuidanceOutput {
  answer: string;
  confidence: ConfidenceLevel;
  uncertaintyNote: string;
  requiresHumanReview: boolean;
  regulatedBoundaryNotice: string;
  recommendedActions: string[];
  evidenceReferences: EvidenceReference[];
  modelUsed: string;
  structuredOutput: CommonIntelligenceResponse;
}

export async function runExpertGuidance(params: {
  industry: IndustryId;
  caseTitle: string;
  caseSummary: string;
  jurisdiction: string;
  userPrompt: string;
  documents: DocumentRecord[];
  validations: DeterministicValidationResult[];
  knowledgeArticles: KnowledgeArticle[];
  conversationHistory: Array<{ role: 'user' | 'expert_ai'; content: string }>;
}): Promise<ExpertGuidanceOutput> {
  const industryDef = INDUSTRY_DEFINITIONS[params.industry];
  const contractIndustry = toContractIndustry(params.industry);

  const docInputs = params.documents.map((d) => {
    let rawText = d.summary || '';
    const isTextLike =
      d.mimeType.startsWith('text/') ||
      d.mimeType === 'application/json' ||
      /\.(csv|tsv|txt|json)$/i.test(d.fileName);
    if (isTextLike) {
      try {
        rawText = readUploadedFile(d.storageFileName).toString('utf8').slice(0, 40000);
      } catch {
        rawText = d.summary || '';
      }
    }
    const factsSummary = d.extractedFacts
      .map((f) => `${f.fieldLabel}: ${f.value} (${f.sourceLocation}, confidence=${f.confidence})`)
      .join('\n');

    return {
      id: d.id,
      fileName: d.fileName,
      classification: d.classification,
      contentText: rawText || `[Binary document: ${d.fileName} (${d.mimeType})]`,
      extractedFactsSummary: factsSummary || undefined,
    };
  });

  const { output, modelUsed } = await runSharedIntelligencePipeline({
    industry: contractIndustry,
    taskType: params.caseTitle,
    jurisdiction: params.jurisdiction || null,
    userPrompt: params.userPrompt,
    documents: docInputs,
    approvedKnowledge: params.knowledgeArticles
      .filter((k) => k.status === 'approved')
      .map((k) => ({
        id: k.id,
        title: k.title,
        jurisdiction: k.jurisdiction,
        sourceReference: k.sourceReference,
        content: k.content,
      })),
    deterministicValidations: params.validations.map((v) => ({
      ruleId: v.ruleId,
      ruleTitle: v.ruleTitle,
      severity: v.severity,
      message: v.message,
    })),
    conversationHistory: params.conversationHistory,
  });

  const uiConfidence: ConfidenceLevel =
    output.confidence === 'high' ? 'high' : output.confidence === 'medium' ? 'moderate' : 'low';

  const uncertaintyPieces: string[] = [];
  if (output.missing_information.length > 0) {
    uncertaintyPieces.push(`Missing information: ${output.missing_information.join('; ')}`);
  }
  if (output.escalation_reason) {
    uncertaintyPieces.push(`Escalation reason: ${output.escalation_reason}`);
  }
  if (uncertaintyPieces.length === 0) {
    uncertaintyPieces.push('Verify all extracted values directly against original source documents.');
  }

  return {
    answer: output.summary,
    confidence: uiConfidence,
    uncertaintyNote: uncertaintyPieces.join(' | '),
    requiresHumanReview: output.human_review_required,
    regulatedBoundaryNotice: industryDef.humanControlBoundary,
    recommendedActions: output.recommended_actions,
    evidenceReferences: output.evidence.map((ev) => {
      const matchedDoc = params.documents.find((d) => d.fileName === ev.source_document);
      return {
        sourceType: matchedDoc ? 'document' : 'knowledge',
        sourceId: matchedDoc ? matchedDoc.id : '',
        title: ev.source_document,
        location: ev.page_or_section,
        excerpt: ev.excerpt,
      };
    }),
    modelUsed,
    structuredOutput: output,
  };
}
