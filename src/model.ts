export type Kind = 'income' | 'expense';
export type User = { id: string; name: string; isDemo: boolean };
export type Category = { id: string; name: string; kind: Kind };
export type Entry = {
  id: string;
  kind: Kind;
  description: string;
  categoryId: string;
  amountCents: number;
  date: string;
};
export type Overview = {
  categories: Category[];
  transactions: Entry[];
  budgetCents: number | null;
};
export const money = (cents: number) =>
  (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
export const today = () => {
  const now = new Date();
  return [
    now.getFullYear(),
    String(now.getMonth() + 1).padStart(2, '0'),
    String(now.getDate()).padStart(2, '0'),
  ].join('-');
};
export const monthName = (month: string) =>
  new Date(month + '-15T12:00:00').toLocaleDateString('pt-BR', {
    month: 'long',
    year: 'numeric',
  });
export function toCents(value: FormDataEntryValue | null) {
  const raw = String(value ?? '')
    .trim()
    .replace(',', '.');
  if (!/^\d{1,8}(\.\d{1,2})?$/.test(raw))
    throw Error('Informe um valor positivo com até duas casas decimais.');
  const [integer, fraction = ''] = raw.split('.');
  const result = Number(integer) * 100 + Number(fraction.padEnd(2, '0'));
  if (result < 1 || result > 2147483647)
    throw Error('Informe um valor entre R$ 0,01 e R$ 21.474.836,47.');
  return result;
}
export class ApiError extends Error {
  constructor(
    message: string,
    public status: number
  ) {
    super(message);
  }
}
export async function api<T>(
  path: string,
  method = 'GET',
  body?: object
): Promise<T> {
  const response = await fetch('/api/' + path, {
    method,
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', 'X-FinanSmart': '1' },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!response.ok)
    throw new ApiError(
      (await response.json().catch(() => ({}))).error ||
        'Não foi possível concluir a solicitação.',
      response.status
    );
  return response.status === 204 ? (undefined as T) : response.json();
}
export function totals(entries: Entry[]) {
  let income = 0,
    expense = 0;
  for (const entry of entries) {
    if (entry.kind === 'income') income += entry.amountCents;
    else expense += entry.amountCents;
  }
  return { income, expense, net: income - expense };
}
