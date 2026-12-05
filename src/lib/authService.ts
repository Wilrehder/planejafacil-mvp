import { supabase } from './supabase';
import { STORE_ID_TO_TENANT_UUID, TENANT_UUID_TO_STORE_ID } from './crmService';

export interface AuthenticatedUserContext {
  userId: string;
  email: string;
  cpf?: string;
  tenantId: string | null;
  storeId: string;
  role: 'platform_admin' | 'store_owner' | 'store_manager' | 'store_operator' | 'store_after_sales' | 'store_hr' | 'store_projects' | 'store_assembler' | 'consumer';
  fullName: string;
  isActive: boolean;
  mustChangePassword: boolean;
}

export interface ProvisionStoreUserParams {
  name: string;
  cnpj?: string;
  responsibleName?: string;
  cityIbgeCode?: string;
  cityName?: string;
  stateUf?: string;
  phone?: string;
  whatsapp?: string;
  email?: string;
  planTier?: 'basic' | 'pro';
  contractedPrice?: number;
  billingDueDay?: number;
  isRoutingEnabled?: boolean;
  coveredCities?: string[];
  ownerEmail?: string;
  ownerName?: string;
  tempPassword?: string;
  mustChangePassword?: boolean;
  hasRetentionClause?: boolean;
  retentionMonths?: number;
}

export interface StoreUserSummary {
  id: string;
  fullName: string;
  email: string;
  role: string;
  isActive: boolean;
  mustChangePassword: boolean;
  createdAt: string;
  lastSignInAt: string | null;
}

/**
 * Obtém o contexto oficial do usuário autenticado no Supabase Auth + public.users
 */
export async function getCurrentUserContext(): Promise<AuthenticatedUserContext | null> {
  const { data: { user }, error } = await supabase.auth.getUser();
  if (error || !user) {
    return null;
  }

  // Obter perfil oficial na tabela public.users
  const { data: profile } = await supabase
    .from('users')
    .select('tenant_id, role, full_name, cpf, is_active, must_change_password')
    .eq('id', user.id)
    .single();

  // Prioriza tenant_id oficial do banco (evita usar store_id órfão de app_metadata após exclusão de loja)
  let tenantId: string | null = profile?.tenant_id || null;

  // Fallback 1: Verificar se o usuário é membro ativo vinculado via store_members
  if (!tenantId) {
    const { data: member } = await supabase
      .from('store_members')
      .select('tenant_id')
      .eq('user_id', user.id)
      .eq('is_active', true)
      .limit(1)
      .maybeSingle();

    if (member?.tenant_id) {
      tenantId = member.tenant_id;
    }
  }

  // Fallback 2: Verificar se é dono registrado em tenants por email
  if (!tenantId && user.email) {
    const cleanEmail = user.email.trim().toLowerCase();
    const { data: tenant } = await supabase
      .from('tenants')
      .select('id')
      .or(`owner_email.ilike.${cleanEmail},email.ilike.${cleanEmail}`)
      .limit(1)
      .maybeSingle();

    if (tenant?.id) {
      tenantId = tenant.id;
    }
  }

  // Fallback 3 seguro: app_metadata.store_id apenas se o registro não existir em public.users
  if (!tenantId && !profile && user.app_metadata?.store_id) {
    tenantId = user.app_metadata.store_id;
  }

  const resolvedRole = (profile?.role || user.app_metadata?.role || 'store_operator') as any;

  const storeId = tenantId ? (TENANT_UUID_TO_STORE_ID[tenantId] || tenantId) : '';

  return {
    userId: user.id,
    email: user.email || '',
    cpf: profile?.cpf || undefined,
    tenantId,
    storeId,
    role: resolvedRole,
    fullName: profile?.full_name || user.user_metadata?.name || user.user_metadata?.full_name || 'Usuário',
    isActive: profile?.is_active ?? true,
    mustChangePassword: profile?.must_change_password ?? (user.app_metadata?.must_change_password || false),
  };
}

/**
 * Resolve e-mail ou CPF para o e-mail de autenticação do Supabase Auth
 */
export async function resolveLoginIdentifier(identifier: string): Promise<string> {
  const trimmed = identifier.trim();
  if (trimmed.includes('@')) {
    return trimmed.toLowerCase();
  }

  const digits = trimmed.replace(/\D/g, '');
  if (digits.length !== 11) {
    throw new Error('Informe um e-mail válido ou um CPF com 11 dígitos.');
  }

  const { data, error } = await supabase.rpc('resolve_login_email_by_cpf', {
    p_cpf: digits,
  });

  if (error) {
    throw new Error('Não foi possível consultar o CPF no momento. Tente novamente.');
  }

  if (!data?.found || !data?.email) {
    throw new Error(data?.error || 'CPF não encontrado. Verifique com o gerente da loja.');
  }

  return String(data.email).trim().toLowerCase();
}

/**
 * Remove resquícios de tokens de autenticação do Supabase no navegador
 * para impedir que sessões antigas reapareçam ao trocar de conta no mesmo PC.
 */
function clearBrowserAuthStorage(): void {
  if (typeof window === 'undefined') return;
  try {
    const clearStore = (storage: Storage) => {
      const keysToRemove: string[] = [];
      for (let i = 0; i < storage.length; i++) {
        const key = storage.key(i);
        if (key && (key.startsWith('sb-') || key.includes('supabase.auth'))) {
          keysToRemove.push(key);
        }
      }
      keysToRemove.forEach((k) => storage.removeItem(k));
    };
    clearStore(window.localStorage);
    clearStore(window.sessionStorage);
  } catch {
    // ignore storage errors in restricted environments
  }
}

/**
 * Autentica usuário com e-mail OU CPF e senha no Supabase Auth.
 * Garante limpeza prévia de qualquer sessão anterior no mesmo navegador.
 */
export async function signInUser(identifier: string, password: string) {
  const resolvedEmail = await resolveLoginIdentifier(identifier);

  // Encerra qualquer sessão anterior localmente antes de autenticar a nova conta
  try {
    await supabase.auth.signOut({ scope: 'local' });
  } catch {
    // ignore
  }
  clearBrowserAuthStorage();

  const { data, error } = await supabase.auth.signInWithPassword({
    email: resolvedEmail,
    password,
  });

  if (error) {
    throw error;
  }

  const context = await getCurrentUserContext();
  if (context && !context.isActive) {
    await signOutUser();
    throw new Error('Sua conta está desativada. Entre em contato com o administrador do sistema.');
  }

  return { user: data.user, session: data.session, context };
}

/**
 * Encerra a sessão ativa do usuário e limpa tokens locais do navegador
 */
export async function signOutUser(): Promise<void> {
  try {
    await supabase.auth.signOut({ scope: 'local' });
  } catch {
    // ignore
  } finally {
    clearBrowserAuthStorage();
  }
}

/**
 * Envia e-mail de recuperação de senha oficial
 */
export async function sendPasswordResetEmail(email: string): Promise<void> {
  const redirectTo = typeof window !== 'undefined'
    ? `${window.location.origin}/painel`
    : undefined;

  const { error } = await supabase.auth.resetPasswordForEmail(email.trim().toLowerCase(), {
    redirectTo,
  });

  if (error) {
    throw error;
  }
}

/**
 * Atualiza a senha pessoal do usuário e remove o flag de primeiro acesso
 */
export async function completePasswordChange(newPassword: string): Promise<void> {
  const { error } = await supabase.auth.updateUser({
    password: newPassword,
  });

  if (error) {
    throw error;
  }

  // Notificar backend para remover must_change_password
  await supabase.rpc('user_complete_password_change');
}

/**
 * Provisiona uma nova loja parceira e a conta inicial do lojista (Admin)
 */
export async function provisionStoreAndUser(params: ProvisionStoreUserParams) {
  const { data, error } = await supabase.rpc('provision_store_and_user_v2', {
    p_name: params.name,
    p_cnpj: params.cnpj || null,
    p_responsible_name: params.responsibleName || null,
    p_city_ibge_code: params.cityIbgeCode || null,
    p_city_name: params.cityName || 'São Paulo',
    p_state_uf: params.stateUf || 'SP',
    p_phone: params.phone || null,
    p_whatsapp: params.whatsapp || null,
    p_email: params.email || null,
    p_plan_tier: params.planTier || 'pro',
    p_contracted_price: params.contractedPrice || null,
    p_billing_due_day: params.billingDueDay || 10,
    p_is_routing_enabled: params.isRoutingEnabled ?? true,
    p_covered_cities: params.coveredCities || [],
    p_owner_email: params.ownerEmail || null,
    p_owner_name: params.ownerName || null,
    p_temp_password: params.tempPassword || 'PlanejaFacil2026!',
    p_must_change_password: params.mustChangePassword ?? true,
    p_has_retention_clause: params.hasRetentionClause ?? false,
    p_retention_months: params.retentionMonths ?? 6,
  });

  if (error) {
    throw error;
  }

  return data;
}

/**
 * Lista usuários cadastrados de uma loja
 */
export async function listStoreUsers(tenantId: string): Promise<StoreUserSummary[]> {
  const { data, error } = await supabase.rpc('admin_list_store_users', {
    p_tenant_id: tenantId,
  });

  if (error) {
    throw error;
  }

  return (data || []).map((u: any) => ({
    id: u.id,
    fullName: u.full_name,
    email: u.email,
    role: u.role,
    isActive: u.is_active,
    mustChangePassword: u.must_change_password,
    createdAt: u.created_at,
    lastSignInAt: u.last_sign_in_at,
  }));
}

/**
 * Cria um usuário adicional para uma loja (qualquer um dos 7 perfis da loja)
 */
export async function createStoreUser(params: {
  tenantId: string;
  email: string;
  fullName: string;
  role?: 'store_owner' | 'store_manager' | 'store_operator' | 'store_after_sales' | 'store_hr' | 'store_projects' | 'store_assembler';
  tempPassword?: string;
  mustChangePassword?: boolean;
  allowExtra?: boolean;
}) {
  const { data, error } = await supabase.rpc('admin_create_store_user', {
    p_tenant_id: params.tenantId,
    p_email: params.email,
    p_full_name: params.fullName,
    p_role: params.role || 'store_operator',
    p_temp_password: params.tempPassword || 'PlanejaFacil2026!',
    p_must_change_password: params.mustChangePassword ?? true,
    p_allow_extra: params.allowExtra ?? true,
  });

  if (error) {
    throw error;
  }

  return data;
}

/**
 * Consulta a lista de usuários da loja e o limite de acessos por plano
 */
export interface AvailableUser {
  id: string;
  fullName: string;
  email: string;
  role: string;
  tenantId: string | null;
  isActive: boolean;
}

/**
 * Lista todos os usuários cadastrados no SaaS para permitir vinculação rápida
 */
export async function fetchAllAvailableUsers(): Promise<AvailableUser[]> {
  const { data, error } = await supabase.rpc('admin_list_all_available_users');
  if (error) {
    throw error;
  }
  return (data || []).map((u: any) => ({
    id: u.id,
    fullName: u.full_name || '',
    email: u.email || '',
    role: u.role || '',
    tenantId: u.tenant_id,
    isActive: u.is_active ?? true,
  }));
}

export async function fetchStoreUsersAndLimit(tenantId: string) {
  const { data, error } = await supabase.rpc('get_store_users_and_limit', {
    p_tenant_id: tenantId,
  });

  if (error) {
    throw error;
  }

  return data;
}

/**
 * Ativa ou desativa o acesso de um usuário
 */
export async function toggleUserStatus(userId: string, isActive: boolean) {
  const { data, error } = await supabase.rpc('admin_toggle_user_status', {
    p_user_id: userId,
    p_is_active: isActive,
  });

  if (error) {
    throw error;
  }

  return data;
}

/**
 * Redefine senha temporária de um usuário
 */
export async function resetUserPassword(userId: string, tempPassword: string) {
  const { data, error } = await supabase.rpc('admin_reset_user_password', {
    p_user_id: userId,
    p_new_temp_password: tempPassword,
  });

  if (error) {
    throw error;
  }

  return data;
}

/**
 * Alternador de sessão para ambiente de desenvolvimento/homologação.
 */
export async function switchDevelopmentStoreSession(storeId: string): Promise<boolean> {
  const tenantUuid = STORE_ID_TO_TENANT_UUID[storeId] || storeId;
  const emailByStore: Record<string, string> = {
    'store-suzano': 'smarthousesuzano@gmail.com',
    'store-mogi': 'dono.mogi@loja.com',
    'b1020000-0000-0000-0000-000000000002': 'smarthousesuzano@gmail.com',
    'b1010000-0000-0000-0000-000000000001': 'dono.mogi@loja.com',
    '202bb2d5-00d4-426b-a72a-aacfe776977a': 'smarthousesuzano@gmail.com',
  };

  let targetEmail = emailByStore[storeId] || emailByStore[tenantUuid];

  // Se não estiver no mapa fixo, busca o e-mail cadastrado da loja no banco
  if (!targetEmail && tenantUuid) {
    try {
      const { data: tenant } = await supabase
        .from('tenants')
        .select('owner_email, email')
        .eq('id', tenantUuid)
        .maybeSingle();

      if (tenant?.owner_email || tenant?.email) {
        targetEmail = tenant.owner_email || tenant.email;
      }
    } catch {
      // ignore
    }
  }

  if (!targetEmail) return false;

  const testPassword = (typeof import.meta !== 'undefined' && import.meta.env?.VITE_TEST_USER_PASSWORD) || 'PlanejaFacil2026!';

  try {
    const { error } = await supabase.auth.signInWithPassword({
      email: targetEmail,
      password: testPassword,
    });
    return !error;
  } catch {
    return false;
  }
}
