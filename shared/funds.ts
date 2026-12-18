// How a split into funds is worked out (used by the server and the Split dialog, so both agree).
// In order, as far as the money goes:
// 1. Per-sale reserves that have built up (e.g. Rs 200 a sale for Semester Fee) go into their fund.
// 2. Fixed funds (e.g. Committee Rs 6,000) are topped up to their target, top fund first.
// 3. Target-share funds (e.g. Semester Fee: 60% until Rs 26,000) take their share of what is left, never past the target.
// 4. The rest is split by percentage; the rounding remainder goes to the biggest percentage fund.
// If there are no percentage funds, anything left stays "not in a fund".
export type PlanFund = {
  id: number;
  percent_bp: number;
  fixed_amount?: number | null;
  fill_share_bp?: number | null;
  balance?: number;
  reserve_due?: number;
};
export type PlanItem = { fund_id: number; amount: number; reserve?: boolean };

/**
 * Percentage funds are valid when they add up to 100%, or to what is left after the
 * target funds' shares (e.g. Semester Fee 60% + percentage funds 40%). splitPlan uses them
 * as ratios of what is left, so once a target fund is full they grow to fill 100%.
 */
export function percentTotalOk(pctTotalBp: number, targetShareBps: number[]) {
  const shares = targetShareBps.reduce((t, b) => t + b, 0);
  return pctTotalBp === 10000 || (shares > 0 && shares < 10000 && pctTotalBp === 10000 - shares);
}

export function fundMode(f: PlanFund): 'pct' | 'fixed' | 'target' {
  return f.fixed_amount ? (f.fill_share_bp ? 'target' : 'fixed') : 'pct';
}

export function splitPlan(amount: number, funds: PlanFund[]): PlanItem[] {
  if (!(amount > 0)) return [];
  let left = amount;
  const reserve = new Map<number, number>();
  const regular = new Map<number, number>();
  const bal = new Map(funds.map((f) => [f.id, Math.max(0, f.balance ?? 0)]));
  const add = (m: Map<number, number>, id: number, a: number) => {
    if (a <= 0) return;
    m.set(id, (m.get(id) ?? 0) + a);
    bal.set(id, (bal.get(id) ?? 0) + a);
    left -= a;
  };
  for (const f of funds) if (f.reserve_due && f.reserve_due > 0) add(reserve, f.id, Math.min(f.reserve_due, left));
  for (const f of funds) if (fundMode(f) === 'fixed') add(regular, f.id, Math.min(Math.max(0, f.fixed_amount! - bal.get(f.id)!), left));
  const pool = left;
  for (const f of funds) {
    if (fundMode(f) !== 'target') continue;
    const need = Math.max(0, f.fixed_amount! - bal.get(f.id)!);
    add(regular, f.id, Math.min(need, Math.floor((pool * f.fill_share_bp!) / 10000), left));
  }
  const pct = funds.filter((f) => fundMode(f) === 'pct' && f.percent_bp > 0);
  const totalBp = pct.reduce((t, f) => t + f.percent_bp, 0);
  if (left > 0 && totalBp > 0) {
    const rest = left;
    let given = 0;
    for (const f of pct) {
      const a = Math.floor((rest * f.percent_bp) / totalBp);
      regular.set(f.id, (regular.get(f.id) ?? 0) + a);
      given += a;
    }
    const big = pct.reduce((m, f) => (f.percent_bp > m.percent_bp ? f : m), pct[0]);
    regular.set(big.id, (regular.get(big.id) ?? 0) + (rest - given));
    left = 0;
  }
  const out: PlanItem[] = [];
  for (const f of funds) {
    if (reserve.get(f.id)) out.push({ fund_id: f.id, amount: reserve.get(f.id)!, reserve: true });
    if (regular.get(f.id)) out.push({ fund_id: f.id, amount: regular.get(f.id)! });
  }
  return out;
}
