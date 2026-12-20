import type { Metadata } from "next";
import Link from "next/link";
import SiteHeader from "./SiteHeader";
import SiteFooter from "./SiteFooter";

const SITE_URL = process.env.SITE_URL || "http://localhost:3000";

export const metadata: Metadata = {
  title: "Rehab & New Build Project Tracking Software | RenovationLedger",
  description:
    "Work the lead, run the numbers, run the rehab. Deal CRM, rehab boards, budgets, draws, sold comps, commercial income analysis, and lender-ready reports for real estate investors.",
  alternates: { canonical: SITE_URL },
  openGraph: {
    title: "Rehab & New Build Project Tracking Software | RenovationLedger",
    description:
      "Deal CRM, rehab boards, budgets, draws, comps, commercial income analysis, and lender-ready reports for real estate investors.",
    url: SITE_URL,
  },
};

const FAQS = [
  {
    q: "What does RenovationLedger do?",
    a: "RenovationLedger tracks a rehab or new build project from purchase to payoff. You build the rehab budget by category, log every transaction against it, track lender draws, pull recent sold comps near the property, and export a clean report your lender can read in two minutes.",
  },
  {
    q: "Does it work for both rehabs and new construction?",
    a: "Yes. Every project is set up as a rehab or a new build, single family or multi family. The budget categories, draw schedule, and reports work the same way for both.",
  },
  {
    q: "Where do the comps come from?",
    a: "Comps are recent sold properties pulled by distance from your project address, from public records and MLS data. Each comp links to its Zillow page so you can verify it yourself.",
  },
  {
    q: "Can I send the reports to my bank or lender?",
    a: "Yes. Every project has a one-page lender report with budget vs. actual, the full draw schedule, and the transaction ledger. Download it as a PDF or CSV and send it as-is. No cleanup needed.",
  },
  {
    q: "What are rehab boards?",
    a: "Every project gets a board: cards for each piece of work, moved from Scope & Bid through Scheduled, In Progress, Waiting, Punch List and Done. Cards tie to budget lines, so the board shows what's been spent against each one, and a phase bar tracks the job through 12 rehab phases from Planning to Punch Out. Start from a template, and see every active project on one portfolio screen.",
  },
  {
    q: "What does the deal CRM do?",
    a: "It tracks every lead from first call to closing: contact name and number, property details, asking price and ARV. Drag each deal across Lead, Contacted, Property walked, Contract sent, Contract won and Closed, or mark it Not interested. When a deal closes, push it straight into a rehab project with its budget and board ready to go. The CRM is part of the Pro plan.",
  },
  {
    q: "Can it analyze commercial properties?",
    a: "Yes. Commercial income analysis covers unit-based properties like self storage, RV and mobile home parks, and apartments. Enter the unit mix, rents, occupancy by year, expenses, loans and investors, and get a pro forma, cash-on-cash return, DSCR, break-even occupancy, an amortization schedule, and each partner's profit and IRR at sale. Every input is optional, so it handles all-cash deals, bank loans, and deals funded 100% by an investor. Commercial analysis is part of the Pro plan.",
  },
  {
    q: "Does it work with AI assistants?",
    a: "Yes, on the Pro plan. Create an API key in Settings and your AI assistant can read and update CRM leads and rehab boards for you: add a lead from a phone call, move a deal forward, or update a card from the job site. The CRM also works as an MCP connector.",
  },
  {
    q: "How much does it cost?",
    a: "Project tracking (budgets, transactions, draws, comps, boards and reports) is free while in early access. The Pro plan adds the deal CRM, commercial income analysis, and API and AI assistant access. Contact us to turn on Pro for your account. Early users will be told before anything about pricing changes.",
  },
  {
    q: "Does it work on my phone?",
    a: "Yes. The whole app works on a phone, so you can log a receipt or check the budget from the job site.",
  },
];

export default async function LandingPage() {
  const faqSchema = {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: FAQS.map((f) => ({
      "@type": "Question",
      name: f.q,
      acceptedAnswer: { "@type": "Answer", text: f.a },
    })),
  };

  const tickerItems = [
    "Deal CRM", "Rehab boards", "Commercial analysis", "Rehab budgets", "Draw schedules",
    "Sold comps", "Lender-ready reports", "Transaction tracking", "Single family", "Multi family", "New builds",
  ];

  const features = [
    {
      n: "01",
      title: "Rehab budget by category",
      body: "19 standard categories from demo to contingency, ready the moment you create a project. Set the numbers. Watch actuals stack against them.",
    },
    {
      n: "02",
      title: "Every transaction, logged",
      body: "Vendor, category, amount, date. Each expense lands against its budget line so you see overruns while you can still do something about them.",
    },
    {
      n: "03",
      title: "Draw tracking",
      body: "Request, approve, fund. Every draw numbered and dated, with a running total against the loan. Your lender sees exactly what you see.",
    },
    {
      n: "04",
      title: "Comps by proximity",
      body: "Recent solds pulled by distance from the project address. Price, price per square foot, sold date. Each one links to Zillow so you can check it.",
    },
    {
      n: "05",
      title: "Lender-ready reports",
      body: "One page. Budget vs. actual, draw schedule, transaction ledger, all-in vs. ARV. Print it, download it, send it. Nothing to edit first.",
    },
    {
      n: "06",
      title: "Built for the job site",
      body: "Works on a phone. Log the receipt in the truck, not three weeks later from a shoebox.",
    },
  ];

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(faqSchema) }}
      />

      <SiteHeader />

      <main>
        {/* Hero */}
        <section className="hero">
          <div className="hero-visual" aria-hidden="true">
            <div style={{ width: "100%", maxWidth: 380 }}>
              <div className="card" style={{ marginBottom: 12 }}>
                <div className="overline" style={{ color: "var(--color-text-muted)" }}>Active · Rehab</div>
                <div style={{ fontSize: 18, fontWeight: 700, margin: "6px 0 12px" }}>1412 E Marshall Pl</div>
                <div className="small secondary" style={{ display: "flex", justifyContent: "space-between", marginBottom: 6 }}>
                  <span>Budget $52,000</span><span>Spent $38,450</span>
                </div>
                <div className="progress"><div style={{ width: "74%" }} /></div>
                <div className="small muted" style={{ marginTop: 10, display: "flex", justifyContent: "space-between" }}>
                  <span>All-in 71.2% of ARV</span>
                  <span>Draw 3 of 4 funded</span>
                </div>
              </div>
              <div style={{ display: "flex", justifyContent: "flex-end" }}>
                <div className="badge-circle"><small>All-in max</small>75%<small>of ARV</small></div>
              </div>
            </div>
          </div>
          <div className="hero-content">
            <div className="overline" style={{ marginBottom: 16 }}>For real estate investors</div>
            <a href="#whats-new" className="lp-new-pill">
              <span className="tag tag-accent">New</span> Deal CRM, rehab boards and commercial analysis
            </a>
            <h1 className="display">Every dollar of the project. Tracked.</h1>
            <p className="secondary" style={{ maxWidth: 420, margin: "20px 0 28px" }}>
              From the first call to the final payoff. Work your leads, run the numbers,
              then build the budget, run the board, log the spend and track the draws.
              Hand your lender a report that needs no explaining.
            </p>
            <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
              <Link href="/signup" className="btn btn-primary btn-lg">Start tracking free</Link>
              <a href="#how-it-works" className="btn btn-outline btn-lg">See how it works</a>
            </div>
            <p className="small" style={{ marginTop: 16 }}>
              Still running numbers?{" "}
              <Link href="/offer-calculator" style={{ fontWeight: 600, textDecoration: "underline" }}>
                Try the free max offer calculator
              </Link>
            </p>
          </div>
        </section>

        {/* Ticker */}
        <div className="ticker" aria-hidden="true">
          <div className="ticker-inner">
            {[...tickerItems, ...tickerItems].map((t, i) => (
              <span key={i}>{t}<i className="ticker-dot" /></span>
            ))}
          </div>
        </div>

        {/* What's new */}
        <section className="section" id="whats-new">
          <div className="container">
            <div className="overline">What&apos;s new</div>
            <h2 className="h1" style={{ margin: "12px 0 12px", maxWidth: 760 }}>
              Now it runs the whole deal, not just the rehab
            </h2>
            <p className="secondary" style={{ maxWidth: 620, marginBottom: 40 }}>
              Three big additions: a pipeline for your leads, a board for every job, and
              underwriting for income properties.
            </p>
            <div className="lp-new">
              {/* Boards */}
              <article className="card lp-new-card">
                <div className="lp-mock" aria-hidden="true">
                  <div className="lp-phasebar">
                    {Array.from({ length: 12 }, (_, i) => (
                      <i key={i} className={i < 4 ? "done" : i === 4 ? "now" : ""} />
                    ))}
                  </div>
                  <div className="lp-phase-label">Phase 5 of 12 · Rough-In</div>
                  <div className="lp-board">
                    {[
                      { col: "Scheduled", cards: [["Drywall hang", "$6,800"]] },
                      { col: "In Progress", cards: [["HVAC rough", "$4,200"], ["Plumbing rough", "$3,150"]] },
                      { col: "Done", cards: [["Roof", "$9,400"]] },
                    ].map((c) => (
                      <div key={c.col} className="lp-col">
                        <b>{c.col}</b>
                        {c.cards.map(([t, v]) => (
                          <div key={t} className="lp-kcard"><span>{t}</span><small>{v}</small></div>
                        ))}
                      </div>
                    ))}
                  </div>
                </div>
                <div className="lp-new-body">
                  <div className="lp-new-tags"><span className="tag tag-outline">Included</span></div>
                  <h3 className="h4" style={{ fontWeight: 600 }}>Rehab boards</h3>
                  <p className="small secondary">
                    A board for every project, with cards tied to your budget lines. Move work
                    from Scope &amp; Bid to Done and watch each phase close out, from Planning
                    to Punch Out.
                  </p>
                  <ul className="lp-list small">
                    <li>12 rehab phases with a live phase bar</li>
                    <li>Bids, vendors, due dates, photos and checklists on each card</li>
                    <li>Templates, plus a portfolio view of every active job</li>
                  </ul>
                </div>
              </article>

              {/* CRM */}
              <article className="card lp-new-card">
                <div className="lp-mock" aria-hidden="true">
                  <div className="lp-pipe">
                    {[
                      ["Lead", 14],
                      ["Contacted", 9],
                      ["Walked", 5],
                      ["Contract sent", 3],
                      ["Won", 2],
                      ["Closed", 1],
                    ].map(([n, c], i) => (
                      <div key={n as string} className={`lp-stage${i === 3 ? " on" : ""}`}>
                        <span>{n}</span>
                        <b>{c}</b>
                      </div>
                    ))}
                  </div>
                  <div className="lp-lead">
                    <div>
                      <b>2207 N Elm Ave</b>
                      <small>Dana R. · (555) 014-2290</small>
                    </div>
                    <div className="lp-lead-nums">
                      <span>Asking <b>$118k</b></span>
                      <span>ARV <b>$205k</b></span>
                    </div>
                  </div>
                  <div className="lp-push">Closed → Start the rehab</div>
                </div>
                <div className="lp-new-body">
                  <div className="lp-new-tags"><span className="tag tag-dark">Pro</span></div>
                  <h3 className="h4" style={{ fontWeight: 600 }}>Deal CRM</h3>
                  <p className="small secondary">
                    Every lead from first call to closing. Contact, property details, asking
                    price and ARV in one place, with each deal moved through your pipeline.
                  </p>
                  <ul className="lp-list small">
                    <li>Lead → Contacted → Property walked → Contract sent → Won → Closed</li>
                    <li>Closed deals become a rehab project with one click</li>
                    <li>Your AI assistant can add and update leads for you</li>
                  </ul>
                </div>
              </article>

              {/* Commercial */}
              <article className="card lp-new-card">
                <div className="lp-mock" aria-hidden="true">
                  <div className="lp-kpis">
                    <div><b>9.2%</b><small>Cash-on-cash</small></div>
                    <div><b>1.38x</b><small>DSCR</small></div>
                    <div><b>17.4%</b><small>IRR</small></div>
                  </div>
                  <div className="lp-bars">
                    {[
                      ["As is", 46, 30, 12],
                      ["Yr 1", 44, 30, 22],
                      ["Yr 2", 44, 30, 34],
                      ["Yr 3", 45, 30, 37],
                      ["Yr 4", 46, 30, 40],
                    ].map(([l, e, d, c]) => (
                      <div key={l as string} className="lp-bar">
                        <div className="lp-stack">
                          <i className="cf" style={{ height: `${((c as number) / 120) * 100}%` }} />
                          <i className="ds" style={{ height: `${((d as number) / 120) * 100}%` }} />
                          <i className="ex" style={{ height: `${((e as number) / 120) * 100}%` }} />
                        </div>
                        <small>{l}</small>
                      </div>
                    ))}
                  </div>
                  <div className="lp-legend"><span><i className="cf" />Cash flow</span><span><i className="ds" />Debt</span><span><i className="ex" />Expenses</span></div>
                </div>
                <div className="lp-new-body">
                  <div className="lp-new-tags"><span className="tag tag-dark">Pro</span></div>
                  <h3 className="h4" style={{ fontWeight: 600 }}>Commercial income analysis</h3>
                  <p className="small secondary">
                    Underwrite self storage, RV and mobile home parks, and apartments. Unit
                    mix, rents, occupancy by year, expenses, loans and investors, all
                    optional, all editable.
                  </p>
                  <ul className="lp-list small">
                    <li>Pro forma with NOI, DSCR and break-even occupancy</li>
                    <li>Cash-on-cash, equity build-up and amortization charts</li>
                    <li>Each partner&apos;s profit, multiple and IRR at sale</li>
                  </ul>
                </div>
              </article>
            </div>
          </div>
        </section>

        {/* Features */}
        <section className="section" id="features">
          <div className="container">
            <div className="overline">What it does</div>
            <h2 className="h1" style={{ margin: "12px 0 40px", maxWidth: 700 }}>
              One place for the whole project
            </h2>
            <div className="grid-3">
              {features.map((f) => (
                <article key={f.n} className="card project-card">
                  <div className="feature-num">{f.n}.</div>
                  <h3 className="h4" style={{ fontWeight: 600 }}>{f.title}</h3>
                  <p className="small secondary">{f.body}</p>
                </article>
              ))}
            </div>
          </div>
        </section>

        {/* How it works */}
        <section className="section section-dark" id="how-it-works">
          <div className="container">
            <div className="overline">How it works</div>
            <h2 className="h1" style={{ margin: "12px 0 40px", maxWidth: 720 }}>
              From first call to payoff
            </h2>
            <div className="grid-4">
              <div className="card card-dark" style={{ border: "1px solid #333830" }}>
                <div className="feature-num" style={{ color: "var(--color-accent)" }}>01.</div>
                <h3 className="h4" style={{ margin: "10px 0 8px", fontWeight: 600 }}>Work the deal</h3>
                <p className="small muted">
                  Log the lead, walk the property, run the offer calculator or the
                  commercial analysis. Won it? Push it into a project in one click.
                </p>
              </div>
              <div className="card card-dark" style={{ border: "1px solid #333830" }}>
                <div className="feature-num" style={{ color: "var(--color-accent)" }}>02.</div>
                <h3 className="h4" style={{ margin: "10px 0 8px", fontWeight: 600 }}>Set up the project</h3>
                <p className="small muted">
                  Address, purchase price, ARV, loan. The budget comes pre-loaded with 19
                  standard categories and the board with the 12 rehab phases.
                </p>
              </div>
              <div className="card card-dark" style={{ border: "1px solid #333830" }}>
                <div className="feature-num" style={{ color: "var(--color-accent)" }}>03.</div>
                <h3 className="h4" style={{ margin: "10px 0 8px", fontWeight: 600 }}>Run the job</h3>
                <p className="small muted">
                  Move cards across the board, log every receipt and draw. Fifteen minutes
                  a week keeps the whole project current.
                </p>
              </div>
              <div className="card card-dark" style={{ border: "1px solid #333830" }}>
                <div className="feature-num" style={{ color: "var(--color-accent)" }}>04.</div>
                <h3 className="h4" style={{ margin: "10px 0 8px", fontWeight: 600 }}>Send the report</h3>
                <p className="small muted">
                  Budget vs. actual, draws, ledger, all-in vs. ARV on one page. Your
                  lender reads it in two minutes.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* FAQ */}
        <section className="section" id="faq">
          <div className="container" style={{ maxWidth: 800 }}>
            <div className="overline">FAQ</div>
            <h2 className="h1" style={{ margin: "12px 0 24px" }}>Common questions</h2>
            {FAQS.map((f) => (
              <details className="faq-item" key={f.q}>
                <summary><h3 style={{ fontSize: 17, fontWeight: 600 }}>{f.q}</h3></summary>
                <p className="small">{f.a}</p>
              </details>
            ))}
          </div>
        </section>

        {/* CTA */}
        <section className="section section-dark">
          <div className="container" style={{ textAlign: "left" }}>
            <h2 className="h1" style={{ maxWidth: 700 }}>
              Stop tracking six figures in a notebook.
            </h2>
            <p className="muted" style={{ margin: "16px 0 28px", maxWidth: 520 }}>
              Project tracking is free while in early access. Create an account and add
              your first project in under five minutes. Pro adds the deal CRM, commercial
              analysis and AI assistant access.
            </p>
            <Link href="/signup" className="btn btn-primary btn-lg">Create your free account</Link>
          </div>
        </section>
      </main>

      <SiteFooter />
    </>
  );
}
