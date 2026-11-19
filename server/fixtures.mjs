const defaults = {
  income: ['Salário', 'Freelance', 'Outras receitas'],
  expense: [
    'Moradia',
    'Alimentação',
    'Transporte',
    'Lazer',
    'Saúde',
    'Outras despesas',
  ],
};

export async function createCategories(client, userId) {
  for (const [kind, names] of Object.entries(defaults)) {
    await client.query(
      'INSERT INTO categories (user_id, kind, name) SELECT $1, $2, unnest($3::text[])',
      [userId, kind, names]
    );
  }
}

export async function fillDemo(client, userId, month) {
  const fixtures = [
    ['01', 'Salário', 'Salário mensal', 520000],
    ['02', 'Moradia', 'Aluguel do apartamento', 145000],
    ['04', 'Alimentação', 'Feira da semana', 18650],
    ['06', 'Transporte', 'Recarga de transporte', 12000],
    ['09', 'Alimentação', 'Mercado do bairro', 32780],
    ['12', 'Lazer', 'Cinema com amigos', 7500],
    ['15', 'Freelance', 'Projeto de design', 85000],
    ['17', 'Saúde', 'Farmácia', 9460],
    ['19', 'Moradia', 'Energia elétrica', 14890],
    ['22', 'Alimentação', 'Almoço de domingo', 13200],
    ['24', 'Transporte', 'Transporte por aplicativo', 4860],
    ['26', 'Lazer', 'Livraria', 8900],
  ];
  for (const [day, category, description, amount] of fixtures) {
    await client.query(
      `INSERT INTO transactions (user_id, kind, category_id, description, amount_cents, booked_on)
      SELECT user_id, kind, id, $3, $4, $5 FROM categories WHERE user_id = $1 AND name = $2`,
      [userId, category, description, amount, month + '-' + day]
    );
  }
  await client.query('INSERT INTO monthly_budgets VALUES ($1,$2,$3)', [
    userId,
    month + '-01',
    380000,
  ]);
}
