export function LoadingScreen({ label = 'Cargando Forma', inline = false }: { label?: string; inline?: boolean }) {
  return <div className={inline ? 'forma-loading forma-loading-inline' : 'forma-loading'} role="status" aria-label={label}>
    <span className="forma-loading-brand" aria-hidden="true">Forma</span>
  </div>;
}
