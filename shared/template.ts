// WhatsApp message templates, shared by the app and the tests.
const TEMPLATE_ALIASES: Record<string, string> = { productname: 'product', accountemail: 'email', email: 'email', expirydate: 'expiry', customername: 'name', price: 'price', days: 'days' };

/**
 * Fills a message template. Takes {product} style and {{Product Name}} style placeholders.
 * A line whose placeholder has no value (e.g. no account email) is left out, instead of sending an empty field.
 */
export function fillTemplate(tpl: string, vars: Record<string, string>): string {
  const key = (raw: string) => {
    const k = raw.replace(/\s+/g, '').toLowerCase();
    return TEMPLATE_ALIASES[k] ?? raw.trim();
  };
  const lines = tpl.split('\n');
  const out: string[] = [];
  for (const line of lines) {
    let empty = false;
    const filled = line.replace(/\{\{\s*([^{}]+?)\s*\}\}|\{(\w+)\}/g, (m, a, b) => {
      const k = key(a ?? b);
      if (!(k in vars)) return m;
      if (!vars[k]) empty = true;
      return vars[k];
    });
    if (empty) {
      if (out.length && out[out.length - 1].trim() === '') out.pop(); // drop the blank line before it too
      continue;
    }
    out.push(filled);
  }
  return out.join('\n');
}
