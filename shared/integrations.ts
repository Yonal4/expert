import { z } from 'zod';
export const IntegrationCategorySchema=z.enum(['ai','trade','insurance','medical','finance','productivity','enterprise']);
export type IntegrationCategory=z.infer<typeof IntegrationCategorySchema>;
export const IntegrationReadinessSchema=z.enum(['framework_only','server_provider','partner_setup']);
export type IntegrationReadiness=z.infer<typeof IntegrationReadinessSchema>;
export interface IntegrationProvider {id:string;name:string;category:IntegrationCategory;description:string;capabilities:readonly string[];readiness:IntegrationReadiness;authorization:'oauth2'|'api_key'|'commercial_api'|'standard'|'edi';permissionSummary:string;requiredSetup:readonly string[];docsUrl:string;regions:readonly string[]}
export const INTEGRATION_CATALOG:readonly IntegrationProvider[]=[
{id:'google-gemini',name:'Google Gemini',category:'ai',description:'Server-side document understanding and structured analysis.',capabilities:['document analysis','structured extraction'],readiness:'server_provider',authorization:'api_key',permissionSummary:'Server-side Gemini API key. Customer tokens never reach browser.',requiredSetup:['Google AI Studio or Vertex AI project','Gemini API key and usage/billing controls'],docsUrl:'https://ai.google.dev/gemini-api/docs',regions:['Provider/model availability varies by region.']},
{id:'dhl',name:'DHL',category:'trade',description:'Shipment events and logistics data.',capabilities:['shipment tracking','shipment events'],readiness:'framework_only',authorization:'commercial_api',permissionSummary:'Shipment and account data; exact scopes depend on DHL product.',requiredSetup:['DHL developer account/product approval','Customer DHL account where required'],docsUrl:'https://developer.dhl.com/',regions:['Product and regional availability vary.']},
{id:'fedex',name:'FedEx',category:'trade',description:'Shipping, rates, labels and tracking APIs.',capabilities:['shipment tracking','shipping'],readiness:'partner_setup',authorization:'oauth2',permissionSummary:'API project credentials; some programs require linked account credentials.',requiredSetup:['FedEx developer organization and API project','Production access/certification and customer account association as applicable'],docsUrl:'https://developer.fedex.com/api/en-us/home.html',regions:['Catalog, quotas and access requirements vary by region/product.']},
{id:'ups',name:'UPS',category:'trade',description:'Shipment and logistics APIs.',capabilities:['shipment tracking','shipping'],readiness:'framework_only',authorization:'oauth2',permissionSummary:'Provider-approved shipment scopes only.',requiredSetup:['UPS Developer account and application approval','Customer UPS account where required'],docsUrl:'https://developer.ups.com/',regions:['API availability varies by product and region.']},
{id:'maersk',name:'Maersk',category:'trade',description:'Ocean shipment and logistics APIs.',capabilities:['ocean tracking','shipment events'],readiness:'framework_only',authorization:'commercial_api',permissionSummary:'Organization-specific access to contracted logistics data.',requiredSetup:['Maersk developer registration','Product entitlement and customer commercial relationship'],docsUrl:'https://developer.maersk.com/',regions:['Product and contract availability vary.']},
{id:'customs-edi',name:'Customs & EDI',category:'trade',description:'Jurisdiction-specific customs and EDI gateways.',capabilities:['customs status','EDI exchange'],readiness:'partner_setup',authorization:'edi',permissionSummary:'Country, customs authority and trading-partner credentials.',requiredSetup:['Country/customs authority selected','Trading partner guide and certification','Authorized declarant credentials'],docsUrl:'https://unece.org/trade/uncefact/introducing-uncefact',regions:['Schemas/access are jurisdiction-specific. Declarations require human approval.']},
{id:'guidewire',name:'Guidewire',category:'insurance',description:'Claims and policy system integration.',capabilities:['claim sync','policy lookup'],readiness:'partner_setup',authorization:'commercial_api',permissionSummary:'Customer tenant and licensed API capabilities only.',requiredSetup:['Guidewire customer tenant','Customer/vendor agreement and API entitlement'],docsUrl:'https://developer.guidewire.com/',regions:['Customer deployment and product version dependent.']},
{id:'duck-creek',name:'Duck Creek',category:'insurance',description:'Policy and claims system integration.',capabilities:['claim sync','policy lookup'],readiness:'partner_setup',authorization:'commercial_api',permissionSummary:'Customer-authorized tenant and licensed product scopes.',requiredSetup:['Duck Creek customer environment','Vendor/customer integration approval'],docsUrl:'https://www.duckcreek.com/',regions:['Deployment/jurisdiction dependent.']},
{id:'acord',name:'ACORD exchange',category:'insurance',description:'Insurance data interchange formats and partner APIs.',capabilities:['insurance data exchange'],readiness:'framework_only',authorization:'standard',permissionSummary:'Only fields approved by the insurer and customer.',requiredSetup:['Applicable ACORD standard/version','Trading-partner mapping and conformance tests'],docsUrl:'https://www.acord.org/standards-architecture',regions:['Forms, versions and usage rights vary. ACORD is not a single OAuth API.']},
{id:'hl7-fhir',name:'HL7 FHIR / SMART',category:'medical',description:'FHIR resources with SMART App Launch authorization patterns.',capabilities:['FHIR exchange','eligibility workflow support'],readiness:'framework_only',authorization:'oauth2',permissionSummary:'EHR-specific minimum resource scopes; PHI remains blocked pending privacy controls.',requiredSetup:['FHIR endpoint/capability statement','SMART registration, scopes and app approval','Privacy/security review before PHI'],docsUrl:'https://hl7.org/fhir/smart-app-launch/',regions:['FHIR profiles, legal basis and availability vary.']},
{id:'availity',name:'Availity',category:'medical',description:'Payer connectivity and healthcare transactions.',capabilities:['eligibility','claims','remittance'],readiness:'partner_setup',authorization:'commercial_api',permissionSummary:'Payer/provider transaction permissions and organization enrollment.',requiredSetup:['Availity developer registration','Provider enrollment and transaction approval'],docsUrl:'https://developer.availity.com/',regions:['Payer/transaction participation varies.']},
{id:'optum',name:'Optum',category:'medical',description:'Healthcare APIs and payer services.',capabilities:['eligibility','claims'],readiness:'partner_setup',authorization:'commercial_api',permissionSummary:'Minimum necessary access under applicable contracts.',requiredSetup:['Optum developer/partner onboarding','Product agreements and customer eligibility'],docsUrl:'https://developer.optum.com/',regions:['Product and territory dependent.']},
{id:'ehr-systems',name:'EHR systems',category:'medical',description:'Customer-specific electronic health record integration.',capabilities:['FHIR','billing exchange'],readiness:'framework_only',authorization:'oauth2',permissionSummary:'Facility-specific FHIR/SMART scopes; no clinical diagnosis.',requiredSetup:['EHR/vendor endpoint','SMART app registration and approval','Privacy/security review and data-processing agreements'],docsUrl:'https://hl7.org/fhir/smart-app-launch/',regions:['Vendor and facility specific.']},
{id:'quickbooks-online',name:'QuickBooks Online',category:'finance',description:'Accounting imports and bookkeeping workflows.',capabilities:['invoice sync','ledger sync'],readiness:'framework_only',authorization:'oauth2',permissionSummary:'Accounting API scope only after adapter enabled.',requiredSetup:['Intuit developer app and redirect URI','Sandbox company; production review as required'],docsUrl:'https://developer.intuit.com/app/developer/qbo/docs/develop/authentication-and-authorization/oauth-2.0',regions:['Product and marketplace review vary. No payment/tax filing authority.']},
{id:'xero',name:'Xero',category:'finance',description:'Accounting import and reconciliation workflows.',capabilities:['invoice sync','ledger sync'],readiness:'framework_only',authorization:'oauth2',permissionSummary:'Minimum granular accounting scopes; offline access only for background sync.',requiredSetup:['Xero developer app and redirect URI','Sandbox/demo org; app tier/certification may limit connections'],docsUrl:'https://developer.xero.com/documentation/guides/oauth2/overview',regions:['Scopes, app tier, certification and API limits apply.']},
{id:'freshbooks',name:'FreshBooks',category:'finance',description:'Accounting and invoice workflows.',capabilities:['invoice sync','expense sync'],readiness:'framework_only',authorization:'oauth2',permissionSummary:'Business account data authorized by customer.',requiredSetup:['FreshBooks developer application','Customer authorization and sandbox validation'],docsUrl:'https://www.freshbooks.com/api/start',regions:['Product/account availability varies.']},
{id:'banking-apis',name:'Banking APIs',category:'finance',description:'Authorized open-banking or bank transaction data.',capabilities:['bank feeds','reconciliation'],readiness:'partner_setup',authorization:'commercial_api',permissionSummary:'Read-only transactions by default; no transfers.',requiredSetup:['Country-regulated provider and bank consent','Security assessment and required licenses/agreements'],docsUrl:'https://www.openbanking.org.uk/regulated-providers/',regions:['Regulated access varies by country.']},
{id:'tax-authorities',name:'Tax authorities',category:'finance',description:'Jurisdiction-specific tax research and authorized services.',capabilities:['tax references','filing status'],readiness:'framework_only',authorization:'commercial_api',permissionSummary:'Read-only official sources unless separately approved.',requiredSetup:['Jurisdiction/authority identified','Official API access and legal authority'],docsUrl:'https://developer.service.hmrc.gov.uk/api-documentation',regions:['Country-specific. No tax return or payment submission.']},
{id:'shopify',name:'Shopify',category:'trade',description:'Read your authorized store, recent products, orders, inventory and optionally customer records.',capabilities:['store information','products','orders','inventory','optional customer records'],readiness:'partner_setup',authorization:'oauth2',permissionSummary:'Read-only Shopify Admin GraphQL permissions. Customer access is optional and requires Shopify protected customer-data approval for protected fields.',requiredSetup:['Shopify Partner/Dev Dashboard app with OAuth redirect URL','SHOPIFY_CLIENT_ID and SHOPIFY_CLIENT_SECRET in EXPERTOS server secrets','INTEGRATIONS_OAUTH_REDIRECT_URI and EXPERTOS_APP_URL configured','INTEGRATION_OAUTH_STATE_SECRET and INTEGRATION_CREDENTIALS_KEY configured','OAuth callback, app/uninstalled, and privacy webhooks configured','Request customer-data access in Shopify if customer records are needed','read_all_orders requires Shopify approval for orders older than 60 days'],docsUrl:'https://shopify.dev/docs/apps/build/authentication-authorization/authenticate-standalone-app',regions:['Store owner/staff permissions and Shopify API availability apply. Order history defaults to the most recent 60 days unless read_all_orders is approved.']},
{id:'google-drive',name:'Google Drive',category:'productivity',description:'Read-only metadata for recent files in the authorized Drive account.',capabilities:['file import','metadata sync'],readiness:'framework_only',authorization:'oauth2',permissionSummary:'Lists Drive file metadata only. drive.metadata.readonly is restricted; Google verification and a security assessment are required for server-mediated access.',requiredSetup:['Google Cloud OAuth web client and provider callback URL','Drive API enabled and scope declared in consent screen','Restricted-scope verification and independent security assessment'],docsUrl:'https://developers.google.com/workspace/drive/api/guides/api-specific-auth',regions:['API/OAuth verification availability varies.']},
{id:'google-calendar',name:'Google Calendar',category:'productivity',description:'Authorized calendar events, deadline tracking, and case scheduling.',capabilities:['event lookup','scheduling context','case-linked events'],readiness:'framework_only',authorization:'oauth2',permissionSummary:'Defaults to calendar.events.readonly. Creating or editing calendar events uses incremental OAuth consent for calendar.events and requires user confirmation.',requiredSetup:['Google Cloud OAuth web client and provider callback URL','Calendar API enabled and scope declared in consent screen','Google OAuth app verification for public user data access'],docsUrl:'https://developers.google.com/workspace/calendar/api/auth',regions:['Google Calendar API availability and Workspace policy apply.']},
{id:'dropbox',name:'Dropbox',category:'productivity',description:'Authorized account and file metadata for business workflows.',capabilities:['file metadata','folder listing'],readiness:'framework_only',authorization:'oauth2',permissionSummary:'Dropbox account authorization and app-folder or selected-file scopes.',requiredSetup:['Dropbox app registration','OAuth redirect URI and minimum scopes','Production access review where required'],docsUrl:'https://developers.dropbox.com/oauth-guide',regions:['Dropbox app permissions, account type and API availability apply.']},
{id:'gmail',name:'Gmail',category:'productivity',description:'Customer-authorized email operations, AI draft preparation, and human-approved sending.',capabilities:['email intake','AI drafts & human-approved send'],readiness:'framework_only',authorization:'oauth2',permissionSummary:'Defaults to gmail.metadata (headers only). Reading email bodies (gmail.readonly) and sending approved emails (gmail.send) require explicit incremental OAuth consent.',requiredSetup:['Google Cloud OAuth web client and exact EXPERTOS callback URI','Google OAuth consent screen and restricted-scope verification','Independent security assessment for server-mediated restricted-scope access','Workspace admin consent if required','Set GOOGLE_OAUTH_CLIENT_ID and GOOGLE_OAUTH_CLIENT_SECRET on the server'],docsUrl:'https://developers.google.com/workspace/gmail/api/auth/scopes',regions:['Google verification and Workspace policy apply.']},
{id:'microsoft-365',name:'Microsoft Outlook',category:'productivity',description:'Microsoft Graph mail and file workflows.',capabilities:['mail intake','file import'],readiness:'framework_only',authorization:'oauth2',permissionSummary:'Graph delegated permissions; tenant admin consent where required.',requiredSetup:['Entra app registration/redirect URI','Graph permission review and publisher verification'],docsUrl:'https://learn.microsoft.com/graph/permissions-overview',regions:['Workload and tenant cloud availability vary.']},
{id:'slack',name:'Slack',category:'productivity',description:'Workspace notifications and task collaboration.',capabilities:['notifications','workflow links'],readiness:'framework_only',authorization:'oauth2',permissionSummary:'Only event/message scopes for enabled features.',requiredSetup:['Slack app registration','Scopes, redirect URL and workspace installation approval'],docsUrl:'https://api.slack.com/authentication/oauth-v2',regions:['Workspace policy/plan features apply.']},
{id:'microsoft-teams',name:'Microsoft Teams',category:'productivity',description:'Team notifications and collaboration.',capabilities:['notifications','workflow links'],readiness:'framework_only',authorization:'oauth2',permissionSummary:'Graph delegated permissions and tenant consent.',requiredSetup:['Entra app registration','Graph permission and Teams app review'],docsUrl:'https://learn.microsoft.com/graph/permissions-overview',regions:['Tenant policy/cloud deployment apply.']},
{id:'salesforce',name:'Salesforce',category:'enterprise',description:'CRM case and account synchronization.',capabilities:['CRM sync','case links'],readiness:'framework_only',authorization:'oauth2',permissionSummary:'Connected app scopes and customer instance authorization.',requiredSetup:['Salesforce connected app','Customer org approval and API entitlement'],docsUrl:'https://developer.salesforce.com/docs/platform/mobile-sdk/guide/oauth-intro.html',regions:['Edition/API access/instance domain vary.']},
{id:'docusign',name:'DocuSign',category:'enterprise',description:'Signature status and envelope workflows.',capabilities:['signature status','document links'],readiness:'partner_setup',authorization:'oauth2',permissionSummary:'Minimum envelope access; sending a signature requires human approval.',requiredSetup:['Developer account and integration key','OAuth consent, production review and customer authorization'],docsUrl:'https://developers.docusign.com/platform/auth/',regions:['Plan, production review and data residency apply.']},
{id:'erp-crm',name:'ERP / CRM adapters',category:'enterprise',description:'Extensible entry for customer enterprise systems.',capabilities:['domain record sync'],readiness:'framework_only',authorization:'commercial_api',permissionSummary:'Provider-specific minimum permissions.',requiredSetup:['Provider docs/scope review','Customer owner authorization and sandbox'],docsUrl:'https://developer.salesforce.com/',regions:['Provider specific.']}
] as const;
export const IntegrationConnectRequestSchema=z.object({scopes:z.array(z.string().min(1).max(200)).max(30).default([]),reason:z.string().min(8).max(500),storeDomain:z.string().min(3).max(255).optional()}).strict();
export const IntegrationActivityQuerySchema=z.object({limit:z.coerce.number().int().min(1).max(100).default(50)}).strict();
export function integrationProvider(id:string):IntegrationProvider|undefined{return INTEGRATION_CATALOG.find(provider=>provider.id===id);}

export const GMAIL_INCREMENTAL_SCOPES = {
  metadata: 'https://www.googleapis.com/auth/gmail.metadata',
  readonly: 'https://www.googleapis.com/auth/gmail.readonly',
  send: 'https://www.googleapis.com/auth/gmail.send',
} as const;

export const CALENDAR_INCREMENTAL_SCOPES = {
  readonly: 'https://www.googleapis.com/auth/calendar.events.readonly',
  events: 'https://www.googleapis.com/auth/calendar.events',
} as const;

export const EmailDraftCategorySchema = z.enum([
  'case_update',
  'document_request',
  'reminder',
  'status_update',
  'general',
]);

export const EmailDraftCreateSchema = z.object({
  caseId: z.string().min(1).max(120).nullable().optional(),
  category: EmailDraftCategorySchema.default('case_update'),
  recipientEmail: z.string().email().max(254).optional(),
  recipientName: z.string().max(160).optional(),
  subject: z.string().max(240).optional(),
  body: z.string().max(20000).optional(),
  instructions: z.string().max(2000).optional(),
  generateWithAi: z.boolean().default(false),
  submitForApproval: z.boolean().default(true),
  workflowRunId: z.string().max(120).nullable().optional(),
}).strict();

export const EmailDraftUpdateSchema = z.object({
  caseId: z.string().min(1).max(120).nullable().optional(),
  category: EmailDraftCategorySchema.optional(),
  recipientEmail: z.string().email().max(254).optional(),
  recipientName: z.string().max(160).optional(),
  subject: z.string().min(1).max(240).optional(),
  body: z.string().min(1).max(20000).optional(),
  status: z.enum(['draft', 'awaiting_approval', 'cancelled']).optional(),
}).strict();

export const EmailDraftApproveSchema = z.object({
  approvalNotes: z.string().max(1000).optional(),
}).strict();

export const EmailDraftSendSchema = z.object({
  confirmSend: z.literal(true),
}).strict();

export const CalendarEventCreateSchema = z.object({
  summary: z.string().min(1).max(240),
  description: z.string().max(4000).optional(),
  location: z.string().max(240).optional(),
  startIso: z.string().min(10).max(64),
  endIso: z.string().min(10).max(64),
  timeZone: z.string().min(1).max(80).default('UTC'),
  attendeeEmails: z.array(z.string().email()).max(20).optional(),
  caseId: z.string().min(1).max(120).nullable().optional(),
  confirmAction: z.literal(true),
}).strict();

export const CalendarEventUpdateSchema = z.object({
  summary: z.string().min(1).max(240).optional(),
  description: z.string().max(4000).optional(),
  location: z.string().max(240).optional(),
  startIso: z.string().min(10).max(64).optional(),
  endIso: z.string().min(10).max(64).optional(),
  timeZone: z.string().min(1).max(80).optional(),
  confirmAction: z.literal(true),
}).strict();

export const CalendarEventLinkSchema = z.object({
  eventSummary: z.string().max(240).optional(),
  eventStartIso: z.string().max(64).optional(),
  caseId: z.string().min(1).max(120).nullable().optional(),
  taskId: z.string().min(1).max(120).nullable().optional(),
  createReminderTask: z.boolean().optional(),
}).strict();

export const IntegrationSettingsPatchSchema = z.object({
  syncFrequency: z.enum(['manual', '15m', 'hourly', 'daily']).optional(),
  defaultTimezone: z.string().min(1).max(80).optional(),
  workflows: z.object({
    caseUpdateEmailDraft: z.boolean().optional(),
    missingDocumentRequest: z.boolean().optional(),
    calendarDeadlineReminders: z.boolean().optional(),
    meetingCaseLinking: z.boolean().optional(),
  }).optional(),
}).strict();

export const WorkflowRunRequestSchema = z.object({
  triggerType: z.enum(['case_update', 'missing_document', 'upcoming_deadline', 'calendar_meeting']),
  caseId: z.string().min(1).max(120).optional(),
  externalEventId: z.string().min(1).max(200).optional(),
  eventSummary: z.string().max(240).optional(),
  eventStartIso: z.string().max(64).optional(),
  recipientEmail: z.string().email().max(254).optional(),
  instructions: z.string().max(1500).optional(),
  timeZone: z.string().max(80).optional(),
}).strict();

export const WorkflowDecisionSchema = z.object({
  decision: z.enum(['approve', 'dismiss']),
  notes: z.string().max(500).optional(),
}).strict();

