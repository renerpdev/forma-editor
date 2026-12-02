import { useCallback, useEffect, useId, useImperativeHandle, useRef, useState, type FormEvent, type ReactNode, type Ref } from 'react';
import { Upload } from 'lucide-react';
import {
  ACCOUNT_AVATAR_BYTES, ACCOUNT_AVATAR_SIZE, ACCOUNT_NAME_MAX, ACCOUNT_USERNAME_MAX, ACCOUNT_USERNAME_PATTERN,
  type AccountProfile,
} from '../shared/accountProfile';
import { AccountAvatar } from './AccountAvatar';
import { AccountIdentity } from './AccountIdentity';
import { UnsavedDraft, type NavigationGuard } from './accountRoutes';
import { api, ApiError, type CloudUser } from './cloudClient';
import { SettingsLoading, SettingsSkeleton } from './SettingsSkeleton';
import './accountProfile.css';

type Fields = Pick<AccountProfile, 'firstName' | 'lastName' | 'username'>;
type FieldName = keyof Fields;
type Identity = Pick<AccountProfile, 'name' | 'image'>;
type Notice = { text: string; error?: boolean; field?: FieldName };
const fieldNames: FieldName[] = ['firstName', 'lastName', 'username'];
const dateFormat = new Intl.DateTimeFormat('es-UY', {
  year: 'numeric', month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit', timeZoneName: 'short',
});
const numberFormat = new Intl.NumberFormat('es-UY');
const usernameHint = 'Opcional. De 3 a 32 caracteres, con letras de la a a la z, números, puntos, guiones o guiones bajos.';

interface Props {
  user: CloudUser;
  navRef: Ref<NavigationGuard>;
  onIdentityChange: (identity: Identity) => void;
  children: ReactNode;
}

function errorText(error: unknown) {
  if (error instanceof TypeError) return 'No se pudo conectar con Forma. Comprueba la conexión y vuelve a intentarlo.';
  return error instanceof Error ? error.message : 'No se pudo completar la operación. Vuelve a intentarlo.';
}

async function avatarBlob(file: File, signal: AbortSignal) {
  const header = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  const png = [137, 80, 78, 71, 13, 10, 26, 10].every((value, i) => header[i] === value);
  const jpeg = header[0] === 255 && header[1] === 216 && header[2] === 255;
  const webp = String.fromCharCode(...header.slice(0, 4)) === 'RIFF' && String.fromCharCode(...header.slice(8, 12)) === 'WEBP';
  if (!png && !jpeg && !webp) throw new Error('Elige una imagen PNG, JPEG o WebP.');
  signal.throwIfAborted();

  const url = URL.createObjectURL(file.slice(0, file.size, png ? 'image/png' : jpeg ? 'image/jpeg' : 'image/webp'));
  const image = new Image();
  try {
    image.src = url;
    try { await image.decode(); } catch { throw new Error('No se pudo leer la imagen. Prueba con otra foto.'); }
    signal.throwIfAborted();
    const side = Math.min(image.naturalWidth, image.naturalHeight);
    if (!side) throw new Error('La imagen no tiene dimensiones válidas.');
    const canvas = document.createElement('canvas');
    let size = Math.min(side, ACCOUNT_AVATAR_SIZE);
    while (size > 0) {
      canvas.width = canvas.height = size;
      const context = canvas.getContext('2d');
      if (!context) throw new Error('Este navegador no pudo preparar el avatar.');
      context.imageSmoothingQuality = 'high';
      context.drawImage(image, (image.naturalWidth - side) / 2, (image.naturalHeight - side) / 2, side, side, 0, 0, size, size);
      const output = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'));
      signal.throwIfAborted();
      if (!output || output.type !== 'image/png') throw new Error('No se pudo preparar la imagen para subirla.');
      if (output.size <= ACCOUNT_AVATAR_BYTES) return output;
      // Even a 256px PNG can exceed the byte limit when its alpha and color channels contain noise.
      size = Math.floor(size * Math.sqrt(ACCOUNT_AVATAR_BYTES / output.size) * 0.95);
    }
    throw new Error('No se pudo reducir el tamaño del avatar.');
  } finally {
    URL.revokeObjectURL(url);
  }
}

function NoticeText({ notice, id }: { notice?: Notice; id?: string }) {
  return notice ? <p id={id} className={notice.error ? 'form-error' : 'account-success'} role={notice.error ? 'alert' : 'status'}>{notice.text}</p> : null;
}

export function AccountSettings(props: Props) {
  return <ProfileSettings key={props.user.id} {...props} />;
}

function ProfileSettings({ user, navRef, onIdentityChange, children }: Props) {
  const [profile, setProfile] = useState<AccountProfile>();
  const [draft, setDraft] = useState<Partial<Fields>>({});
  const [loadError, setLoadError] = useState('');
  const [formNotice, setFormNotice] = useState<Notice>();
  const [avatarNotice, setAvatarNotice] = useState<Notice>();
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const saveLock = useRef(false);
  const uploadLock = useRef(false);
  const queue = useRef<Promise<void>>(Promise.resolve());
  const lifetime = useRef<AbortController | null>(null);
  const version = useRef(0);
  const fileInput = useRef<HTMLInputElement>(null);
  const form = useRef<HTMLFormElement>(null);
  const notify = useRef(onIdentityChange);
  const identity = useRef<Identity>({ name: user.name, image: user.image ?? null });
  const ids = useId();

  useEffect(() => { notify.current = onIdentityChange; }, [onIdentityChange]);
  useEffect(() => { identity.current = { name: user.name, image: user.image ?? null }; }, [user.name, user.image]);
  const install = useCallback((fresh: AccountProfile) => {
    version.current++;
    setProfile(fresh); setLoadError('');
    if (fresh.name !== identity.current.name || fresh.image !== identity.current.image) {
      identity.current = { name: fresh.name, image: fresh.image };
      notify.current(identity.current);
    }
  }, []);

  const load = useCallback(async () => {
    const signal = lifetime.current?.signal;
    if (!signal || signal.aborted || saveLock.current || uploadLock.current) return;
    const ticket = ++version.current;
    setLoadError('');
    try {
      const fresh = await api<AccountProfile>('/account/profile', { signal });
      if (!signal.aborted && version.current === ticket) install(fresh);
    } catch (error) {
      if (!signal.aborted && version.current === ticket) setLoadError(errorText(error));
    }
  }, [install]);

  useEffect(() => {
    const controller = new AbortController();
    lifetime.current = controller;
    const refresh = () => { void load(); };
    refresh();
    window.addEventListener('online', refresh);
    window.addEventListener('focus', refresh);
    return () => {
      controller.abort(); window.removeEventListener('online', refresh); window.removeEventListener('focus', refresh);
    };
  }, [load]);

  const fields: Fields = {
    firstName: draft.firstName ?? profile?.firstName ?? '',
    lastName: draft.lastName ?? profile?.lastName ?? '',
    username: draft.username ?? profile?.username ?? '',
  };
  const patch: Partial<Fields> = {};
  for (const field of fieldNames) {
    if (!(field in draft)) continue;
    const value = field === 'username' ? fields[field].trim().toLowerCase() : fields[field].trim();
    if (profile && value !== profile[field]) patch[field] = value;
  }
  const dirty = Object.keys(patch).length > 0;

  useImperativeHandle(navRef, () => ({
    async beforeLeave(discard) {
      if (saveLock.current || uploadLock.current) throw new Error('Espera a que termine de guardarse el perfil.');
      if (dirty && !discard) throw new UnsavedDraft();
    },
  }), [dirty]);
  useEffect(() => {
    if (!dirty && !saving && !uploading) return;
    const beforeUnload = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', beforeUnload);
    return () => window.removeEventListener('beforeunload', beforeUnload);
  }, [dirty, saving, uploading]);

  // Both mutations return a complete profile. Order their requests so a late reply cannot undo the other action.
  function send(request: (signal: AbortSignal) => Promise<AccountProfile>, signal: AbortSignal) {
    const task = queue.current.then(async () => {
      signal.throwIfAborted();
      const fresh = await request(signal);
      if (!signal.aborted) install(fresh);
    });
    queue.current = task.catch(() => {});
    return task;
  }

  function change(field: FieldName, value: string) {
    setFormNotice(undefined);
    setDraft(current => {
      const next = { ...current, [field]: value };
      if (!saveLock.current && value === profile?.[field]) delete next[field];
      return next;
    });
  }
  function fieldError(field: FieldName, text: string) {
    setFormNotice({ text, error: true, field });
    form.current?.querySelector<HTMLInputElement>('input[name="' + field + '"]')?.focus();
  }
  async function save(event: FormEvent) {
    event.preventDefault();
    const signal = lifetime.current?.signal;
    if (!signal || !profile || saveLock.current || !dirty) return;
    if (!fields.firstName.trim()) { fieldError('firstName', 'Escribe tu nombre.'); return; }
    const username = fields.username.trim().toLowerCase();
    if (username && !ACCOUNT_USERNAME_PATTERN.test(username)) {
      fieldError('username', 'El nombre de usuario debe tener entre 3 y 32 caracteres y empezar y terminar con una letra o un número.'); return;
    }
    version.current++; saveLock.current = true; setSaving(true); setFormNotice(undefined);
    try {
      await send(signal => api<AccountProfile>('/account/profile', { method: 'PATCH', body: JSON.stringify(patch), signal }), signal);
      if (signal.aborted) return;
      setDraft(current => {
        const next = { ...current };
        for (const field of fieldNames) if (field in patch && current[field] === fields[field]) delete next[field];
        return next;
      });
      setFormNotice({ text: 'Perfil guardado.' });
    } catch (error) {
      if (!signal.aborted) {
        if (error instanceof ApiError && error.status === 409 && 'username' in patch) fieldError('username', error.message);
        else setFormNotice({ text: errorText(error), error: true });
      }
    } finally { saveLock.current = false; if (!signal.aborted) setSaving(false); }
  }
  async function upload(file: File) {
    const signal = lifetime.current?.signal;
    if (!signal || !profile || uploadLock.current) return;
    version.current++; uploadLock.current = true; setUploading(true); setAvatarNotice(undefined);
    try {
      const png = await avatarBlob(file, signal);
      await send(signal => api<AccountProfile>('/account/avatar', { method: 'PUT', headers: { 'Content-Type': 'image/png' }, body: png, signal }), signal);
      if (!signal.aborted) setAvatarNotice({ text: 'Avatar actualizado.' });
    } catch (error) {
      if (!signal.aborted) setAvatarNotice({ text: errorText(error), error: true });
    } finally { uploadLock.current = false; if (!signal.aborted) setUploading(false); }
  }

  const date = profile ? new Date(profile.createdAt) : undefined;
  const created = date && Number.isFinite(date.valueOf()) ? date : undefined;
  const loading = !profile && !loadError;
  return <section className="account-profile" aria-labelledby={ids + '-title'}>
    <header className="account-heading profile-page-heading"><h1 id={ids + '-title'}>Ajustes de la cuenta</h1></header>
    {loadError && <div className="profile-load-error"><p className="form-error" role="alert">{loadError}</p>
      <button type="button" className="button secondary" onClick={() => void load()}>Reintentar</button></div>}
    {loading && <SettingsLoading>Cargando el perfil…</SettingsLoading>}
    <>
      <section className="profile-section" aria-labelledby={ids + '-avatar'}>
        <h2 id={ids + '-avatar'}>Avatar</h2>
        <div className="profile-avatar-row">{loading ? <SettingsSkeleton className="profile-avatar" width="40px" height="40px" /> :
          <AccountAvatar name={profile?.name ?? user.name} image={profile ? profile.image : user.image} className="account-avatar profile-avatar" />}
          <div className="profile-upload">
            <button type="button" className="button primary" disabled={!profile || uploading} aria-label="Subir avatar" aria-describedby={ids + '-avatar-help'}
              onClick={() => fileInput.current?.click()}><Upload size={14} aria-hidden="true" />{uploading ? 'Subiendo…' : 'Subir'}</button>
            <input ref={fileInput} type="file" accept="image/png,image/jpeg,image/webp" hidden aria-label="Archivo de avatar" onChange={e => {
              const file = e.currentTarget.files?.[0]; e.currentTarget.value = '';
              if (file) void upload(file);
            }} />
            <p className="profile-help" id={ids + '-avatar-help'}>PNG, JPEG o WebP. La imagen se recorta a un cuadrado de hasta {ACCOUNT_AVATAR_SIZE} × {ACCOUNT_AVATAR_SIZE} px.</p>
            <NoticeText notice={avatarNotice} />
          </div>
        </div>
      </section>
      <form ref={form} className="profile-section" aria-labelledby={ids + '-info'} aria-busy={loading || undefined} noValidate onSubmit={save}>
        <div className="profile-section-heading"><h2 id={ids + '-info'}>Información de la cuenta</h2>
          <button type="submit" className={'button ' + (dirty ? 'primary' : 'secondary')} disabled={!dirty || saving}>{saving ? 'Guardando…' : 'Guardar'}</button></div>
        <div className="profile-fields">
          <label className="field"><span className="field-label">Nombre</span><input name="firstName" value={fields.firstName}
            required maxLength={ACCOUNT_NAME_MAX} autoComplete="given-name" disabled={!profile} placeholder={loading ? 'Cargando…' : undefined}
            aria-invalid={formNotice?.field === 'firstName' || undefined}
            aria-describedby={formNotice?.field === 'firstName' ? ids + '-form-status' : undefined} onChange={e => change('firstName', e.target.value)} /></label>
          <label className="field"><span className="field-label">Apellido</span><input name="lastName" value={fields.lastName}
            maxLength={ACCOUNT_NAME_MAX} autoComplete="family-name" disabled={!profile} placeholder={loading ? 'Cargando…' : undefined}
            onChange={e => change('lastName', e.target.value)} /></label>
          <p className="profile-help profile-name-help">Tu nombre aparece en las listas de miembros de tus equipos.</p>
          <label className="field profile-username"><span className="field-label">Nombre de usuario</span><input name="username" value={fields.username}
            maxLength={ACCOUNT_USERNAME_MAX} autoComplete="username" spellCheck={false} autoCapitalize="none"
            disabled={!profile} placeholder={loading ? 'Cargando…' : undefined}
            aria-invalid={formNotice?.field === 'username' || undefined} aria-describedby={ids + '-username-help' + (formNotice?.field === 'username' ? ' ' + ids + '-form-status' : '')}
            onChange={e => change('username', e.target.value)} onBlur={e => {
              const normalized = e.target.value.trim().toLowerCase();
              if (normalized !== e.target.value) change('username', normalized);
            }} /></label>
          <p className="profile-help profile-username-help" id={ids + '-username-help'}>{usernameHint}</p>
        </div>
        <NoticeText notice={formNotice && !formNotice.error && dirty ? { text: 'Se guardaron los cambios enviados. Tienes cambios nuevos sin guardar.' } : formNotice} id={ids + '-form-status'} />
      </form>
      <section className="profile-section" aria-labelledby={ids + '-details'}>
        <h2 id={ids + '-details'}>Detalles de la cuenta</h2>
        <dl className="profile-details" aria-busy={loading || undefined}>
          <div><dt>Fecha de creación</dt><dd>{profile && created ? <time dateTime={profile.createdAt}>{dateFormat.format(created)}</time> :
            loading ? <SettingsSkeleton width="15ch" /> : 'Fecha no disponible'}</dd></div>
          <div><dt>Correo electrónico</dt><dd>{profile?.email ?? user.email}</dd></div>
          {([
            ['Espacios activos', profile?.workspaceCount], ['Sitios activos', profile?.siteCount],
            ['Sitios publicados', profile?.publishedSiteCount], ['Sitios sin publicar', profile ? profile.siteCount - profile.publishedSiteCount : undefined],
          ] as const).map(([label, count]) => <div key={label}><dt>{label}</dt><dd>{typeof count === 'number' ? numberFormat.format(count) :
            loading ? <SettingsSkeleton width="4ch" /> : '—'}</dd></div>)}
        </dl>
      </section>
    </>
    <AccountIdentity />
    {children}
  </section>;
}
