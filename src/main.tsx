import { useCallback, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { api, ApiError, type User } from './model';
import { Auth } from './Auth';
import { Dashboard } from './Dashboard';
import './style.css';

function App() {
  const [user, setUser] = useState<User | null>(null),
    [ready, setReady] = useState(false),
    [error, setError] = useState('');
  const signOut = useCallback(() => setUser(null), []);
  useEffect(() => {
    api<User>('me')
      .then(setUser)
      .catch((err) => {
        if (!(err instanceof ApiError && err.status === 401))
          setError('Não foi possível conectar ao FinanSmart.');
      })
      .finally(() => setReady(true));
  }, []);
  if (!ready)
    return (
      <main className="loading" role="status">
        Carregando FinanSmart…
      </main>
    );
  if (error)
    return (
      <main className="loading">
        <p role="alert">{error}</p>
        <button className="primary" onClick={() => location.reload()}>
          Tentar novamente
        </button>
      </main>
    );
  return user ? (
    <Dashboard user={user} signOut={signOut} />
  ) : (
    <Auth onUser={setUser} />
  );
}
createRoot(document.getElementById('root')!).render(<App />);
