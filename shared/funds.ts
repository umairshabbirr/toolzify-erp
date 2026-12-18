// How a split into funds is worked out (used by the server and the Split dialog, so both agree).
// 1. Fixed funds (e.g. Committee Rs 6,000) are topped up to their target, in fund order, as far as the money goes.
// 2. What is left is split by percentage across the percentage funds; the rounding remainder goes to the biggest one.
// If there are no percentage funds, anything left after the fixed funds stays "not in a fund".
export type PlanFund = { id: number; percent_bp: number; fixed_amount?: number | null; balance?: number };

export function splitPlan(amount: number, funds: PlanFund[]): { fund_id: number; amount: number }[] {
  if (!(amount > 0)) return [];
  let left = amount;
  const out = new Map<number, number>();
  for (const f of funds) {
    if (!f.fixed_amount) continue;
    const need = Math.max(0, f.fixed_amount - Math.max(0, f.balance ?? 0));
    const give = Math.min(need, left);
    if (give > 0) out.set(f.id, give);
    left -= give;
  }
  const pct = funds.filter((f) => !f.fixed_amount && f.percent_bp > 0);
  const totalBp = pct.reduce((t, f) => t + f.percent_bp, 0);
  if (left > 0 && totalBp > 0) {
    let given = 0;
    for (const f of pct) {
      const a = Math.floor((left * f.percent_bp) / totalBp);
      out.set(f.id, (out.get(f.id) ?? 0) + a);
      given += a;
    }
    const big = pct.reduce((m, f) => (f.percent_bp > m.percent_bp ? f : m), pct[0]);
    out.set(big.id, (out.get(big.id) ?? 0) + (left - given));
  }
  return funds.map((f) => ({ fund_id: f.id, amount: out.get(f.id) ?? 0 })).filter((p) => p.amount !== 0);
}
