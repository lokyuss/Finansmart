import { money, type Overview } from './model';

const colors = [
  '#216a53',
  '#8abd78',
  '#d2aa6c',
  '#88baba',
  '#a89bbd',
  '#daa08a',
  '#768597',
];
export function Charts({ data, month }: { data: Overview; month: string }) {
  const days = new Date(
    Number(month.slice(0, 4)),
    Number(month.slice(5, 7)),
    0
  ).getDate();
  const byDay = Array<number>(days).fill(0);
  const byCategory = new Map<string, number>();
  for (const t of data.transactions) {
    byDay[Number(t.date.slice(-2)) - 1] +=
      t.kind === 'income' ? t.amountCents : -t.amountCents;
    if (t.kind === 'expense')
      byCategory.set(
        t.categoryId,
        (byCategory.get(t.categoryId) ?? 0) + t.amountCents
      );
  }
  const balances = [0];
  for (const daily of byDay)
    balances.push(balances[balances.length - 1] + daily);
  const low = Math.min(...balances),
    high = Math.max(1, ...balances);
  const y = (v: number) => 112 - (100 * (v - low)) / (high - low);
  const line = balances
    .map((v, i) => (i === 0 ? 'M' : 'L') + (4 + (392 * i) / days) + ',' + y(v))
    .join(' ');
  const groups = Array.from(byCategory).sort((a, b) => b[1] - a[1]);
  const expense = groups.reduce((s, g) => s + g[1], 0);
  let stop = 0;
  const gradient = groups
    .map((g, i) => {
      const start = stop;
      stop += (100 * g[1]) / expense;
      return colors[i % colors.length] + ' ' + start + '% ' + stop + '%';
    })
    .join(',');
  return (
    <div className="chart-grid">
      <section className="panel">
        <h2>Evolução do saldo</h2>
        <p className="muted small">Saldo acumulado desde o início do mês</p>
        {data.transactions.length ? (
          <>
            <svg
              className="line-chart"
              viewBox="0 0 400 124"
              preserveAspectRatio="none"
              role="img"
              aria-label={
                'Saldo do mês: mínimo de ' +
                money(low) +
                ' e máximo de ' +
                money(Math.max(...balances)) +
                '. Saldo final de ' +
                money(balances[days]) +
                '.'
              }
            >
              <defs>
                <linearGradient id="area" x1="0" y1="0" x2="0" y2="1">
                  <stop stopColor="#86bc8b" stopOpacity=".48" />
                  <stop offset="1" stopColor="#86bc8b" stopOpacity=".04" />
                </linearGradient>
              </defs>
              {[12, 62, 112].map((v) => (
                <path
                  key={v}
                  d={'M0 ' + v + 'h400'}
                  stroke="#dce4df"
                  strokeDasharray="3 5"
                />
              ))}
              <path d={line + ' L396,119 L4,119 Z'} fill="url(#area)" />
              <path
                d={line}
                fill="none"
                stroke="#246e55"
                strokeWidth="2.8"
                vectorEffect="non-scaling-stroke"
              />
            </svg>
            <div className="axis">
              <span>Dia 1</span>
              <span>Dia 15</span>
              <span>Dia {days}</span>
            </div>
            <div className="chart-caption">
              Mínimo {money(low)} · Máximo {money(Math.max(...balances))}
            </div>
          </>
        ) : (
          <p className="empty">
            Adicione um lançamento para ver a evolução do saldo.
          </p>
        )}
      </section>
      <section className="panel">
        <h2>Despesas por categoria</h2>
        <p className="muted small">Distribuição dos gastos no período</p>
        {expense ? (
          <div className="breakdown">
            <div
              className="donut"
              aria-hidden="true"
              style={{ background: 'conic-gradient(' + gradient + ')' }}
            >
              <div>
                <small>Despesas</small>
                <strong>{money(expense)}</strong>
              </div>
            </div>
            <ul className="legend">
              {groups.map(([id, value], i) => (
                <li key={id}>
                  <i style={{ background: colors[i % colors.length] }} />
                  <span>{data.categories.find((c) => c.id === id)?.name}</span>
                  <b title={money(value)}>
                    {Math.round((value * 100) / expense)}%
                  </b>
                </li>
              ))}
            </ul>
          </div>
        ) : (
          <p className="empty">
            As categorias aparecerão ao registrar uma despesa.
          </p>
        )}
      </section>
    </div>
  );
}
