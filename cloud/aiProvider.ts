import { aiImageBytes, aiImageRequirements, aiObject, type AiSiteImage, type AiVisualBrief } from '../shared/aiGeneration';
import { siteImageByteLimit } from '../shared/siteMediaReferences';
import { bytes, HttpError, type Env } from './types';

type Provider = 'openai' | 'anthropic';
type Effort = 'low' | 'medium' | 'high';
interface AiConfig { provider: Provider; model: string; effort: Effort; apiKey: string }
interface ImageConfig { model: string; apiKey: string }
type AiImage = { mime: 'image/png' | 'image/jpeg' | 'image/webp'; data: string };
interface AiTask {
  instructions: string;
  input: string;
  image?: AiImage;
  designTask?: boolean;
  tool: { name: string; description: string; value: unknown };
  maxTokens: number;
}

export function aiConfig(env: Pick<Env, 'FORMA_AI_MODEL' | 'FORMA_AI_API_KEY' | 'FORMA_AI_REASONING_EFFORT'>): AiConfig | null {
  const configured = env.FORMA_AI_MODEL?.trim() || 'openai:gpt-6.2-sol';
  const match = /^(openai|anthropic):([a-zA-Z0-9][\w.-]{0,126})$/.exec(configured);
  const apiKey = env.FORMA_AI_API_KEY?.trim(), effort = env.FORMA_AI_REASONING_EFFORT?.trim() || 'medium';
  if (!match || !apiKey || !['low', 'medium', 'high'].includes(effort)) return null;
  return { provider: match[1] as Provider, model: match[2], apiKey, effort: effort as Effort };
}

export function aiImageConfig(env: Pick<Env, 'FORMA_AI_MODEL' | 'FORMA_AI_API_KEY' | 'FORMA_AI_REASONING_EFFORT' |
  'FORMA_AI_IMAGE_MODEL' | 'FORMA_AI_IMAGE_API_KEY'>): ImageConfig | null {
  const configured = env.FORMA_AI_IMAGE_MODEL?.trim() || 'openai:gpt-image-2.6-sunburst';
  const match = /^openai:([a-zA-Z0-9][\w.-]{0,126})$/.exec(configured);
  const text = aiConfig(env);
  const apiKey = env.FORMA_AI_IMAGE_API_KEY?.trim() || (text?.provider === 'openai' ? text.apiKey : undefined);
  return match && apiKey ? { model: match[1], apiKey } : null;
}

export function readAiImage(value: unknown, maxBytes = aiImageBytes): AiImage | undefined {
  if (value === undefined || value === null) return undefined;
  const errorMessage = 'Adjunta una imagen ' + aiImageRequirements(maxBytes) + '.';
  const match = typeof value === 'string' && value.length <= 4 * Math.ceil(maxBytes / 3) + 32 &&
    /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/]+={0,2})$/.exec(value);
  if (!match || match[2].length % 4 !== 0 || Buffer.byteLength(match[2], 'base64') > maxBytes)
    throw new HttpError(400, errorMessage);
  const mime = match[1] as AiImage['mime'];
  // The longest supported signature fits in the first 12 decoded bytes.
  const header = Buffer.from(match[2].slice(0, 16), 'base64');
  const valid = mime === 'image/png' ? header.subarray(0, 8).toString('hex') === '89504e470d0a1a0a' :
    mime === 'image/jpeg' ? header.subarray(0, 3).toString('hex') === 'ffd8ff' :
      header.toString('ascii', 0, 4) === 'RIFF' && header.toString('ascii', 8, 12) === 'WEBP';
  if (!valid) throw new HttpError(400, errorMessage);
  return { mime, data: match[2] };
}

const noParameters = { type: 'object', properties: {}, required: [], additionalProperties: false };
const invalidResponse = () => new HttpError(502, 'La IA devolvió un resultado incompleto. Inténtalo de nuevo.');

async function providerRequest(
  fetcher: typeof fetch, url: string, headers: Record<string, string>, payload: unknown, signal: AbortSignal, maxBytes = 1_500_000,
) {
  try {
    const response = await fetcher(url, {
      method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify(payload), redirect: 'manual', signal,
    });
    if (!response.ok) {
      await response.body?.cancel();
      if (response.status === 429 || response.status === 529)
        throw new HttpError(429, 'La IA está ocupada. Inténtalo en unos minutos.');
      if ([400, 401, 403, 404].includes(response.status))
        throw new HttpError(503, 'El servicio de IA no está disponible con la configuración actual.');
      throw new HttpError(502, 'La IA no pudo completar la solicitud. Inténtalo de nuevo.');
    }
    const value = aiObject(JSON.parse(new TextDecoder().decode(await bytes(response, maxBytes))));
    if (!value) throw invalidResponse();
    return value;
  } catch (cause) {
    if (signal.aborted) throw new HttpError(504, 'La generación se interrumpió. Puedes volver a intentarlo.');
    if (cause instanceof HttpError && cause.status !== 413) throw cause;
    throw invalidResponse();
  }
}

function toolResult(task: AiTask, name: unknown, input: unknown) {
  const args = aiObject(input);
  if (name !== task.tool.name || !args || Object.keys(args).length) throw invalidResponse();
  return JSON.stringify(task.tool.value);
}

async function openAi(config: AiConfig, task: AiTask, signal: AbortSignal, fetcher: typeof fetch) {
  const content: unknown[] = [{ type: 'input_text', text: task.input }];
  if (task.image) content.push({ type: 'input_image', detail: task.designTask ? 'high' : 'auto', image_url: 'data:' + task.image.mime + ';base64,' + task.image.data });
  // Responses validates JSON mode against input messages, independently of top-level instructions.
  const initial = [
    { role: 'developer', content: 'Return the final answer as a JSON object.' },
    { role: 'user', content },
  ];
  const reasoning = /^(gpt-[56](?:[.-]|$)|o[134](?:-|$))/.test(config.model) ? { effort: config.effort } : undefined;
  const request = (input: unknown[], withTool: boolean) => providerRequest(fetcher, 'https://api.openai.com/v1/responses',
    { Authorization: 'Bearer ' + config.apiKey }, {
      model: config.model, store: false, instructions: task.instructions, input, reasoning,
      ...(reasoning && { include: ['reasoning.encrypted_content'] }), max_output_tokens: task.maxTokens, text: { format: { type: 'json_object' } },
      tools: [{ type: 'function', name: task.tool.name, description: task.tool.description, parameters: noParameters, strict: true }],
      parallel_tool_calls: false, tool_choice: withTool ? 'auto' : 'none',
    }, signal);
  const output = (response: Record<string, unknown>) => {
    if (response.status !== 'completed' || !Array.isArray(response.output)) throw invalidResponse();
    return response.output;
  };
  let items = output(await request(initial, true));
  const calls = items.filter(item => item?.type === 'function_call');
  if (calls.length) {
    const call = calls[0];
    if (calls.length !== 1 || typeof call.call_id !== 'string' || typeof call.arguments !== 'string') throw invalidResponse();
    const result = toolResult(task, call.name, JSON.parse(call.arguments));
    // Preserve the reasoning and tool call items across a stateless tool turn.
    items = output(await request([...initial, ...items, { type: 'function_call_output', call_id: call.call_id, output: result }], false));
  }
  if (items.some(item => item?.type === 'function_call')) throw invalidResponse();
  return items.flatMap(item => item?.type === 'message' && Array.isArray(item.content) ? item.content : [])
    .filter(item => item?.type === 'output_text' && typeof item.text === 'string').map(item => item.text).join('');
}

async function anthropic(config: AiConfig, task: AiTask, signal: AbortSignal, fetcher: typeof fetch) {
  const content: unknown[] = [];
  if (task.image) content.push({ type: 'image', source: { type: 'base64', media_type: task.image.mime, data: task.image.data } });
  content.push({ type: 'text', text: task.input });
  const initial = [{ role: 'user', content }];
  const request = (messages: unknown[]) => providerRequest(fetcher, 'https://api.anthropic.com/v1/messages',
    { 'x-api-key': config.apiKey, 'anthropic-version': '2023-06-01' }, {
      model: config.model, max_tokens: task.maxTokens, system: task.instructions, messages,
      thinking: { type: 'adaptive' }, output_config: { effort: config.effort },
      tools: [{ name: task.tool.name, description: task.tool.description, input_schema: noParameters }],
      tool_choice: { type: 'auto', disable_parallel_tool_use: true },
    }, signal);
  let reply = await request(initial);
  if (reply.stop_reason === 'tool_use' && Array.isArray(reply.content)) {
    const calls = reply.content.filter(item => item?.type === 'tool_use');
    const call = calls[0];
    if (calls.length !== 1 || typeof call.id !== 'string') throw invalidResponse();
    const result = toolResult(task, call.name, call.input);
    reply = await request([...initial, { role: 'assistant', content: reply.content },
      { role: 'user', content: [{ type: 'tool_result', tool_use_id: call.id, content: result }] }]);
  }
  if (reply.stop_reason !== 'end_turn' || !Array.isArray(reply.content)) throw invalidResponse();
  return reply.content.filter(item => item?.type === 'text' && typeof item.text === 'string').map(item => item.text).join('');
}

export async function generateAiJson(config: AiConfig, task: AiTask, requestSignal: AbortSignal, fetcher: typeof fetch = (input, init) => fetch(input, init)): Promise<unknown> {
  const signal = AbortSignal.any([requestSignal, AbortSignal.timeout(task.designTask ? 180_000 : 100_000)]);
  try {
    const reply = await (config.provider === 'openai' ? openAi : anthropic)(config, task, signal, fetcher);
    return JSON.parse(reply.trim().replace(/^\x60\x60\x60(?:json)?\s*([\s\S]*?)\s*\x60\x60\x60$/i, '$1'));
  } catch (cause) {
    if (cause instanceof HttpError) throw cause;
    throw invalidResponse();
  }
}

export async function generateAiImage(
  config: ImageConfig, prompt: string, requestSignal: AbortSignal, fetcher: typeof fetch = (input, init) => fetch(input, init),
  options: { reference?: AiImage; aspect?: AiVisualBrief['aspect'] } = {},
): Promise<AiSiteImage> {
  const signal = AbortSignal.any([requestSignal, AbortSignal.timeout(145_000)]);
  const { reference, aspect } = options;
  const endpoint = reference ? 'edits' : 'generations';
  const size = aspect === 'portrait' ? '1024x1536' : aspect === 'square' ? '1024x1024' : '1536x1024';
  const response = await providerRequest(fetcher, 'https://api.openai.com/v1/images/' + endpoint, { Authorization: 'Bearer ' + config.apiKey }, {
    model: config.model, prompt, n: 1, size, quality: 'medium', output_format: 'jpeg', output_compression: 80,
    ...(reference && { images: [{ image_url: 'data:' + reference.mime + ';base64,' + reference.data }] }),
  }, signal, 4 * Math.ceil(siteImageByteLimit / 3) + 24_000);
  const value = Array.isArray(response.data) ? aiObject(response.data[0])?.b64_json : undefined;
  if (typeof value !== 'string' || value.length > 4 * Math.ceil(siteImageByteLimit / 3)) throw invalidResponse();
  try {
    const src = 'data:image/jpeg;base64,' + value;
    const image = readAiImage(src);
    const size = image ? Buffer.byteLength(image.data, 'base64') : 0;
    if (size < 1 || size > siteImageByteLimit) throw invalidResponse();
    return { src, size };
  } catch { throw invalidResponse(); }
}
