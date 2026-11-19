import { useState, type FormEvent } from 'react';
import {
  api,
  money,
  toCents,
  today,
  type Kind,
  type Overview,
  type Entry,
} from './model';
import { Modal } from './ui';

export type EditorMode =
  | { action: 'entry' | 'category' | 'budget'; entry?: never }
  | { action: 'edit' | 'delete'; entry: Entry };

const titles = {
  entry: 'Novo lançamento',
  edit: 'Editar lançamento',
  delete: 'Excluir lançamento?',
  category: 'Nova categoria',
  budget: 'Orçamento do mês',
};
export function Editor({
  mode,
  month,
  data,
  close,
  saved,
}: {
  mode: EditorMode;
  month: string;
  data: Overview;
  close: () => void;
  saved: (month: string, editedKind?: Kind) => void;
}) {
  const { action, entry } = mode;
  const isEntryForm = action === 'entry' || action === 'edit';
  const initialCents =
    action === 'budget' ? data.budgetCents : entry?.amountCents;
  const [kind, setKind] = useState<Kind>(entry?.kind ?? 'expense'),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    const f = new FormData(e.currentTarget);
    let nextMonth = month;
    setError('');
    setBusy(true);
    try {
      if (isEntryForm) {
        const date = String(f.get('date'));
        const fields = {
          kind,
          description: f.get('description'),
          categoryId: f.get('categoryId'),
          date,
          amountCents: toCents(f.get('amount')),
        };
        if (action === 'edit')
          await api('transactions/' + entry.id, 'PUT', fields);
        else await api('transactions', 'POST', fields);
        nextMonth = date.slice(0, 7);
      } else if (action === 'category')
        await api('categories', 'POST', { kind, name: f.get('name') });
      else if (action === 'budget')
        await api('budget', 'PUT', {
          month,
          limitCents: toCents(f.get('amount')),
        });
      else if (action === 'delete')
        await api('transactions/' + entry.id, 'DELETE');
      saved(nextMonth, action === 'edit' ? kind : undefined);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }
  return (
    <Modal
      title={titles[action]}
      close={() => {
        if (!busy) close();
      }}
    >
      <form onSubmit={submit}>
        {(isEntryForm || action === 'category') && (
          <label>
            Tipo
            <select
              value={kind}
              onChange={(e) => setKind(e.target.value as Kind)}
            >
              <option value="expense">Despesa</option>
              <option value="income">Receita</option>
            </select>
          </label>
        )}
        {action === 'category' && (
          <label>
            Nome da categoria
            <input
              name="name"
              maxLength={40}
              required
              placeholder="Ex.: Educação"
            />
          </label>
        )}
        {isEntryForm && (
          <>
            <label>
              Descrição
              <input
                name="description"
                defaultValue={entry?.description}
                maxLength={120}
                required
                placeholder="Ex.: Mercado da semana"
              />
            </label>
            <label>
              Categoria
              <select
                name="categoryId"
                key={kind}
                defaultValue={
                  entry?.kind === kind ? entry.categoryId : undefined
                }
                required
              >
                {entry && entry.kind !== kind && (
                  <option value="">Selecione uma categoria</option>
                )}
                {data.categories
                  .filter((c) => c.kind === kind)
                  .map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
              </select>
            </label>
            <label>
              Data
              <input
                type="date"
                name="date"
                defaultValue={
                  entry?.date ??
                  (today().startsWith(month) ? today() : month + '-01')
                }
                min="1900-01-01"
                max="2199-12-31"
                required
              />
            </label>
          </>
        )}
        {(action === 'budget' || isEntryForm) && (
          <label>
            {action === 'budget'
              ? 'Limite mensal de despesas (R$)'
              : 'Valor (R$)'}
            <input
              inputMode="decimal"
              type="text"
              name="amount"
              placeholder="0,00"
              defaultValue={
                initialCents == null
                  ? ''
                  : (initialCents / 100).toFixed(2).replace('.', ',')
              }
              required
            />
          </label>
        )}
        {action === 'delete' && (
          <p>
            Excluir “{entry.description}”, no valor de{' '}
            {money(entry.amountCents)}?
          </p>
        )}
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <div className="actions">
          <button
            className="secondary"
            type="button"
            disabled={busy}
            onClick={close}
          >
            Cancelar
          </button>
          <button
            className={action === 'delete' ? 'danger' : 'primary'}
            disabled={busy}
          >
            {busy ? 'Salvando…' : action === 'delete' ? 'Excluir' : 'Salvar'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
