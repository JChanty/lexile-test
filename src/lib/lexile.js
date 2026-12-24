// 自适应蓝思值估算与英文文本难度评估纯逻辑（无框架依赖，便于单测）。

export const STABLE_WINDOW = 7;
export const STABLE_RANGE = 180;
export const MAX_QUESTIONS = 30;
export const MIN_MANUAL_FINISH = 9;
export const INITIAL_STEP = 280;
export const MIN_STEP = 30;
export const QUESTION_MIN = 150;
export const QUESTION_MAX = 1455;
export const SCALE_MIN = 100;
export const SCALE_MAX = 1550;
const GRID_STEP = 10;
// 1PL Rasch 尺度参数：当能力值高于题目难度约 180L 时答对概率约为 75%（贴近官方阅读理解定义）。
const RASCH_SCALE = 180 / Math.log(3);
const PRIOR_SD = 560;

export const START_LEVELS = [
  { id: 'starter', label: '入门起步', range: '200L–450L', desc: '能读简单对话与日常短句', startTheta: 320 },
  { id: 'developing', label: '进阶成长', range: '450L–800L', desc: '小学高年级至初中阅读水平', startTheta: 640 },
  { id: 'fluent', label: '流畅阅读', range: '800L–1150L', desc: '高中、四级至六级左右', startTheta: 960 },
  { id: 'advanced', label: '学术精通', range: '1150L+', desc: '大学英文原刊与学术著作', startTheta: 1240 },
];

export const LEVEL_BANDS = [
  {
    max: 300,
    title: '启蒙读者',
    usGrade: 'K – G1',
    cefr: 'A1',
    cnRef: '小学低年级',
    books: ['Frog and Toad Are Friends', 'Elephant & Piggie', 'Biscuit Series'],
    tip: '适合高频日常词绘本与桥梁书，先培养连续阅读语感。',
  },
  {
    max: 550,
    title: '基础读者',
    usGrade: 'G1 – G3',
    cefr: 'A1+ – A2',
    cnRef: '小学高年级',
    books: ['Magic Tree House (240–590L)', 'Nate the Great', 'Mercy Watson'],
    tip: '可从图少字多的初级章节书入手，重点掌握时间与因果连接词。',
  },
  {
    max: 800,
    title: '成长读者',
    usGrade: 'G3 – G5',
    cefr: 'A2+ – B1',
    cnRef: '初中阶段',
    books: ["Charlotte's Web (680L)", 'The Giver (760L)', 'Matilda'],
    tip: '适合经典儿童文学与轻科普，尝试根据上下文猜词而不是逐词查字典。',
  },
  {
    max: 1050,
    title: '独立读者',
    usGrade: 'G5 – G8',
    cefr: 'B1+ – B2',
    cnRef: '高中 / CET-4',
    books: ['Harry Potter Series (880L+)', 'The Secret Garden', 'Holes'],
    tip: '能稳定理解较长复合句，适合转向青少年小说与主流新闻特写。',
  },
  {
    max: 1250,
    title: '高阶读者',
    usGrade: 'G8 – G11',
    cefr: 'B2+ – C1',
    cnRef: 'CET-6 / 雅思 6.5–7',
    books: ['1984 (1090L)', 'Animal Farm', 'The Catcher in the Rye'],
    tip: '具备较强的推断与主旨把握能力，可挑战深度社科读物与原版小说。',
  },
  {
    max: Infinity,
    title: '学术读者',
    usGrade: 'G12 – 大学',
    cefr: 'C1 – C2',
    cnRef: '专八 / 雅思 7.5+',
    books: ['Sapiens', 'The Economist (Essays)', 'Thinking, Fast and Slow'],
    tip: '可流畅驾驭高密度论证与抽象表达，建议精读长评、论文与经典非虚构。',
  },
];

function sigmoid(x) {
  if (x >= 0) {
    const z = Math.exp(-x);
    return 1 / (1 + z);
  }
  const z = Math.exp(x);
  return z / (1 + z);
}

export function formatLexile(value) {
  const rounded = Math.round(value);
  return rounded <= 0 ? `BR${Math.abs(rounded)}L` : `${rounded}L`;
}

/**
 * 基于 1PL Rasch 网格后验（EAP）估算能力值与标准误。
 * @param {Array<{ lexile: number, correct: boolean }>} responses
 * @param {number} priorMean
 */
export function estimateLexile(responses, priorMean = 640) {
  const grid = [];
  for (let t = SCALE_MIN; t <= SCALE_MAX; t += GRID_STEP) {
    let logPost = -((t - priorMean) ** 2) / (2 * PRIOR_SD ** 2);
    for (const r of responses) {
      const p = sigmoid((t - r.lexile) / RASCH_SCALE);
      logPost += Math.log(r.correct ? Math.max(p, 1e-9) : Math.max(1 - p, 1e-9));
    }
    grid.push({ t, logPost });
  }

  let maxLog = -Infinity;
  for (const g of grid) {
    if (g.logPost > maxLog) maxLog = g.logPost;
  }

  let weightSum = 0;
  let meanSum = 0;
  const weights = grid.map((g) => {
    const w = Math.exp(g.logPost - maxLog);
    weightSum += w;
    meanSum += w * g.t;
    return w;
  });

  const mean = meanSum / weightSum;
  let varSum = 0;
  for (let i = 0; i < grid.length; i += 1) {
    varSum += weights[i] * (grid[i].t - mean) ** 2;
  }
  const se = Math.sqrt(varSum / weightSum);
  const rounded = Math.round(mean / 10) * 10;
  const roundedSe = Math.max(40, Math.round(se / 10) * 10);

  return {
    lexile: rounded,
    se: roundedSe,
    low: Math.max(SCALE_MIN, rounded - roundedSe),
    high: Math.min(SCALE_MAX, rounded + roundedSe),
  };
}

/**
 * 创建二分自适应状态：答对加难度、答错减难度，方向反转时步长折半。
 */
export function createAdaptiveState(startTheta) {
  return {
    target: startTheta,
    step: INITIAL_STEP,
    lastCorrect: null,
    streak: 0,
    reversals: 0,
    lastDelta: 0,
    halved: false,
  };
}

export function stepAdaptiveState(state, questionLexile, correct) {
  const halved = state.lastCorrect !== null && correct !== state.lastCorrect;
  let nextStep = state.step;
  let streak = state.streak + 1;
  let reversals = state.reversals;

  if (halved) {
    nextStep = Math.max(MIN_STEP, Math.round((state.step * 0.5) / 10) * 10);
    reversals += 1;
    streak = 1;
  } else if (reversals > 0 && streak >= 2) {
    // 连续同向作答 2 次以上时适度放大步长，避免偶发失误将搜索锁在偏低/偏高区间。
    nextStep = Math.min(200, Math.round((state.step * 1.4) / 10) * 10);
  }

  const lastDelta = correct ? nextStep : -nextStep;
  const target = Math.min(QUESTION_MAX, Math.max(QUESTION_MIN, questionLexile + lastDelta));

  return {
    target,
    step: nextStep,
    lastCorrect: correct,
    streak,
    reversals,
    lastDelta,
    halved,
  };
}

/**
 * 从末尾向前统计连续维持在 STABLE_RANGE（180L）极差内的题数。
 */
export function getStabilityMetrics(responses) {
  if (!responses.length) {
    return { count: 0, min: null, max: null, spread: 0, isStable: false, startIndex: 0 };
  }

  let min = responses[responses.length - 1].lexile;
  let max = min;
  let count = 1;
  let startIndex = responses.length - 1;

  for (let i = responses.length - 2; i >= 0; i -= 1) {
    const val = responses[i].lexile;
    const nextMin = Math.min(min, val);
    const nextMax = Math.max(max, val);
    if (nextMax - nextMin > STABLE_RANGE) break;
    min = nextMin;
    max = nextMax;
    count += 1;
    startIndex = i;
  }

  return {
    count,
    min,
    max,
    spread: max - min,
    isStable: count >= STABLE_WINDOW,
    startIndex,
  };
}

/**
 * 选取未答题目中难度最贴近目标的题目；在距离相差 ≤15L 内优先避开近期已做题并随机抽选。
 */
export function pickNextQuestion(questions, answeredIds, targetLexile, seenIds = []) {
  const answered = answeredIds instanceof Set ? answeredIds : new Set(answeredIds);
  const seen = seenIds instanceof Set ? seenIds : new Set(seenIds);
  const available = questions.filter((q) => !answered.has(q.id));
  if (!available.length) return null;

  let minDist = Infinity;
  for (const q of available) {
    const dist = Math.abs(q.lexile - targetLexile);
    if (dist < minDist) minDist = dist;
  }

  // 优先级：同距未见 > ±15L 邻近未见 > 同距已见，兼顾精确难度与重测不撞题。
  const exactPool = available.filter((q) => Math.abs(q.lexile - targetLexile) === minDist);
  const unseenExact = exactPool.filter((q) => !seen.has(q.id));
  const unseenNear = available.filter(
    (q) => !seen.has(q.id) && Math.abs(q.lexile - targetLexile) <= minDist + 15
  );
  const pool = unseenExact.length ? unseenExact : unseenNear.length ? unseenNear : exactPool;
  return pool[Math.floor(Math.random() * pool.length)];
}

export function getLexileProfile(lexile) {
  return LEVEL_BANDS.find((band) => lexile <= band.max) || LEVEL_BANDS[LEVEL_BANDS.length - 1];
}

export function countSyllables(rawWord) {
  const word = rawWord.toLowerCase().replace(/[^a-z]/g, '');
  if (!word) return 0;
  if (word.length <= 3) return 1;
  const cleaned = word.replace(/(?:[^laeiouy]es|ed|[^laeiouy]e)$/, '').replace(/^y/, '');
  const groups = cleaned.match(/[aeiouy]{1,2}/g);
  return Math.max(1, groups ? groups.length : 1);
}

const FK_TO_LEXILE = [
  [0, 100],
  [2, 350],
  [4, 580],
  [6, 790],
  [8, 940],
  [10, 1060],
  [12, 1180],
  [16, 1380],
  [22, 1520],
];

function mapFkToLexile(fkGrade) {
  if (fkGrade <= FK_TO_LEXILE[0][0]) return FK_TO_LEXILE[0][1];
  for (let i = 1; i < FK_TO_LEXILE.length; i += 1) {
    const [g1, l1] = FK_TO_LEXILE[i - 1];
    const [g2, l2] = FK_TO_LEXILE[i];
    if (fkGrade <= g2) {
      return l1 + ((fkGrade - g1) / (g2 - g1)) * (l2 - l1);
    }
  }
  return FK_TO_LEXILE[FK_TO_LEXILE.length - 1][1];
}

/**
 * 基于句均词长与平均音节密度的英文文本难度参考估算。
 */
export function estimateTextLexile(rawText) {
  const text = (rawText || '').trim();
  const words = text.match(/[A-Za-z]+(?:['’-][A-Za-z]+)*/g) || [];
  if (words.length < 5) {
    return null;
  }

  const masked = text.replace(/(\d)\.(\d)/g, '$1_$2');
  const sentenceMatches = masked.match(/[^.!?\n]+[.!?\n]*/g) || [masked];
  const sentences = sentenceMatches.filter((s) => /[A-Za-z]{2,}/.test(s)).length || 1;
  const syllables = words.reduce((sum, w) => sum + countSyllables(w), 0);
  const asl = words.length / sentences;
  const asw = syllables / words.length;
  const fkGrade = Math.max(0, 0.39 * asl + 11.8 * asw - 15.59);

  // 通过 FK 年级查表插值映射到蓝思参考区间，避免重复加权句长导致科普文本虚高。
  const lexile = Math.min(1600, Math.max(100, Math.round(mapFkToLexile(fkGrade) / 10) * 10));
  const spread = words.length < 40 ? 110 : 75;

  return {
    lexile,
    low: Math.max(100, lexile - spread),
    high: Math.min(1600, lexile + spread),
    words: words.length,
    sentences,
    avgSentenceLength: Number(asl.toFixed(1)),
    avgSyllables: Number(asw.toFixed(2)),
    fkGrade: Number(fkGrade.toFixed(1)),
    fkLabel: fkGrade > 16 ? 'G16+' : `G${fkGrade.toFixed(1)}`,
    profile: getLexileProfile(lexile),
  };
}
