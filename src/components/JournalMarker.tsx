import { m, useReducedMotion } from "motion/react";

/** A single moving selection, shared by the journal's segmented controls. */
export function JournalMarker({ id }: { id: string }) {
  const reduced = useReducedMotion();
  return (
    <m.i
      aria-hidden="true"
      className="journal-marker"
      initial={false}
      layoutId={reduced ? undefined : id}
      transition={{ type: "spring", stiffness: 470, damping: 38, mass: 0.8 }}
    />
  );
}
