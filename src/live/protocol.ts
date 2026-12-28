import { z } from 'zod';

const traceId = z.string().regex(/^[0-9a-f]{32}$/);
const name = z.string().max(200);

export const helloSchema = z.object({ serverTime: z.string(), heartbeatSeconds: z.number() });

export const activitySchema = z.object({
  from: z.string(),
  to: z.string(),
  spans: z.number().int().min(0),
  traces: z.number().int().min(0),
  failedSpans: z.number().int().min(0),
  failedTraces: z.number().int().min(0).default(0),
  logs: z.number().int().min(0),
  services: z.array(name).max(50),
  newest: z.array(z.object({ traceId, service: name, root: name })).max(20),
  missed: z.boolean(),
  missedCount: z.number().int().min(0).default(0),
});
export type LiveActivity = z.infer<typeof activitySchema>;

export const errorsHintSchema = z.object({ possibleNewGroups: z.boolean(), failedSpans: z.number().int().min(0) });

export const byeSchema = z.object({ reason: z.string().max(60) });

export type LiveEvent =
  | { type: 'hello' }
  | { type: 'activity'; data: LiveActivity }
  | { type: 'errors'; failedSpans: number }
  | { type: 'bye'; reason: string };

/** Turns a raw message into a checked event, or null when it is unknown or malformed. */
export function readEvent(event: string, data: string): LiveEvent | null {
  let json: unknown;
  try {
    json = JSON.parse(data);
  } catch {
    return null;
  }
  switch (event) {
    case 'hello':
      return helloSchema.safeParse(json).success ? { type: 'hello' } : null;
    case 'activity': {
      const r = activitySchema.safeParse(json);
      return r.success ? { type: 'activity', data: r.data } : null;
    }
    case 'errors': {
      const r = errorsHintSchema.safeParse(json);
      return r.success ? { type: 'errors', failedSpans: r.data.failedSpans } : null;
    }
    case 'bye': {
      const r = byeSchema.safeParse(json);
      return r.success ? { type: 'bye', reason: r.data.reason } : null;
    }
    default:
      return null;
  }
}

/** Reasons after which the page must not try again by itself. */
export const NO_RETRY_REASONS = new Set(['access_removed', 'key_revoked', 'token_expired']);
