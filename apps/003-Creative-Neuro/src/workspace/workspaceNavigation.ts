/**
 * Where a Workspace item opens (#141): a click replaces this tab's project, ⌘/Ctrl + click opens it
 * in a new tab addressed by `?project=<id>` (ADR-0008).
 */

export const opensInNewTab = (event: { metaKey: boolean; ctrlKey: boolean }): boolean =>
  event.metaKey || event.ctrlKey;

/** This page's address, naming only `projectId`. */
export function projectTabUrl(current: URL, projectId: string): string {
  const url = new URL(current.href);
  url.search = '';
  url.hash = '';
  url.searchParams.set('project', projectId);
  return url.href;
}

export function openProjectInNewTab(projectId: string): void {
  window.open(projectTabUrl(new URL(window.location.href), projectId), '_blank');
}
