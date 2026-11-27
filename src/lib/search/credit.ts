/** A gallery account is not the artist of a work it curated or uploaded. */
export function searchCardShowsAsArtist(
  person: { main_role?: string | null } | null | undefined,
  isExternal: boolean,
): boolean {
  if (!person) return false;
  if (isExternal) return true;
  return person.main_role !== "gallerist";
}
