import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { api } from "../api/client";
import type { AccountUser, ClientConfig, Discipline, LicenceCheck } from "../api/types";
import { useAccountStore } from "../store/account";

const STATES =
  "AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY".split(
    " ",
  );
const TRADES = [
  "excavation",
  "septic",
  "well drilling",
  "foundation",
  "framing",
  "roofing",
  "electrical",
  "plumbing",
  "solar",
  "general contracting",
];

function Card({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-3 rounded-xl border border-rule bg-card p-4">
      <h2 className="font-mono text-[11px] tracking-widest text-muted uppercase">{title}</h2>
      {children}
    </section>
  );
}

const INPUT = "w-full rounded border border-rule bg-paper px-2 py-1.5";
const BTN = "rounded bg-contour px-3 py-1.5 text-on-contour disabled:opacity-60";
const BTN2 = "rounded border border-rule px-3 py-1.5 hover:bg-sheet";

function SignInCard() {
  const { signIn, signUp } = useAccountStore();
  const [mode, setMode] = useState<"in" | "up">("in");
  const [f, setF] = useState({
    email: "",
    password: "",
    name: "",
    role: "regular" as AccountUser["role"],
  });
  const [err, setErr] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const forgot = async () => {
    setErr(null);
    setNote(null);
    if (!f.email.includes("@")) return setErr("Type your email first, then ask for the link.");
    try {
      setNote((await api.askReset(f.email)).detail);
    } catch (e2) {
      const d = (e2 as { detail?: unknown }).detail;
      setErr(typeof d === "string" ? d : "Couldn't ask for a reset link just now.");
    }
  };
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setErr(null);
    setBusy(true);
    try {
      if (mode === "in") await signIn(f.email, f.password);
      else await signUp(f);
    } catch (e2) {
      const d = (e2 as { detail?: unknown }).detail;
      setErr(
        typeof d === "string"
          ? d
          : Array.isArray(d)
            ? "Check the email, and a password of 10 or more characters"
            : String(e2),
      );
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card title={mode === "in" ? "Sign in" : "Create an account"}>
      <p className="text-sm text-muted">
        Everything in Havenland works without an account. Signed in, your settings follow you, you
        can list places for sale, and you can show yourself in the directory as a builder, an agent,
        or a buyer or seller.
      </p>
      <form onSubmit={submit} className="space-y-2 text-sm">
        {mode === "up" && (
          <input
            className={INPUT}
            placeholder="Your name"
            value={f.name}
            onChange={(e) => setF({ ...f, name: e.target.value })}
            required
          />
        )}
        <input
          className={INPUT}
          type="email"
          placeholder="Email"
          autoComplete="email"
          value={f.email}
          onChange={(e) => setF({ ...f, email: e.target.value })}
          required
        />
        <input
          className={INPUT}
          type="password"
          placeholder={mode === "up" ? "Password (10 or more characters)" : "Password"}
          autoComplete={mode === "up" ? "new-password" : "current-password"}
          value={f.password}
          onChange={(e) => setF({ ...f, password: e.target.value })}
          required
          minLength={mode === "up" ? 10 : 1}
        />
        {mode === "up" && (
          <label className="flex items-center gap-2">
            I&apos;m
            <select
              className="rounded border border-rule bg-paper px-1.5 py-1"
              value={f.role}
              onChange={(e) => setF({ ...f, role: e.target.value as AccountUser["role"] })}
            >
              <option value="regular">buying or selling land (regular)</option>
              <option value="builder">a builder or contractor</option>
              <option value="agent">a real estate agent</option>
              <option value="designer">an architect, designer or engineer</option>
              <option value="supplier">a supplier (materials, kits, equipment)</option>
            </select>
          </label>
        )}
        {err && <p className="text-[#b5442f]">{err}</p>}
        {note && <p className="text-muted">{note}</p>}
        <div className="flex flex-wrap items-center gap-3">
          <button type="submit" disabled={busy} className={BTN}>
            {busy ? "…" : mode === "in" ? "Sign in" : "Create account"}
          </button>
          <button
            type="button"
            onClick={() => setMode(mode === "in" ? "up" : "in")}
            className="text-muted underline"
          >
            {mode === "in" ? "Create an account instead" : "I have an account"}
          </button>
          {mode === "in" && (
            <button type="button" onClick={() => void forgot()} className="text-muted underline">
              Forgot your password?
            </button>
          )}
        </div>
      </form>
    </Card>
  );
}

function ProfileCard({ user }: { user: AccountUser }) {
  const { saveProfile, signOut } = useAccountStore();
  const [name, setName] = useState(user.name);
  const [role, setRole] = useState(user.role);
  const [saved, setSaved] = useState(false);
  return (
    <Card title="Profile">
      <div className="grid gap-2 text-sm sm:grid-cols-2">
        <label className="space-y-1">
          <span className="text-muted">Name</span>
          <input className={INPUT} value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <label className="space-y-1">
          <span className="text-muted">Profile type</span>
          <select
            className={INPUT}
            value={role}
            onChange={(e) => setRole(e.target.value as AccountUser["role"])}
          >
            <option value="regular">Regular (buyers and sellers)</option>
            <option value="builder">Builder</option>
            <option value="agent">Real estate agent</option>
            <option value="designer">Designer (architect, building designer, engineer)</option>
            <option value="supplier">Supplier</option>
          </select>
        </label>
      </div>
      <p className="text-sm text-muted">
        {user.email} · member since {user.created_at.slice(0, 10)}
      </p>
      <div className="flex gap-2">
        <button
          type="button"
          className={BTN}
          onClick={() => void saveProfile({ name, role }).then(() => setSaved(true))}
        >
          Save profile
        </button>
        <button type="button" className={BTN2} onClick={() => void signOut()}>
          Sign out
        </button>
        {saved && <span className="self-center text-sm text-muted">Saved.</span>}
      </div>
    </Card>
  );
}

function BuilderCard({ user }: { user: AccountUser }) {
  const { saveProfile } = useAccountStore();
  const b = user.builder ?? { trades: [], area: null, licence: null, about: null };
  const [trades, setTrades] = useState<string[]>(b.trades);
  const [area, setArea] = useState(b.area ?? "");
  const [licence, setLicence] = useState(b.licence ?? "");
  const [licenceState, setLicenceState] = useState(b.licence_state ?? "");
  const [noLicence, setNoLicence] = useState(!!b.no_state_licence);
  const [about, setAbout] = useState(b.about ?? "");
  const [saved, setSaved] = useState(false);
  return (
    <Card title="Builder profile">
      <p className="text-sm text-muted">
        Shown in the directory when you turn it on below. Owners will post plans with
        Havenland&apos;s drawings and bill of materials for builders in the area to price.
      </p>
      <div className="flex flex-wrap gap-1.5 text-sm">
        {TRADES.map((t) => (
          <label
            key={t}
            className={`cursor-pointer rounded-full border px-2.5 py-0.5 ${trades.includes(t) ? "border-contour bg-contour text-on-contour" : "border-rule"}`}
          >
            <input
              type="checkbox"
              className="hidden"
              checked={trades.includes(t)}
              onChange={(e) =>
                setTrades(e.target.checked ? [...trades, t] : trades.filter((x) => x !== t))
              }
            />
            {t}
          </label>
        ))}
      </div>
      <div className="grid gap-2 text-sm sm:grid-cols-2">
        <input
          className={INPUT}
          placeholder="Area served (counties, towns)"
          value={area}
          onChange={(e) => setArea(e.target.value)}
        />
        <input
          className={INPUT}
          placeholder="Contractor licence number"
          value={licence}
          onChange={(e) => setLicence(e.target.value)}
        />
        <select
          className={INPUT}
          value={licenceState}
          onChange={(e) => setLicenceState(e.target.value)}
          aria-label="State that issued the licence"
        >
          <option value="">Licensed in…</option>
          {STATES.map((st) => (
            <option key={st}>{st}</option>
          ))}
        </select>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={noLicence}
            onChange={(e) => setNoLicence(e.target.checked)}
          />
          My state doesn&apos;t license my trade
        </label>
      </div>
      <LicenceStatus check={user.builder?.licence_check ?? null} />
      <textarea
        className={INPUT}
        rows={3}
        placeholder="About your work"
        value={about}
        onChange={(e) => setAbout(e.target.value)}
      />
      <div className="flex gap-2">
        <button
          type="button"
          className={BTN}
          onClick={() =>
            void saveProfile({
              builder: {
                trades,
                area: area || null,
                licence: licence || null,
                licence_state: licenceState || null,
                no_state_licence: noLicence && !licence,
                about: about || null,
              },
            }).then(() => setSaved(true))
          }
        >
          Save builder profile
        </button>
        {saved && <span className="self-center text-sm text-muted">Saved.</span>}
      </div>
    </Card>
  );
}

/** The last check of the licence against the state's open record, and a button to redo it. */
function LicenceStatus({ check }: { check: LicenceCheck | null }) {
  const { recheck } = useAccountStore();
  const [busy, setBusy] = useState(false);
  if (!check) return null;
  const tone =
    check.status === "verified"
      ? "text-[#1C8A64]"
      : check.status === "inactive" || check.status === "not_found"
        ? "text-[#9a3d1d]"
        : "text-muted";
  const what = {
    verified: `Active on the ${check.source} record${check.expires ? `, expires ${check.expires}` : ""}.`,
    inactive: `On the ${check.source} record but not active${check.record_status ? ` (${check.record_status})` : ""}.`,
    not_found: check.note ?? "Not found on the state's record.",
    no_source: check.note ?? "No open state record to check it against: shown as entered.",
    unknown: check.note ?? "The state's record didn't answer: try again later.",
  }[check.status];
  return (
    <div className={`text-sm ${tone}`}>
      Licence check: {what}
      {check.status === "verified" && check.name_matches === false && (
        <span className="text-[#9a6a10]">
          {" "}
          The name on the record doesn&apos;t match this profile&apos;s name or business.
        </span>
      )}{" "}
      <span className="text-xs text-muted">Checked {check.checked_at.slice(0, 10)}.</span>{" "}
      {check.status !== "no_source" && (
        <button
          type="button"
          disabled={busy}
          onClick={() => {
            setBusy(true);
            void recheck().finally(() => setBusy(false));
          }}
          className="text-xs underline"
        >
          {busy ? "Checking…" : "Check again"}
        </button>
      )}
    </div>
  );
}

function AgentCard({ user }: { user: AccountUser }) {
  const { saveProfile } = useAccountStore();
  const a = user.agent ?? {
    brokerage: null,
    licence: null,
    licence_state: null,
    area: null,
    about: null,
  };
  const [f, setF] = useState({
    brokerage: a.brokerage ?? "",
    licence: a.licence ?? "",
    licence_state: a.licence_state ?? "",
    area: a.area ?? "",
    about: a.about ?? "",
  });
  const [saved, setSaved] = useState<string | null>(null);
  return (
    <Card title="Agent profile">
      <p className="text-sm text-muted">
        Many states require your brokerage&apos;s name wherever you advertise, and some your licence
        number: both are shown with your profile. Havenland shows the licence as you enter it and
        doesn&apos;t check it.
      </p>
      <div className="grid gap-2 text-sm sm:grid-cols-2">
        <input
          className={INPUT}
          placeholder="Brokerage"
          value={f.brokerage}
          onChange={(e) => setF({ ...f, brokerage: e.target.value })}
        />
        <input
          className={INPUT}
          placeholder="Area served (counties, towns)"
          value={f.area}
          onChange={(e) => setF({ ...f, area: e.target.value })}
        />
        <input
          className={INPUT}
          placeholder="Licence number"
          value={f.licence}
          onChange={(e) => setF({ ...f, licence: e.target.value })}
        />
        <select
          className={INPUT}
          value={f.licence_state}
          onChange={(e) => setF({ ...f, licence_state: e.target.value })}
        >
          <option value="">Licensed in…</option>
          {STATES.map((st) => (
            <option key={st}>{st}</option>
          ))}
        </select>
      </div>
      <textarea
        className={INPUT}
        rows={3}
        placeholder="About your work (land, ranches, off-grid…)"
        value={f.about}
        onChange={(e) => setF({ ...f, about: e.target.value })}
      />
      <div className="flex gap-2">
        <button
          type="button"
          className={BTN}
          onClick={() =>
            void saveProfile({
              agent: {
                brokerage: f.brokerage || null,
                licence: f.licence || null,
                licence_state: f.licence_state || null,
                area: f.area || null,
                about: f.about || null,
              },
            })
              .then(() => setSaved("Saved."))
              .catch((e: { detail?: unknown }) => setSaved(String(e.detail ?? e)))
          }
        >
          Save agent profile
        </button>
        {saved && <span className="self-center text-sm text-muted">{saved}</span>}
      </div>
      <LicenceStatus check={user.agent?.licence_check ?? null} />
    </Card>
  );
}

/** Words typed as a list: "Permit drawings, ADUs" → ["Permit drawings", "ADUs"]. */
function words(s: string): string[] {
  return s
    .split(",")
    .map((w) => w.trim())
    .filter(Boolean)
    .slice(0, 20)
    .map((w) => w.slice(0, 60));
}

function DesignerCard({ user }: { user: AccountUser }) {
  const { saveProfile } = useAccountStore();
  const d = user.designer;
  const [f, setF] = useState({
    discipline: d?.discipline ?? ("designer" as Discipline),
    firm: d?.firm ?? "",
    services: (d?.services ?? []).join(", "),
    area: d?.area ?? "",
    licence: d?.licence ?? "",
    licence_state: d?.licence_state ?? "",
    about: d?.about ?? "",
  });
  const [saved, setSaved] = useState<string | null>(null);
  const licensed = f.discipline !== "designer";
  return (
    <Card title="Designer profile">
      <p className="text-sm text-muted">
        Architect and engineer are titles every state licenses: to be listed as one, add your
        licence number and its state (shown with your profile). Building designers, who draw homes
        where the state allows it without a licence, need none. Havenland checks the number against
        the state&apos;s open record in California, Colorado, Connecticut, Delaware (architects),
        Florida (architects), Illinois, Michigan, New Jersey, Texas and Virginia; elsewhere
        it&apos;s shown as entered.
      </p>
      <div className="grid gap-2 text-sm sm:grid-cols-2">
        <select
          className={INPUT}
          value={f.discipline}
          aria-label="What you are"
          onChange={(e) => setF({ ...f, discipline: e.target.value as Discipline })}
        >
          <option value="architect">Architect</option>
          <option value="designer">Building designer</option>
          <option value="engineer">Engineer</option>
        </select>
        <input
          className={INPUT}
          placeholder="Firm or studio"
          value={f.firm}
          onChange={(e) => setF({ ...f, firm: e.target.value })}
        />
        <input
          className={INPUT}
          placeholder="Services, with commas (permit drawings, ADUs, structural)"
          value={f.services}
          onChange={(e) => setF({ ...f, services: e.target.value })}
        />
        <input
          className={INPUT}
          placeholder="Area served (counties, towns)"
          value={f.area}
          onChange={(e) => setF({ ...f, area: e.target.value })}
        />
        <input
          className={INPUT}
          placeholder={licensed ? "Licence number" : "Licence number (if you have one)"}
          value={f.licence}
          onChange={(e) => setF({ ...f, licence: e.target.value })}
        />
        <select
          className={INPUT}
          value={f.licence_state}
          aria-label="State that issued the licence"
          onChange={(e) => setF({ ...f, licence_state: e.target.value })}
        >
          <option value="">Licensed in…</option>
          {STATES.map((st) => (
            <option key={st}>{st}</option>
          ))}
        </select>
      </div>
      <textarea
        className={INPUT}
        rows={3}
        placeholder="About your work"
        value={f.about}
        onChange={(e) => setF({ ...f, about: e.target.value })}
      />
      <div className="flex gap-2">
        <button
          type="button"
          className={BTN}
          onClick={() =>
            void saveProfile({
              designer: {
                discipline: f.discipline,
                firm: f.firm || null,
                services: words(f.services),
                area: f.area || null,
                licence: f.licence || null,
                licence_state: f.licence_state || null,
                about: f.about || null,
              },
            })
              .then(() => setSaved("Saved."))
              .catch((e: { detail?: unknown }) => setSaved(String(e.detail ?? e)))
          }
        >
          Save designer profile
        </button>
        {saved && <span className="self-center text-sm text-muted">{saved}</span>}
      </div>
      <LicenceStatus check={user.designer?.licence_check ?? null} />
    </Card>
  );
}

function SupplierCard({ user }: { user: AccountUser }) {
  const { saveProfile } = useAccountStore();
  const s = user.supplier;
  const [f, setF] = useState({
    business: s?.business ?? "",
    supplies: (s?.supplies ?? []).join(", "),
    area: s?.area ?? "",
    delivers: s?.delivers ?? false,
    about: s?.about ?? "",
  });
  const [saved, setSaved] = useState<string | null>(null);
  return (
    <Card title="Supplier profile">
      <p className="text-sm text-muted">
        Lumber yards, kit and prefab makers, solar and water suppliers. Owners find you in the
        directory and can message you a plan&apos;s bill of materials to price.
      </p>
      <div className="grid gap-2 text-sm sm:grid-cols-2">
        <input
          className={INPUT}
          placeholder="Business name"
          value={f.business}
          onChange={(e) => setF({ ...f, business: e.target.value })}
        />
        <input
          className={INPUT}
          placeholder="What you supply, with commas (lumber, trusses, solar)"
          value={f.supplies}
          onChange={(e) => setF({ ...f, supplies: e.target.value })}
        />
        <input
          className={INPUT}
          placeholder="Where you sell or deliver"
          value={f.area}
          onChange={(e) => setF({ ...f, area: e.target.value })}
        />
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={f.delivers}
            onChange={(e) => setF({ ...f, delivers: e.target.checked })}
          />
          We deliver
        </label>
      </div>
      <textarea
        className={INPUT}
        rows={3}
        placeholder="About the business"
        value={f.about}
        onChange={(e) => setF({ ...f, about: e.target.value })}
      />
      <div className="flex gap-2">
        <button
          type="button"
          className={BTN}
          onClick={() =>
            void saveProfile({
              supplier: {
                business: f.business || null,
                supplies: words(f.supplies),
                area: f.area || null,
                delivers: f.delivers,
                about: f.about || null,
              },
            })
              .then(() => setSaved("Saved."))
              .catch((e: { detail?: unknown }) => setSaved(String(e.detail ?? e)))
          }
        >
          Save supplier profile
        </button>
        {saved && <span className="self-center text-sm text-muted">{saved}</span>}
      </div>
    </Card>
  );
}

function DirectoryCard({ user }: { user: AccountUser }) {
  const { saveProfile } = useAccountStore();
  const p = user.public;
  const [f, setF] = useState({
    listed: p.listed,
    messages: p.messages ?? true,
    state: p.state ?? "",
    area: p.area ?? "",
    about: p.about ?? "",
    interests: p.interests,
    show_email: p.show_email,
    phone: p.phone ?? "",
    website: p.website ?? "",
  });
  const [saved, setSaved] = useState<string | null>(null);
  const interest = (k: "buying" | "selling" | "building") => (
    <label key={k} className="flex items-center gap-1">
      <input
        type="checkbox"
        checked={f.interests.includes(k)}
        onChange={(e) =>
          setF({
            ...f,
            interests: e.target.checked ? [...f.interests, k] : f.interests.filter((x) => x !== k),
          })
        }
      />
      {k}
    </label>
  );
  return (
    <Card title="In the directory">
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={f.listed}
          onChange={(e) => setF({ ...f, listed: e.target.checked })}
        />
        Show me in the directory, so{" "}
        {user.role === "regular" ? "builders, agents and sellers" : "buyers and owners"} can find me
      </label>
      <p className="text-sm text-muted">
        Shown: your name, profile type, state, area and about
        {
          {
            builder: ", trades and licence",
            agent: ", brokerage and licence",
            designer: ", firm, services and licence",
            supplier: ", business, what you supply and whether you deliver",
            regular: "",
          }[user.role]
        }
        , and only the contact details you fill in below. Your email stays private unless you tick
        the box.{" "}
        <a href="/directory" className="underline">
          See the directory
        </a>
      </p>
      <div className="grid gap-2 text-sm sm:grid-cols-2">
        <select
          className={INPUT}
          value={f.state}
          onChange={(e) => setF({ ...f, state: e.target.value })}
        >
          <option value="">State…</option>
          {STATES.map((st) => (
            <option key={st}>{st}</option>
          ))}
        </select>
        <input
          className={INPUT}
          placeholder="Area (county, town, region)"
          value={f.area}
          onChange={(e) => setF({ ...f, area: e.target.value })}
        />
        <input
          className={INPUT}
          placeholder="Phone (optional)"
          value={f.phone}
          onChange={(e) => setF({ ...f, phone: e.target.value })}
        />
        <input
          className={INPUT}
          placeholder="Website (https://…)"
          value={f.website}
          onChange={(e) => setF({ ...f, website: e.target.value })}
        />
      </div>
      {user.role === "regular" && (
        <div className="flex flex-wrap gap-3 text-sm">
          <span className="text-muted">Here for:</span>
          {interest("buying")}
          {interest("selling")}
          {interest("building")}
        </div>
      )}
      <textarea
        className={INPUT}
        rows={2}
        placeholder="About you (what you're looking for, or what you offer)"
        value={f.about}
        onChange={(e) => setF({ ...f, about: e.target.value })}
      />
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={f.show_email}
          onChange={(e) => setF({ ...f, show_email: e.target.checked })}
        />
        Show my email ({user.email}) on my profile
      </label>
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={f.messages}
          onChange={(e) => setF({ ...f, messages: e.target.checked })}
        />
        Let signed-in people message me on Havenland (a first message waits as a request until you
        reply; your email stays private)
      </label>
      <div className="flex gap-2">
        <button
          type="button"
          className={BTN}
          onClick={() =>
            void saveProfile({
              public: {
                ...f,
                state: f.state || null,
                area: f.area || null,
                about: f.about || null,
                phone: f.phone || null,
                website: f.website || null,
              },
            })
              .then(() => setSaved("Saved."))
              .catch((e: { detail?: unknown }) =>
                setSaved(
                  Array.isArray(e.detail)
                    ? "Check the website (it starts with https://)"
                    : String(e.detail ?? e),
                ),
              )
          }
        >
          Save
        </button>
        {saved && <span className="self-center text-sm text-muted">{saved}</span>}
      </div>
    </Card>
  );
}

function PreferencesCard() {
  const { settings, saveSettings, user } = useAccountStore();
  const [saved, setSaved] = useState<string | null>(null);
  const [emailOff, setEmailOff] = useState(false);
  useEffect(() => {
    let live = true;
    api
      .config()
      .then((c) => live && setEmailOff(!c.email_alerts))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);
  const save = async (patch: Parameters<typeof saveSettings>[0], what: string) => {
    await saveSettings(patch);
    setSaved(what);
  };
  return (
    <Card title="Preferences">
      <div className="grid gap-3 text-sm sm:grid-cols-2">
        <label className="space-y-1">
          <span className="text-muted">Units shown first</span>
          <select
            className={INPUT}
            value={settings.units}
            onChange={(e) => void save({ units: e.target.value as "us" | "metric" }, "Units")}
          >
            <option value="us">US (feet, acres, °F), metric after</option>
            <option value="metric">Metric (metres, hectares, °C), US after</option>
          </select>
        </label>
        <label className="space-y-1">
          <span className="text-muted">Theme</span>
          <select
            className={INPUT}
            value={settings.theme}
            onChange={(e) =>
              void save({ theme: e.target.value as "auto" | "light" | "dark" }, "Theme")
            }
          >
            <option value="auto">Follow the system</option>
            <option value="light">Light</option>
            <option value="dark">Dark</option>
          </select>
        </label>
        <label className="space-y-1">
          <span className="text-muted">State for parcel-number search</span>
          <select
            className={INPUT}
            value={settings.default_state ?? ""}
            onChange={(e) => void save({ default_state: e.target.value || null }, "State")}
          >
            <option value="">None</option>
            {STATES.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </label>
        <label className="space-y-1">
          <span className="text-muted">
            People in the household (the food check starts with it)
          </span>
          <input
            className={INPUT}
            type="number"
            min={1}
            max={40}
            value={settings.household ?? ""}
            onChange={(e) =>
              void save({ household: e.target.value ? Number(e.target.value) : null }, "Household")
            }
          />
        </label>
      </div>
      <div className="text-sm">
        <span className="text-muted">Where the map opens: </span>
        {settings.home
          ? `${settings.home[0].toFixed(4)}, ${settings.home[1].toFixed(4)} (zoom ${settings.home[2]})`
          : "the default view"}
        {settings.home && (
          <button
            type="button"
            className="ml-2 text-muted underline"
            onClick={() => void save({ home: null }, "Map view")}
          >
            Reset
          </button>
        )}
        <p className="text-xs text-muted">
          Set it from the map: the header&apos;s account menu has &ldquo;Open the map here next
          time&rdquo;.
        </p>
      </div>
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={settings.show_examples ?? true}
          onChange={(e) => void save({ show_examples: e.target.checked }, "Examples")}
        />
        Show the example listings and people (made up, always marked &ldquo;Example&rdquo;)
      </label>
      {user && (
        <label className="flex items-start gap-2 text-sm">
          <input
            type="checkbox"
            className="mt-1"
            checked={settings.email_updates}
            onChange={(e) => void save({ email_updates: e.target.checked }, "Email alerts")}
          />
          <span>
            Email me about new messages, bids on my projects and answers to my bids (who and what,
            with a link: never the message itself)
            {emailOff && (
              <span className="block text-xs text-muted">
                This server has no mail server set yet, so no emails go out until it does.
              </span>
            )}
          </span>
        </label>
      )}
      <p className="text-xs text-muted">
        {saved
          ? `${saved} saved ${user ? "to your account" : "in this browser"}.`
          : user
            ? "Saved to your account as you change them."
            : "Saved in this browser; sign in to keep them everywhere."}
      </p>
    </Card>
  );
}

function SecurityCard() {
  const { signOut } = useAccountStore();
  const [cur, setCur] = useState("");
  const [next, setNext] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [confirm, setConfirm] = useState("");
  return (
    <Card title="Password and account">
      <form
        className="flex flex-wrap items-end gap-2 text-sm"
        onSubmit={(e) => {
          e.preventDefault();
          api.changePassword(cur, next).then(
            () => {
              setMsg("Password changed; other browsers are signed out.");
              setCur("");
              setNext("");
            },
            (er) => setMsg(String(er.message ?? er)),
          );
        }}
      >
        <input
          className="rounded border border-rule bg-paper px-2 py-1.5"
          type="password"
          placeholder="Current password"
          value={cur}
          onChange={(e) => setCur(e.target.value)}
          autoComplete="current-password"
        />
        <input
          className="rounded border border-rule bg-paper px-2 py-1.5"
          type="password"
          placeholder="New password (10+)"
          minLength={10}
          value={next}
          onChange={(e) => setNext(e.target.value)}
          autoComplete="new-password"
        />
        <button type="submit" className={BTN2}>
          Change password
        </button>
      </form>
      {msg && <p className="text-sm text-muted">{msg}</p>}
      <div className="space-y-2 border-t border-rule pt-3 text-sm">
        <p className="text-muted">
          Deleting your account removes your profile and settings. Saved sites aren&apos;t tied to
          accounts yet and stay on this server.
        </p>
        <div className="flex gap-2">
          <input
            className="rounded border border-rule bg-paper px-2 py-1.5"
            placeholder='Type "delete" to confirm'
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
          />
          <button
            type="button"
            disabled={confirm !== "delete"}
            className="rounded border border-[#b5442f] px-3 py-1.5 text-[#b5442f] disabled:opacity-40"
            onClick={() => void api.deleteAccount().then(() => signOut())}
          >
            Delete my account
          </button>
        </div>
      </div>
    </Card>
  );
}

function ServerCard() {
  const [cfg, setCfg] = useState<ClientConfig | null>(null);
  useEffect(() => {
    void api.config().then(setCfg, () => setCfg(null));
  }, []);
  const k = cfg?.keys;
  const row = (label: string, on: boolean | undefined, what: string) => (
    <li className="flex items-baseline justify-between gap-3">
      <span>
        {label}
        <span className="block text-xs text-muted">{what}</span>
      </span>
      <span className={on ? "text-[#1C8A64]" : "text-muted"}>
        {on == null ? "?" : on ? "set" : "not set"}
      </span>
    </li>
  );
  return (
    <Card title="Data keys on this server">
      <p className="text-sm text-muted">
        Optional free keys, set in the server&apos;s <code>.env</code> (never shown here). Without
        them the app says &ldquo;unknown&rdquo; where it needs them.
      </p>
      <ul className="space-y-2 text-sm">
        {row("NREL", k?.nrel, "Solar yield (PVWatts); battery sizing")}
        {row("OpenTopography", k?.opentopo, "10 m slope where 3DEP lidar is thin")}
        {row("Google Maps", k?.google_maps, "Photorealistic 3D tiles (paid past the free tier)")}
        {row("Mapillary", k?.mapillary, "Street photos of existing buildings")}
        <li className="flex items-baseline justify-between gap-3">
          <span>
            Local AI model (Ollama)
            <span className="block text-xs text-muted">
              Site brief, AI designer, AI site editor
            </span>
          </span>
          <span className="text-muted">{cfg?.ollama_model ?? "the largest installed"}</span>
        </li>
      </ul>
    </Card>
  );
}

/** /settings: the account (sign in, profile type, builder or agent profile, the directory,
 * password) and preferences. */
/** /reset?token=…: the page an emailed reset link opens; a new password, then signed in. */
export function ResetPage() {
  const token = new URLSearchParams(window.location.search).get("token") ?? "";
  const [pw, setPw] = useState({ a: "", b: "" });
  const [err, setErr] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setErr(null);
    if (pw.a !== pw.b) return setErr("The two passwords don't match.");
    setBusy(true);
    try {
      await api.finishReset(token, pw.a);
      await useAccountStore.getState().load();
      setDone(true);
    } catch (e2) {
      const d = (e2 as { detail?: unknown }).detail;
      setErr(typeof d === "string" ? d : "Use a password of 10 or more characters.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="min-h-full bg-paper text-ink">
      <header className="flex items-center gap-4 border-b border-rule bg-sheet px-4 py-2">
        <a href="/app" className="font-serif text-xl">
          Havenland
        </a>
        <span className="font-mono text-xs tracking-widest text-muted uppercase">New password</span>
      </header>
      <main className="mx-auto max-w-md space-y-4 p-4">
        <Card title="Set a new password">
          {done ? (
            <p className="text-sm">
              Done: you&apos;re signed in, and every other session has been signed out.{" "}
              <a href="/settings" className="underline">
                Go to Settings
              </a>
            </p>
          ) : !token ? (
            <p className="text-sm text-muted">
              This page opens from the link in a reset email. Ask for one from{" "}
              <a href="/settings" className="underline">
                Sign in
              </a>
              .
            </p>
          ) : (
            <form onSubmit={submit} className="space-y-2 text-sm">
              <input
                className={INPUT}
                type="password"
                placeholder="New password (10 or more characters)"
                autoComplete="new-password"
                minLength={10}
                required
                value={pw.a}
                onChange={(e) => setPw({ ...pw, a: e.target.value })}
              />
              <input
                className={INPUT}
                type="password"
                placeholder="The same again"
                autoComplete="new-password"
                minLength={10}
                required
                value={pw.b}
                onChange={(e) => setPw({ ...pw, b: e.target.value })}
              />
              {err && <p className="text-[#b5442f]">{err}</p>}
              <button type="submit" disabled={busy} className={BTN}>
                {busy ? "…" : "Set the new password"}
              </button>
            </form>
          )}
        </Card>
      </main>
    </div>
  );
}

export function SettingsPage() {
  const { user, loaded, load } = useAccountStore();
  useEffect(() => {
    if (!loaded) void load();
  }, [loaded, load]);
  return (
    <div className="min-h-full bg-paper text-ink">
      <header className="flex items-center gap-4 border-b border-rule bg-sheet px-4 py-2">
        <a href="/app" className="font-serif text-xl">
          Havenland
        </a>
        <span className="font-mono text-xs tracking-widest text-muted uppercase">Settings</span>
        <a href="/app" className="ml-auto text-sm underline">
          Back to the map
        </a>
      </header>
      <main className="mx-auto max-w-3xl space-y-4 p-4">
        {!loaded ? (
          <p className="text-muted">Loading…</p>
        ) : user ? (
          <>
            <ProfileCard user={user} key={`p-${user.role}`} />
            {user.role === "builder" && <BuilderCard user={user} />}
            {user.role === "agent" && <AgentCard user={user} />}
            {user.role === "designer" && <DesignerCard user={user} />}
            {user.role === "supplier" && <SupplierCard user={user} />}
            <DirectoryCard user={user} />
          </>
        ) : (
          <SignInCard />
        )}
        <PreferencesCard />
        {user && <SecurityCard />}
        <ServerCard />
      </main>
    </div>
  );
} // prettier-ignore
