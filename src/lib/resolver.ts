import { BOARDS } from '../data/boards.js';
import { SENSORS } from '../data/sensors.js';
import type { BoardSpec, ComponentSpec } from '../types.js';

function normalizeQuery(input: string): string {
  return input
    .toLowerCase()
    .trim()
    .replace(/[()_,/]+/g, ' ')
    .replace(/\s+/g, ' ');
}

function compactQuery(input: string): string {
  return normalizeQuery(input).replace(/[\s-]+/g, '');
}

export function resolveBoard(query: string): BoardSpec | undefined {
  const norm = normalizeQuery(query);
  const compact = compactQuery(query);
  if (!norm) return undefined;

  // 1. Exact ID, name, or alias match
  for (const board of BOARDS) {
    if (
      normalizeQuery(board.id) === norm ||
      normalizeQuery(board.name) === norm ||
      board.aliases.some((alias) => normalizeQuery(alias) === norm)
    ) {
      return board;
    }
  }

  // 2. Compact alphanumeric match (handles e.g. "esp-32", "stm32_f103", "uno r3")
  for (const board of BOARDS) {
    if (
      compactQuery(board.id) === compact ||
      compactQuery(board.name) === compact ||
      board.aliases.some((alias) => compactQuery(alias) === compact)
    ) {
      return board;
    }
  }

  // 3. Unique substring match on longer queries (avoid matching vague 1-2 char inputs)
  if (norm.length >= 3) {
    const partialMatches = BOARDS.filter(
      (board) =>
        normalizeQuery(board.name).includes(norm) ||
        compactQuery(board.name).includes(compact) ||
        board.aliases.some((alias) => normalizeQuery(alias).includes(norm) || norm.includes(normalizeQuery(alias)))
    );
    if (partialMatches.length === 1) {
      return partialMatches[0];
    }
  }

  return undefined;
}

export function resolveComponent(query: string): ComponentSpec | undefined {
  const norm = normalizeQuery(query);
  const compact = compactQuery(query);
  if (!norm) return undefined;

  // 1. Exact ID, name, or alias match
  for (const sensor of SENSORS) {
    if (
      normalizeQuery(sensor.id) === norm ||
      normalizeQuery(sensor.name) === norm ||
      sensor.aliases.some((alias) => normalizeQuery(alias) === norm)
    ) {
      return sensor;
    }
  }

  // 2. Compact match (handles e.g. "hcsr04", "mpu-6050", "neo6m", "ssd 1306")
  for (const sensor of SENSORS) {
    if (
      compactQuery(sensor.id) === compact ||
      compactQuery(sensor.name) === compact ||
      sensor.aliases.some((alias) => compactQuery(alias) === compact)
    ) {
      return sensor;
    }
  }

  // 3. Unique substring match on longer queries
  if (norm.length >= 3) {
    const partialMatches = SENSORS.filter(
      (sensor) =>
        normalizeQuery(sensor.name).includes(norm) ||
        compactQuery(sensor.name).includes(compact) ||
        sensor.aliases.some((alias) => compactQuery(alias).includes(compact) || (compact.length >= 4 && compact.includes(compactQuery(alias))))
    );
    if (partialMatches.length === 1) {
      return partialMatches[0];
    }
  }

  return undefined;
}

export function listSupportedBoards(): string[] {
  return BOARDS.map((b) => b.name);
}

export function listSupportedComponents(): string[] {
  return SENSORS.map((s) => s.name);
}

export function isPinFiveVoltTolerant(board: BoardSpec, pin: string): boolean {
  if (board.fiveVoltTolerantPins === 'all') return true;
  if (board.fiveVoltTolerantPins === 'none') return false;
  const normalizedPin = pin.toUpperCase().split(' ')[0] ?? pin.toUpperCase();
  return board.fiveVoltTolerantPins.some((p) => p.toUpperCase() === normalizedPin);
}
