'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { QUESTIONS } from '../data/questions';
import {
  MAX_QUESTIONS,
  MIN_MANUAL_FINISH,
  QUESTION_MAX,
  QUESTION_MIN,
  SCALE_MAX,
  SCALE_MIN,
  STABLE_RANGE,
  STABLE_WINDOW,
  START_LEVELS,
  createAdaptiveState,
  estimateLexile,
  estimateTextLexile,
  formatLexile,
  getLexileProfile,
  getStabilityMetrics,
  pickNextQuestion,
  stepAdaptiveState,
} from '../lib/lexile';

const OPTION_KEYS = ['A', 'B', 'C', 'D'];
const HISTORY_KEY = 'lexile_lab_history_v2';
const SEEN_KEY = 'lexile_lab_seen_v1';
const TIER_LABELS = ['启蒙', '基础', '成长', '独立', '高阶', '学术'];

const TEXT_SAMPLES = [
  {
    label: '入门故事',
    text: 'Lily has a small gray cat named Milo. Every morning, Milo sits by the sunny door and waits for breakfast. Lily fills his blue bowl with warm milk and laughs when he taps her shoe.',
  },
  {
    label: '科普短文',
    text: 'Coral reefs cover less than one percent of the ocean floor, yet they shelter nearly a quarter of all marine species. Tiny polyps build limestone skeletons over decades, creating complex underwater cities that protect coastlines from heavy storm waves.',
  },
  {
    label: '学术评论',
    text: 'Although quantitative metrics lend institutional decision-making an aura of impartiality, overreliance on easily tabulated proxies frequently displaces nuanced qualitative judgment and incentivizes short-term optimization at the expense of durable structural reform.',
  },
];

const REASON_LABELS = {
  stable: `连续 ${STABLE_WINDOW} 题稳定测定`,
  max: `已达 ${MAX_QUESTIONS} 题估算`,
  manual: '提前结算估算',
  exhausted: '题库已测完估算',
};

function toScalePercent(value) {
  const clamped = Math.min(SCALE_MAX, Math.max(SCALE_MIN, value));
  return ((clamped - SCALE_MIN) / (SCALE_MAX - SCALE_MIN)) * 100;
}

function BrandIcon() {
  return (
    <span className="brand-icon" aria-hidden="true">
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" />
        <path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z" />
        <path d="M9 8h6M9 12h4" />
      </svg>
    </span>
  );
}

function LexileScale({ lexile, low, high, showTiers = false }) {
  const left = toScalePercent(low);
  const right = toScalePercent(high);
  const center = toScalePercent(lexile);

  return (
    <div className="scale-wrap" aria-label={`蓝思值参考位置 ${formatLexile(lexile)}`}>
      <div className="scale-bar">
        <div
          className="scale-band"
          style={{ left: `${left}%`, width: `${Math.max(2, right - left)}%` }}
        />
        <div
          className="scale-marker"
          style={{ left: `clamp(9px, ${center}%, calc(100% - 9px))` }}
        />
      </div>
      <div className="scale-ticks">
        <span>100L</span>
        <span>450L</span>
        <span>800L</span>
        <span>1150L</span>
        <span>1550L+</span>
      </div>
      {showTiers && (
        <div className="scale-tiers">
          {TIER_LABELS.map((tier) => (
            <span key={tier}>{tier}</span>
          ))}
        </div>
      )}
    </div>
  );
}

function ConvergenceChart({ responses, stability, previewTarget = null, compact = false }) {
  const width = compact ? 560 : 680;
  const height = compact ? 156 : 220;
  const padL = compact ? 52 : 50;
  const padR = compact ? 16 : 20;
  const padT = compact ? 14 : 22;
  const padB = compact ? 26 : 30;
  const innerW = width - padL - padR;
  const innerH = height - padT - padB;
  const yMin = 100;
  const yMax = 1520;
  const labelSize = compact ? 13 : 12;
  const tickSize = compact ? 12 : 11;
  const nodeR = compact ? 5.8 : 5.4;

  const totalSlots = Math.max(
    compact ? 12 : 10,
    responses.length + (previewTarget !== null ? 1 : 0)
  );
  const xOf = (idx) => {
    if (totalSlots <= 1) return padL + innerW / 2;
    return padL + (idx / (totalSlots - 1)) * innerW;
  };
  const yOf = (val) => {
    const clamped = Math.min(yMax, Math.max(yMin, val));
    return padT + (1 - (clamped - yMin) / (yMax - yMin)) * innerH;
  };

  const gridValues = compact ? [200, 800, 1400] : [200, 500, 800, 1100, 1400];
  const linePoints = responses.map((r, i) => `${xOf(i).toFixed(1)},${yOf(r.lexile).toFixed(1)}`).join(' ');
  const showBand = stability && stability.count >= 2 && stability.min !== null;
  const bandX1 = showBand ? xOf(stability.startIndex) : 0;
  const bandX2 = showBand ? xOf(responses.length - 1) : 0;
  const bandY1 = showBand ? yOf(stability.max) : 0;
  const bandY2 = showBand ? yOf(stability.min) : 0;

  const lastResp = responses[responses.length - 1];
  const bandFill = stability?.isStable ? 'rgba(31, 99, 70, 0.14)' : 'rgba(181, 101, 56, 0.12)';
  const bandStroke = stability?.isStable ? 'rgba(31, 99, 70, 0.5)' : 'rgba(181, 101, 56, 0.45)';

  return (
    <div className={`chart-wrap ${compact ? '' : 'chart-wrap-large'}`}>
      <svg
        className="chart-svg"
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label="二分自适应难度收敛轨迹图"
      >
        {gridValues.map((val) => (
          <g key={val}>
            <line
              x1={padL}
              y1={yOf(val)}
              x2={width - padR}
              y2={yOf(val)}
              stroke="#e3dbcc"
              strokeDasharray="4 4"
              strokeWidth="1"
            />
            <text
              x={padL - 8}
              y={yOf(val) + 4}
              textAnchor="end"
              fontSize={labelSize}
              fill="#6a7484"
            >
              {val}L
            </text>
          </g>
        ))}

        {showBand && (
          <g>
            <rect
              x={Math.max(padL, bandX1 - 8)}
              y={bandY1 - 5}
              width={Math.max(16, bandX2 - bandX1 + 16)}
              height={Math.max(12, bandY2 - bandY1 + 10)}
              rx="6"
              fill={bandFill}
              stroke={bandStroke}
              strokeWidth="1.2"
            />
            {!compact && (
              <text
                x={Math.max(padL + 4, Math.min(width - padR - 135, bandX1))}
                y={Math.max(padT - 6, bandY1 - 9)}
                fontSize="12"
                fontWeight="600"
                fill={stability.isStable ? '#1f6346' : '#8f4720'}
              >
                {stability.isStable ? '稳定区' : '当前收束'} {formatLexile(stability.min)}–{formatLexile(stability.max)}
              </text>
            )}
          </g>
        )}

        {responses.length === 0 && previewTarget !== null && (
          <g>
            <line
              x1={padL}
              y1={yOf(previewTarget)}
              x2={width - padR}
              y2={yOf(previewTarget)}
              stroke="#b56538"
              strokeDasharray="5 5"
              strokeOpacity="0.45"
            />
            <circle cx={xOf(0)} cy={yOf(previewTarget)} r={nodeR} fill="#fffdf9" stroke="#b56538" strokeWidth="2.4" />
            <text x={xOf(0) + 12} y={yOf(previewTarget) + 4.5} fontSize={labelSize} fill="#8f4720">
              首题起点 {formatLexile(previewTarget)}
            </text>
          </g>
        )}

        {responses.length > 1 && (
          <polyline
            fill="none"
            stroke="#1a375b"
            strokeWidth={compact ? 2.4 : 2.3}
            strokeLinejoin="round"
            strokeLinecap="round"
            points={linePoints}
          />
        )}

        {lastResp && previewTarget !== null && (
          <g>
            <line
              x1={xOf(responses.length - 1)}
              y1={yOf(lastResp.lexile)}
              x2={xOf(responses.length)}
              y2={yOf(previewTarget)}
              stroke="#b56538"
              strokeWidth="2"
              strokeDasharray="4 4"
            />
            <circle
              cx={xOf(responses.length)}
              cy={yOf(previewTarget)}
              r={compact ? 5.2 : 4.8}
              fill="#fffdf9"
              stroke="#b56538"
              strokeWidth="2.4"
            />
          </g>
        )}

        {responses.map((r, i) => (
          <circle
            key={r.id}
            cx={xOf(i)}
            cy={yOf(r.lexile)}
            r={nodeR}
            fill={r.correct ? '#1f6346' : '#fffdf9'}
            stroke={r.correct ? '#1f6346' : '#a43535'}
            strokeWidth={r.correct ? 1.8 : 2.6}
          >
            <title>{`第 ${i + 1} 题 · ${formatLexile(r.lexile)} · ${r.correct ? '正确' : '错误'}`}</title>
          </circle>
        ))}

        {responses.map((r, i) => {
          const step = responses.length > 18 ? 3 : responses.length > 11 ? 2 : 1;
          if (i % step !== 0 && i !== responses.length - 1) return null;
          return (
            <text
              key={`x-${r.id}`}
              x={xOf(i)}
              y={height - 7}
              textAnchor="middle"
              fontSize={tickSize}
              fill="#6a7484"
            >
              {i + 1}
            </text>
          );
        })}
      </svg>

      <div className="chart-legend">
        <span className="legend-item">
          <i className="legend-dot" style={{ background: '#1f6346' }} /> 答对（上调）
        </span>
        <span className="legend-item">
          <i className="legend-dot" style={{ background: '#fffdf9', border: '2px solid #a43535' }} /> 答错（下调）
        </span>
        {previewTarget !== null && (
          <span className="legend-item">
            <i className="legend-dot" style={{ background: '#fffdf9', border: '2px solid #b56538' }} /> 下题目标
          </span>
        )}
        <span className="legend-item">
          <i className="legend-dot" style={{ background: stability?.isStable ? 'rgba(31,99,70,0.35)' : 'rgba(181,101,56,0.35)' }} /> 稳定区间带（跨度 ≤ {STABLE_RANGE}L）
        </span>
      </div>
    </div>
  );
}

export default function HomePage() {
  const [tab, setTab] = useState('quiz');
  const [stage, setStage] = useState('intro');
  const [startId, setStartId] = useState('developing');
  const [priorMean, setPriorMean] = useState(640);
  const [adaptive, setAdaptive] = useState(() => createAdaptiveState(640));
  const [currentQuestion, setCurrentQuestion] = useState(null);
  const [selectedOption, setSelectedOption] = useState(null);
  const [responses, setResponses] = useState([]);
  const [finishReason, setFinishReason] = useState('stable');
  const [history, setHistory] = useState([]);
  const [seenIds, setSeenIds] = useState([]);
  const [showReview, setShowReview] = useState(false);
  const [sampleText, setSampleText] = useState(TEXT_SAMPLES[1].text);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(HISTORY_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) setHistory(parsed);
      }
      const savedSeen = window.localStorage.getItem(SEEN_KEY);
      if (savedSeen) {
        const parsedSeen = JSON.parse(savedSeen);
        if (Array.isArray(parsedSeen)) setSeenIds(parsedSeen);
      }
    } catch {
      // 忽略无痕模式或损坏的本地缓存。
    }
  }, []);

  const persistSeen = useCallback((nextIds) => {
    const trimmed = nextIds.length >= QUESTIONS.length - 16 ? [] : nextIds;
    setSeenIds(trimmed);
    try {
      window.localStorage.setItem(SEEN_KEY, JSON.stringify(trimmed));
    } catch {
      // 忽略存储配额限制。
    }
  }, []);

  const persistHistory = useCallback((nextList) => {
    setHistory(nextList);
    try {
      window.localStorage.setItem(HISTORY_KEY, JSON.stringify(nextList));
    } catch {
      // 忽略存储配额限制。
    }
  }, []);

  const currentEstimate = useMemo(
    () => estimateLexile(responses, priorMean),
    [responses, priorMean]
  );

  const stability = useMemo(
    () => getStabilityMetrics(responses),
    [responses]
  );

  const correctCount = useMemo(
    () => responses.filter((item) => item.correct).length,
    [responses]
  );

  const resultProfile = useMemo(
    () => getLexileProfile(currentEstimate.lexile),
    [currentEstimate.lexile]
  );

  const textEstimate = useMemo(
    () => estimateTextLexile(sampleText),
    [sampleText]
  );

  const finishQuiz = useCallback(
    (finalResponses, reason) => {
      const finalEst = estimateLexile(finalResponses, priorMean);
      const hits = finalResponses.filter((item) => item.correct).length;
      const entry = {
        date: new Date().toLocaleString('zh-CN', {
          month: '2-digit',
          day: '2-digit',
          hour: '2-digit',
          minute: '2-digit',
        }),
        lexile: finalEst.lexile,
        low: finalEst.low,
        high: finalEst.high,
        hits,
        total: finalResponses.length,
        reason,
      };
      setFinishReason(reason);
      persistHistory([entry, ...history].slice(0, 8));
      setStage('result');
    },
    [priorMean, history, persistHistory]
  );

  const startQuiz = useCallback(() => {
    const level = START_LEVELS.find((item) => item.id === startId) || START_LEVELS[1];
    const initAdaptive = createAdaptiveState(level.startTheta);
    const first = pickNextQuestion(QUESTIONS, [], level.startTheta, seenIds);
    setPriorMean(level.startTheta);
    setAdaptive(initAdaptive);
    setResponses([]);
    setSelectedOption(null);
    setShowReview(false);
    setCurrentQuestion(first);
    setStage('quiz');
  }, [startId, seenIds]);

  const submitAnswer = useCallback(
    (optionIndex) => {
      if (stage !== 'quiz' || !currentQuestion || selectedOption !== null) return;
      const correct = optionIndex === currentQuestion.answer;
      const nextAdaptive = stepAdaptiveState(adaptive, currentQuestion.lexile, correct);
      setSelectedOption(optionIndex);
      setAdaptive(nextAdaptive);
      if (!seenIds.includes(currentQuestion.id)) {
        persistSeen([...seenIds, currentQuestion.id]);
      }
      setResponses((prev) => [
        ...prev,
        {
          id: currentQuestion.id,
          title: currentQuestion.title,
          lexile: currentQuestion.lexile,
          selected: optionIndex,
          answer: currentQuestion.answer,
          options: currentQuestion.options,
          explanation: currentQuestion.explanation,
          correct,
          delta: nextAdaptive.lastDelta,
          halved: nextAdaptive.halved,
        },
      ]);
    },
    [stage, currentQuestion, selectedOption, adaptive, seenIds, persistSeen]
  );

  const readyToFinish =
    selectedOption !== null && (stability.isStable || responses.length >= MAX_QUESTIONS);

  const handleNext = useCallback(() => {
    if (stage !== 'quiz' || selectedOption === null) return;

    if (stability.isStable) {
      finishQuiz(responses, 'stable');
      return;
    }

    if (responses.length >= MAX_QUESTIONS) {
      finishQuiz(responses, 'max');
      return;
    }

    const nextQ = pickNextQuestion(
      QUESTIONS,
      responses.map((item) => item.id),
      adaptive.target,
      seenIds
    );

    if (!nextQ) {
      finishQuiz(responses, 'exhausted');
      return;
    }

    setCurrentQuestion(nextQ);
    setSelectedOption(null);
  }, [stage, selectedOption, stability.isStable, responses, adaptive.target, seenIds, finishQuiz]);

  useEffect(() => {
    if (tab !== 'quiz' || stage !== 'quiz') return undefined;

    const onKeyDown = (event) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      const key = event.key.toLowerCase();
      if (selectedOption === null) {
        const keyMap = { '1': 0, '2': 1, '3': 2, '4': 3, a: 0, b: 1, c: 2, d: 3 };
        if (key in keyMap) {
          event.preventDefault();
          submitAnswer(keyMap[key]);
        }
      } else if (event.key === 'Enter') {
        event.preventDefault();
        handleNext();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [tab, stage, selectedOption, submitAnswer, handleNext]);

  const answeredCount = responses.length;
  const questionIndex = selectedOption === null ? answeredCount + 1 : answeredCount;
  const lastResponse = responses[responses.length - 1] || null;
  const stableFilled = Math.min(STABLE_WINDOW, stability.count);

  return (
    <div className="page-shell">
      <header className="site-header">
        <div className="brand">
          <BrandIcon />
          <div className="brand-text">
            <h1 className="brand-mark">Lexile Lab</h1>
            <span className="brand-sub">二分自适应蓝思测定</span>
          </div>
        </div>
        <nav className="tab-nav" aria-label="功能切换">
          <button
            type="button"
            className={`tab-btn ${tab === 'quiz' ? 'active' : ''}`}
            onClick={() => setTab('quiz')}
          >
            阅读自测
          </button>
          <button
            type="button"
            className={`tab-btn ${tab === 'estimator' ? 'active' : ''}`}
            onClick={() => setTab('estimator')}
          >
            文本估算
          </button>
        </nav>
      </header>

      <main className="main-content">
        {tab === 'quiz' && stage === 'intro' && (
          <>
            <section className="card card-accent-top">
              <span className="eyebrow">Binary-Step Adaptive Assessment</span>
              <h2 className="hero-title">答对加难、答错降难，稳定测定蓝思值</h2>
              <p className="hero-desc">
                不再靠少数固定题目草草收尾。系统会从 {QUESTIONS.length} 道阶梯难度双卷短文（{QUESTION_MIN}L–{QUESTION_MAX}L）中动态出题，每次对错反转时步长折半，直到连续 {STABLE_WINDOW} 题稳定落在 {STABLE_RANGE}L 区间内才正式定级。
              </p>

              <div className="feature-strip">
                <div className="feature-pill">
                  <strong>二分折半步长</strong>
                  <span>初始 ±280L，反转折半至 ±30L 精调</span>
                </div>
                <div className="feature-pill">
                  <strong>{STABLE_WINDOW} 题稳定判定</strong>
                  <span>最近连续 {STABLE_WINDOW} 题跨度 ≤ {STABLE_RANGE}L 即测定</span>
                </div>
                <div className="feature-pill">
                  <strong>{QUESTIONS.length} 题双卷题库</strong>
                  <span>每 15L 双平行题，重测优先出新题</span>
                </div>
              </div>

              <p className="section-label">选择起始难度档位</p>
              <div className="level-grid">
                {START_LEVELS.map((level) => {
                  const active = startId === level.id;
                  return (
                    <button
                      key={level.id}
                      type="button"
                      className={`level-card ${active ? 'selected' : ''}`}
                      onClick={() => setStartId(level.id)}
                    >
                      {active && <span className="level-check" aria-hidden="true">✓</span>}
                      <div className="level-card-top">
                        <span className="level-name">{level.label}</span>
                        <span className="level-range">{level.range}</span>
                      </div>
                      <div className="level-desc">{level.desc}</div>
                    </button>
                  );
                })}
              </div>

              <div className="cta-row">
                <button type="button" className="btn btn-primary" onClick={startQuiz}>
                  开始自适应测定
                </button>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => setTab('estimator')}
                >
                  改为估算英文段落
                </button>
              </div>
            </section>

            {history.length > 0 && (
              <section className="card history-card">
                <div className="history-header">
                  <h2>本地历史记录</h2>
                  <button
                    type="button"
                    className="btn btn-ghost"
                    onClick={() => persistHistory([])}
                  >
                    清空
                  </button>
                </div>
                <div className="history-list">
                  {history.map((item, idx) => (
                    <div key={`${item.date}-${idx}`} className="history-item">
                      <div className="history-left">
                        <span className="history-score">{formatLexile(item.lexile)}</span>
                        <span className="history-meta">
                          ({formatLexile(item.low)}–{formatLexile(item.high)})
                        </span>
                        <span className={`badge ${item.reason === 'stable' ? 'badge-ok' : ''}`}>
                          {item.reason === 'stable' ? '已稳定' : '估算'}
                        </span>
                      </div>
                      <span className="history-meta">
                        共 {item.total} 题 · 对 {item.hits} · {item.date}
                      </span>
                    </div>
                  ))}
                </div>
              </section>
            )}
          </>
        )}

        {tab === 'quiz' && stage === 'quiz' && currentQuestion && (
          <>
            <section className="telemetry-card">
              <div className="telemetry-top">
                <div className="telemetry-stats">
                  <span className="badge">第 {questionIndex} 题</span>
                  <span className="badge badge-accent">
                    当前步长 ±{adaptive.step}L
                  </span>
                  {selectedOption !== null && adaptive.halved && (
                    <span className="badge badge-ok">步长已折半</span>
                  )}
                  {answeredCount > 0 && (
                    <span className="badge">
                      估测约 {formatLexile(currentEstimate.lexile)}
                    </span>
                  )}
                </div>
                <div className="telemetry-actions">
                  {answeredCount >= MIN_MANUAL_FINISH && !readyToFinish && (
                    <button
                      type="button"
                      className="btn btn-ghost"
                      onClick={() => finishQuiz(responses, 'manual')}
                    >
                      提前结算
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn btn-ghost"
                    onClick={() => setStage('intro')}
                  >
                    返回首页
                  </button>
                </div>
              </div>

              <div className="stability-row">
                <span className="stability-label">
                  连续稳定：{stableFilled} / {STABLE_WINDOW} 题
                  {stability.count >= 2 && stability.min !== null
                    ? ` · 当前区间 ${formatLexile(stability.min)}–${formatLexile(stability.max)}（跨度 ${stability.spread}L）`
                    : ` · 难度维持在 ≤${STABLE_RANGE}L 跨度满 ${STABLE_WINDOW} 题即测定`}
                </span>
                <div className="stability-dots" aria-hidden="true">
                  {Array.from({ length: STABLE_WINDOW }).map((_, idx) => (
                    <span
                      key={idx}
                      className={`stability-dot ${
                        idx < stableFilled ? (stability.isStable ? 'complete' : 'filled') : ''
                      }`}
                    />
                  ))}
                </div>
              </div>

              <ConvergenceChart
                responses={responses}
                stability={stability}
                previewTarget={
                  readyToFinish
                    ? null
                    : selectedOption === null
                      ? currentQuestion.lexile
                      : adaptive.target
                }
                compact
              />
            </section>

            <section className="card card-accent-top" key={currentQuestion.id}>
              <div className="passage-head">
                <h2 className="passage-title">{currentQuestion.title}</h2>
                <span className={`badge ${selectedOption !== null ? 'badge-accent' : ''}`}>
                  {selectedOption !== null
                    ? `本题难度 ${formatLexile(currentQuestion.lexile)}`
                    : '二分匹配中'}
                </span>
              </div>

              <p className="passage-box">{currentQuestion.passage}</p>
              <p className="question-stem">{currentQuestion.question}</p>

              <div className="options-list">
                {currentQuestion.options.map((option, idx) => {
                  let statusClass = '';
                  if (selectedOption !== null) {
                    if (idx === currentQuestion.answer) statusClass = 'correct';
                    else if (idx === selectedOption) statusClass = 'wrong';
                    else statusClass = 'dimmed';
                  }

                  return (
                    <button
                      key={option}
                      type="button"
                      className={`option-btn ${statusClass}`}
                      disabled={selectedOption !== null}
                      onClick={() => submitAnswer(idx)}
                    >
                      <span className="option-key">{OPTION_KEYS[idx]}</span>
                      <span>{option}</span>
                    </button>
                  );
                })}
              </div>

              {selectedOption !== null && lastResponse && (
                <div
                  className={`feedback-box ${lastResponse.correct ? 'ok' : 'err'}`}
                >
                  <div className="feedback-title">
                    <span>
                      {lastResponse.correct
                        ? '回答正确'
                        : `回答有误 · 正确答案：${OPTION_KEYS[lastResponse.answer]}`}
                    </span>
                    <div className="feedback-badges">
                      <span className={`badge ${lastResponse.correct ? 'badge-ok' : 'badge-err'}`}>
                        {readyToFinish
                          ? '已达成测定条件'
                          : `${lastResponse.delta > 0 ? '难度上调 +' : '难度下调 '}${lastResponse.delta}L → 目标 ${formatLexile(adaptive.target)}`}
                      </span>
                    </div>
                  </div>
                  <p className="feedback-text">{currentQuestion.explanation}</p>
                </div>
              )}

              <div className="quiz-actions">
                <span className="shortcut-hint">
                  {selectedOption === null
                    ? '快捷键：A–D 或 1–4 作答'
                    : readyToFinish
                      ? '按 Enter 查看测定报告'
                      : '按 Enter 进入下一题'}
                </span>
                {selectedOption !== null && (
                  <button type="button" className="btn btn-primary" onClick={handleNext}>
                    {readyToFinish ? '查看测定报告' : '下一题'}
                  </button>
                )}
              </div>
            </section>
          </>
        )}

        {tab === 'quiz' && stage === 'result' && (
          <section className="card card-accent-top">
            <div className="result-hero">
              <span className={`badge ${finishReason === 'stable' ? 'badge-ok' : 'badge-accent'}`}>
                {finishReason === 'stable' ? '✓ ' : ''}
                {REASON_LABELS[finishReason] || '测定结果'}
              </span>
              <div className="result-score">{formatLexile(currentEstimate.lexile)}</div>
              <p className="result-range">
                置信区间 {formatLexile(currentEstimate.low)} – {formatLexile(currentEstimate.high)}
                {stability.count >= 2 && stability.min !== null
                  ? ` · 稳定窗口 ${formatLexile(stability.min)}–${formatLexile(stability.max)}`
                  : ''}
              </p>
            </div>

            <LexileScale
              lexile={currentEstimate.lexile}
              low={currentEstimate.low}
              high={currentEstimate.high}
              showTiers
            />

            <p className="section-label">二分收敛轨迹（共 {responses.length} 题）</p>
            <ConvergenceChart responses={responses} stability={stability} />

            <div className="stat-grid stat-grid-4">
              <div className="stat-box">
                <div className="stat-label">总答题数</div>
                <div className="stat-value">{responses.length} 题</div>
              </div>
              <div className="stat-box">
                <div className="stat-label">稳定区间跨度</div>
                <div className="stat-value">{stability.spread}L</div>
              </div>
              <div className="stat-box">
                <div className="stat-label">正确率</div>
                <div className="stat-value">
                  {correctCount} / {responses.length}
                </div>
              </div>
              <div className="stat-box">
                <div className="stat-label">估测误差</div>
                <div className="stat-value">±{currentEstimate.se}L</div>
              </div>
            </div>

            <div className="stat-grid">
              <div className="stat-box">
                <div className="stat-label">对应美国年级</div>
                <div className="stat-value">{resultProfile.usGrade}</div>
              </div>
              <div className="stat-box">
                <div className="stat-label">CEFR 水平参考</div>
                <div className="stat-value">{resultProfile.cefr}</div>
              </div>
              <div className="stat-box">
                <div className="stat-label">国内阶段参考</div>
                <div className="stat-value">{resultProfile.cnRef}</div>
              </div>
            </div>

            <div className="advice-box">
              <h3 className="advice-title">{resultProfile.title} · 阅读建议</h3>
              <p className="advice-text">{resultProfile.tip}</p>
              <div className="book-tags">
                {resultProfile.books.map((book) => (
                  <span key={book} className="book-tag">
                    {book}
                  </span>
                ))}
              </div>
            </div>

            <div className="cta-row">
              <button type="button" className="btn btn-primary" onClick={startQuiz}>
                再测一次
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setStage('intro')}
              >
                重选起始水平
              </button>
            </div>

            <div className="review-section">
              <button
                type="button"
                className="review-toggle"
                onClick={() => setShowReview((prev) => !prev)}
                aria-expanded={showReview}
              >
                <span>逐题复盘与解析（{responses.length} 题，绿边为稳定窗口）</span>
                <span>{showReview ? '收起 ▲' : '展开 ▼'}</span>
              </button>

              {showReview && (
                <div className="review-list">
                  {responses.map((item, idx) => (
                    <div
                      key={item.id}
                      className={`review-item ${idx >= stability.startIndex ? 'in-stable' : ''}`}
                    >
                      <div className="review-item-head">
                        <span className="review-item-title">
                          {idx + 1}. {item.title}
                        </span>
                        <span className="review-item-meta">
                          <span className="badge">{formatLexile(item.lexile)}</span>
                          <span className="badge">
                            {item.delta > 0 ? `↑+${item.delta}L` : `↓${item.delta}L`}
                            {item.halved ? ' 折半' : ''}
                          </span>
                          <span className={item.correct ? 'tag-ok' : 'tag-err'}>
                            {item.correct ? '正确' : '错误'}
                          </span>
                        </span>
                      </div>
                      <p className="review-item-body">
                        你的答案：{OPTION_KEYS[item.selected]} · 正确答案：
                        {OPTION_KEYS[item.answer]}（{item.options[item.answer]}）
                        <br />
                        {item.explanation}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </section>
        )}

        {tab === 'estimator' && (
          <section className="card card-accent-top">
            <span className="eyebrow">Text Readability Estimator</span>
            <h2 className="hero-title">估算英文段落的参考蓝思值</h2>
            <p className="hero-desc">
              粘贴任意英文短文（建议 30 词以上），根据句均词长与音节密度快速估算对应阅读难度区间。
            </p>

            <div className="sample-row">
              <span className="section-label" style={{ margin: 0 }}>
                示例：
              </span>
              {TEXT_SAMPLES.map((sample) => (
                <button
                  key={sample.label}
                  type="button"
                  className="sample-btn"
                  onClick={() => setSampleText(sample.text)}
                >
                  {sample.label}
                </button>
              ))}
              <button
                type="button"
                className="sample-btn"
                onClick={() => setSampleText('')}
              >
                清空
              </button>
            </div>

            <textarea
              className="text-input"
              value={sampleText}
              onChange={(event) => setSampleText(event.target.value)}
              placeholder="在此粘贴英文文章或段落……"
              aria-label="待评估英文文本"
            />

            {textEstimate ? (
              <div className="estimator-result">
                <div className="result-hero" style={{ marginBottom: 18 }}>
                  <div className="result-score">{formatLexile(textEstimate.lexile)}</div>
                  <p className="result-range">
                    参考区间 {formatLexile(textEstimate.low)} – {formatLexile(textEstimate.high)}
                    {' · '}
                    {textEstimate.profile.title}（{textEstimate.profile.cefr}）
                  </p>
                </div>

                <LexileScale
                  lexile={textEstimate.lexile}
                  low={textEstimate.low}
                  high={textEstimate.high}
                  showTiers
                />

                <div className="stat-grid stat-grid-4">
                  <div className="stat-box">
                    <div className="stat-label">词数</div>
                    <div className="stat-value">{textEstimate.words}</div>
                  </div>
                  <div className="stat-box">
                    <div className="stat-label">句子数</div>
                    <div className="stat-value">{textEstimate.sentences}</div>
                  </div>
                  <div className="stat-box">
                    <div className="stat-label">平均句长</div>
                    <div className="stat-value">{textEstimate.avgSentenceLength} 词</div>
                  </div>
                  <div className="stat-box">
                    <div className="stat-label">FK 年级参考</div>
                    <div className="stat-value">{textEstimate.fkLabel}</div>
                  </div>
                </div>

                <div className="advice-box" style={{ marginBottom: 0 }}>
                  <h3 className="advice-title">
                    对应美国年级 {textEstimate.profile.usGrade} · {textEstimate.profile.cnRef}
                  </h3>
                  <p className="advice-text" style={{ marginBottom: 0 }}>
                    {textEstimate.profile.tip}
                  </p>
                </div>
              </div>
            ) : (
              <p className="estimator-empty">请输入至少 5 个英文单词以开始估算（超过 40 词更稳定）。</p>
            )}
          </section>
        )}
      </main>

      <footer className="site-footer">
        说明：Lexile（蓝思值）为 MetaMetrics 专有标准，本页面结果仅作参考估算，并非官方认证成绩。
      </footer>
    </div>
  );
}
