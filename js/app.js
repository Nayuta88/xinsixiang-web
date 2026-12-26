(function () {
  'use strict';

  const LS_KEY = 'xsxq_web_v1';
  const LETTERS = 'ABCD';
  const app = document.getElementById('app');
  const BUILTIN_CHAPTERS = window.BUILTIN_CHAPTERS || ['第一章', '第二章', '第三章', '第四章', '第五章'];
  const BUILTIN_QUESTIONS = (window.BUILTIN_QUESTIONS || []).map(q => Object.assign({}, q));

  let state = loadState();
  let view = 'home';
  let session = null;
  let examTimer = null;
  let studyFilter = -1;
  let toast = '';

  function defaultStats() {
    return { answered: 0, correct: 0, stars: [0, 0, 0, 0, 0], best: [0, 0, 0, 0, 0], quickBest: 0 };
  }

  function freshState() {
    return {
      active: 'builtin',
      subjects: {
        builtin: { id: 'builtin', name: '习近平新时代中国特色社会主义思想', builtin: true, chapters: BUILTIN_CHAPTERS.slice(), questions: BUILTIN_QUESTIONS }
      },
      stats: {}, wrong: {}, exams: {}
    };
  }

  function loadState() {
    let s;
    try { s = JSON.parse(localStorage.getItem(LS_KEY) || 'null'); } catch (e) { s = null; }
    if (!s || !s.subjects) s = freshState();
    s.active = s.active || 'builtin';
    s.stats = s.stats || {};
    s.wrong = s.wrong || {};
    s.exams = s.exams || {};
    s.subjects = s.subjects || {};
    s.subjects.builtin = { id: 'builtin', name: '习近平新时代中国特色社会主义思想', builtin: true, chapters: BUILTIN_CHAPTERS.slice(), questions: BUILTIN_QUESTIONS };
    Object.keys(s.subjects).forEach(id => {
      const sub = s.subjects[id];
      if (!sub.chapters) sub.chapters = ['第一章', '第二章', '第三章', '第四章', '第五章'];
      if (!Array.isArray(sub.questions)) sub.questions = [];
    });
    if (!s.subjects[s.active]) s.active = 'builtin';
    return s;
  }

  function saveState() {
    try { localStorage.setItem(LS_KEY, JSON.stringify(state)); } catch (e) { }
  }

  function activeId() { return state.active; }
  function activeSubject() { return state.subjects[state.active] || state.subjects.builtin; }
  function statsOf(id) {
    if (!state.stats[id]) state.stats[id] = defaultStats();
    const st = state.stats[id];
    if (!Array.isArray(st.stars) || st.stars.length !== 5) st.stars = [0, 0, 0, 0, 0];
    if (!Array.isArray(st.best) || st.best.length !== 5) st.best = [0, 0, 0, 0, 0];
    if (typeof st.answered !== 'number') st.answered = 0;
    if (typeof st.correct !== 'number') st.correct = 0;
    if (typeof st.quickBest !== 'number') st.quickBest = 0;
    return st;
  }
  function wrongOf(id) {
    if (!state.wrong[id]) state.wrong[id] = [];
    return state.wrong[id];
  }
  function examsOf(id) {
    if (!state.exams[id]) state.exams[id] = [];
    return state.exams[id];
  }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }
  function shuffle(a) {
    a = a.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }
  function dateKey(d) {
    d = d || new Date();
    const y = d.getFullYear(), m = String(d.getMonth() + 1).padStart(2, '0'), day = String(d.getDate()).padStart(2, '0');
    return y + '-' + m + '-' + day;
  }
  function addDays(n) { const d = new Date(); d.setDate(d.getDate() + n); return dateKey(d); }
  function normalizeStem(s) {
    return String(s || '').replace(/[^\u4e00-\u9fa5A-Za-z0-9]/g, '').toLowerCase();
  }
  function wrongKey(stem) { return normalizeStem(stem); }
  function chapterName(i) {
    const sub = activeSubject();
    return (sub.chapters && sub.chapters[i]) || ('第' + (i + 1) + '章');
  }
  function chapterCounts(questions) {
    const c = [0, 0, 0, 0, 0];
    (questions || []).forEach(q => { if (q.chapter >= 0 && q.chapter < 5) c[q.chapter]++; });
    return c;
  }
  function fmtTime(seconds) {
    seconds = Math.max(0, Math.round(seconds));
    return String(Math.floor(seconds / 60)).padStart(2, '0') + ':' + String(seconds % 60).padStart(2, '0');
  }
  function answerIndex(raw, type) {
    let s = String(raw == null ? '' : raw).trim();
    const up = s.toUpperCase();
    if (up === 'A') return 0;
    if (up === 'B') return 1;
    if (up === 'C') return 2;
    if (up === 'D') return 3;
    if (up === '1') return 0;
    if (up === '2') return 1;
    if (up === '3') return 2;
    if (up === '4') return 3;
    if (type === '判断题') {
      if (['正确', '对', '√', 'T', 'TRUE'].indexOf(up) >= 0 || ['正确', '对', '√'].indexOf(s) >= 0) return 0;
      if (['错误', '错', '×', 'F', 'FALSE'].indexOf(up) >= 0 || ['错误', '错', '×'].indexOf(s) >= 0) return 1;
    }
    return -1;
  }
  function correctnessWord(s) {
    s = String(s || '').trim();
    return ['正确', '错误', '对', '错', '是', '否', '√', '×', 'T', 'F', 'TRUE', 'FALSE'].indexOf(s.toUpperCase()) >= 0 || ['正确', '错误', '对', '错', '是', '否', '√', '×'].indexOf(s) >= 0;
  }
  function inferType(options) {
    if (options.length === 2 && correctnessWord(options[0]) && correctnessWord(options[1])) return '判断题';
    return '单选题';
  }

  // ===================== 题库解析 =====================
  function canonicalKey(k) {
    k = String(k || '').trim().toLowerCase().replace(/\s+/g, '');
    if (['章节', '章', '单元', 'chapter'].indexOf(k) >= 0) return 'chapter';
    if (['题型', '类型', 'type', 'kind'].indexOf(k) >= 0) return 'type';
    if (['题干', '题目', '问题', '试题', 'stem', 'question'].indexOf(k) >= 0) return 'stem';
    if (['a', '选项a', '选项1', 'optiona', 'option1'].indexOf(k) >= 0) return 'A';
    if (['b', '选项b', '选项2', 'optionb', 'option2'].indexOf(k) >= 0) return 'B';
    if (['c', '选项c', '选项3', 'optionc', 'option3'].indexOf(k) >= 0) return 'C';
    if (['d', '选项d', '选项4', 'optiond', 'option4'].indexOf(k) >= 0) return 'D';
    if (['答案', '正确答案', '参考答案', 'answer', 'correctanswer', 'correct'].indexOf(k) >= 0) return 'answer';
    if (['解析', '答案解析', '原文依据', '依据', '分析', 'basis', 'explain', 'explanation'].indexOf(k) >= 0) return 'explanation';
    if (['提示', '点拨', 'hint'].indexOf(k) >= 0) return 'hint';
    return null;
  }

  function parseCSVRows(text) {
    const rows = [];
    let row = [], field = '', inQ = false;
    text = String(text || '').replace(/^\uFEFF/, '');
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (inQ) {
        if (c === '"') {
          if (text[i + 1] === '"') { field += '"'; i++; } else inQ = false;
        } else field += c;
      } else {
        if (c === '"') inQ = true;
        else if (c === ',') { row.push(field); field = ''; }
        else if (c === '\n') { row.push(field); rows.push(row); row = []; field = ''; }
        else if (c !== '\r') field += c;
      }
    }
    if (field.length || row.length) { row.push(field); rows.push(row); }
    return rows.filter(r => r.some(x => String(x || '').trim() !== ''));
  }

  function buildQuestion(fields) {
    let stem = String(fields.stem || '').trim();
    if (!stem) throw new Error('题干不能为空');
    let opts = ['A', 'B', 'C', 'D'].map(k => String(fields[k] || '').trim()).filter(Boolean);
    if (opts.length < 2) throw new Error('至少需要 A、B 两个选项');
    if (opts.length > 4) throw new Error('选项最多 A-D 四个');
    let typeRaw = String(fields.type || '').trim();
    let type = typeRaw.indexOf('判断') >= 0 ? '判断题' : (typeRaw.indexOf('单选') >= 0 ? '单选题' : inferType(opts));
    if (type === '判断题' && opts.length !== 2) throw new Error('判断题需要恰好 2 个选项');
    let ans = answerIndex(fields.answer, type);
    if (ans < 0 || ans >= opts.length) throw new Error('答案无法识别：' + (fields.answer || '空'));
    let ch = -1;
    if (fields.chapter !== undefined && String(fields.chapter).trim() !== '') {
      const n = parseInt(String(fields.chapter).replace(/[^\d]/g, ''), 10);
      if (n >= 1 && n <= 5) ch = n - 1;
    }
    return {
      id: 0, chapter: ch, type: type, stem: stem, options: opts, answer: ans,
      explanation: String(fields.explanation || '').trim() || '（本题未填写解析）',
      hint: String(fields.hint || '').trim()
    };
  }

  function finishImported(list) {
    if (!list.length) throw new Error('文件中没有识别到题目');
    if (list.length > 5000) throw new Error('题目过多（最多 5000 题），请拆分题库');
    const allMissing = list.every(q => q.chapter < 0);
    const someMissing = list.some(q => q.chapter < 0);
    list.forEach((q, i) => {
      if (q.chapter < 0) q.chapter = allMissing || someMissing ? (i % 5) : 0;
      q.id = i + 1;
    });
    const seen = new Set();
    return list.filter(q => {
      const k = normalizeStem(q.stem);
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
  }

  function parseCSVBank(text) {
    const rows = parseCSVRows(text);
    if (rows.length < 2) throw new Error('CSV 至少需要表头和一行题目');
    const header = rows[0];
    const cols = {};
    header.forEach((h, i) => { const k = canonicalKey(h); if (k && cols[k] === undefined) cols[k] = i; });
    ['stem', 'A', 'B', 'answer'].forEach(k => { if (cols[k] === undefined) throw new Error('CSV 表头缺少“' + ({ stem: '题干', A: 'A', B: 'B', answer: '答案' }[k]) + '”列'); });
    const list = [];
    for (let r = 1; r < rows.length; r++) {
      const row = rows[r];
      const f = {};
      Object.keys(cols).forEach(k => { f[k] = row[cols[k]] || ''; });
      try { list.push(buildQuestion(f)); } catch (e) { throw new Error('第 ' + (r + 1) + ' 行：' + e.message); }
    }
    return finishImported(list);
  }

  function parseCanonicalTxt(text) {
    const parts = String(text || '').split(/\[题目\]|\[Question\]/i).slice(1);
    if (!parts.length) return null;
    const list = [];
    parts.forEach((part, idx) => {
      const f = {};
      part.split(/\r?\n/).forEach(line => {
        line = line.trim();
        if (!line || line.charAt(0) === '#') return;
        const m = line.match(/^([^=：:]+)[=：:](.*)$/);
        if (!m) return;
        const k = canonicalKey(m[1]);
        if (k) f[k] = m[2].trim();
      });
      try { list.push(buildQuestion(f)); } catch (e) { throw new Error('第 ' + (idx + 1) + ' 题：' + e.message); }
    });
    return finishImported(list);
  }

  function parsePlainTxt(text) {
    const lines = String(text || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
    const list = [];
    let cur = null, sectionChapter = -1;

    function optsFromLine(line) {
      const ms = Array.from(line.matchAll(/(?:^|\s)([A-Da-d])\s*[.、．:：=)）]\s*/g));
      if (!ms.length) return null;
      if (ms[0].index > 0 && line.slice(0, ms[0].index).trim()) return null;
      const o = {};
      ms.forEach((m, i) => {
        const start = m.index + m[0].length;
        const end = i + 1 < ms.length ? ms[i + 1].index : line.length;
        o[m[1].toUpperCase()] = line.slice(start, end).trim();
      });
      return o;
    }
    function push() {
      if (!cur) return;
      if (!cur.stem) return;
      try { list.push(buildQuestion(cur)); } catch (e) { throw new Error('第 ' + (list.length + 1) + ' 题：' + e.message); }
      cur = null;
    }
    function start(stem) {
      push();
      cur = { stem: stem, chapter: sectionChapter >= 0 ? sectionChapter : '', options: {} };
    }
    for (let raw of lines) {
      let line = raw.trim();
      if (!line) continue;
      if (/^[-=]{3,}$/.test(line)) continue;
      const cm = line.match(/^第\s*([一二三四五1-5])\s*[章单元]/);
      if (cm) {
        push();
        const ch = '一二三四五'.indexOf(cm[1]);
        sectionChapter = ch >= 0 ? ch : parseInt(cm[1], 10) - 1;
        continue;
      }
      const nm = line.match(/^(?:\d+)\s*[.、．)）]\s*(.+)$/);
      if (nm) { start(nm[1].trim()); continue; }
      const fm = line.match(/^([^=：:]+)\s*[=：:]\s*(.*)$/);
      if (fm) {
        const k = canonicalKey(fm[1]);
        const v = fm[2].trim();
        if (k === 'stem') { start(v); continue; }
        if (k === 'chapter') { const n = parseInt(v.replace(/[^\d]/g, ''), 10); if (n >= 1 && n <= 5) { sectionChapter = n - 1; if (cur) cur.chapter = sectionChapter; } continue; }
        if (!cur) { if (k === 'type' || k === 'answer' || k === 'explanation' || k === 'hint') continue; }
        if (k === 'type') cur.type = v;
        else if (k === 'answer') cur.answer = v;
        else if (k === 'explanation') cur.explanation = v;
        else if (k === 'hint') cur.hint = v;
        else if (['A', 'B', 'C', 'D'].indexOf(k) >= 0) cur.options[k] = v;
        continue;
      }
      const o = optsFromLine(line);
      if (o) {
        if (!cur) start('');
        Object.keys(o).forEach(k => { cur.options[k] = o[k]; });
        continue;
      }
      if (!cur) { start(line); continue; }
      if (cur.options && Object.keys(cur.options).length >= 2 && cur.answer && cur.stem) { start(line); continue; }
      if (!cur.options || Object.keys(cur.options).length === 0) cur.stem = (cur.stem + ' ' + line).trim();
      else {
        const keys = Object.keys(cur.options);
        const last = keys[keys.length - 1];
        cur.options[last] = (cur.options[last] + ' ' + line).trim();
      }
    }
    push();
    if (!list.length) throw new Error('未能识别题目。支持 CSV 表头、[题目] 块，或“1. 题干 / A. 选项 / 答案：A”写法。');
    return finishImported(list);
  }

  function parseBank(text) {
    text = String(text || '').replace(/^\uFEFF/, '');
    const firstLine = text.replace(/\r/g, '').split('\n').find(l => l.trim()) || '';
    if (firstLine.indexOf('[题目]') >= 0 || text.indexOf('[题目]') >= 0) {
      const r = parseCanonicalTxt(text);
      if (r) return r;
    }
    if (firstLine.indexOf(',') >= 0) {
      try { return parseCSVBank(text); } catch (e) { /* 继续尝试纯文本 */ }
    }
    return parsePlainTxt(text);
  }

  // ===================== 错题本/统计 =====================
  function intervalDays(streak) {
    if (streak <= 0) return 1;
    if (streak === 1) return 3;
    if (streak === 2) return 7;
    if (streak === 3) return 15;
    return 30;
  }
  function snapshot(q) {
    return {
      key: wrongKey(q.stem), stem: q.stem, type: q.type, chapter: q.chapter, options: q.options.slice(),
      answer: q.answer, explanation: q.explanation, hint: q.hint
    };
  }
  function recordWrong(q) {
    const list = wrongOf(activeId());
    const key = wrongKey(q.stem);
    let it = list.find(x => x.key === key);
    if (!it) { it = snapshot(q); it.wrongCount = 0; it.streak = 0; list.push(it); }
    else Object.assign(it, snapshot(q), { key: key });
    it.wrongCount = (it.wrongCount || 0) + 1;
    it.streak = 0;
    it.nextReview = addDays(1);
    saveState();
  }
  function recordCorrect(q) {
    const list = wrongOf(activeId());
    const it = list.find(x => x.key === wrongKey(q.stem));
    if (!it) return;
    it.streak = (it.streak || 0) + 1;
    it.nextReview = addDays(intervalDays(it.streak));
    saveState();
  }
  function dueWrong() { return wrongOf(activeId()).filter(x => (x.nextReview || '') <= dateKey()); }

  function recordAnswer(q, correct) {
    const id = activeId();
    const st = statsOf(id);
    st.answered++;
    if (correct) { st.correct++; recordCorrect(q); } else recordWrong(q);
    saveState();
  }

  // ===================== 组卷与选项乱序 =====================
  function displayQuestion(q) {
    const order = shuffle(q.options.map((_, i) => i));
    const options = order.map(i => q.options[i]);
    const answer = order.indexOf(q.answer);
    return Object.assign({}, q, { options: options, answer: answer, source: q });
  }

  function selectExamQuestions(count) {
    const all = activeSubject().questions;
    if (count >= all.length) return shuffle(all);
    const counts = chapterCounts(all);
    const quotas = [0, 0, 0, 0, 0], frac = [0, 0, 0, 0, 0];
    let assigned = 0;
    for (let i = 0; i < 5; i++) {
      if (!counts[i]) continue;
      const exact = count * counts[i] / all.length;
      quotas[i] = Math.min(counts[i], Math.floor(exact));
      frac[i] = exact - quotas[i];
      assigned += quotas[i];
    }
    while (assigned < count) {
      let best = -1, bf = -1;
      for (let i = 0; i < 5; i++) if (quotas[i] < counts[i] && frac[i] > bf) { bf = frac[i]; best = i; }
      if (best < 0) break;
      quotas[best]++; assigned++;
      frac[best] = -1;
    }
    let out = [];
    for (let ch = 0; ch < 5; ch++) {
      if (!quotas[ch]) continue;
      const pool = shuffle(all.filter(q => q.chapter === ch));
      out = out.concat(pool.slice(0, quotas[ch]));
    }
    if (out.length < count) {
      const more = shuffle(all.filter(q => out.indexOf(q) < 0));
      out = out.concat(more.slice(0, count - out.length));
    }
    return shuffle(out);
  }

  function buildSession(kind, items, title, meta) {
    session = Object.assign({
      kind: kind, title: title, subjectId: activeId(), items: items.map(displayQuestion),
      answers: new Array(items.length).fill(-1), index: 0, hearts: 5, correct: 0, answered: 0,
      startedAt: Date.now(), deadline: 0, secondsTotal: 0, finished: false, runOver: false,
      examScore: 0, examCorrect: 0, examTotal: items.length, examSeconds: 0, meta: meta || {}
    });
    view = kind === 'exam' ? 'exam' : 'quiz';
    render();
    if (kind === 'exam') startExamClock();
  }

  function startChapter(ch) {
    const items = activeSubject().questions.filter(q => q.chapter === ch);
    if (!items.length) { showToast('这个章节暂无题目'); return; }
    buildSession('quiz', shuffle(items), chapterName(ch), { mode: 'chapter', chapter: ch, retry: { type: 'chapter', chapter: ch } });
  }
  function startQuick() {
    const qs = activeSubject().questions;
    if (!qs.length) { showToast('当前题库暂无题目'); return; }
    buildSession('quiz', shuffle(qs).slice(0, 12), '极速挑战', { mode: 'quick', retry: { type: 'quick' } });
  }
  function startWrongQuiz(items) {
    if (!items.length) { showToast('没有可练习的错题'); return; }
    const qs = items.map(it => ({ chapter: it.chapter, type: it.type, stem: it.stem, options: it.options.slice(), answer: it.answer, explanation: it.explanation, hint: it.hint }));
    buildSession('quiz', shuffle(qs), '错题复习', { mode: 'review', retry: null });
  }
  function startExam(count, minutes) {
    const total = activeSubject().questions.length;
    if (!total) { showToast('当前题库暂无题目'); return; }
    count = Math.max(1, Math.min(parseInt(count, 10) || Math.min(20, total), total));
    minutes = Math.max(1, Math.min(parseInt(minutes, 10) || 20, 180));
    const items = selectExamQuestions(count);
    session = {
      kind: 'exam', title: '模拟考试', subjectId: activeId(), items: items.map(displayQuestion),
      answers: new Array(items.length).fill(-1), index: 0, hearts: 0, correct: 0, answered: 0,
      startedAt: Date.now(), deadline: Date.now() + minutes * 60000, secondsTotal: minutes * 60,
      finished: false, runOver: false, examScore: 0, examCorrect: 0, examTotal: items.length, examSeconds: 0,
      meta: { mode: 'exam', minutes: minutes, count: count }
    };
    view = 'exam';
    render();
    startExamClock();
  }

  // ===================== 答题逻辑 =====================
  function selectOption(opt) {
    if (!session || session.finished) return;
    if (session.kind === 'exam') {
      session.answers[session.index] = opt;
      render();
      return;
    }
    if (session.answers[session.index] >= 0) return;
    session.answers[session.index] = opt;
    const item = session.items[session.index];
    const ok = opt === item.answer;
    session.answered++;
    if (ok) session.correct++; else { session.hearts--; if (session.hearts <= 0) { session.hearts = 0; session.runOver = true; } }
    recordAnswer(item.source, ok);
    render();
  }

  function nextQuestion() {
    if (!session || session.finished) return;
    if (session.index < session.items.length - 1 && !session.runOver) {
      session.index++;
      render();
    } else finishQuiz();
  }

  function finishQuiz() {
    if (!session || session.finished) return;
    session.finished = true;
    const st = statsOf(session.subjectId);
    if (session.meta.mode === 'chapter' && !session.runOver) {
      const ch = session.meta.chapter;
      let stars = 1;
      if (session.hearts === 5) stars = 3;
      else if (session.hearts >= 3) stars = 2;
      if ((st.stars[ch] || 0) < stars) st.stars[ch] = stars;
      const score = session.correct * 100;
      if ((st.best[ch] || 0) < score) st.best[ch] = score;
    }
    if (session.meta.mode === 'quick') {
      if ((st.quickBest || 0) < session.correct) st.quickBest = session.correct;
    }
    saveState();
    view = 'result';
    render();
  }

  function prevExam() { if (session && session.index > 0) { session.index--; render(); } }
  function nextExam() { if (session && session.index < session.items.length - 1) { session.index++; render(); } }

  function startExamClock() {
    clearInterval(examTimer);
    examTimer = setInterval(() => {
      if (!session || session.kind !== 'exam' || session.finished) { clearInterval(examTimer); return; }
      const remain = Math.max(0, (session.deadline - Date.now()) / 1000);
      const el = document.getElementById('examTimer');
      if (el) { el.textContent = fmtTime(Math.ceil(remain)); el.classList.toggle('low', remain <= 60); }
      if (remain <= 0) submitExam(true);
    }, 500);
  }

  function submitExam(auto) {
    if (!session || session.finished) return;
    const total = session.items.length;
    const answered = session.answers.filter(x => x >= 0).length;
    if (!auto) {
      const msg = answered < total ? ('还有 ' + (total - answered) + ' 题未答，确定交卷吗？') : '确定交卷吗？交卷后不能修改答案。';
      if (!confirm(msg)) return;
    }
    let correct = 0;
    const chTotal = [0, 0, 0, 0, 0], chCorrect = [0, 0, 0, 0, 0];
    session.items.forEach((item, i) => {
      const ok = session.answers[i] === item.answer;
      if (ok) correct++;
      const ch = item.source.chapter;
      if (ch >= 0 && ch < 5) { chTotal[ch]++; if (ok) chCorrect[ch]++; }
      recordAnswer(item.source, ok);
    });
    const st = statsOf(session.subjectId);
    st.answered += total;
    st.correct += correct;
    saveState();
    const score = total ? Math.round(100 * correct / total) : 0;
    const seconds = Math.min(session.secondsTotal, Math.max(0, Math.round((Date.now() - session.startedAt) / 1000)));
    session.examScore = score;
    session.examCorrect = correct;
    session.examTotal = total;
    session.examSeconds = seconds;
    session.examChapterTotal = chTotal;
    session.examChapterCorrect = chCorrect;
    session.answers = session.answers.slice();
    session.finished = true;
    const exams = examsOf(session.subjectId);
    exams.push({ date: new Date().toLocaleString('zh-CN', { hour12: false }), score: score, correct: correct, total: total, seconds: seconds });
    if (exams.length > 50) exams.splice(0, exams.length - 50);
    saveState();
    clearInterval(examTimer);
    view = 'result';
    render();
  }

  function leaveSession() {
    if (!session || session.finished) { session = null; view = 'home'; render(); return; }
    const msg = session.kind === 'exam' ? '考试尚未交卷，确定退出吗？' : '练习尚未完成，确定退出吗？';
    if (!confirm(msg)) return;
    clearInterval(examTimer);
    session = null;
    view = 'home';
    render();
  }

  function retrySession() {
    if (!session || !session.meta.retry) { view = 'home'; render(); return; }
    const r = session.meta.retry;
    if (r.type === 'chapter') startChapter(r.chapter);
    else startQuick();
  }

  // ===================== 页面渲染 =====================
  function topbar() {
    return '<div class="topbar"><div class="brand"><div class="brand-badge">闯</div><div><h1>新思想闯关</h1><small>以题促学</small></div></div><div class="author">作者：派大星</div></div>';
  }
  function footer() {
    return '<div class="footer">作者：派大星 · Web App v1.0 · 数据保存在本机浏览器</div>';
  }
  function subjectPill() {
    const sub = activeSubject();
    return '<button class="subject-pill" data-act="subjects" style="border:1px solid rgba(242,193,78,.35);"><span>当前科目：' + esc(sub.name) + '</span><b>切换 / 导入</b></button>';
  }
  function installTip() {
    const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
    const standalone = window.navigator.standalone || window.matchMedia('(display-mode: standalone)').matches;
    if (ios && !standalone) return '<div class="install-tip">添加到主屏幕：点击 Safari 底部的“分享”按钮 → 选择“添加到主屏幕”，即可像 App 一样打开。</div>';
    return '';
  }
  function pageHead(title, pill, backAct) {
    return '<div class="page-head"><button class="back-btn" data-act="' + backAct + '" aria-label="返回">←</button><h2>' + esc(title) + '</h2>' + (pill ? '<span class="pill">' + esc(pill) + '</span>' : '') + '</div>';
  }

  function render() {
    clearInterval(examTimer);
    examTimer = null;
    if (toast) { toast = ''; }
    let html = '';
    if (view === 'home') html = viewHome();
    else if (view === 'chapters') html = viewChapters();
    else if (view === 'subjects') html = viewSubjects();
    else if (view === 'examSetup') html = viewExamSetup();
    else if (view === 'studyHub') html = viewStudyHub();
    else if (view === 'study') html = viewStudy();
    else if (view === 'wrongbook') html = viewWrongBook();
    else if (view === 'report') html = viewReport();
    else if (view === 'quiz') html = (session && session.finished) ? viewResult() : viewQuiz();
    else if (view === 'exam') html = (session && session.finished) ? viewResult() : viewQuiz();
    else if (view === 'result') html = viewResult();
    else html = viewHome();
    app.innerHTML = html;
    if (view === 'exam' && session && !session.finished) {
      startExamClock();
    }
    window.scrollTo(0, 0);
  }

  function viewHome() {
    const sub = activeSubject();
    const st = statsOf(activeId());
    const wrongTotal = wrongOf(activeId()).length;
    const quickBest = st.quickBest || 0;
    const acc = st.answered ? Math.round(st.correct * 100 / st.answered) : 0;
    return topbar() + subjectPill() + installTip() +
      '<div class="card hero"><div class="kicker">以题促学 · 以学铸魂</div><h2>把题库变成<br>可以闯的关</h2><p>' +
      (sub.builtin ? '内置 60 道题，五章地图；支持随机抽题、模拟考试、错题本与学情报告。' : '当前为自建题库，共 ' + sub.questions.length + ' 道题；数据保存在本机浏览器。') +
      '</p><div class="mode-grid">' +
      '<button class="mode primary" data-act="chapters"><strong>章节闯关</strong><span>按章节练习 · 5 颗心</span></button>' +
      '<button class="mode" data-act="quick"><strong>极速挑战</strong><span>随机 12 题 · 即时解析</span></button>' +
      '<button class="mode exam" data-act="examSetup"><strong>模拟考试</strong><span>整卷计时 · 交卷后评分</span></button>' +
      '<button class="mode hub" data-act="studyHub"><strong>学习中心</strong><span>题库练习 · 错题本 · 学情报告</span></button>' +
      '</div><div class="stat-row"><div class="stat"><b>' + st.answered + '</b><span>累计答题</span></div><div class="stat"><b>' + acc + '%</b><span>正确率</span></div><div class="stat"><b>' + wrongTotal + '</b><span>错题数</span></div></div></div>' +
      '<div class="hint">题库练习、错题本、学情报告都收在“学习中心”。</div>' + footer();
  }

  function viewChapters() {
    const sub = activeSubject();
    const st = statsOf(activeId());
    const counts = chapterCounts(sub.questions);
    const colors = ['#c7474f', '#b7882d', '#355f9f', '#7552a6', '#257c6a'];
    let cards = '';
    for (let i = 0; i < 5; i++) {
      const stars = st.stars[i] || 0;
      cards += '<button class="chapter" data-act="chapter" data-chapter="' + i + '"><span class="num" style="background:' + colors[i] + '">' + '一二三四五'[i] + '</span><span class="info"><strong>' + esc(sub.chapters[i] || ('第' + (i + 1) + '章')) + '</strong><span>' + counts[i] + ' 题 · ' + (stars ? '已获 ' + stars + ' 星' : '尚未挑战') + '</span></span><span class="go">›</span></button>';
    }
    return topbar() + pageHead('章节闯关', '共 ' + sub.questions.length + ' 题', 'home') + cards +
      '<div class="hint">每关 5 颗心，答错或超时扣 1 颗；零失误 3 星，丢 1-2 颗心 2 星。</div>' + footer();
  }

  function viewSubjects() {
    const ids = Object.keys(state.subjects);
    let list = '';
    ids.forEach(id => {
      const s = state.subjects[id];
      const active = id === activeId();
      list += '<div class="card" style="padding:13px;"><div style="display:flex;align-items:center;gap:10px;"><div style="flex:1;min-width:0;"><strong style="display:block;font-size:15px;">' + esc(s.name) + '</strong><span style="color:var(--muted);font-size:12px;">' + (s.builtin ? '内置题库' : '自建题库') + ' · ' + s.questions.length + ' 题' + (active ? ' · 当前科目' : '') + '</span></div>' + (active ? '' : '<button class="small-btn" data-act="switch-subject" data-id="' + esc(id) + '">切换</button>') + (s.builtin ? '' : '<button class="small-btn" data-act="delete-subject" data-id="' + esc(id) + '">删除</button>') + '</div></div>';
    });
    return topbar() + pageHead('选择科目', '共 ' + ids.length + ' 个科目', 'home') + list +
      '<div class="card"><strong style="display:block;font-size:16px;margin-bottom:8px;">导入新题库</strong>' +
      '<div class="form-row"><label>新科目名称（留空则用文件名）</label><input id="importName" type="text" maxlength="20" placeholder="例如：高数、大学英语"></div>' +
      '<div class="form-row"><label>选择题库文件（.txt / .csv）</label><input id="importFile" type="file" accept=".txt,.csv,text/plain,text/csv"></div>' +
      '<div class="btn-row"><button class="btn primary" data-act="import-bank">导入并切换</button><button class="btn" data-act="home">取消</button></div>' +
      '<div class="hint" style="text-align:left;margin-top:10px;">支持桌面版 CSV 表头、[题目] 块，以及“1. 题干 / A. 选项 / 答案：A”格式；题目只保存在本机浏览器，最多 5000 题。</div></div>' + footer();
  }

  function viewExamSetup() {
    const total = activeSubject().questions.length;
    const defCount = Math.min(20, total);
    return topbar() + pageHead('模拟考试', '整卷计时', 'home') +
      '<div class="card"><div class="q-meta"><span>当前科目</span><span>' + esc(activeSubject().name) + '</span></div>' +
      '<p style="color:var(--muted);font-size:13px;line-height:1.7;margin:0 0 12px;">按各章题量比例随机抽题，题目和选项顺序都会打乱；考试过程中不显示对错，交卷或时间到自动评分。错题自动进入错题本。</p>' +
      '<div class="two-col"><div class="form-row"><label>考试题数（1–' + total + '）</label><input id="examCount" type="number" min="1" max="' + total + '" value="' + defCount + '"></div>' +
      '<div class="form-row"><label>考试时间（分钟，1–180）</label><input id="examMinutes" type="number" min="1" max="180" value="20"></div></div>' +
      '<div class="btn-row"><button class="btn primary" data-act="start-exam">开始考试</button><button class="btn" data-act="home">返回首页</button></div></div>' + footer();
  }

  function viewStudyHub() {
    const sub = activeSubject();
    const wrongTotal = wrongOf(activeId()).length;
    const due = dueWrong().length;
    return topbar() + pageHead('学习中心', '3 个工具', 'home') +
      '<button class="big-link" data-act="study"><span><strong>题库练习</strong><span>按章节筛选，逐题查看答案和解析</span></span><span class="tag">' + sub.questions.length + ' 题 ›</span></button>' +
      '<button class="big-link" data-act="wrongbook"><span><strong>错题本</strong><span>自动收集答错和超时题，按间隔复习</span></span><span class="tag">错题 ' + wrongTotal + ' · 今日 ' + due + ' ›</span></button>' +
      '<button class="big-link" data-act="report"><span><strong>学情报告</strong><span>累计答题、正确率、章节星级、错题与考试记录</span></span><span class="tag">查看 ›</span></button>' +
      '<div class="hint">点击卡片进入对应工具；返回按钮回首页。</div>' + footer();
  }

  function viewStudy() {
    const sub = activeSubject();
    let options = '<option value="-1"' + (studyFilter === -1 ? ' selected' : '') + '>全部章节</option>';
    for (let i = 0; i < 5; i++) options += '<option value="' + i + '"' + (studyFilter === i ? ' selected' : '') + '>' + esc(sub.chapters[i] || ('第' + (i + 1) + '章')) + '</option>';
    const qs = sub.questions.filter(q => studyFilter === -1 || q.chapter === studyFilter);
    let html = topbar() + pageHead('题库练习', qs.length + ' 题', 'studyHub') +
      '<div class="form-row"><select id="studyFilter" data-change="study-filter">' + options + '</select></div>';
    if (!qs.length) html += '<div class="card empty">暂无题目</div>';
    qs.forEach((q, idx) => {
      let opts = '<div style="padding-left:4px;margin:6px 0;color:var(--muted);font-size:13px;line-height:1.8;">';
      q.options.forEach((o, i) => { opts += '<div' + (i === q.answer ? ' style="color:var(--green);font-weight:700;"' : '') + '>' + LETTERS[i] + '. ' + esc(o) + '</div>'; });
      opts += '</div>';
      html += '<div class="card" style="padding:14px;"><div class="q-meta"><span>' + esc(q.type) + '</span><span>' + esc(sub.chapters[q.chapter] || '') + '</span></div><div class="review-item" style="border:0;padding:0;"><div class="r-stem" style="font-weight:650;color:var(--text);">' + esc(q.stem) + '</div>' +
        '<details style="margin-top:8px;"><summary style="color:var(--gold);cursor:pointer;font-size:13px;">查看答案与解析</summary>' + opts + '<div class="r-ans">答案：<b class="ok">' + LETTERS[q.answer] + '</b><br>解析：' + esc(q.explanation) + (q.hint ? '<br>提示：' + esc(q.hint) : '') + '</div></details></div></div>';
    });
    return html + footer();
  }

  function viewWrongBook() {
    const list = wrongOf(activeId());
    const due = dueWrong();
    let html = topbar() + pageHead('错题本', '错题 ' + list.length + ' · 今日 ' + due.length, 'studyHub');
    html += '<div class="btn-row"><button class="btn primary" data-act="wrong-start" data-due="1"' + (due.length ? '' : ' disabled') + '>今日复习（' + due.length + ' 题）</button><button class="btn gold" data-act="wrong-start" data-due="0"' + (list.length ? '' : ' disabled') + '>全部错题随机练（' + list.length + ' 题）</button></div>';
    if (!list.length) {
      html += '<div class="card empty">当前科目还没有错题。<br>去闯关、极速挑战或模拟考试试试；答错和超时题会自动收集到这里。</div>';
    } else {
      list.forEach((it, i) => {
        const dueNow = (it.nextReview || '') <= dateKey();
        html += '<div class="card" style="padding:13px;"><div class="q-meta"><span>' + esc(activeSubject().chapters[it.chapter] || '') + '</span><span>' + (dueNow ? '今天到期' : '下次复习 ' + esc(it.nextReview || '')) + '</span></div>' +
          '<div style="font-size:14px;line-height:1.6;margin-bottom:5px;">' + esc(it.stem) + '</div>' +
          '<div style="color:var(--muted);font-size:12px;margin-bottom:9px;">错 ' + (it.wrongCount || 0) + ' 次 · 连对 ' + (it.streak || 0) + ' 次' + ((it.streak || 0) >= 3 ? ' · 已掌握' : '') + '</div>' +
          '<div class="btn-row" style="margin-top:0;"><button class="btn" data-act="wrong-one" data-index="' + i + '">练习这题</button><button class="btn" data-act="wrong-remove" data-index="' + i + '">移出</button></div></div>';
      });
    }
    html += '<div class="hint">复习间隔：答错后次日；答对后按 3 / 7 / 15 / 30 天延长。答对不会自动移出，可手动移出。</div>' + footer();
    return html;
  }

  function viewReport() {
    const sub = activeSubject();
    const st = statsOf(activeId());
    const wrong = wrongOf(activeId());
    const due = dueWrong();
    const exams = examsOf(activeId());
    const acc = st.answered ? Math.round(st.correct * 100 / st.answered) : 0;
    const mastered = wrong.filter(x => (x.streak || 0) >= 3).length;
    const counts = chapterCounts(sub.questions);
    let rows = '';
    for (let i = 0; i < 5; i++) {
      const wc = wrong.filter(x => x.chapter === i).length;
      const dc = wrong.filter(x => x.chapter === i && (x.nextReview || '') <= dateKey()).length;
      rows += '<tr><td>' + esc(sub.chapters[i] || ('第' + (i + 1) + '章')) + '</td><td>' + counts[i] + '</td><td>' + (st.stars[i] || 0) + ' / 3</td><td>' + wc + '</td><td>' + dc + '</td></tr>';
    }
    let examHtml = '';
    if (!exams.length) examHtml = '<div class="hint" style="text-align:left;">暂无模拟考试记录。</div>';
    else {
      examHtml = '<table class="table"><thead><tr><th>时间</th><th>得分</th><th>正确</th><th>用时</th></tr></thead><tbody>';
      exams.slice(-8).reverse().forEach(e => { examHtml += '<tr><td>' + esc(e.date) + '</td><td>' + e.score + ' 分</td><td>' + e.correct + '/' + e.total + '</td><td>' + fmtTime(e.seconds) + '</td></tr>'; });
      examHtml += '</tbody></table>';
    }
    return topbar() + pageHead('学情报告', esc(sub.name), 'studyHub') +
      '<div class="card"><div class="report-grid"><div class="stat"><b>' + st.answered + '</b><span>累计答题</span></div><div class="stat"><b>' + acc + '%</b><span>正确率</span></div><div class="stat"><b>' + (st.quickBest || 0) + '</b><span>极速最佳</span></div><div class="stat"><b>' + wrong.length + '</b><span>错题数</span></div><div class="stat"><b>' + due.length + '</b><span>今日待复习</span></div><div class="stat"><b>' + mastered + '</b><span>已掌握</span></div></div></div>' +
      '<div class="card"><strong style="display:block;margin-bottom:8px;">章节统计</strong><table class="table"><thead><tr><th>章节</th><th>题数</th><th>星级</th><th>错题</th><th>待复习</th></tr></thead><tbody>' + rows + '</tbody></table></div>' +
      '<div class="card"><strong style="display:block;margin-bottom:8px;">模拟考试记录</strong>' + examHtml + '</div>' +
      '<div class="btn-row"><button class="btn primary" data-act="examSetup">开始模拟考试</button><button class="btn" data-act="wrongbook">进入错题本</button></div>' + footer();
  }

  function viewQuiz() {
    if (!session || !session.items.length) return viewHome();
    const item = session.items[session.index];
    const total = session.items.length;
    const sel = session.answers[session.index];
    const isExam = session.kind === 'exam';
    const revealed = !isExam && sel >= 0;
    let opts = '';
    item.options.forEach((o, i) => {
      let cls = 'option';
      if (revealed) {
        if (i === item.answer) cls += ' correct';
        else if (i === sel) cls += ' wrong';
        else cls += ' dim';
      } else if (sel === i) cls += ' selected';
      opts += '<button class="' + cls + '" data-act="answer" data-opt="' + i + '"' + (revealed ? ' disabled' : '') + '><span class="letter">' + LETTERS[i] + '</span><span>' + esc(o) + '</span></button>';
    });
    const answeredCount = session.answers.filter(x => x >= 0).length;
    const pct = Math.round(((isExam ? answeredCount : session.answered) / total) * 100);
    let metaRight = '';
    if (isExam) metaRight = '<span class="timer' + ((session.deadline - Date.now()) / 1000 <= 60 ? ' low' : '') + '" id="examTimer">' + fmtTime((session.deadline - Date.now()) / 1000) + '</span>';
    else metaRight = '<span class="hearts">' + '♥'.repeat(session.hearts) + '♡'.repeat(5 - session.hearts) + '</span>';
    let html = topbar() + pageHead(isExam ? '模拟考试' : session.title, (session.index + 1) + ' / ' + total, 'leave-quiz') +
      '<div class="quiz-top"><span class="tag">' + (isExam ? '已答 ' + answeredCount + ' / ' + total : (revealed ? (sel === item.answer ? '答对了' : '答错了') : '请选择答案')) + '</span>' + metaRight + '</div>' +
      '<div class="progress"><i style="width:' + pct + '%"></i></div>' +
      '<div class="card question-card"><div class="q-meta"><span class="kind">' + esc(item.type) + '</span><span>' + esc(chapterName(item.chapter)) + '</span></div><div class="stem">' + esc(item.stem) + '</div>' + opts;
    if (revealed) {
      const ok = sel === item.answer;
      html += '<div class="explain"><div class="feedback ' + (ok ? 'ok' : 'bad') + '">' + (ok ? '✓ 回答正确' : '✗ 回答错误') + ' · 正确答案：' + LETTERS[item.answer] + '</div><b>解析：</b>' + esc(item.explanation) + (item.hint ? '<br><b>提示：</b>' + esc(item.hint) : '') + '</div>';
    }
    html += '</div>';
    if (isExam) {
      html += '<div class="btn-row"><button class="btn" data-act="exam-prev"' + (session.index === 0 ? ' disabled' : '') + '>← 上一题</button><button class="btn" data-act="exam-next"' + (session.index >= total - 1 ? ' disabled' : '') + '>下一题 →</button></div>' +
        '<div class="btn-row"><button class="btn primary block" data-act="exam-submit">提交试卷</button></div>';
    } else {
      html += '<div class="btn-row"><button class="btn primary block" data-act="next">' + (session.runOver || session.index >= total - 1 ? '查看结果' : '下一题 →') + '</button></div>';
    }
    return html + footer();
  }

  function reviewListHtml() {
    let html = '';
    session.items.forEach((item, i) => {
      const sel = session.answers[i];
      const ok = sel === item.answer;
      const selText = sel >= 0 ? LETTERS[sel] + '. ' + item.options[sel] : '未作答';
      html += '<div class="review-item"><div class="r-head">第 ' + (i + 1) + ' 题 · ' + esc(item.type) + ' · ' + esc(chapterName(item.chapter)) + '</div><div class="r-stem">' + esc(item.stem) + '</div><div class="r-ans"><span class="badge ' + (ok ? 'ok' : 'bad') + '">' + (ok ? '正确' : '错误') + '</span>你的答案：' + esc(selText) + '<br>正确答案：<b class="ok">' + LETTERS[item.answer] + '. ' + esc(item.options[item.answer]) + '</b><br>解析：' + esc(item.explanation) + '</div></div>';
    });
    return '<div class="card">' + html + '</div>';
  }

  function viewResult() {
    if (!session) return viewHome();
    const isExam = session.kind === 'exam';
    let head;
    if (isExam) {
      const color = session.examScore >= 85 ? 'var(--green)' : (session.examScore >= 60 ? 'var(--gold)' : 'var(--red)');
      head = '<div class="card hero"><div class="kicker">模拟考试成绩</div><div style="font-size:64px;font-weight:900;color:' + color + ';line-height:1.1;">' + session.examScore + '<span style="font-size:18px;color:var(--muted);"> 分 / 100</span></div><p>正确 ' + session.examCorrect + ' / ' + session.examTotal + ' 题 · 用时 ' + fmtTime(session.examSeconds) + '</p></div>';
      if (session.examChapterTotal) {
        let rows = '';
        for (let i = 0; i < 5; i++) {
          if (!session.examChapterTotal[i]) continue;
          const cc = session.examChapterCorrect[i], tt = session.examChapterTotal[i];
          rows += '<tr><td>' + esc(chapterName(i)) + '</td><td>' + cc + '/' + tt + '</td><td>' + Math.round(cc * 100 / tt) + '%</td></tr>';
        }
        head += '<div class="card"><strong style="display:block;margin-bottom:8px;">章节正确率</strong><table class="table"><thead><tr><th>章节</th><th>正确</th><th>正确率</th></tr></thead><tbody>' + rows + '</tbody></table></div>';
      }
    } else {
      head = '<div class="card hero"><div class="kicker">练习完成</div><div style="font-size:42px;font-weight:900;color:var(--gold);line-height:1.2;">' + session.correct + ' / ' + session.answered + '</div><p>' + esc(session.title) + ' · 答对 ' + session.correct + ' 题' + (session.runOver ? ' · 生命用完' : '') + (session.hearts ? ' · 剩余 ' + session.hearts + ' 颗心' : '') + '</p></div>';
    }
    let buttons = '';
    if (isExam) buttons = '<div class="btn-row"><button class="btn primary" data-act="examSetup">再考一次</button><button class="btn" data-act="wrongbook">错题本</button></div>' +
      '<div class="btn-row"><button class="btn" data-act="studyHub">学习中心</button><button class="btn" data-act="home">返回首页</button></div>';
    else buttons = '<div class="btn-row">' + (session.meta.retry ? '<button class="btn primary" data-act="retry">再来一组</button>' : '') + '<button class="btn" data-act="wrongbook">错题本</button><button class="btn" data-act="home">返回首页</button></div>';
    return topbar() + pageHead(isExam ? '模拟考试成绩' : '练习结果', '', 'home') + head + '<div class="card" style="padding:6px 14px;">' + (isExam ? '<strong style="display:block;padding:10px 0 4px;">逐题解析</strong>' : '') + reviewListHtml() + '</div>' + buttons + footer();
  }

  // ===================== 交互 =====================
  function showToast(msg) { alert(msg); }

  function currentWrongItems(dueOnly) {
    return wrongOf(activeId()).filter(x => !dueOnly || (x.nextReview || '') <= dateKey());
  }

  function handleAct(act, el) {
    if (act === 'home') { clearInterval(examTimer); session = null; view = 'home'; render(); }
    else if (act === 'chapters') { view = 'chapters'; render(); }
    else if (act === 'subjects') { view = 'subjects'; render(); }
    else if (act === 'studyHub') { view = 'studyHub'; render(); }
    else if (act === 'study') { view = 'study'; render(); }
    else if (act === 'wrongbook') { view = 'wrongbook'; render(); }
    else if (act === 'report') { view = 'report'; render(); }
    else if (act === 'examSetup') { view = 'examSetup'; render(); }
    else if (act === 'chapter') startChapter(parseInt(el.dataset.chapter, 10));
    else if (act === 'quick') startQuick();
    else if (act === 'start-exam') {
      const c = document.getElementById('examCount') ? document.getElementById('examCount').value : 20;
      const m = document.getElementById('examMinutes') ? document.getElementById('examMinutes').value : 20;
      startExam(c, m);
    }
    else if (act === 'answer') selectOption(parseInt(el.dataset.opt, 10));
    else if (act === 'next') nextQuestion();
    else if (act === 'exam-prev') prevExam();
    else if (act === 'exam-next') nextExam();
    else if (act === 'exam-submit') submitExam(false);
    else if (act === 'leave-quiz') leaveSession();
    else if (act === 'retry') retrySession();
    else if (act === 'switch-subject') {
      const id = el.dataset.id;
      if (state.subjects[id]) { state.active = id; saveState(); view = 'home'; render(); }
    }
    else if (act === 'delete-subject') {
      const id = el.dataset.id;
      const s = state.subjects[id];
      if (!s || s.builtin) return;
      if (!confirm('删除科目“' + s.name + '”及其题库、进度和错题记录？')) return;
      delete state.subjects[id]; delete state.stats[id]; delete state.wrong[id]; delete state.exams[id];
      if (state.active === id) state.active = 'builtin';
      saveState(); render();
    }
    else if (act === 'import-bank') importBank();
    else if (act === 'wrong-start') startWrongQuiz(currentWrongItems(el.dataset.due === '1'));
    else if (act === 'wrong-one') {
      const list = wrongOf(activeId());
      const it = list[parseInt(el.dataset.index, 10)];
      if (it) startWrongQuiz([it]);
    }
    else if (act === 'wrong-remove') {
      const list = wrongOf(activeId());
      const idx = parseInt(el.dataset.index, 10);
      if (idx >= 0 && idx < list.length && confirm('把这道题移出错题本？')) { list.splice(idx, 1); saveState(); render(); }
    }
  }

  function importBank() {
    const nameEl = document.getElementById('importName');
    const fileEl = document.getElementById('importFile');
    if (!fileEl || !fileEl.files || !fileEl.files.length) { alert('请先选择题库文件（.txt 或 .csv）。'); return; }
    const file = fileEl.files[0];
    const reader = new FileReader();
    reader.onload = function () {
      try {
        const qs = parseBank(String(reader.result || ''));
        const name = ((nameEl && nameEl.value.trim()) || file.name.replace(/\.[^.]+$/, '') || '自定义题库').slice(0, 20);
        let finalName = name, n = 2;
        while (Object.keys(state.subjects).some(id => state.subjects[id].name.toLowerCase() === finalName.toLowerCase())) { finalName = (name.slice(0, 17) + '(' + n + ')').slice(0, 20); n++; }
        const id = 'c' + Date.now().toString(36) + Math.floor(Math.random() * 1000);
        state.subjects[id] = { id: id, name: finalName, builtin: false, chapters: ['第一章', '第二章', '第三章', '第四章', '第五章'], questions: qs };
        state.active = id;
        state.stats[id] = defaultStats();
        state.wrong[id] = [];
        state.exams[id] = [];
        saveState();
        alert('导入成功：' + finalName + '，共 ' + qs.length + ' 道题。');
        view = 'home';
        render();
      } catch (e) { alert('导入失败：' + e.message); }
    };
    reader.onerror = function () { alert('读取文件失败。'); };
    reader.readAsText(file, 'utf-8');
  }

  document.addEventListener('click', function (e) {
    const el = e.target.closest('[data-act]');
    if (!el) return;
    handleAct(el.dataset.act, el);
  });
  document.addEventListener('change', function (e) {
    if (e.target && e.target.dataset.change === 'study-filter') {
      studyFilter = parseInt(e.target.value, 10);
      render();
    }
  });

  // 启动
  render();
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('./sw.js').catch(function () { });
    });
  }
})();
