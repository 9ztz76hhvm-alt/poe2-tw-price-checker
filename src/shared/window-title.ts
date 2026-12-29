export function titleLooksLikeGame(title: string, hints: string[]): boolean {
  if (!title) return false;
  const normalized = title.toLowerCase();
  return hints.some((hint) => hint && normalized.includes(hint.toLowerCase()));
}
