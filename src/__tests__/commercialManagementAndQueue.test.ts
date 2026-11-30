import { describe, it, expect } from 'vitest';
import {
  getTimeGreeting,
  calculateSellerCommission,
  calculateGoalProgress,
  calculateBusinessSlaDeadline,
  isRankingVisibleToSeller,
} from '../lib/teamService';
import { buildBirthdayWhatsAppUrl } from '../lib/calendarService';

describe('PLANEJAFÁCIL — Gestão Comercial, Fila da Vez, SLA (09h-17h), Metas e Comissões', () => {
  it('1. Saudação automática por horário (Bom dia / Boa tarde / Boa noite)', () => {
    expect(getTimeGreeting(new Date('2026-11-30T08:30:00'))).toBe('Bom dia');
    expect(getTimeGreeting(new Date('2026-11-30T14:15:00'))).toBe('Boa tarde');
    expect(getTimeGreeting(new Date('2026-11-30T20:00:00'))).toBe('Boa noite');
  });

  it('2. SLA de 1h dentro do horário comercial (09h-17h) expira 60min depois no mesmo dia', () => {
    const start = new Date(2026, 10, 30, 10, 0, 0); // Segunda 10:00
    const deadline = calculateBusinessSlaDeadline(start, 60, 9, 17);
    expect(deadline.getDate()).toBe(30);
    expect(deadline.getHours()).toBe(11);
    expect(deadline.getMinutes()).toBe(0);
  });

  it('3. SLA de 1h às 16:30 pausa às 17:00 e completa os 30min restantes às 09:30 do dia seguinte', () => {
    const start = new Date(2026, 10, 30, 16, 30, 0); // Segunda 16:30
    const deadline = calculateBusinessSlaDeadline(start, 60, 9, 17);
    expect(deadline.getMonth()).toBe(11); // Dezembro
    expect(deadline.getDate()).toBe(1);   // Terça 01/12
    expect(deadline.getHours()).toBe(9);
    expect(deadline.getMinutes()).toBe(30);
  });

  it('4. Lead recebido fora do expediente (22:00) inicia SLA às 09:00 e expira às 10:00', () => {
    const start = new Date(2026, 10, 30, 22, 0, 0); // Segunda 22:00
    const deadline = calculateBusinessSlaDeadline(start, 60, 9, 17);
    expect(deadline.getDate()).toBe(1);
    expect(deadline.getHours()).toBe(10);
    expect(deadline.getMinutes()).toBe(0);
  });

  it('5. Lead no sábado às 16:30 pula o domingo e expira na segunda às 09:30', () => {
    const saturday = new Date(2026, 10, 28, 16, 30, 0); // Sábado 28/11 16:30
    const deadline = calculateBusinessSlaDeadline(saturday, 60, 9, 17);
    expect(deadline.getDay()).toBe(1); // Segunda-feira
    expect(deadline.getDate()).toBe(30);
    expect(deadline.getHours()).toBe(9);
    expect(deadline.getMinutes()).toBe(30);
  });

  it('6. Cálculo de comissão fixa por vendedor preserva precisão contábil', () => {
    expect(calculateSellerCommission(150000, 5)).toBe(7500);
    expect(calculateSellerCommission(200000, 7.5)).toBe(15000);
    expect(calculateSellerCommission(0, 5)).toBe(0);
    expect(calculateSellerCommission(-100, 5)).toBe(0);
  });

  it('7. Progresso de meta mensal calcula percentual e valor restante corretamente', () => {
    expect(calculateGoalProgress(75000, 150000)).toEqual({ pct: 50, remaining: 75000 });
    expect(calculateGoalProgress(180000, 150000)).toEqual({ pct: 100, remaining: 0 });
    expect(calculateGoalProgress(50000, 0)).toEqual({ pct: 0, remaining: 0 });
  });

  it('8. Janela de visibilidade do ranking para vendedores respeita intervalo configurado (ex: dia 12 a 15)', () => {
    const cfg = { rankingVisibleToSellers: true, rankingVisibleDayStart: 12, rankingVisibleDayEnd: 15 };
    expect(isRankingVisibleToSeller(11, cfg)).toBe(false);
    expect(isRankingVisibleToSeller(12, cfg)).toBe(true);
    expect(isRankingVisibleToSeller(15, cfg)).toBe(true);
    expect(isRankingVisibleToSeller(16, cfg)).toBe(false);
    expect(isRankingVisibleToSeller(13, { ...cfg, rankingVisibleToSellers: false })).toBe(false);
  });

  it('9. RPC resolve_login_email_by_cpf responde sem ambiguidade PGRST203 no PostgREST', async () => {
    const { supabase } = await import('../lib/supabase');
    const { data, error } = await supabase.rpc('resolve_login_email_by_cpf', {
      p_cpf: '00000000000',
    });
    expect(error?.code).not.toBe('PGRST203');
    expect(error).toBeNull();
    expect(data).toBeDefined();
    expect(data.found).toBe(false);
  });

  it('10. Gerador de link de aniversário no WhatsApp monta URL válida com nome e loja', () => {
    const url = buildBirthdayWhatsAppUrl('(11) 98888-7777', 'Ana Clara Silva', 'Smart House Suzano');
    expect(url).toContain('https://wa.me/5511988887777?text=');
    expect(decodeURIComponent(url)).toContain('Ana');
    expect(decodeURIComponent(url)).toContain('Smart House Suzano');
  });

  it('11. RPC get_store_calendar_feed responde sem ambiguidade PGRST203 no PostgREST', async () => {
    const { supabase } = await import('../lib/supabase');
    const { error } = await supabase.rpc('get_store_calendar_feed', {
      p_tenant_id: 'a8596096-d97e-4248-a7b8-5f6f9de0cb10',
      p_month: '2026-11',
    });
    expect(error?.code).not.toBe('PGRST203');
    expect(error).toBeNull();
  });
});

