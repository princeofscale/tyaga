(() => {
  const afterPaint = (name, select) => {
    const check = () => {
      const element = select();
      const rect = element?.getBoundingClientRect();
      if (!element || !rect || rect.width <= 0 || rect.height <= 0 || rect.top >= innerHeight || rect.bottom < 0 ||
        !element.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) return requestAnimationFrame(check);
      requestAnimationFrame(() => { performance.mark(name); });
    };
    requestAnimationFrame(check);
  };
  afterPaint("today", () => document.querySelector(".training-hero .plan-start:not(:disabled)"));
  document.addEventListener("click", event => {
    const button = event.target.closest("button");
    if (button?.textContent?.trim() !== "Прогресс") return;
    performance.mark("tap");
    afterPaint("chart", () => document.querySelector(".weekly-trend-bars"));
  }, true);
  document.addEventListener("input", event => {
    const input = event.target;
    if (input.value !== "становая тяга со штангой") return;
    performance.mark("query");
    afterPaint("result", () => {
      const first = document.querySelector(".exlib-card");
      return first?.getAttribute("data-exercise-id") === "deadlift-bar" ? first : null;
    });
  }, true);
})();
