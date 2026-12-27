import test from 'node:test';
import assert from 'node:assert/strict';
import { QUESTIONS } from '../src/data/questions.js';
import {
  INITIAL_STEP,
  MIN_STEP,
  STABLE_RANGE,
  STABLE_WINDOW,
  START_LEVELS,
  countSyllables,
  createAdaptiveState,
  estimateLexile,
  estimateTextLexile,
  formatLexile,
  getLexileProfile,
  getStabilityMetrics,
  pickNextQuestion,
  stepAdaptiveState,
} from '../src/lib/lexile.js';

test('题库完整：176 题、ID 与标题唯一、每 15L 双平行题且 A/B/C/D 均等分布', () => {
  assert.equal(QUESTIONS.length, 176);
  const ids = new Set();
  const titles = new Set();
  const levelCounts = new Map();
  const answerCounts = [0, 0, 0, 0];

  for (const q of QUESTIONS) {
    assert.ok(!ids.has(q.id), `重复题目 ID: ${q.id}`);
    assert.ok(!titles.has(q.title), `重复题目标题: ${q.title}`);
    ids.add(q.id);
    titles.add(q.title);
    levelCounts.set(q.lexile, (levelCounts.get(q.lexile) || 0) + 1);
    assert.equal(q.options.length, 4, `${q.id} 选项数应为 4`);
    assert.ok(q.answer >= 0 && q.answer <= 3, `${q.id} 答案索引越界`);
    assert.ok(q.passage.trim().length > 30, `${q.id} 短文过短`);
    assert.ok(q.explanation.trim().length > 5, `${q.id} 缺少解析`);
    answerCounts[q.answer] += 1;
  }

  const levels = [...levelCounts.keys()].sort((a, b) => a - b);
  assert.equal(levels.length, 88, '应覆盖 88 个难度档位');
  for (let i = 0; i < levels.length; i += 1) {
    assert.equal(levelCounts.get(levels[i]), 2, `${levels[i]}L 应有 2 道平行题`);
    if (i > 0) {
      assert.equal(levels[i] - levels[i - 1], 15, `难度间距不为 15L: ${levels[i]}`);
    }
  }

  for (const count of answerCounts) {
    assert.equal(count, QUESTIONS.length / 4, 'ABCD 正确选项数量应均等');
  }
});

test('选项长度无偏差：最长与最短答案占比均衡且均长比接近 1.0', () => {
  let strictLongest = 0;
  let strictShortest = 0;
  let ansSum = 0;
  let distSum = 0;
  for (const q of QUESTIONS) {
    const lens = q.options.map((o) => o.trim().length);
    const al = lens[q.answer];
    const maxL = Math.max(...lens);
    const minL = Math.min(...lens);
    const others = lens.filter((_, i) => i !== q.answer);
    ansSum += al;
    distSum += others.reduce((a, b) => a + b, 0) / 3;
    if (al === maxL && lens.filter((x) => x === maxL).length === 1) strictLongest += 1;
    if (al === minL && lens.filter((x) => x === minL).length === 1) strictShortest += 1;
  }
  const ratio = ansSum / distSum;
  assert.ok(
    strictLongest <= QUESTIONS.length * 0.3,
    `最长选项为答案的比例过高: ${strictLongest}/${QUESTIONS.length}`
  );
  assert.ok(
    strictShortest <= QUESTIONS.length * 0.32,
    `最短选项为答案的比例过高: ${strictShortest}/${QUESTIONS.length}`
  );
  assert.ok(ratio >= 0.94 && ratio <= 1.05, `答案/干扰项均长比失衡: ${ratio.toFixed(3)}`);
});

test('防重复选题：优先抽选近期未做过的同档平行题', () => {
  const pairAt645 = QUESTIONS.filter((q) => q.lexile === 645);
  assert.equal(pairAt645.length, 2);
  for (let i = 0; i < 20; i += 1) {
    const picked = pickNextQuestion(QUESTIONS, [], 645, [pairAt645[0].id]);
    assert.equal(picked.id, pairAt645[1].id, '同档位一题已见时应稳定优先选另一道平行题');
  }
  const nearFallback = pickNextQuestion(
    QUESTIONS,
    [],
    645,
    pairAt645.map((q) => q.id)
  );
  assert.ok(
    Math.abs(nearFallback.lexile - 645) === 15 && !pairAt645.some((q) => q.id === nearFallback.id),
    '同档两题都已见时应回退到 ±15L 邻近未见题'
  );
});

test('二分步长自适应：对升错降、方向反转折半并支持连对跳出', () => {
  let state = createAdaptiveState(640);
  assert.equal(state.step, INITIAL_STEP);

  // 首题答对：难度上调 +280L
  state = stepAdaptiveState(state, 645, true);
  assert.equal(state.halved, false);
  assert.equal(state.lastDelta, 280);
  assert.equal(state.target, 925);

  // 第二题答错：方向反转，步长折半至 140L，难度下调 -140L
  state = stepAdaptiveState(state, 930, false);
  assert.equal(state.halved, true);
  assert.equal(state.step, 140);
  assert.equal(state.lastDelta, -140);
  assert.equal(state.target, 790);

  // 第三题答对：再次反转，步长折半至 70L
  state = stepAdaptiveState(state, 795, true);
  assert.equal(state.halved, true);
  assert.equal(state.step, 70);
  assert.equal(state.target, 865);

  // 第四题再答对（同向连续 2 次）：适度放大步长以便跳出低估区
  state = stepAdaptiveState(state, 870, true);
  assert.equal(state.halved, false);
  assert.ok(state.step > 70, `同向连对应放大步长，实得 ${state.step}`);
  assert.ok(state.step >= MIN_STEP);
});

test('难度梯度校准：各蓝思桶平均句长与平均音节严格随难度递增', () => {
  assert.equal(STABLE_WINDOW, 7, '稳定判定窗口应为 7 题');
  const buckets = [
    [150, 449],
    [450, 749],
    [750, 1049],
    [1050, 1455],
  ];
  const metrics = buckets.map(([lo, hi]) => {
    const items = QUESTIONS.filter((q) => q.lexile >= lo && q.lexile <= hi);
    let aslSum = 0;
    let aswSum = 0;
    for (const q of items) {
      const words = q.passage.match(/[A-Za-z]+(?:['’-][A-Za-z]+)*/g) || [];
      const masked = q.passage.replace(/(\d)\.(\d)/g, '$1_$2');
      const sents = (masked.match(/[^.!?\n]+[.!?\n]*/g) || [masked]).filter((s) => /[A-Za-z]{2,}/.test(s)).length || 1;
      aslSum += words.length / sents;
      aswSum += words.reduce((sum, w) => sum + countSyllables(w), 0) / words.length;
    }
    return { range: `${lo}-${hi}`, asl: aslSum / items.length, asw: aswSum / items.length };
  });

  for (let i = 1; i < metrics.length; i += 1) {
    assert.ok(
      metrics[i].asl > metrics[i - 1].asl + 2,
      `平均句长未显著递增: ${metrics[i - 1].range}(${metrics[i - 1].asl.toFixed(1)}) vs ${metrics[i].range}(${metrics[i].asl.toFixed(1)})`
    );
    assert.ok(
      metrics[i].asw > metrics[i - 1].asw + 0.1,
      `平均音节未显著递增: ${metrics[i - 1].range}(${metrics[i - 1].asw.toFixed(2)}) vs ${metrics[i].range}(${metrics[i].asw.toFixed(2)})`
    );
  }
  assert.ok(metrics[0].asl <= 7.0, `低阶 150-449L 平均句长应保持短句 (≤7)，实得 ${metrics[0].asl.toFixed(1)}`);
});

test('模拟真实考生（820L 与全对顶格）均可在无重复前提下达成连续 7 题稳定', () => {
  const simulate = (isCorrectFn, startTheta = 640) => {
    let state = createAdaptiveState(startTheta);
    const answered = [];
    for (let i = 0; i < 30; i += 1) {
      const q = pickNextQuestion(QUESTIONS, answered.map((item) => item.id), state.target);
      assert.ok(q, '题库不应在达成稳定前耗尽');
      const correct = isCorrectFn(q.lexile);
      state = stepAdaptiveState(state, q.lexile, correct);
      answered.push({ id: q.id, lexile: q.lexile, correct });
      const stab = getStabilityMetrics(answered);
      if (stab.isStable) {
        return { answered, stab };
      }
    }
    return { answered, stab: getStabilityMetrics(answered) };
  };

  const mid = simulate((lexile) => lexile <= 820, 640);
  assert.equal(mid.stab.isStable, true, '820L 模拟考生应达成 7 题稳定');
  assert.ok(mid.stab.count >= STABLE_WINDOW);
  assert.ok(mid.stab.spread <= STABLE_RANGE);
  assert.equal(new Set(mid.answered.map((item) => item.id)).size, mid.answered.length);

  const top = simulate(() => true, 640);
  assert.equal(top.stab.isStable, true, '全对考生也应在顶格区间无重复达成 7 题稳定');
  assert.ok(top.stab.min >= 1275);

  const bottom = simulate(() => false, 640);
  assert.equal(bottom.stab.isStable, true, '全错考生也应在底格区间无重复达成 7 题稳定');
  assert.ok(bottom.stab.max <= 330);
});

test('EAP 蓝思值估计具备单调性且随作答数增加收敛', () => {
  const allWrong = QUESTIONS.slice(0, 6).map((q) => ({ lexile: q.lexile, correct: false }));
  const mixed = [
    { lexile: 585, correct: true },
    { lexile: 690, correct: true },
    { lexile: 780, correct: false },
    { lexile: 735, correct: true },
    { lexile: 825, correct: false },
    { lexile: 780, correct: false },
  ];
  const allRight = QUESTIONS.slice(-6).map((q) => ({ lexile: q.lexile, correct: true }));

  const lowEst = estimateLexile(allWrong, 640);
  const midEst = estimateLexile(mixed, 640);
  const highEst = estimateLexile(allRight, 640);

  assert.ok(lowEst.lexile < midEst.lexile);
  assert.ok(midEst.lexile < highEst.lexile);
  assert.ok(midEst.low <= midEst.lexile && midEst.lexile <= midEst.high);

  const twoAnswers = estimateLexile(mixed.slice(0, 2), 640);
  const fullTen = estimateLexile([...mixed, ...mixed.slice(0, 4)], 640);
  assert.ok(fullTen.se < twoAnswers.se, '答题越多后验标准误应当越小');
});

test('格式化、等级映射与英文文本估算区分简单、科普与学术文本', () => {
  assert.equal(formatLexile(780), '780L');
  assert.equal(formatLexile(-20), 'BR20L');
  assert.equal(getLexileProfile(250).cefr, 'A1');
  assert.ok(START_LEVELS.length >= 3);

  assert.equal(estimateTextLexile('hi there'), null);

  const easy = estimateTextLexile(
    'The dog ran to the red ball. Ben laughed and picked it up. It was a sunny day in the park.'
  );
  const science = estimateTextLexile(
    'Coral reefs cover less than one percent of the ocean floor, yet they shelter nearly a quarter of all marine species. Tiny polyps build limestone skeletons over decades, creating complex underwater cities that protect coastlines from heavy storm waves.'
  );
  const hard = estimateTextLexile(
    'Contemporary epistemological frameworks emphasize probabilistic calibration over rhetorical certainty, particularly when forecasters confront structurally ambiguous evidence across interdependent institutional systems.'
  );
  assert.ok(easy && science && hard);
  assert.ok(easy.lexile < science.lexile && science.lexile < hard.lexile);
  assert.ok(science.lexile >= 900 && science.lexile <= 1250, `科普文预期落在中阶偏高区间，实得 ${science.lexile}`);
  assert.ok(hard.lexile > easy.lexile + 700, `预期学术文本显著高于简单文本: ${easy.lexile} vs ${hard.lexile}`);
  assert.equal(hard.fkLabel, 'G16+');
});
