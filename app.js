(() => {
  'use strict';

  const STORAGE_KEY = 'dailybiz_ledger_v1';
  const DEFAULT_PURCHASE_PRICE = 18_000_000;
  const DEFAULT_DAILY_TAX = 5_000;

  /** @typedef {{ id: string, time: string, amount: number, note: string }} IncomeItem */
  /** @typedef {{ date: string, status: 'open'|'closed', incomeItems: IncomeItem[], tax: number, taxPaid: boolean, expenses: number, notes: string }} DailyEntry */
  /** @typedef {{ id: string, name: string, purchasePrice: number, dailyTax: number, currency: string, entries: Record<string, DailyEntry> }} Business */
  /** @typedef {{ activeBusinessId: string, businesses: Business[] }} AppState */

  const todayISO = () => {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  };

  const nowHHMM = () => {
    const d = new Date();
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  };

  const formatTime12 = (hhmm) => {
    if (!hhmm || !hhmm.includes(':')) return hhmm || '—';
    const [hRaw, mRaw] = hhmm.split(':').map(Number);
    const period = hRaw >= 12 ? 'PM' : 'AM';
    const h12 = hRaw % 12 === 0 ? 12 : hRaw % 12;
    return `${h12}:${String(mRaw).padStart(2, '0')} ${period}`;
  };

  const makeDefaultBusiness = () => ({
    id: 'biz-main',
    name: 'Main Business ($18M)',
    purchasePrice: DEFAULT_PURCHASE_PRICE,
    dailyTax: DEFAULT_DAILY_TAX,
    currency: '$',
    entries: {},
  });

  function normalizeEntry(raw, fallbackDate, fallbackTax) {
    if (!raw || typeof raw !== 'object') return null;
    const date = raw.date || fallbackDate;
    let incomeItems = [];
    if (Array.isArray(raw.incomeItems)) {
      incomeItems = raw.incomeItems
        .map((item, idx) => ({
          id: item.id || `inc-${date}-${idx}`,
          time: item.time || '12:00',
          amount: Math.max(0, Number(item.amount) || 0),
          note: String(item.note || ''),
        }))
        .sort((a, b) => a.time.localeCompare(b.time));
    } else if (Number(raw.income) > 0) {
      incomeItems = [
        {
          id: `inc-${date}-migrated`,
          time: '12:00',
          amount: Number(raw.income),
          note: 'Daily income',
        },
      ];
    }

    return {
      date,
      status: raw.status === 'closed' ? 'closed' : 'open',
      incomeItems,
      tax: raw.tax !== undefined ? Math.max(0, Number(raw.tax) || 0) : fallbackTax,
      taxPaid: raw.taxPaid !== undefined ? Boolean(raw.taxPaid) : true,
      expenses: Math.max(0, Number(raw.expenses) || 0),
      notes: String(raw.notes || ''),
    };
  }

  function normalizeState(parsed) {
    if (!parsed || !Array.isArray(parsed.businesses) || parsed.businesses.length === 0) {
      const def = makeDefaultBusiness();
      return { activeBusinessId: def.id, businesses: [def] };
    }
    const businesses = parsed.businesses.map((b) => {
      const dailyTax = b.dailyTax !== undefined ? Math.max(0, Number(b.dailyTax) || 0) : DEFAULT_DAILY_TAX;
      const entries = {};
      if (b.entries && typeof b.entries === 'object') {
        for (const [k, v] of Object.entries(b.entries)) {
          const norm = normalizeEntry(v, k, dailyTax);
          if (norm) entries[k] = norm;
        }
      }
      return {
        id: b.id || `biz-${Date.now()}`,
        name: b.name || 'My Business',
        purchasePrice: b.purchasePrice !== undefined ? Math.max(0, Number(b.purchasePrice) || 0) : DEFAULT_PURCHASE_PRICE,
        dailyTax,
        currency: b.currency || '$',
        entries,
      };
    });
    const activeId = businesses.some((b) => b.id === parsed.activeBusinessId)
      ? parsed.activeBusinessId
      : businesses[0].id;
    return { activeBusinessId: activeId, businesses };
  }

  /** @returns {AppState} */
  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        return normalizeState(JSON.parse(raw));
      }
    } catch {
      // Fall back to fresh state if storage is corrupt
    }
    const def = makeDefaultBusiness();
    return { activeBusinessId: def.id, businesses: [def] };
  }

  /** @type {AppState} */
  let state = loadState();
  let selectedDate = todayISO();
  let calendarCursor = (() => {
    const [y, m] = selectedDate.split('-').map(Number);
    return { year: y, month: m - 1 };
  })();
  let businessModalMode = 'edit';

  const saveState = () => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // Ignore quota errors gracefully
    }
  };

  /** @returns {Business} */
  const activeBusiness = () => {
    return state.businesses.find((b) => b.id === state.activeBusinessId) || state.businesses[0];
  };

  const entryTotalIncome = (entry) => {
    if (!entry || !Array.isArray(entry.incomeItems)) return 0;
    return entry.incomeItems.reduce((sum, item) => sum + (Number(item.amount) || 0), 0);
  };

  const calcNet = (entry) => entryTotalIncome(entry) - (entry.tax || 0) - (entry.expenses || 0);

  // DOM helpers
  const $ = (id) => document.getElementById(id);

  const els = {
    businessSelect: $('businessSelect'),
    addBusinessBtn: $('addBusinessBtn'),
    editBusinessBtn: $('editBusinessBtn'),
    exportCsvBtn: $('exportCsvBtn'),
    backupBtn: $('backupBtn'),
    restoreInput: $('restoreInput'),
    hostingHelpBtn: $('hostingHelpBtn'),

    kpiNetProfit: $('kpiNetProfit'),
    kpiNetProfitSub: $('kpiNetProfitSub'),
    kpiTotalIncome: $('kpiTotalIncome'),
    kpiDaysLogged: $('kpiDaysLogged'),
    kpiTotalTax: $('kpiTotalTax'),
    kpiDailyTaxLabel: $('kpiDailyTaxLabel'),
    kpiAvgProfit: $('kpiAvgProfit'),
    kpiBreakevenNote: $('kpiBreakevenNote'),

    roiHeadline: $('roiHeadline'),
    roiPercentBadge: $('roiPercentBadge'),
    roiEtaBadge: $('roiEtaBadge'),
    roiProgressTrack: $('roiProgressTrack'),
    roiProgressFill: $('roiProgressFill'),
    roiRecoveredLabel: $('roiRecoveredLabel'),
    roiTargetLabel: $('roiTargetLabel'),

    dailyForm: $('dailyForm'),
    todayBtn: $('todayBtn'),
    entryDate: $('entryDate'),
    entryStatus: $('entryStatus'),
    dayIncomeCountLabel: $('dayIncomeCountLabel'),
    incomeTime: $('incomeTime'),
    nowTimeBtn: $('nowTimeBtn'),
    incomeAmount: $('incomeAmount'),
    incomeItemNote: $('incomeItemNote'),
    addIncomeBtn: $('addIncomeBtn'),
    incomeItemsList: $('incomeItemsList'),
    entryTax: $('entryTax'),
    entryTaxStatus: $('entryTaxStatus'),
    entryExpenses: $('entryExpenses'),
    entryNotes: $('entryNotes'),
    prevIncome: $('prevIncome'),
    prevTaxState: $('prevTaxState'),
    prevTax: $('prevTax'),
    prevExpensesRow: $('prevExpensesRow'),
    prevExpenses: $('prevExpenses'),
    prevNetProfit: $('prevNetProfit'),
    saveEntryBtn: $('saveEntryBtn'),
    deleteEntryBtn: $('deleteEntryBtn'),

    prevMonthBtn: $('prevMonthBtn'),
    nextMonthBtn: $('nextMonthBtn'),
    calendarMonthLabel: $('calendarMonthLabel'),
    monthSummaryText: $('monthSummaryText'),
    calendarGrid: $('calendarGrid'),

    profitChart: $('profitChart'),
    chartEmptyState: $('chartEmptyState'),

    ledgerCountLabel: $('ledgerCountLabel'),
    filterOutcome: $('filterOutcome'),
    searchNotes: $('searchNotes'),
    demoDataBtn: $('demoDataBtn'),
    ledgerBody: $('ledgerBody'),

    businessModal: $('businessModal'),
    businessModalTitle: $('businessModalTitle'),
    businessForm: $('businessForm'),
    bizName: $('bizName'),
    bizPurchasePrice: $('bizPurchasePrice'),
    bizDailyTax: $('bizDailyTax'),
    bizCurrency: $('bizCurrency'),
    deleteBusinessBtn: $('deleteBusinessBtn'),
    closeBusinessModal: $('closeBusinessModal'),
    cancelBusinessModal: $('cancelBusinessModal'),

    hostingModal: $('hostingModal'),
    closeHostingModal: $('closeHostingModal'),
    okHostingModal: $('okHostingModal'),
  };

  function formatMoney(amount, currency = '$', withSign = false) {
    const abs = Math.abs(amount);
    const formatted = abs.toLocaleString('en-US', {
      minimumFractionDigits: abs % 1 === 0 ? 0 : 2,
      maximumFractionDigits: 2,
    });
    if (amount < 0) return `-${currency}${formatted}`;
    if (withSign && amount > 0) return `+${currency}${formatted}`;
    return `${currency}${formatted}`;
  }

  function formatCompact(amount, currency = '$') {
    const sign = amount < 0 ? '-' : '+';
    const abs = Math.abs(amount);
    if (abs >= 1_000_000) return `${sign}${currency}${(abs / 1_000_000).toFixed(1)}M`;
    if (abs >= 1_000) return `${sign}${currency}${(abs / 1_000).toFixed(abs >= 10_000 ? 0 : 1)}k`;
    return `${sign}${currency}${Math.round(abs)}`;
  }

  function renderBusinessSelect() {
    els.businessSelect.innerHTML = '';
    for (const biz of state.businesses) {
      const opt = document.createElement('option');
      opt.value = biz.id;
      opt.textContent = biz.name;
      if (biz.id === state.activeBusinessId) opt.selected = true;
      els.businessSelect.appendChild(opt);
    }
    const cur = activeBusiness().currency || '$';
    document.querySelectorAll('.currency-code').forEach((el) => {
      el.textContent = cur;
    });
  }

  function renderKPIsAndROI() {
    const biz = activeBusiness();
    const cur = biz.currency || '$';
    const entries = Object.values(biz.entries);
    const daysLogged = entries.length;

    let totalIncome = 0;
    let totalTax = 0;
    let totalTaxPaid = 0;
    let totalTaxDue = 0;
    let totalExpenses = 0;
    let totalNetProfit = 0;

    for (const e of entries) {
      totalIncome += entryTotalIncome(e);
      totalTax += e.tax || 0;
      if (e.taxPaid) {
        totalTaxPaid += e.tax || 0;
      } else {
        totalTaxDue += e.tax || 0;
      }
      totalExpenses += e.expenses || 0;
      totalNetProfit += calcNet(e);
    }

    const avgProfit = daysLogged > 0 ? totalNetProfit / daysLogged : 0;

    els.kpiNetProfit.textContent = formatMoney(totalNetProfit, cur, totalNetProfit > 0);
    els.kpiNetProfit.classList.toggle('text-profit', totalNetProfit > 0);
    els.kpiNetProfit.classList.toggle('text-loss', totalNetProfit < 0);
    els.kpiNetProfitSub.textContent =
      totalExpenses > 0
        ? `Includes ${formatMoney(totalExpenses, cur)} extra expenses`
        : 'After daily tax & expenses';

    els.kpiTotalIncome.textContent = formatMoney(totalIncome, cur);
    els.kpiDaysLogged.textContent = `${daysLogged} ${daysLogged === 1 ? 'day' : 'days'} marked`;

    els.kpiTotalTax.textContent = formatMoney(totalTax, cur);
    els.kpiDailyTaxLabel.textContent =
      totalTaxDue > 0
        ? `Paid: ${formatMoney(totalTaxPaid, cur)} • Due: ${formatMoney(totalTaxDue, cur)}`
        : `${formatMoney(biz.dailyTax, cur)} / day • All paid`;

    els.kpiAvgProfit.textContent = daysLogged > 0 ? formatMoney(avgProfit, cur, avgProfit > 0) : `${cur}0`;
    els.kpiAvgProfit.classList.toggle('text-profit', avgProfit > 0);
    els.kpiAvgProfit.classList.toggle('text-loss', avgProfit < 0);
    els.kpiBreakevenNote.textContent = `Break-even income: ${formatMoney(biz.dailyTax, cur)}/day`;

    // ROI / Payback Tracker
    const target = biz.purchasePrice;
    const remaining = Math.max(0, target - totalNetProfit);
    const pct = target > 0 ? (totalNetProfit / target) * 100 : 100;
    const barPct = Math.max(0, Math.min(100, pct));

    if (totalNetProfit >= target && target > 0) {
      const surplus = totalNetProfit - target;
      els.roiHeadline.textContent = `Purchase Price: ${formatMoney(target, cur)} • Fully Paid Back! Surplus: ${formatMoney(surplus, cur)}`;
    } else {
      els.roiHeadline.textContent = `Purchase Price: ${formatMoney(target, cur)} • Remaining: ${formatMoney(remaining, cur)}`;
    }

    els.roiPercentBadge.textContent = `${pct.toFixed(2)}% Recovered`;
    els.roiProgressFill.style.width = `${barPct}%`;
    els.roiProgressTrack.setAttribute('aria-valuenow', barPct.toFixed(1));
    els.roiRecoveredLabel.textContent = `Recovered: ${formatMoney(totalNetProfit, cur)}`;
    els.roiTargetLabel.textContent = `Target: ${formatMoney(target, cur)}`;

    if (daysLogged === 0) {
      els.roiEtaBadge.textContent = 'Est. Payback: —';
    } else if (remaining <= 0) {
      els.roiEtaBadge.textContent = 'Est. Payback: Complete';
    } else if (avgProfit <= 0) {
      els.roiEtaBadge.textContent = `Need > ${formatMoney(biz.dailyTax, cur)}/day income`;
    } else {
      const daysLeft = Math.ceil(remaining / avgProfit);
      const years = (daysLeft / 365).toFixed(1);
      els.roiEtaBadge.textContent =
        daysLeft > 365
          ? `Est. Payback: ~${years} yrs (${daysLeft.toLocaleString()} days)`
          : `Est. Payback: ~${daysLeft} days`;
    }
  }

  function renderIncomeItemsList(dateStr) {
    const biz = activeBusiness();
    const cur = biz.currency || '$';
    const entry = biz.entries[dateStr];
    const items = entry ? entry.incomeItems : [];

    els.dayIncomeCountLabel.textContent = `${items.length} ${items.length === 1 ? 'entry' : 'entries'} (${formatMoney(entryTotalIncome(entry), cur)})`;
    els.incomeItemsList.innerHTML = '';

    if (items.length === 0) {
      const empty = document.createElement('li');
      empty.className = 'muted small';
      empty.textContent = 'No timed income added for this date yet.';
      els.incomeItemsList.appendChild(empty);
      return;
    }

    for (const item of items) {
      const li = document.createElement('li');
      li.className = 'income-item-row';

      const main = document.createElement('div');
      main.className = 'income-item-main';

      const timeSpan = document.createElement('span');
      timeSpan.className = 'income-item-time';
      timeSpan.textContent = formatTime12(item.time);
      main.appendChild(timeSpan);

      if (item.note) {
        const noteSpan = document.createElement('span');
        noteSpan.className = 'income-item-note';
        noteSpan.textContent = item.note;
        noteSpan.title = item.note;
        main.appendChild(noteSpan);
      }

      const right = document.createElement('div');
      right.className = 'income-item-right';

      const amtSpan = document.createElement('span');
      amtSpan.className = 'income-item-amt';
      amtSpan.textContent = formatMoney(item.amount, cur, true);

      const removeBtn = document.createElement('button');
      removeBtn.type = 'button';
      removeBtn.className = 'btn btn-danger-ghost btn-xs';
      removeBtn.textContent = '×';
      removeBtn.title = 'Remove this income entry';
      removeBtn.addEventListener('click', () => removeIncomeItem(dateStr, item.id));

      right.append(amtSpan, removeBtn);
      li.append(main, right);
      els.incomeItemsList.appendChild(li);
    }
  }

  function updateCalcPreview() {
    const biz = activeBusiness();
    const cur = biz.currency || '$';
    const entry = biz.entries[selectedDate];
    const savedIncome = entryTotalIncome(entry);
    const pendingAmount = Math.max(0, Number(els.incomeAmount.value) || 0);
    const income = savedIncome + pendingAmount;
    const tax = Math.max(0, Number(els.entryTax.value) || 0);
    const expenses = Math.max(0, Number(els.entryExpenses.value) || 0);
    const net = income - tax - expenses;
    const isPaid = els.entryTaxStatus.value === 'paid';

    els.prevIncome.textContent = formatMoney(income, cur);
    els.prevTaxState.textContent = isPaid ? '(Paid)' : '(Due)';
    els.prevTax.textContent = `-${formatMoney(tax, cur)}`;
    els.prevExpensesRow.hidden = expenses <= 0;
    els.prevExpenses.textContent = `-${formatMoney(expenses, cur)}`;
    els.prevNetProfit.textContent = formatMoney(net, cur, net > 0);
    els.prevNetProfit.classList.toggle('text-profit', net > 0);
    els.prevNetProfit.classList.toggle('text-loss', net < 0);
  }

  function loadDateIntoForm(dateStr) {
    selectedDate = dateStr;
    const biz = activeBusiness();
    const existing = biz.entries[dateStr];
    els.entryDate.value = dateStr;
    if (!els.incomeTime.value) {
      els.incomeTime.value = nowHHMM();
    }

    if (existing) {
      els.entryStatus.value = existing.status;
      els.entryTax.value = String(existing.tax);
      els.entryTaxStatus.value = existing.taxPaid ? 'paid' : 'unpaid';
      els.entryExpenses.value = String(existing.expenses || 0);
      els.entryNotes.value = existing.notes || '';
      els.saveEntryBtn.textContent = 'Update Day & Tax';
      els.deleteEntryBtn.hidden = false;
    } else {
      els.entryStatus.value = 'open';
      els.entryTax.value = String(biz.dailyTax);
      els.entryTaxStatus.value = 'paid';
      els.entryExpenses.value = '0';
      els.entryNotes.value = '';
      els.saveEntryBtn.textContent = 'Save Day & Tax';
      els.deleteEntryBtn.hidden = true;
    }

    renderIncomeItemsList(dateStr);
    updateCalcPreview();
  }

  function ensureDayEntry(dateStr) {
    const biz = activeBusiness();
    if (!biz.entries[dateStr]) {
      biz.entries[dateStr] = {
        date: dateStr,
        status: els.entryStatus.value === 'closed' ? 'closed' : 'open',
        incomeItems: [],
        tax: Math.max(0, Number(els.entryTax.value) || biz.dailyTax),
        taxPaid: els.entryTaxStatus.value === 'paid',
        expenses: Math.max(0, Number(els.entryExpenses.value) || 0),
        notes: els.entryNotes.value.trim(),
      };
    }
    return biz.entries[dateStr];
  }

  function addTimedIncome() {
    const amount = Number(els.incomeAmount.value);
    if (!Number.isFinite(amount) || amount <= 0) {
      els.incomeAmount.focus();
      return;
    }

    const dateStr = els.entryDate.value || selectedDate;
    const time = els.incomeTime.value || nowHHMM();
    const note = els.incomeItemNote.value.trim();

    const entry = ensureDayEntry(dateStr);
    entry.incomeItems.push({
      id: `inc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      time,
      amount,
      note,
    });
    entry.incomeItems.sort((a, b) => a.time.localeCompare(b.time));
    entry.tax = Math.max(0, Number(els.entryTax.value) || 0);
    entry.taxPaid = els.entryTaxStatus.value === 'paid';
    entry.expenses = Math.max(0, Number(els.entryExpenses.value) || 0);
    entry.status = els.entryStatus.value === 'closed' ? 'closed' : 'open';
    entry.notes = els.entryNotes.value.trim();

    saveState();
    els.incomeAmount.value = '';
    els.incomeItemNote.value = '';
    els.incomeTime.value = nowHHMM();

    const [y, m] = dateStr.split('-').map(Number);
    calendarCursor = { year: y, month: m - 1 };
    loadDateIntoForm(dateStr);
    renderAll();
    els.incomeAmount.focus();
  }

  function removeIncomeItem(dateStr, itemId) {
    const biz = activeBusiness();
    const entry = biz.entries[dateStr];
    if (!entry) return;
    entry.incomeItems = entry.incomeItems.filter((item) => item.id !== itemId);
    saveState();
    loadDateIntoForm(dateStr);
    renderAll();
  }

  function renderCalendar() {
    const biz = activeBusiness();
    const cur = biz.currency || '$';
    const { year, month } = calendarCursor;
    const firstDay = new Date(year, month, 1);
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const startWeekday = firstDay.getDay();

    els.calendarMonthLabel.textContent = firstDay.toLocaleDateString('en-US', {
      month: 'long',
      year: 'numeric',
    });

    const prefix = `${year}-${String(month + 1).padStart(2, '0')}-`;
    let monthIncome = 0;
    let monthNet = 0;
    let monthDays = 0;

    els.calendarGrid.innerHTML = '';

    for (let i = 0; i < startWeekday; i++) {
      const blank = document.createElement('div');
      blank.className = 'cal-day is-blank';
      els.calendarGrid.appendChild(blank);
    }

    for (let d = 1; d <= daysInMonth; d++) {
      const dateStr = `${prefix}${String(d).padStart(2, '0')}`;
      const entry = biz.entries[dateStr];
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'cal-day';

      if (dateStr === selectedDate) btn.classList.add('is-selected');

      const num = document.createElement('span');
      num.className = 'cal-num';
      num.textContent = String(d);
      btn.appendChild(num);

      const amt = document.createElement('span');
      amt.className = 'cal-amt';

      if (entry) {
        const dayInc = entryTotalIncome(entry);
        const net = calcNet(entry);
        monthDays += 1;
        monthIncome += dayInc;
        monthNet += net;
        btn.classList.add(net >= 0 ? 'is-profit' : 'is-loss');
        amt.classList.add(net >= 0 ? 'text-profit' : 'text-loss');
        amt.textContent = formatCompact(net, cur);
        btn.title = `${dateStr}: Income ${formatMoney(dayInc, cur)} (${entry.incomeItems.length} entries), Tax ${formatMoney(entry.tax, cur)} (${entry.taxPaid ? 'Paid' : 'Due'}), Net ${formatMoney(net, cur, true)}`;
      } else {
        amt.textContent = '—';
        amt.style.color = '#94a3b8';
        btn.title = `${dateStr}: Not marked yet`;
      }

      btn.appendChild(amt);
      btn.addEventListener('click', () => {
        loadDateIntoForm(dateStr);
        renderCalendar();
      });

      els.calendarGrid.appendChild(btn);
    }

    els.monthSummaryText.textContent =
      monthDays > 0
        ? `${monthDays} marked • Income ${formatMoney(monthIncome, cur)} • Net ${formatMoney(monthNet, cur, monthNet > 0)}`
        : 'Click any date to mark or edit income';
  }

  function renderChart() {
    const biz = activeBusiness();
    const cur = biz.currency || '$';
    const canvas = els.profitChart;
    const ctx = canvas.getContext('2d');
    const sorted = Object.values(biz.entries)
      .sort((a, b) => a.date.localeCompare(b.date))
      .slice(-14);

    if (sorted.length === 0) {
      canvas.style.display = 'none';
      els.chartEmptyState.style.display = 'block';
      return;
    }

    canvas.style.display = 'block';
    els.chartEmptyState.style.display = 'none';

    const dpr = window.devicePixelRatio || 1;
    const width = canvas.parentElement.clientWidth || 500;
    const height = 190;
    canvas.width = width * dpr;
    canvas.height = height * dpr;
    canvas.style.height = `${height}px`;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);

    const pad = { top: 24, right: 12, bottom: 28, left: 12 };
    const plotW = width - pad.left - pad.right;
    const plotH = height - pad.top - pad.bottom;

    const nets = sorted.map(calcNet);
    const maxPos = Math.max(0, ...nets);
    const minNeg = Math.min(0, ...nets);
    const span = Math.max(1, maxPos - minNeg);
    const zeroY = pad.top + (maxPos / span) * plotH;

    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(pad.left, zeroY);
    ctx.lineTo(width - pad.right, zeroY);
    ctx.stroke();

    const step = plotW / sorted.length;
    const barW = Math.min(34, Math.max(10, step * 0.62));

    ctx.font = '600 10px system-ui, sans-serif';
    ctx.textAlign = 'center';

    sorted.forEach((entry, idx) => {
      const net = nets[idx];
      const cx = pad.left + step * idx + step / 2;
      const barH = (Math.abs(net) / span) * plotH;
      const y = net >= 0 ? zeroY - barH : zeroY;

      ctx.fillStyle = net >= 0 ? '#10b981' : '#ef4444';
      ctx.beginPath();
      if (ctx.roundRect) {
        ctx.roundRect(cx - barW / 2, y, barW, Math.max(2, barH), 4);
      } else {
        ctx.rect(cx - barW / 2, y, barW, Math.max(2, barH));
      }
      ctx.fill();

      ctx.fillStyle = net >= 0 ? '#047857' : '#b91c1c';
      const labelY = net >= 0 ? Math.max(12, y - 5) : Math.min(height - 16, y + barH + 12);
      ctx.fillText(formatCompact(net, cur), cx, labelY);

      ctx.fillStyle = '#64748b';
      ctx.fillText(entry.date.slice(5), cx, height - 6);
    });
  }

  function renderLedgerTable() {
    const biz = activeBusiness();
    const cur = biz.currency || '$';
    const outcomeFilter = els.filterOutcome.value;
    const query = els.searchNotes.value.trim().toLowerCase();

    const rows = Object.values(biz.entries)
      .sort((a, b) => b.date.localeCompare(a.date))
      .filter((e) => {
        const net = calcNet(e);
        if (outcomeFilter === 'profit' && net < 0) return false;
        if (outcomeFilter === 'loss' && net >= 0) return false;
        if (outcomeFilter === 'tax_due' && e.taxPaid) return false;
        if (query) {
          const itemNotes = e.incomeItems.map((i) => `${i.time} ${i.note}`).join(' ');
          const hay = `${e.date} ${e.notes || ''} ${e.status} ${itemNotes}`.toLowerCase();
          if (!hay.includes(query)) return false;
        }
        return true;
      });

    const totalCount = Object.keys(biz.entries).length;
    els.ledgerCountLabel.textContent =
      rows.length === totalCount
        ? `${totalCount} ${totalCount === 1 ? 'entry' : 'entries'}`
        : `Showing ${rows.length} of ${totalCount} entries`;

    if (rows.length === 0) {
      els.ledgerBody.innerHTML =
        '<tr><td colspan="8" class="empty-table">No matching daily entries. Add timed income or mark daily tax above to start.</td></tr>';
      return;
    }

    els.ledgerBody.innerHTML = '';
    for (const e of rows) {
      const dayInc = entryTotalIncome(e);
      const net = calcNet(e);
      const tr = document.createElement('tr');

      const tdDate = document.createElement('td');
      tdDate.textContent = e.date;

      const tdStatus = document.createElement('td');
      const pill = document.createElement('span');
      pill.className = `status-pill ${e.status === 'open' ? 'status-open' : 'status-closed'}`;
      pill.textContent = e.status === 'open' ? 'Open' : 'Closed';
      tdStatus.appendChild(pill);

      const tdInc = document.createElement('td');
      tdInc.className = 'num';
      tdInc.textContent = formatMoney(dayInc, cur);
      if (e.incomeItems.length > 0) {
        const sub = document.createElement('span');
        sub.className = 'income-times-sub';
        const previewTimes = e.incomeItems.slice(0, 2).map((i) => formatTime12(i.time)).join(', ');
        sub.textContent =
          e.incomeItems.length > 2
            ? `${e.incomeItems.length} entries (${previewTimes}…)`
            : `${e.incomeItems.length} ${e.incomeItems.length === 1 ? 'entry' : 'entries'} (${previewTimes})`;
        tdInc.title = e.incomeItems
          .map((i) => `${formatTime12(i.time)}: ${formatMoney(i.amount, cur)}${i.note ? ` — ${i.note}` : ''}`)
          .join('\n');
        tdInc.appendChild(sub);
      }

      const tdTax = document.createElement('td');
      tdTax.className = 'num';
      tdTax.append(document.createTextNode(formatMoney(e.tax, cur)));
      const taxBtn = document.createElement('button');
      taxBtn.type = 'button';
      taxBtn.className = `tax-pill ${e.taxPaid ? 'tax-paid' : 'tax-due'}`;
      taxBtn.textContent = e.taxPaid ? 'Paid' : 'Due';
      taxBtn.title = 'Click to toggle Paid / Due';
      taxBtn.addEventListener('click', () => {
        e.taxPaid = !e.taxPaid;
        saveState();
        if (selectedDate === e.date) {
          els.entryTaxStatus.value = e.taxPaid ? 'paid' : 'unpaid';
          updateCalcPreview();
        }
        renderAll();
      });
      tdTax.appendChild(taxBtn);

      const tdExp = document.createElement('td');
      tdExp.className = 'num';
      tdExp.textContent = formatMoney(e.expenses || 0, cur);

      const tdNet = document.createElement('td');
      tdNet.className = `num ${net >= 0 ? 'text-profit' : 'text-loss'}`;
      tdNet.style.fontWeight = '700';
      tdNet.textContent = formatMoney(net, cur, net > 0);

      const tdNotes = document.createElement('td');
      tdNotes.className = 'notes-cell';
      tdNotes.textContent = e.notes || '—';

      const tdAct = document.createElement('td');
      tdAct.className = 'actions-col';

      const editBtn = document.createElement('button');
      editBtn.type = 'button';
      editBtn.className = 'btn btn-ghost btn-xs';
      editBtn.textContent = 'Edit';
      editBtn.addEventListener('click', () => {
        const [y, m] = e.date.split('-').map(Number);
        calendarCursor = { year: y, month: m - 1 };
        loadDateIntoForm(e.date);
        renderCalendar();
        els.incomeAmount.focus();
      });

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'btn btn-danger-ghost btn-xs';
      delBtn.textContent = 'Delete';
      delBtn.addEventListener('click', () => {
        deleteEntry(e.date);
      });

      tdAct.append(editBtn, delBtn);
      tr.append(tdDate, tdStatus, tdInc, tdTax, tdExp, tdNet, tdNotes, tdAct);
      els.ledgerBody.appendChild(tr);
    }
  }

  function renderAll() {
    renderBusinessSelect();
    renderKPIsAndROI();
    renderCalendar();
    renderChart();
    renderLedgerTable();
  }

  function deleteEntry(dateStr) {
    const biz = activeBusiness();
    if (!biz.entries[dateStr]) return;
    delete biz.entries[dateStr];
    saveState();
    if (selectedDate === dateStr) {
      loadDateIntoForm(dateStr);
    }
    renderAll();
  }

  // Event Handlers
  els.addIncomeBtn.addEventListener('click', addTimedIncome);

  [els.incomeAmount, els.incomeItemNote].forEach((input) => {
    input.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter') {
        ev.preventDefault();
        addTimedIncome();
      }
    });
  });

  els.nowTimeBtn.addEventListener('click', () => {
    els.incomeTime.value = nowHHMM();
  });

  els.dailyForm.addEventListener('submit', (ev) => {
    ev.preventDefault();
    const dateStr = els.entryDate.value;
    if (!dateStr) return;

    const entry = ensureDayEntry(dateStr);
    const pendingAmt = Number(els.incomeAmount.value);
    if (Number.isFinite(pendingAmt) && pendingAmt > 0) {
      entry.incomeItems.push({
        id: `inc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        time: els.incomeTime.value || nowHHMM(),
        amount: pendingAmt,
        note: els.incomeItemNote.value.trim(),
      });
      entry.incomeItems.sort((a, b) => a.time.localeCompare(b.time));
      els.incomeAmount.value = '';
      els.incomeItemNote.value = '';
      els.incomeTime.value = nowHHMM();
    }

    entry.status = els.entryStatus.value === 'closed' ? 'closed' : 'open';
    entry.tax = Math.max(0, Number(els.entryTax.value) || 0);
    entry.taxPaid = els.entryTaxStatus.value === 'paid';
    entry.expenses = Math.max(0, Number(els.entryExpenses.value) || 0);
    entry.notes = els.entryNotes.value.trim();

    saveState();

    const [y, m] = dateStr.split('-').map(Number);
    calendarCursor = { year: y, month: m - 1 };
    loadDateIntoForm(dateStr);
    renderAll();
  });

  [els.incomeAmount, els.entryTax, els.entryExpenses, els.entryTaxStatus].forEach((input) => {
    input.addEventListener('input', updateCalcPreview);
    input.addEventListener('change', updateCalcPreview);
  });

  els.entryDate.addEventListener('change', () => {
    if (!els.entryDate.value) return;
    const [y, m] = els.entryDate.value.split('-').map(Number);
    calendarCursor = { year: y, month: m - 1 };
    loadDateIntoForm(els.entryDate.value);
    renderCalendar();
  });

  els.todayBtn.addEventListener('click', () => {
    const t = todayISO();
    const [y, m] = t.split('-').map(Number);
    calendarCursor = { year: y, month: m - 1 };
    loadDateIntoForm(t);
    renderCalendar();
  });

  els.deleteEntryBtn.addEventListener('click', () => {
    deleteEntry(selectedDate);
  });

  els.prevMonthBtn.addEventListener('click', () => {
    calendarCursor.month -= 1;
    if (calendarCursor.month < 0) {
      calendarCursor.month = 11;
      calendarCursor.year -= 1;
    }
    renderCalendar();
  });

  els.nextMonthBtn.addEventListener('click', () => {
    calendarCursor.month += 1;
    if (calendarCursor.month > 11) {
      calendarCursor.month = 0;
      calendarCursor.year += 1;
    }
    renderCalendar();
  });

  els.filterOutcome.addEventListener('change', renderLedgerTable);
  els.searchNotes.addEventListener('input', renderLedgerTable);

  els.businessSelect.addEventListener('change', () => {
    state.activeBusinessId = els.businessSelect.value;
    saveState();
    loadDateIntoForm(selectedDate);
    renderAll();
  });

  // Business Modal
  function openBusinessModal(mode) {
    businessModalMode = mode;
    const biz = activeBusiness();
    if (mode === 'add') {
      els.businessModalTitle.textContent = 'Add New Business';
      els.bizName.value = '';
      els.bizPurchasePrice.value = String(DEFAULT_PURCHASE_PRICE);
      els.bizDailyTax.value = String(DEFAULT_DAILY_TAX);
      els.bizCurrency.value = biz.currency || '$';
      els.deleteBusinessBtn.hidden = true;
    } else {
      els.businessModalTitle.textContent = 'Business Settings';
      els.bizName.value = biz.name;
      els.bizPurchasePrice.value = String(biz.purchasePrice);
      els.bizDailyTax.value = String(biz.dailyTax);
      els.bizCurrency.value = biz.currency || '$';
      els.deleteBusinessBtn.hidden = state.businesses.length <= 1;
    }
    els.businessModal.showModal();
  }

  els.addBusinessBtn.addEventListener('click', () => openBusinessModal('add'));
  els.editBusinessBtn.addEventListener('click', () => openBusinessModal('edit'));
  els.closeBusinessModal.addEventListener('click', () => els.businessModal.close());
  els.cancelBusinessModal.addEventListener('click', () => els.businessModal.close());

  els.businessForm.addEventListener('submit', (ev) => {
    ev.preventDefault();
    const name = els.bizName.value.trim() || 'My Business';
    const purchasePrice = Math.max(0, Number(els.bizPurchasePrice.value) || 0);
    const dailyTax = Math.max(0, Number(els.bizDailyTax.value) || 0);
    const currency = els.bizCurrency.value.trim() || '$';

    if (businessModalMode === 'add') {
      const newBiz = {
        id: `biz-${Date.now()}`,
        name,
        purchasePrice,
        dailyTax,
        currency,
        entries: {},
      };
      state.businesses.push(newBiz);
      state.activeBusinessId = newBiz.id;
    } else {
      const biz = activeBusiness();
      biz.name = name;
      biz.purchasePrice = purchasePrice;
      biz.dailyTax = dailyTax;
      biz.currency = currency;
    }

    saveState();
    els.businessModal.close();
    loadDateIntoForm(selectedDate);
    renderAll();
  });

  els.deleteBusinessBtn.addEventListener('click', () => {
    if (state.businesses.length <= 1) return;
    const biz = activeBusiness();
    state.businesses = state.businesses.filter((b) => b.id !== biz.id);
    state.activeBusinessId = state.businesses[0].id;
    saveState();
    els.businessModal.close();
    loadDateIntoForm(selectedDate);
    renderAll();
  });

  // Hosting Modal
  els.hostingHelpBtn.addEventListener('click', () => els.hostingModal.showModal());
  els.closeHostingModal.addEventListener('click', () => els.hostingModal.close());
  els.okHostingModal.addEventListener('click', () => els.hostingModal.close());

  // Export CSV
  function csvCell(val) {
    const s = String(val ?? '');
    const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
    return `"${safe.replace(/"/g, '""')}"`;
  }

  els.exportCsvBtn.addEventListener('click', () => {
    const biz = activeBusiness();
    const rows = Object.values(biz.entries).sort((a, b) => a.date.localeCompare(b.date));
    const lines = [
      ['Date', 'Status', 'TotalIncome', 'DailyTax', 'TaxStatus', 'Expenses', 'NetProfit', 'TimedIncomeEntries', 'Notes']
        .map(csvCell)
        .join(','),
    ];

    for (const e of rows) {
      const timedSummary = e.incomeItems
        .map((i) => `${i.time}=${i.amount}${i.note ? ` (${i.note})` : ''}`)
        .join('; ');
      lines.push(
        [
          e.date,
          e.status,
          entryTotalIncome(e),
          e.tax,
          e.taxPaid ? 'Paid' : 'Due',
          e.expenses || 0,
          calcNet(e),
          timedSummary,
          e.notes || '',
        ]
          .map(csvCell)
          .join(',')
      );
    }

    const blob = new Blob([lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${biz.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-ledger.csv`;
    a.click();
    URL.revokeObjectURL(url);
  });

  // Backup & Restore JSON
  els.backupBtn.addEventListener('click', () => {
    const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `dailybiz-backup-${todayISO()}.json`;
    a.click();
    URL.revokeObjectURL(url);
  });

  els.restoreInput.addEventListener('change', async () => {
    const file = els.restoreInput.files && els.restoreInput.files[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      if (!parsed || !Array.isArray(parsed.businesses) || parsed.businesses.length === 0) {
        alert('Invalid backup file format.');
        return;
      }
      state = normalizeState(parsed);
      saveState();
      loadDateIntoForm(selectedDate);
      renderAll();
    } catch {
      alert('Could not read the backup JSON file.');
    } finally {
      els.restoreInput.value = '';
    }
  });

  // Optional 7-day sample data button
  els.demoDataBtn.addEventListener('click', () => {
    const biz = activeBusiness();
    const samples = [
      [
        { time: '09:30', amount: 8500, note: 'Morning shift' },
        { time: '16:15', amount: 10000, note: 'Afternoon orders' },
      ],
      [
        { time: '10:00', amount: 11200, note: 'Wholesale pickup' },
        { time: '19:45', amount: 10000, note: 'Evening counter' },
      ],
      [{ time: '13:20', amount: 4200, note: 'Quiet mid-week' }],
      [
        { time: '09:15', amount: 12000, note: 'Morning batch' },
        { time: '15:40', amount: 12800, note: 'Evening rush' },
      ],
      [{ time: '14:10', amount: 19600, note: 'Corporate order' }],
      [
        { time: '11:00', amount: 14400, note: 'Weekend open' },
        { time: '20:30', amount: 13000, note: 'Night closing' },
      ],
      [
        { time: '10:30', amount: 11900, note: 'Morning sales' },
        { time: '17:50', amount: 11000, note: 'Afternoon sales' },
      ],
    ];
    const base = new Date();
    for (let i = 6; i >= 0; i--) {
      const real = new Date(base);
      real.setDate(base.getDate() - i);
      const iso = `${real.getFullYear()}-${String(real.getMonth() + 1).padStart(2, '0')}-${String(real.getDate()).padStart(2, '0')}`;
      if (!biz.entries[iso]) {
        const items = samples[6 - i].map((s, idx) => ({
          id: `demo-${iso}-${idx}`,
          time: s.time,
          amount: s.amount,
          note: s.note,
        }));
        const total = items.reduce((sum, x) => sum + x.amount, 0);
        biz.entries[iso] = {
          date: iso,
          status: 'open',
          incomeItems: items,
          tax: biz.dailyTax,
          taxPaid: i !== 0,
          expenses: 0,
          notes: total < biz.dailyTax ? 'Slow day (sample)' : 'Normal trading day (sample)',
        };
      }
    }
    saveState();
    loadDateIntoForm(selectedDate);
    renderAll();
  });

  window.addEventListener('resize', renderChart);

  // Initialize
  els.incomeTime.value = nowHHMM();
  loadDateIntoForm(selectedDate);
  renderAll();
})();
