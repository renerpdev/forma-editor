import worker from './worker';
import { HttpError, type Env } from './types';

// Used by explicit bootstrap deployments while the staging account awaits R2 activation.
// Keep the real application and database online. Storage operations must report failure.
const environments = new WeakMap<Env, Env>();
export default {
  fetch(request: Request, env: Env, ctx: ExecutionContext) {
    let bindings = environments.get(env);
    if (!bindings) {
      bindings = {
        ...env,
        get FILES(): R2Bucket { throw new HttpError(503, 'El almacenamiento de archivos de staging está pendiente de activar R2.'); },
      };
      environments.set(env, bindings);
    }
    return worker.fetch(request, bindings, ctx);
  },
} satisfies ExportedHandler<Env>;
