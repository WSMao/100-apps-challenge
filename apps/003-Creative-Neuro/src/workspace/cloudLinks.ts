/**
 * Links to a cloud project or one of its Pages (#322): `?project=<id>` and `?project=<id>&page=<id>`.
 * Only cloud projects have a shareable link; a local project lives in one browser only.
 */

import { observableValue } from '../utils/observableValue.ts';

/** This page's address, naming `projectId` and, when given, one of its Pages. */
export function shareableLink(current: URL, projectId: string, pageId?: string): string {
  const url = new URL(current.href);
  url.search = '';
  url.hash = '';
  url.searchParams.set('project', projectId);
  if (pageId) url.searchParams.set('page', pageId);
  return url.href;
}

/**
 * What opening the address could not do. "Not found" and "no permission" are one case on purpose:
 * the notice never reveals whether a project exists.
 */
export type LinkNotice = { kind: 'project-unavailable' } | { kind: 'page-missing' };

export const linkNotice = observableValue<LinkNotice | null>(null);
export const clearLinkNotice = (): void => linkNotice.set(null);
