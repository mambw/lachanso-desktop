/**
 * Huấn luyện mô hình AI cục bộ Multinomial Naive Bayes (unigram + bigram tiếng Việt không dấu)
 * và chạy đánh giá chéo 5-fold so sánh: Baseline (Từ khoá đơn) vs AI Naive Bayes vs Kết hợp Đề xuất.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const dataset = JSON.parse(readFileSync(join(ROOT, 'data', 'dataset.json'), 'utf8'));

function foldVietnamese(input) {
  return String(input || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function tokenize(text) {
  const words = foldVietnamese(text).split(' ').filter((w) => w.length >= 2);
  const tokens = [...words];
  for (let i = 0; i + 1 < words.length; i += 1) {
    tokens.push(`${words[i]}_${words[i + 1]}`);
  }
  return tokens;
}

function trainNaiveBayes(samples) {
  const classes = ['safe', 'scam', 'gambling_illegal'];
  const docCounts = { safe: 0, scam: 0, gambling_illegal: 0 };
  const tokenCounts = { safe: {}, scam: {}, gambling_illegal: {} };
  const totalTokens = { safe: 0, scam: 0, gambling_illegal: 0 };
  const vocab = new Set();

  for (const item of samples) {
    docCounts[item.label] += 1;
    const toks = tokenize(item.text);
    for (const t of toks) {
      vocab.add(t);
      tokenCounts[item.label][t] = (tokenCounts[item.label][t] || 0) + 1;
      totalTokens[item.label] += 1;
    }
  }

  const totalDocs = samples.length;
  const vocabSize = vocab.size;
  const priors = {};
  const logLikelihoods = { safe: {}, scam: {}, gambling_illegal: {} };
  const unknownLogProb = {};

  for (const c of classes) {
    priors[c] = Math.log((docCounts[c] + 1) / (totalDocs + classes.length));
    const denom = totalTokens[c] + vocabSize;
    unknownLogProb[c] = Math.log(1 / denom);
    for (const t of vocab) {
      const count = tokenCounts[c][t] || 0;
      logLikelihoods[c][t] = Math.log((count + 1) / denom);
    }
  }

  return { classes, priors, logLikelihoods, unknownLogProb };
}

function predictNaiveBayes(model, text) {
  const toks = tokenize(text);
  const knownToks = toks.filter((t) => Object.prototype.hasOwnProperty.call(model.logLikelihoods.safe, t));
  if (knownToks.length < 2) {
    return { predicted: 'safe', probs: { safe: 1, scam: 0, gambling_illegal: 0 } };
  }
  const logScores = {};
  for (const c of model.classes) {
    let s = model.priors[c];
    for (const t of knownToks) {
      s += model.logLikelihoods[c][t];
    }
    logScores[c] = s;
  }

  // Softmax ổn định số học
  const maxLog = Math.max(...Object.values(logScores));
  const probs = {};
  let sumExp = 0;
  for (const c of model.classes) {
    const e = Math.exp(logScores[c] - maxLog);
    probs[c] = e;
    sumExp += e;
  }
  let bestClass = 'safe';
  let bestProb = -1;
  for (const c of model.classes) {
    probs[c] /= sumExp;
    if (probs[c] > bestProb) {
      bestProb = probs[c];
      bestClass = c;
    }
  }
  return { predicted: bestClass, probs };
}

// 1. Xuất mô hình huấn luyện trên toàn bộ dataset để nạp vào extension
const fullModel = trainNaiveBayes(dataset);
const modelBanner = `/**
 * Mô hình AI cục bộ Multinomial Naive Bayes (sinh tự động từ scripts/train_and_benchmark.mjs).
 * Huấn luyện trên ${dataset.length} mẫu hội thoại/link tiếng Việt (3 lớp: safe, scam, gambling_illegal).
 */
(function initNbModel(root) {
  'use strict';
  const MODEL = ${JSON.stringify(fullModel)};
  function tokenize(text) {
    const clean = String(text || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\\u0300-\\u036f]/g, '')
      .replace(/đ/g, 'd')
      .replace(/[^a-z0-9\\s]/g, ' ')
      .replace(/\\s+/g, ' ')
      .trim();
    if (!clean) return [];
    const words = clean.split(' ').filter((w) => w.length >= 2);
    const tokens = words.slice();
    for (let i = 0; i + 1 < words.length; i += 1) {
      tokens.push(words[i] + '_' + words[i + 1]);
    }
    return tokens;
  }
  function predict(text) {
    const toks = tokenize(text);
    const knownToks = toks.filter((t) => Object.prototype.hasOwnProperty.call(MODEL.logLikelihoods.safe, t));
    if (knownToks.length < 2) {
      return { predicted: 'safe', probs: { safe: 1, scam: 0, gambling_illegal: 0 }, riskProb: 0 };
    }
    const logScores = {};
    for (const c of MODEL.classes) {
      let s = MODEL.priors[c];
      for (const t of knownToks) {
        s += MODEL.logLikelihoods[c][t];
      }
      logScores[c] = s;
    }
    const maxLog = Math.max(logScores.safe, logScores.scam, logScores.gambling_illegal);
    const probs = {};
    let sumExp = 0;
    for (const c of MODEL.classes) {
      const e = Math.exp(logScores[c] - maxLog);
      probs[c] = e;
      sumExp += e;
    }
    let bestClass = 'safe';
    let bestProb = -1;
    for (const c of MODEL.classes) {
      probs[c] /= sumExp;
      if (probs[c] > bestProb) {
        bestProb = probs[c];
        bestClass = c;
      }
    }
    return { predicted: bestClass, probs, riskProb: 1 - probs.safe };
  }
  const api = { predict, sampleCount: ${dataset.length} };
  root.AntiScamNB = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
`;

writeFileSync(join(ROOT, 'src', 'nb_model.js'), modelBanner, 'utf8');
console.log(`Saved src/nb_model.js (trained on ${dataset.length} samples).`);

// 2. Đánh giá chéo 5-fold (Stratified-like deterministic shuffle)
const shuffled = [...dataset].sort((a, b) => a.text.localeCompare(b.text));
const K = 5;
const NAIVE_KEYWORDS = [
  'cong an', 'chuyen tien', 'chuyen khoan', 'ngan hang', 'otp', 'mat khau',
  'hoc bong', 'tai xiu', 'no hu', 'ca do', 'vneid', 'cccd',
];

function baselineKeywordRisk(text) {
  const folded = foldVietnamese(text);
  return NAIVE_KEYWORDS.some((kw) => folded.includes(kw));
}

// Import detector sau khi đã ghi nb_model.js
await import('../src/nb_model.js');
const { default: detector } = await import('../src/detector.js');

function calcMetrics(tp, fp, tn, fn) {
  const precision = tp + fp === 0 ? 0 : tp / (tp + fp);
  const recall = tp + fn === 0 ? 0 : tp / (tp + fn);
  const f1 = precision + recall === 0 ? 0 : (2 * precision * recall) / (precision + recall);
  const fpr = fp + tn === 0 ? 0 : fp / (fp + tn);
  const acc = (tp + tn) / (tp + fp + tn + fn);
  return { precision, recall, f1, fpr, acc };
}

const stats = {
  baseline: { tp: 0, fp: 0, tn: 0, fn: 0 },
  nbOnly: { tp: 0, fp: 0, tn: 0, fn: 0 },
  hybrid: { tp: 0, fp: 0, tn: 0, fn: 0 },
};

for (let fold = 0; fold < K; fold += 1) {
  const trainSet = shuffled.filter((_, idx) => idx % K !== fold);
  const testSet = shuffled.filter((_, idx) => idx % K === fold);
  const foldModel = trainNaiveBayes(trainSet);

  for (const item of testSet) {
    const isPositive = item.label !== 'safe';

    const basePred = baselineKeywordRisk(item.text);
    const nbPredObj = predictNaiveBayes(foldModel, item.text);
    const nbRisk = 1 - nbPredObj.probs.safe;
    const nbPred = nbRisk >= 0.55;

    // Hybrid: mô phỏng kết hợp luật hành vi + URL + xác suất từ foldModel (khớp logic detector.js)
    const ruleEval = detector.evaluate({ text: item.text, disableNb: true });
    const nbBonus =
      nbRisk >= 0.92 ? 32 : nbRisk >= 0.78 ? (ruleEval.matchedGroups.length > 0 ? 18 : 14) : 0;
    const hybridScore = Math.min(100, ruleEval.score + nbBonus);
    const hybridPred = hybridScore >= 30;

    for (const [key, pred] of [
      ['baseline', basePred],
      ['nbOnly', nbPred],
      ['hybrid', hybridPred],
    ]) {
      if (isPositive && pred) stats[key].tp += 1;
      else if (!isPositive && pred) stats[key].fp += 1;
      else if (!isPositive && !pred) stats[key].tn += 1;
      else stats[key].fn += 1;
    }
  }
}

console.log('\n=== 5-FOLD CROSS-VALIDATION BENCHMARK ===');
for (const [name, s] of Object.entries(stats)) {
  const m = calcMetrics(s.tp, s.fp, s.tn, s.fn);
  console.log(
    `${name.padEnd(10)} | Acc: ${(m.acc * 100).toFixed(1)}% | Prec: ${(m.precision * 100).toFixed(1)}% | Rec: ${(m.recall * 100).toFixed(1)}% | F1: ${(m.f1 * 100).toFixed(1)}% | FalsePos: ${(m.fpr * 100).toFixed(1)}% (TP=${s.tp}, FP=${s.fp}, TN=${s.tn}, FN=${s.fn})`,
  );
}
