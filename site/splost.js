/*
  SPLOST page. Reads site/data/splost/, built by scripts/build_splost.py from the county audits.
*/

(function () {
  "use strict";

  const { csv, json, num, dollars, millions, el, svg, link, css, niceScale, stackedColumn, showTip, hideTip, setupTheme, onWidthChange, frame, fail } = window.DM;
  const DATA = "data/splost/";
  const state = { round: "", open: new Set() };
  let DB = null;

  async function load() {
    const [cfg, rounds, projects, years, pyears, notes, audits] = await Promise.all([
      json("config.json"), csv(DATA + "rounds.csv"), csv(DATA + "projects.csv"), csv(DATA + "years.csv"),
      csv(DATA + "project_years.csv"), csv(DATA + "notes.csv"), csv("data/audits.csv"),
    ]);
    rounds.forEach((r) => ["original", "revised", "spent", "paid_out", "first_audit", "last_audit"].forEach((k) => { r[k] = num(r[k]); }));
    projects.forEach((r) => ["original", "revised", "spent", "revised_2025"].forEach((k) => { r[k] = num(r[k]); }));
    years.forEach((r) => ["fiscal_year", "spent", "restated"].forEach((k) => { r[k] = num(r[k]); }));
    pyears.forEach((r) => ["fiscal_year", "spent"].forEach((k) => { r[k] = num(r[k]); }));
    DB = { cfg, rounds, projects, years, pyears, notes, audits };
  }

  const round = () => DB.rounds.find((r) => r.round === state.round);

  // ---------- Picker, lede, tiles ----------

  function renderPicker() {
    document.getElementById("rounds").replaceChildren(...DB.rounds.map((r) => el("button", {
      type: "button", "aria-pressed": String(r.round === state.round),
      onclick: () => { state.round = r.round; state.open.clear(); syncURL(); render(); },
    }, r.name)));
  }

  function renderTiles() {
    const r = round();
    const current = r.round === DB.rounds[0].round;
    const lede = document.getElementById("lede");
    lede.textContent = `SPLOST is the one-cent sales tax Dade voters approve for a list of projects. ` +
      `This page follows each round from what the project list promised to what the audits show was spent. ` +
      (r.voted ? `The ${r.name} was approved by voters ${r.voted} and is collected ${r.collected}.` : "");
    const tile = (label, value, sub) => el("div", { class: "tile" },
      el("div", { class: "label" }, label), el("div", { class: "value" }, value), el("div", { class: "sub" }, sub));
    const pct = r.original ? Math.round((r.spent / r.original) * 100) : null;
    document.getElementById("tiles").replaceChildren(
      tile("On the project list", millions(r.original), r.revised && r.revised !== r.original ? `Revised to ${millions(r.revised)} in later audits` : "Original estimate"),
      tile("Spent", millions(r.spent), `Through June ${r.last_audit}${pct != null ? `, ${pct}% of the list` : ""}`),
      tile("Paid to other governments", millions(r.paid_out), "City of Trenton, the IDA and the Water & Sewer Authority"),
      tile(current ? "Still being collected" : "Finished", current ? "Yes" : `FY${r.last_audit}`, current ? (r.collected ? `Collected ${r.collected}` : "") : "Last audit that lists it"));
  }

  // ---------- Projects ----------

  function renderProjects() {
    const r = round();
    const list = DB.projects.filter((p) => p.round === r.round);
    const hasRevision = list.some((p) => p.revised_2025 != null);
    const hasEstimates = list.some((p) => p.original != null && !p.lump);
    const lump = list.find((p) => p.lump);
    document.getElementById("projects-hint").textContent =
      (hasEstimates ? "Each bar is what was spent, set against the project's original estimate. " : "") +
      (lump ? `This round's audits give one estimate for all county projects together, ${dollars.format(lump.original)}, so projects show spending only. ` : "") +
      (hasRevision ? "The November 2025 column is the county's reallocation, Resolution R-43-25, where its press release gave a figure. " : "") +
      "Select a project to see its spending by year.";
    document.getElementById("projects-legend").replaceChildren(...(hasEstimates ? [
      el("li", {}, el("span", { class: "swatch s-spent" }), "Spent within the estimate"),
      el("li", {}, el("span", { class: "swatch s-over" }), "Spent past the original estimate"),
      el("li", {}, el("span", { class: "swatch s-estimate" }), "Original estimate"),
    ] : [el("li", {}, el("span", { class: "swatch s-spent" }), "Spent")]));

    const rows = list.filter((p) => !p.lump).sort((a, b) => (b.original || 0) - (a.original || 0) || b.spent - a.spent);
    const max = Math.max(...rows.map((p) => Math.max(p.spent, p.original || 0, p.revised_2025 || 0)), 1);
    const head = el("thead", {}, el("tr", {},
      el("th", {}, "Project"), el("th", { class: "num" }, "Original estimate"),
      hasRevision ? el("th", { class: "num" }, "Nov 2025 estimate") : null,
      el("th", { class: "num" }, "Spent"), el("th", { class: "bar-col" }, "")));
    const body = el("tbody", {});
    rows.forEach((p) => {
      const open = state.open.has(p.project);
      const over = p.original != null && p.spent > p.original;
      const toggle = () => { if (open) state.open.delete(p.project); else state.open.add(p.project); renderProjects(); };
      const within = p.original != null ? Math.min(p.spent, p.original) : p.spent;
      const beyond = p.original != null ? Math.max(0, p.spent - p.original) : 0;
      const bar = el("div", { class: "est-bar" },
        p.original ? el("span", { class: "est", style: `width:${(p.original / max) * 100}%` }) : null,
        el("span", { class: "fill", style: `width:${(within / max) * 100}%` }),
        beyond ? el("span", { class: "over", style: `left:${(within / max) * 100}%;width:${(beyond / max) * 100}%` }) : null);
      body.append(el("tr", { class: `row${over ? " is-over" : ""}`, "aria-expanded": String(open), onclick: (e) => { if (!e.target.closest("a, button")) toggle(); } },
        el("td", { class: "p-name" }, el("button", { type: "button", class: "expand", "aria-expanded": String(open), onclick: toggle },
          el("span", { class: "chevron", "aria-hidden": "true" }, "›"), " ", p.project),
          p.paid_to ? el("div", { class: "muted small" }, "Paid to another government") : null),
        el("td", { class: "num p-orig" }, p.original != null ? dollars.format(p.original) : el("span", { class: "muted" }, "Not listed")),
        hasRevision ? el("td", { class: "num p-rev" }, p.revised_2025 != null ? `${p.revised_2025_approx ? "About " : ""}${dollars.format(p.revised_2025)}` : "") : null,
        el("td", { class: "num p-spent" }, dollars.format(p.spent),
          p.original ? el("div", { class: `small ${over ? "over-text" : "muted"}` }, `${Math.round((p.spent / p.original) * 100)}% of estimate`) : null),
        el("td", { class: "bar-col p-bar" }, bar)));
      if (open) body.append(projectRecord(p, hasRevision));
    });
    const tot = rows.reduce((a, p) => ({ original: a.original + (p.original || 0), spent: a.spent + p.spent }), { original: 0, spent: 0 });
    const foot = el("tfoot", {}, el("tr", {},
      el("td", {}, el("strong", {}, "All projects")),
      el("td", { class: "num" }, el("strong", {}, dollars.format(lump ? lump.original + tot.original : tot.original))),
      hasRevision ? el("td", {}) : null,
      el("td", { class: "num" }, el("strong", {}, dollars.format(tot.spent))),
      el("td", {})));
    document.getElementById("projects").replaceChildren(head, body, foot);
  }

  function projectRecord(p, hasRevision) {
    const yrs = DB.pyears.filter((y) => y.round === p.round && y.project === p.project);
    const shown = yrs.reduce((a, y) => a + y.spent, 0);
    const audit = (fy) => (DB.audits.find((a) => +a.fiscal_year === fy) || {}).url;
    return el("tr", { class: "record" }, el("td", { colspan: hasRevision ? "5" : "4" },
      p.revised_2025_note ? el("p", { class: "line-note" }, p.revised_2025_note, " ", link(p.revised_2025_source, "Source")) : null,
      el("table", { class: "mini" },
        el("thead", {}, el("tr", {}, el("th", {}, "Year"), el("th", { class: "num" }, "Spent"))),
        el("tbody", {}, yrs.map((y) => el("tr", {}, el("td", {}, link(audit(y.fiscal_year), `FY${y.fiscal_year} audit`)), el("td", { class: "num" }, dollars.format(y.spent)))))),
      shown !== p.spent ? el("p", { class: "note small" },
        `The yearly figures add to ${dollars.format(shown)}. The rest, ${dollars.format(p.spent - shown)}, was spent before the first audit read here or added when an audit restated earlier years.`) : null));
  }

  // ---------- Years chart ----------

  function renderYears() {
    const r = round();
    const data = DB.years.filter((y) => y.round === r.round);
    const wrap = document.getElementById("years-chart");
    const W = Math.max(300, wrap.clientWidth || 1000), H = 260, padL = 56, padR = 8, padT = 22, padB = 30;
    const { max, ticks } = niceScale(Math.max(...data.map((d) => d.spent + (d.restated || 0)), 1));
    const plotW = W - padL - padR, plotH = H - padT - padB;
    const band = plotW / Math.max(data.length, 6);
    const colW = Math.max(6, Math.min(40, band * 0.6));
    const y = (v) => padT + plotH - (v / max) * plotH;
    const g = svg("svg", { viewBox: `0 0 ${W} ${H}`, width: W, height: H, role: "img", "aria-label": `${r.name} spending by fiscal year.` });
    ticks.forEach((t) => {
      g.append(svg("line", { class: t === 0 ? "baseline" : "gridline", x1: padL, x2: W - padR, y1: y(t), y2: y(t) }));
      g.append(svg("text", { class: "tick", x: padL - 8, y: y(t) + 4, "text-anchor": "end" }, millions(t)));
    });
    const anyRestated = data.some((d) => d.restated);
    data.forEach((d, i) => {
      const cx = padL + band * i + band / 2, x = cx - colW / 2;
      const col = stackedColumn(x, colW, y, [
        { value: d.spent, color: css(d.fiscal_year ? "--series-1" : "--axis") },
        { value: d.restated || 0, color: css("--series-2") },
      ]);
      const rows = [{ name: d.fiscal_year ? "spent that year" : "spent before the audits read here", value: d.spent, cls: d.fiscal_year ? "s-spent" : "" }];
      if (d.restated) rows.push({ name: "added for earlier years", value: d.restated, cls: "s-over" });
      const title = d.label;
      const show = (e) => { col.classList.add("active"); showTip(e, title, rows); };
      const hide = () => { col.classList.remove("active"); hideTip(); };
      g.append(svg("rect", { class: "col-hit", x: padL + band * i, y: padT, width: band, height: plotH, tabindex: "0",
        "aria-label": `${title}: ` + rows.map((x2) => `${x2.name} ${dollars.format(x2.value)}`).join(", "),
        onpointermove: show, onpointerleave: hide, onfocus: show, onblur: hide }), col);
      const total = d.spent + (d.restated || 0);
      if (band >= 40 && total) g.append(svg("text", { class: "total-label", x: cx, y: y(total) - 6, "text-anchor": "middle" }, millions(total)));
      g.append(svg("text", { class: "tick", x: cx, y: H - 8, "text-anchor": "middle" }, d.fiscal_year ? (band >= 44 ? `FY${String(d.fiscal_year).slice(2)}` : `’${String(d.fiscal_year).slice(2)}`) : "Before"));
    });
    const legend = el("ul", { class: "legend", style: "margin-bottom:8px" },
      el("li", {}, el("span", { class: "swatch s-spent" }), "Spent that year"),
      data.some((d) => !d.fiscal_year) ? el("li", {}, el("span", { class: "swatch s-before" }), "Spent before FY2012, as one total") : null,
      anyRestated ? el("li", {}, el("span", { class: "swatch s-over" }), "Added later for earlier years") : null);
    wrap.replaceChildren(legend, g);
  }

  // ---------- Notes, sources ----------

  function renderNotes() {
    const r = round();
    const notes = DB.notes.filter((n) => n.round === r.round);
    const items = [];
    const srcs = (r.note_sources || "").split(";").filter(Boolean).map((x) => x.split("|"));
    if (r.note) items.push(el("li", {}, r.note, " ", srcs.map(([l, u], i) => [i ? ", " : "", link(u, l)])));
    notes.forEach((n) => items.push(el("li", {}, n.note, " ", link(n.source_url, `FY${n.fiscal_year} audit`))));
    document.getElementById("notes").replaceChildren(...items);
    document.getElementById("notes-section").hidden = !items.length;

    const r0 = round();
    const audits = DB.audits.filter((a) => +a.fiscal_year >= r0.first_audit && +a.fiscal_year <= r0.last_audit).reverse();
    document.getElementById("sources").replaceChildren(
      el("li", {}, el("details", {}, el("summary", {}, `County audits for this round, FY${r0.first_audit} to FY${r0.last_audit}`),
        el("ul", {}, audits.map((a) => el("li", {}, link(a.url, `FY${a.fiscal_year} audited financial statements`)))))),
      el("li", {}, link("https://dadecounty-ga.gov/Archive.aspx?AMID=38", "All county audits, FY2005 to FY2025")),
      el("li", {}, link("https://dadecounty-ga.gov/Archive.aspx?AMID=36", "County SPLOST reports archive")),
      el("li", {}, link("https://www.dadecounty-ga.gov/DocumentCenter/View/2928", "County press release on the November 2025 reallocation, Resolution R-43-25")));
    document.getElementById("downloads").replaceChildren(
      ...[["projects.csv", "Every project in every round"], ["years.csv", "Spending by year"], ["project_years.csv", "Each project's spending by year"], ["notes.csv", "Audit restatements"]]
        .map(([f, l]) => el("li", {}, el("a", { href: DATA + f, download: "" }, `${l} (CSV)`))));
  }

  function syncURL() {
    const p = new URLSearchParams();
    if (state.round !== DB.rounds[0].round) p.set("round", state.round);
    history.replaceState(null, "", p.toString() ? `?${p}` : location.pathname);
  }

  function render() {
    renderPicker();
    renderTiles();
    renderProjects();
    renderYears();
    renderNotes();
  }

  setupTheme(() => { if (DB) renderYears(); });

  load()
    .then(() => {
      frame(DB.cfg, "Built from Dade County's audited financial statements and its own press releases. Not an official county website.");
      const p = new URLSearchParams(location.search);
      state.round = DB.rounds.some((r) => r.round === p.get("round")) ? p.get("round") : DB.rounds[0].round;
      onWidthChange(renderYears);
      render();
    })
    .catch(fail);
})();
