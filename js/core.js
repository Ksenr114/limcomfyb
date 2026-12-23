/*
 * 边狱公司 · 人格技能猜谜 — 纯游戏逻辑（不依赖 DOM）
 * 浏览器中挂载为 window.LimbusCore，Node 中可作为 CommonJS 模块加载。
 */
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.LimbusCore = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  // 四个难度共享同一套流程，仅每局允许的猜测次数不同；默认 8 次。
  var GUESS_OPTIONS = Object.freeze([6, 8, 10, 12]);
  var DEFAULT_GUESSES = 8;
  var MAX_GUESSES = 12;

  // 所属人格的三维搜索等价词。只影响搜索联想，不改变展示的人格原文或反馈比较。
  var PERSONALITY_EQUIVALENCES = Object.freeze([
    Object.freeze({ canonical: 'Zwei协会', aliases: Object.freeze(['二协会']) }),
    Object.freeze({ canonical: 'Seven协会', aliases: Object.freeze(['七协会']) }),
    Object.freeze({ canonical: 'Dieci协会', aliases: Object.freeze(['十协会']) }),
    Object.freeze({ canonical: 'し协会', aliases: Object.freeze(['四协会']) }),
    Object.freeze({ canonical: 'Cinq协会', aliases: Object.freeze(['五协会']) }),
    Object.freeze({ canonical: 'Öufi协会', aliases: Object.freeze(['十一协会']) }),
    Object.freeze({ canonical: 'Девять协会', aliases: Object.freeze(['九协会']) }),
    Object.freeze({ canonical: '拉·曼却领', aliases: Object.freeze(['血魔']) }),
  ]);

  // 七个验证维度；顺序即界面列顺序。
  var FIELDS = Object.freeze([
    Object.freeze({ key: 'personality', label: '所属人格' }),
    Object.freeze({ key: 'category', label: '技能类别' }),
    Object.freeze({ key: 'skillName', label: '技能名' }),
    Object.freeze({ key: 'sinAffinity', label: '罪孽属性' }),
    Object.freeze({ key: 'coins', label: '硬币数量' }),
    Object.freeze({ key: 'skillType', label: '技能属性' }),
    Object.freeze({ key: 'keywords', label: '关键词' }),
  ]);

  var MULTI_VALUE_FIELDS = Object.freeze(['skillType', 'keywords']);

  /** Unicode 归一（全角转半角）、小写不在这里处理、折叠空白。保留可读原文。 */
  function normalizeText(value) {
    return String(value == null ? '' : value)
      .normalize('NFKC')
      .replace(/[\u00a0\u3000]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  /** 用于搜索和比较的紧凑形式：去空白、小写。 */
  function compact(value) {
    return normalizeText(value).toLowerCase().replace(/\s+/g, '');
  }

  /** 搜索专用折叠：小写并去除拉丁附加符号（Öufi 可用 Oufi 找到）。 */
  function searchFold(value) {
    return normalizeText(value).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  }

  function searchCompact(value) {
    return searchFold(value).replace(/\s+/g, '');
  }

  /**
   * 返回所属人格的原文与等价搜索写法。
   * 例：Zwei协会南部4科 → 同时具备「二协会南部4科」写法；
   *     拉·曼却领总督 → 同时具备「血魔总督」写法。
   */
  function personalityForms(personality) {
    var raw = normalizeText(personality);
    var forms = [raw];
    for (var i = 0; i < PERSONALITY_EQUIVALENCES.length; i++) {
      var rule = PERSONALITY_EQUIVALENCES[i];
      var snapshot = forms.slice();
      for (var j = 0; j < snapshot.length; j++) {
        var value = snapshot[j];
        if (value.indexOf(rule.canonical) === -1) continue;
        for (var k = 0; k < rule.aliases.length; k++) {
          var variant = value.split(rule.canonical).join(rule.aliases[k]);
          if (forms.indexOf(variant) === -1) forms.push(variant);
        }
      }
    }
    return forms;
  }

  /**
   * 把「震颤、沉沦」「打击、反击」这类多值字段拆成集合。
   * 比较时忽略书写顺序、重复项以及分隔符是全角还是半角；
   * 「无」和空值都代表空集合。
   */
  function valueTokens(value) {
    var text = normalizeText(value);
    if (!text) return [];
    var parts = text.split(/[、,，/／|｜+＋;；]+/);
    var seen = Object.create(null);
    var tokens = [];
    for (var i = 0; i < parts.length; i++) {
      var token = normalizeText(parts[i]);
      if (!token || token === '无' || token.toLowerCase() === 'none') continue;
      var key = token.toLowerCase();
      if (!seen[key]) {
        seen[key] = true;
        tokens.push(token);
      }
    }
    tokens.sort(function (a, b) {
      var ka = a.toLowerCase();
      var kb = b.toLowerCase();
      return ka < kb ? -1 : ka > kb ? 1 : 0;
    });
    return tokens;
  }

  function sameTokens(a, b) {
    return valueTokens(a).join('\u0001') === valueTokens(b).join('\u0001');
  }

  /** 两组多值是否至少共享一个值；空集（「无」）不与任何集合相交。 */
  function tokensOverlap(a, b) {
    var left = valueTokens(a).map(function (token) { return token.toLowerCase(); });
    var right = valueTokens(b).map(function (token) { return token.toLowerCase(); });
    if (!left.length || !right.length) return false;
    return left.some(function (token) { return right.indexOf(token) !== -1; });
  }

  function sameText(a, b) {
    return normalizeText(a) === normalizeText(b);
  }

  /** 人格名末尾的罪人名，用来判断两个不同人格是否属于同一个人。 */
  function sinnerOf(personality) {
    var parts = normalizeText(personality).split(' ').filter(Boolean);
    return parts.length ? parts[parts.length - 1] : '';
  }

  /** 输入框选中技能后显示的可读标签：技能名 · 技能类别 · 所属人格。 */
  function skillLabel(skill) {
    return skill.skillName + ' · ' + skill.category + ' · ' + skill.personality;
  }

  /**
   * 单个搜索词对一条技能的匹配分；-1 表示不匹配，分数越小排序越靠前。
   * 只搜索三个维度：技能名、技能类别、所属人格。
   */
  function scoreTerm(skill, term) {
    var t = searchFold(term);
    var tc = searchCompact(term);
    if (!t) return -1;

    var name = searchFold(skill.skillName);
    var nameC = searchCompact(skill.skillName);
    var category = searchFold(skill.category);
    var categoryC = searchCompact(skill.category);
    var personalities = personalityForms(skill.personality).map(function (form) {
      return { text: searchFold(form), compact: searchCompact(form) };
    });
    function anyPersonality(test) {
      return personalities.some(function (form) { return test(form.text, form.compact); });
    }

    if (name === t || nameC === tc) return 0;
    if (name.indexOf(t) === 0 || nameC.indexOf(tc) === 0) return 1;
    if (name.indexOf(t) !== -1 || nameC.indexOf(tc) !== -1) return 2;
    if (category === t || categoryC === tc) return 3;
    if (category.indexOf(t) === 0 || categoryC.indexOf(tc) === 0) return 4;
    if (anyPersonality(function (text, short) { return text === t || short === tc; })) return 5;
    if (anyPersonality(function (text, short) { return text.indexOf(t) === 0 || short.indexOf(tc) === 0; })) return 6;
    if (anyPersonality(function (text, short) { return text.indexOf(t) !== -1 || short.indexOf(tc) !== -1; })) return 7;
    if (category.indexOf(t) !== -1 || categoryC.indexOf(tc) !== -1) return 8;
    return -1;
  }

  /**
   * 三维联想搜索。
   * - 可输入所属人格、技能类别、技能名中的任意片段；
   * - 英文不区分大小写，忽略空格与全角/半角差异；
   * - 多个词用空格分隔表示「同时满足」，例如「W公司 撕裂」或「剑契 反击」；
   * - 中圆点 / 竖线视作分隔符，方便粘贴「技能名 · 类别 · 人格」。
   */
  function searchSkills(skills, query, limit) {
    var raw = normalizeText(query).replace(/[·•｜|]/g, ' ');
    var terms = raw.split(' ').filter(Boolean);
    if (!terms.length) return [];
    var cap = typeof limit === 'number' && limit > 0 ? limit : 12;
    var ranked = [];

    for (var i = 0; i < skills.length; i++) {
      var skill = skills[i];
      var total = 0;
      var matched = true;
      for (var j = 0; j < terms.length; j++) {
        var score = scoreTerm(skill, terms[j]);
        if (score < 0) {
          matched = false;
          break;
        }
        total += score;
      }
      if (matched) ranked.push({ skill: skill, score: total });
    }

    ranked.sort(function (a, b) {
      if (a.score !== b.score) return a.score - b.score;
      var orderA = typeof a.skill.order === 'number' ? a.skill.order : 0;
      var orderB = typeof b.skill.order === 'number' ? b.skill.order : 0;
      if (orderA !== orderB) return orderA - orderB;
      return String(a.skill.id).localeCompare(String(b.skill.id));
    });

    return ranked.slice(0, cap).map(function (item) { return item.skill; });
  }

  /**
   * 精确解析：
   * 1. 完整标签「技能名 · 技能类别 · 所属人格」；
   * 2. 唯一的技能名。
   * 返回 { skill } 或 { error: 'empty' | 'unknown' | 'ambiguous', matches? }。
   */
  function resolveSkill(skills, input) {
    var raw = normalizeText(input);
    if (!raw) return { error: 'empty' };
    var rawLower = raw.toLowerCase();
    var rawCompact = compact(input);

    var labels = skills.filter(function (skill) {
      var label = skillLabel(skill);
      return label.toLowerCase() === rawLower || compact(label) === rawCompact;
    });
    if (labels.length === 1) return { skill: labels[0] };
    if (labels.length > 1) return { error: 'ambiguous', matches: labels };

    var names = skills.filter(function (skill) {
      return normalizeText(skill.skillName).toLowerCase() === rawLower || compact(skill.skillName) === rawCompact;
    });
    if (names.length === 1) return { skill: names[0] };
    if (names.length > 1) return { error: 'ambiguous', matches: names };

    return { error: 'unknown' };
  }

  /**
   * 比较一条猜测与答案。
   * 颜色状态：
   * - exact（绿）：该维度与答案完全一致；
   * - close（黄）：所属人格属于同一个人但不是同一个人格；
   *   或关键词至少共享一个相同词但集合不完全一致；
   * - miss（灰）：不符。
   * 硬币数量只比较是否相等，不提供大小箭头。
   * 技能属性、关键词为无序多值集合；其余字段为精确文本。
   */
  function evaluateGuess(guess, target) {
    if (!guess || !target) throw new Error('evaluateGuess requires two skills');

    var sameSinner = sinnerOf(guess.personality) !== '' && sinnerOf(guess.personality) === sinnerOf(target.personality);
    var personalityState = sameText(guess.personality, target.personality) ? 'exact' : (sameSinner ? 'close' : 'miss');
    var keywordState = sameTokens(guess.keywords, target.keywords)
      ? 'exact'
      : (tokensOverlap(guess.keywords, target.keywords) ? 'close' : 'miss');

    return {
      guessId: guess.id,
      targetId: target.id,
      isCorrect: guess.id === target.id,
      cells: {
        personality: {
          value: guess.personality,
          state: personalityState,
        },
        category: {
          value: guess.category,
          state: sameText(guess.category, target.category) ? 'exact' : 'miss',
        },
        skillName: {
          value: guess.skillName,
          state: sameText(guess.skillName, target.skillName) ? 'exact' : 'miss',
        },
        sinAffinity: {
          value: guess.sinAffinity,
          state: sameText(guess.sinAffinity, target.sinAffinity) ? 'exact' : 'miss',
        },
        coins: {
          value: guess.coins,
          state: Number(guess.coins) === Number(target.coins) ? 'exact' : 'miss',
        },
        skillType: {
          value: guess.skillType,
          state: sameTokens(guess.skillType, target.skillType) ? 'exact' : 'miss',
        },
        keywords: {
          value: guess.keywords,
          state: keywordState,
        },
      },
    };
  }

  /**
   * 创建一局新游戏。
   * @param {Array} skills 当前可用技能
   * @param {Object} [options]
   * @param {string} [options.targetId] 指定答案（测试/调试）
   * @param {string} [options.datasetVersion] 题库版本；题库更新后旧存档自动作废
   * @param {number} [options.maxGuesses=8] 本局猜测机会：6 / 8 / 10 / 12
   * @param {Function} [options.rng] 返回 [0,1) 的随机函数
   * @param {string|null} [options.excludeId] 尽量避开上一局答案
   */
  function createRound(skills, options) {
    options = options || {};
    if (!Array.isArray(skills) || skills.length === 0) throw new Error('createRound requires a non-empty skill pool');
    var maxGuesses = options.maxGuesses == null ? DEFAULT_GUESSES : options.maxGuesses;
    if (typeof maxGuesses !== 'number' || GUESS_OPTIONS.indexOf(maxGuesses) === -1) throw new Error('maxGuesses must be one of 6, 8, 10, 12');

    var target = null;
    if (options.targetId != null) {
      target = skills.find(function (skill) { return skill.id === options.targetId; }) || null;
      if (!target) throw new Error('targetId is not part of this pool');
    } else {
      var rng = typeof options.rng === 'function' ? options.rng : Math.random;
      var candidates = skills;
      if (options.excludeId != null && skills.length > 1) {
        candidates = skills.filter(function (skill) { return skill.id !== options.excludeId; });
      }
      var index = Math.min(candidates.length - 1, Math.max(0, Math.floor(rng() * candidates.length)));
      target = candidates[index];
    }

    var round = {
      targetId: target.id,
      guesses: [],
      status: 'playing',
      maxGuesses: maxGuesses,
    };
    if (options.datasetVersion != null) round.datasetVersion = String(options.datasetVersion);
    return round;
  }

  function getRemaining(round) {
    return Math.max(0, round.maxGuesses - round.guesses.length);
  }

  function getTarget(round, skills) {
    return skills.find(function (skill) { return skill.id === round.targetId; }) || null;
  }

  /**
   * 提交猜测并原地更新 round。返回 { ok, result?, reason? }。
   * reason: finished | duplicate | invalid
   */
  function submitGuess(round, skills, guess) {
    if (!round || round.status !== 'playing') return { ok: false, reason: 'finished' };
    if (!guess || typeof guess.id !== 'string') return { ok: false, reason: 'invalid' };
    if (round.guesses.indexOf(guess.id) !== -1) return { ok: false, reason: 'duplicate' };

    var target = getTarget(round, skills);
    var belongs = skills.some(function (skill) { return skill.id === guess.id; });
    if (!target || !belongs) return { ok: false, reason: 'invalid' };

    var result = evaluateGuess(guess, target);
    round.guesses.push(guess.id);
    if (result.isCorrect) round.status = 'won';
    else if (round.guesses.length >= round.maxGuesses) round.status = 'lost';
    return { ok: true, result: result };
  }

  /**
   * 从本地存档恢复一局并校验；损坏、缺字段、跨版本或含非法猜测的存档返回 null。
   */
  function restoreRound(saved, skills, expectedDatasetVersion) {
    if (!saved || typeof saved !== 'object') return null;
    if (GUESS_OPTIONS.indexOf(saved.maxGuesses) === -1) return null;
    if (!Array.isArray(saved.guesses) || saved.guesses.length > saved.maxGuesses) return null;
    if (typeof saved.targetId !== 'string') return null;
    if (expectedDatasetVersion != null && saved.datasetVersion !== String(expectedDatasetVersion)) return null;

    var ids = new Set(skills.map(function (skill) { return skill.id; }));
    if (!ids.has(saved.targetId)) return null;
    var seen = new Set();
    for (var i = 0; i < saved.guesses.length; i++) {
      var id = saved.guesses[i];
      if (typeof id !== 'string' || !ids.has(id) || seen.has(id)) return null;
      seen.add(id);
    }

    var status = 'playing';
    for (var j = 0; j < saved.guesses.length; j++) {
      if (saved.guesses[j] === saved.targetId) {
        status = 'won';
        if (j !== saved.guesses.length - 1) return null; // 猜中后不应再有后续猜测
        break;
      }
    }
    if (status === 'playing' && saved.guesses.length >= saved.maxGuesses) status = 'lost';

    var round = {
      targetId: saved.targetId,
      guesses: saved.guesses.slice(),
      status: status,
      maxGuesses: saved.maxGuesses,
    };
    if (saved.datasetVersion != null) round.datasetVersion = String(saved.datasetVersion);
    return round;
  }

  return Object.freeze({
    MAX_GUESSES: MAX_GUESSES,
    GUESS_OPTIONS: GUESS_OPTIONS,
    DEFAULT_GUESSES: DEFAULT_GUESSES,
    PERSONALITY_EQUIVALENCES: PERSONALITY_EQUIVALENCES,
    FIELDS: FIELDS,
    MULTI_VALUE_FIELDS: MULTI_VALUE_FIELDS,
    normalizeText: normalizeText,
    compact: compact,
    searchFold: searchFold,
    searchCompact: searchCompact,
    personalityForms: personalityForms,
    valueTokens: valueTokens,
    sameTokens: sameTokens,
    tokensOverlap: tokensOverlap,
    sinnerOf: sinnerOf,
    skillLabel: skillLabel,
    searchSkills: searchSkills,
    resolveSkill: resolveSkill,
    evaluateGuess: evaluateGuess,
    createRound: createRound,
    getRemaining: getRemaining,
    getTarget: getTarget,
    submitGuess: submitGuess,
    restoreRound: restoreRound,
  });
});
