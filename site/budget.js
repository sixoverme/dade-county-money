/*
  County budget page. Reads site/data/budget/, built by scripts/build_budget.py from the county audits.
*/

(function () {
  "use strict";

  const { csv, json, num, dollars, millions, el, svg, link, css, niceScale, showTip, hideTip, setupTheme, onWidthChange, frame, fail } = window.DM;
  const DATA = "data/budget/";
  const state = { year: null, open: new Set() };
  let DB = null;

  async function load() {
    const [cfg, depts, federal, notes, audits] = await Promise.all([
      json("config.json"), csv(DATA + "departments.csv"), csv(DATA + "federal.csv"), csv(DATA + "notes.csv"), csv("data/audits.csv"),
    ]);
    depts.forEach((r) => ["fiscal_year", "original", "final", "actual"].forEach((k) => { r[k] = num(r[k]); }));
    federal.forEach((r) => ["fiscal_year", "amount"].forEach((k) => { r[k] = num(r[k]); }));
    const years = [...new Set(depts.map((r) => r.fiscal_year))].sort((a, b) => a - b);
    const totals = years.map((y) => {
      const rows = depts.filter((r) => r.fiscal_year === y);
      return { year: y, actual: sum(rows, "actual"), final: sum(rows, "final"), original: sum(rows, "original") };
    });
    DB = { cfg, depts, federal, notes, audits, years, totals };
  }

  const sum = (rows, k) => rows.reduce((a, r) => a + (r[k] || 0), 0);
  const auditUrl = (y) => (DB.audits.find((a) => +a.fiscal_year === y) || {}).url;
  const pct = (a, b) => (b ? Math.round(((a - b) / b) * 100) : null);
  const signed = (p) => (p == null ? "" : `${p > 0 ? "+" : ""}${p}%`);

  // ---------- Tiles ----------

  function renderTiles() {
    const t = DB.totals.find((x) => x.year === state.year);
    const first = DB.totals[0];
    const rows = DB.depts.filter((r) => r.fiscal_year === state.year).sort((a, b) => b.actual - a.actual);
    const fed = DB.federal.filter((r) => r.fiscal_year === state.year);
    const under = t.final - t.actual;
    const tile = (label, value, sub) => el("div", { class: "tile" },
      el("div", { class: "label" }, label), el("div", { class: "value" }, value), el("div", { class: "sub" }, sub));
    document.getElementById("lede").textContent =
      `What the county budgeted and spent for each department from FY${DB.years[0]} through FY${DB.years[DB.years.length - 1]}, ` +
      `and the federal grants it spent, from its audited financial statements.`;
    document.getElementById("tiles").replaceChildren(
      tile(`General Fund spending, FY${state.year}`, millions(t.actual),
        state.year === first.year ? "First year read here" : `${signed(pct(t.actual, first.actual))} since FY${first.year}`),
      tile("Compared with the final budget", millions(Math.abs(under)), under >= 0 ? `Under a ${millions(t.final)} budget` : `Over a ${millions(t.final)} budget`),
      tile("Largest department", rows[0].department, `${millions(rows[0].actual)}, ${Math.round((rows[0].actual / t.actual) * 100)}% of spending`),
      tile("Federal grants spent", fed.length ? millions(sum(fed, "amount")) : "Not listed",
        fed.length ? `${fed.length} programs` : "No federal schedule in this year's audit"));
  }

  // ---------- Years chart ----------

  function renderYears() {
    const wrap = document.getElementById("years-chart");
    const data = DB.totals;
    const W = Math.max(300, wrap.clientWidth || 1000), H = 260, padL = 56, padR = 8, padT = 22, padB = 30;
    const { max, ticks } = niceScale(Math.max(...data.map((d) => Math.max(d.actual, d.final))));
    const plotW = W - padL - padR, plotH = H - padT - padB;
    const band = plotW / data.length;
    const colW = Math.max(5, Math.min(30, band * 0.62));
    const y = (v) => padT + plotH - (v / max) * plotH;
    const g = svg("svg", { viewBox: `0 0 ${W} ${H}`, width: W, height: H, role: "img", "aria-label": "General Fund spending and final budget by fiscal year." });
    ticks.forEach((t) => {
      g.append(svg("line", { class: t === 0 ? "baseline" : "gridline", x1: padL, x2: W - padR, y1: y(t), y2: y(t) }));
      g.append(svg("text", { class: "tick", x: padL - 8, y: y(t) + 4, "text-anchor": "end" }, millions(t)));
    });
    data.forEach((d, i) => {
      const cx = padL + band * i + band / 2, x = cx - colW / 2;
      const top = y(d.actual), r = Math.min(3, colW / 2);
      const col = svg("g", { class: `col${d.year === state.year ? " picked" : ""}` },
        svg("path", { d: `M${x},${y(0)} V${top + r} Q${x},${top} ${x + r},${top} H${x + colW - r} Q${x + colW},${top} ${x + colW},${top + r} V${y(0)} Z`,
          fill: css("--series-1"), "fill-opacity": d.year === state.year ? 1 : 0.55 }),
        svg("line", { x1: x - 5, x2: x + colW + 5, y1: y(d.final), y2: y(d.final), stroke: css("--text-primary"), "stroke-width": 2 }));
      const rows = [{ name: "spent", value: d.actual, cls: "s-spent" }, { name: "final budget", value: d.final, cls: "s-budget" }];
      const show = (e) => showTip(e, `FY${d.year}`, rows);
      g.append(svg("rect", { class: "col-hit", x: padL + band * i, y: padT, width: band, height: plotH, tabindex: "0", role: "button",
        "aria-label": `FY${d.year}: spent ${dollars.format(d.actual)}, final budget ${dollars.format(d.final)}. Select to show this year.`,
        onpointermove: show, onpointerleave: hideTip, onfocus: show, onblur: hideTip,
        onclick: () => setYear(d.year),
        onkeydown: (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setYear(d.year); } } }), col);
      if (d.year === state.year || (d.year === data[0].year && band >= 40) || band >= 60) {
        g.append(svg("text", { class: `total-label${d.year === state.year ? " strong" : ""}`, x: cx, y: Math.min(top, y(d.final)) - 6, "text-anchor": "middle" }, millions(d.actual)));
      }
      g.append(svg("text", { class: `tick${d.year === state.year ? " selected-year" : ""}`, x: cx, y: H - 8, "text-anchor": "middle" },
        band >= 44 ? `FY${String(d.year).slice(2)}` : `’${String(d.year).slice(2)}`));
    });
    document.getElementById("years-legend").replaceChildren(
      el("li", {}, el("span", { class: "swatch s-spent" }), "Spent"),
      el("li", {}, el("span", { class: "swatch s-budget-line" }), "Final budget"));
    wrap.replaceChildren(g);
  }

  // ---------- Departments ----------

  function spark(dept) {
    const vals = DB.years.map((y) => (DB.depts.find((r) => r.fiscal_year === y && r.department === dept) || {}).actual);
    const W = 96, H = 24, maxV = Math.max(...vals.filter((v) => v != null), 1);
    const pts = vals.map((v, i) => (v == null ? null : [2 + (i * (W - 4)) / (vals.length - 1), H - 2 - (v / maxV) * (H - 4)]));
    const d = pts.reduce((acc, p, i) => (p ? acc + `${acc && pts[i - 1] ? "L" : "M"}${p[0].toFixed(1)},${p[1].toFixed(1)}` : acc), "");
    const sel = pts[DB.years.indexOf(state.year)];
    return svg("svg", { class: "spark", viewBox: `0 0 ${W} ${H}`, width: W, height: H, "aria-hidden": "true" },
      svg("path", { d, fill: "none", stroke: css("--series-1"), "stroke-width": 1.5 }),
      sel ? svg("circle", { cx: sel[0], cy: sel[1], r: 2.5, fill: css("--text-primary") }) : null);
  }

  function renderDepts() {
    const first = DB.years[0];
    const rows = DB.depts.filter((r) => r.fiscal_year === state.year);
    const byFn = new Map();
    rows.forEach((r) => { if (!byFn.has(r.function)) byFn.set(r.function, []); byFn.get(r.function).push(r); });
    const fns = [...byFn].sort((a, b) => sum(b[1], "actual") - sum(a[1], "actual"));
    const head = el("thead", {}, el("tr", {},
      el("th", {}, "Department"), el("th", { class: "num" }, `Spent, FY${state.year}`), el("th", { class: "num" }, "Vs. final budget"),
      el("th", { class: "num" }, `Since FY${first}`), el("th", {}, `FY${String(first).slice(2)} to FY${String(DB.years[DB.years.length - 1]).slice(2)}`)));
    const body = el("tbody", {});
    fns.forEach(([fn, list]) => {
      const fa = sum(list, "actual"), ff = sum(list, "final");
      body.append(el("tr", { class: "fn-row" }, el("td", {}, fn), el("td", { class: "num" }, dollars.format(fa)),
        el("td", { class: "num muted small" }, budgetText(ff - fa)), el("td", {}), el("td", {})));
      list.sort((a, b) => b.actual - a.actual).forEach((r) => {
        const base = DB.depts.find((x) => x.fiscal_year === first && x.department === r.department);
        const open = state.open.has(r.department);
        const toggle = () => { if (open) state.open.delete(r.department); else state.open.add(r.department); renderDepts(); };
        body.append(el("tr", { class: "row", "aria-expanded": String(open), onclick: (e) => { if (!e.target.closest("a, button")) toggle(); } },
          el("td", { class: "d-name" }, el("button", { type: "button", class: "expand", "aria-expanded": String(open), onclick: toggle },
            el("span", { class: "chevron", "aria-hidden": "true" }, "›"), " ", r.department)),
          el("td", { class: "num d-spent" }, dollars.format(r.actual)),
          el("td", { class: "num d-budget small" }, budgetText(r.final - r.actual)),
          el("td", { class: "num d-change" }, base && base.actual ? signed(pct(r.actual, base.actual)) : el("span", { class: "muted small" }, "New")),
          el("td", { class: "d-spark" }, spark(r.department))));
        if (open) body.append(deptRecord(r.department));
      });
    });
    const t = DB.totals.find((x) => x.year === state.year);
    const foot = el("tfoot", {}, el("tr", {}, el("td", {}, el("strong", {}, "All departments")),
      el("td", { class: "num" }, el("strong", {}, dollars.format(t.actual))), el("td", { class: "num small muted" }, budgetText(t.final - t.actual)),
      el("td", { class: "num" }, signed(pct(t.actual, DB.totals[0].actual))), el("td", {})));
    document.getElementById("depts").replaceChildren(head, body, foot);
  }

  function budgetText(under) {
    if (under === 0) return "On budget";
    return under > 0 ? `${dollars.format(under)} under` : `${dollars.format(-under)} over`;
  }

  function deptRecord(dept) {
    const rows = DB.years.map((y) => DB.depts.find((r) => r.fiscal_year === y && r.department === dept)).filter(Boolean).reverse();
    return el("tr", { class: "record" }, el("td", { colspan: "5" },
      el("table", { class: "mini" },
        el("thead", {}, el("tr", {}, el("th", {}, "Year"), el("th", { class: "num" }, "Original budget"), el("th", { class: "num" }, "Final budget"), el("th", { class: "num" }, "Spent"))),
        el("tbody", {}, rows.map((r) => el("tr", {},
          el("td", {}, link(auditUrl(r.fiscal_year), `FY${r.fiscal_year}`)),
          el("td", { class: "num" }, dollars.format(r.original)), el("td", { class: "num" }, dollars.format(r.final)),
          el("td", { class: "num" }, dollars.format(r.actual))))))));
  }

  // ---------- Federal ----------

  function renderFederal() {
    const years = [...new Set(DB.federal.map((r) => r.fiscal_year))].sort((a, b) => a - b);
    const missing = DB.years.filter((y) => !years.includes(y));
    document.getElementById("federal-hint").textContent =
      `Audits list federal grants only in years the county spent enough federal money to need a federal single audit: ` +
      `${years.map((y) => `FY${y}`).join(", ")}. Programs are named as each audit prints them.`;
    const programs = new Map();
    DB.federal.forEach((r) => {
      const k = `${r.program}|${r.listing}`;
      if (!programs.has(k)) programs.set(k, { program: r.program, listing: r.listing, agency: r.agency, by: {} });
      programs.get(k).by[r.fiscal_year] = (programs.get(k).by[r.fiscal_year] || 0) + r.amount;
    });
    const list = [...programs.values()].sort((a, b) => sum(Object.values(b.by).map((v) => ({ v })), "v") - sum(Object.values(a.by).map((v) => ({ v })), "v"));
    document.getElementById("federal").replaceChildren(
      el("thead", {}, el("tr", {}, el("th", {}, "Program"), ...years.map((y) => el("th", { class: `num${y === state.year ? " picked-col" : ""}` }, link(auditUrl(y), `FY${y}`))))),
      el("tbody", {}, list.map((p) => el("tr", {},
        el("td", {}, p.program, el("div", { class: "muted small" }, `${p.agency}, ${p.listing}`)),
        ...years.map((y) => el("td", { class: `num${y === state.year ? " picked-col" : ""}` }, p.by[y] ? dollars.format(p.by[y]) : ""))))),
      el("tfoot", {}, el("tr", {}, el("td", {}, el("strong", {}, "Total")),
        ...years.map((y) => el("td", { class: `num${y === state.year ? " picked-col" : ""}` }, el("strong", {}, dollars.format(sum(DB.federal.filter((r) => r.fiscal_year === y), "amount"))))))));
  }

  // ---------- Notes, sources ----------

  function renderNotes() {
    const items = DB.notes.map((n) => el("li", {}, n.note, " ", link(n.source_url, `FY${n.fiscal_year} audit`)));
    document.getElementById("notes").replaceChildren(...items);
    document.getElementById("notes-section").hidden = !items.length;
    document.getElementById("sources").replaceChildren(
      el("li", {}, el("details", {}, el("summary", {}, `County audits, FY${DB.years[0]} to FY${DB.years[DB.years.length - 1]}`),
        el("ul", {}, [...DB.years].reverse().map((y) => el("li", {}, link(auditUrl(y), `FY${y} audited financial statements`)))))),
      el("li", {}, link("https://dadecounty-ga.gov/Archive.aspx?AMID=38", "All county audits, FY2005 to FY2025")),
      el("li", {}, link("https://dadecounty-ga.gov/216/Financial-Information", "County budgets and financial information")));
    document.getElementById("downloads").replaceChildren(
      ...[["departments.csv", "Every department, every year"], ["federal.csv", "Federal grants by year"]]
        .map(([f, l]) => el("li", {}, el("a", { href: DATA + f, download: "" }, `${l} (CSV)`))));
  }

  function setYear(y) {
    state.year = y;
    document.getElementById("f-year").value = String(y);
    const p = new URLSearchParams();
    if (y !== DB.years[DB.years.length - 1]) p.set("year", y);
    history.replaceState(null, "", p.toString() ? `?${p}` : location.pathname);
    render();
  }

  function render() {
    renderTiles();
    renderYears();
    renderDepts();
    renderFederal();
  }

  setupTheme(() => { if (DB) { renderYears(); renderDepts(); } });

  load()
    .then(() => {
      frame(DB.cfg, "Built from Dade County's audited financial statements. Not an official county website.");
      const sel = document.getElementById("f-year");
      sel.replaceChildren(...[...DB.years].reverse().map((y) => el("option", { value: y }, `FY${y} (July ${y - 1} to June ${y})`)));
      sel.addEventListener("change", (e) => setYear(+e.target.value));
      document.getElementById("filters").addEventListener("submit", (e) => e.preventDefault());
      const p = +new URLSearchParams(location.search).get("year");
      state.year = DB.years.includes(p) ? p : DB.years[DB.years.length - 1];
      sel.value = String(state.year);
      renderNotes();
      onWidthChange(renderYears);
      render();
    })
    .catch(fail);
})();
