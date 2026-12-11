// Insights visualization controller (me.abnt.it/ai inspired, dataviz validated).
// Uses textContent / DOM construction exclusively (zero innerHTML with data).
(function () {
  var root = document.querySelector('[data-insights]');
  if (!root) return;

  var jsonEl = root.querySelector('[data-insights-json]');
  if (!jsonEl) return;

  var data;
  try {
    data = JSON.parse(jsonEl.textContent);
  } catch (err) {
    return;
  }

  var zh = (root.dataset.lang || '').indexOf('zh') === 0;
  var tip = root.querySelector('[data-viz-tip]');
  var tipVal = root.querySelector('[data-viz-tip-val]');
  var tipLbl = root.querySelector('[data-viz-tip-lbl]');

  var DAY = 864e5;
  var pad = function (n) { return (n < 10 ? '0' : '') + n; };
  var parseDate = function (iso) {
    var p = String(iso || '2026-12-11').split('-');
    return Date.UTC(+p[0], (+p[1] || 1) - 1, +p[2] || 1);
  };
  var fmtDate = function (ms) {
    var d = new Date(ms);
    return d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate());
  };
  var fmtTokens = function (m) {
    if (m >= 1000) return (m / 1000).toFixed(2).replace(/\.?0+$/, '') + 'B';
    if (m >= 1) return (Math.round(m * 10) / 10) + 'M';
    if (m > 0) return Math.round(m * 1000) + 'K';
    return '0';
  };
  var fmtInt = function (n) {
    return Math.round(n).toLocaleString(zh ? 'zh-CN' : 'en-US');
  };

  var showTip = function (el, valText, lblText, ev) {
    if (!tip) return;
    tipVal.textContent = valText;
    tipLbl.textContent = lblText;
    tip.hidden = false;
    var r = el.getBoundingClientRect();
    var x = ev && typeof ev.clientX === 'number' ? ev.clientX + 12 : r.left + r.width / 2;
    var y = ev && typeof ev.clientY === 'number' ? ev.clientY - 46 : r.top - 52;
    var maxX = window.innerWidth - tip.offsetWidth - 10;
    tip.style.left = Math.max(10, Math.min(x, maxX)) + 'px';
    tip.style.top = Math.max(10, y) + 'px';
  };
  var hideTip = function () {
    if (tip) tip.hidden = true;
  };

  var bindHover = function (el, valText, lblText) {
    el.addEventListener('pointerenter', function (e) { showTip(el, valText, lblText, e); });
    el.addEventListener('pointermove', function (e) { showTip(el, valText, lblText, e); });
    el.addEventListener('pointerleave', hideTip);
    el.addEventListener('focus', function () { showTip(el, valText, lblText); });
    el.addEventListener('blur', hideTip);
  };

  var endMs = parseDate(data.endDate);
  var allDaily = Array.isArray(data.dailyM) ? data.dailyM : [];
  var fullSum = allDaily.reduce(function (a, b) { return a + (+b || 0); }, 0) || 1;
  var currentRange = 90;

  var setKpi = function (key, text) {
    var el = root.querySelector('[data-kpi="' + key + '"]');
    if (el) el.textContent = text;
  };

  var clearEl = function (el) {
    while (el && el.firstChild) el.removeChild(el.firstChild);
  };

  var renderRange = function (days) {
    currentRange = days;
    var slice = allDaily.slice(-days);
    var sliceLen = slice.length || 1;
    var sliceSum = slice.reduce(function (a, b) { return a + (+b || 0); }, 0);
    var ratio = sliceSum / fullSum;
    var active = slice.filter(function (v) { return (+v || 0) > 0; }).length;
    var maxDay = slice.reduce(function (m, v) { return Math.max(m, +v || 0); }, 0) || 1;

    var startMs = endMs - (sliceLen - 1) * DAY;
    var datesEl = root.querySelector('[data-viz-dates]');
    if (datesEl) datesEl.textContent = fmtDate(startMs) + ' — ' + fmtDate(endMs);

    // Update KPI stat tiles synchronously (all derived from sliceSum for exact consistency)
    var scaledTokens = sliceSum;
    var scaledCost = ratio > 0 ? Math.max(1, Math.round(data.estCostUsd * ratio)) : 0;
    var scaledMsgs = ratio > 0 ? Math.max(1, Math.round(data.messages * ratio)) : 0;

    setKpi('tokens', fmtTokens(scaledTokens));
    setKpi('tokensSub', zh ? '近 ' + sliceLen + ' 天合计' : 'Last ' + sliceLen + ' days');
    setKpi('cost', '$' + fmtInt(scaledCost));
    setKpi('messages', fmtInt(scaledMsgs));
    setKpi('active', String(active));
    setKpi('days', String(sliceLen));

    if (data.models && data.models[0]) {
      setKpi('topModel', data.models[0].name);
      setKpi('topModelSub', (zh ? '占比 ' : 'Share ') + data.models[0].pct + '%');
    }
    if (data.tools && data.tools[0]) {
      setKpi('topTool', data.tools[0].name);
      setKpi('topToolSub', (zh ? '占比 ' : 'Share ') + data.tools[0].pct + '%');
    }

    // 1. Sequential Heatmap
    var heatEl = root.querySelector('[data-viz-heatmap]');
    var heatTable = root.querySelector('[data-viz-heat-table]');
    var heatSum = root.querySelector('[data-viz-heat-summary]');
    clearEl(heatEl);
    clearEl(heatTable);

    var cols = Math.ceil(sliceLen / 7);
    for (var c = 0; c < cols; c++) {
      var col = document.createElement('div');
      col.className = 'viz-heat-col';
      for (var r = 0; r < 7; r++) {
        var idx = c * 7 + r;
        if (idx >= sliceLen) break;
        var val = +slice[idx] || 0;
        var dayIso = fmtDate(startMs + idx * DAY);
        var lvl = val <= 0 ? 0 : Math.min(4, Math.ceil((val / maxDay) * 4));

        var cell = document.createElement('button');
        cell.type = 'button';
        cell.className = 'viz-heat-cell';
        cell.dataset.lvl = String(lvl);
        var tokLabel = fmtTokens(val) + ' tokens';
        cell.setAttribute('aria-label', dayIso + ': ' + tokLabel);
        bindHover(cell, tokLabel, dayIso);
        col.appendChild(cell);
      }
      heatEl.appendChild(col);
    }
    if (heatSum) {
      heatSum.textContent = zh
        ? '日均 ' + fmtTokens(sliceSum / sliceLen) + ' · 峰值 ' + fmtTokens(maxDay)
        : 'Avg ' + fmtTokens(sliceSum / sliceLen) + '/day · Peak ' + fmtTokens(maxDay);
    }

    // Heatmap table twin (most recent 14 entries shown concisely, or all for 7d)
    var recentRows = slice.slice(-Math.min(sliceLen, 14));
    var recentOffset = sliceLen - recentRows.length;
    for (var ri = recentRows.length - 1; ri >= 0; ri--) {
      var tr = document.createElement('tr');
      var tdDate = document.createElement('td');
      tdDate.textContent = fmtDate(startMs + (recentOffset + ri) * DAY);
      var tdTok = document.createElement('td');
      tdTok.className = 'num';
      tdTok.textContent = fmtTokens(+recentRows[ri] || 0);
      tr.appendChild(tdDate);
      tr.appendChild(tdTok);
      heatTable.appendChild(tr);
    }

    // 2. Model segmented share bar + legend + ranked bars + table twin
    var segEl = root.querySelector('[data-viz-segbar]');
    var legEl = root.querySelector('[data-viz-legend]');
    var modList = root.querySelector('[data-viz-models]');
    var modTable = root.querySelector('[data-viz-models-table]');
    clearEl(segEl);
    clearEl(legEl);
    clearEl(modList);
    clearEl(modTable);

    var models = Array.isArray(data.models) ? data.models : [];
    var maxModPct = models.reduce(function (m, x) { return Math.max(m, +x.pct || 0); }, 0) || 1;

    models.forEach(function (m, i) {
      var slot = String(Math.min(i + 1, 5));
      var mTok = (m.tokens_m || 0) * ratio;
      var tokStr = fmtTokens(mTok);
      var pctStr = m.pct + '%';

      // Tall segmented share bar part
      var part = document.createElement('div');
      part.className = 'viz-seg-part';
      part.dataset.slot = slot;
      part.tabIndex = 0;
      part.style.flexGrow = String(m.pct);
      part.style.flexBasis = '0';
      part.setAttribute('aria-label', m.name + ': ' + tokStr + ' (' + pctStr + ')');
      if (m.pct >= 12) {
        part.textContent = pctStr;
      }
      bindHover(part, tokStr + ' · ' + pctStr, m.name + ' (' + (m.provider || '') + ')');
      segEl.appendChild(part);

      // Legend item
      var liLeg = document.createElement('li');
      var sw = document.createElement('span');
      sw.className = 'viz-swatch';
      sw.dataset.slot = slot;
      var lTxt = document.createElement('span');
      lTxt.textContent = m.name + (m.pct < 12 ? ' (' + pctStr + ')' : '');
      liLeg.appendChild(sw);
      liLeg.appendChild(lTxt);
      legEl.appendChild(liLeg);

      // Ranked bar row
      var row = document.createElement('li');
      row.className = 'viz-bar-row';
      row.tabIndex = 0;

      var nameWrap = document.createElement('span');
      nameWrap.className = 'viz-bar-name';
      var dot = document.createElement('span');
      dot.className = 'viz-swatch';
      dot.dataset.slot = slot;
      var lbl = document.createElement('span');
      lbl.className = 'viz-bar-label';
      lbl.textContent = m.name;
      nameWrap.appendChild(dot);
      nameWrap.appendChild(lbl);

      var track = document.createElement('span');
      track.className = 'viz-bar-track';
      var fill = document.createElement('span');
      fill.className = 'viz-bar-fill';
      fill.dataset.slot = slot;
      fill.style.width = ((m.pct / maxModPct) * 100).toFixed(1) + '%';
      track.appendChild(fill);

      var valWrap = document.createElement('span');
      valWrap.className = 'viz-bar-val';
      var vTok = document.createElement('span');
      vTok.textContent = tokStr;
      var vPct = document.createElement('span');
      vPct.className = 'viz-bar-pct';
      vPct.textContent = pctStr;
      valWrap.appendChild(vTok);
      valWrap.appendChild(vPct);

      row.appendChild(nameWrap);
      row.appendChild(track);
      row.appendChild(valWrap);
      bindHover(row, tokStr + ' (' + pctStr + ')', m.name);
      modList.appendChild(row);

      // Table twin row
      var trM = document.createElement('tr');
      [m.name, m.provider || '', tokStr, pctStr].forEach(function (cellTxt, ci) {
        var td = document.createElement('td');
        if (ci >= 2) td.className = 'num';
        td.textContent = cellTxt;
        trM.appendChild(td);
      });
      modTable.appendChild(trM);
    });

    // 3. Tools ranked horizontal bars (single series -> slot 1 hue consistently)
    var toolList = root.querySelector('[data-viz-tools]');
    var toolTable = root.querySelector('[data-viz-tools-table]');
    clearEl(toolList);
    clearEl(toolTable);

    var tools = Array.isArray(data.tools) ? data.tools : [];
    var maxToolPct = tools.reduce(function (m, x) { return Math.max(m, +x.pct || 0); }, 0) || 1;

    tools.forEach(function (tl) {
      var tTok = (tl.tokens_m || 0) * ratio;
      var tokStr = fmtTokens(tTok);
      var pctStr = tl.pct + '%';

      var row = document.createElement('li');
      row.className = 'viz-bar-row';
      row.tabIndex = 0;

      var nameWrap = document.createElement('span');
      nameWrap.className = 'viz-bar-name';
      var lbl = document.createElement('span');
      lbl.className = 'viz-bar-label';
      lbl.textContent = tl.name;
      nameWrap.appendChild(lbl);

      var track = document.createElement('span');
      track.className = 'viz-bar-track';
      var fill = document.createElement('span');
      fill.className = 'viz-bar-fill';
      fill.dataset.slot = '1';
      fill.style.width = ((tl.pct / maxToolPct) * 100).toFixed(1) + '%';
      track.appendChild(fill);

      var valWrap = document.createElement('span');
      valWrap.className = 'viz-bar-val';
      var vTok = document.createElement('span');
      vTok.textContent = tokStr;
      var vPct = document.createElement('span');
      vPct.className = 'viz-bar-pct';
      vPct.textContent = pctStr;
      valWrap.appendChild(vTok);
      valWrap.appendChild(vPct);

      row.appendChild(nameWrap);
      row.appendChild(track);
      row.appendChild(valWrap);
      bindHover(row, tokStr + ' (' + pctStr + ')', tl.name + ' · ' + (tl.category || ''));
      toolList.appendChild(row);

      var trT = document.createElement('tr');
      [tl.name, tl.category || '', tokStr, pctStr].forEach(function (cellTxt, ci) {
        var td = document.createElement('td');
        if (ci >= 2) td.className = 'num';
        td.textContent = cellTxt;
        trT.appendChild(td);
      });
      toolTable.appendChild(trT);
    });
  };

  // Range filter buttons
  var rangeBtns = root.querySelectorAll('[data-viz-range]');
  rangeBtns.forEach(function (btn) {
    btn.addEventListener('click', function () {
      var days = parseInt(btn.dataset.vizRange, 10) || 90;
      if (days === currentRange) return;
      rangeBtns.forEach(function (b) { b.setAttribute('aria-pressed', String(b === btn)); });
      renderRange(days);
    });
  });

  // Chart / Table accessible mode toggle
  var modeBtns = root.querySelectorAll('[data-viz-mode]');
  modeBtns.forEach(function (btn) {
    btn.addEventListener('click', function () {
      var mode = btn.dataset.vizMode === 'table' ? 'table' : 'chart';
      root.dataset.vizView = mode;
      modeBtns.forEach(function (b) { b.setAttribute('aria-pressed', String(b === btn)); });
      hideTip();
    });
  });

  renderRange(90);
})();
