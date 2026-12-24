import { LOW_QUESTIONS } from './questions-low.js';
import { MID_QUESTIONS } from './questions-mid.js';
import { HIGH_QUESTIONS } from './questions-high.js';

// 88 道原创分级阅读题（150L–1455L，严格每 15L 一档；A/B/C/D 分布均等）。
export const QUESTIONS = [...LOW_QUESTIONS, ...MID_QUESTIONS, ...HIGH_QUESTIONS];
