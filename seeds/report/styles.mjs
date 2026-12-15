export const style = `
:root {
  color-scheme: light;
  --ink: #192b23;
  --muted: #4a5d51;
  --green: #225642;
  --paper: #f7f7ef;
  --white: #fffef8;
  --line: #cdd7ca;
  --dark: #182d24;
  --lime: #e1f5ae;
  --amber: #f8dfa1;
  --serif: Georgia, 'Times New Roman', serif;
  font: 15px/1.55 -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
  color: var(--ink);
  background: var(--paper);
}
* { box-sizing: border-box }
body { margin: 0 }
[hidden] { display: none !important }
a { color: var(--green); text-underline-offset: .2em }
a:hover { text-decoration-thickness: 2px }
button, input, select { font: inherit }
:focus-visible { outline: 2px solid #236a52; outline-offset: 3px }
:target { scroll-margin-top: 1.5rem }
.skip { position: absolute; z-index: 1; top: .5rem; left: 1rem; padding: .4rem .8rem; background: var(--white); transform: translateY(-200%) }
.skip:focus { transform: none }
.wrap { width: min(1180px, calc(100% - 72px)); margin-inline: auto }
.mast { border-bottom: 1px solid var(--line); background: var(--white) }
.mast-content { min-height: 66px; display: flex; align-items: center; gap: clamp(1.2rem, 4vw, 3rem) }
.brand { color: var(--ink); display: inline-flex; align-items: center; gap: .57rem; font-weight: 780; font-size: 1.3rem; letter-spacing: -.04em; text-decoration: none }
.brand-mark { width: .86rem; height: .86rem; border: 2px solid var(--green); border-radius: 3px; transform: rotate(45deg); }
.mast nav { display: flex; flex-wrap: wrap; align-items: center; gap: .25rem clamp(.8rem, 2.4vw, 1.7rem); font-size: .87rem; font-weight: 680 }
.mast nav a { text-decoration: none; padding-block: .3rem }
.mast nav a:hover { text-decoration: underline }
.mast-label { margin-inline-start: auto; font-size: .85rem; color: var(--muted); white-space: nowrap }
h1, h2, h3, h4, p, dl { margin: 0 }
h1, h2 { font: 400 clamp(2.25rem, 4vw, 3.55rem)/1.02 var(--serif); letter-spacing: -.055em; overflow-wrap: anywhere }
h3 { font-size: 1.17rem; line-height: 1.35; letter-spacing: -.02em }
h4 { font-size: .97rem; line-height: 1.3 }
.hero { display: grid; grid-template-columns: minmax(0, 1.55fr) minmax(0, 1fr); align-items: center; gap: clamp(1.5rem, 6vw, 5.4rem); padding: clamp(2.4rem, 6vw, 5.4rem) 0 2.9rem }
.hero h1 { max-width: 10.3em; margin: .18em 0 .22em; font-size: clamp(3.25rem, 6.35vw, 6.2rem); line-height: .99; letter-spacing: -.069em }
.eyebrow { color: var(--green); font-size: .76rem; font-weight: 760; letter-spacing: .09em; text-transform: uppercase }
.eyebrow > span { margin-inline: .08em }
.context { color: var(--green); font-weight: 675; overflow-wrap: anywhere; margin-bottom: .55rem }
.lede { max-width: 35em; color: var(--muted); font-size: clamp(1rem, 1.5vw, 1.21rem); line-height: 1.52 }
.check-time { margin-top: 1.4rem; font-weight: 680; font-size: .88rem }
.snapshot-age { margin-top: .14rem; color: var(--muted); font-size: .83rem }
.snapshot-age:empty { display: none }
.readiness { background: var(--dark); color: #f8fbec; border: 1px solid #2d4638; border-radius: .65rem; padding: clamp(1.2rem, 2.7vw, 2.15rem); min-width: 0 }
.readiness-kicker { display: flex; align-items: center; gap: .6em; color: var(--lime); letter-spacing: .065em }
.readiness.attention .readiness-kicker { color: var(--amber) }
.dot { width: .53em; height: .53em; border-radius: 50%; background: currentColor; flex: none }
.readiness h2 { font-size: clamp(2rem, 3.7vw, 3.2rem); margin: .24em 0 .43em; letter-spacing: -.055em }
.facts > div { display: grid; grid-template-columns: minmax(0, .92fr) minmax(0, 1.08fr); gap: .45rem; align-items: start; padding: .43rem 0; border-bottom: 1px solid var(--line) }
.facts > div:last-child { border-bottom: 0 }
.facts dt { color: var(--muted); font-size: .84rem }
.facts dd { margin: 0; font-weight: 620; font-size: .85rem; overflow-wrap: anywhere }
.readiness .facts { border-top: 1px solid #577264; padding-top: .26rem }
.readiness .facts > div { border-bottom: 0; padding: .24rem 0 }
.readiness .facts dt { color: #dbe9d9 }
.readiness time { color: #faffec }
time { font-variant-numeric: tabular-nums }
.metrics { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); border: 1px solid var(--line); background: var(--white); border-radius: .55rem; overflow: hidden }
.metrics.four { grid-template-columns: repeat(4, minmax(0, 1fr)) }
.metrics > div { padding: 1.05rem clamp(.8rem, 1.55vw, 1.45rem); border-inline-start: 1px solid var(--line); display: flex; flex-direction: column; min-width: 0 }
.metrics > div:first-child { border-inline-start: 0 }
.metrics dt { font-weight: 735; font-size: .9rem }
.metrics dd { margin: 0 }
.metric-value { order: -1; color: var(--green); font: 400 clamp(1.85rem, 3.25vw, 3.15rem)/1.08 var(--serif); font-variant-numeric: lining-nums tabular-nums; letter-spacing: -.055em; overflow-wrap: anywhere; padding-bottom: .14em }
.metric-value > span { color: var(--muted); font-size: .55em; white-space: nowrap; letter-spacing: -.025em }
.metric-note { color: var(--muted); font-size: .78rem; line-height: 1.38 }
.chapter { border-top: 1px solid var(--line); margin-top: clamp(2.3rem, 4.2vw, 4.2rem); padding-top: clamp(1.7rem, 3vw, 2.75rem) }
.section-heading { display: grid; grid-template-columns: minmax(0, 1.15fr) minmax(0, 1fr); align-items: end; gap: 1.4rem; margin-bottom: 1.4rem }
.section-heading > p { max-width: 40em; color: var(--muted); font-size: .97rem }
.signal-grid { display: grid; grid-template-columns: 1fr 1fr; gap: .95rem }
.panel, .incident-summary, .standalone { background: var(--white); border: 1px solid var(--line); border-radius: .5rem }
.panel { padding: 1.1rem clamp(.85rem, 2.3vw, 1.65rem) }
.panel h3 { margin-bottom: .54rem }
.fact-detail { color: var(--muted); font-size: .77rem; display: block; margin-top: .14rem; font-weight: 450 }
.account-notes { margin-top: .95rem }
.flagged, .worker-notes { border-inline-start: 3px solid #a77532 }
.notes { padding-inline-start: 1.2rem; margin: .35rem 0 0; }
.notes li + li { margin-top: .12rem }
.coverage-note, .quiet { color: var(--muted); font-size: .87rem }
.coverage-note { margin: .85rem 0 0 }
.incident-summary { display: grid; grid-template-columns: 1fr .87fr; gap: 1.6rem; padding: .8rem 1.4rem; align-items: center }
.incident-summary .facts dd { font-size: 1rem; }
.incident-summary .quiet { border-inline-start: 1px solid var(--line); padding-inline-start: 1.3rem }
.badge { display: inline-flex; align-items: center; gap: .43rem; border-radius: .25rem; font-size: .74rem; font-weight: 710; line-height: 1.35; padding: .2rem .44rem; color: #43574b; background: #edf1e9; overflow-wrap: anywhere }
.badge::before { content: ''; width: .34rem; height: .34rem; border-radius: 50%; background: currentColor; flex: none }
.badge-good { color: #20543e; background: #e4f0dc }
.badge-attention { color: #6e4114; background: #f7ebd4 }
.filters { background: #edf1e7; border: 1px solid var(--line); border-radius: .5rem; display: grid; grid-template-columns: 1.4fr 1fr .8fr auto; align-items: end; gap: .7rem; padding: .85rem }
.field label { color: var(--ink); font-size: .8rem; font-weight: 700; display: block; padding-bottom: .21rem }
.field { min-width: 0 }
input, select, button { color: var(--ink); padding: .4rem .62rem; min-height: 2.55rem; border: 1px solid #aabdb0; border-radius: .34rem; background: var(--white); font-size: .93rem }
.field input, .field select { width: 100% }
button { cursor: pointer; font-weight: 660 }
button:not(:disabled):hover { background: #eaf1e6; border-color: #537765 }
button:disabled { cursor: default; color: #647368 }
.list-status { margin: .8rem 0 .44rem; color: var(--muted); font-size: .83rem }
.worker-list { display: grid; gap: .42rem }
.worker { background: var(--white); border: 1px solid var(--line); border-radius: .42rem; min-width: 0 }
.worker summary { cursor: pointer; -webkit-tap-highlight-color: transparent; list-style: none; display: grid; grid-template-columns: minmax(0, 1.1fr) minmax(0, .75fr) minmax(0, 1fr) .85rem; align-items: center; gap: .6rem; padding: .61rem .85rem; border-radius: .38rem }
.worker summary::-webkit-details-marker { display: none }
.worker summary:hover { background: #f0f4eb }
.worker[open] summary { border-bottom: 1px solid var(--line); border-radius: .38rem .38rem 0 0; background: #edf1e7 }
.worker-name { display: grid; min-width: 0; line-height: 1.3 }
.worker-name strong { font-size: .95rem; overflow-wrap: anywhere }
.worker-name > span { color: var(--muted); font-size: .74rem; padding-top: .16rem }
.worker-tags { display: flex; gap: .28rem; flex-wrap: wrap; align-items: center }
.worker-disclosure { width: .53rem; height: .53rem; border-inline-end: 2px solid var(--green); border-bottom: 2px solid var(--green); transform: rotate(45deg); margin: -.15rem 0 0 .1rem }
.worker[open] .worker-disclosure { transform: rotate(225deg); margin-top: .2rem }
.worker-body { padding: 1rem }
.required-check { font-size: .84rem; color: var(--muted); margin-bottom: .52rem }
.required-check strong { color: var(--ink); margin-inline-start: .3rem }
.worker-notes { margin: .36rem 0 .7rem; padding: .4rem .7rem; background: #fbf4e7; font-size: .84rem }
.worker-detail-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: .7rem }
.worker-detail-grid > section { padding: .68rem .8rem .45rem; border: 1px solid var(--line); border-radius: .37rem }
.worker-detail-grid h3, .worker-notes h3 { font-size: .97rem; line-height: 1.3; margin-bottom: .2rem }
.empty { border: 1px dashed #aabdb0; border-radius: .4rem; padding: 1rem; color: var(--muted) }
.pagination { display: flex; flex-wrap: wrap; align-items: end; justify-content: space-between; gap: .7rem; margin-top: .85rem }
.page-controls { display: flex; gap: .45rem; align-items: center; font-size: .83rem }
#page-label { min-width: 6em; text-align: center }
.recovery { margin: 0; padding-inline-start: 1.7rem; }
.recovery li { padding: .72rem 0 .77rem .25rem; border-bottom: 1px solid var(--line) }
.recovery li::marker { color: var(--green); font-weight: 740; }
.recovery p { margin-top: .25rem; max-width: 65rem; color: var(--muted); font-size: .9rem }
.footer { margin-top: 3rem; padding: 1rem 0 1.5rem; border-top: 1px solid var(--line); display: flex; justify-content: space-between; flex-wrap: wrap; gap: .4rem 1rem; color: var(--muted); font-size: .8rem }
@media (max-width: 870px) {
  .wrap { width: calc(100% - 40px) }
  .mast-label { display: none }
  .hero { gap: 1.5rem }
  .worker summary { grid-template-columns: minmax(0, 1fr) minmax(0, 1fr) .85rem }
  .worker summary > .worker-tags:nth-child(3) { grid-row: 2; grid-column: 1 / span 2 }
  .worker-disclosure { grid-row: 1; grid-column: 3 }
}
@media (max-width: 640px) {
  .wrap { width: calc(100% - 32px) }
  .mast-content { gap: .52rem 1.05rem; min-height: 57px; flex-wrap: wrap; padding-block: .65rem }
  .mast nav { gap: .2rem .76rem; font-size: .83rem }
  .hero { grid-template-columns: 1fr; padding-block: 2.25rem 1.65rem; gap: 1.25rem }
  .hero h1 { font-size: clamp(3.25rem, 11vw, 4.8rem) }
  .readiness h2 { font-size: 2.35rem }
  .metrics, .metrics.four { grid-template-columns: repeat(2, minmax(0, 1fr)) }
  .metrics > div:nth-child(odd) { border-inline-start: 0 }
  .metrics > div:nth-child(n+3) { border-top: 1px solid var(--line) }
  .metrics:not(.four) > div:last-child { grid-column: span 2 }
  .section-heading, .signal-grid, .worker-detail-grid, .incident-summary { grid-template-columns: 1fr }
  .section-heading { gap: .55rem }
  .incident-summary { gap: .6rem; padding: .7rem .95rem }
  .incident-summary .quiet { padding-inline-start: 0; border-inline-start: 0; padding-top: .58rem; border-top: 1px solid var(--line) }
  .filters { grid-template-columns: repeat(2, minmax(0, 1fr)); padding: .64rem }
  .filters .field:first-child { grid-column: span 2 }
  .filters button { grid-column: span 2; justify-self: start }
  input, select, button { font-size: 1.067rem }
  .worker summary { grid-template-columns: minmax(0, 1fr) .85rem; gap: .35rem; padding: .61rem .68rem }
  .worker summary > .worker-tags, .worker summary > .worker-tags:nth-child(3) { grid-row: auto; grid-column: 1 }
  .worker-disclosure { grid-column: 2 }
  .worker-body { padding: .72rem }
}
@media print {
  .mast nav, .filters, .pagination, .footer a, .snapshot-age { display: none }
  :root, .mast, .readiness { color: #121212; background: white }
  .readiness .facts dt, .readiness .facts dd, .readiness time, .readiness-kicker, .readiness.attention .readiness-kicker { color: #121212 }
  .wrap { width: 100% }
  .hero { padding-block: 1.3rem; gap: 1rem }
  .chapter { margin-top: 1.4rem; padding-top: 1rem }
}
`;
