/** Runtime configuration derived from Vite env variables. */
const rawApiUrl = import.meta.env.VITE_API_URL ?? 'http://localhost:8000/api/v1';

/** REST base, without a trailing slash, e.g. `https://host/api/v1`. */
export const API_URL = rawApiUrl.replace(/\/+$/, '');

/** WebSocket endpoint derived from the REST base: http→ws, https→wss, + `/ws`. */
export const WS_URL = API_URL.replace(/^http/i, 'ws') + '/ws';

export const IS_DEV = import.meta.env.DEV;
