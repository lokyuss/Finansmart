-- A unicidade é garantida pelo banco, inclusive entre requisições simultâneas.
-- Se houver duplicidades legadas, a transação inteira é revertida: nenhuma
-- conta ou movimentação é excluída ou mesclada automaticamente.
CREATE UNIQUE INDEX users_email_normalized ON users (lower(btrim(email)));

UPDATE users SET email = lower(btrim(email))
WHERE email IS NOT NULL AND email IS DISTINCT FROM lower(btrim(email));
