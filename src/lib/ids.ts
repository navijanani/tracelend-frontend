const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TRACE = /^[0-9a-f]{32}$/;

export const isUuid = (v: string | undefined): v is string => !!v && UUID.test(v);
export const isTraceId = (v: string | undefined): v is string => !!v && TRACE.test(v);
