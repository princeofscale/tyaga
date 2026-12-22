import assert from "node:assert/strict";
import test from "node:test";
import { exerciseResults } from "../src/domain/ExerciseResults";
import { buildGoal, goalProgress, SeriesGoals, type SeriesGoal } from "../src/domain/SeriesGoals";
import { liveGoalRows } from "../src/domain/LiveSeriesGoals";
import { SessionComparison } from "../src/domain/SessionComparison";
import { UserPreferences } from "../src/domain/UserPreferences";
import { DeviceAccountData } from "../src/lib/deviceAccountData";
import { EXERCISES, makeWorkout, type SetEntry } from "../src/lib/model";

const options = { timeZone: "UTC", now: new Date("2026-03-10T12:00Z") };
function session(day: number, reps: number[], exercise = "bench", weight = 80) {
  const w = makeWorkout([exercise], [], "UTC");
  w.date = `2026-03-${String(day).padStart(2, "0")}`;
  w.createdAt = `${w.date}T10:00:00Z`;
  w.exercises[0].sets = reps.map((r): SetEntry => ({ id: crypto.randomUUID(), weight, reps: r, rir: 2, done: true, warmup: false }));
  return w;
}
const form = { load: "80", count: "3", reps: "8" };

test("Серия: лишние повторы и четвёртый подход не компенсируют недобор в третьем, пропуски видны", () => {
  const a = session(1, [10, 8, 6, 12]);
  const b = session(2, [8, 8]);
  const c = session(3, [8, 9, 8]);
  const d = session(4, [8, 8, 7]);
  const [series] = exerciseResults([d, b, a, c], options);
  const goal = buildGoal(series, form);
  const { attempts, firstHit, last, best } = goalProgress(series, goal);
  assert.deepEqual(attempts.map(x => x.credit), [22, 16, 24, 23]);
  assert.deepEqual(attempts[0].missing, [0, 0, 2]);
  assert.deepEqual(attempts[1].missing, [0, 0, 8]);
  assert.equal(firstHit?.visit.workout, c);
  assert.equal(best?.visit.workout, c);
  assert.equal(last?.visit.workout, d);
  assert.equal(last?.remaining, 1);
  assert.equal(last?.completeSets, 2);
});

test("Серия: один точный вес, вариант и тренировка, даже если цель не на максимальном весе", () => {
  const a = session(2, [12, 12, 12, 12, 8, 8, 8, 4]);
  const sets = a.exercises[0].sets;
  sets[0].warmup = true;
  sets[1].kind = "dropset";
  sets[2].done = false;
  sets[3].execution = { grip: "Широкий хват" };
  sets[7].weight = 90;
  const b = session(3, [9, 9, 9], "bench", 82.5);
  const c = { ...session(4, [10, 10, 10]), name: "Верх [Разгрузка]" };
  const earlier = session(1, [8, 8, 7]);
  const history = [a, b, c, earlier];
  const series = exerciseResults(history, options);
  const main = series.find(x => x.top.length > 1)!;
  const goal = buildGoal(main, form);
  assert.equal(goalProgress(series.find(x => x !== main)!, goal).attempts.length, 0);
  assert.deepEqual(goalProgress(main, goal).attempts.map(x => x.credit), [23, 24]);
  const report = (w: typeof a) => SessionComparison.compare(w, history, "UTC", [goal])!;
  assert.equal(report(earlier).baselines[0].goalAttempt?.remaining, 1);
  assert.equal(report(a).exercises[0].goalAttempt?.remaining, 0);
  assert.equal(report(b).exercises[0].goalAttempt, undefined);
  const edited = { ...session(2, [8, 6, 6]), id: a.id, revision: 3 };
  assert.equal(goalProgress(exerciseResults([...history, edited], options)[0], goal).firstHit, undefined);
});

test("Серия в зале: только выполненные подходы на заданном весе, отмена отметки, смена хвата, разгрузка", () => {
  const w = session(2, [9, 8, 8, 8, 8, 8]);
  const goal = buildGoal(exerciseResults([w], options)[0], form);
  const [a, b, c, d, e, f] = w.exercises[0].sets;
  b.done = false;
  c.kind = "myorep";
  d.execution = { grip: "Широкий хват" };
  e.weight = 82.5;
  f.warmup = true;
  const rows = liveGoalRows(w, [goal]);
  assert.deepEqual([...rows.keys()], [a.id, b.id, e.id]);
  assert.equal(rows.get(b.id)?.attempt?.credit, 8);
  a.done = false;
  assert.equal(liveGoalRows(w, [goal]).get(b.id)?.attempt, undefined);
  a.done = b.done = true;
  assert.equal(liveGoalRows(w, [goal]).get(a.id)?.attempt?.credit, 16);
  assert.equal(SessionComparison.compare(w, [], "UTC", [goal])!.baselines[0].goalAttempt?.credit, 16);
  w.name = "Верх [Разгрузка]";
  assert.equal(liveGoalRows(w, [goal]).size, 0);
});

test("Серия: дробный вес, пределы полей, помощь и собственный вес", () => {
  const [series] = exerciseResults([session(1, [8], "bench", 82.5)], options);
  assert.equal(buildGoal(series, { ...form, load: "82,5" }).load, 82.5);
  for (const patch of [{ load: "" }, { load: "0" }, { load: "-10" }, { load: "1e2" }, { count: "0" }, { count: "21" }, { reps: "2.5" }, { reps: "201" }]) {
    assert.throws(() => buildGoal(series, { ...form, ...patch }));
  }
  const [body] = exerciseResults([session(1, [9, 9, 9], "body-squat", 0)], options);
  const own = buildGoal(body, { ...form, load: "" });
  assert.equal(own.load, 0);
  assert.equal(goalProgress(body, own).last?.remaining, 0);
  const id = EXERCISES.find(e => e.recording.loadMode === "assisted_bodyweight")!.id;
  const assisted = session(1, [12, 9, 8], id, 0);
  assisted.exercises[0].sets.forEach((s, i) => { s.assistanceKg = i === 0 ? 20 : 0; });
  const zero = { ...form, load: "0" };
  assert.throws(() => buildGoal(exerciseResults([assisted], options)[0], zero), /тренажёр/);
  assisted.exercises[0].equipmentNote = "Станция A";
  const [withStation] = exerciseResults([assisted], options);
  assert.equal(goalProgress(withStation, buildGoal(withStation, zero)).last?.credit, 16);
});

test("Серия: старый формат настроек не стирает цель, явное удаление не воскрешается, аккаунты разделены", () => {
  const data = new Map<string, string>();
  const storage = { get length() { return data.size; }, key: (i: number) => [...data.keys()][i] ?? null,
    getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => { data.set(k, v); }, removeItem: (k: string) => { data.delete(k); } };
  const goal = buildGoal(exerciseResults([session(1, [8])], options)[0], form);
  const save = (id: string, g: SeriesGoal | null) => SeriesGoals.update(id, goal.context, g, storage);
  save("a", goal);
  save("b", goal);
  const prefs = UserPreferences.readLocal("a", storage);
  assert.deepEqual(prefs.seriesGoals, [goal]);
  UserPreferences.writeLocal("a", UserPreferences.normalize({}), storage);
  assert.deepEqual(SeriesGoals.read("a", storage), [goal]);
  const inc = UserPreferences.normalize({ seriesGoals: [{ ...goal, count: 4 }, null, { ...goal, count: -1 }] });
  assert.equal(UserPreferences.merge(prefs, inc).merged.seriesGoals?.[0].count, 3);
  assert.equal(UserPreferences.merge(prefs, inc, true).merged.seriesGoals?.[0].count, 4);
  assert.equal(UserPreferences.merge(UserPreferences.normalize({}), inc).settingsChanged, true);
  new DeviceAccountData(() => storage).purgeOthers("a");
  assert.equal(SeriesGoals.read("b", storage), undefined);
  assert.deepEqual(SeriesGoals.read("a", storage), [goal]);
  save("a", null);
  assert.deepEqual(UserPreferences.readLocal("a", storage).seriesGoals, []);
  assert.throws(() => SeriesGoals.update("a", goal.context, goal, { ...storage, setItem: () => { throw Error("quota"); } }));
});
