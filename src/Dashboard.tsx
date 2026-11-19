import { useEffect, useState } from 'react';
import {
  api,
  ApiError,
  monthName,
  money,
  today,
  totals,
  type Overview,
  type User,
  type Entry,
} from './model';
import { Brand, Icon } from './ui';
import { Community, type CommunityDestination } from './Community';
import { Charts } from './Charts';
import { Editor, type EditorMode } from './Editor';

const pages = {
  summary: ['Visão geral', 'grid'],
  entries: ['Lançamentos', 'list'],
  categories: ['Categorias', 'tag'],
  budget: ['Meu orçamento', 'budget'],
  forum: ['Fórum', 'conversation'],
  sharedBudgets: ['Orçamentos', 'grid'],
} as const;
type Page = keyof typeof pages;
type Destination = CommunityDestination | { page: Exclude<Page, CommunityDestination['page']> };
function Budget({
  data,
  expense,
  edit,
}: {
  data: Overview;
  expense: number;
  edit: () => void;
}) {
  const limit = data.budgetCents;
  const left = (limit ?? 0) - expense;
  return (
    <section className="panel budget-panel">
      <div className="panel-head">
        <div>
          <h2>Orçamento mensal</h2>
          <p className="muted small">Limite de despesas do período</p>
        </div>
        <button className="textbtn" onClick={edit}>
          {limit ? 'Editar limite' : 'Definir limite'}{' '}
          <Icon name="arrow" size={15} />
        </button>
      </div>
      {limit ? (
        <>
          <div className="budget-nums">
            <strong>{money(expense)}</strong>
            <span>de {money(limit)}</span>
          </div>
          <progress
            aria-label="Orçamento utilizado"
            max={limit}
            value={Math.min(expense, limit)}
            className={left < 0 ? 'over' : ''}
          />
          <div className="budget-foot">
            <span>{Math.round((100 * expense) / limit)}% utilizado</span>
            <b>
              {money(Math.abs(left))}{' '}
              {left < 0 ? 'acima do limite' : 'disponíveis'}
            </b>
          </div>
        </>
      ) : (
        <p className="empty">Defina quanto pretende gastar neste mês.</p>
      )}
    </section>
  );
}
function Entries({
  data,
  items,
  edit,
  remove,
}: {
  data: Overview;
  items: Entry[];
  edit: (entry: Entry) => void;
  remove?: (entry: Entry) => void;
}) {
  if (!items.length)
    return <p className="empty">Nenhum lançamento neste período.</p>;
  return (
    <div className="rows">
      {items.map((t) => {
        const income = t.kind === 'income';
        return (
          <div className="entry-row" key={t.id}>
            <span className={'entry-icon ' + (income ? 'income' : 'expense')}>
              <Icon name={income ? 'down' : 'up'} size={17} />
            </span>
            <div className="entry-desc">
              <strong>{t.description}</strong>
              <small>
                {data.categories.find((c) => c.id === t.categoryId)?.name} ·{' '}
                {t.date.slice(-2)}/{t.date.slice(5, 7)}
              </small>
            </div>
            <b className={income ? 'positive' : ''}>
              {income ? '+' : '−'} {money(t.amountCents)}
            </b>
            <div className="entry-actions">
              <button
                className="textbtn icon-btn"
                aria-label={'Editar ' + t.description}
                onClick={() => edit(t)}
              >
                Editar
              </button>
              {remove && (
                <button
                  className="icon-btn"
                  aria-label={'Excluir ' + t.description}
                  onClick={() => remove(t)}
                >
                  <Icon name="bin" size={16} />
                </button>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function Dashboard({
  user,
  signOut,
}: {
  user: User;
  signOut: () => void;
}) {
  const [navigation, setNavigation] = useState<{ destination: Destination; key: number }>({
    destination: { page: 'summary' }, key: 0,
  });
  const { destination } = navigation;
  const { page } = destination;
  const social = destination.page === 'forum' || destination.page === 'sharedBudgets';
  function navigate(destination: Destination) {
    setNavigation(current => ({ destination, key: current.key + 1 }));
  }
  useEffect(() => {
    const previous = document.title;
    document.title = `${pages[page][0]} · FinanSmart`;
    return () => { document.title = previous; };
  }, [page]);
  const [month, setMonth] = useState(today().slice(0, 7));
  const [version, setVersion] = useState(0),
    [data, setData] = useState<Overview | null>(null),
    [editor, setEditor] = useState<EditorMode | null>(null);
  const [error, setError] = useState(''),
    [filter, setFilter] = useState('all');
  useEffect(() => {
    let active = true;
    setData(null);
    setError('');
    api<Overview>('overview?month=' + month)
      .then((v) => {
        if (active) setData(v);
      })
      .catch((e) => {
        if (active) {
          if (e instanceof ApiError && e.status === 401) signOut();
          else setError(e.message);
        }
      });
    return () => {
      active = false;
    };
  }, [month, version, signOut]);
  const { income, expense, net } = totals(data?.transactions ?? []);
  const editEntry = (entry: Entry) => setEditor({ action: 'edit', entry });
  async function logout() {
    try {
      await api('logout', 'POST');
      signOut();
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) signOut();
      else setError((e as Error).message);
    }
  }
  return (
    <div className="shell">
      <aside>
        <Brand />
        <nav aria-label="Menu principal">
          {(Object.keys(pages) as Page[]).map((key) => (
            <button
              key={key}
              aria-current={page === key ? 'page' : undefined}
              onClick={() => navigate({ page: key })}
            >
              <Icon name={pages[key][1]} />
              {pages[key][0]}
            </button>
          ))}
        </nav>
        <div className="profile">
          <div className="avatar">{user.name.charAt(0).toUpperCase()}</div>
          <div>
            <strong>{user.name}</strong>
            <small>{user.isDemo ? 'Demonstração' : 'Conta pessoal'}</small>
          </div>
          <button
            onClick={logout}
            className="icon-btn"
            aria-label="Sair da conta"
            title="Sair"
          >
            <Icon name="out" />
          </button>
        </div>
      </aside>
      <main className="workspace">
        <div className="top-strip">
          <span>
            Finanças pessoais <span className="sep">/</span> {pages[page][0]}
          </span>
          {user.isDemo && (
            <span className="demo-tag">
              <i /> Dados fictícios
            </span>
          )}
        </div>
        <header className="page-head">
          <div>
            {!social && <p className="period">{monthName(month)}</p>}
            <h1>{pages[page][0]}</h1>
          </div>
          {!social && <div className="head-controls">
            <label className="month-control">
              <span className="sr">Mês de referência</span>
              <input
                type="month"
                value={month}
                min="1900-01"
                max="2199-12"
                onChange={(e) => {
                  if (e.target.validity.valid && e.target.value)
                    setMonth(e.target.value);
                }}
              />
            </label>
            <button
              className="primary"
              disabled={!data}
              onClick={() =>
                setEditor({
                  action:
                    page === 'categories'
                      ? 'category'
                      : page === 'budget'
                        ? 'budget'
                        : 'entry',
                })
              }
            >
              <Icon name="plus" size={17} />
              {page === 'categories'
                ? 'Nova categoria'
                : page === 'budget'
                  ? 'Definir limite'
                  : 'Novo lançamento'}
            </button>
          </div>}
        </header>
        {social && <Community key={navigation.key} user={user} destination={destination} navigate={navigate} />}
        {!social && error && (
          <div role="alert" className="error">
            {error}{' '}
            <button
              className="textbtn"
              onClick={() => setVersion((v) => v + 1)}
            >
              Tentar novamente
            </button>
          </div>
        )}
        {!social && !data && !error && <p role="status">Carregando período…</p>}
        {!social && data && (
          <>
            {page === 'summary' && (
              <>
                <div className="metrics">
                  {(
                    [
                      {
                        label: 'Saldo do mês',
                        value: net,
                        icon: 'balance',
                        style: 'net',
                      },
                      {
                        label: 'Receitas',
                        value: income,
                        icon: 'down',
                        style: 'in',
                      },
                      {
                        label: 'Despesas',
                        value: expense,
                        icon: 'up',
                        style: 'ex',
                      },
                    ] as const
                  ).map((s) => (
                    <section className={'metric ' + s.style} key={s.label}>
                      <div>
                        <span>{s.label}</span>
                        <Icon name={s.icon} />
                      </div>
                      <strong>{money(s.value)}</strong>
                    </section>
                  ))}
                </div>
                <Charts data={data} month={month} />
                <Budget
                  data={data}
                  expense={expense}
                  edit={() => setEditor({ action: 'budget' })}
                />
                <section className="panel">
                  <div className="panel-head">
                    <h2>Últimos lançamentos</h2>
                    <button
                      className="textbtn"
                      onClick={() => navigate({ page: 'entries' })}
                    >
                      Ver todos <Icon name="arrow" size={15} />
                    </button>
                  </div>
                  <Entries
                    data={data}
                    items={data.transactions.slice(0, 4)}
                    edit={editEntry}
                  />
                </section>
              </>
            )}
            {page === 'entries' && (
              <section className="panel">
                <div className="panel-head">
                  <h2>Movimentações do mês</h2>
                  <select
                    aria-label="Filtrar por tipo"
                    value={filter}
                    onChange={(e) => setFilter(e.target.value)}
                  >
                    <option value="all">Todos os tipos</option>
                    <option value="income">Receitas</option>
                    <option value="expense">Despesas</option>
                  </select>
                </div>
                <Entries
                  data={data}
                  items={data.transactions.filter(
                    (t) => filter === 'all' || t.kind === filter
                  )}
                  edit={editEntry}
                  remove={(entry) => setEditor({ action: 'delete', entry })}
                />
              </section>
            )}
            {page === 'categories' && (
              <div className="chart-grid">
                {(['expense', 'income'] as const).map((kind) => (
                  <section className="panel" key={kind}>
                    <h2>
                      {kind === 'expense'
                        ? 'Categorias de despesas'
                        : 'Categorias de receitas'}
                    </h2>
                    <ul className="categories">
                      {data.categories
                        .filter((c) => c.kind === kind)
                        .map((c) => (
                          <li key={c.id}>
                            <Icon name="tag" size={16} />
                            {c.name}
                          </li>
                        ))}
                    </ul>
                  </section>
                ))}
              </div>
            )}
            {page === 'budget' && (
              <Budget
                data={data}
                expense={expense}
                edit={() => setEditor({ action: 'budget' })}
              />
            )}
            {editor !== null && (
              <Editor
                mode={editor}
                month={month}
                data={data}
                close={() => setEditor(null)}
                saved={(next, editedKind) => {
                  setEditor(null);
                  setMonth(next);
                  if (page === 'entries' && editedKind && filter !== 'all')
                    setFilter(editedKind);
                  setVersion((v) => v + 1);
                }}
              />
            )}
          </>
        )}
      </main>
    </div>
  );
}
