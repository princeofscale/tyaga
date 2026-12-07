import { useMemo } from "react";
import { PersonalRecordsCalculator } from "../domain/PersonalRecords";
import type { Workout } from "../lib/model";

export default function MovementBalance({
  workouts,
  timeZone,
  options,
}: {
  workouts: Workout[];
  timeZone?: string;
  options?: { maxRir?: number };
}) {
  const r = useMemo(
    () => new PersonalRecordsCalculator(workouts).calculateRatios(timeZone, options),
    [workouts, timeZone, options],
  );
  const ppTotal = r.pushSets + r.pullSets;
  const ulTotal = r.upperSets + r.lowerSets;

  return (
    <section className="progress-card movement-balance">
      <h2>Баланс недели</h2>
      <div className="movement-balance-grid">
        <div className="balance-meter-card">
          <div className="balance-meter-head">
            <span>Жимы / тяги</span>
            <strong>
              {r.pushSets} / {r.pullSets}
            </strong>
          </div>
          <div className="balance-meter-bar" aria-hidden="true">
            {ppTotal > 0 && r.pushSets > 0 ? (
              <span className="balance-meter-a" style={{ flexGrow: r.pushSets }} />
            ) : null}
            {ppTotal > 0 && r.pullSets > 0 ? (
              <span className="balance-meter-b" style={{ flexGrow: r.pullSets }} />
            ) : null}
          </div>
        </div>
        <div className="balance-meter-card">
          <div className="balance-meter-head">
            <span>Верх / низ</span>
            <strong>
              {r.upperSets} / {r.lowerSets}
            </strong>
          </div>
          <div className="balance-meter-bar" aria-hidden="true">
            {ulTotal > 0 && r.upperSets > 0 ? (
              <span className="balance-meter-a" style={{ flexGrow: r.upperSets }} />
            ) : null}
            {ulTotal > 0 && r.lowerSets > 0 ? (
              <span className="balance-meter-b" style={{ flexGrow: r.lowerSets }} />
            ) : null}
          </div>
        </div>
      </div>
    </section>
  );
}
