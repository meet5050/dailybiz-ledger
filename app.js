(() => {
  'use strict';

  const STORAGE_KEY = 'dailybiz_ledger_v1';
  const DEFAULT_PURCHASE_PRICE = 18_000_000;
  const DEFAULT_DAILY_TAX = 5_000;

  /** @typedef {{ date: string, status: 'open'|'closed', income: number, tax: number, expenses: number, notes: string }} DailyEntry */
  /** @typedef {{ id: string, name: string, purchasePrice: number, dailyTax: number, currency: string, entries: Record<string, DailyEntry> }} Business */
  /** @typedef {{ activeBusinessId: string, businesses: Business[] }} AppState */

  const todayISO = () => {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  };

  const makeDefaultBusiness = () => ({
    id: 'biz-main',
    name: 'Main Business ($18M)',
    purchasePrice: DEFAULT_PURCHASE_PRICE,
    dailyTax: DEFAULT_DAILY_TAX,
    currency: '$',
    entries: {},
  });

  /** @returns {AppState} */
  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && Array.isArray(parsed.businesses) && parsed.businesses.length > 0) {
          return parsed;
        }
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
    return { year: y, month: m - 1 }; // 0-indexed month
  })();
  let businessModalMode = 'edit'; // 'edit' | 'add'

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
    entryIncome: $('entryIncome'),
    entryTax: $('entryTax'),
    entryExpenses: $('entryExpenses'),
    entryNotes: $('entryNotes'),
    prevIncome: $('prevIncome'),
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

  const calcNet = (entry) => entry.income - entry.tax - (entry.expenses || 0);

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
    let totalExpenses = 0;
    let totalNetProfit = 0;

    for (const e of entries) {
      totalIncome += e.income;
      totalTax += e.tax;
      totalExpenses += e.expenses || 0;
      totalNetProfit += calcNet(e);
    }

    const avgProfit = daysLogged > 0 ? totalNetProfit / daysLogged : 0;

    // KPIs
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
    els.kpiDailyTaxLabel.textContent = `${formatMoney(biz.dailyTax, cur)} / day standard`;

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
        daysLeft > 365 ? `Est. Payback: ~${years} yrs (${daysLeft.toLocaleString()} days)` : `Est. Payback: ~${daysLeft} days`;
    }
  }

  function updateCalcPreview() {
    const cur = activeBusiness().currency || '$';
    const income = Number(els.entryIncome.value) || 0;
    const tax = Number(els.entryTax.value) || 0;
    const expenses = Number(els.entryExpenses.value) || 0;
    const net = income - tax - expenses;

    els.prevIncome.textContent = formatMoney(income, cur);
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

    if (existing) {
      els.entryStatus.value = existing.status;
      els.entryIncome.value = String(existing.income);
      els.entryTax.value = String(existing.tax);
      els.entryExpenses.value = String(existing.expenses || 0);
      els.entryNotes.value = existing.notes || '';
      els.saveEntryBtn.textContent = 'Update Daily Record';
      els.deleteEntryBtn.hidden = false;
    } else {
      els.entryStatus.value = 'open';
      els.entryIncome.value = '';
      els.entryTax.value = String(biz.dailyTax);
      els.entryExpenses.value = '0';
      els.entryNotes.value = '';
      els.saveEntryBtn.textContent = 'Save Daily Record';
      els.deleteEntryBtn.hidden = true;
    }

    updateCalcPreview();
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
        const net = calcNet(entry);
        monthDays += 1;
        monthIncome += entry.income;
        monthNet += net;
        btn.classList.add(net >= 0 ? 'is-profit' : 'is-loss');
        amt.classList.add(net >= 0 ? 'text-profit' : 'text-loss');
        amt.textContent = formatCompact(net, cur);
        btn.title = `${dateStr}: Income ${formatMoney(entry.income, cur)}, Tax ${formatMoney(entry.tax, cur)}, Net ${formatMoney(net, cur, true)}`;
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

    // Zero baseline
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

      // Amount label
      ctx.fillStyle = net >= 0 ? '#047857' : '#b91c1c';
      const labelY = net >= 0 ? Math.max(12, y - 5) : Math.min(height - 16, y + barH + 12);
      ctx.fillText(formatCompact(net, cur), cx, labelY);

      // Date label (MM-DD)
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
        if (query) {
          const hay = `${e.date} ${e.notes || ''} ${e.status}`.toLowerCase();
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
        '<tr><td colspan="8" class="empty-table">No matching daily entries. Mark today\'s business above to start.</td></tr>';
      return;
    }

    els.ledgerBody.innerHTML = '';
    for (const e of rows) {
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
      tdInc.textContent = formatMoney(e.income, cur);

      const tdTax = document.createElement('td');
      tdTax.className = 'num';
      tdTax.textContent = formatMoney(e.tax, cur);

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
        els.entryIncome.focus();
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
  els.dailyForm.addEventListener('submit', (ev) => {
    ev.preventDefault();
    const dateStr = els.entryDate.value;
    if (!dateStr) return;

    const biz = activeBusiness();
    const income = Math.max(0, Number(els.entryIncome.value) || 0);
    const tax = Math.max(0, Number(els.entryTax.value) || 0);
    const expenses = Math.max(0, Number(els.entryExpenses.value) || 0);
    const status = els.entryStatus.value === 'closed' ? 'closed' : 'open';
    const notes = els.entryNotes.value.trim();

    biz.entries[dateStr] = { date: dateStr, status, income, tax, expenses, notes };
    saveState();

    const [y, m] = dateStr.split('-').map(Number);
    calendarCursor = { year: y, month: m - 1 };
    loadDateIntoForm(dateStr);
    renderAll();
  });

  [els.entryIncome, els.entryTax, els.entryExpenses].forEach((input) => {
    input.addEventListener('input', updateCalcPreview);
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
    const lines = [['Date', 'Status', 'Income', 'DailyTax', 'Expenses', 'NetProfit', 'Notes'].map(csvCell).join(',')];

    for (const e of rows) {
      lines.push(
        [e.date, e.status, e.income, e.tax, e.expenses || 0, calcNet(e), e.notes || ''].map(csvCell).join(',')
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
      state = parsed;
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
    const sampleIncomes = [18500, 21200, 4200, 24800, 19600, 27400, 22900];
    const base = new Date();
    for (let i = 6; i >= 0; i--) {
      const real = new Date(base);
      real.setDate(base.getDate() - i);
      const iso = `${real.getFullYear()}-${String(real.getMonth() + 1).padStart(2, '0')}-${String(real.getDate()).padStart(2, '0')}`;
      if (!biz.entries[iso]) {
        const inc = sampleIncomes[6 - i];
        biz.entries[iso] = {
          date: iso,
          status: 'open',
          income: inc,
          tax: biz.dailyTax,
          expenses: 0,
          notes: inc < biz.dailyTax ? 'Slow day (sample)' : 'Normal trading day (sample)',
        };
      }
    }
    saveState();
    loadDateIntoForm(selectedDate);
    renderAll();
  });

  window.addEventListener('resize', renderChart);

  // Initialize
  loadDateIntoForm(selectedDate);
  renderAll();
})();
