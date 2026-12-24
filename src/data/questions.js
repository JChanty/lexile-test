import { LOW_QUESTIONS } from './questions-low.js';
import { LOW_QUESTIONS_B } from './questions-low-b.js';
import { MID_QUESTIONS } from './questions-mid.js';
import { MID_QUESTIONS_B } from './questions-mid-b.js';
import { HIGH_QUESTIONS } from './questions-high.js';
import { HIGH_QUESTIONS_B } from './questions-high-b.js';

// 176 道原创分级阅读题（150L–1455L，每 15L 一档各 2 道平行题；A/B/C/D 各 44 题）。
export const QUESTIONS = [
  ...LOW_QUESTIONS,
  ...LOW_QUESTIONS_B,
  ...MID_QUESTIONS,
  ...MID_QUESTIONS_B,
  ...HIGH_QUESTIONS,
  ...HIGH_QUESTIONS_B,
].sort((a, b) => a.lexile - b.lexile || a.id.localeCompare(b.id));
