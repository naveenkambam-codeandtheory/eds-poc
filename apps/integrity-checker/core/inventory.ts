/** Common interface so DA.live, CSV (and later SharePoint / Universal Editor) are interchangeable. */
export type InventoryStatus = 'ok' | 'auth-error' | 'permission-error' | 'unavailable';

export interface InventoryListing {
  status: InventoryStatus;
  /** Content paths such as "/blog/post" (no extension, leading slash). Only meaningful when status is 'ok'. */
  paths: string[];
  message?: string;
}

export type ExistenceResult = 'exists' | 'missing' | 'unknown';

export interface InventorySource {
  readonly type: string;
  list(signal?: AbortSignal): Promise<InventoryListing>;
  /** Optional authoritative per-path check (e.g. DA source GET). Only 'missing' may confirm staleness. */
  exists?(path: string, signal?: AbortSignal): Promise<ExistenceResult>;
}
