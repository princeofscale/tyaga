/** Profile URLs carry only the athlete ID, never a login or a friend invite. */
export function profilePath(id: string) {
  return `/p/${encodeURIComponent(id)}`;
}

export function profileId(pathname: string): string | null {
  return /^\/p\/([\w-]{1,128})\/?$/.exec(pathname)?.[1] ?? null;
}
