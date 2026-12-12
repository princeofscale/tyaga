import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { DEFAULT_THEME, THEMES } from "../src/lib/theme";

const css = readFileSync(new URL("../src/styles/tokens.css", import.meta.url), "utf8");
const surfaces = ["bg", "bg-elevated", "surface", "surface-2", "surface-3"];

function token(name: string): string {
  const match = css.match(new RegExp(`--${name}:\\s*(#[0-9a-f]{6});`, "i"));
  assert.ok(match, `Нет цвета --${name} в токенах темы`);
  return match[1];
}

// WCAG 2.2: линеаризуем каждый канал sRGB до вычисления относительной яркости.
function luminance(hex: string): number {
  assert.match(hex, /^#[0-9a-f]{6}$/i);
  const [r, g, b] = [1, 3, 5].map((start) => {
    const c = parseInt(hex.slice(start, start + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function check(fg: string, bg: string, label: string, minimum = 4.5) {
  const a = luminance(fg);
  const b = luminance(bg);
  const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
  assert.ok(ratio >= minimum, `${label}: ${fg} на ${bg} — ${ratio.toFixed(3)}:1, нужно ≥ ${minimum}:1`);
  return ratio;
}

test("До применения настроек CSS использует те же цвета, что и тема по умолчанию", () => {
  const theme = THEMES.find((t) => t.id === DEFAULT_THEME)!;
  assert.equal(token("accent"), theme.accent);
  assert.equal(token("accent-hover"), theme.accentHover);
  assert.equal(token("on-accent"), theme.onAccent);
});

test("Основной и второстепенный текст читается на всех тёмных поверхностях, включая вторичные кнопки", (t) => {
  const secondary = [];
  for (const surface of surfaces) {
    check(token("text"), token(surface), `--text на --${surface}`, 7);
    for (const text of ["text-soft", "muted", "faint"]) {
      secondary.push(check(token(text), token(surface), `--${text} на --${surface}`));
    }
  }
  check(token("bg"), token("danger"), "Кнопка удаления");
  t.diagnostic(`Минимум для второстепенного текста: ${Math.min(...secondary).toFixed(2)}:1`);
});

for (const theme of THEMES) {
  test(`${theme.name}: цветной текст и подписи кнопок, включая hover`, (t) => {
    const buttons = [];
    const accents = [];
    for (const color of [theme.accent, theme.accentHover]) {
      buttons.push(check(theme.onAccent, color, "Текст на кнопке", 7));
      for (const surface of surfaces) {
        accents.push(check(color, token(surface), `Акцент на --${surface}`));
      }
    }
    t.diagnostic(`Минимум: акцент ${Math.min(...accents).toFixed(2)}:1, кнопки ${Math.min(...buttons).toFixed(2)}:1`);
  });
}
