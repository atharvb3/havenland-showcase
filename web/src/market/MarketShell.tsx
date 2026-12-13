import { useEffect, type ReactNode } from "react";
import { useAccountStore } from "../store/account";
import { useUnreadStore, watchUnread } from "../store/messages";

const LINKS = [
  { href: "/listings", label: "Listings" },
  { href: "/directory", label: "Directory" },
  { href: "/projects", label: "Projects" },
  { href: "/app", label: "Map" },
];

/** The listings and directory pages' frame: the header with their links and the account. */
export function MarketShell({ title, children }: { title: string; children: ReactNode }) {
  const { user, loaded, load } = useAccountStore();
  const unread = useUnreadStore((s) => s.unread);
  useEffect(() => {
    if (!loaded) void load();
  }, [loaded, load]);
  useEffect(() => watchUnread(!!user), [user]);
  const here = window.location.pathname;
  return (
    <div className="min-h-full bg-paper text-ink">
      <header className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-rule bg-sheet px-4 py-2">
        <a href="/" className="font-serif text-xl">
          Havenland
        </a>
        <span className="font-mono text-xs tracking-widest text-muted uppercase">{title}</span>
        <nav className="ml-auto flex items-center gap-3 text-sm">
          {LINKS.map((l) => (
            <a
              key={l.href}
              href={l.href}
              className={here.startsWith(l.href) ? "font-medium underline" : "hover:underline"}
            >
              {l.label}
            </a>
          ))}
          {user && (
            <a
              href="/messages"
              className={here.startsWith("/messages") ? "font-medium underline" : "hover:underline"}
            >
              Messages
              {unread > 0 && (
                <span className="ml-1 rounded-full bg-contour px-1.5 text-[10px] text-on-contour">
                  {unread}
                </span>
              )}
            </a>
          )}
          {user?.admin && (
            <a href="/admin/reports" className="hover:underline">
              Reports
            </a>
          )}
          <a href="/settings" className="rounded border border-rule px-2 py-0.5 hover:bg-paper">
            {user ? user.name : "Sign in"}
          </a>
        </nav>
      </header>
      <main className="mx-auto max-w-5xl space-y-4 p-4">{children}</main>
    </div>
  );
}

/** The mark on every made-up person or listing. */
export function ExampleBadge({ what = "Example" }: { what?: string }) {
  return (
    <span
      className="rounded bg-[#9a6a10]/15 px-1.5 py-0.5 font-mono text-[10px] tracking-wider text-[#7a520a] uppercase dark:text-[#f0c27a]"
      title="Made up to show how this page works: not a real person, business or offer"
    >
      {what}
    </span>
  );
}

export function Pill({ children }: { children: ReactNode }) {
  return (
    <span className="rounded-full border border-rule px-2 py-0.5 text-[11px] text-muted">
      {children}
    </span>
  );
}

/** The map header's Messages link, with the unread count, for signed-in people. */
export function MessagesLink() {
  const user = useAccountStore((s) => s.user);
  const unread = useUnreadStore((s) => s.unread);
  useEffect(() => watchUnread(!!user), [user]);
  if (!user) return null;
  return (
    <a href="/messages" className="hidden text-sm hover:underline md:inline">
      Messages
      {unread > 0 && (
        <span className="ml-1 rounded-full bg-contour px-1.5 text-[10px] text-on-contour">
          {unread}
        </span>
      )}
    </a>
  );
}
