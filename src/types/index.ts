export type Role = 'consumer' | 'merchant' | 'admin';

export type EnvironmentTypeId = 
  | 'cozinha'
  | 'sala'
  | 'quarto'
  | 'closet'
  | 'office'
  | 'banheiro'
  | 'lavanderia'
  | 'gourmet'
  | 'painel'
  | 'outro';

export type WallId = 'wallA' | 'wallB' | 'wallC' | 'wallD';

export interface WallConfig {
  id: WallId;
  label: string; // 'Parede A', 'Parede B', etc.
  length: number; // em metros (ex: 3.5m)
  selectedFurnitureTypes: string[]; // ex: ['armario_inferior', 'armario_aereo']
  selectedSpecificItems: string[]; // ex: ['torre_quente', 'ilha']
}

export interface ConfiguredEnvironment {
  id: string; // ex: 'env-171283921'
  typeId: EnvironmentTypeId;
  name: string; // ex: 'Cozinha Principal', 'Quarto Casal'
  areaM2: number;
  ceilingHeight?: number; // Pé-direito em metros (ex: 2.7m)
  wallCount: 1 | 2 | 3 | 4;
  walls: WallConfig[];
}

export type QualityTierId = 'economico' | 'intermediario' | 'premium' | 'alto_padrao';
export type FinishTypeId = 'branco' | 'madeirado' | 'colorido' | 'laca' | 'nao_sei';
export type PurchaseTimelineId = 'imediatamente' | 'ate_3_meses' | 'entre_3_6_meses' | 'pesquisando';

export interface SimulatorState {
  step: number; // 1: Lista/Seleção de Ambientes, 2: Info do Ambiente Atual, 3: Configuração das Paredes, 4: Padrão/Acabamento/Cliente, 5: Orçamento Final
  currentEditingEnvId: string | null;
  environments: ConfiguredEnvironment[];
  qualityTierId: QualityTierId;
  finishTypeId: FinishTypeId;
  purchaseTimelineId: PurchaseTimelineId;
  clientInfo: {
    name: string;
    phone: string;
    email: string;
    cep: string;
    city: string;
    state?: string;
  };
  calculatedRange: {
    min: number;
    max: number;
  };
}

export type AdminTab = 'finance' | 'routing' | 'stores' | 'radar' | 'settings';
export type MerchantTab = 'dashboard' | 'leads' | 'fila' | 'erp' | 'compras' | 'agenda' | 'assistencia' | 'equipe' | 'comissoes' | 'analytics' | 'settings' | 'meta' | 'moveis_convencionais';
export type LeadStatus = 'novo' | 'em_atendimento' | 'orcado' | 'em_acompanhamento' | 'convertido' | 'perdido';

export type OrderStage = 'formalizacao_contratual' | 'medicao' | 'projeto_aprovacao' | 'producao' | 'montagem' | 'entrega_aceite' | 'concluido';

export interface OrderAuditLog {
  id: string;
  user: string;
  userRole: string;
  action: string;
  timestamp: string;
}

export interface OrderDocumentItem {
  id: string;
  stage: string;
  docType: string;
  fileName: string;
  filePath: string;
  fileSizeBytes: number;
  mimeType: string;
  authorName?: string;
  createdAt: string;
}

export interface ERPMetrics {
  activeOrders: number;
  completedOrders: number;
  delayedOrders: number;
  totalContractedValue: number;
  byStage: Record<string, number>;
}

export interface StoreOrder {
  id: string; // ex: 'PED-4092'
  uuid?: string;
  orderNumber?: string;
  leadId: string;
  tenantId?: string;
  assignmentId?: string;
  sellerUserId?: string;
  clientName: string;
  phone: string;
  clientCpf?: string;
  clientRg?: string;
  billingAddress?: string;
  installationAddress?: string;
  desiredDeadline?: string;
  address: string;
  city: string;
  state: string;
  environment: string;
  totalValue: number;
  contractedValue?: number;
  estimatedBudget?: number;
  targetDeliveryDate?: string;
  completedAt?: string;
  currentStage: OrderStage;
  stageNotes?: string;
  hasPendingIssues?: boolean;
  pendingNotes?: string;
  createdAt: string;
  updatedAt?: string;
  storeId: string;

  // Dados Financeiros e Contrato
  paymentAllocations?: PaymentAllocation[];
  commercialProposal?: CommercialProposal;
  orderNotes?: string;
  contractStatus?: 'rascunho' | 'formalizacao_pendente' | 'aguardando_assinatura' | 'emitido' | 'assinado' | 'assinado_eletronico' | 'assinado_externo' | 'cancelado';
  contractToken?: string;
  contractVersion?: number;
  contractSnapshot?: any;
  contractSignedAt?: string;
  contractSignedByName?: string;
  contractSignedByCpf?: string;
  contractSignatureIp?: string;
  contractSignatureImage?: string;
  contractPdfUrl?: string;
  cancelledAt?: string | null;
  cancellationReason?: string | null;

  // Pasta Digital de Documentos (6 categorias genéricas)
  contractFile?: string; // 1. Contrato
  medicaoFile?: string;  // 2. Medição
  projectFile?: string;  // 3. Projeto (PDF, render, imagem ou arquivo)
  producaoFile?: string; // 4. Documentos de Produção (opcional)
  montagemFoto?: string; // 5. Fotos da Montagem
  aceiteFile?: string;   // 6. Aceite (PDF)

  // Status/Confirmações das Etapas
  medicaoDone?: boolean;
  projectApproved?: boolean;
  producaoDone?: boolean;
  montagemDone?: boolean;
  clientConfirmedAceite?: boolean;

  // Documentos Reais Persistidos no Storage
  documents?: OrderDocumentItem[];

  // Log de Auditoria
  timeline: OrderAuditLog[];
}

export type PaymentMethodType =
  | 'pix'
  | 'cartao_vista'
  | 'cartao_parcelado'
  | 'financeira'
  | 'crediario_proprio'
  | 'cheque'
  | string;

export interface CommissionTier {
  min: number;
  max: number | null;
  rate: number;
}

export type CommissionMode = 'tiered' | 'fixed';
export type CommissionBase = 'net' | 'gross';
export type InstallmentTaxTable = Record<string, number>;

export interface PaymentAllocation {
  id: string;
  method: PaymentMethodType;
  methodLabel: string;
  baseAmount: number; // Valor do orçamento atribuído a esta modalidade
  installments: number; // 1 para à vista, 2..48 para parcelado
  feePercentage: number; // Taxa de juros / operadora incidente
  feeAmount: number; // Valor dos juros calculados exclusivamente sobre baseAmount
  totalAmountWithFee: number; // baseAmount + feeAmount
  installmentValue: number; // totalAmountWithFee / installments
  netAmount?: number; // Valor líquido recebido pela loja após retenção da taxa
  partnerId?: string;
  partnerName?: string; // Nome da financeira parceira (se aplicável)
  details?: string;
  surchargePct: number;
  surchargeAmount: number;
  totalAmount: number;
}

export type Order = StoreOrder;

export interface ContractClause {
  id: string;
  number: string; // ex: "CLÁUSULA PRIMEIRA"
  title: string;  // ex: "DAS DECLARAÇÕES E CIÊNCIA SOBRE O CONTRATO"
  text: string;   // conteúdo dos parágrafos
}

export interface StoreContractTemplate {
  tenantId: string;
  companyName: string;
  tradeName?: string;
  cnpj?: string;
  address?: string;
  phone?: string;
  email?: string;
  logoUrl?: string;
  defaultDeliveryDays?: number;
  clauses?: ContractClause[];
  generalConditions?: string;
}

export interface CommercialProposal {
  promobValue: number;
  promobCost?: number;
  promobFileName?: string;
  promobProjectName?: string;
  promobEnvironments?: Array<{
    id: string;
    name: string;
    fileName: string;
    budgetValue: number;
    factoryCost: number;
  }>;
  conventionalTotal: number;
  conventionalItems?: Array<{
    id: string;
    name: string;
    quantity: number;
    salePrice: number;
    total: number;
    category?: string;
  }>;
  subtotal: number;
  discountPct: number;
  discountAmount: number;
  subtotalAfterDiscount: number;
  paymentMethod: 'pix' | 'cartao_vista' | 'cartao_parcelado' | 'financeira' | string;
  paymentMethodLabel: string;
  installments: number;
  installmentValue: number;
  paymentFeePct: number;
  paymentFeeAmount: number;
  passFeeToClient: boolean;
  finalOrderTotal: number;
  netStoreReceives: number;
  netStoreValue?: number;
  estimatedCost: number;
  estimatedProfit: number;
  approvedAt?: string;
  subtotalGross?: number;
  discountPercentage?: number;
  discountValue?: number;
  priceAfterDiscount?: number;
  transactionFeePercentage?: number;
  transactionFeeAmount?: number;
  partnerName?: string;
  calculatedAt?: string;
  // Suporte a Distribuição Multi-Modalidades de Pagamento
  paymentAllocations?: PaymentAllocation[];
  notes?: string;
  observations?: string;
}

export interface Lead {
  id: string;
  name: string;
  phone: string;
  whatsapp: string;
  email: string;
  city: string;
  state: string;
  cep: string;
  cpf?: string;
  rg?: string;
  birthDate?: string;
  secondaryPhone?: string;
  profession?: string;
  spouseName?: string;
  spouseBirthDate?: string;
  addressReference?: string;
  billingAddress?: string;
  installationAddress?: string;
  desiredDeadline?: string;
  contractStatus?: string;
  contractToken?: string;
  contractSignedAt?: string;
  environment: string; // ex: "Cozinha (3.5m²), Quarto Casal (12m²)"
  qualityTier?: string;
  finishPattern?: string;
  hardwareLevel?: string;
  purchaseTimeline?: string;
  additionalItems?: string[];
  furnitureModules?: string[];
  layoutType?: string;
  doorType?: string;
  dimensions?: {
    length: number;
    height: number;
    width: number;
    areaM2: number;
  };
  environmentsData?: ConfiguredEnvironment[];
  source?: 'plataforma' | 'instagram' | 'google' | 'indicacao' | 'balcao';
  isExternal?: boolean;
  assignmentId?: string;
  notesList?: { id: string; author: string; text: string; createdAt: string }[];
  attachmentName?: string;
  attachmentUrl?: string;
  conventionalItems?: Array<{ id: string; name: string; quantity: number; salePrice: number; total: number; unitPrice?: number; category?: string }>;
  commercialProposal?: CommercialProposal;
  acceptedPrivacyTerms?: boolean;
  privacyTermsTimestamp?: string;
  finalDecision?: 'convertido' | 'perdido';
  lossReason?: string;
  orderId?: string;
  orderNumber?: string;
  orderDocuments?: OrderDocumentItem[];
  assignedUserId?: string;
  assignedUserName?: string;
  assignedUserAt?: string;
  firstContactAt?: string;
  slaExpiresAt?: string;
  reassignmentCount?: number;
  followUpNotes?: string;
  estimatedMin: number;
  estimatedMax: number;
  assignedStoreId: string;
  assignedStoreName: string;
  status: LeadStatus;
  createdAt: string;
}

export interface StorePlanTier {
  id: 'Basic' | 'Pro';
  title: string;
  priceMonthly: number;
  costPerLead: number;
  regionCoverage: string;
  badge?: string;
  features: string[];
}

export interface Store {
  id: string;
  name: string;
  cnpj?: string;
  responsibleName?: string;
  city: string;
  state: string;
  plan: 'Basic' | 'Pro';
  regionServed: string;
  status: 'Ativa' | 'Pendente' | 'Inativa';
  leadsCount: number;
  phone: string;
  whatsapp?: string;
  email: string;
  monthlyRevenue?: number;
  contractDate?: string;
  billingDueDay?: number;
  routingEnabled?: boolean;
  // Campos de Contrato B2B e Permanência
  hasRetentionClause?: boolean;
  retentionMonths?: number;
  contractSignedAt?: string | null;
  contractSignedByName?: string | null;
  contractSignedByCpf?: string | null;
  contractSignatureIp?: string | null;
  contractTermsText?: string | null;
  contractEmail?: string | null;
  contractVersion?: number;
  contractReissueRequired?: boolean;
}

export interface B2BContractTemplate {
  id: string;
  version: number;
  title: string;
  bodyTemplate: string;
  updatedAt?: string;
  createdAt?: string;
}

export interface StoreB2BContractRecord {
  id: string;
  tenantId: string;
  version: number;
  status: 'pendente' | 'assinado' | 'substituido';
  storeEmail: string;
  contractText: string;
  notes?: string | null;
  issuedAt: string;
  signedAt?: string | null;
  signedByName?: string | null;
  signedByCpf?: string | null;
  signatureIp?: string | null;
}

export interface PartnerStoreApplication {
  id: string;
  storeName: string;
  contactName: string;
  phone: string;
  email: string;
  city: string;
  state: string;
  desiredPlan?: 'Basic' | 'Pro';
  notes?: string;
  status: 'nova' | 'em_contato' | 'aprovada' | 'recusada';
  createdAt: string;
}

export interface RegionStat {
  state: string;
  stateCode: string;
  name: string;
  leadsCount: number;
  storesCount: number;
  totalVolume: number;
}

// Intermediary Legacy Types for Catalog Support
export interface AdditionalItemOption {
  id: string;
  title: string;
  description: string;
  extraCost: number;
}

export interface FurnitureModuleOption {
  id: string;
  environmentId: string;
  title: string;
  description: string;
  extraMultiplier: number;
}

export interface LayoutOption {
  id: 'reta' | 'em_l' | 'em_u' | 'com_ilha';
  title: string;
  subtitle: string;
  multiplier: number;
}

export interface DoorTypeOption {
  id: string;
  title: string;
  description: string;
  multiplier: number;
}

export interface EnvironmentOption {
  id: string;
  title: string;
  subtitle: string;
  image: string;
  baseMultiplier: number;
}

export interface FinishOption {
  id: string;
  title: string;
  description: string;
  multiplier: number;
  tag?: string;
}

export interface HardwareOption {
  id: string;
  title: string;
  description: string;
  multiplier: number;
  brand: string;
}

export interface PlacedModule {
  id: string;
  moduleId: string;
  title: string;
  category: 'base' | 'aereo' | 'torre' | 'ilha' | 'painel' | 'closet';
  wall?: 'wallA' | 'wallB' | 'wallC';
  widthMm: number;
  heightMm: number;
  depthMm: number;
  drawersCount?: number;
  doorsCount?: number;
  hasGlass?: boolean;
}

export interface WallDimensions {
  wallA: number;
  wallB: number;
  wallC: number;
  height: number;
}

export interface WallAssignments {
  wallAModules: string[];
  wallBModules: string[];
  wallCModules: string[];
}

// =============================================================================
// FASE 5: TIPOS DO MÓDULO FINANCEIRO, ASSINATURAS E MONETIZAÇÃO SAAS
// =============================================================================

export interface SaaSPricingSchedule {
  id: string;
  planTier: 'basic' | 'pro';
  monthlyPrice: number;
  leadPrice: number;
  version: number;
  features: string[];
  isActive: boolean;
}

export interface StoreSubscription {
  id: string;
  tenantId: string;
  planTier: 'basic' | 'pro';
  contractedMonthlyPrice: number;
  contractedLeadPrice: number;
  status: 'trialing' | 'active' | 'past_due' | 'canceled' | 'expired' | 'suspended';
  startedAt: string;
  nextBillingDate: string;
  canceledAt?: string;
  cancelReason?: string;
}

export interface InvoiceItem {
  id: string;
  type: 'subscription' | 'pay_per_lead' | 'adjustment' | 'credit';
  description: string;
  quantity: number;
  unitPrice: number;
  totalPrice: number;
}

export interface ManualPaymentReceipt {
  id: string;
  invoiceId: string;
  invoiceNumber?: string;
  storeId?: string;
  storeName?: string;
  amountPaid: number;
  amount?: number;
  competenceMonth?: string;
  paymentDate: string;
  paymentMethod: 'pix' | 'transferencia' | 'dinheiro' | 'boleto_externo' | 'outro';
  externalReference?: string;
  notes?: string;
  recordedByEmail?: string;
  createdAt?: string;
}

export interface Invoice {
  id: string;
  invoiceNumber: string;
  tenantId?: string;
  storeName?: string;
  competenceMonth: string; // Ex: '2026-10'
  subscriptionAmount: number;
  leadsAmount: number;
  leadsCount: number;
  adjustmentsAmount?: number;
  totalDue: number;
  amountPaid?: number;
  balanceDue?: number;
  dueDate: string;
  status: 'pending' | 'partially_paid' | 'paid' | 'past_due' | 'overdue' | 'canceled' | 'refunded';
  paidAt?: string;
  paymentMethod?: string;
  items?: InvoiceItem[];
  payments?: ManualPaymentReceipt[];
  paymentsCount?: number;
  createdAt?: string;
}

export interface StoreFinancialOverview {
  tenantId: string;
  subscription: {
    id: string;
    plan_tier: 'basic' | 'pro';
    monthly_price: number;
    status: string;
    due_day?: number;
    next_billing_date: string;
  };
  billableLeads: {
    count: number;
    amount: number;
  };
  totals: {
    total_paid: number;
    total_pending: number;
  };
  invoices: Invoice[];
}

export interface AdminFinancialMetrics {
  mrr: number;
  arr: number;
  variableRevenue: number;
  totalInvoiced: number;
  totalCollected: number;
  totalReceivables: number;
  overdueAmount: number;
  overdueCount: number;
  activeStoresCount: number;
  suspendedStoresCount?: number;
  nearDueCount?: number;
  dueNext7Days?: number;
  dueNext30Days?: number;
  plansBreakdown: {
    basic: number;
    pro: number;
  };
  storesBreakdown: Array<{
    storeId: string;
    storeName: string;
    cityName: string;
    planTier: string;
    contractedPrice?: number;
    mrr: number;
    dueDay?: number;
    billingDueDay?: number;
    nextBillingDate?: string;
    subscriptionStatus?: string;
    isRoutingEnabled?: boolean;
    leadsCount: number;
    leadsBilled: number;
    totalBilled: number;
    totalPaid: number;
    balanceDue?: number;
    status: string;
  }>;
  competenceHistory: Array<{
    competence: string;
    invoiced: number;
    collected: number;
    invoicesCount: number;
  }>;
  recentPayments?: ManualPaymentReceipt[];
  invoices?: Invoice[];
  invoicesList?: Invoice[];
}

export type BillingCycleStatus = 'open' | 'closed' | 'paid' | 'overdue' | 'not_enrolled';

export interface StoreCycleLead {
  id: string;
  name: string;
  phone: string;
  city: string;
  environment: string;
  deliveredAt: string;
  cost: number;
}

export interface StoreBillingCycle {
  storeId: string;
  storeName: string;
  cityName: string;
  stateUf: string;
  planTier: 'basic' | 'pro';
  responsibleName: string;
  phone: string;
  whatsapp: string;
  storeEmail: string;
  storeStatus: string;
  billingDueDay: number;
  monthlyFee: number;
  dueDate: string;
  cutoffDate: string;
  invoiceId: string | null;
  invoiceNumber: string | null;
  amountPaid: number;
  paidAt: string | null;
  paymentMethod: string | null;
  leadsCount: number;
  leadsAmount: number;
  leadsList: StoreCycleLead[];
  totalDue: number;
  balanceDue: number;
  cycleStatus: BillingCycleStatus;
  enrolledMonth?: string;
  enrolledDate?: string;
  lastPayment?: {
    amount: number;
    date: string;
    reference?: string;
    method?: string;
  };
}

export interface AdminBillingHubSummary {
  totalProjected: number;
  totalCollected: number;
  totalPending: number;
  totalOverdue: number;
  activeStores: number;
  openCount: number;
  closedCount: number;
  paidCount: number;
  overdueCount: number;
  notEnrolledCount?: number;
}

export interface AdminBillingHubData {
  competenceMonth: string;
  summary: AdminBillingHubSummary;
  stores: StoreBillingCycle[];
}

export type StoreUserRole =
  | 'store_owner'
  | 'store_manager'
  | 'store_operator'
  | 'store_after_sales'
  | 'store_hr'
  | 'store_projects'
  | 'store_purchasing'
  | 'store_assembler';

export interface FactorySubOrder {
  id: string;
  supplierName: string;
  factoryOrderNumber: string;
  amount: number;
}

export interface FactoryPurchaseOrder {
  id: string;
  tenantId: string;
  orderId: string;
  orderNumber?: string;
  environmentName: string;
  supplierName: string;
  factoryOrderNumber: string;
  subOrders: FactorySubOrder[];
  factoryCost: number;
  paymentMethod?: string;
  paymentInstitution?: string;
  paymentTermDays: number;
  expectedDeliveryDate?: string;
  deliveryTermDays: number;
  deliveryAddress?: string;
  notes?: string;
  status: 'implantado' | 'faturado' | 'recebido' | 'cancelado';
  createdBy?: string;
  createdByName?: string;
  createdAt: string;
  updatedAt?: string;
}

export interface EmployeeProfile {
  registrationNumber?: string;
  admissionDate?: string;
  contractType?: string;
  hasCin?: boolean;
  birthDate?: string;
  nationality?: string;
  birthPlace?: string;
  rg?: string;
  rgIssuer?: string;
  rgIssueDate?: string;
  cnhNumber?: string;
  cnhCategory?: string;
  cnhExpiryDate?: string;
  gender?: string;
  raceColor?: string;
  maritalStatus?: string;
  spouseName?: string;
  childrenUnder14?: number;
  isSmoker?: boolean;
  hasDisability?: boolean;
  employmentType?: string;
  educationLevel?: string;
  academicMajor?: string;
  fatherName?: string;
  fatherNationality?: string;
  motherName?: string;
  motherNationality?: string;
  personalEmail?: string;
  phone?: string;
  mobilePhone?: string;
  emergencyPhone?: string;
  emergencyContactName?: string;
  cep?: string;
  street?: string;
  streetNumber?: string;
  complement?: string;
  neighborhood?: string;
  city?: string;
  stateUf?: string;
  bankName?: string;
  bankAgency?: string;
  bankAccount?: string;
  bankAccountType?: string;
  pixKey?: string;
  ctpsNumber?: string;
  ctpsSeries?: string;
  ctpsUf?: string;
  ctpsIssueDate?: string;
  militaryCertificate?: string;
  pisPasep?: string;
  voterTitle?: string;
  voterZone?: string;
  voterSection?: string;
  voterIssueDate?: string;
  unionContributionPaid?: boolean;
  unionName?: string;
}

export interface TechnicalAssistance {
  id: string;
  tenantId: string;
  orderId: string;
  orderNumber: string;
  clientName: string;
  clientPhone?: string;
  address?: string;
  complaintDate: string;
  problemDescription: string;
  scheduledDate?: string | null;
  completedAt?: string | null;
  assemblerUserId?: string | null;
  assemblerName?: string | null;
  assemblerCost: number;
  serviceNotes?: string | null;
  status: 'aberta' | 'agendada' | 'concluida' | 'cancelada';
  expenseId?: string | null;
  createdByName?: string | null;
  createdAt: string;
  updatedAt?: string;
}

export interface PlanModulesConfig {
  crm: boolean;
  simulator: boolean;
  meta: boolean;
  erp: boolean;
  digital_folder: boolean;
  promob: boolean;
  [key: string]: boolean;
}

/**
 * Validação rigorosa dos campos obrigatórios do cliente para liberação da proposta e futuro contrato.
 */
export function isCustomerRegistrationComplete(lead: Partial<Lead> | null | undefined): {
  isComplete: boolean;
  missingFields: string[];
} {
  if (!lead) {
    return {
      isComplete: false,
      missingFields: ['Nome', 'Telefone', 'CPF', 'E-mail', 'Endereço de Cobrança', 'Endereço de Instalação', 'Prazo']
    };
  }
  
  const missing: string[] = [];
  if (!lead.name?.trim()) missing.push('Nome do Cliente');
  if (!lead.cpf?.trim()) missing.push('CPF do Cliente');
  if (!lead.phone?.trim() && !lead.whatsapp?.trim()) missing.push('Telefone / WhatsApp');
  if (!lead.email?.trim()) missing.push('E-mail');
  if (!lead.billingAddress?.trim()) missing.push('Endereço de Cobrança / Moradia');
  if (!lead.installationAddress?.trim()) missing.push('Endereço de Instalação');
  if (!lead.desiredDeadline?.trim()) missing.push('Prazo Desejado');

  return {
    isComplete: missing.length === 0,
    missingFields: missing,
  };
}

export interface SaaSPlanConfig {
  id: string;
  planTier: 'basic' | 'pro';
  monthlyPrice: number;
  leadPrice: number;
  maxUsers: number;
  extraUserPrice?: number;
  modules: PlanModulesConfig;
  version: number;
  effectiveFrom: string;
}

export interface StoreUsersQuota {
  planTier: 'basic' | 'pro';
  maxUsers: number;
  activeUsersCount: number;
  extraUsersCount?: number;
  extraUserPrice?: number;
  users: Array<{
    id: string;
    fullName: string;
    email: string;
    role: string;
    isActive: boolean;
    mustChangePassword: boolean;
    createdAt: string;
  }>;
}

export interface StoreContractDetails {
  tenantId: string;
  storeName: string;
  cnpj?: string;
  responsibleName?: string;
  email?: string;
  phone?: string;
  city?: string;
  state?: string;
  plan: 'Basic' | 'Pro';
  monthlyPrice: number;
  leadPrice: number;
  billingDueDay: number;
  hasRetentionClause: boolean;
  retentionMonths: number;
  contractSignedAt?: string | null;
  contractSignedByName?: string | null;
  contractSignedByCpf?: string | null;
  contractSignatureIp?: string | null;
  contractTermsText?: string | null;
}
