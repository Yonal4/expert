import crypto from 'node:crypto';
import path from 'node:path';
import type { IntegrationStatusItem } from '../../shared/types';

// In-memory cryptographic fallback when AUTH_SESSION_SECRET is not explicitly injected
const EPHEMERAL_SESSION_SECRET = crypto.randomBytes(32).toString('hex');

export const ENV_CONFIG = {
  port: Number(process.env.PORT || 3000),
  nodeEnv: process.env.NODE_ENV || 'development',
  appUrl: process.env.APP_URL || 'http://localhost:3000',
  geminiApiKey: process.env.GEMINI_API_KEY || '',
  sessionSecret: process.env.AUTH_SESSION_SECRET || EPHEMERAL_SESSION_SECRET,
  dataDir: path.resolve(process.cwd(), 'data'),
  uploadsDir: path.resolve(process.cwd(), 'data', 'uploads'),
};

export function getIntegrationStatuses(): IntegrationStatusItem[] {
  const hasGemini = Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY');
  const hasDbUrl = Boolean(process.env.DATABASE_URL);
  const hasObjectStorage = Boolean(
    process.env.OBJECT_STORAGE_BUCKET &&
      process.env.OBJECT_STORAGE_ACCESS_KEY &&
      process.env.OBJECT_STORAGE_SECRET_KEY
  );
  const hasSmtp = Boolean(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS);
  const hasSso = Boolean(process.env.SSO_ISSUER_URL && process.env.SSO_CLIENT_ID && process.env.SSO_CLIENT_SECRET);
  const hasStripe = Boolean(process.env.STRIPE_SECRET_KEY);

  return [
    {
      id: 'gemini_ai',
      name: 'Gemini AI Orchestration (@google/genai)',
      category: 'ai_runtime',
      status: hasGemini ? 'active' : 'not_configured',
      requiredEnvVars: ['GEMINI_API_KEY'],
      description:
        'Server-side document understanding, structured field extraction, and evidence-linked expert guidance.',
      currentMode: hasGemini
        ? 'Connected server-side via GEMINI_API_KEY (gemini-4-hydrogen)'
        : 'Not configured — set GEMINI_API_KEY in server environment secrets',
    },
    {
      id: 'postgresql_pgvector',
      name: 'PostgreSQL + pgvector Data Layer',
      category: 'database',
      status: hasDbUrl ? 'active' : 'not_configured',
      requiredEnvVars: ['DATABASE_URL'],
      description:
        'Multi-node relational database with tenant-scoped row-level isolation and vector embeddings.',
      currentMode: hasDbUrl
        ? 'DATABASE_URL detected'
        : 'Local server file persistence active (data/expertos-db.json). Requires DATABASE_URL for production PostgreSQL.',
    },
    {
      id: 'object_storage',
      name: 'Encrypted Object Storage (S3 / GCS)',
      category: 'storage',
      status: hasObjectStorage ? 'active' : 'not_configured',
      requiredEnvVars: ['OBJECT_STORAGE_BUCKET', 'OBJECT_STORAGE_ACCESS_KEY', 'OBJECT_STORAGE_SECRET_KEY'],
      description:
        'KMS-encrypted durable blob storage with signed access URLs and lifecycle retention enforcement.',
      currentMode: hasObjectStorage
        ? 'External bucket configured'
        : 'Local server-confined filesystem storage active (data/uploads/). Requires S3/GCS credentials for production.',
    },
    {
      id: 'enterprise_sso',
      name: 'Enterprise SSO (OIDC / SAML)',
      category: 'identity',
      status: hasSso ? 'active' : 'not_configured',
      requiredEnvVars: ['SSO_ISSUER_URL', 'SSO_CLIENT_ID', 'SSO_CLIENT_SECRET'],
      description: 'Corporate single sign-on, SCIM directory sync, and enforced MFA policies.',
      currentMode: hasSso
        ? 'SSO configuration detected'
        : 'Email/password auth with server-side scrypt hashing active. Requires OIDC/SAML credentials.',
    },
    {
      id: 'smtp_notifications',
      name: 'Transactional Email & Escalation Alerts',
      category: 'communications',
      status: hasSmtp ? 'active' : 'not_configured',
      requiredEnvVars: ['SMTP_HOST', 'SMTP_USER', 'SMTP_PASS'],
      description: 'Delivers team invitation emails, task assignment alerts, and human review escalations.',
      currentMode: hasSmtp
        ? 'SMTP relay configured'
        : 'In-app invitation tokens & queue alerts active. Requires SMTP credentials for outbound email.',
    },
    {
      id: 'stripe_billing',
      name: 'B2B Subscription & Usage Billing',
      category: 'billing',
      status: hasStripe ? 'active' : 'not_configured',
      requiredEnvVars: ['STRIPE_SECRET_KEY', 'STRIPE_WEBHOOK_SECRET'],
      description: 'Seat-based and case-volume subscription metering, invoicing, and payment webhooks.',
      currentMode: hasStripe
        ? 'Stripe billing credentials detected'
        : 'Plan selection & usage telemetry active. Requires Stripe API credentials for live invoicing.',
    },
    {
      id: 'trade_edi_connector',
      name: 'Trade EDI / Customs & ERP Connector',
      category: 'industry_connector',
      status: 'not_configured',
      requiredEnvVars: ['TRADE_EDI_API_KEY'],
      description: 'Imports purchase orders, bills of lading, and shipment milestones from TMS/ERP systems.',
      currentMode: 'Not connected — manual document upload & export active.',
    },
    {
      id: 'claims_policy_connector',
      name: 'Claims Admin & Policy System Connector',
      category: 'industry_connector',
      status: 'not_configured',
      requiredEnvVars: ['CLAIMS_ADMIN_API_URL', 'CLAIMS_ADMIN_API_KEY'],
      description: 'Syncs FNOL intake packets and policy schedules from core insurance systems.',
      currentMode: 'Not connected — manual claim packet upload active.',
    },
    {
      id: 'medical_ehr_clearinghouse',
      name: 'Medical EHR / Clearinghouse (HL7 FHIR / X12)',
      category: 'industry_connector',
      status: 'not_configured',
      requiredEnvVars: ['FHIR_CLIENT_ID', 'FHIR_CLIENT_SECRET'],
      description: 'Eligibility (270/271), claim status (276/277), and ERA (835) integration under HIPAA BAA.',
      currentMode: 'Not connected — manual billing packet upload active.',
    },
    {
      id: 'finance_erp_connector',
      name: 'Accounting Ledger & Tax Connector',
      category: 'industry_connector',
      status: 'not_configured',
      requiredEnvVars: ['ACCOUNTING_ERP_CLIENT_ID', 'ACCOUNTING_ERP_CLIENT_SECRET'],
      description: 'Imports trial balances, vendor bills, and bank feeds from corporate accounting ledgers.',
      currentMode: 'Not connected — CSV/PDF financial upload active.',
    },
  ];
}
