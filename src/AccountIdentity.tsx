import { useEffect, useState } from 'react';
import { api } from './cloudClient';
export function AccountIdentity() {
  const [accounts, setAccounts] = useState<string[]>([]),
    [available, setAvailable] = useState<string[]>([]),
    [message, setMessage] = useState(''),
    [password, setPassword] = useState(''),
    [adding, setAdding] = useState(false);
  useEffect(() => {
    void Promise.all([api('/auth/list-accounts'), api('/session')])
      .then(([ids, s]) => {
        setAccounts(ids.map((a: { providerId: string }) => a.providerId));
        setAvailable(['google', 'github'].filter((k) => s[k]));
      })
      .catch((e) => setMessage(e.message));
  }, []);
  async function link(provider: string) {
    try {
      const d = await api('/auth/link-social', {
        method: 'POST',
        body: JSON.stringify({ provider, callbackURL: '/#/cuenta/ajustes', disableRedirect: true }),
      });
      location.assign(d.url);
    } catch {
      setMessage('Vuelve a iniciar sesión y comprueba tu cuenta con el proveedor.');
    }
  }
  return (
    <section className="account-settings-panel">
      <div className="account-panel-heading">
        <h2>Métodos de acceso</h2>
      </div>
      <div className="account-panel-body">
        {[...new Set([...accounts, ...available])].map((id) => (
          <div className="member-line" key={id}>
            <span>
              {id === 'credential' ? 'Correo y contraseña' : id === 'github' ? 'GitHub' : 'Google'}
            </span>
            {accounts.includes(id) ? (
              <small>Vinculado</small>
            ) : (
              <button className="button secondary" onClick={() => void link(id)}>
                Vincular
              </button>
            )}
          </div>
        ))}
        {accounts.length > 0 &&
          !accounts.includes('credential') &&
          (adding ? (
            <form
              className="form-grid"
              onSubmit={async (e) => {
                e.preventDefault();
                try {
                  await api('/password', {
                    method: 'POST',
                    body: JSON.stringify({ newPassword: password }),
                  });
                  setAccounts((a) => [...a, 'credential']);
                  setPassword('');
                  setAdding(false);
                } catch (e) {
                  setMessage((e as Error).message);
                }
              }}
            >
              <label>
                Nueva contraseña
                <input
                  type="password"
                  required
                  minLength={12}
                  maxLength={128}
                  autoComplete="new-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
              </label>
              <button className="button primary">Guardar contraseña</button>
            </form>
          ) : (
            <button className="button secondary" onClick={() => setAdding(true)}>
              Añadir contraseña
            </button>
          ))}
        {message && <p role="status">{message}</p>}
      </div>
    </section>
  );
}
