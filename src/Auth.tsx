import { useRef, useState, type FormEvent, type InputHTMLAttributes } from 'react';
import { api, today, type User } from './model';
import { Brand, Icon } from './ui';

type PasswordFieldProps = {
  label: string;
  error?: string;
  hint?: string;
  name: string;
} & Pick<InputHTMLAttributes<HTMLInputElement>, 'autoComplete' | 'minLength' | 'placeholder'>;

function PasswordField({ label, name, error, hint, ...inputProps }: PasswordFieldProps) {
  const [visible, setVisible] = useState(false);
  const action = visible ? 'Ocultar' : 'Mostrar';
  return (
    <div className="password-field">
      <label htmlFor={name}>{label}</label>
      <div className="password-control">
        <input
          {...inputProps}
          id={name}
          name={name}
          type={visible ? 'text' : 'password'}
          required
          maxLength={128}
          autoCapitalize="none"
          spellCheck={false}
          aria-invalid={!!error}
          aria-describedby={error ? `${name}-error` : hint ? `${name}-hint` : undefined}
        />
        <button type="button" className="icon-btn password-toggle" aria-controls={name}
          aria-label={`${action} ${label.toLowerCase()}`} onClick={() => setVisible(value => !value)}>
          <Icon name={visible ? 'eyeOff' : 'eye'} size={20} />
        </button>
      </div>
      {error && <span id={`${name}-error`} className="field-error">{error}</span>}
      {hint && <p id={`${name}-hint`} className="password-hint">{hint}</p>}
    </div>
  );
}

export function Auth({ onUser }: { onUser: (user: User) => void }) {
  const [register, setRegister] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [errors, setErrors] = useState<Record<string, string>>({}),
    [createdUser, setCreatedUser] = useState<User | null>(null);
  const pending = useRef(false);
  function changeMode(value: boolean) {
    if (pending.current) return;
    setRegister(value);
    setError('');
    setErrors({});
  }
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (pending.current) return;
    const form = e.currentTarget;
    const fields = Object.fromEntries(new FormData(form)) as Record<string, string>;
    fields.email = fields.email.trim().toLowerCase();
    if (register) fields.name = fields.name.trim();
    const invalid: Record<string, string> = {};
    if (register && (!fields.name || fields.name.length > 80))
      invalid.name = 'Informe seu nome completo, com até 80 caracteres.';
    if (!fields.email || fields.email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(fields.email))
      invalid.email = 'Informe um e-mail válido, como nome@exemplo.com.';
    if (!fields.password)
      invalid.password = 'Informe sua senha.';
    else if (fields.password.length > 128 || (register && fields.password.length < 8))
      invalid.password = 'Use uma senha de 8 a 128 caracteres.';
    if (register && !fields.passwordConfirmation)
      invalid.passwordConfirmation = 'Confirme sua senha.';
    else if (register && fields.password !== fields.passwordConfirmation)
      invalid.passwordConfirmation = 'As senhas não coincidem.';
    setErrors(invalid);
    setError('');
    const first = Object.keys(invalid)[0];
    if (first) {
      (form.elements.namedItem(first) as HTMLInputElement)?.focus();
      return;
    }
    await enter(register ? 'register' : 'login', fields);
  }
  async function enter(route: string, values: object) {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setError('');
    try {
      const user = await api<User>(route, 'POST', values);
      if (route === 'register') setCreatedUser(user);
      else onUser(user);
    } catch (err) {
      setError(err instanceof TypeError
        ? 'Não foi possível conectar. Confira sua conexão e tente novamente.'
        : (err as Error).message);
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }
  return (
    <main className="auth">
      <section className="auth-art">
        <Brand />
        <div className="auth-story">
          <div className="motif" aria-hidden="true">
            <i />
            <i />
            <i />
            <i />
            <i />
            <i />
            <i />
          </div>
          <h1>
            Suas finanças,
            <br />
            <em>em perspectiva.</em>
          </h1>
          <p>
            Acompanhe o que entra, o que sai e quanto cabe no seu orçamento.
          </p>
        </div>
        <div className="art-foot">
          <span className="dot" /> Gestão financeira pessoal
        </div>
      </section>
      <section className="auth-side">
        <div className="auth-box">
          {createdUser ? (
            <div className="registration-success">
              <h2>Conta criada!</h2>
              <p role="status" className="success">Cadastro realizado com sucesso, {createdUser.name}.</p>
              <p className="muted">Você já está conectado. Sua conta começa sem lançamentos e sem dados da demonstração.</p>
              <button className="primary" onClick={() => onUser(createdUser)}>
                Acessar minhas finanças <Icon name="arrow" />
              </button>
            </div>
          ) : <>
          <div className="auth-tabs">
            <button
              aria-pressed={!register}
              disabled={busy}
              onClick={() => changeMode(false)}
            >
              Entrar
            </button>
            <button
              aria-pressed={register}
              disabled={busy}
              onClick={() => changeMode(true)}
            >
              Criar conta
            </button>
          </div>
          <h2>{register ? 'Crie sua conta' : 'Acesse sua conta'}</h2>
          <p className="muted">
            {register
              ? 'Seu controle financeiro começa aqui. Todos os campos são obrigatórios.'
              : 'Consulte seus lançamentos e o resumo do mês.'}
          </p>
          <form key={register ? 'register' : 'login'} onSubmit={submit} noValidate aria-busy={busy}>
            <fieldset disabled={busy} className="auth-fields">
            <legend className="sr">{register ? 'Dados para criar sua conta' : 'Dados de acesso'}</legend>
            {register && (
              <label>
                Nome completo
                <input
                  name="name"
                  autoComplete="name"
                  required
                  maxLength={80}
                  aria-invalid={!!errors.name}
                  aria-describedby={errors.name ? 'name-error' : undefined}
                />
                {errors.name && <span id="name-error" className="field-error">{errors.name}</span>}
              </label>
            )}
            <label>
              E-mail
              <input
                type="email"
                name="email"
                autoComplete="email"
                required
                maxLength={254}
                placeholder="nome@exemplo.com"
                autoCapitalize="none"
                spellCheck={false}
                aria-invalid={!!errors.email}
                aria-describedby={errors.email ? 'email-error' : undefined}
              />
              {errors.email && <span id="email-error" className="field-error">{errors.email}</span>}
            </label>
            <PasswordField
              name="password"
              label="Senha"
              autoComplete={register ? 'new-password' : 'current-password'}
              minLength={register ? 8 : 1}
              placeholder={register ? 'Pelo menos 8 caracteres' : 'Sua senha'}
              error={errors.password}
              hint={register ? 'Use de 8 a 128 caracteres. Espaços fazem parte da senha.' : undefined}
            />
            {register && (
              <PasswordField
                name="passwordConfirmation"
                label="Confirmação de senha"
                autoComplete="new-password"
                placeholder="Repita sua senha"
                error={errors.passwordConfirmation}
              />
            )}
            </fieldset>
            {error && (
              <p role="alert" className="error">
                {error}
              </p>
            )}
            <button className="primary" disabled={busy}>
              {busy ? 'Processando…' : register ? 'Criar conta' : 'Entrar'}
              {!busy && <Icon name="arrow" />}
            </button>
            {busy && <p role="status" className="password-hint">Aguarde enquanto concluímos sua solicitação.</p>}
          </form>
          <div className="or">ou</div>
          <button
            className="secondary demo-btn"
            disabled={busy}
            onClick={() => enter('demo', { month: today().slice(0, 7) })}
          >
            Explorar demonstração
            <Icon name="arrow" />
          </button>
          <p className="footnote">
            Explore uma conta individual com lançamentos fictícios.
          </p>
          </>}
        </div>
      </section>
    </main>
  );
}
