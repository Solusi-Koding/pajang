import { useEffect, useState, type RefObject } from "react";

const seenCurtains = new Set<string>();

export function usePrefersReducedMotion() {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    setReduced(mq.matches);
    const onChange = () => setReduced(mq.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);
  return reduced;
}

export type CurtainPhase = "loading" | "lifting" | "done";

/**
 * Coordinates a fast, non-blocking curtain loader:
 * never stalls on external fonts/images and lifts right after a short beat.
 */
export function useCurtainPhase(active: boolean, beatMs: number, liftDurationMs: number, sessionKey: string) {
  const [phase, setPhase] = useState<CurtainPhase>(() => {
    if (!active) return "done";
    if (typeof window !== "undefined" && seenCurtains.has(sessionKey)) return "done";
    return "loading";
  });

  useEffect(() => {
    if (!active || seenCurtains.has(sessionKey)) {
      setPhase("done");
      return;
    }
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      seenCurtains.add(sessionKey);
      setPhase("done");
      return;
    }

    let cancelled = false;
    let doneTimer: number | undefined;

    const liftTimer = window.setTimeout(() => {
      if (cancelled) return;
      seenCurtains.add(sessionKey);
      setPhase("lifting");
      doneTimer = window.setTimeout(() => {
        if (!cancelled) setPhase("done");
      }, liftDurationMs);
    }, beatMs);

    return () => {
      cancelled = true;
      window.clearTimeout(liftTimer);
      if (doneTimer !== undefined) window.clearTimeout(doneTimer);
    };
  }, [active, beatMs, liftDurationMs, sessionKey]);

  return {
    phase,
    ready: phase !== "loading",
  };
}

/**
 * Observes [data-reveal] elements inside containerRef, cascading simultaneous
 * intersections in reading order (top -> left) with snappy stagger.
 */
export function useRevealScope(
  containerRef: RefObject<HTMLElement | null>,
  active: boolean,
  ready = true,
  watchKey?: string | number,
) {
  useEffect(() => {
    const root = containerRef.current;
    if (!root) return;

    if (!active) {
      root.classList.remove("has-motion");
      root.querySelectorAll<HTMLElement>("[data-reveal]").forEach((el) => el.classList.add("is-in"));
      return;
    }

    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduced || !("IntersectionObserver" in window)) {
      root.classList.remove("has-motion");
      root.querySelectorAll<HTMLElement>("[data-reveal]").forEach((el) => el.classList.add("is-in"));
      return;
    }

    root.classList.add("has-motion");
    const items = Array.from(root.querySelectorAll<HTMLElement>("[data-reveal]"));
    if (!ready || items.length === 0) return;

    const pending = items.filter((el) => !el.classList.contains("is-in"));
    if (pending.length === 0) return;

    const io = new IntersectionObserver(
      (entries) => {
        const batch = entries.filter((en) => en.isIntersecting).map((en) => en.target as HTMLElement);
        if (batch.length === 0) return;
        batch.sort((a, b) => {
          const ra = a.getBoundingClientRect();
          const rb = b.getBoundingClientRect();
          return Math.abs(ra.top - rb.top) > 8 ? ra.top - rb.top : ra.left - rb.left;
        });
        batch.forEach((el, i) => {
          if (!el.style.getPropertyValue("--d") && batch.length > 1) {
            el.style.setProperty("--d", `${Math.min(i * 0.04, 0.18)}s`);
          }
          el.classList.add("is-in");
          io.unobserve(el);
        });
      },
      { rootMargin: "0px 0px 60px 0px", threshold: 0.01 },
    );
    pending.forEach((el) => io.observe(el));

    const cleanups: (() => void)[] = [];
    root.querySelectorAll<HTMLImageElement>('img[loading="lazy"]').forEach((img) => {
      if (img.complete) return;
      img.classList.add("is-pending");
      const done = () => img.classList.remove("is-pending");
      img.addEventListener("load", done, { once: true });
      img.addEventListener("error", done, { once: true });
      cleanups.push(() => {
        img.removeEventListener("load", done);
        img.removeEventListener("error", done);
      });
    });

    return () => {
      io.disconnect();
      cleanups.forEach((fn) => fn());
    };
  }, [containerRef, active, ready, watchKey]);
}
