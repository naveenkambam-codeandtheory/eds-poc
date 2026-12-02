/**
 * Experience Workspace (DA) app SDK wrapper.
 * Documented: `const { context, token, actions } = await DA_SDK` from https://da.live/nx/utils/sdk.js.
 * NOT documented: context field names, token scopes. We read them defensively and let the user edit values.
 */
export interface SdkInfo {
  embedded: boolean;
  org?: string;
  repo?: string;
  token?: string;
  contextKeys: string[];
  error?: string;
}

const SDK_URL = 'https://da.live/nx/utils/sdk.js';

export async function initSdk(timeoutMs = 4000): Promise<SdkInfo> {
  if (window.parent === window) return { embedded: false, contextKeys: [] };
  try {
    const mod = await Promise.race([
      import(/* @vite-ignore */ SDK_URL),
      new Promise<never>((_, rej) => { setTimeout(() => rej(new Error('SDK did not respond')), timeoutMs); }),
    ]);
    const { context, token } = await (mod.default as Promise<{ context?: Record<string, unknown>; token?: string }>);
    const c = context ?? {};
    const str = (v: unknown) => (typeof v === 'string' ? v : undefined);
    return { embedded: true, org: str(c.org), repo: str(c.repo) ?? str(c.site), token: str(token), contextKeys: Object.keys(c) };
  } catch (e) {
    return { embedded: false, contextKeys: [], error: (e as Error).message };
  }
}
