import { useEffect, useRef, useState } from 'react';
import { api, money, today, toCents, type Overview, type User } from './model';
const themes = ['Organização financeira', 'Economia no dia a dia', 'Dívidas', 'Metas', 'Dúvidas de iniciantes'];
const contexts = ['Estudante', 'Mora sozinho', 'Divide despesas', 'Tem dependentes'];
type Snapshot = { month: string; mode: 'percent' | 'money'; status: string; selectedOnly: boolean; categories: { name: string; planned: number; actual: number }[] };
type Content = { id: string; authorId: string; displayName: string; kind: string; title: string; body: string; theme: string; contexts: string[]; createdAt: string; snapshot: Snapshot | null; replyCount: number; helpfulCount: number; helpful: boolean; saved: boolean; hadBudget: boolean; linkedBudget: string | null };
type Preview = { id: string; title: string; body: string; contexts: string[]; snapshot: Snapshot };
type List = { items: Content[]; hasMore: boolean };
type Report = { id: string; contentId: string; reason: string; title: string; body: string; kind: string; hidden: boolean };
const date = (value: string) => new Date(value).toLocaleString('pt-BR');
function Numbers({ snapshot: s, compact = false }: { snapshot: Snapshot; compact?: boolean }) {
  const fmt = (v: number) => s.mode === 'percent' ? v.toLocaleString('pt-BR') + '%' : money(v);
  const max = Math.max(1, ...s.categories.flatMap(c => [c.planned, c.actual]));
  return <div className="community-numbers">
    <p><b>{s.month}</b> · {s.status === 'ongoing' ? 'Mês em andamento na publicação' : 'Mês encerrado'}{s.selectedOnly && ' · Categorias selecionadas'}</p>
    <p className="muted">{s.mode === 'percent' ? 'Planejado e realizado representam percentuais da mesma receita total registrada no mês. Categorias omitidas não redistribuem os percentuais; eles podem superar 100%.' : 'Valores em reais.'}</p>
    <div aria-hidden="true" className="community-bars">{s.categories.map(c => <div key={c.name}><span>{c.name}</span><div className="bar planned" style={{ width: `${c.planned / max * 100}%` }} /><div className="bar actual" style={{ width: `${c.actual / max * 100}%` }} /></div>)}</div>
    <p className="muted">Verde claro: planejado · Verde escuro: realizado</p>
    <div className="community-table"><table><caption>{compact ? 'Resumo por categoria' : 'Comparação por categoria — planejamento informado pelo autor para esta publicação'}</caption><thead><tr><th scope="col">Categoria</th><th scope="col">Planejado</th><th scope="col">Realizado</th></tr></thead><tbody>{s.categories.map(c => <tr key={c.name}><th scope="row">{c.name}</th><td>{fmt(c.planned)}</td><td>{fmt(c.actual)}</td></tr>)}</tbody></table></div>
  </div>;
}
function ContextFields({ values = [] }: { values?: string[] }) {
  return <fieldset><legend>Contextos opcionais</legend>{contexts.map(c => <label className="check" key={c}><input type="checkbox" name="context" value={c} defaultChecked={values.includes(c)} />{c}</label>)}</fieldset>;
}
export type CommunityDestination =
  | { page: 'forum'; linkedBudget?: string }
  | { page: 'sharedBudgets'; budgetId?: string };

export function Community({ user, destination, navigate }: {
  user: User;
  destination: CommunityDestination;
  navigate: (destination: CommunityDestination) => void;
}) {
  const kind = destination.page === 'forum' ? 'topic' : 'budget';
  const draftBudget = destination.page === 'forum' ? destination.linkedBudget : undefined;
  const [detailId, setDetailId] = useState(destination.page === 'sharedBudgets' ? destination.budgetId : undefined);
  const [profile, setProfile] = useState({ displayName: '', moderator: false });
  const [items, setItems] = useState<Content[]>([]), [detail, setDetail] = useState<Content | null>(null), [replies, setReplies] = useState<Content[]>([]);
  const [page, setPage] = useState(1), [replyPage, setReplyPage] = useState(1), [more, setMore] = useState(false), [replyMore, setReplyMore] = useState(false);
  const [q, setQ] = useState(''), [filter, setFilter] = useState(''), [status, setStatus] = useState(''), [saved, setSaved] = useState(false);
  const [version, setVersion] = useState(0), [loading, setLoading] = useState(true), [error, setError] = useState(''), [success, setSuccess] = useState('');
  const [busy, setBusy] = useState(false), lock = useRef(false);
  const [form, setForm] = useState<'topic' | 'budget' | null>(draftBudget ? 'topic' : null), [editing, setEditing] = useState<Content | null>(null), [linked, setLinked] = useState(draftBudget);
  const [month, setMonth] = useState(today().slice(0, 7)), [overview, setOverview] = useState<Overview | null>(null), [preview, setPreview] = useState<Preview | null>(null);
  const [blocks, setBlocks] = useState<{ id: string; displayName: string }[] | null>(null), [blockPage, setBlockPage] = useState(1);
  const [reports, setReports] = useState<Report[] | null>(null), [reportPage, setReportPage] = useState(1);
  const [reportTarget, setReportTarget] = useState<Content | null>(null);
  const base = 'community/';
  const refresh = () => setVersion(v => v + 1);
  async function action(fn: () => Promise<void>, message = 'Alteração salva.') {
    if (lock.current) return;
    lock.current = true; setBusy(true); setError(''); setSuccess('');
    try { await fn(); setSuccess(message); refresh(); } catch (e) { setError((e as Error).message); }
    finally { lock.current = false; setBusy(false); }
  }
  useEffect(() => { if (!user.isDemo) api<typeof profile>(base + 'profile').then(setProfile).catch(e => setError(e.message)); }, [user.isDemo]);
  useEffect(() => {
    if (user.isDemo) return;
    let active = true; setLoading(true); setError('');
    const query = new URLSearchParams({ kind, page: String(page), q, saved: String(saved) });
    if (filter) query.set(kind === 'topic' ? 'theme' : 'context', filter);
    if (status && kind === 'budget') query.set('status', status);
    api<List>(base + 'content?' + query).then(v => { if (active) { setItems(v.items); setMore(v.hasMore); } }).catch(e => { if (active) setError(e.message); }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [kind, page, q, filter, status, saved, version, user.isDemo]);
  useEffect(() => {
    if (!detailId || user.isDemo) return;
    let active = true;
    api<Content>(base + 'content/' + detailId).then(v => { if (active) setDetail(v); }).catch(e => { if (active) { closeDetail(); setError(e.message); } });
    if (kind === 'topic') api<List>(base + `content?kind=reply&parent=${detailId}&page=${replyPage}`).then(v => { if (active) { setReplies(v.items); setReplyMore(v.hasMore); } }).catch(e => { if (active) setError(e.message); });
    return () => { active = false; };
  }, [detailId, kind, replyPage, version, user.isDemo]);
  useEffect(() => {
    if (form !== 'budget' || editing) return;
    let active = true; setOverview(null); setPreview(null);
    api<Overview>('overview?month=' + month).then(v => { if (active) setOverview(v); }).catch(e => { if (active) setError(e.message); });
    return () => { active = false; };
  }, [month, form, editing]);
  if (user.isDemo) return <section className="panel"><p>Entre com uma conta pessoal para {kind === 'topic' ? 'participar do fórum' : 'acessar os orçamentos compartilhados'}.</p></section>;
  function closeDetail() { setDetailId(undefined); setDetail(null); }
  const open = (c: Content) => { setDetailId(c.id); setDetail(c); setReplies([]); setReplyPage(1); setForm(null); setEditing(null); setPreview(null); };
  const start = () => { setForm(kind); setEditing(null); setLinked(undefined); setPreview(null); closeDetail(); };
  const edit = (c: Content) => { setEditing(c); setForm(c.kind === 'budget' ? 'budget' : 'topic'); setPreview(null); };
  const controls = (c: Content) => <div className="community-actions">
    {c.kind !== 'reply' && <button disabled={busy} onClick={() => action(async () => { await api(base + `content/${c.id}/save`, c.saved ? 'DELETE' : 'PUT', {}); })}>{c.saved ? 'Remover dos salvos' : c.kind === 'budget' ? 'Salvar como referência' : 'Favoritar tópico'}</button>}
    {c.kind === 'reply' && <button disabled={busy} aria-pressed={c.helpful} onClick={() => action(async () => { await api(base + `content/${c.id}/helpful`, c.helpful ? 'DELETE' : 'PUT', {}); })}>{c.helpful ? 'Desmarcar útil' : 'Marcar como útil'} ({c.helpfulCount})</button>}
    {c.authorId === user.id ? <><button disabled={busy} onClick={() => edit(c)}>Editar</button><button disabled={busy} onClick={() => { if (confirm('Excluir este conteúdo? Ele ficará indisponível, inclusive nos favoritos e no acesso direto.')) action(async () => { await api(base + 'content/' + c.id, 'DELETE', {}); if (detail?.id === c.id) closeDetail(); }, 'Conteúdo excluído.'); }}>Excluir</button></> : <button disabled={busy} onClick={() => { if (confirm('Bloquear este usuário? O conteúdo será ocultado e novas interações entre vocês serão impedidas.')) action(async () => { await api(base + 'blocks/' + c.authorId, 'PUT', {}); closeDetail(); }, 'Usuário bloqueado.'); }}>Bloquear usuário</button>}
    <button disabled={busy} onClick={() => setReportTarget(c)}>Denunciar</button>
  </div>;
  const byline = (c: Content) => <p className="muted">{c.displayName} · <time dateTime={c.createdAt}>{date(c.createdAt)}</time>{c.kind === 'topic' && ` · ${c.replyCount} respostas`}</p>;
  const pager = (n: number, hasMore: boolean, change: (v: number) => void) => <div className="community-actions"><button disabled={n === 1 || busy} onClick={() => change(n - 1)}>Anterior</button><span>Página {n}</span><button disabled={!hasMore || busy} onClick={() => change(n + 1)}>Próxima</button></div>;
  return <section className="community">
    <p className="community-notice">Aprenda com conversas e experiências compartilhadas voluntariamente. Este conteúdo não é verificado como orientação profissional; nenhum orçamento é um modelo universal. Visível somente a usuários autenticados.</p>
    <details className="panel"><summary>Meu perfil social e privacidade</summary><form onSubmit={e => { e.preventDefault(); const d = new FormData(e.currentTarget); action(async () => { const displayName = String(d.get('displayName')); await api(base + 'profile', 'PUT', { displayName }); setProfile(p => ({ ...p, displayName })); }); }}><label>Nome de exibição social<input name="displayName" required maxLength={60} defaultValue={profile.displayName} key={profile.displayName} /></label><p>Separado do nome cadastral. Não inclua e-mail ou dados privados.</p><button className="primary" disabled={busy}>Salvar nome</button></form><button onClick={() => action(async () => { setBlockPage(1); setBlocks(await api(base + 'blocks')); })} disabled={busy}>Gerenciar bloqueios</button></details>
    {profile.moderator && <div className="community-actions"><button disabled={busy} onClick={() => action(async () => { setReportPage(1); setReports(await api(base + 'reports')); })}>Moderação</button></div>}
    {error && <p className="error" role="alert">{error} <button onClick={refresh}>Tentar novamente</button></p>}{success && <p role="status">{success}</p>}
    {blocks && <section className="panel"><h2>Usuários bloqueados</h2>{!blocks.length && <p>Nenhum bloqueio nesta página.</p>}{blocks.map(b => <p key={b.id}>{b.displayName} <button disabled={busy} onClick={() => action(async () => { await api(base + 'blocks/' + b.id, 'DELETE', {}); setBlocks(await api(base + `blocks?page=${blockPage}`)); }, 'Usuário desbloqueado.')}>Desbloquear</button></p>)}{pager(blockPage, blocks.length === 12, n => action(async () => { setBlocks(await api(base + `blocks?page=${n}`)); setBlockPage(n); }))}<button onClick={() => setBlocks(null)}>Fechar bloqueios</button></section>}
    {reports && <section className="panel"><h2>Denúncias</h2>{!reports.length && <p>Nenhuma denúncia nesta página.</p>}{reports.map(r => <article key={r.id}><h3>{r.title || r.kind}</h3><p className="community-text">{r.body}</p><p>Motivo: {r.reason}</p><button disabled={busy || r.hidden} onClick={() => action(async () => { await api(base + 'moderation/' + r.contentId, 'PUT', {}); setReports(await api(base + `reports?page=${reportPage}`)); }, 'Conteúdo ocultado.')}>{r.hidden ? 'Oculto' : 'Ocultar conteúdo'}</button></article>)}{pager(reportPage, reports.length === 12, n => action(async () => { setReports(await api(base + `reports?page=${n}`)); setReportPage(n); }))}<button onClick={() => setReports(null)}>Fechar moderação</button></section>}
    {reportTarget && <form className="panel" onSubmit={e => { e.preventDefault(); const reason = String(new FormData(e.currentTarget).get('reason')); action(async () => { await api(base + `content/${reportTarget.id}/reports`, 'POST', { reason }); setReportTarget(null); }, 'Denúncia enviada à moderação.'); }}><h2>Denunciar conteúdo</h2><label>Motivo<textarea name="reason" required maxLength={1000} autoFocus /></label><button className="primary" disabled={busy}>Enviar denúncia</button><button type="button" onClick={() => setReportTarget(null)}>Cancelar</button></form>}
    {form && <section className="panel"><h2>{editing ? 'Editar conteúdo' : form === 'topic' ? 'Nova conversa' : 'Compartilhar orçamento'}</h2>
      <form key={editing?.id ?? form} onSubmit={e => { e.preventDefault(); const d = new FormData(e.currentTarget); action(async () => {
        const meta = { title: String(d.get('title') ?? ''), body: String(d.get('body') ?? ''), contexts: d.getAll('context'), theme: d.get('theme') };
        if (editing) { await api(base + 'content/' + editing.id, 'PUT', meta); setEditing(null); setForm(null); return; }
        if (form === 'topic') { const result = await api<{ id: string }>(base + 'topics', 'POST', { ...meta, linkedBudget: linked }); open(await api(base + 'content/' + result.id)); return; }
        const categories = d.getAll('category').map(v => ({ id: String(v), plannedCents: String(d.get('plan-' + v)).trim().match(/^0([.,]00?)?$/) ? 0 : toCents(d.get('plan-' + v)) }));
        setPreview(await api(base + 'previews', 'POST', { ...meta, month, mode: d.get('mode'), categories }));
      }, form === 'budget' && !editing ? 'Prévia calculada. Confira antes de confirmar.' : 'Conteúdo salvo.'); }}>
        <fieldset disabled={busy || !!preview}>
        {editing?.kind !== 'reply' && <label>Título<input name="title" required maxLength={120} defaultValue={editing?.title ?? (linked ? 'Pergunta sobre um orçamento compartilhado' : '')} autoFocus /></label>}
        <label>{form === 'budget' ? 'Descrição da organização (opcional)' : 'Texto'}<textarea name="body" required={form === 'topic'} maxLength={5000} defaultValue={editing?.body} /></label>
        {form === 'topic' && editing?.kind !== 'reply' && <label>Tema<select name="theme" defaultValue={editing?.theme ?? themes[0]}>{themes.map(t => <option key={t}>{t}</option>)}</select></label>}
        {linked && !editing && <p>Rascunho vinculado ao orçamento. Será publicado somente ao enviar este formulário.</p>}
        {form === 'budget' && <><ContextFields values={editing?.contexts} />{editing ? <p>A tabela financeira permanece fixa. Para novos números, crie outra publicação.</p> : <>
          <label>Mês de referência<input type="month" required min="1900-01" max={today().slice(0, 7)} value={month} onChange={e => setMonth(e.target.value)} /></label>
          <label>Exibição<select name="mode" defaultValue="percent"><option value="percent">Percentuais da receita mensal</option><option value="money">Valores em reais</option></select></label>
          <p>Percentuais usam a receita total registrada no mês como base para planejado e realizado. Receita zero ou negativa impede esse modo; escolha outro mês ou valores.</p>
          <p>Seu limite mensal pessoal não será alterado. Informe abaixo o planejamento por categoria apenas para esta publicação. O realizado será calculado dos seus registros.</p>
          {!overview ? <p role="status">Carregando categorias…</p> : <fieldset><legend>Categorias que desejo compartilhar</legend>{overview.categories.filter(c => c.kind === 'expense').map(c => <div className="community-category" key={c.id}><label className="check"><input type="checkbox" name="category" value={c.id} />{c.name}</label><label>Planejado em R$ — {c.name}<input name={'plan-' + c.id} inputMode="decimal" defaultValue="0" /></label></div>)}</fieldset>}
        </>}</>}
        <button className="primary" disabled={busy || (form === 'budget' && !editing && !overview)}>{editing ? 'Salvar edição' : form === 'topic' ? 'Publicar tópico' : 'Conferir prévia exata'}</button>
        </fieldset><button type="button" disabled={busy} onClick={() => { setForm(null); setEditing(null); setPreview(null); }}>Cancelar</button>
      </form>
      {preview && <div className="community-preview"><h3>Prévia exata: {preview.title}</h3><p className="community-text">{preview.body}</p><p>{preview.contexts.join(' · ')}</p><Numbers snapshot={preview.snapshot} /><p>Esta cópia ficará visível aos demais usuários autenticados. Alterações financeiras posteriores não a modificarão. Confira também se título, descrição e nomes das categorias contêm informações que deseja divulgar. A prévia expira em 30 minutos.</p><button disabled={busy} onClick={() => setPreview(null)}>Voltar e ajustar</button><button className="primary" disabled={busy} onClick={() => action(async () => { const result = await api<{ id: string }>(base + 'budgets', 'POST', { previewId: preview.id, confirm: true }); open(await api(base + 'content/' + result.id)); }, 'Orçamento publicado.')}>Confirmar publicação</button></div>}
    </section>}
    {!form && detail && <section className="panel"><button onClick={closeDetail}>Voltar à lista</button><h2>{detail.title}</h2>{byline(detail)}<p>{detail.theme || detail.contexts.join(' · ')}</p><p className="community-text">{detail.body}</p>{detail.hadBudget && (detail.linkedBudget ? <button disabled={busy} onClick={() => navigate({ page: 'sharedBudgets', budgetId: detail.linkedBudget ?? undefined })}>Ver orçamento vinculado</button> : <p>Orçamento removido ou indisponível.</p>)}{detail.snapshot && <><Numbers snapshot={detail.snapshot} /><p>Cópia estática da prévia confirmada. O planejamento foi informado pelo autor para esta publicação.</p><button className="primary" onClick={() => navigate({ page: 'forum', linkedBudget: detail.id })}>Perguntar no fórum</button></>}{controls(detail)}
      {detail.kind === 'topic' && <><h3>Respostas</h3>{!replies.length && <p>Nenhuma resposta nesta página.</p>}{replies.map(r => <article className="community-reply" key={r.id}>{byline(r)}<p className="community-text">{r.body}</p>{controls(r)}</article>)}{pager(replyPage, replyMore, setReplyPage)}<form onSubmit={e => { e.preventDefault(); const el = e.currentTarget; const body = String(new FormData(el).get('body')); action(async () => { await api(base + `content/${detail.id}/replies`, 'POST', { body }); el.reset(); }, 'Resposta publicada.'); }}><label>Sua resposta<textarea name="body" required maxLength={5000} /></label><button className="primary" disabled={busy}>Responder</button></form></>}
    </section>}
    {!form && detailId && !detail && <p role="status">Carregando publicação…</p>}
    {!form && !detailId && <><div className="community-actions"><h2>{kind === 'topic' ? 'Conversas e perguntas' : 'Orçamentos da comunidade'}</h2><button className="primary" onClick={start}>{kind === 'topic' ? 'Criar tópico' : 'Compartilhar orçamento'}</button></div><div className="community-filters"><label>Buscar por título<input type="search" maxLength={120} value={q} onChange={e => { setQ(e.target.value); setPage(1); }} /></label><label>{kind === 'topic' ? 'Tema' : 'Contexto'}<select value={filter} onChange={e => { setFilter(e.target.value); setPage(1); }}><option value="">Todos</option>{(kind === 'topic' ? themes : contexts).map(t => <option key={t}>{t}</option>)}</select></label>{kind === 'budget' && <label>Situação na publicação<select value={status} onChange={e => { setStatus(e.target.value); setPage(1); }}><option value="">Todas</option><option value="ongoing">Mês em andamento</option><option value="closed">Mês encerrado</option></select></label>}<label className="check"><input type="checkbox" checked={saved} onChange={e => { setSaved(e.target.checked); setPage(1); }} />Somente salvos</label></div>
      {loading ? <p role="status">Carregando comunidade…</p> : !items.length ? <p className="empty">Nenhuma publicação encontrada. Compartilhe uma pergunta ou experiência.</p> : <div className={kind === 'budget' ? 'community-grid' : 'community-topics'}>{items.map(c => <article className="panel" key={c.id}><h3><button className="textbtn" onClick={() => open(c)}>{c.title}</button></h3>{byline(c)}<p>{c.theme || c.contexts.join(' · ')}</p>{c.snapshot && <Numbers snapshot={c.snapshot} compact />}<button className="secondary" onClick={() => open(c)}>{kind === 'topic' ? 'Abrir conversa' : 'Ver organização do orçamento'}</button></article>)}</div>}{pager(page, more, setPage)}</>}
  </section>;
}
