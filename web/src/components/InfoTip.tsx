import { useEffect, useId, useRef, useState } from "react";
import { GLOSSARY, type TermId } from "../report/glossary";

/**
 * An ⓘ beside a technical word: a button that opens its plain-language meaning and a link to
 * the publisher's explanation. Escape or a click elsewhere closes it. Hidden in print (the
 * report prints its glossary at the end instead).
 */
export function InfoTip({ term, align = "left" }: { term: TermId; align?: "left" | "right" }) {
  const t = GLOSSARY[term];
  const [open, setOpen] = useState(false);
  const id = useId();
  const wrap = useRef<HTMLSpanElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  // How far the panel moves left to stay on screen (a narrow side panel, a phone).
  const [shift, setShift] = useState(0);
  const toggle = () => {
    const r = button.current?.getBoundingClientRect();
    if (!open && r) {
      const width = Math.min(288, window.innerWidth - 40);
      const left = align === "right" ? r.right - width : r.left - 8;
      const over = left + width - (window.innerWidth - 12);
      setShift(over > 0 ? Math.min(over, Math.max(left - 12, 0)) : 0);
    }
    setOpen((o) => !o);
  };

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!wrap.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setOpen(false);
      button.current?.focus();
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <span ref={wrap} className="relative inline-block align-baseline print:hidden">
      <button
        ref={button}
        type="button"
        onClick={toggle}
        aria-expanded={open}
        aria-controls={id}
        aria-label={`What is “${t.term}”?`}
        title={`What is “${t.term}”?`}
        className={`relative mx-px inline-flex h-4 w-3.5 items-center justify-center rounded-full text-[11px] leading-none not-italic transition-colors after:absolute after:-inset-1.5 after:content-[''] pointer-coarse:after:-inset-3 ${
          open ? "bg-contour text-on-contour" : "text-contour hover:bg-contour-soft"
        }`}
      >
        <span aria-hidden>ⓘ</span>
      </button>
      {open && (
        <span
          id={id}
          role="note"
          style={shift ? { transform: `translateX(-${shift}px)` } : undefined}
          className={`absolute top-full z-40 mt-1 block w-72 max-w-[calc(100vw-2.5rem)] rounded-lg border border-rule bg-card px-3 py-2.5 text-left text-xs leading-snug font-normal tracking-normal text-ink normal-case not-italic shadow-lg ${
            align === "right" ? "right-0" : "-left-2"
          }`}
        >
          <span className="block font-medium">{t.term}</span>
          <span className="mt-0.5 block text-muted">{t.definition}</span>
          {t.link && (
            <a
              href={t.link.url}
              target="_blank"
              rel="noreferrer noopener"
              className="mt-1.5 inline-block text-contour underline"
            >
              {t.link.label} ↗
            </a>
          )}
        </span>
      )}
    </span>
  );
}
