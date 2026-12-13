import assert from "node:assert/strict";
import test from "node:test";
import { BiomechanicsAgentService } from "../server/BiomechanicsAgentService";
import { EXERCISES } from "../src/lib/catalog";
import { SEED_KINEMATICS_74 } from "../src/domain/KinematicSeed74";
import { BiomechanicalMuscleAgent } from "../src/domain/BiomechanicalMuscleAgent";

const agent = new BiomechanicalMuscleAgent();

test("row direction and elbow angle compose in either order without inventing confidence or changing grip", () => {
  const initial = agent.resolveOffline({ queryText: "Тяга в тренажёре Хаммер" });
  const original = structuredClone(initial);
  const [vector, plane] = initial.clarifyingQuestions;

  for (const direction of vector.chips) {
    for (const elbows of plane.chips) {
      const first = agent.answerQuestion(initial, direction);
      assert.equal(first.confidence, initial.confidence);
      assert.equal(first.clarifyingQuestions.length, 1);
      assert.equal(BiomechanicalMuscleAgent.exerciseMarking(first), null);
      assert.equal(agent.answerQuestion(first, direction), first, "cannot answer a resolved question twice");

      const final = agent.answerQuestion(first, elbows);
      const reverse = agent.answerQuestion(agent.answerQuestion(initial, elbows), direction);
      assert.deepEqual(final, reverse, direction.id + "/" + elbows.id);
      assert.equal(final.descriptor.geometry.shoulderPlaneDeg, elbows.id === "elbows-tucked" ? 20 : 70);
      assert.equal(final.descriptor.geometry.forearmRotation, initial.descriptor.geometry.forearmRotation);
      assert.equal(final.confidence, initial.confidence);
      assert.equal(final.clarifyingQuestions.length, 0);
      assert.equal(final.verification.passed, true);
      assert.ok(BiomechanicalMuscleAgent.exerciseMarking(final));
      if (direction.id === "pull-horiz") {
        assert.ok(final.solved.primaryMuscles.includes(
          elbows.id === "elbows-flared" ? "deltoid-posterior" : "latissimus-dorsi",
        ));
      }
    }
  }
  assert.deepEqual(initial, original);
});

test("only an offered answer to a pending question can release a verified marking", () => {
  const unknown = agent.resolveOffline({ queryText: "ABC-001" });
  const initial = agent.resolveOffline({ queryText: "Жим гантелей" });
  const [flat, incline] = initial.clarifyingQuestions[0].chips;
  assert.equal(agent.answerQuestion(unknown, flat), unknown);
  assert.equal(agent.answerQuestion(initial, { id: "not-an-answer", label: "" }), initial);

  const answer = agent.answerQuestion(initial, { ...flat, executionPatch: incline.executionPatch });
  assert.equal(answer.descriptor.geometry.benchAngleDeg, 0, "use the offered option, not an arbitrary patch");
  assert.ok(BiomechanicalMuscleAgent.exerciseMarking(answer));
  assert.equal(BiomechanicalMuscleAgent.exerciseMarking({ ...answer, clarifiedLocally: false }), null);
  assert.equal(BiomechanicalMuscleAgent.exerciseMarking({
    ...answer,
    verification: { ...answer.verification, passed: false },
  }), null);
});

test("every curated RU/EN label and ID has the same local kinematics without a network round trip", async (t) => {
  const fetch = t.mock.method(globalThis, "fetch", async () => { throw new Error("unexpected remote resolution"); });
  for (const exercise of EXERCISES) {
    const baseline = agent.resolveOffline({ queryText: exercise.id });
    for (const queryText of [exercise.name, exercise.nameEn]) {
      const byName = await agent.resolve({ queryText });
      assert.equal(byName.source, "seed_v3", queryText);
      assert.equal(byName.canonicalSlug, exercise.id, queryText);
      assert.deepEqual(byName.descriptor, baseline.descriptor, queryText);
      assert.deepEqual(byName.solved, baseline.solved, queryText);
      assert.ok(BiomechanicalMuscleAgent.exerciseMarking(byName), queryText);
    }
  }
  assert.equal(fetch.mock.callCount(), 0);
});

test("curated matching normalizes spelling but never drops technique, sign or extra context", () => {
  const named = agent.resolveOffline({
    queryText: "  Жим    штанги   ЛЕЖА ",
    executionProfile: { benchAngle: 60 },
  });
  assert.equal(named.canonicalSlug, "bench");
  assert.equal(named.descriptor.geometry.benchAngleDeg, 60);
  assert.deepEqual(named.solved.primaryMuscles, ["deltoid-anterior"]);
  assert.equal(agent.resolveOffline({ queryText: "Жим штанги лёжа" }).descriptor.geometry.benchAngleDeg, 0);
  for (const queryText of ["Пек-дек", "Бабочка", "Pec deck", "Жим гантелей", "Тяга в тренажёре Хаммер"]) {
    const ambiguous = agent.resolveOffline({ queryText });
    assert.notEqual(ambiguous.source, "seed_v3", queryText);
    assert.equal(BiomechanicalMuscleAgent.exerciseMarking(ambiguous), null, queryText);
  }
  for (const queryText of ["Жим гантелей на наклонной −30°", "Жим штанги лёжа 60°"]) {
    assert.notEqual(agent.resolveOffline({ queryText }).source, "seed_v3");
  }
});

test("the Worker prefers exact catalog labels to remote guesses, without ignoring a brand or image", async () => {
  let lookups = 0;
  let aiCalls = 0;
  const db = { prepare() { lookups++; throw new Error("fixture cache miss"); } } as unknown as D1Database;
  const service = new BiomechanicsAgentService(db, "synthetic", {
    AI: { async run() { aiCalls++; return null; } },
  });
  const queryText = "Французский жим с EZ-штангой лёжа на наклонной";
  const result = await service.resolve({ queryText });
  assert.equal(result.source, "seed_v3");
  assert.equal(result.canonicalSlug, "skullcrusher-ez");
  assert.deepEqual(result.solved.primaryMuscles, ["triceps-brachii"]);
  assert.equal(lookups, 0);
  assert.equal(aiCalls, 0);
  await service.resolve({ queryText, machineBrandHint: "My machine" });
  await service.resolve({ queryText, imageBase64: "data:image/jpeg;base64,AA==" });
  assert.equal(lookups, 1, "image queries should skip alias lookup");
  assert.equal(aiCalls, 2);
});

test("repeating an unresolved row does not lose its questions in a descriptor-only cache", async () => {
  let writes = 0;
  let cacheSource = "llm_v4";
  let confidence = 0.6;
  const seed = SEED_KINEMATICS_74.row;
  const db = {
    prepare() {
      return {
        bind() { return this; },
        async first() {
          return {
            canonical_slug: "ambiguous-row", display_name_ru: "Тяга",
            descriptor_json: JSON.stringify(seed), confidence, source: cacheSource,
          };
        },
        async run() { writes++; },
      };
    },
  } as unknown as D1Database;
  const service = new BiomechanicsAgentService(db, "synthetic", {
    AI: {
      async run(_model, inputs) {
        const image = !inputs.response_format;
        return {
          canonicalSlug: "ambiguous-row", displayNameRu: "Тяга", displayNameEn: "Row",
          confidence, missingParams: image ? [] : ["pullVector", "shoulderPlaneDeg"], rationale: "Неясное направление",
          geometry: seed.geometry, profile: seed.profile,
          actions: Object.entries(seed.actions).map(([action, weight]) => ({ action, weight })),
        };
      },
    },
  });
  const queryText = "Тяга в тренажёре Хаммер";
  for (const source of ["llm_v4", "vlm_v4"]) {
    cacheSource = source;
    confidence = source === "llm_v4" ? 0.6 : 0.95;
    const result = await service.resolve({ queryText });
    assert.equal(result.source, "llm_v4", "ignore uncertain and photo-based cache entries");
    assert.deepEqual(result.clarifyingQuestions.map((q) => q.param), ["pullVector", "shoulderPlaneDeg"]);
    assert.equal(BiomechanicalMuscleAgent.exerciseMarking(result), null, "pending questions override confidence");
  }
  const image = await service.resolve({ queryText, imageBase64: "data:image/jpeg;base64,AA==" });
  assert.equal(image.source, "vlm_v4");
  assert.ok(BiomechanicalMuscleAgent.exerciseMarking(image));
  assert.equal(writes, 0, "do not record cache hits or persist unresolved or image-specific results");
});

test("free-text press angles are literal, not a 30° guess from an angle, weight, or elbow cue", () => {
  for (const [queryText, angle, primary] of [
    ["Жим гантелей на наклонной −30°", -30, "pectoralis-abdominal"],
    ["Жим штанги лёжа 45 кг", 0, "pectoralis-sternal"],
    ["Жим лёжа, локти 45°", 0, "pectoralis-sternal"],
    ["Жим гантелей на скамье 45 градусов", 45, "pectoralis-clavicular"],
    ["Жим гантелей 32,5°", 32.5, "pectoralis-clavicular"],
    ["Жим штанги лёжа 60°", 60, "deltoid-anterior"],
    ["Dumbbell press at 60 degrees", 60, "deltoid-anterior"],
  ] as const) {
    const result = agent.resolveOffline({ queryText });
    assert.equal(result.descriptor.geometry.benchAngleDeg, angle, queryText);
    assert.ok(result.solved.primaryMuscles.includes(primary), queryText);
    assert.ok(BiomechanicalMuscleAgent.exerciseMarking(result), queryText);
  }
  for (const queryText of ["Жим гантелей 30 кг", "Жим штанги лёжа 135°", "Жим гантелей 30° или 60°", "Жим гантелей 30–45°"]) {
    const pending = agent.resolveOffline({ queryText });
    assert.equal(pending.clarifyingQuestions[0]?.param, "benchAngleDeg", queryText);
    assert.equal(BiomechanicalMuscleAgent.exerciseMarking(pending), null);
  }
  const french = agent.resolveOffline({ queryText: "Французский жим лёжа" });
  assert.deepEqual(french.solved.primaryMuscles, ["triceps-brachii"]);
});

test("an explicit row elbow angle changes the model and a torso angle does not answer the elbow question", () => {
  const tucked = agent.resolveOffline({ queryText: "Тяга горизонтальная, локти 5°" });
  const wide = agent.resolveOffline({ queryText: "Тяга горизонтальная, локти 75°" });
  assert.equal(tucked.descriptor.geometry.shoulderPlaneDeg, 5);
  assert.equal(wide.descriptor.geometry.shoulderPlaneDeg, 75);
  assert.ok(tucked.solved.primaryMuscles.includes("latissimus-dorsi"));
  assert.ok(wide.solved.primaryMuscles.includes("deltoid-posterior"));
  const body = agent.resolveOffline({ queryText: "Тяга горизонтальная, наклон корпуса 75°" });
  assert.equal(body.clarifyingQuestions[0]?.param, "shoulderPlaneDeg");
  assert.equal(BiomechanicalMuscleAgent.exerciseMarking(body), null);
});
