/*
  Overview page. One headline from each section, computed from that section's data files.
*/

(function () {
  "use strict";

  const { csv, json, num, millions, el, setupTheme, frame, fail } = window.DM;

  async function load() {
    const [cfg, depts, rounds, projects, months, ledger] = await Promise.all([
      json("config.json"), csv("data/budget/departments.csv"), csv("data/splost/rounds.csv"), csv("data/splost/projects.csv"),
      csv("data/months.csv"), csv("data/ledger.csv"),
    ]);
    return { cfg, depts, rounds, projects, months, ledger };
  }

  function card(href, label, value, text) {
    return el("a", { class: "hub-card", href },
      el("div", { class: "hub-label" }, label), el("div", { class: "hub-value" }, value),
      el("div", { class: "hub-text" }, text), el("div", { class: "hub-go" }, "Open ›"));
  }

  function render(d) {
    // County budget: latest year against the first.
    const years = [...new Set(d.depts.map((r) => +r.fiscal_year))].sort((a, b) => a - b);
    const spent = (y) => d.depts.filter((r) => +r.fiscal_year === y).reduce((a, r) => a + num(r.actual), 0);
    const first = years[0], last = years[years.length - 1];
    const growth = Math.round(((spent(last) - spent(first)) / spent(first)) * 100);

    // SPLOST: the current round and the project furthest past its original estimate in dollars.
    const cur = d.rounds[0];
    const over = d.projects.filter((p) => p.round === cur.round && num(p.original) && num(p.spent) > num(p.original))
      .sort((a, b) => (num(b.spent) - num(b.original)) - (num(a.spent) - num(a.original)))[0];

    // IDA: cash at the end of the latest month and borrowing to date.
    const lastMonth = d.months.map((m) => m.month).sort().pop();
    const cash = d.months.filter((m) => m.month === lastMonth).reduce((a, m) => a + num(m.closing), 0);
    const borrowed = d.ledger.filter((r) => r.category === "Borrowed on the line of credit").reduce((a, r) => a + num(r.amount), 0)
      - d.ledger.filter((r) => r.category === "Paid back on the line of credit").reduce((a, r) => a + num(r.amount), 0);
    const monthName = new Date(lastMonth + "-15T12:00:00").toLocaleDateString("en-US", { month: "long", year: "numeric" });

    document.getElementById("hub").replaceChildren(
      card("budget.html", `County budget, FY${last}`, millions(spent(last)),
        `General Fund spending, up ${growth}% since FY${first}. Every department's budget and spending each year, and the federal grants the county spent.`),
      card("splost.html", cur.name, `${millions(num(cur.spent))} spent`,
        `Of ${millions(num(cur.original))} on the project list.${over ? ` ${over.project} has spent ${millions(num(over.spent))} against a ${millions(num(over.original))} estimate.` : ""} Every round back to 2003.`),
      card("ida.html", "Industrial Development Authority", millions(cash),
        `In the bank at the end of ${monthName}${borrowed ? `, with ${millions(borrowed)} owed on its line of credit` : ""}. Every dollar in and out since June 2024.`));
  }

  setupTheme(() => {});
  load().then((d) => { frame(d.cfg, "Built from Dade County's public records. Not an official county website."); render(d); }).catch(fail);
})();
