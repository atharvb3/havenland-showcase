/**
 * The land's credit lines, merged: the land rings each add their own "Imagery: …, shown at
 * ~N m per pixel" line, which would repeat the same source three times. Lines that differ only
 * in what follows ", shown at " become one, listing each resolution once.
 */
export function mergeCredits(credits: string[]): string[] {
  const out = new Map<string, string[]>();
  for (const c of credits) {
    const at = c.indexOf(", shown at ");
    const head = at < 0 ? c : c.slice(0, at);
    const tail = at < 0 ? null : c.slice(at + ", shown at ".length);
    const tails = out.get(head) ?? [];
    if (tail && !tails.includes(tail)) tails.push(tail);
    out.set(head, tails);
  }
  return [...out].map(([head, tails]) => {
    if (!tails.length) return head;
    const unit = " per pixel";
    const all = tails.every((t) => t.endsWith(unit));
    const parts = all ? tails.map((t) => t.slice(0, -unit.length)) : tails;
    return `${head}, shown at ${parts.join(", ")}${all ? unit : ""}`;
  });
}
