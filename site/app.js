/*
  Dade County IDA money dashboard.

  Reads the two CSV files named in config.json and renders everything from them.
  To update the page, rebuild those files. No code changes are needed.
*/

(function () {
  "use strict";

  const ACCOUNTS = [
    { key: "General", color: "--series-1", swatch: "s-general" },
    { key: "Construction", color: "--series-2", swatch: "s-construction" },
    { key: "Grant", color: "--series-3", swatch: "s-grant" },
  ];
  const TRANSFER = "Moved between IDA accounts";
  const BORROWED = "Borrowed on the line of credit";
  const REPAID = "Paid back on the line of credit";
  const PAGE_SIZE = 50;
  const FLOW_ROWS = 8;

  const state = {
    period: "", account: "", search: "", group: "category",
    pick: null, expanded: new Set(), limit: PAGE_SIZE, showCashTable: false, flowAll: { in: false, out: false },
  };
  let DB = null;

  // ---------- Loading ----------

  async function load() {
    const cfg = await (await fetch("config.json", { cache: "no-cache" })).json();
    const get = async (p) => parseCSV(await (await fetch(p, { cache: "no-cache" })).text());
    const [ledger, months] = await Promise.all([get(cfg.data.ledger), get(cfg.data.months)]);
    ledger.forEach((r, i) => { r.amount = +r.amount; r.order = i; r.fy = fiscalYear(r.month); });
    months.forEach((r) => { ["opening", "money_in", "money_out", "closing", "printed_closing"].forEach((k) => { r[k] = +r[k]; }); r.fy = fiscalYear(r.month); });
    const monthList = [...new Set(months.map((m) => m.month))].sort();
    DB = { cfg, ledger, months, monthList };
  }

  function parseCSV(text) {
    text = text.replace(/^﻿/, "");
    const rows = [];
    let row = [], field = "", quoted = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (quoted) {
        if (c === '"' && text[i + 1] === '"') { field += '"'; i++; }
        else if (c === '"') quoted = false;
        else field += c;
      } else if (c === '"') quoted = true;
      else if (c === ",") { row.push(field); field = ""; }
      else if (c === "\n") { row.push(field); rows.push(row); row = []; field = ""; }
      else if (c !== "\r") field += c;
    }
    if (field !== "" || row.length) { row.push(field); rows.push(row); }
    const [head, ...body] = rows;
    const keys = head.map((h) => h.trim().toLowerCase());
    return body
      .filter((r) => r.some((v) => v.trim() !== ""))
      .map((r) => Object.fromEntries(keys.map((k, j) => [k, (r[j] ?? "").trim()])));
  }

  // ---------- Formatting ----------

  const dollars = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });
  const cents = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 2 });
  const fiscalYear = (m) => { const [y, mo] = m.split("-").map(Number); return mo >= 7 ? y + 1 : y; };
  const monthName = (m, style = "long") => new Date(m + "-15T12:00:00").toLocaleDateString("en-US", { month: style, year: "numeric" });
  const shortMonth = (m) => new Date(m + "-15T12:00:00").toLocaleDateString("en-US", { month: "short" });

  function compact(n) {
    const a = Math.abs(n);
    if (a >= 1e6) return "$" + (n / 1e6).toFixed(2) + "M";
    if (a >= 1e4) return "$" + Math.round(n / 1e3) + "K";
    if (a >= 1e3) return "$" + (n / 1e3).toFixed(1) + "K";
    return dollars.format(n);
  }

  function el(tag, attrs, ...children) {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false) continue;
      if (k === "class") node.className = v;
      else if (k === "style") node.style.cssText = v;
      else if (k.startsWith("on")) node.addEventListener(k.slice(2), v);
      else node.setAttribute(k, v === true ? "" : v);
    }
    for (const c of children.flat(Infinity)) {
      if (c == null || c === false) continue;
      node.append(c instanceof Node ? c : document.createTextNode(String(c)));
    }
    return node;
  }

  function svg(tag, attrs, ...children) {
    const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (k.startsWith("on")) node.addEventListener(k.slice(2), v);
      else node.setAttribute(k, v);
    }
    children.flat(Infinity).forEach((c) => c != null && node.append(c instanceof Node ? c : document.createTextNode(String(c))));
    return node;
  }

  const link = (href, text) => el("a", { href, target: "_blank", rel: "noopener" }, text);
  const css = (name) => getComputedStyle(document.querySelector(".viz-root")).getPropertyValue(name).trim();

  // ---------- Selection ----------

  const inPeriod = (m) => !state.period || fiscalYear(m) === +state.period;
  const inAccount = (a) => !state.account || a === state.account;

  function scoped() {
    return DB.ledger.filter((r) => inPeriod(r.month) && inAccount(r.account));
  }

  function shownLines() {
    const q = state.search.trim().toLowerCase();
    const p = state.pick;
    return scoped().filter((r) => {
      if (q && !`${r.who} ${r.payee_printed} ${r.memo} ${r.category}`.toLowerCase().includes(q)) return false;
      if (!p) return true;
      if (p.kind === "month") return r.month === p.value;
      return r.direction === p.direction && r[p.kind] === p.value;
    }).sort((a, b) => b.month.localeCompare(a.month) || a.account.localeCompare(b.account) || a.order - b.order);
  }

  function periodMonths() {
    return DB.monthList.filter(inPeriod);
  }

  // ---------- Header, filters, tiles ----------

  function setup() {
    const { cfg, monthList } = DB;
    document.getElementById("title").textContent = cfg.title;
    document.title = `${cfg.title}, ${cfg.jurisdiction}`;
    document.getElementById("jurisdiction").textContent = cfg.jurisdiction;
    const notice = document.getElementById("notice");
    notice.textContent = cfg.notice || "";
    notice.hidden = !cfg.notice;
    document.getElementById("lede").textContent =
      `Every dollar in and out of the Dade County Industrial Development Authority's bank accounts, month by month, ` +
      `from the financial sheets it posts on the county website. ${monthName(monthList[0])} through ${monthName(monthList[monthList.length - 1])}.`;

    const fys = [...new Set(monthList.map(fiscalYear))].sort((a, b) => b - a);
    const label = (fy) => {
      const ms = monthList.filter((m) => fiscalYear(m) === fy);
      const first = monthName(ms[0], "short"), last = monthName(ms[ms.length - 1], "short");
      return ms.length === 1 ? first : `${first} to ${last}`;
    };
    document.getElementById("f-period").replaceChildren(
      el("option", { value: "" }, "All months"),
      ...fys.map((fy) => el("option", { value: fy }, `Budget year ${fy - 1}-${String(fy).slice(2)} (${label(fy)})`)));
    const accounts = ACCOUNTS.filter((a) => DB.months.some((m) => m.account === a.key));
    document.getElementById("f-account").replaceChildren(
      el("option", { value: "" }, "All accounts"), ...accounts.map((a) => el("option", { value: a.key }, a.key)));

    const p = new URLSearchParams(location.search);
    state.period = fys.includes(+p.get("period")) ? p.get("period") : "";
    state.account = accounts.some((a) => a.key === p.get("account")) ? p.get("account") : "";
    state.search = p.get("q") || "";
    const line = p.get("line") && DB.ledger.find((r) => r.line_id === p.get("line"));
    if (line) { state.expanded.add(line.line_id); state.pick = { kind: "month", value: line.month }; state.period = ""; }
    document.getElementById("f-period").value = state.period;
    document.getElementById("f-account").value = state.account;
    document.getElementById("f-search").value = state.search;

    document.getElementById("f-period").addEventListener("change", (e) => { state.period = e.target.value; state.pick = null; reset(); render(); });
    document.getElementById("f-account").addEventListener("change", (e) => { state.account = e.target.value; reset(); render(); });
    let timer;
    document.getElementById("f-search").addEventListener("input", (e) => {
      clearTimeout(timer);
      timer = setTimeout(() => { state.search = e.target.value; reset(); renderLines(); syncURL(); }, 150);
    });
    document.getElementById("filters").addEventListener("submit", (e) => e.preventDefault());
    document.querySelectorAll("[data-group]").forEach((b) => b.addEventListener("click", () => {
      state.group = b.dataset.group;
      state.flowAll = { in: false, out: false };
      renderFlows();
    }));
    document.getElementById("cash-toggle").addEventListener("click", () => { state.showCashTable = !state.showCashTable; renderCash(); });
    document.getElementById("clear-pick").addEventListener("click", () => { state.pick = null; reset(); render(); });
    let resizeTimer, lastWidth = window.innerWidth;
    window.addEventListener("resize", () => {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => { if (window.innerWidth !== lastWidth) { lastWidth = window.innerWidth; renderCash(); } }, 150);
    });

    renderFooter();
  }

  function reset() {
    state.limit = PAGE_SIZE;
    state.expanded.clear();
  }

  function sums(rows) {
    const t = { in: 0, out: 0, transfers: 0, borrowed: 0, repaid: 0 };
    rows.forEach((r) => {
      if (r.category === TRANSFER) t.transfers += r.direction === "in" ? r.amount : 0;
      else if (r.category === BORROWED) t.borrowed += r.amount;
      else if (r.category === REPAID) t.repaid += r.amount;
      else t[r.direction] += r.amount;
    });
    return t;
  }

  function renderTiles() {
    const months = periodMonths();
    const last = months[months.length - 1];
    const cash = DB.months.filter((m) => m.month === last && inAccount(m.account)).reduce((a, m) => a + m.closing, 0);
    const t = sums(scoped());
    // The balance owed counts every draw and repayment up to the end of the period, whatever the account filter.
    const owedRows = DB.ledger.filter((r) => r.month <= last);
    const owed = owedRows.filter((r) => r.category === BORROWED).reduce((a, r) => a + r.amount, 0)
      - owedRows.filter((r) => r.category === REPAID).reduce((a, r) => a + r.amount, 0);
    const repaidEver = owedRows.some((r) => r.category === REPAID);
    const tile = (label, value, sub) => el("div", { class: "tile" },
      el("div", { class: "label" }, label), el("div", { class: "value" }, value), el("div", { class: "sub" }, sub));
    const acct = state.account ? `${state.account} account` : "all accounts";
    const span = months.length > 1 ? `${monthName(months[0], "short")} to ${monthName(last, "short")}` : monthName(last);
    document.getElementById("tiles").replaceChildren(
      tile("Cash in the bank", dollars.format(cash), `End of ${monthName(last)}, ${acct}`),
      tile("Money in", dollars.format(t.in), t.borrowed ? `Plus ${dollars.format(t.borrowed)} borrowed` : span),
      tile("Money out", dollars.format(t.out), t.repaid ? `Plus ${dollars.format(t.repaid)} paid back on the line of credit` : span),
      tile("Owed on the line of credit", dollars.format(owed),
        owed > 0 && !repaidEver ? `Drawn by ${monthName(last)}, none paid back in these sheets` : `As of ${monthName(last)}`));
  }

  // ---------- Cash chart ----------

  function cashData() {
    return DB.monthList.map((month) => {
      const row = { month };
      ACCOUNTS.forEach((a) => {
        const m = DB.months.find((x) => x.month === month && x.account === a.key);
        row[a.key] = m && inAccount(a.key) ? m.closing : 0;
        row[a.key + "_note"] = m ? m.note : "";
      });
      row.total = ACCOUNTS.reduce((s, a) => s + row[a.key], 0);
      const lines = DB.ledger.filter((r) => r.month === month && inAccount(r.account));
      Object.assign(row, sums(lines));
      return row;
    });
  }

  function niceScale(v) {
    const raw = v / 4;
    const p = Math.pow(10, Math.floor(Math.log10(raw)));
    const step = [1, 2, 2.5, 5, 10].map((m) => m * p).find((x) => x >= raw);
    const n = Math.ceil(v / step);
    return { max: step * n, ticks: Array.from({ length: n + 1 }, (_, i) => i * step) };
  }

  function renderCash() {
    const data = cashData();
    const wrap = document.getElementById("cash-chart");
    const table = document.getElementById("cash-table");
    const accounts = ACCOUNTS.filter((a) => data.some((d) => d[a.key] > 0));
    wrap.hidden = state.showCashTable;
    table.hidden = !state.showCashTable;
    const toggle = document.getElementById("cash-toggle");
    toggle.textContent = state.showCashTable ? "Show as chart" : "Show as table";
    toggle.setAttribute("aria-pressed", String(state.showCashTable));

    table.replaceChildren(
      el("thead", {}, el("tr", {}, el("th", {}, "Month"), accounts.map((a) => el("th", { class: "num" }, a.key)),
        el("th", { class: "num" }, "Total"), el("th", { class: "num" }, "Money in"), el("th", { class: "num" }, "Money out"))),
      el("tbody", {}, [...data].reverse().map((d) => el("tr", {},
        el("td", {}, monthName(d.month, "short")),
        accounts.map((a) => el("td", { class: "num" }, cents.format(d[a.key]))),
        el("td", { class: "num" }, cents.format(d.total)),
        el("td", { class: "num" }, cents.format(d.in + d.borrowed)),
        el("td", { class: "num" }, cents.format(d.out + d.repaid))))));

    const W = Math.max(300, wrap.clientWidth || 1040), H = 280, padL = 56, padR = 8, padT = 16, padB = 30;
    const { max, ticks } = niceScale(Math.max(...data.map((d) => d.total), 1));
    const plotW = W - padL - padR, plotH = H - padT - padB;
    const band = plotW / data.length;
    const colW = Math.max(4, Math.min(24, band - 3));
    const y = (v) => padT + plotH - (v / max) * plotH;
    const g = svg("svg", { viewBox: `0 0 ${W} ${H}`, width: W, height: H, role: "img", "aria-label": "Cash in the bank at the end of each month, by account. A table version is available." });
    ticks.forEach((t) => {
      g.append(svg("line", { class: t === 0 ? "baseline" : "gridline", x1: padL, x2: W - padR, y1: y(t), y2: y(t) }));
      g.append(svg("text", { class: "tick", x: padL - 8, y: y(t) + 4, "text-anchor": "end" }, compact(t)));
    });

    const picked = state.pick && state.pick.kind === "month" ? state.pick.value : null;
    data.forEach((d, i) => {
      const cx = padL + band * i + band / 2, x = cx - colW / 2;
      const group = svg("g", { class: `col${inPeriod(d.month) ? "" : " dim"}${picked === d.month ? " picked" : ""}` });
      let base = 0;
      const segs = accounts.filter((a) => d[a.key] > 0);
      segs.forEach((a, j) => {
        const top = y(base + d[a.key]), bottom = y(base);
        const h = Math.max(0, bottom - top - (j > 0 ? 2 : 0));
        const isTop = j === segs.length - 1, r = isTop ? Math.min(3, h, colW / 2) : 0;
        const path = isTop
          ? `M${x},${top + h} V${top + r} Q${x},${top} ${x + r},${top} H${x + colW - r} Q${x + colW},${top} ${x + colW},${top + r} V${top + h} Z`
          : `M${x},${top} H${x + colW} V${top + h} H${x} Z`;
        group.append(svg("path", { d: path, fill: css(a.color) }));
        base += d[a.key];
      });
      const rows = segs.map((a) => ({ name: a.key, value: d[a.key], cls: a.swatch }));
      rows.push({ name: "came in", value: d.in + d.borrowed }, { name: "went out", value: d.out + d.repaid });
      const title = `${monthName(d.month)}: ${dollars.format(d.total)} in the bank`;
      const show = (e) => { group.classList.add("active"); showTip(e, title, rows); };
      const hide = () => { group.classList.remove("active"); hideTip(); };
      g.append(svg("rect", {
        class: "col-hit", x: padL + band * i, y: padT, width: band, height: plotH, tabindex: "0", role: "button",
        "aria-label": `${title}. Select to see this month's lines.`,
        onpointermove: show, onpointerleave: hide, onfocus: show, onblur: hide,
        onclick: () => { state.pick = picked === d.month ? null : { kind: "month", value: d.month }; reset(); render(); scrollToLines(); },
        onkeydown: (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); e.target.dispatchEvent(new Event("click")); } },
      }), group);
      const mo = +d.month.slice(5);
      if (band >= 30 || mo === 1 || mo === 7) {
        const lbl = band >= 30 ? shortMonth(d.month) : `${shortMonth(d.month)} ’${d.month.slice(2, 4)}`;
        g.append(svg("text", { class: `tick${picked === d.month ? " selected-year" : ""}`, x: cx, y: H - 8, "text-anchor": "middle" }, lbl));
      }
      if (band >= 30 && mo === 1) g.append(svg("text", { class: "tick year-mark", x: cx, y: H + 8, "text-anchor": "middle" }, d.month.slice(0, 4)));
    });
    const legend = accounts.length > 1
      ? el("ul", { class: "legend", style: "margin-bottom:8px" }, accounts.map((a) => el("li", {}, el("span", { class: `swatch ${a.swatch}` }), `${a.key} account`)))
      : null;
    // Wide charts mark each January with its year under the month.
    if (band >= 30) {
      g.setAttribute("height", H + 14);
      g.setAttribute("viewBox", `0 0 ${W} ${H + 14}`);
    }
    wrap.replaceChildren(...[legend, g].filter(Boolean));
  }

  // ---------- Flows ----------

  function renderFlows() {
    document.querySelectorAll("[data-group]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.group === state.group)));
    const rows = scoped();
    const t = sums(rows);
    const key = state.group;
    const hint = ["Select a row to see its lines."];
    if (t.transfers) hint.unshift(`${dollars.format(t.transfers)} moved between the IDA's own accounts is left out of both sides.`);
    document.getElementById("flows-hint").textContent = hint.join(" ");

    ["in", "out"].forEach((dir) => {
      const totals = new Map();
      rows.filter((r) => r.direction === dir && r.category !== TRANSFER)
        .forEach((r) => totals.set(r[key] || "(not printed)", (totals.get(r[key] || "(not printed)") || 0) + r.amount));
      const list = [...totals].filter((x) => x[1] >= 0.5).sort((a, b) => b[1] - a[1]);
      const max = list.length ? list[0][1] : 1;
      const all = state.flowAll[dir] || list.length <= FLOW_ROWS + 1;
      const shown = all ? list : list.slice(0, FLOW_ROWS);
      const sum = list.reduce((a, x) => a + x[1], 0);
      const table = document.getElementById(`flow-${dir}`);
      const pickOf = (name) => ({ kind: key, value: name, direction: dir });
      const active = (name) => state.pick && state.pick.kind === key && state.pick.direction === dir && state.pick.value === name;
      table.replaceChildren(
        el("tbody", {}, shown.map(([name, value]) => el("tr", { class: `flow-row${active(name) ? " picked" : ""}` },
          el("td", { class: "f-name" }, el("button", {
            type: "button", class: "expand", "aria-pressed": String(active(name)),
            onclick: () => { state.pick = active(name) ? null : pickOf(name); reset(); render(); if (state.pick) scrollToLines(); },
          }, name), el("div", { class: "flow-bar" }, el("span", { class: dir === "in" ? "s-in" : "s-out", style: `width:${Math.max(0.6, (value / max) * 100)}%` }))),
          el("td", { class: "num f-amt" }, dollars.format(value))))),
        el("tfoot", {}, el("tr", {},
          el("td", {}, all || list.length <= FLOW_ROWS ? el("strong", {}, "Total")
            : el("button", { type: "button", class: "link", onclick: () => { state.flowAll[dir] = true; renderFlows(); } }, `Show all ${list.length}`)),
          el("td", { class: "num" }, el("strong", {}, dollars.format(sum))))));
      if (!list.length) table.replaceChildren(el("tbody", {}, el("tr", {}, el("td", { class: "muted" }, "Nothing in this period."))));
    });
  }

  // ---------- Lines ----------

  function scrollToLines() {
    document.getElementById("h-lines").scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function renderLines() {
    const lines = shownLines();
    const p = state.pick;
    const hint = document.getElementById("lines-hint");
    const clear = document.getElementById("clear-pick");
    if (p) {
      const what = p.kind === "month" ? monthName(p.value)
        : `${p.direction === "in" ? "Money in" : "Money out"}: ${p.value}`;
      hint.textContent = `Showing ${what}. Select a line to see its note and source.`;
      clear.hidden = false;
    } else {
      hint.textContent = "Select a line to see its note and source.";
      clear.hidden = true;
    }

    const table = document.getElementById("lines");
    const head = el("thead", {}, el("tr", {},
      el("th", {}, "Month"), el("th", {}, "Who"), el("th", {}, "What"), el("th", {}, "Purpose"),
      el("th", { class: "num" }, "In"), el("th", { class: "num" }, "Out")));
    const body = el("tbody", {});
    lines.slice(0, state.limit).forEach((r) => {
      const open = state.expanded.has(r.line_id);
      const toggle = () => {
        if (open) state.expanded.delete(r.line_id); else state.expanded.add(r.line_id);
        syncURL();
        renderLines();
        const b = document.querySelector(`button[data-line="${r.line_id}"]`);
        if (b) b.focus({ preventScroll: true });
      };
      body.append(el("tr", { class: "row", "aria-expanded": String(open), onclick: (e) => { if (!e.target.closest("a, button")) toggle(); } },
        el("td", { class: "l-month" }, monthName(r.month, "short"), state.account ? null : el("div", { class: "muted small" }, r.account)),
        el("td", { class: "l-who" }, el("button", { type: "button", class: "expand", "data-line": r.line_id, "aria-expanded": String(open), onclick: toggle },
          el("span", { class: "chevron", "aria-hidden": "true" }, "›"), " ", r.who || "(not printed)"), r.note ? el("span", { class: "note-dot", title: "Has a note" }, "•") : null),
        el("td", { class: "l-what" }, r.memo),
        el("td", { class: "l-cat muted small" }, r.category),
        el("td", { class: "num l-in" }, r.direction === "in" ? cents.format(r.amount) : ""),
        el("td", { class: "num l-out" }, r.direction === "out" ? cents.format(r.amount) : "")));
      if (open) body.append(lineRecord(r));
    });
    table.replaceChildren(head, body);
    document.getElementById("lines-empty").hidden = lines.length > 0;
    const more = document.getElementById("more-lines");
    if (more) more.remove();
    if (lines.length > state.limit) {
      table.after(el("button", { type: "button", class: "more", id: "more-lines", onclick: () => { state.limit += PAGE_SIZE * 2; renderLines(); } },
        `Show more (${lines.length - state.limit} left)`));
    }
  }

  function lineRecord(r) {
    const month = DB.months.find((m) => m.month === r.month && m.account === r.account);
    const sources = (r.sources || "").split(";").filter(Boolean).map((x) => x.split("|"));
    const dl = el("dl", {},
      el("dt", {}, "Account"), el("dd", {}, `${r.account} account, ${monthName(r.month)}`),
      el("dt", {}, "Printed as"), el("dd", {}, [r.payee_printed || "(no name)", r.memo ? `, ${r.memo}` : ""].join("")),
      r.ref ? [el("dt", {}, "Check or type"), el("dd", {}, r.ref)] : null,
      el("dt", {}, "Amount"), el("dd", {}, `${cents.format(r.amount)} ${r.direction === "in" ? "in" : "out"}`),
      el("dt", {}, "Monthly sheet"), el("dd", {}, link(r.source_url, `County document ${month ? month.doc_id : ""}`.trim())),
      sources.length ? [el("dt", {}, "Minutes"), el("dd", {}, sources.map(([l, u], i) => [i ? ", " : "", link(u, l)]))] : null);
    return el("tr", { class: "record", id: `rec-${r.line_id}` }, el("td", { colspan: "6" },
      r.note ? el("p", { class: "line-note" }, r.note) : null, dl));
  }

  // ---------- Footer ----------

  function renderFooter() {
    const { cfg, months, monthList } = DB;
    const fixes = months.filter((m) => m.note);
    document.getElementById("about-checks").textContent =
      `Each account's lines add up to the money in and money out the sheet prints, and each month's closing balance ` +
      `is the next month's opening balance, for all ${monthList.length} months.` +
      (fixes.length ? ` ${fixes.map((m) => `In ${monthName(m.month)} the ${m.account} account sheet prints a closing balance of ${cents.format(m.printed_closing)}, but its lines work out to ${cents.format(m.closing)}, where the next month opens.`).join(" ")}` : "");

    const docs = new Map();
    months.forEach((m) => { if (!docs.has(m.month)) docs.set(m.month, m.source_url); });
    const minutes = new Map();
    DB.ledger.forEach((r) => (r.sources || "").split(";").filter(Boolean).forEach((x) => { const [l, u] = x.split("|"); minutes.set(u, l); }));
    document.getElementById("sources").replaceChildren(
      el("li", {}, el("details", {}, el("summary", {}, `Monthly financials, ${monthList.length} sheets`),
        el("ul", {}, [...docs].reverse().map(([m, u]) => el("li", {}, link(u, monthName(m))))))),
      ...[...minutes].map(([u, l]) => el("li", {}, link(u, l))),
      ...(cfg.sources || []).map((s) => el("li", {}, link(s.url, s.label))));
    document.getElementById("downloads").replaceChildren(
      el("li", {}, el("a", { href: cfg.data.ledger, download: "" }, "Every line (CSV)")),
      el("li", {}, el("a", { href: cfg.data.months, download: "" }, "Each account's monthly balances (CSV)")));

    const credit = document.getElementById("credit");
    if (cfg.credit && cfg.credit.text) {
      credit.replaceChildren(cfg.credit.text, ...(cfg.credit.url ? [" · ", link(cfg.credit.url, cfg.credit.link_text || cfg.credit.url)] : []));
      credit.hidden = false;
    }
  }

  // ---------- Tooltip, theme, URL ----------

  const tip = () => document.getElementById("tooltip");

  function showTip(e, title, rows) {
    const t = tip();
    t.replaceChildren(el("div", { class: "t-title" }, title),
      ...rows.map((r) => el("div", { class: "t-row" }, el("span", { class: `t-key ${r.cls || ""}` }),
        el("span", { class: "t-val" }, dollars.format(r.value)), el("span", { class: "t-name" }, r.name))));
    t.hidden = false;
    let x, y;
    if (e.clientX || e.clientY) { x = e.clientX; y = e.clientY; }
    else { const b = e.target.getBoundingClientRect(); x = b.left + b.width / 2; y = b.top; }
    const w = t.offsetWidth, h = t.offsetHeight;
    t.style.left = Math.min(window.innerWidth - w - 8, Math.max(8, x + 14)) + "px";
    t.style.top = (y - h - 12 < 8 ? y + 16 : y - h - 12) + "px";
  }

  function hideTip() { tip().hidden = true; }

  function setupTheme() {
    const root = document.documentElement;
    const media = matchMedia("(prefers-color-scheme: dark)");
    const buttons = document.querySelectorAll("[data-set-theme]");
    const current = () => root.getAttribute("data-theme") || (media.matches ? "dark" : "light");
    const sync = () => buttons.forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.setTheme === current())));
    const redraw = () => { if (DB) renderCash(); };
    buttons.forEach((b) => b.addEventListener("click", () => {
      root.setAttribute("data-theme", b.dataset.setTheme);
      try { localStorage.setItem("theme", b.dataset.setTheme); } catch (e) { /* private mode */ }
      sync();
      redraw();
    }));
    media.addEventListener("change", () => { sync(); redraw(); });
    sync();
  }

  function syncURL() {
    const p = new URLSearchParams();
    if (state.period) p.set("period", state.period);
    if (state.account) p.set("account", state.account);
    if (state.search) p.set("q", state.search);
    if (state.expanded.size === 1) p.set("line", [...state.expanded][0]);
    history.replaceState(null, "", p.toString() ? `?${p}` : location.pathname);
  }

  function render() {
    syncURL();
    renderTiles();
    renderCash();
    renderFlows();
    renderLines();
  }

  setupTheme();

  load()
    .then(() => {
      setup();
      render();
      const open = document.querySelector(".record");
      if (open) open.previousElementSibling.scrollIntoView({ block: "center" });
    })
    .catch((err) => {
      document.querySelector(".page").append(el("p", { class: "notice" }, "The data files could not be loaded. ", String(err)));
      console.error(err);
    });
})();
