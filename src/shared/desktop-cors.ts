/** Tauri's WebView origins on Windows (`http(s)://tauri.localhost`) and other platforms (`tauri://localhost`). */
export const DESKTOP_ORIGINS = ['http://tauri.localhost', 'https://tauri.localhost', 'tauri://localhost'] as const;

export function isDesktopOrigin(origin: string | null | undefined): origin is string {
  return !!origin && (DESKTOP_ORIGINS as readonly string[]).includes(origin);
}

export function desktopCorsHeaders(origin: string | null | undefined): Record<string, string> | null {
  if (!isDesktopOrigin(origin)) return null;
  return { 'Access-Control-Allow-Origin': origin, 'Access-Control-Expose-Headers': 'ETag', Vary: 'Origin' };
}

export function desktopPreflight(origin: string | null | undefined): Response | null {
  const cors = desktopCorsHeaders(origin);
  if (!cors) return null;
  return new Response(null, {
    status: 204,
    headers: {
      ...cors,
      'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
      'Access-Control-Allow-Headers': 'content-type, authorization, x-dd-sync, if-none-match',
      'Access-Control-Max-Age': '86400',
    },
  });
}

export function withDesktopCors(origin: string | null | undefined, response: Response): Response {
  const cors = desktopCorsHeaders(origin);
  if (!cors) return response;
  const headers = new Headers(response.headers);
  for (const [key, value] of Object.entries(cors)) headers.set(key, value);
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}
