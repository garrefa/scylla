"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import type { PrState } from "../lib/releases";
import type { Info } from "../lib/sessioninfo";
import { appOf, linkName } from "../lib/links";
import { answerText, type Draft, editDraft, isSet, NUDGE, questionsOf } from "../lib/questions";
import { ago, isAnswered } from "../lib/notices";
import { groupCards, type Parents, type Row } from "../lib/parents";
import type { Card } from "../lib/store";
import { useFeed } from "./notices";
import { CardModal, ProcView } from "./cardparts";
import { WidgetGrid } from "./widgetgrid";
import { menu } from "../menu/items";
import { Background, Blocks, Commands, Context, CopyScope, Icon, Nav, Questions, Rich, ThemeSwitch, selecting } from "./parts";
import { AnswerBox, useDecisionDictation } from "./voice";

type Col = "waiting" | "working" | "done";
const COLS: { id: Col; title: string; empty: string }[] = [
  { id: "working", title: "Working", empty: "No session is working." },
  { id: "waiting", title: "Needs you", empty: "" },
  { id: "done", title: "Done", empty: "Nothing finished yet." },
];
const KEY = "dashboard-key";
const WS = "dashboard-workspace";
const DRAFTS = "dashboard-drafts";
const GROUP = "dashboard-group";
// drafts belong to a question's text, so a rewritten card never shows an answer to another question
const draftKey = (session: string, question: string) => `${session}|${question}`;

// an answered card moves to Working at once; the session rewrites it when it has read the answer
const col = (c: Card): Col => (c.status === "waiting" ? (isAnswered(c) ? "working" : "waiting") : c.status === "working" ? "working" : "done");

// shortcut: issues are in the oddh Linear workspace; read the tracker from the card when another project uses a different one
function issueHref(c: Card): string | null {
  if (!c.issue) return null;
  const own = (c.links ?? []).find((l) => l.url.includes(`/issue/${c.issue}`));
  if (own) return href(own.url);
  return /^[A-Z][A-Z0-9]*-\d+$/.test(c.issue) ? `https://linear.app/oddh/issue/${c.issue}` : null;
}

// shortcut: relative card links point at the decision-docs server on port 8790 (the oh-vekt0r folder); upgrade when another project serves its own pages
function href(url: string): string | null {
  try {
    const u = new URL(url, `${location.protocol}//${location.hostname}:8790/board/`);
    return u.protocol === "http:" || u.protocol === "https:" ? u.href : null;
  } catch {
    return null;
  }
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

// CLI fills these when the session leaves needs empty
const genericNeeds = (needs?: string) => !needs || /^\d+ questions for you$/.test(needs) || needs === "Answer the decision page";

// one question: the question. several, or a decision page: a real summary, else the work title
function windowTitle(c: Card, waiting: boolean, questionCount: number): string {
  if (!waiting) return c.title || c.session;
  if (questionCount > 1 || c.decision) return genericNeeds(c.needs) ? c.title || c.needs || c.session : c.needs!;
  return c.needs || c.title || c.session;
}

export default function Page() {
  const { cards: feed, loaded, live } = useFeed();
  const [target, setTarget] = useState(""); // the card a notification points at, until it's open and in view
  const [key, setKey] = useState("");
  const [editing, setEditing] = useState(false);
  const [ws, setWs] = useState("all");
  const [grouped, setGrouped] = useState(false); // sub-issue cards under their parent's card
  const [parents, setParents] = useState<Parents>({});
  const [parentsErr, setParentsErr] = useState("");
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [sending, setSending] = useState<Record<string, boolean>>({});
  const [dismissing, setDismissing] = useState(false);
  const [dismissErr, setDismissErr] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [now, setNow] = useState(() => Date.now());
  const [prs, setPrs] = useState<Record<string, PrState>>({});
  const [alerts, setAlerts] = useState<Record<string, string[]>>({}); // why a card's work is stuck
  const [info, setInfo] = useState<Record<string, Info>>({}); // what each card's session is doing
  // a card files under its session's repository when that is known, else under the workspace it was saved with
  const cards = useMemo(() => feed.map((c) => (info[c.session]?.project ? { ...c, workspace: info[c.session].project! } : c)), [feed, info]);
  const [expanded, setExpanded] = useState<Record<string, string | null>>({}); // the column and version a card was opened in; a move or a rewrite closes it
  const docDialog = useRef<HTMLDialogElement>(null);
  const docFrame = useRef<HTMLIFrameElement>(null);
  const [doc, setDoc] = useState<{ session: string; title: string; src: string } | null>(null); // the decision page open in the full-screen window
  const [docErr, setDocErr] = useState("");
  useDecisionDictation(docFrame, !!doc);

  useEffect(() => {
    const m = location.hash.match(/k=([\w-]+)/);
    if (m) {
      localStorage.setItem(KEY, m[1]);
      history.replaceState(null, "", location.pathname + location.search); // keep the key out of the address bar
    }
    setKey(localStorage.getItem(KEY) ?? "");
    setWs(new URLSearchParams(location.search).get("workspace") || localStorage.getItem(WS) || "all");
    setGrouped(localStorage.getItem(GROUP) === "on");
    try {
      setDrafts(JSON.parse(localStorage.getItem(DRAFTS) ?? "{}"));
    } catch {}
    const toCard = () => {
      const c = location.hash.match(/^#card=([a-z0-9-]+)$/);
      if (!c) return;
      setTarget(c[1]);
      history.replaceState(null, "", location.pathname + location.search); // so the same notification works again
    };
    toCard();
    addEventListener("hashchange", toCard);
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => {
      removeEventListener("hashchange", toCard);
      clearInterval(t);
    };
  }, []);


  // release tags: checked after cards change and every minute (the server caches GitLab answers)
  const prKey = cards.flatMap((c) => (c.links ?? []).map((l) => l.url)).join(" ");
  useEffect(() => {
    let off = false;
    const load = () => fetch("/api/releases").then((r) => r.json()).then((p) => {
          if (off) return;
          setPrs(p.states);
          setAlerts(p.stuck);
          setInfo(p.info ?? {});
        }).catch(() => {});
    const t = setTimeout(load, 0);
    const i = setInterval(load, 60_000);
    return () => {
      off = true;
      clearTimeout(t);
      clearInterval(i);
    };
  }, [prKey]);

  const issueKey = [...new Set(feed.map((c) => c.issue))].sort().join(" ");
  useEffect(() => {
    if (!grouped || !loaded) return;
    let off = false;
    const load = () =>
      fetch("/api/parents")
        .then((r) => r.json())
        .then((p) => {
          if (off) return;
          setParents(p.parents);
          setParentsErr(p.error ?? "");
        })
        .catch(() => !off && setParentsErr("the dashboard did not answer"));
    load();
    const i = setInterval(load, 5 * 60_000); // as long as the server keeps an answer
    return () => {
      off = true;
      clearInterval(i);
    };
  }, [grouped, loaded, issueKey]);

  const workspaces = useMemo(() => {
    const m = new Map<string, number>();
    for (const c of cards) {
      const w = c.workspace || "other";
      m.set(w, (m.get(w) ?? 0) + (col(c) === "waiting" ? 1 : 0));
    }
    return [...m].sort((a, b) => a[0].localeCompare(b[0]));
  }, [cards]);
  // a remembered workspace with no cards left would hide everything, and its chip is gone, so show all
  useEffect(() => {
    if (loaded && ws !== "all" && !workspaces.some(([w]) => w === ws)) setWs("all");
  }, [loaded, ws, workspaces]);

  const shown = cards
    .filter((c) => ws === "all" || (c.workspace || "other") === ws)
    .sort((a, b) => String(b.updated).localeCompare(String(a.updated)));
  const by = (id: Col) => shown.filter((c) => col(c) === id);
  const rows = (id: Col): Row[] => (grouped ? groupCards(by(id), parents) : by(id).map((card) => ({ card, depth: 0 })));
  // one step per render: show the card's workspace, open the card, then scroll to it
  useEffect(() => {
    if (!target || !loaded) return;
    const c = cards.find((x) => x.session === target);
    if (!c) return setTarget("");
    if (ws !== "all" && (c.workspace || "other") !== ws) return setWs("all");
    const version = `${col(c)}|${c.updated}`;
    if (expanded[target] !== version) return setExpanded((x) => ({ ...x, [target]: version }));
    const card = document.getElementById(`card-${target}`);
    card?.querySelector<HTMLElement>(".head")?.focus({ preventScroll: true });
    card?.scrollIntoView({ block: "start" });
    setTarget("");
  }, [target, loaded, cards, ws, expanded]);

  const waitingAll = cards.filter((c) => col(c) === "waiting").length;

  useEffect(() => {
    document.title = (waitingAll ? `(${waitingAll}) ` : "") + "Scylla";
  }, [waitingAll]);

  function pick(w: string) {
    setWs(w);
    localStorage.setItem(WS, w);
  }

  function group() {
    setGrouped(!grouped);
    localStorage.setItem(GROUP, grouped ? "off" : "on");
  }

  // kept in this browser until sent, so a reload doesn't lose half-finished answers
  function saveDrafts(change: (d: Record<string, Draft>) => Record<string, Draft>) {
    setDrafts((d) => {
      const next = change(d);
      localStorage.setItem(DRAFTS, JSON.stringify(next));
      return next;
    });
  }

  async function send(session: string, text: string): Promise<boolean> {
    if (!text || sending[session]) return false;
    setSending((s) => ({ ...s, [session]: true }));
    setErrors((e) => ({ ...e, [session]: "" }));
    try {
      const r = await fetch(`/api/answer/${session}`, {
        method: "POST",
        headers: { "X-Dashboard-Key": key, "Content-Type": "text/plain; charset=utf-8" },
        body: text,
      });
      if (!r.ok) {
        const msg = r.status === 403 ? "Wrong or missing key. Open the address that `dashboard url` prints." : ((await r.json().catch(() => ({}))).error ?? `Error ${r.status}`);
        throw new Error(msg);
      }
      saveDrafts((d) => Object.fromEntries(Object.entries(d).filter(([k]) => !k.startsWith(`${session}|`))));
      return true;
    } catch (e) {
      setErrors((x) => ({ ...x, [session]: (e as Error).message }));
      return false;
    } finally {
      setSending((s) => ({ ...s, [session]: false }));
    }
  }

  async function dismiss(session: string) {
    setErrors((x) => ({ ...x, [session]: "" }));
    const r = await fetch(`/api/dismiss/${session}`, { method: "POST", headers: { "X-Dashboard-Key": key } }).catch(() => null);
    if (!r?.ok) setErrors((x) => ({ ...x, [session]: r?.status === 403 ? "Wrong or missing key." : "Could not dismiss." }));
    return !!r?.ok;
  }
  async function dismissAll(sessions: string[]) {
    setDismissing(true);
    setDismissErr("");
    const ok = (await Promise.all(sessions.map(dismiss))).every(Boolean);
    setDismissErr(ok ? "" : "Not all dismissed. Try again.");
    setDismissing(false);
  }

  const docPrompt = () => (docFrame.current?.contentDocument?.getElementById("page-prompt") as HTMLTextAreaElement | null)?.value.trim() ?? "";
  const docAnswered = (text: string) => /^ {3}Answer: (?!No answer yet\.$)/m.test(text);
  function openDoc(c: Card) {
    setDocErr("");
    setDoc({ session: c.session, title: c.title || c.session, src: `/docs/${c.decision!.split("/").map(encodeURIComponent).join("/")}` });
    docDialog.current?.showModal();
  }
  function closeDoc(e?: { preventDefault(): void }) {
    e?.preventDefault(); // Escape: ask first, like the close button
    if (docAnswered(docPrompt()) && !confirm("Close the decision page? Your answers on it are not saved.")) return;
    docDialog.current?.close();
    setDoc(null);
  }
  async function sendDoc() {
    if (!doc) return;
    const text = docPrompt();
    if (!docAnswered(text)) return setDocErr("Answer at least one question on the page first.");
    setDocErr("");
    if (await send(doc.session, text)) {
      docDialog.current?.close();
      setDoc(null);
    } else setDocErr("Not sent. The card shows why.");
  }

  return (
    <>
      <header className="top">
        <h1 className="brand"><a href="/" aria-current="page"><img className="logo" src="/brand/header.png" alt="Scylla" width={76} height={44} /></a></h1>
        <Nav menu={menu} />
        <span className={`status ${live}`} role="status">
          <i aria-hidden="true" />
          {live === "live" ? "Live" : live === "lost" ? "Reconnecting…" : "Connecting…"}
        </span>
        <ThemeSwitch />
      </header>

      <dialog ref={docDialog} className="modal doc" aria-labelledby="doc-title" onCancel={closeDoc}>
        <div className="modal-head">
          <h2 id="doc-title">{doc?.title}</h2>
          <div className="row">
            {docErr && <span className="err" role="alert">{docErr}</span>}
            <button className="btn" onClick={sendDoc} disabled={!key || !doc || sending[doc.session]}>
              {doc && sending[doc.session] ? "Sending…" : "Send answers"}
            </button>
            <button className="icon-btn" onClick={() => closeDoc()} aria-label="Close" title="Close">
              <Icon name="x" />
            </button>
          </div>
        </div>
        {doc && <iframe ref={docFrame} src={doc.src} title={`Decision page: ${doc.title}`} />}
      </dialog>

      <main className="page">
        <WidgetGrid apiKey={key} workspace={ws} cards={cards} editing={!!key && editing} />
        <div className="tools">
          <nav className="filters" aria-label="Workspace">
            {[["all", waitingAll] as [string, number], ...workspaces].map(([w, n]) => (
              <button key={w} className="chip" aria-pressed={ws === w} onClick={() => pick(w)}>
                {w}
                {n > 0 && <span aria-label={`${n} need you`}>{n}</span>}
              </button>
            ))}
          </nav>
          <button className="chip" aria-pressed={grouped} onClick={group}>
            <Icon name="tree" /> Group by parent
          </button>
          {key && (
            <button className="chip" aria-pressed={editing} onClick={() => setEditing((e) => !e)}>
              <Icon name={editing ? "check" : "pencil"} /> {editing ? "Done editing" : "Edit widgets"}
            </button>
          )}
        </div>
      {!key && (
        <p className="notice" role="alert">
          No key on this device, so you can read but not answer. Open the address that <code>dashboard url</code> prints.
        </p>
      )}

      {grouped && parentsErr && (
        <p className="notice" role="alert">
          Could not read parent issues from Linear, so some cards may not be grouped: {parentsErr}.
        </p>
      )}

      <div className="board">
        {COLS.map((cl) => (
          <section key={cl.id} aria-labelledby={`h-${cl.id}`}>
            <h2 id={`h-${cl.id}`}>
              {cl.title} <em className={`tag${cl.id === "waiting" && by("waiting").length ? " human" : ""}`}>{by(cl.id).length}</em>
              {cl.id === "done" && key && by("done").length > 0 && (
                <span className="donecount">
                  <span role="status">{dismissErr}</span>
                  <button type="button" className="btn quiet" title="Dismiss every card in this column" disabled={dismissing} onClick={() => dismissAll(by("done").map((c) => c.session))}>
                    {dismissing ? "Dismissing…" : "Dismiss"}
                  </button>
                </span>
              )}
            </h2>
            <div className="col">
              {!loaded && (
                <div className="colbones skel" aria-busy="true">
                  <span className="sr-only">Loading cards…</span>
                  {[80, 62, 70].map((w, i) => (
                    <div key={i} className="card" aria-hidden="true">
                      <div className="head">
                        <span><i className="bone" style={{ width: "90%" }} /><i className="bone" style={{ width: `${w - 20}%` }} /></span>
                        <i className="bone small" style={{ width: "40%" }} />
                      </div>
                    </div>
                  ))}
                </div>
              )}
              {loaded && by(cl.id).length === 0 && cl.empty && <p className="empty">{cl.empty}</p>}
              {rows(cl.id).map(({ card: c, parent, depth }) => {
                if (!c) {
                  const at = shown.find((x) => x.issue === parent!.issue); // the parent's card, when another column has it
                  return (
                    <p key={`parent-${parent!.issue}`} className="parent">
                      {parent!.issue}: {parent!.title}
                      {at && <span> · in {COLS.find((x) => x.id === col(at))!.title}</span>}
                    </p>
                  );
                }
                const st = col(c);
                const answered = isAnswered(c);
                const picked = answered && !!c.picked && String(c.picked) >= String(c.answered);
                const listening = !!c.listening && String(c.listening) >= String(c.updated);
                const stuck = answered && !picked && now - new Date(c.answered ?? "").getTime() > 15_000;
                const links = (c.links ?? []).map((l) => ({ ...l, href: href(l.url), pr: prs[l.url] })).filter((l) => l.href);
                const unreleased = st === "done" && links.some((l) => l.pr === "unreleased");
                const issue = issueHref(c);
                const version = `${st}|${c.updated}`;
                const open = expanded[c.session] === version;
                const qs = questionsOf(c);
                const runner = appOf(c.app?.id), appLink = runner?.href ?? null, appName = runner?.name ?? "the app";
                const asking = st === "waiting" && qs.length > 0;
                // a card with no questions, or one already answered, has one plain text field
                const keys = (asking ? qs.map((q) => q.question) : [""]).map((q) => draftKey(c.session, q));
                const mine = keys.map((k) => drafts[k]);
                const missing = mine.flatMap((d, i) => (isSet(d) ? [] : [i + 1]));
                const ready = missing.length < mine.length;
                const submit = () => ready && send(c.session, answerText(c.title ?? "", asking ? qs : [], mine));
                const who = c.app?.title || c.session;
                const si = info[c.session];
                const idle = st === "working" && !!si && !si.working; // a static blue dot; working, subagents included, keeps the pulsing green one
                const showProcs = st === "working" && !!key && !!c.app?.id;
                const heading = windowTitle(c, st === "waiting", qs.length);
                const more = st === "waiting";
                return (
                  <article key={c.session} id={`card-${c.session}`} className={`card ${st}${stuck ? " shake" : ""}`} data-motion="fade" style={depth ? { marginLeft: `calc(${Math.min(depth, 3)} * var(--oh-space-20))` } : undefined}>
                    <button
                      type="button"
                      className="head"
                      aria-haspopup="dialog"
                      aria-expanded={open}
                      onClick={() => !selecting() && setExpanded((x) => ({ ...x, [c.session]: open ? null : version }))}
                    >
                      <span className="line">
                        <span className={`dot ${st}${idle ? " idle" : ""}`} aria-hidden="true" />
                        {si && st === "working" && <span className="sr-only">{idle ? "Idle." : "Working."}</span>}
                        {depth > 0 && <span className="sr-only">Sub-issue of {parents[c.issue!].issue}.</span>}
                        <span className="title">{st === "waiting" && c.needs ? c.needs : c.title || c.session}</span>
                        <Icon name="chevron" />
                      </span>
                      {st === "waiting" && c.needs && <span className="q">{c.title}</span>}
                      <span className="meta">
                        <span>{c.workspace || "other"}</span>
                        {answered && !stuck && <span className="ok"><Icon name="check" />{picked ? "Answer received" : "Answered"}</span>}
                        {stuck && <span className="warn"><Icon name="warning" />Answer not picked up</span>}
                        {c.status === "waiting" && !answered && !listening && <span className="warn"><Icon name="warning" />Not listening</span>}
                        {asking && qs.length > 1 && <span>{ready ? `${qs.length - missing.length} of ${qs.length} answered` : `${qs.length} questions`}</span>}
                        {unreleased && <span>Unreleased</span>}
                        {!!si?.sessions && <span>{plural(si.sessions, "session")}</span>}
                        {!!si?.agents && <span>{plural(si.agents, "agent")}</span>}
                        {!!si?.prs && <span title={`${si.open} open of ${si.prs}`}>{si.open}/{plural(si.prs, "PR")}</span>}
                      </span>
                      {!!alerts[c.session]?.length && (
                        <span className="meta">
                          {alerts[c.session].map((a) => <span key={a} className="warn"><Icon name="warning" />{a}</span>)}
                        </span>
                      )}
                    </button>
                    {c.decision && st === "waiting" && (
                      <button type="button" className="btn quiet docbtn" onClick={() => openDoc(c)} aria-haspopup="dialog">
                        Open the decision page
                      </button>
                    )}
                    {open && (
                      <CardModal title={heading} onClose={() => setExpanded((x) => ({ ...x, [c.session]: null }))}>
                      <CopyScope.Provider value={`${c.session}|${c.updated}`}><div className="body">
                        {st === "waiting" ? (
                          <>
                            {c.about && (
                              <section className="section">
                                <h3>Situation</h3>
                                <Blocks text={c.about} />
                              </section>
                            )}
                            {c.stops && (
                              <section className="section">
                                <h3>Where this stops</h3>
                                <Blocks text={c.stops} />
                              </section>
                            )}
                            {c.decision && (
                              <section className="section">
                                <h3>Decision page</h3>
                                <button type="button" className="btn quiet" onClick={() => openDoc(c)} aria-haspopup="dialog">
                                  Open the decision page
                                </button>
                              </section>
                            )}
                            {asking && (
                              <Questions
                                questions={qs}
                                drafts={mine}
                                id={`answer-${c.session}`}
                                onChange={(i, d) => saveDrafts((all) => editDraft(all, keys[i], d))}
                              />
                            )}
                            {!!c.commands?.length && <Commands commands={c.commands} />}
                          </>
                        ) : (
                          <>
                            {c.about && <Blocks text={c.about} />}
                            {!!c.context?.length && <Context items={c.context} />}
                            {c.needs && (
                              <div className="blocks">
                                <p>
                                  <Rich text={c.needs} />
                                </p>
                              </div>
                            )}
                            {!!c.commands?.length && <Commands commands={c.commands} />}
                            {c.background && <Background b={c.background} />}
                          </>
                        )}
                        {st === "waiting" && more && (
                          <section className="section more">
                            <h3>More</h3>
                            {!!c.context?.length && <Context items={c.context} />}
                            {c.background && <Background b={c.background} />}
                            {!!c.subsessions?.length && (
                              <ul className="subs">
                                {c.subsessions.map((s, i) => (
                                  <li key={i}>
                                    <span className={`dot ${s.status === "working" ? "working" : s.status === "waiting" ? "waiting" : "done"}`} aria-hidden="true" />
                                    <span>
                                      <b>{s.name}</b> · {s.status}
                                      {s.note && <> · {s.note}</>}
                                    </span>
                                  </li>
                                ))}
                              </ul>
                            )}
                            <div className="foot">
                              <div className="links">
                                {links.map((l, i) => (
                                  <a key={i} href={l.href!} target="_blank" rel="noopener noreferrer">
                                    {linkName(l)}
                                    {l.pr && l.pr !== "unknown" && <em className="tag">{l.pr}</em>}
                                  </a>
                                ))}
                                {issue && (
                                  <a href={issue} target="_blank" rel="noopener noreferrer">
                                    {c.issue}
                                  </a>
                                )}
                                {appLink && <a href={appLink}>Open in {appName}</a>}
                              </div>
                              <p className="meta">
                                <span>Session: {who}</span>
                                <span>{c.session}</span>
                              </p>
                            </div>
                          </section>
                        )}
                        {st !== "waiting" && (
                          <>
                            {!!c.subsessions?.length && (
                              <ul className="subs">
                                {c.subsessions.map((s, i) => (
                                  <li key={i}>
                                    <span className={`dot ${s.status === "working" ? "working" : s.status === "waiting" ? "waiting" : "done"}`} aria-hidden="true" />
                                    <span>
                                      <b>{s.name}</b> · {s.status}
                                      {s.note && <> · {s.note}</>}
                                    </span>
                                  </li>
                                ))}
                              </ul>
                            )}
                            <div className="foot">
                            <div className="links">
                              {links.map((l, i) => (
                                <a key={i} href={l.href!} target="_blank" rel="noopener noreferrer">
                                  {linkName(l)}
                                  {l.pr && l.pr !== "unknown" && <em className="tag">{l.pr}</em>}
                                </a>
                              ))}
                              {issue && (
                                <a href={issue} target="_blank" rel="noopener noreferrer">
                                  {c.issue}
                                </a>
                              )}
                              {appLink && <a href={appLink}>Open in {appName}</a>}
                            </div>
                            <p className="meta">
                              <span>Session: {who}</span>
                              <span>{c.session}</span>
                            </p>
                            </div>
                          </>
                        )}
                        {(stuck || (c.status === "waiting" && !answered && !listening)) && (
                          <p className="stuck">
                            {stuck ? "The session hasn't read your answer." : "The session isn't listening for an answer yet."} It is not running <code>dashboard wait</code>, so it needs a nudge
                            {appLink ? (
                              <>
                                : <a href={appLink}>open it in {appName}</a>.
                              </>
                            ) : (
                              "."
                            )}
                          </p>
                        )}
                        {c.status === "waiting" && (
                          <form
                            className="answer"
                            onSubmit={(e) => {
                              e.preventDefault();
                              submit();
                            }}
                            onKeyDown={(e) => {
                              if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) submit();
                            }}
                          >
                            {answered && <p className="ok"><Icon name="check" />Answer sent {ago(c.answered, now)}. The session picks it up within a few seconds.</p>}
                            {!asking && (
                              <AnswerBox
                                id={`answer-${c.session}`}
                                label={answered ? "Add to your answer" : "Your answer"}
                                placeholder={c.decision && !answered ? "Or type your answer here" : undefined}
                                value={mine[0]?.text ?? ""}
                                onChange={(text) => saveDrafts((all) => ({ ...all, [keys[0]]: { text } }))}
                              />
                            )}
                            {qs.length > 1 && ready && missing.length > 0 && (
                              <p className="warn">
                                <Icon name="warning" />
                                No answer yet for question {missing.join(", ")}. You can still send the others.
                              </p>
                            )}
                            <div className="row">
                              {errors[c.session] && (
                                <span className="err" role="alert">
                                  {errors[c.session]}
                                </span>
                              )}
                              {!answered && (
                                <button
                                  type="button"
                                  className="btn quiet"
                                  disabled={!key || sending[c.session]}
                                  title={`You already replied in ${appName}: the session is told to read your reply there`}
                                  onClick={() => confirm(`Dismiss this card? The session gets a note to read your reply in your conversation with it in ${appName}.`) && send(c.session, NUDGE)}
                                >
                                  Dismiss
                                </button>
                              )}
                              <button type="submit" className="btn" disabled={!key || sending[c.session] || !ready}>
                                {sending[c.session] ? "Sending…" : asking && qs.length > 1 ? `Send ${qs.length - missing.length} of ${qs.length} answers` : "Send answer"}
                              </button>
                            </div>
                          </form>
                        )}
                        {showProcs && <ProcView session={c.session} apiKey={key} />}
                      </div></CopyScope.Provider>
                      </CardModal>
                    )}
                  </article>
                );
              })}
            </div>
          </section>
        ))}
      </div>
      </main>
    </>
  );
}
