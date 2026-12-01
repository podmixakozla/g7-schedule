// ------------------------------------------------------------------
// Scholarship Rating Module (NTU "Dnipro Polytechnic")
// Formula: R = round(0.94 * (sum(t_i * O_i) / sum(t_i)) + b, 2)
// ------------------------------------------------------------------

const FALLBACK_RATING_TRACKS = {
  full: {
    track: 'full',
    label: 'АР-26-1 / АР-26-2',
    semester_label: '1 курс · 1 семестр',
    budget_total: 35,
    stipend_quota: 15,
    academic_weight: 0.94,
    max_bonus: 6.00
  },
  sk: {
    track: 'sk',
    label: 'АР-26ск-1',
    semester_label: '1 курс · 1 семестр',
    budget_total: 5,
    stipend_quota: 2,
    academic_weight: 0.94,
    max_bonus: 6.00
  }
};

const FALLBACK_RATING_SUBJECTS = {
  full: [
    { id: 'full_s1_math',     track: 'full', name: 'Вища математика',                                 credits: 3.5, sort_order: 1 },
    { id: 'full_s1_intro',    track: 'full', name: 'Вступ до фаху',                                   credits: 4.0, sort_order: 2 },
    { id: 'full_s1_graphics', track: 'full', name: "Інженерна та комп'ютерна графіка",                credits: 4.0, sort_order: 3 },
    { id: 'full_s1_lang',     track: 'full', name: 'Іноземна мова професійного спрямування',          credits: 2.5, sort_order: 4 },
    { id: 'full_s1_prog',     track: 'full', name: "Комп'ютерні технології та програмування",         credits: 4.0, sort_order: 5 },
    { id: 'full_s1_physics',  track: 'full', name: 'Фізика',                                          credits: 5.0, sort_order: 6 },
    { id: 'full_s1_pe',       track: 'full', name: 'Фізична культура і спорт',                        credits: 1.0, sort_order: 7 },
    { id: 'full_s1_history',  track: 'full', name: 'Цивілізаційні процеси в українському суспільстві', credits: 3.0, sort_order: 8 }
  ],
  sk: []
};

let ratingModalDraft = null;
let ratingUnlockedByTrack = {};
let ratingOpenByTrack = {};
let ratingSourceMode = 'bot'; // 'bot' | 'open'
let expandedOpenRowId = null;
let ratingJustUnlocked = false;

const OPEN_SUBJECT_LABELS = [
  { key: 'physics', label: 'Фізика' },
  { key: 'intro',   label: 'ВФ' },
  { key: 'prog',    label: 'Прогр.' },
  { key: 'math',    label: 'Вишмат' },
  { key: 'history', label: 'ЦПУС' }
];

function isRatingUnlocked(track = ratingCurrentTrack) {
  return Boolean(ratingUnlockedByTrack[track]);
}

function isRatingModerator() {
  return Boolean(currentUser && (currentUser.is_admin || currentUser.is_starosta));
}

function getRatingTrackConfig(track = ratingCurrentTrack) {
  return ratingTracksMap[track] || FALLBACK_RATING_TRACKS[track] || FALLBACK_RATING_TRACKS.full;
}

function getRatingSubjectsForTrack(track = ratingCurrentTrack) {
  if (Array.isArray(ratingSubjectsByTrack[track])) {
    return ratingSubjectsByTrack[track];
  }
  return FALLBACK_RATING_SUBJECTS[track] || [];
}

function getTrackForGroup(groupCode) {
  return groupCode === 'AR-26sk-1' ? 'sk' : 'full';
}

function formatScore2(val) {
  const num = Number(val);
  if (!Number.isFinite(num)) return '0.00';
  return num.toFixed(2);
}

function computeNtuDpRating(gradesMap, subjects, bonusInput, weight = 0.94, maxBonus = 6) {
  let weightedSum = 0;
  let creditsSum = 0;
  let filledCount = 0;
  let hasDebt = false;

  for (const subj of subjects) {
    const raw = gradesMap ? gradesMap[subj.id] : '';
    if (raw === '' || raw === null || raw === undefined) continue;
    const val = Number(String(raw).replace(',', '.'));
    if (!Number.isFinite(val)) continue;
    const clamped = Math.max(0, Math.min(100, Math.round(val * 10) / 10));
    const credits = Number(subj.credits) || 0;
    weightedSum += clamped * credits;
    creditsSum += credits;
    filledCount++;
    if (clamped < 60) hasDebt = true;
  }

  let bonus = Number(String(bonusInput ?? 0).replace(',', '.'));
  if (!Number.isFinite(bonus)) bonus = 0;
  bonus = Math.max(0, Math.min(maxBonus, Math.round(bonus * 100) / 100));

  if (filledCount === 0 || creditsSum <= 0) {
    return {
      weightedAvg: 0,
      academicScore: 0,
      totalScore: 0,
      bonusPoints: bonus,
      filledCount: 0,
      totalSubjects: subjects.length,
      filledCredits: 0,
      hasDebt: false
    };
  }

  const rawAvg = weightedSum / creditsSum;
  const weightedAvg = Math.round(rawAvg * 100) / 100;
  const academicScore = Math.round(weight * rawAvg * 100) / 100;
  const totalScore = Math.min(100, Math.round((weight * rawAvg + bonus) * 100) / 100);

  return {
    weightedAvg,
    academicScore,
    totalScore,
    bonusPoints: bonus,
    filledCount,
    totalSubjects: subjects.length,
    filledCredits: Math.round(creditsSum * 10) / 10,
    hasDebt
  };
}

function buildRankedRatingList(rawEntries, { withoutBonus = false, filterMode = 'all', quota = 15, totalSubjects = 8 } = {}) {
  const activeScore = (row) => Number(withoutBonus ? row.academic_score : row.total_score) || 0;

  let working = (Array.isArray(rawEntries) ? rawEntries : []).map(row => ({
    ...row,
    activeScore: activeScore(row),
    isComplete: Number(row.filled_count) >= Math.max(1, Number(row.total_subjects) || totalSubjects)
  }));

  if (filterMode === 'complete') {
    working = working.filter(r => r.isComplete);
  }

  working.sort((a, b) => {
    if (Boolean(a.has_debt) !== Boolean(b.has_debt)) return a.has_debt ? 1 : -1;
    if (b.activeScore !== a.activeScore) return b.activeScore - a.activeScore;
    const avgDiff = (Number(b.weighted_avg) || 0) - (Number(a.weighted_avg) || 0);
    if (avgDiff !== 0) return avgDiff;
    const cntDiff = (Number(b.filled_count) || 0) - (Number(a.filled_count) || 0);
    if (cntDiff !== 0) return cntDiff;
    return new Date(a.updated_at || 0).getTime() - new Date(b.updated_at || 0).getTime();
  });

  let budgetCounter = 0;
  let eligibleBudgetCount = 0;
  let allBudgetCount = 0;

  const ranked = working.map((row, idx) => {
    const isBudget = row.funding_type === 'budget';
    if (isBudget) allBudgetCount++;

    let budgetRank = null;
    let status = 'contract'; // 'stipend' | 'outside' | 'debt' | 'contract'

    if (row.has_debt) {
      status = 'debt';
    } else if (!isBudget) {
      status = 'contract';
    } else {
      budgetCounter++;
      eligibleBudgetCount++;
      budgetRank = budgetCounter;
      status = budgetRank <= quota ? 'stipend' : 'outside';
    }

    return {
      ...row,
      overallRank: idx + 1,
      budgetRank,
      status
    };
  });

  const visible = filterMode === 'budget'
    ? ranked.filter(r => r.funding_type === 'budget')
    : ranked;

  return {
    allRanked: ranked,
    visible,
    eligibleBudgetCount,
    allBudgetCount,
    totalCount: ranked.length
  };
}

async function loadRatingData(force = false) {
  const listEl = document.getElementById('ratingList');
  if (listEl && !ratingLoaded) {
    listEl.innerHTML = `
      <div class="day-card skeleton-card">
        <div class="skeleton skeleton-pair"></div>
        <div class="skeleton skeleton-pair"></div>
        <div class="skeleton skeleton-pair"></div>
      </div>
    `;
  }

  if (!supabaseClient) {
    ratingLoaded = true;
    renderRatingView();
    return;
  }

  try {
    const [tracksRes, subjectsRes, stateRes] = await Promise.all([
      supabaseClient.from('rating_tracks').select('*'),
      supabaseClient.from('rating_subjects').select('*').eq('is_active', true).order('sort_order', { ascending: true }),
      supabaseClient.rpc('get_rating_state', { p_track: ratingCurrentTrack })
    ]);

    if (!tracksRes.error && Array.isArray(tracksRes.data)) {
      const tMap = {};
      for (const t of tracksRes.data) tMap[t.track] = t;
      ratingTracksMap = tMap;
    }

    if (!subjectsRes.error && Array.isArray(subjectsRes.data)) {
      const sMap = { full: [], sk: [] };
      for (const s of subjectsRes.data) {
        if (!sMap[s.track]) sMap[s.track] = [];
        sMap[s.track].push(s);
      }
      ratingSubjectsByTrack = sMap;
    }

    if (!stateRes.error && stateRes.data && typeof stateRes.data === 'object') {
      ratingUnlockedByTrack[ratingCurrentTrack] = Boolean(stateRes.data.is_unlocked);
      ratingLeaderboardByTrack[ratingCurrentTrack] = Array.isArray(stateRes.data.entries)
        ? stateRes.data.entries
        : [];
      ratingOpenByTrack[ratingCurrentTrack] = Array.isArray(stateRes.data.open_entries)
        ? stateRes.data.open_entries
        : [];
    } else {
      ratingUnlockedByTrack[ratingCurrentTrack] = false;
      ratingLeaderboardByTrack[ratingCurrentTrack] = [];
      ratingOpenByTrack[ratingCurrentTrack] = [];
    }

    // Load current user's own entry (including private per-subject grades)
    if (currentUser && currentUser.id) {
      const { data: ownRow, error: ownErr } = await supabaseClient
        .from('rating_entries')
        .select('*')
        .eq('user_id', currentUser.id)
        .maybeSingle();
      if (!ownErr) {
        myRatingEntry = ownRow || null;
      }
    } else {
      myRatingEntry = null;
      ratingUnlockedByTrack[ratingCurrentTrack] = false;
      ratingLeaderboardByTrack[ratingCurrentTrack] = [];
      ratingOpenByTrack[ratingCurrentTrack] = [];
    }

    ratingLoaded = true;
    renderRatingView();
  } catch (err) {
    console.warn('Failed to load rating data:', err);
    ratingLoaded = true;
    renderRatingView();
    if (force) toast('Не вдалося оновити рейтинг', 'error');
  }
}

function setRatingTrack(track) {
  if (track !== 'full' && track !== 'sk') return;
  if (ratingCurrentTrack === track) return;
  ratingCurrentTrack = track;
  haptic('light');
  renderRatingView();
  loadRatingData(false);
}

function setRatingFilterMode(mode) {
  if (!['all', 'budget', 'complete'].includes(mode)) return;
  ratingFilterMode = mode;
  haptic('light');
  renderRatingView();
}

function setRatingSourceMode(mode) {
  if (mode !== 'bot' && mode !== 'open') return;
  if (ratingSourceMode === mode) return;
  ratingSourceMode = mode;
  expandedOpenRowId = null;
  haptic('light');
  renderRatingView();
}

function toggleOpenRatingRow(rowId) {
  expandedOpenRowId = expandedOpenRowId === rowId ? null : rowId;
  haptic('light');
  renderRatingView();
}

function toggleRatingWithoutBonus() {
  ratingWithoutBonus = !ratingWithoutBonus;
  haptic('light');
  renderRatingView();
}

function renderRatingHero(trackCfg, subjects, rankedData) {
  const heroEl = document.getElementById('ratingHeroCard');
  if (!heroEl) return;

  const quota = Number(trackCfg.stipend_quota) || 15;
  const budgetTotal = Number(trackCfg.budget_total) || 35;

  const myInTrack = currentUser
    ? rankedData.allRanked.find(r => r.user_id === currentUser.id)
    : null;

  if (myInTrack) {
    const displayedScore = formatScore2(myInTrack.activeScore);
    const avgStr = formatScore2(myInTrack.weighted_avg);
    const bonusNum = Number(myInTrack.bonus_points) || 0;

    let statusPill = '';
    if (myInTrack.status === 'debt') {
      statusPill = '<span class="rating-hero-pill is-danger">Є борг (&lt; 60)</span>';
    } else if (myInTrack.status === 'contract') {
      statusPill = '<span class="rating-hero-pill">Контракт</span>';
    } else if (myInTrack.status === 'stipend') {
      statusPill = `<span class="rating-hero-pill is-lime">Стипендія · #${myInTrack.budgetRank} з ${quota}</span>`;
    } else {
      statusPill = `<span class="rating-hero-pill">Поза квотою · #${myInTrack.budgetRank} серед бюджету</span>`;
    }

    const progressPill = myInTrack.isComplete
      ? `<span class="rating-hero-pill">Фінальний (${myInTrack.filled_count}/${myInTrack.total_subjects})</span>`
      : `<span class="rating-hero-pill">Попередній (${myInTrack.filled_count}/${myInTrack.total_subjects})</span>`;

    const bonusPill = (!ratingWithoutBonus && bonusNum > 0)
      ? `<span class="rating-hero-pill">+${formatScore2(bonusNum)} дод. бал</span>`
      : '';

    heroEl.innerHTML = `
      <div class="rating-hero-top">
        <div>
          <div class="rating-hero-kicker">Мій рейтинг · ${escapeHtml(GROUP_LABELS[myInTrack.group_code] || myInTrack.group_code)}</div>
          <div class="rating-hero-title">${escapeHtml(myInTrack.display_name)}</div>
        </div>
        <div class="rating-hero-score-wrap">
          <div class="rating-hero-score">${displayedScore}</div>
          <div class="rating-hero-score-sub">середній ${avgStr}</div>
        </div>
      </div>
      <div class="rating-hero-metrics">
        ${statusPill}
        ${progressPill}
        ${bonusPill}
      </div>
      <div class="rating-hero-actions">
        <button type="button" class="rating-hero-btn" onclick="openRatingModal()">
          ${icon('pencil', 15)}<span>Редагувати оцінки</span>
        </button>
      </div>
    `;
    return;
  }

  const hasSubjects = subjects.length > 0;
  const ctaLabel = currentUser
    ? (myRatingEntry && myRatingEntry.track !== ratingCurrentTrack ? 'Редагувати мої оцінки' : 'Внести мої оцінки')
    : 'Прикинути свій бал';

  heroEl.innerHTML = `
    <div class="rating-hero-top">
      <div>
        <div class="rating-hero-kicker">${escapeHtml(trackCfg.label)} · ${escapeHtml(trackCfg.semester_label)}</div>
        <div class="rating-hero-title">Попередній рейтинг на стипендію</div>
      </div>
    </div>
    ${hasSubjects ? `
      <div class="rating-hero-actions">
        <button type="button" class="rating-hero-btn" onclick="openRatingModal()">
          ${icon('plus', 16)}<span>${escapeHtml(ctaLabel)}</span>
        </button>
      </div>
    ` : ''}
  `;
}

function renderRatingLockedGate() {
  const fakeRows = [
    { pos: 1, w1: '62%', w2: '34%', top: true },
    { pos: 2, w1: '54%', w2: '30%', top: true },
    { pos: 3, w1: '68%', w2: '38%', top: true },
    { pos: 4, w1: '50%', w2: '32%', top: false },
    { pos: 5, w1: '60%', w2: '28%', top: false },
    { pos: 6, w1: '48%', w2: '35%', top: false }
  ].map(r => `
    <div class="rating-teaser-row">
      <div class="rating-teaser-rank ${r.top ? 'is-top' : ''}">${r.pos}</div>
      <div class="rating-teaser-lines">
        <div class="rating-teaser-bar" style="width:${r.w1}"></div>
        <div class="rating-teaser-bar is-sub" style="width:${r.w2}"></div>
      </div>
      <div class="rating-teaser-score"></div>
    </div>
  `).join('');

  return `
    <div class="rating-gate-wrap">
      <div class="rating-teaser-bg" aria-hidden="true">${fakeRows}</div>
      <div class="rating-lock-card">
        <div class="rating-aurora-orb is-blue" aria-hidden="true"></div>
        <div class="rating-aurora-orb is-lime" aria-hidden="true"></div>

        <div class="rating-lock-emblem">${icon('lock', 24)}</div>

        <div class="rating-lock-copy">
          <h2 class="rating-lock-title">Дізнайся своє місце</h2>
          <p class="rating-lock-desc">Внесіть оцінки, що вже відомі — доповнити можна в будь-який момент</p>
        </div>

        <button type="button" class="rating-lock-cta" onclick="openRatingModal()">
          <span>Відкрити рейтинг</span>
          ${icon('arrowUpRight', 17)}
        </button>
      </div>
    </div>
  `;
}

function renderRatingView() {
  const trackCfg = getRatingTrackConfig(ratingCurrentTrack);
  const subjects = getRatingSubjectsForTrack(ratingCurrentTrack);
  const rawBotEntries = ratingLeaderboardByTrack[ratingCurrentTrack] || [];
  const rawOpenEntries = ratingOpenByTrack[ratingCurrentTrack] || [];
  const quota = Number(trackCfg.stipend_quota) || 15;
  const unlocked = isRatingUnlocked(ratingCurrentTrack);
  const isOpenMode = ratingSourceMode === 'open';

  // Update track buttons
  document.querySelectorAll('[data-rating-track]').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.ratingTrack === ratingCurrentTrack);
  });

  const heroEl = document.getElementById('ratingHeroCard');
  const sourceBar = document.getElementById('ratingSourceBar');
  const bonusBtn = document.getElementById('btnRatingNoBonus');
  const filterBar = document.getElementById('ratingFilterBar');
  const summaryEl = document.getElementById('ratingSummaryBar');
  const listEl = document.getElementById('ratingList');

  // If track has subjects and user has not submitted grades yet -> show locked gate
  if (subjects.length > 0 && !unlocked) {
    if (heroEl) heroEl.hidden = true;
    if (sourceBar) sourceBar.hidden = true;
    if (bonusBtn) bonusBtn.hidden = true;
    if (filterBar) filterBar.hidden = true;
    if (summaryEl) summaryEl.hidden = true;
    if (listEl) {
      listEl.classList.remove('rating-reveal-in');
      listEl.innerHTML = renderRatingLockedGate();
    }
    return;
  }

  if (heroEl) heroEl.hidden = false;
  if (sourceBar) sourceBar.hidden = subjects.length === 0;
  if (bonusBtn) bonusBtn.hidden = subjects.length === 0 || isOpenMode;
  if (filterBar) filterBar.hidden = subjects.length === 0;

  document.querySelectorAll('[data-rating-source]').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.ratingSource === ratingSourceMode);
  });

  // Update filter buttons
  const completeBtn = document.getElementById('btnRatingFilterComplete');
  if (completeBtn) {
    const subjCount = isOpenMode ? 5 : (subjects.length || 8);
    completeBtn.textContent = `${subjCount} з ${subjCount}`;
  }
  document.querySelectorAll('[data-rating-filter]').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.ratingFilter === ratingFilterMode);
  });

  // Update "Без додаткових балів" toggle
  if (bonusBtn) {
    bonusBtn.classList.toggle('active', ratingWithoutBonus);
    bonusBtn.setAttribute('aria-pressed', String(ratingWithoutBonus));
    const checkEl = bonusBtn.querySelector('.rating-bonus-check');
    if (checkEl) checkEl.innerHTML = ratingWithoutBonus ? icon('check', 11) : '';
  }

  // Always compute bot hero card from bot entries
  const botRanked = buildRankedRatingList(rawBotEntries, {
    withoutBonus: ratingWithoutBonus,
    filterMode: ratingFilterMode,
    quota,
    totalSubjects: subjects.length || 8
  });
  renderRatingHero(trackCfg, subjects, botRanked);

  const rankedData = isOpenMode
    ? buildRankedRatingList(rawOpenEntries, {
      withoutBonus: true,
      filterMode: ratingFilterMode,
      quota,
      totalSubjects: 5
    })
    : botRanked;

  // Summary bar
  if (summaryEl) {
    if (subjects.length === 0) {
      summaryEl.hidden = true;
    } else {
      summaryEl.hidden = false;
      const filledSlots = Math.min(quota, rankedData.eligibleBudgetCount);
      summaryEl.innerHTML = isOpenMode
        ? `<span>У таблиці: <strong>${rankedData.totalCount}</strong> · без дод. балів</span><span>Стипендія: <strong>${filledSlots} / ${quota}</strong></span>`
        : `<span>У рейтингу: <strong>${rankedData.totalCount}</strong></span><span>Стипендія: <strong>${filledSlots} / ${quota}</strong></span>`;
    }
  }

  if (!listEl) return;

  if (ratingJustUnlocked) {
    listEl.classList.remove('rating-reveal-in');
    void listEl.offsetWidth;
    listEl.classList.add('rating-reveal-in');
    ratingJustUnlocked = false;
  }

  if (subjects.length === 0) {
    listEl.innerHTML = emptyState('trophy', `Предмети для ${trackCfg.label} ще не додано`, '');
    return;
  }

  if (rankedData.visible.length === 0) {
    const emptyTitle = rankedData.totalCount === 0
      ? (isOpenMode ? 'Відкритих оцінок для цієї гілки немає' : 'Рейтинг поки порожній')
      : 'За цим фільтром записів немає';
    listEl.innerHTML = emptyState('trophy', emptyTitle, '');
    return;
  }

  const canMod = !isOpenMode && isRatingModerator();
  const mySurname = myRatingEntry && myRatingEntry.display_name
    ? myRatingEntry.display_name.trim().split(/\s+/)[0].toLowerCase()
    : '';
  const rowsHtml = [];
  let cutoffRendered = false;

  // Check if there is any row after the quota-th eligible budget student
  const hasRowsAfterQuota = rankedData.visible.some(r =>
    (r.budgetRank !== null && r.budgetRank > quota) || r.status === 'debt'
  );

  for (let i = 0; i < rankedData.visible.length; i++) {
    const item = rankedData.visible[i];
    const isMe = isOpenMode
      ? Boolean(mySurname && item.display_name.toLowerCase().startsWith(mySurname))
      : Boolean(currentUser && currentUser.id === item.user_id);

    // Draw cutoff line right before the first student who falls below the scholarship quota
    if (!cutoffRendered && hasRowsAfterQuota && ((item.budgetRank !== null && item.budgetRank > quota) || item.status === 'debt')) {
      cutoffRendered = true;
      rowsHtml.push(`<div class="rating-cutoff-divider">Межа стипендії · ${quota} місць серед бюджету</div>`);
    }

    const displayPos = ratingFilterMode === 'budget'
      ? (item.budgetRank || '—')
      : item.overallRank;

    let rankClass = '';
    if (item.status === 'debt') rankClass = 'is-debt';
    else if (item.budgetRank !== null && item.budgetRank <= 3) rankClass = 'is-top';
    else if (item.status === 'stipend') rankClass = 'is-stipend';

    let statusTag = '';
    if (item.status === 'stipend') {
      statusTag = `<span class="rating-tag is-stipend">Стипендія · #${item.budgetRank}</span>`;
    } else if (item.status === 'outside') {
      statusTag = `<span class="rating-tag">Поза квотою · #${item.budgetRank}</span>`;
    } else if (item.status === 'debt') {
      statusTag = '<span class="rating-tag is-debt">Є борг</span>';
    } else {
      statusTag = '<span class="rating-tag is-contract">Контракт</span>';
    }

    const progressTag = item.isComplete
      ? `<span class="rating-tag is-final">${isOpenMode ? '5/5' : `Фінальний · ${item.filled_count}/${item.total_subjects}`}</span>`
      : `<span class="rating-tag">${item.filled_count}/${item.total_subjects}</span>`;

    const groupLabel = GROUP_LABELS[item.group_code] || item.group_code;
    const bonusNum = Number(item.bonus_points) || 0;
    const scoreMetaParts = [`сер. ${formatScore2(item.weighted_avg)}`];
    if (!isOpenMode && !ratingWithoutBonus && bonusNum > 0) {
      scoreMetaParts.push(`+${formatScore2(bonusNum)} дод.`);
    }

    const modButtonsHtml = canMod
      ? `
        <div class="rating-mod-actions">
          <button type="button" class="rating-mod-btn" onclick="inspectRatingEntry('${escapeHtml(item.user_id)}')" title="Перевірити оцінки по предметах" aria-label="Перевірити оцінки">
            ${icon('eye', 15)}
          </button>
          <button type="button" class="rating-mod-btn is-danger" onclick="deleteRatingEntryAsMod('${escapeHtml(item.user_id)}', '${escapeHtml(item.display_name)}')" title="Видалити запис із рейтингу" aria-label="Видалити запис">
            ${icon('trash', 15)}
          </button>
        </div>
      `
      : '';

    if (isOpenMode) {
      const isExpanded = expandedOpenRowId === item.id;
      const gMap = item.grades || {};
      const breakdownHtml = isExpanded
        ? `
          <div class="rating-open-breakdown">
            ${OPEN_SUBJECT_LABELS.map(s => {
              const val = gMap[s.key];
              const hasVal = val !== undefined && val !== null;
              const isDebtGrade = hasVal && Number(val) < 60;
              return `<span class="rating-open-chip ${isDebtGrade ? 'is-debt' : ''}">${escapeHtml(s.label)}: <strong>${hasVal ? escapeHtml(String(val)) : '—'}</strong></span>`;
            }).join('')}
          </div>
        `
        : '';

      rowsHtml.push(`
        <article class="rating-row is-expandable ${isMe ? 'is-me' : ''} ${item.status === 'debt' ? 'is-debt' : ''}" onclick="toggleOpenRatingRow('${escapeHtml(item.id)}')">
          <div class="rating-row-top">
            <div class="rating-rank ${rankClass}">${displayPos}</div>
            <div class="rating-row-main">
              <div class="rating-row-name-line">
                <span class="rating-row-name">${escapeHtml(item.display_name)}${isMe ? ' (ви)' : ''}</span>
              </div>
              <div class="rating-row-tags">
                <span class="rating-tag">${escapeHtml(groupLabel)}</span>
                ${statusTag}
                ${progressTag}
              </div>
            </div>
            <div class="rating-row-right">
              <div class="rating-score-col">
                <span class="rating-score-val">${formatScore2(item.activeScore)}</span>
                <span class="rating-score-meta">${escapeHtml(scoreMetaParts.join(' · '))}</span>
              </div>
            </div>
          </div>
          ${breakdownHtml}
        </article>
      `);
    } else {
      rowsHtml.push(`
        <article class="rating-row ${isMe ? 'is-me' : ''} ${item.status === 'debt' ? 'is-debt' : ''}">
          <div class="rating-rank ${rankClass}">${displayPos}</div>
          <div class="rating-row-main">
            <div class="rating-row-name-line">
              <span class="rating-row-name">${escapeHtml(item.display_name)}${isMe ? ' (ви)' : ''}</span>
            </div>
            <div class="rating-row-tags">
              <span class="rating-tag">${escapeHtml(groupLabel)}</span>
              ${statusTag}
              ${progressTag}
            </div>
          </div>
          <div class="rating-row-right">
            <div class="rating-score-col">
              <span class="rating-score-val">${formatScore2(item.activeScore)}</span>
              <span class="rating-score-meta">${escapeHtml(scoreMetaParts.join(' · '))}</span>
            </div>
            ${modButtonsHtml}
          </div>
        </article>
      `);
    }
  }

  listEl.innerHTML = rowsHtml.join('');
}

// ------------------------------------------------------------------
// Editor & Live Calculator Modal ("Мої оцінки")
// ------------------------------------------------------------------

function openRatingModal() {
  if (!currentUser) {
    showAuthOverlay();
    return;
  }

  const overlay = document.getElementById('ratingModal');
  if (!overlay) return;

  const defaultGroup = (myRatingEntry && myRatingEntry.group_code)
    || (currentGroup in GROUP_LABELS ? currentGroup : PRIMARY_GROUP);
  const track = getTrackForGroup(defaultGroup);

  // If user is currently viewing 'full' and hasn't chosen AR-26sk-1, stick to full groups
  const initialGroup = (ratingCurrentTrack === 'full' && track === 'sk' && !myRatingEntry)
    ? 'AR-26-1'
    : defaultGroup;

  ratingModalDraft = {
    displayName: (myRatingEntry && myRatingEntry.display_name) || getUserDisplayName() || '',
    groupCode: initialGroup,
    fundingType: (myRatingEntry && myRatingEntry.funding_type) || 'budget',
    grades: myRatingEntry && myRatingEntry.grades ? { ...myRatingEntry.grades } : {},
    bonusPoints: myRatingEntry ? String(myRatingEntry.bonus_points ?? 0) : '0'
  };

  renderRatingModalBody();
  overlay.onclick = (e) => { if (e.target === overlay) closeRatingModal(); };
  openSheet(overlay);
}

function closeRatingModal() {
  const overlay = document.getElementById('ratingModal');
  if (!overlay) return;
  closeSheet(overlay);
  overlay.innerHTML = '';
  overlay.onclick = null;
  ratingModalDraft = null;
}

const SHORT_RATING_SUBJECT_NAMES = {
  full_s1_math: 'Вища математика',
  full_s1_intro: 'Вступ до фаху',
  full_s1_graphics: 'Інженерна графіка',
  full_s1_lang: 'Іноземна мова',
  full_s1_prog: 'Програмування',
  full_s1_physics: 'Фізика',
  full_s1_pe: 'Фізкультура',
  full_s1_history: 'ЦПУС'
};

function getShortRatingSubjectName(subj) {
  return SHORT_RATING_SUBJECT_NAMES[subj.id] || subj.name;
}

function quickFillRatingGrades(presetVal) {
  if (!ratingModalDraft) return;
  const track = getTrackForGroup(ratingModalDraft.groupCode);
  const subjects = getRatingSubjectsForTrack(track);
  haptic('light');

  if (presetVal === null) {
    ratingModalDraft.grades = {};
    ratingModalDraft.bonusPoints = '0';
  } else {
    for (const s of subjects) {
      ratingModalDraft.grades[s.id] = String(presetVal);
    }
  }
  renderRatingModalBody();
}

function handleRatingGradeKeydown(event, idx) {
  if (event.key !== 'Enter') return;
  event.preventDefault();
  const inputs = Array.from(document.querySelectorAll('#ratingModal .rating-grade-pill'));
  const next = inputs[idx + 1];
  if (next) {
    next.focus();
    next.select();
  } else {
    event.target.blur();
  }
}

function renderRatingModalBody() {
  const overlay = document.getElementById('ratingModal');
  if (!overlay || !ratingModalDraft) return;

  const track = getTrackForGroup(ratingModalDraft.groupCode);
  const trackCfg = getRatingTrackConfig(track);
  const subjects = getRatingSubjectsForTrack(track);

  const groupPillsHtml = Object.entries(GROUP_LABELS).map(([code, label]) => `
    <button type="button" class="rating-mini-pill ${ratingModalDraft.groupCode === code ? 'active' : ''}" data-group-pill="${code}" onclick="handleRatingGroupChange('${code}')">${escapeHtml(label)}</button>
  `).join('');

  const subjectsHtml = subjects.length > 0
    ? `
      <div class="rating-quick-bar">
        <span class="rating-quick-label">Оцінки</span>
        <div class="rating-quick-pills">
          <button type="button" class="rating-quick-btn" onclick="quickFillRatingGrades(null)">Скинути</button>
        </div>
      </div>
      <div class="rating-subjects-card">
        ${subjects.map((subj, idx) => {
          const val = ratingModalDraft.grades[subj.id] !== undefined && ratingModalDraft.grades[subj.id] !== null
            ? String(ratingModalDraft.grades[subj.id])
            : '';
          const numVal = val !== '' ? Number(val) : null;
          const isDebt = numVal !== null && Number.isFinite(numVal) && numVal < 60;
          const isFilled = val !== '' && !isDebt;
          const shortName = getShortRatingSubjectName(subj);
          const creditsStr = Number(subj.credits) % 1 === 0 ? String(Number(subj.credits)) : Number(subj.credits).toFixed(1);
          return `
            <div class="rating-subject-row ${isDebt ? 'is-debt-row' : ''}" data-subj-row="${escapeHtml(subj.id)}">
              <div class="rating-subject-main" title="${escapeHtml(subj.name)}">
                <span class="rating-subject-name">${escapeHtml(shortName)}</span>
                <span class="rating-subject-cr">${creditsStr} кр.</span>
              </div>
              <input
                type="number"
                inputmode="decimal"
                enterkeyhint="next"
                min="0"
                max="100"
                step="1"
                class="rating-grade-pill ${isFilled ? 'is-filled' : ''}"
                data-grade-id="${escapeHtml(subj.id)}"
                placeholder="—"
                value="${escapeHtml(val)}"
                onfocus="this.select()"
                onkeydown="handleRatingGradeKeydown(event, ${idx})"
                oninput="handleRatingGradeInput('${escapeHtml(subj.id)}', this.value)"
              />
            </div>
          `;
        }).join('')}
        <div class="rating-subject-row is-bonus-row">
          <div class="rating-subject-main">
            <span class="rating-subject-name">Додатковий бал</span>
            <span class="rating-subject-cr">0–${Number(trackCfg.max_bonus || 6)}</span>
          </div>
          <input
            type="number"
            inputmode="decimal"
            enterkeyhint="done"
            id="ratingBonusInput"
            min="0"
            max="${Number(trackCfg.max_bonus || 6)}"
            step="0.1"
            class="rating-grade-pill ${Number(ratingModalDraft.bonusPoints) > 0 ? 'is-filled' : ''}"
            placeholder="0"
            value="${escapeHtml(ratingModalDraft.bonusPoints === '0' ? '' : ratingModalDraft.bonusPoints)}"
            onfocus="this.select()"
            onkeydown="handleRatingGradeKeydown(event, ${subjects.length})"
            oninput="handleRatingBonusInput(this.value)"
          />
        </div>
      </div>
    `
    : `<div class="form-note">${icon('info', 16)}<span>Для групи ${escapeHtml(GROUP_LABELS[ratingModalDraft.groupCode] || ratingModalDraft.groupCode)} предмети ще не додано.</span></div>`;

  const saveBtnHtml = currentUser
    ? `<button type="submit" class="btn btn-primary btn-block btn-lg" id="btnSaveRating" ${subjects.length === 0 ? 'disabled' : ''}>Зберегти</button>`
    : `<button type="button" class="btn btn-telegram btn-block btn-lg" onclick="authenticateWithTelegram()">${TELEGRAM_SVG}<span>Увійти через Telegram</span></button>`;

  const deleteBtnHtml = (currentUser && myRatingEntry)
    ? `<button type="button" class="btn btn-danger-ghost btn-block btn-sm" onclick="handleDeleteMyRating()">Видалити мій запис</button>`
    : '';

  overlay.innerHTML = `
    <div class="sheet" role="dialog" aria-modal="true" onclick="event.stopPropagation()">
      <div class="sheet-handle"></div>
      <div class="sheet-header">
        <h2 class="sheet-title">Мої оцінки</h2>
        <button class="btn btn-icon btn-ghost" onclick="closeRatingModal()" aria-label="Закрити">${icon('close', 18)}</button>
      </div>

      <div class="rating-live-preview" id="ratingLivePreview"></div>

      <form class="rating-form-compact" onsubmit="handleRatingSubmit(event)">
        ${subjectsHtml}

        <div class="rating-profile-card">
          <input
            type="text"
            id="ratingDisplayName"
            class="rating-name-input"
            placeholder="Прізвище та ім'я"
            maxlength="80"
            value="${escapeHtml(ratingModalDraft.displayName)}"
            oninput="if(ratingModalDraft) ratingModalDraft.displayName = this.value"
            ${currentUser ? 'required' : ''}
          />
          <div class="rating-profile-pills">
            <div class="rating-mini-group" role="tablist" aria-label="Група">
              ${groupPillsHtml}
            </div>
            <div class="rating-mini-group" role="tablist" aria-label="Форма навчання">
              <button type="button" class="rating-mini-pill ${ratingModalDraft.fundingType === 'budget' ? 'active' : ''}" data-funding-btn="budget" onclick="handleRatingFundingChange('budget')">Бюджет</button>
              <button type="button" class="rating-mini-pill ${ratingModalDraft.fundingType === 'contract' ? 'active' : ''}" data-funding-btn="contract" onclick="handleRatingFundingChange('contract')">Контракт</button>
            </div>
          </div>
        </div>

        <div class="rating-modal-footer">
          ${saveBtnHtml}
          ${deleteBtnHtml}
        </div>
      </form>
    </div>
  `;

  updateRatingLivePreview();
}

function handleRatingGroupChange(groupCode) {
  if (!ratingModalDraft || !(groupCode in GROUP_LABELS)) return;
  const prevTrack = getTrackForGroup(ratingModalDraft.groupCode);
  const nextTrack = getTrackForGroup(groupCode);
  ratingModalDraft.groupCode = groupCode;
  haptic('light');
  if (prevTrack !== nextTrack) {
    renderRatingModalBody();
  } else {
    document.querySelectorAll('[data-group-pill]').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.groupPill === groupCode);
    });
    updateRatingLivePreview();
  }
}

function handleRatingFundingChange(funding) {
  if (!ratingModalDraft || (funding !== 'budget' && funding !== 'contract')) return;
  ratingModalDraft.fundingType = funding;
  haptic('light');
  document.querySelectorAll('[data-funding-btn]').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.fundingBtn === funding);
  });
}

function handleRatingGradeInput(subjectId, rawValue) {
  if (!ratingModalDraft) return;
  const trimmed = String(rawValue || '').trim();
  if (trimmed === '') {
    delete ratingModalDraft.grades[subjectId];
  } else {
    ratingModalDraft.grades[subjectId] = trimmed;
  }

  const row = document.querySelector(`[data-subj-row="${subjectId}"]`);
  if (row) {
    const num = Number(trimmed.replace(',', '.'));
    const isDebt = trimmed !== '' && Number.isFinite(num) && num < 60;
    row.classList.toggle('is-debt-row', isDebt);
    const inp = row.querySelector('.rating-grade-pill');
    if (inp) inp.classList.toggle('is-filled', trimmed !== '' && !isDebt);
  }
  updateRatingLivePreview();
}

function handleRatingBonusInput(rawValue) {
  if (!ratingModalDraft) return;
  ratingModalDraft.bonusPoints = rawValue;
  const inp = document.getElementById('ratingBonusInput');
  if (inp) inp.classList.toggle('is-filled', Number(String(rawValue || '').replace(',', '.')) > 0);
  updateRatingLivePreview();
}

function updateRatingLivePreview() {
  const box = document.getElementById('ratingLivePreview');
  if (!box || !ratingModalDraft) return;

  const track = getTrackForGroup(ratingModalDraft.groupCode);
  const trackCfg = getRatingTrackConfig(track);
  const subjects = getRatingSubjectsForTrack(track);

  const calc = computeNtuDpRating(
    ratingModalDraft.grades,
    subjects,
    ratingModalDraft.bonusPoints,
    Number(trackCfg.academic_weight) || 0.94,
    Number(trackCfg.max_bonus) || 6
  );

  const breakdown = calc.filledCount > 0
    ? `Rусп ${formatScore2(calc.weightedAvg)} · +${formatScore2(calc.bonusPoints)} дод. (${calc.filledCount}/${calc.totalSubjects})`
    : '';

  const debtBadge = calc.hasDebt
    ? '<span class="rating-live-debt">Є оцінка &lt; 60</span>'
    : '';

  box.innerHTML = `
    <div>
      <div class="rating-live-label">Рейтинговий бал</div>
      ${breakdown ? `<div class="rating-live-breakdown">${escapeHtml(breakdown)}</div>` : ''}
      ${debtBadge}
    </div>
    <div class="rating-live-score">${formatScore2(calc.totalScore)}</div>
  `;
}

async function handleRatingSubmit(event) {
  event.preventDefault();
  if (!currentUser) {
    authenticateWithTelegram();
    return;
  }
  if (!ratingModalDraft || !supabaseClient) return;

  const name = (ratingModalDraft.displayName || '').trim();
  if (name.length < 2) {
    toast('Вкажіть прізвище та ім\'я', 'error');
    return;
  }

  const track = getTrackForGroup(ratingModalDraft.groupCode);
  const trackCfg = getRatingTrackConfig(track);
  const subjects = getRatingSubjectsForTrack(track);

  const cleanGrades = {};
  let count = 0;
  for (const s of subjects) {
    const raw = ratingModalDraft.grades[s.id];
    if (raw === undefined || raw === null || String(raw).trim() === '') continue;
    const num = Number(String(raw).replace(',', '.'));
    if (!Number.isFinite(num) || num < 0 || num > 100) {
      toast(`Оцінка з «${s.name}» має бути від 0 до 100`, 'error');
      return;
    }
    cleanGrades[s.id] = Math.round(num * 10) / 10;
    count++;
  }

  if (count === 0) {
    toast('Введіть оцінку хоча б з одного предмета', 'error');
    return;
  }

  const maxBonus = Number(trackCfg.max_bonus) || 6;
  let bonus = Number(String(ratingModalDraft.bonusPoints || '0').replace(',', '.'));
  if (!Number.isFinite(bonus) || bonus < 0 || bonus > maxBonus) {
    toast(`Додатковий бал має бути від 0 до ${maxBonus}`, 'error');
    return;
  }
  bonus = Math.round(bonus * 100) / 100;

  const btn = document.getElementById('btnSaveRating');
  if (btn) {
    btn.disabled = true;
    btn.innerHTML = '<span class="spinner"></span><span>Зберігаємо…</span>';
  }

  const wasLocked = !isRatingUnlocked(track);

  try {
    await getFreshAccessToken();
    const { data, error } = await supabaseClient.rpc('upsert_my_rating', {
      p_display_name: name,
      p_group_code: ratingModalDraft.groupCode,
      p_funding_type: ratingModalDraft.fundingType,
      p_grades: cleanGrades,
      p_bonus_points: bonus
    });

    if (error) throw error;

    ratingCurrentTrack = track;
    if (wasLocked) ratingJustUnlocked = true;
    closeRatingModal();
    await loadRatingData(true);

    if (wasLocked && isRatingUnlocked(track) && typeof spawnConfettiBurst === 'function') {
      spawnConfettiBurst(42);
    }
    toast(`Збережено! Ваш бал: ${formatScore2(data && data.total_score)}`, 'success');
  } catch (err) {
    console.error('Failed to save rating:', err);
    toast(err.message || 'Не вдалося зберегти оцінки', 'error');
    if (btn) {
      btn.disabled = false;
      btn.textContent = 'Зберегти';
    }
  }
}

async function handleDeleteMyRating() {
  if (!currentUser || !supabaseClient) return;
  if (!(await uiConfirm('Видалити ваш запис із таблиці рейтингу?'))) return;

  try {
    await getFreshAccessToken();
    const { error } = await supabaseClient.rpc('delete_my_rating');
    if (error) throw error;

    myRatingEntry = null;
    ratingUnlockedByTrack = {};
    ratingLeaderboardByTrack = {};
    ratingOpenByTrack = {};
    closeRatingModal();
    await loadRatingData(true);
    toast('Ваш запис видалено з рейтингу');
  } catch (err) {
    toast(err.message || 'Не вдалося видалити запис', 'error');
  }
}

// ------------------------------------------------------------------
// Moderation (Admin & Starosta): inspect per-subject grades & delete fakes
// ------------------------------------------------------------------

async function inspectRatingEntry(targetUserId) {
  if (!isRatingModerator() || !targetUserId) return;

  const overlay = document.getElementById('ratingInspectModal');
  if (!overlay) return;

  overlay.innerHTML = `
    <div class="sheet sheet-sm" role="dialog" aria-modal="true" onclick="event.stopPropagation()">
      <div class="sheet-handle"></div>
      <div class="sheet-header">
        <h2 class="sheet-title">Перевірка оцінок</h2>
        <button class="btn btn-icon btn-ghost" onclick="closeRatingInspectModal()" aria-label="Закрити">${icon('close', 18)}</button>
      </div>
      <div style="padding:1.2rem 0; text-align:center;"><span class="spinner"></span></div>
    </div>
  `;
  overlay.onclick = (e) => { if (e.target === overlay) closeRatingInspectModal(); };
  openSheet(overlay);

  try {
    const res = await callEdgeFunction('rating-moderate', {
      action: 'inspect',
      user_id: targetUserId
    });
    const entry = res.entry;
    const tg = res.telegram_user;
    const subjects = getRatingSubjectsForTrack(entry.track);
    const grades = entry.grades || {};

    const tgLabel = tg
      ? [tg.first_name, tg.last_name].filter(Boolean).join(' ') + (tg.username ? ` (@${tg.username})` : '')
      : `ID ${entry.telegram_id}`;

    const rowsHtml = subjects.map(s => {
      const val = grades[s.id];
      const hasVal = val !== undefined && val !== null && val !== '';
      const isDebt = hasVal && Number(val) < 60;
      return `
        <div class="rating-inspect-row">
          <span>${escapeHtml(s.name)} <span style="color:var(--text-2)">(${Number(s.credits).toFixed(1)} кр.)</span></span>
          <span class="rating-inspect-grade ${isDebt ? 'is-debt' : ''}">${hasVal ? escapeHtml(String(val)) : '—'}</span>
        </div>
      `;
    }).join('');

    overlay.innerHTML = `
      <div class="sheet sheet-sm" role="dialog" aria-modal="true" onclick="event.stopPropagation()">
        <div class="sheet-handle"></div>
        <div class="sheet-header">
          <h2 class="sheet-title">${escapeHtml(entry.display_name)}</h2>
          <button class="btn btn-icon btn-ghost" onclick="closeRatingInspectModal()" aria-label="Закрити">${icon('close', 18)}</button>
        </div>
        <div class="rating-inspect-meta">
          Telegram: <strong>${escapeHtml(tgLabel)}</strong> · ${escapeHtml(GROUP_LABELS[entry.group_code] || entry.group_code)} · ${entry.funding_type === 'budget' ? 'Бюджет' : 'Контракт'}
        </div>
        <div class="rating-inspect-meta">
          Середній Rусп: <strong>${formatScore2(entry.weighted_avg)}</strong> · Дод. бал: <strong>${formatScore2(entry.bonus_points)}</strong> · Підсумок R: <strong>${formatScore2(entry.total_score)}</strong>
        </div>
        <div class="rating-inspect-list">${rowsHtml}</div>
        <button type="button" class="btn btn-danger-ghost btn-block" onclick="closeRatingInspectModal(); deleteRatingEntryAsMod('${escapeHtml(entry.user_id)}', '${escapeHtml(entry.display_name)}')">
          ${icon('trash', 16)}<span>Видалити запис із рейтингу</span>
        </button>
      </div>
    `;
  } catch (err) {
    closeRatingInspectModal();
    toast(err.message || 'Не вдалося завантажити оцінки', 'error');
  }
}

function closeRatingInspectModal() {
  const overlay = document.getElementById('ratingInspectModal');
  if (!overlay) return;
  closeSheet(overlay);
  overlay.innerHTML = '';
  overlay.onclick = null;
}

async function deleteRatingEntryAsMod(targetUserId, displayName) {
  if (!isRatingModerator() || !targetUserId) return;
  if (!(await uiConfirm(`Видалити запис «${displayName}» із рейтингу?`))) return;

  try {
    await callEdgeFunction('rating-moderate', {
      action: 'delete',
      user_id: targetUserId
    });
    if (currentUser && currentUser.id === targetUserId) {
      myRatingEntry = null;
    }
    await loadRatingData(true);
    toast('Запис видалено з рейтингу', 'success');
  } catch (err) {
    toast(err.message || 'Не вдалося видалити запис', 'error');
  }
}
