import { lazy, Suspense, useEffect, useRef, useState, type FormEvent } from 'react';
import { Layers2, Github, Eye, EyeOff } from 'lucide-react';
import { api, ApiError, cloudUser, setCloudUser, updateCloudIdentity, type CloudUser } from './cloudClient';
import { accountPath, isAccountPath } from './accountRoutes';
import { LoadingScreen } from './LoadingScreen';
import { useFormaTheme } from './theme';
import { clearLegacyPublishingCredential } from './records';
import './login.css';
import { controlTip } from './controlTip';
const Account = lazy(async () => {
  const { AccountApp } = await import('./AccountApp');
  if (import.meta.env.PROD && 'serviceWorker' in navigator) {
    // The first visit can load the directory before its service worker takes control.
    void navigator.serviceWorker.ready.then(reg => {
      const paths = performance.getEntriesByType('resource').map(entry => entry.name)
        .filter(url => url.startsWith(location.origin + '/assets/')).map(url => new URL(url).pathname);
      reg.active?.postMessage({ type: 'cache-loaded-shell', paths });
    }).catch(() => {});
  }
  return { default: AccountApp };
});
type Session = { user: CloudUser | null; google: boolean; github: boolean; lastRoute?: string };
const remembered = 'forma-return';
function rememberDestination() {
  if (isAccountPath(location.hash))
    sessionStorage.setItem(remembered, location.hash);
  if (/^#invitacion=[\da-f-]{72}$/i.test(location.hash)) {
    sessionStorage.setItem('forma-invite', location.hash.slice('#invitacion='.length));
    history.replaceState(null, '', location.pathname + location.search);
  }
}
export function SessionApp() {
  const [session, setSession] = useState<Session>(),
    [error, setError] = useState(''),
    [attempt, setAttempt] = useState(0);
  const theme = useFormaTheme(session?.user?.id);
  useEffect(() => {
    let active = true;
    void clearLegacyPublishingCredential().catch(() => {});
    rememberDestination();
    const check = async () => {
      try {
        const next = await api<Session>('/session');
        if (!active) return;
        setError('');
        setCloudUser(next.user ?? undefined);
        if (next.user) {
          localStorage.setItem('forma-person', JSON.stringify(next.user));
          const invite = sessionStorage.getItem('forma-invite');
          let dest = sessionStorage.getItem(remembered) ?? next.lastRoute ?? '#/sitios';
          if (invite) {
            try {
              const joined = await api<{ workspaceId?: string; siteId?: string }>('/invitations/accept', {
                method: 'POST',
                body: JSON.stringify({ token: invite }),
              });
              dest = joined.siteId
                ? accountPath({ type: 'editor', siteId: joined.siteId })
                : accountPath({ type: 'sites', workspaceId: joined.workspaceId });
              sessionStorage.removeItem('forma-invite');
            } catch (e) {
              setError((e as Error).message);
              if (e instanceof ApiError && [400, 404, 410].includes(e.status))
                sessionStorage.removeItem('forma-invite');
            }
          }
          sessionStorage.removeItem(remembered);
          if (invite || location.pathname !== '/' || !location.hash)
            history.replaceState(
              null,
              '',
              '/' + (isAccountPath(dest) ? dest : '#/sitios'),
            );
        } else {
          localStorage.removeItem('forma-person');
          if (!['/login', '/registro', '/recuperar', '/restablecer'].includes(location.pathname))
            history.replaceState(null, '', '/login');
        }
        if (active) setSession(next);
      } catch (e) {
        if (!active) return;
        const saved = localStorage.getItem('forma-person');
        if ((!navigator.onLine || e instanceof TypeError) && saved) {
          try {
            const user = JSON.parse(saved);
            if (!user.validUntil || Date.parse(user.validUntil) <= Date.now()) throw new Error();
            setCloudUser(user);
            setSession({ user, google: false, github: false });
            return;
          } catch {
            /* invalid cached session */
          }
        }
        setError((e as Error).message);
      }
    };
    void check();
    const expired = () => {
      rememberDestination();
      setSession(undefined);
      setCloudUser();
      localStorage.removeItem('forma-person');
      history.replaceState(null, '', '/login');
      setAttempt((x) => x + 1);
    };
    const channel = new BroadcastChannel('forma-session');
    channel.onmessage = ({ data }) => {
      if (data.logout && data.logout === cloudUser()?.id) expired();
      if (data.profile && data.profile === cloudUser()?.id) {
        void api<Session>('/session').then(next => {
          const profile = next.user;
          if (active && profile && profile.id === data.profile) updateCloudIdentity(profile.id, profile, false);
        }).catch(() => {});
      }
    };
    window.addEventListener('forma-session-ended', expired);
    const invitation = () => {
      if (location.hash.startsWith('#invitacion=')) {
        setSession(undefined);
        setAttempt((x) => x + 1);
      }
    };
    window.addEventListener('hashchange', invitation);
    return () => {
      active = false;
      channel.close();
      window.removeEventListener('forma-session-ended', expired);
      window.removeEventListener('hashchange', invitation);
    };
  }, [attempt]);
  if (session?.user)
    return (
      <>
        {error && (
          <div className="toast account-toast" role="alert">
            {error}
            <button onClick={() => setError('')}>Cerrar</button>
          </div>
        )}
        <Suspense fallback={<LoadingScreen />}>
          <Account key={session.user.id} theme={theme} />
        </Suspense>
      </>
    );
  if (!session) {
    if (!error) return <LoadingScreen />;
    return <main className="account-opening session-opening-error">
      <Layers2 aria-hidden="true" />
      <p role="alert">{error}</p>
      <button className="button secondary" onClick={() => { setError(''); setAttempt(x => x + 1); }}>Reintentar</button>
    </main>;
  }
  return <Login providers={session} onLogin={() => setAttempt((x) => x + 1)} />;
}
function Login({ providers, onLogin }: { providers: Session; onLogin: () => void }) {
  const [path, setPath] = useState(location.pathname),
    [email, setEmail] = useState(''),
    [password, setPassword] = useState(''),
    [name, setName] = useState('');
  const [show, setShow] = useState(false),
    [busy, setBusy] = useState(false),
    [emailSent, setEmailSent] = useState(false),
    [message, setMessage] = useState(
      new URLSearchParams(location.search).get('verification') === 'expired'
        ? 'El enlace de verificación venció o ya se utilizó.'
        : '',
    ),
    [error, setError] = useState('');
  const submission = useRef<AbortController>(null);
  const confirmation = useRef<HTMLHeadingElement>(null);
  const registration = path === '/registro',
    forgot = path === '/recuperar',
    reset = path === '/restablecer',
    login = !registration && !forgot && !reset;
  useEffect(() => {
    const pop = () => resetForm(location.pathname);
    window.addEventListener('popstate', pop);
    return () => { window.removeEventListener('popstate', pop); submission.current?.abort(); };
  }, []);
  useEffect(() => { if (emailSent) confirmation.current?.focus(); }, [emailSent]);

  function resetForm(to: string) {
    submission.current?.abort();
    submission.current = null;
    setPath(to);
    setEmailSent(false);
    setBusy(false);
    setMessage('');
    setError('');
    setPassword('');
    setShow(false);
  }
  function move(to: string) {
    history.pushState(null, '', to);
    resetForm(to);
  }
  async function social(provider: 'google' | 'github') {
    setError('');
    setBusy(true);
    try {
      const d = await api('/auth/sign-in/social', {
        method: 'POST',
        body: JSON.stringify({
          provider,
          callbackURL: '/',
          errorCallbackURL: '/login',
          disableRedirect: true,
        }),
      });
      location.assign(d.url);
    } catch {
      setError('No se pudo iniciar el acceso con el proveedor.');
      setBusy(false);
    }
  }
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy || submission.current) return;
    const controller = new AbortController();
    submission.current = controller;
    const { signal } = controller;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      if (registration) {
        await api('/auth/sign-up/email', {
          method: 'POST', signal,
          body: JSON.stringify({ email, password, name: name.trim(), callbackURL: '/' }),
        });
        signal.throwIfAborted();
        setEmailSent(true);
        setPassword('');
      } else if (forgot) {
        await api('/auth/request-password-reset', {
          method: 'POST', signal,
          body: JSON.stringify({ email, redirectTo: '/restablecer' }),
        });
        signal.throwIfAborted();
        setEmailSent(true);
      } else if (reset) {
        await api('/auth/reset-password', {
          method: 'POST', signal,
          body: JSON.stringify({
            newPassword: password,
            token: new URLSearchParams(location.search).get('token'),
          }),
        });
        signal.throwIfAborted();
        move('/login');
        setMessage('Contraseña actualizada. Ya puedes iniciar sesión.');
      } else {
        await api('/auth/sign-in/email', {
          method: 'POST', signal,
          body: JSON.stringify({ email, password, callbackURL: '/' }),
        });
        signal.throwIfAborted();
        onLogin();
      }
    } catch {
      if (signal.aborted) return;
      setError(
        login
          ? 'Comprueba tus datos y que hayas verificado tu correo.'
          : reset
            ? 'El enlace venció o ya fue utilizado. Solicita otro enlace.'
            : 'No se pudo completar la solicitud. Vuelve a intentarlo.',
      );
    } finally {
      if (submission.current === controller) {
        submission.current = null;
        if (!signal.aborted) setBusy(false);
      }
    }
  }
  const title = registration
    ? 'Crea tu cuenta'
    : forgot
      ? 'Recupera tu contraseña'
      : reset
        ? 'Elige una contraseña'
        : 'Iniciar sesión en Forma';
  return (
    <main className="forma-login">
      <div className="login-scroll">
        <section className="login-form" aria-labelledby="access-title">
          <div className="login-wordmark">
            <Layers2 size={27} strokeWidth={2.2} />
            Forma
          </div>
          <h1 id="access-title" ref={confirmation} tabIndex={emailSent ? -1 : undefined}>
            {emailSent ? (registration ? 'Verifica tu correo' : 'Revisa tu correo') : title}
          </h1>
          {!emailSent && (login || registration) && (
            <>
              <div className="login-providers">
                <button
                  className="button secondary"
                  disabled={!providers.google || busy}
                  {...controlTip(providers.google ? undefined : 'Google requiere configuración en este entorno')}
                  onClick={() => void social('google')}
                >
                  <img src="/google-mark.webp" width="17" height="17" alt="" />
                  Continuar con Google
                </button>
                <button
                  className="button secondary"
                  disabled={!providers.github || busy}
                  {...controlTip(providers.github ? undefined : 'GitHub requiere configuración en este entorno')}
                  onClick={() => void social('github')}
                >
                  <Github size={17} />
                  Continuar con GitHub
                </button>
              </div>
              <div className="login-or">o</div>
            </>
          )}
          {emailSent ? <p className="login-confirmation" role="status">
            {registration ? 'Te enviamos un enlace para verificar tu cuenta y poder iniciar sesión.'
              : 'Si existe una cuenta con ese correo, recibirás un enlace para restablecer tu contraseña.'}
          </p> : <form onSubmit={submit}>
            {registration && (
              <label>
                Nombre
                <input
                  value={name}
                  autoComplete="name"
                  maxLength={120}
                  required
                  onChange={(e) => setName(e.target.value)}
                />
              </label>
            )}
            {!reset && (
              <label>
                Correo electrónico
                <input
                  type="email"
                  autoComplete="username"
                  maxLength={254}
                  value={email}
                  required
                  onChange={(e) => setEmail(e.target.value)}
                />
              </label>
            )}
            {!forgot && (
              <label>
                Contraseña
                <span className="password-input">
                  <input
                    type={show ? 'text' : 'password'}
                    autoComplete={login ? 'current-password' : 'new-password'}
                    minLength={login ? 1 : 12}
                    maxLength={128}
                    value={password}
                    required
                    onChange={(e) => setPassword(e.target.value)}
                  />
                  <button
                    type="button"
                    aria-label={show ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                    aria-pressed={show}
                    onClick={() => setShow(!show)}
                  >
                    {show ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </span>
              </label>
            )}
            {registration && <small>Usa al menos 12 caracteres.</small>}
            {login && (
              <button className="login-link" type="button" onClick={() => move('/recuperar')}>
                ¿Olvidaste tu contraseña?
              </button>
            )}
            {error && (
              <p role="alert" className="form-error">
                {error}
              </p>
            )}
            {message && <p role="status">{message}</p>}
            {login && email && (error || message) && (
              <button
                type="button"
                className="login-link"
                onClick={async () => {
                  try {
                    await api('/auth/send-verification-email', {
                      method: 'POST',
                      body: JSON.stringify({ email, callbackURL: '/' }),
                    });
                    setMessage('Si tu cuenta requiere verificación, recibirás un enlace.');
                    setError('');
                  } catch {
                    setError('No se pudo enviar el correo. Inténtalo más tarde.');
                  }
                }}
              >
                Reenviar verificación
              </button>
            )}
            <button className="button primary" disabled={busy} aria-busy={busy}>
              {busy
                ? 'Un momento…'
                : login
                  ? 'Iniciar sesión'
                  : registration
                    ? 'Crear cuenta'
                    : forgot
                      ? 'Enviar enlace'
                      : 'Guardar contraseña'}
            </button>
          </form>}
          <div className="login-bottom">
            {login ? '¿Todavía no tienes cuenta? ' : ''}
            <button className="login-link" onClick={() => move(login ? '/registro' : '/login')}>
              {login ? 'Crear cuenta' : 'Volver a iniciar sesión'}
            </button>
          </div>
        </section>
      </div>
      <aside className="login-art" aria-hidden="true" />
    </main>
  );
}
