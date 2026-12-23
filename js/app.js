/*
 * 边狱弗一把 · 人格技能猜谜 — 界面与交互
 * 依赖 js/data.js（window.LIMBUS_DATA）与 js/core.js（window.LimbusCore）。
 */
(function () {
  'use strict';

  var dataset = window.LIMBUS_DATA;
  var core = window.LimbusCore;
  if (!dataset || !core) return;

  var allSkills = dataset.skills.slice();
  var allById = new Map(allSkills.map(function (skill) { return [skill.id, skill]; }));
  var POOLS = {
    easy: { label: '简易版', skills: allSkills.filter(function (skill) { return skill.easy === true; }) },
    full: { label: '完全版', skills: allSkills.slice() },
  };
  var stats = dataset.stats;
  var issues = dataset.issues || [];

  var GUESS_OPTIONS = core.GUESS_OPTIONS;
  var DEFAULT_GUESSES = core.DEFAULT_GUESSES;
  var STORE_POOL = 'limbus-friyiba.pool.v2';
  var STORE_GUESSES = 'limbus-friyiba.guesses.v2';
  var STORE_ROUND_PREFIX = 'limbus-friyiba.round.v2.';
  var DEFAULT_MESSAGE = '可按技能名、类别、人格搜索；支持「二协会 / 二协」等协会别名及「血魔」联想，空格组合条件。';
  var HINT_MESSAGE = '↑↓ 选择候选 · Enter 确认 · Esc 收起';
  var ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'];

  var COLUMNS = [
    { key: 'personality', className: 'tile-personality col-personality' },
    { key: 'category', className: 'tile-category col-category' },
    { key: 'skillName', className: 'tile-name col-name' },
    { key: 'sinAffinity', className: 'tile-sin col-sin' },
    { key: 'coins', className: 'tile-coins col-coins' },
    { key: 'skillType', className: 'tile-type col-type' },
    { key: 'keywords', className: 'tile-keywords col-keywords' },
  ];

  var els = {
    rulesBtn: document.getElementById('rulesBtn'),
    newGameBtn: document.getElementById('newGameBtn'),
    rulesModal: document.getElementById('rulesModal'),
    rulesCloseBtn: document.getElementById('rulesCloseBtn'),
    rulesDoneBtn: document.getElementById('rulesDoneBtn'),
    rulesDataNote: document.getElementById('rulesDataNote'),
    gameCard: document.querySelector('.game-card'),
    startScreen: document.getElementById('startScreen'),
    startActions: document.getElementById('startActions'),
    startBtn: document.getElementById('startBtn'),
    poolChooser: document.getElementById('poolChooser'),
    poolOptions: Array.prototype.slice.call(document.querySelectorAll('.pool-option')),
    confirmStartBtn: document.getElementById('confirmStartBtn'),
    gameArea: document.getElementById('gameArea'),
    poolSkillCount: document.getElementById('poolSkillCount'),
    poolIdentityCount: document.getElementById('poolIdentityCount'),
    footerQuality: document.getElementById('footerQuality'),
    roundStatus: document.getElementById('roundStatus'),
    statusTitle: document.getElementById('statusTitle'),
    statusDetail: document.getElementById('statusDetail'),
    boardRows: document.getElementById('boardRows'),
    playArea: document.getElementById('playArea'),
    guessForm: document.getElementById('guessForm'),
    combo: document.getElementById('combo'),
    guessInput: document.getElementById('guessInput'),
    guessList: document.getElementById('guessList'),
    submitBtn: document.getElementById('submitBtn'),
    inputMessage: document.getElementById('inputMessage'),
    resultPanel: document.getElementById('resultPanel'),
    poolButtons: Array.prototype.slice.call(document.querySelectorAll('.pool-btn')),
    guessButtons: Array.prototype.slice.call(document.querySelectorAll('.guess-count-btn')),
  };

  var pool = loadPool();
  var maxGuesses = loadGuessSetting();
  var savedRound = loadRound();
  var round = savedRound || core.createRound(activeSkills(), { maxGuesses: maxGuesses, rng: secureRandom, datasetVersion: dataset.datasetVersion });
  if (!savedRound) persistRound();
  var suggestions = [];
  var activeIndex = -1;
  var selectedId = null;
  var lastFocusedBeforeModal = null;
  var started = false;
  var pendingPool = 'easy';

  /* ------------------------------------------------------------------------
     本地存储与随机数
     ------------------------------------------------------------------------ */

  function storageGet(key) {
    try { return window.localStorage.getItem(key); } catch (err) { return null; }
  }

  function storageSet(key, value) {
    try { window.localStorage.setItem(key, value); return true; } catch (err) { return false; }
  }

  function loadPool() {
    var saved = storageGet(STORE_POOL);
    return saved === 'full' || saved === 'easy' ? saved : 'easy';
  }

  function loadGuessSetting() {
    var saved = Number(storageGet(STORE_GUESSES));
    return GUESS_OPTIONS.indexOf(saved) !== -1 ? saved : DEFAULT_GUESSES;
  }

  function activeSkills() {
    return POOLS[pool].skills;
  }

  function roundKey(poolKey, guessCount) {
    return STORE_ROUND_PREFIX + poolKey + '.' + guessCount;
  }

  function loadRound() {
    var raw = storageGet(roundKey(pool, maxGuesses));
    if (!raw) return null;
    try { return core.restoreRound(JSON.parse(raw), activeSkills(), dataset.datasetVersion); } catch (err) { return null; }
  }

  function persistRound() {
    storageSet(roundKey(pool, maxGuesses), JSON.stringify(round));
  }

  function secureRandom() {
    try {
      if (window.crypto && window.crypto.getRandomValues) {
        var values = new Uint32Array(1);
        window.crypto.getRandomValues(values);
        return values[0] / 4294967296;
      }
    } catch (err) { /* 回退 */ }
    return Math.random();
  }

  /* ------------------------------------------------------------------------
     DOM 工具
     ------------------------------------------------------------------------ */

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  }

  function svgIcon(id, className) {
    var svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    if (className) svg.setAttribute('class', className);
    svg.setAttribute('aria-hidden', 'true');
    var use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
    use.setAttribute('href', '#' + id);
    svg.appendChild(use);
    return svg;
  }

  function categoryGlyph(category) {
    switch (category) {
      case '一技能': return 'I';
      case '二技能': return 'II';
      case '三技能': return 'III';
      case '守备': return 'IV';
      default: return String(category || '?').slice(0, 1);
    }
  }

  /* ------------------------------------------------------------------------
     静态元信息（完全由导入的数据决定）
     ------------------------------------------------------------------------ */

  function renderMetadata() {
    var active = activeSkills();
    var activeIdentities = new Set(active.map(function (skill) { return skill.personality; }));
    els.poolSkillCount.textContent = String(active.length);
    els.poolIdentityCount.textContent = String(activeIdentities.size);
    els.gameCard.dataset.maxGuesses = String(round.maxGuesses);

    els.poolButtons.forEach(function (btn) {
      var activePool = btn.dataset.pool === pool;
      btn.classList.toggle('is-active', activePool);
      btn.setAttribute('aria-pressed', activePool ? 'true' : 'false');
      var small = btn.querySelector('small');
      if (small && POOLS[btn.dataset.pool]) small.textContent = POOLS[btn.dataset.pool].skills.length + ' 条';
    });
    els.poolOptions.forEach(function (btn) {
      var key = btn.dataset.startPool;
      if (!POOLS[key]) return;
      var poolIdentities = new Set(POOLS[key].skills.map(function (skill) { return skill.personality; })).size;
      var small = btn.querySelector('small');
      if (small) small.textContent = POOLS[key].skills.length + ' 条 · ' + poolIdentities + ' 个人格';
    });
    els.guessButtons.forEach(function (btn) {
      var activeCount = Number(btn.dataset.guesses) === round.maxGuesses;
      btn.classList.toggle('is-active', activeCount);
      btn.setAttribute('aria-pressed', activeCount ? 'true' : 'false');
    });

    els.footerQuality.textContent = '简易版 ' + POOLS.easy.skills.length + ' 条 · 完全版 ' + POOLS.full.skills.length + ' 条';

    var notes = [
      '当前题库由《' + dataset.source.workbook + '》导入：Excel 中填充黄色的 ' + POOLS.easy.skills.length + ' 条技能组成简易版；全部 ' + stats.playable + ' 条技能组成完全版。',
    ];
    if (stats.missingValues > 0) {
      notes.push('原表有 ' + stats.missingValues + ' 处字段留空，已按「—」原样收录，不会因此丢弃技能。');
    }
    var pending = stats.flagged + stats.incomplete + stats.duplicates;
    if (pending > 0) {
      var rows = issues.map(function (issue) { return issue.row; }).sort(function (a, b) { return a - b; });
      els.footerQuality.title = '以下 Excel 行暂未进入可玩题库：第 ' + rows.join('、') + ' 行';
      notes.push('另有 ' + pending + ' 条记录因缺少身份字段、格式无效或重复暂未收录（Excel 第 ' + rows.join('、') + ' 行）。');
    } else {
      els.footerQuality.title = '';
    }
    els.rulesDataNote.textContent = notes.join('');
  }

  /* ------------------------------------------------------------------------
     渲染
     ------------------------------------------------------------------------ */

  function renderAll(options) {
    var animateLast = !!(options && options.animateLast);
    renderToolbar();
    renderBoard(animateLast);
    renderPlayArea();
  }

  function renderToolbar() {
    var used = round.guesses.length;
    var remaining = core.getRemaining(round);
    els.roundStatus.classList.remove('is-won', 'is-lost');

    if (round.status === 'playing') {
      if (used === 0) {
        els.statusTitle.textContent = '等待第一猜';
        els.statusDetail.textContent = '正在读取技能档案 · 共 ' + round.maxGuesses + ' 次机会';
      } else {
        els.statusTitle.textContent = '尚未命中 · 继续查档';
        els.statusDetail.textContent = '已猜 ' + used + ' / ' + round.maxGuesses + ' 次 · 还剩 ' + remaining + ' 次机会';
      }
    } else if (round.status === 'won') {
      els.roundStatus.classList.add('is-won');
      els.statusTitle.textContent = used === 1 ? '一击即中！' : '目标已锁定';
      els.statusDetail.textContent = used === 1 ? '只用 1 次猜测就锁定了答案' : '第 ' + used + ' 次猜测命中 · 还剩 ' + remaining + ' 次机会';
    } else {
      els.roundStatus.classList.add('is-lost');
      els.statusTitle.textContent = '机会已用尽';
      els.statusDetail.textContent = round.maxGuesses + ' 次猜测全部用完 · 答案已揭晓';
    }
  }

  function renderBoard(animateLast) {
    var target = core.getTarget(round, activeSkills());
    var fragment = document.createDocumentFragment();
    var newGuessIndex = animateLast ? round.guesses.length - 1 : -1;

    round.guesses.forEach(function (id, index) {
      var guess = allById.get(id);
      if (!guess) return;
      fragment.appendChild(buildGuessRow(guess, target, animateLast && index === newGuessIndex));
    });

    for (var i = round.guesses.length; i < round.maxGuesses; i++) {
      fragment.appendChild(buildEmptyRow(i));
    }
    els.boardRows.replaceChildren(fragment);
  }

  function buildEmptyRow(index) {
    var row = el('div', 'empty-row');
    row.setAttribute('role', 'row');
    row.setAttribute('aria-hidden', 'true');
    for (var i = 0; i < COLUMNS.length; i++) {
      var cell = el('span', 'empty-cell' + (i === 0 ? ' col-personality' : ''));
      if (i === 0) cell.textContent = ROMAN[index] || String(index + 1);
      row.appendChild(cell);
    }
    return row;
  }

  function buildGuessRow(guess, target, animate) {
    var result = core.evaluateGuess(guess, target);
    var row = el('div', 'guess-row' + (animate ? ' row-enter' : '') + (result.isCorrect ? ' is-win' : ''));
    row.setAttribute('role', 'row');
    row.dataset.skillId = guess.id;
    row.dataset.sourceRow = String(guess.sourceRow);

    COLUMNS.forEach(function (column, columnIndex) {
      var info = result.cells[column.key];
      var tile = el('div', 'tile ' + column.className + ' tile-' + info.state);
      tile.setAttribute('role', 'cell');
      tile.style.setProperty('--col', String(columnIndex));
      tile.title = describeCell(column.key, info);
      tile.setAttribute('aria-label', tile.title);
      var shown = info.value === '' || info.value == null ? '—' : info.value;
      var valueNode = column.key === 'coins'
        ? el('span', 'tile-number', String(info.value))
        : el('span', 'tile-value', shown);
      tile.appendChild(valueNode);
      row.appendChild(tile);
    });
    return row;
  }

  function describeCell(key, info) {
    var labels = {
      personality: '所属人格',
      category: '技能类别',
      skillName: '技能名',
      sinAffinity: '罪孽属性',
      coins: '硬币数量',
      skillType: '技能属性',
      keywords: '关键词',
    };
    var shown = info.value === '' || info.value == null ? '—' : info.value;
    if (key === 'keywords' && info.state === 'close') {
      return labels[key] + ' ' + shown + '：包含与答案相同的关键词，但不完全相同';
    }
    if (key === 'personality' && info.state === 'close') {
      return labels[key] + ' ' + shown + '：属于同一个人，但不是同一个人格';
    }
    return labels[key] + ' ' + shown + '：' + (info.state === 'exact' ? '与答案相同' : '与答案不同');
  }

  function renderPlayArea() {
    if (round.status === 'playing') {
      els.playArea.hidden = false;
      els.guessForm.hidden = false;
      els.resultPanel.hidden = true;
      els.resultPanel.replaceChildren();
      els.guessInput.disabled = false;
      els.submitBtn.disabled = false;
      return;
    }
    closeSuggestions();
    els.playArea.hidden = true;
    renderResult();
  }

  function renderResult() {
    var won = round.status === 'won';
    var target = core.getTarget(round, activeSkills());
    if (!target) return;
    var attempts = round.guesses.length;
    var panel = els.resultPanel;

    panel.className = 'result ' + (won ? 'is-win' : 'is-lose');
    panel.setAttribute('role', 'status');
    panel.setAttribute('aria-live', 'polite');
    panel.replaceChildren();

    var emblem = el('div', 'result-emblem');
    emblem.appendChild(svgIcon(won ? 'i-check' : 'i-target', 'icon'));

    var copy = el('div', 'result-copy');
    var kicker = el('span', 'result-kicker', won ? 'TARGET LOCKED // 目标锁定' : 'ATTEMPTS EXHAUSTED // 机会用尽');
    var title = el('h3', 'result-title');
    var lead = won
      ? (attempts === 1 ? '一击即中！答案就是 ' : '第 ' + attempts + ' 次猜测，完全命中！答案就是 ')
      : '机会用尽，本局答案是 ';
    title.appendChild(document.createTextNode(lead));
    title.appendChild(el('strong', '', target.skillName));
    title.appendChild(document.createTextNode('。'));

    var desc = el('p', 'result-desc');
    var facts = [
      target.personality,
      target.category,
      target.sinAffinity || '—',
      target.coins + ' 枚硬币',
      target.skillType || '技能属性 —',
      '关键词：' + target.keywords,
    ];
    facts.forEach(function (fact, index) {
      if (index > 0) desc.appendChild(el('span', 'dot', '·'));
      desc.appendChild(document.createTextNode(fact));
    });
    copy.appendChild(kicker);
    copy.appendChild(title);
    copy.appendChild(desc);

    var again = el('button', 'btn btn-primary btn-again');
    again.type = 'button';
    again.id = 'againBtn';
    again.appendChild(svgIcon('i-refresh', 'icon'));
    again.appendChild(document.createTextNode('再来一局'));
    again.addEventListener('click', startNewRound);

    panel.appendChild(emblem);
    panel.appendChild(copy);
    panel.appendChild(again);
    panel.hidden = false;
  }

  function focusAgainButton() {
    window.requestAnimationFrame(function () {
      var btn = document.getElementById('againBtn');
      if (btn) btn.focus({ preventScroll: false });
    });
  }

  /* ------------------------------------------------------------------------
     消息与错误提示
     ------------------------------------------------------------------------ */

  function setMessage(text, tone) {
    els.inputMessage.textContent = text;
    els.inputMessage.className = 'input-message' + (tone ? ' is-' + tone : '');
  }

  function markInvalid() {
    els.combo.classList.add('is-invalid');
    els.guessInput.setAttribute('aria-invalid', 'true');
    els.guessForm.classList.remove('is-shaking');
    void els.guessForm.offsetWidth;
    els.guessForm.classList.add('is-shaking');
  }

  function clearInvalid() {
    els.combo.classList.remove('is-invalid');
    els.guessInput.removeAttribute('aria-invalid');
    els.guessForm.classList.remove('is-shaking');
  }

  /* ------------------------------------------------------------------------
     三维联想候选框
     ------------------------------------------------------------------------ */

  function updateSuggestions() {
    var query = els.guessInput.value;
    if (!query.trim()) {
      closeSuggestions();
      return;
    }
    suggestions = core.searchSkills(activeSkills(), query, 12);
    activeIndex = suggestions.length ? 0 : -1;
    paintSuggestions(query);
  }

  function paintSuggestions(query) {
    els.guessList.replaceChildren();
    els.guessList.hidden = false;
    els.combo.classList.add('is-open');

    if (!suggestions.length) {
      var empty = el('li', 'combo-empty');
      empty.setAttribute('role', 'presentation');
      empty.appendChild(svgIcon('i-search', 'icon'));
      empty.appendChild(el('span', '', '当前题库没有匹配「' + query.trim() + '」的技能，试试技能名、技能类别或所属人格的片段。'));
      els.guessList.appendChild(empty);
      els.guessInput.setAttribute('aria-expanded', 'false');
      els.guessInput.removeAttribute('aria-activedescendant');
      return;
    }

    suggestions.forEach(function (skill, index) {
      var option = el('li', 'combo-option' + (index === activeIndex ? ' is-active' : ''));
      option.id = 'suggestion-' + skill.id;
      option.setAttribute('role', 'option');
      option.setAttribute('aria-selected', index === activeIndex ? 'true' : 'false');
      option.dataset.index = String(index);

      var glyph = el('span', 'option-glyph', categoryGlyph(skill.category));
      glyph.setAttribute('aria-hidden', 'true');
      option.appendChild(glyph);

      var textWrap = el('span', 'option-text');
      textWrap.appendChild(el('span', 'option-name', skill.skillName));
      var meta = el('span', 'option-meta');
      meta.appendChild(el('b', '', skill.category));
      meta.appendChild(el('i', '', '·'));
      meta.appendChild(document.createTextNode(skill.personality));
      textWrap.appendChild(meta);
      option.appendChild(textWrap);
      option.appendChild(el('span', 'option-hint', 'ENTER'));

      option.addEventListener('pointerdown', function (event) { event.preventDefault(); });
      option.addEventListener('mousemove', function () { setActiveSuggestion(index); });
      option.addEventListener('click', function () { selectSuggestion(index); });
      els.guessList.appendChild(option);
    });

    els.guessInput.setAttribute('aria-expanded', 'true');
    syncActiveSuggestion();
  }

  function syncActiveSuggestion(scrollIntoView) {
    var options = els.guessList.querySelectorAll('[role="option"]');
    options.forEach(function (option, index) {
      var active = index === activeIndex;
      option.classList.toggle('is-active', active);
      option.setAttribute('aria-selected', active ? 'true' : 'false');
      if (active && scrollIntoView) {
        var top = option.offsetTop;
        var bottom = top + option.offsetHeight;
        if (top < els.guessList.scrollTop) els.guessList.scrollTop = top;
        else if (bottom > els.guessList.scrollTop + els.guessList.clientHeight) {
          els.guessList.scrollTop = bottom - els.guessList.clientHeight;
        }
      }
    });
    if (activeIndex >= 0 && suggestions[activeIndex]) {
      els.guessInput.setAttribute('aria-activedescendant', 'suggestion-' + suggestions[activeIndex].id);
    } else {
      els.guessInput.removeAttribute('aria-activedescendant');
    }
  }

  function setActiveSuggestion(index) {
    if (!suggestions.length) return;
    if (index === activeIndex) return;
    activeIndex = (index + suggestions.length) % suggestions.length;
    syncActiveSuggestion(true);
  }

  function selectSuggestion(index) {
    var skill = suggestions[index];
    if (!skill) return;
    selectedId = skill.id;
    els.guessInput.value = core.skillLabel(skill);
    clearInvalid();
    closeSuggestions();
    setMessage('已填入「' + skill.skillName + '」（' + skill.category + ' · ' + skill.personality + '）。按 Enter 或点击「提交猜测」验证。', 'info');
    els.guessInput.focus();
    try { els.guessInput.setSelectionRange(els.guessInput.value.length, els.guessInput.value.length); } catch (err) { /* 忽略 */ }
  }

  function closeSuggestions() {
    suggestions = [];
    activeIndex = -1;
    els.guessList.hidden = true;
    els.guessList.replaceChildren();
    els.combo.classList.remove('is-open');
    els.guessInput.setAttribute('aria-expanded', 'false');
    els.guessInput.removeAttribute('aria-activedescendant');
  }

  /* ------------------------------------------------------------------------
     提交与开局
     ------------------------------------------------------------------------ */

  function handleSubmit() {
    if (!round || round.status !== 'playing') return;
    var raw = els.guessInput.value.trim();
    if (!raw) {
      setMessage('先输入技能名、技能类别或所属人格，再从候选中选择要猜的技能。', 'error');
      markInvalid();
      els.guessInput.focus();
      return;
    }

    var chosen = null;
    if (selectedId && allById.has(selectedId)) {
      var selected = allById.get(selectedId);
      if (core.normalizeText(els.guessInput.value) === core.normalizeText(core.skillLabel(selected))) chosen = selected;
      else selectedId = null;
    }

    if (!chosen) {
      var resolved = core.resolveSkill(activeSkills(), raw);
      if (resolved.error === 'ambiguous') {
        setMessage('「' + raw + '」对应 ' + resolved.matches.length + ' 个同名技能，请从候选中选择带人格的完整条目。', 'error');
        markInvalid();
        updateSuggestions();
        return;
      }
      if (resolved.error) {
        if (pool === 'easy') {
          var fullOnly = core.resolveSkill(allSkills, raw);
          if (fullOnly.skill && fullOnly.skill.easy !== true) {
            setMessage('「' + fullOnly.skill.skillName + '」不在简易版题库中（原表未填充黄色），切换到「完全版」才能猜这条技能。', 'error');
            markInvalid();
            return;
          }
        }
        setMessage('没有找到「' + raw + '」。请按技能名、技能类别或所属人格搜索，再从候选中选择。', 'error');
        markInvalid();
        return;
      }
      chosen = resolved.skill;
    }

    var outcome = core.submitGuess(round, activeSkills(), chosen);
    if (!outcome.ok) {
      if (outcome.reason === 'duplicate') {
        setMessage('已经猜过「' + chosen.skillName + '」（' + chosen.category + ' · ' + chosen.personality + '）了，换一条技能记录试试。', 'error');
        markInvalid();
      } else {
        setMessage('这一猜暂时无法提交，请重新选择技能。', 'error');
      }
      return;
    }

    clearInvalid();
    closeSuggestions();
    selectedId = null;
    els.guessInput.value = '';
    persistRound();
    renderAll({ animateLast: true });

    if (round.status === 'playing') {
      var remaining = core.getRemaining(round);
      if (remaining <= 2) {
        setMessage('没有命中，只剩 ' + remaining + ' 次机会了！根据绿色、黄色线索继续缩小范围。', 'info');
      } else {
        setMessage('没有命中。还剩 ' + remaining + ' 次机会，逐项对照绿色、黄色与灰色线索。');
      }
      els.guessInput.focus({ preventScroll: false });
    } else {
      focusAgainButton();
    }
  }

  function resetInputState(message, tone) {
    selectedId = null;
    els.guessInput.value = '';
    clearInvalid();
    closeSuggestions();
    setMessage(message, tone);
  }

  function startNewRound() {
    var previousTarget = round ? round.targetId : null;
    round = core.createRound(activeSkills(), {
      maxGuesses: maxGuesses,
      rng: secureRandom,
      datasetVersion: dataset.datasetVersion,
      excludeId: previousTarget,
    });
    persistRound();
    resetInputState(DEFAULT_MESSAGE, '');
    renderAll({ animateLast: false });
    window.requestAnimationFrame(function () {
      if (round.status === 'playing') els.guessInput.focus({ preventScroll: false });
    });
  }

  function activateCombo() {
    var restored = loadRound();
    if (restored) {
      round = restored;
      if (round.status === 'playing' && round.guesses.length) {
        resetInputState('已恢复「' + POOLS[pool].label + ' · ' + maxGuesses + ' 次机会」的进度，继续推理吧。', '');
      } else {
        resetInputState(DEFAULT_MESSAGE, '');
      }
    } else {
      round = core.createRound(activeSkills(), {
        maxGuesses: maxGuesses,
        rng: secureRandom,
        datasetVersion: dataset.datasetVersion,
      });
      persistRound();
      resetInputState(DEFAULT_MESSAGE, '');
    }
    renderMetadata();
    renderAll({ animateLast: false });
    if (round.status === 'playing') {
      if (!restored) window.requestAnimationFrame(function () { els.guessInput.focus({ preventScroll: false }); });
    } else {
      focusAgainButton();
    }
  }

  function switchPool(nextPool) {
    if ((nextPool !== 'easy' && nextPool !== 'full') || nextPool === pool) return;
    pool = nextPool;
    storageSet(STORE_POOL, pool);
    activateCombo();
  }

  function switchGuesses(nextGuesses) {
    var value = Number(nextGuesses);
    if (GUESS_OPTIONS.indexOf(value) === -1 || value === maxGuesses) return;
    maxGuesses = value;
    storageSet(STORE_GUESSES, String(maxGuesses));
    activateCombo();
  }

  /* ------------------------------------------------------------------------
     开始界面与题库选择
     ------------------------------------------------------------------------ */

  function setPendingPool(nextPool) {
    if (nextPool !== 'easy' && nextPool !== 'full') return;
    pendingPool = nextPool;
    els.poolOptions.forEach(function (btn) {
      var selected = btn.dataset.startPool === pendingPool;
      btn.classList.toggle('is-selected', selected);
      btn.setAttribute('aria-checked', selected ? 'true' : 'false');
    });
    els.confirmStartBtn.textContent = '以' + POOLS[pendingPool].label + '开始';
  }

  function openPoolChooser() {
    if (started) return;
    els.startActions.hidden = true;
    els.poolChooser.hidden = false;
    setPendingPool('easy'); // 每次点击「开始游戏」都默认选中简易版
    els.poolOptions[0].focus();
  }

  function beginGame() {
    pool = pendingPool;
    storageSet(STORE_POOL, pool);
    started = true;
    els.startScreen.hidden = true;
    els.gameArea.hidden = false;
    els.newGameBtn.hidden = false;
    activateCombo();
    window.requestAnimationFrame(function () {
      if (round.status === 'playing') els.guessInput.focus({ preventScroll: false });
    });
  }

  /* ------------------------------------------------------------------------
     玩法弹窗
     ------------------------------------------------------------------------ */

  function openRules() {
    lastFocusedBeforeModal = document.activeElement;
    els.rulesModal.hidden = false;
    document.body.classList.add('modal-open');
    els.rulesBtn.setAttribute('aria-expanded', 'true');
    els.rulesCloseBtn.focus();
  }

  function closeRules() {
    if (els.rulesModal.hidden) return;
    els.rulesModal.hidden = true;
    document.body.classList.remove('modal-open');
    els.rulesBtn.setAttribute('aria-expanded', 'false');
    if (lastFocusedBeforeModal && typeof lastFocusedBeforeModal.focus === 'function') {
      lastFocusedBeforeModal.focus({ preventScroll: true });
    }
  }

  function trapModalFocus(event) {
    if (els.rulesModal.hidden || event.key !== 'Tab') return;
    var focusable = Array.prototype.slice.call(
      els.rulesModal.querySelectorAll('button:not([disabled]), [href], input:not([disabled]), [tabindex]:not([tabindex="-1"])')
    );
    if (!focusable.length) return;
    var first = focusable[0];
    var last = focusable[focusable.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }

  /* ------------------------------------------------------------------------
     事件绑定与启动
     ------------------------------------------------------------------------ */

  els.guessForm.addEventListener('submit', function (event) {
    event.preventDefault();
    handleSubmit();
  });

  els.guessInput.addEventListener('input', function () {
    selectedId = null;
    clearInvalid();
    if (els.inputMessage.textContent !== DEFAULT_MESSAGE) setMessage(HINT_MESSAGE, '');
    updateSuggestions();
  });

  els.guessInput.addEventListener('focus', function () {
    if (els.guessInput.value.trim() && els.guessList.hidden && !selectedId) updateSuggestions();
  });

  els.guessInput.addEventListener('keydown', function (event) {
    if (event.isComposing) return;
    var listOpen = !els.guessList.hidden && suggestions.length > 0;

    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      if (listOpen) {
        event.preventDefault();
        var delta = event.key === 'ArrowDown' ? 1 : -1;
        setActiveSuggestion(activeIndex < 0 ? 0 : (activeIndex + delta + suggestions.length) % suggestions.length);
      } else if (els.guessInput.value.trim() && !selectedId) {
        event.preventDefault();
        updateSuggestions();
      }
      return;
    }

    if (event.key === 'Escape' && !els.guessList.hidden) {
      event.preventDefault();
      closeSuggestions();
      return;
    }

    if (event.key === 'Enter' && !event.shiftKey) {
      if (selectedId) return; // 已从候选选中（或已恢复输入）：交给表单直接提交
      if (listOpen) {
        var exact = core.resolveSkill(activeSkills(), els.guessInput.value);
        var highlighted = suggestions[activeIndex];
        var directSubmit = exact.skill && highlighted && exact.skill.id === highlighted.id;
        if (!directSubmit) {
          event.preventDefault();
          selectSuggestion(activeIndex);
        }
      }
      return;
    }

    if (event.key === 'Tab') closeSuggestions();
  });

  document.addEventListener('pointerdown', function (event) {
    if (!els.combo.contains(event.target)) closeSuggestions();
  });

  els.newGameBtn.addEventListener('click', startNewRound);
  els.startBtn.addEventListener('click', openPoolChooser);
  els.poolOptions.forEach(function (btn) {
    btn.addEventListener('click', function () { setPendingPool(btn.dataset.startPool); });
  });
  els.confirmStartBtn.addEventListener('click', beginGame);
  els.poolButtons.forEach(function (btn) {
    btn.addEventListener('click', function () { switchPool(btn.dataset.pool); });
  });
  els.guessButtons.forEach(function (btn) {
    btn.addEventListener('click', function () { switchGuesses(btn.dataset.guesses); });
  });

  els.rulesBtn.setAttribute('aria-expanded', 'false');
  els.rulesBtn.addEventListener('click', openRules);
  els.rulesCloseBtn.addEventListener('click', closeRules);
  els.rulesDoneBtn.addEventListener('click', closeRules);
  els.rulesModal.addEventListener('click', function (event) {
    if (event.target && event.target.hasAttribute('data-close-modal')) closeRules();
  });

  document.addEventListener('keydown', function (event) {
    if (els.rulesModal.hidden) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      closeRules();
      return;
    }
    trapModalFocus(event);
  });

  // 启动
  renderMetadata();
  renderAll({ animateLast: false });
  if (round.status === 'playing' && round.guesses.length) {
    setMessage('已恢复上次的查档进度，继续推理吧。', '');
  }
})();
