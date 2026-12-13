import { useState } from "react";
import { api } from "../api/client";
import { useActiveSandbox, useSandboxStore } from "../store/sandbox";
import { useSiteStore } from "../store/site";
import { confirmLeaveLayout, useLayoutStore } from "../store/layout";
import { encodeBuild, MAX_SHARED_VERSIONS } from "../share/build";

/** Header controls for Sandbox mode: pick or start a build, and choose its sample plot. */
export function SandboxBar() {
  const builds = useSandboxStore((s) => s.builds);
  const select = useSandboxStore((s) => s.select);
  const create = useSandboxStore((s) => s.create);
  const update = useSandboxStore((s) => s.update);
  const remove = useSandboxStore((s) => s.remove);
  const build = useActiveSandbox();
  const splats = useSiteStore((s) => s.splats);
  const [error, setError] = useState<string | null>(null);
  const [link, setLink] = useState<{ url: string; copied: boolean } | null>(null);

  const share = async () => {
    if (!build) return;
    const { blocks, scene } = useLayoutStore.getState();
    const saved = await api.listVersions({ kind: "sandbox", id: build.id }).catch(() => []);
    const versions = saved
      .slice(0, MAX_SHARED_VERSIONS)
      .map((v) => ({ name: v.name, blocks: v.layout.blocks }));
    const data = await encodeBuild({
      name: build.name,
      plot: build.plot,
      blocks,
      scene,
      ...(versions.length ? { versions } : {}),
    });
    const url = `${window.location.origin}/app#build=${data}`;
    let copied = false;
    try {
      await navigator.clipboard.writeText(url);
      copied = true;
    } catch {
      // No clipboard access (insecure origin, or denied): the link is shown to copy by hand.
    }
    setLink({ url, copied });
  };

  const run = (fn: () => Promise<unknown>) => {
    setError(null);
    fn().catch((err: unknown) => setError(String(err)));
  };
  const leaveOk = confirmLeaveLayout;

  return (
    <div className="ml-auto flex min-w-0 items-center gap-2 text-sm">
      <span className="hidden text-xs text-muted xl:inline">
        Build for fun · no location, no data
      </span>
      <select
        aria-label="Sandbox build"
        className="max-w-48 rounded border border-rule bg-card px-2 py-1"
        value={build?.id ?? ""}
        onChange={(e) => leaveOk() && select(e.target.value)}
      >
        {builds.map((b) => (
          <option key={b.id} value={b.id}>
            {b.name}
          </option>
        ))}
      </select>
      <button
        type="button"
        className="rounded border border-rule bg-card px-2 py-1"
        onClick={() => leaveOk() && run(() => create())}
      >
        New build
      </button>
      {build && (
        <>
          <select
            aria-label="Sample plot"
            className="max-w-48 rounded border border-rule bg-card px-2 py-1"
            value={build.plot}
            onChange={(e) => run(() => update(build.id, { plot: e.target.value }))}
          >
            <option value="flat">Flat ground plot</option>
            {splats.map((s) => (
              <option key={s.name} value={s.url}>
                Sample: {s.name}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="rounded border border-rule bg-card px-2 py-1"
            onClick={() => {
              const name = window.prompt("Rename build", build.name)?.trim();
              if (name && name !== build.name) run(() => update(build.id, { name }));
            }}
          >
            Rename
          </button>
          <span className="relative">
            <button
              type="button"
              className="rounded border border-rule bg-card px-2 py-1"
              onClick={() => run(share)}
              title="A link that holds this build (as it is on screen), for anyone to open and remix. Nothing is uploaded."
            >
              Share
            </button>
            {link && (
              <div className="absolute top-full right-0 z-40 mt-1.5 w-80 rounded-lg border border-rule bg-card p-2.5 text-xs shadow-lg">
                <div className="mb-1 flex items-center justify-between">
                  <span className="font-medium">
                    {link.copied ? "Link copied" : "Copy this link"}
                  </span>
                  <button
                    type="button"
                    onClick={() => setLink(null)}
                    className="text-muted hover:text-ink"
                    aria-label="Close"
                  >
                    ✕
                  </button>
                </div>
                <input
                  readOnly
                  value={link.url}
                  onFocus={(e) => e.currentTarget.select()}
                  className="w-full rounded border border-rule bg-sheet px-1.5 py-1 font-mono text-[11px]"
                />
                <p className="mt-1 text-[11px] leading-snug text-muted">
                  The whole build is inside the link ({Math.round(link.url.length / 1024)} KB);
                  whoever opens it gets their own copy to change. No server keeps it.
                </p>
              </div>
            )}
          </span>
          <button
            type="button"
            className="rounded px-2 py-1 text-xs text-muted hover:text-red-700"
            onClick={() =>
              window.confirm(`Delete "${build.name}" and its layout?`) &&
              run(() => remove(build.id))
            }
          >
            Delete
          </button>
        </>
      )}
      {error && <span className="text-xs text-red-700">{error}</span>}
    </div>
  );
}
