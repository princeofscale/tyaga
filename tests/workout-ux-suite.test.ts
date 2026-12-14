import test from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MotionConfig } from "motion/react";
import { AnatomyPresenter } from "../src/domain/AnatomyPresenter";
import { ExerciseCardSummary } from "../src/domain/ExerciseCardSummary";
import { ExerciseHistoryLookup } from "../src/domain/ExerciseHistoryLookup";
import { ExerciseNotesStore } from "../src/domain/ExerciseNotesStore";
import { TrainingProgram } from "../src/domain/TrainingProgram";
import { WorkoutFlow } from "../src/domain/WorkoutFlow";
import BodyMap from "../src/components/BodyMap";
import ExerciseInfo from "../src/components/ExerciseInfo";
import ExerciseLibrary from "../src/components/ExerciseLibrary";
import PersonalExerciseEditor from "../src/components/PersonalExerciseEditor";
import WorkoutGym from "../src/components/WorkoutGym";
import WorkoutView from "../src/components/WorkoutView";
import { newDraft } from "../src/lib/draft";
import { PersonalExerciseFactory } from "../server/PersonalExerciseFactory";
import { DEFAULT_SETTINGS, exerciseById, exerciseCatalog, makeWorkout, type Exercise, type Workout } from "../src/lib/model";

function memoryStorage() {
  const data = new Map<string, string>();
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => {
      data.set(key, value);
    },
    removeItem: (key: string) => {
      data.delete(key);
    },
  };
}

test("ExerciseNotesStore persists trimmed per-exercise and machine-specific cues per account", () => {
  const storage = memoryStorage();
  assert.equal(ExerciseNotesStore.get("bench", "acc-1", undefined, storage), "");

  const saved = ExerciseNotesStore.set("bench", "  Хват по меткам, пауза 1 с  ", "acc-1", undefined, storage);
  assert.equal(saved, "Хват по меткам, пауза 1 с");
  assert.equal(ExerciseNotesStore.get("bench", "acc-1", undefined, storage), "Хват по меткам, пауза 1 с");
  assert.equal(ExerciseNotesStore.get("bench", "acc-2", undefined, storage), "");

  ExerciseNotesStore.set("bench", "Скамья №2, 4 отверстие", "acc-1", "mach-a", storage);
  assert.equal(ExerciseNotesStore.get("bench", "acc-1", "mach-a", storage), "Скамья №2, 4 отверстие");
  assert.equal(ExerciseNotesStore.get("bench", "acc-1", "mach-b", storage), "Хват по меткам, пауза 1 с");

  ExerciseNotesStore.set("bench", "   ", "acc-1", "mach-a", storage);
  assert.equal(ExerciseNotesStore.get("bench", "acc-1", "mach-a", storage), "Хват по меткам, пауза 1 с");

  const long = "x".repeat(400);
  assert.equal(ExerciseNotesStore.set("row", long, "acc-1", undefined, storage).length, 300);
});

test("ExerciseHistoryLookup returns recent sessions excluding current workout with e1RM and set types", () => {
  const prevOld: Workout = {
    ...makeWorkout(["bench"], [], "UTC"),
    id: "w-old",
    name: "Жим А",
    date: "2026-11-01",
    notes: "Тяжёлый локоть",
  };
  prevOld.exercises[0].sets = [
    { id: "o1", weight: 40, reps: 8, rir: null, warmup: true, done: true, kind: "warmup" },
    { id: "o2", weight: 80, reps: 8, rir: 2, warmup: false, done: true },
    { id: "o3", weight: 65, reps: 10, rir: 0, warmup: false, done: true, kind: "dropset" },
  ];

  const prevDeload: Workout = {
    ...makeWorkout(["bench"], [], "UTC"),
    id: "w-deload",
    name: "Жим А [Разгрузка]",
    date: "2026-11-08",
    notes: "",
  };
  prevDeload.exercises[0].sets = [
    { id: "d1", weight: 55, reps: 8, rir: 4, warmup: false, done: true },
  ];

  const current: Workout = {
    ...makeWorkout(["bench"], [], "UTC"),
    id: "w-now",
    name: "Жим А",
    date: "2026-11-15",
  };
  current.exercises[0].sets[0].done = true;

  const sessions = ExerciseHistoryLookup.sessions([prevOld, prevDeload, current], current.exercises[0], {
    excludeWorkoutId: "w-now",
    limit: 5,
  });

  assert.equal(sessions.length, 2);
  assert.equal(sessions[0].workoutId, "w-deload");
  assert.equal(sessions[0].isDeload, true);
  assert.equal(sessions[1].workoutId, "w-old");
  assert.equal(sessions[1].warmupCount, 1);
  assert.equal(sessions[1].workingSets.length, 2);
  assert.equal(sessions[1].workingSets[1].kind, "dropset");
  assert.equal(sessions[1].workoutNotes, "Тяжёлый локоть");
  assert.ok((sessions[1].bestE1rm ?? 0) > 95);
});

test("ExerciseCardSummary formats compact gym summary for weighted and timed entries", () => {
  const bench = makeWorkout(["bench"], [], "UTC").exercises[0];
  bench.sets = [
    { id: "s1", weight: 75, reps: 8, rir: 2, warmup: false, done: true },
    { id: "s2", weight: 80, reps: 8, rir: 1, warmup: false, done: true },
    { id: "s3", weight: 80, reps: 6, rir: 0, warmup: false, done: true },
  ];
  const summary = ExerciseCardSummary.format(bench);
  assert.match(summary, /3 подхода/);
  assert.match(summary, /до 80 кг/);
  assert.match(summary, /6–8 повт\./);
  assert.match(summary, /тоннаж/);

  const plankEx: Exercise = {
    ...exerciseById("bench")!,
    id: "custom:plank-test:1",
    catalogRevision: 3,
    custom: { familyId: "plank-test", declaredZones: ["core"] },
    recording: { ...exerciseById("bench")!.recording, type: "duration", loadMode: "bodyweight" },
  };
  exerciseCatalog.register([plankEx]);
  const plankEntry = {
    exerciseId: plankEx.id,
    catalogRevision: 3 as const,
    recordingSpecRevision: 3 as const,
    muscleMappingRevision: 3 as const,
    externalDefinition: plankEx,
    sets: [
      { id: "p1", weight: 0, reps: 1, rir: null, warmup: false, done: true, durationSeconds: 45 },
      { id: "p2", weight: 0, reps: 1, rir: null, warmup: false, done: true, durationSeconds: 60 },
    ],
  };
  assert.equal(ExerciseCardSummary.format(plankEntry), "2 подхода · всего 105 с");
});

test("AnatomyPresenter and BodyMap illuminate custom declaredZones while keeping subheads unguessed", async () => {
  const factory = new PersonalExerciseFactory();
  const customChestBack = await factory.create({
    familyId: "custom-zones-check",
    name: "Тяга Т-грифа в рычажном",
    equipment: "gym",
    aliases: [],
    notes: "",
    declaredZones: ["back", "chest"],
    recording: {
      type: "reps",
      loadMode: "total_external",
      implementCount: 1,
      laterality: "bilateral",
    },
  });

  const w: Workout = {
    ...makeWorkout([], [], "UTC"),
    date: "2026-11-10",
    exercises: [
      {
        exerciseId: customChestBack.id,
        catalogRevision: 3,
        recordingSpecRevision: 3,
        muscleMappingRevision: 3,
        displayNameSnapshot: customChestBack.name,
        externalDefinition: customChestBack,
        sets: [
          { id: "c1", weight: 60, reps: 10, rir: 2, warmup: false, done: true },
          { id: "c2", weight: 60, reps: 10, rir: 2, warmup: false, done: true },
        ],
      },
    ],
  };

  const presenter = new AnatomyPresenter([], [w]);
  assert.equal(presenter.exerciseRole(presenter.part("chest", "front")!, customChestBack), "primary");
  assert.equal(presenter.exerciseRole(presenter.part("upper-back", "back")!, customChestBack), "primary");
  assert.equal(presenter.exerciseRole(presenter.part("chest-upper", "front")!, customChestBack), undefined);
  assert.equal(presenter.activity(presenter.part("upper-back", "back")!).direct, 2);

  const infoHtml = renderToStaticMarkup(
    createElement(
      MotionConfig,
      { reducedMotion: "user" },
      createElement(ExerciseInfo, {
        exercise: customChestBack,
        disabled: false,
        onAdd: () => {},
      }),
    ),
  );
  assert.match(infoHtml, /Отмеченные группы мышц/);
  assert.match(infoHtml, /#cafa64/);

  const weeklyMapHtml = renderToStaticMarkup(
    createElement(
      MotionConfig,
      { reducedMotion: "user" },
      createElement(BodyMap, {
        loads: [{ id: "chest", name: "Грудь", short: "Грудь", direct: 2, indirect: 0, stabilizing: 0, total: 2, goal: 12, ratio: 2 / 12 }],
        selected: null,
        onSelect: () => {},
        workouts: [w],
      }),
    ),
  );
  assert.match(weeklyMapHtml, /#657b51/);
});

test("WorkoutGym renders D and M badges and type switcher without breaking existing aria-labels", () => {
  const entry = makeWorkout(["bench"], [], "UTC").exercises[0];
  entry.sets = [
    { id: "w1", weight: 40, reps: 8, rir: null, warmup: true, done: true, kind: "warmup" },
    { id: "n1", weight: 80, reps: 8, rir: 2, warmup: false, done: false, kind: "normal" },
    { id: "d1", weight: 65, reps: 10, rir: 0, warmup: false, done: false, kind: "dropset" },
    { id: "m1", weight: 60, reps: 5, rir: 0, warmup: false, done: false, kind: "myorep" },
  ];
  const flow = new WorkoutFlow([entry]);

  const html = renderToStaticMarkup(
    createElement(WorkoutGym, {
      flow,
      current: flow.current("d1"),
      onSelect: () => {},
      editor: createElement("div", null, "editor"),
      onAddSet: () => {},
      onRemoveSet: () => {},
      onRemoveExercise: () => {},
      onAddExercise: () => {},
      onCycleSetKind: () => {},
    }),
  );

  assert.match(html, /aria-label="Рабочий 1 из 3"/);
  assert.match(html, /aria-label="Дропсет 2 из 3"/);
  assert.match(html, /aria-label="Мио-повторы 3 из 3"/);
  assert.match(html, /gym-pill-kind is-dropset/);
  assert.match(html, /gym-pill-kind is-myorep/);
  assert.match(html, /Дропсет \(D\)/);
});

test("ExerciseLibrary picker shows inline create action and PersonalExerciseEditor accepts initialName", () => {
  const pickerHtml = renderToStaticMarkup(
    createElement(
      MotionConfig,
      { reducedMotion: "user" },
      createElement(ExerciseLibrary, {
        picker: true,
        onAdd: () => {},
        onDetail: () => {},
        onCreate: () => {},
      }),
    ),
  );
  assert.match(pickerHtml, /Создать своё/);

  const editorHtml = renderToStaticMarkup(
    createElement(PersonalExerciseEditor, {
      initialName: "Рычажная тяга Хаммер",
      addingToWorkout: true,
      onSaved: () => {},
    }),
  );
  assert.match(editorHtml, /value="Рычажная тяга Хаммер"/);
  assert.match(editorHtml, /После сохранения упражнение сразу добавится в текущую тренировку/);
  assert.match(editorHtml, />Сохранить упражнение</);
});

test("WorkoutView renders card history, pinned note, collapse toggle, collapse-done bar, and save-as-program actions", () => {
  const workout = makeWorkout(["bench", "row"], [], "UTC");
  workout.exercises[0].sets = workout.exercises[0].sets.map((s) => ({ ...s, weight: 80, reps: 8, done: true }));
  const draft = newDraft(workout);

  const html = renderToStaticMarkup(
    createElement(
      MotionConfig,
      { reducedMotion: "user" },
      createElement(WorkoutView, {
        canEdit: () => true,
        draft,
        update: () => {},
        settings: DEFAULT_SETTINGS,
        history: [],
        saving: false,
        error: "",
        persistence: "saved",
        onPick: () => {},
        onSave: () => {},
        onDiscard: () => {},
        onExport: () => {},
        onMinimize: () => {},
        onOpenTogether: () => {},
        onSaveAsTemplate: () => {},
      }),
    ),
  );

  assert.match(html, /Свернуть выполненные \(1\)/);
  assert.match(html, /aria-label="История: Жим штанги лёжа"/);
  assert.match(html, /aria-label="Заметка к упражнению: Жим штанги лёжа"/);
  assert.match(html, /aria-label="Свернуть: Жим штанги лёжа"/);
  assert.match(html, /Сохранить как программу/);
});

test("TrainingProgram.fromWorkout builds a clean template preserving sets and reset done flags", () => {
  const workout = makeWorkout(["bench", "row"], [], "UTC");
  workout.name = "День груди и спины";
  workout.exercises[0].sets[0].weight = 90;
  workout.exercises[0].sets[0].done = true;

  const routine = TrainingProgram.fromWorkout(workout);
  assert.equal(routine.name, "День груди и спины");
  assert.equal(routine.exercises.length, 2);
  assert.equal(routine.exercises[0].sets[0].weight, 90);
  assert.equal(routine.exercises[0].sets[0].done, false);
});
