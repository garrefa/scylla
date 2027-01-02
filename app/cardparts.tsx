"use client";
// The card window, and the process view on the back of a working card.
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { Proc } from "../lib/procs";
import { sortProcs, type SortKey } from "../lib/procsort";
import { createPortal } from "react-dom";
import { Icon } from "./parts";

/** A card's body in a window that almost fills the page. Escape or the close button closes it. */
export function CardModal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
    return () => d?.close();
  }, []);
  // in <body>, not in the card: when the list reorders, React moves the card, and a moved dialog stops being modal and loses its scroll
  return createPortal(
    <dialog ref={ref} className="modal card-modal" aria-label={title} onClose={onClose} data-motion="fade">
      <div className="modal-head">
        <h2>{title}</h2>
        <button type="button" className="icon-btn" onClick={() => ref.current?.close()} aria-label="Close" title="Close">
          <Icon name="x" />
        </button>
      </div>
      {children}
    </dialog>,
    document.body,
  );
}

export function bytes(n: number | null): string {
  if (n === null) return "–";
  const u = ["B", "KB", "MB", "GB", "TB"];
  let i = 0;
  while (n >= 1024 && i < u.length - 1) (n /= 1024), i++;
  return `${i ? n.toFixed(n < 10 ? 1 : 0) : Math.round(n)} ${u[i]}`;
}

const sum = (ps: Proc[], k: "read" | "written" | "netIn" | "netOut") => (ps.some((p) => p[k] !== null) ? ps.reduce((t, p) => t + (p[k] ?? 0), 0) : null);
const SHOWN = 12;

/** The process view's shape while the first read is on its way (APP-GUIDE "Loading skeleton"): the heading, six totals and three tiles. */
function ProcBones() {
  return (
    <div className="procbones skel" aria-busy="true">
      <span className="sr-only">Loading processes…</span>
      <h3 aria-hidden="true"><i className="bone" style={{ width: "9rem" }} /></h3>
      <div className="stats" aria-hidden="true">
        {[3.5, 4.5, 4.5, 4.5, 4, 4].map((w, i) => (
          <div key={i} className="stat"><b><i className="bone big" style={{ width: `${w}rem` }} /></b><span><i className="bone small" style={{ width: "4.5rem" }} /></span></div>
        ))}
      </div>
      <ul className="ptiles" aria-hidden="true">
        {[5, 4, 4.5].map((w, i) => (
          <li key={i} className="ptile">
            <div className="ptile-head"><i className="bone" style={{ width: `${w}rem` }} /><i className="bone small" style={{ width: "4rem" }} /></div>
            <div className="pfacts">
              {[0, 1, 2, 3].map((j) => <div key={j}><i className="bone small" style={{ width: "4.5rem" }} /><i className="bone" style={{ width: "5.5rem" }} /></div>)}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** In an open working card: what its session runs now, read every 2 seconds. Disk and network are totals since each process started. */
export function ProcView({ session, apiKey }: { session: string; apiKey: string }) {
  const [procs, setProcs] = useState<Proc[] | null>(null);
  const [err, setErr] = useState("");
  const [order, setOrder] = useState<SortKey>("cpu");
  useEffect(() => {
    let off = false;
    const load = () =>
      fetch(`/api/procs/${session}`, { headers: { "X-Dashboard-Key": apiKey } })
        .then(async (r) => {
          if (off) return;
          if (!r.ok) return setErr(r.status === 403 ? "Wrong or missing key." : "Could not read the processes.");
          setErr("");
          setProcs((await r.json()).procs);
        })
        .catch(() => !off && setErr("Could not reach the dashboard."));
    load();
    const t = setInterval(load, 2000);
    return () => {
      off = true;
      clearInterval(t);
    };
  }, [session, apiKey]);
  const cpu = procs?.reduce((t, p) => t + p.cpu, 0) ?? 0;
  const mem = procs?.reduce((t, p) => t + p.mem, 0) ?? 0;
  const totals = procs?.length
    ? ([
        ["cpu", "CPU", `${cpu.toFixed(1)}%`],
        ["mem", "Memory", bytes(mem)],
        ["read", "Disk read", bytes(sum(procs, "read"))],
        ["written", "Disk written", bytes(sum(procs, "written"))],
        ["netIn", "Network in", bytes(sum(procs, "netIn"))],
        ["netOut", "Network out", bytes(sum(procs, "netOut"))],
      ] as const)
    : [];
  return (
    <section className="procs" aria-label="Processes">
      {procs ? <h3 data-motion="fade">{procs.length ? `${procs.length} process${procs.length === 1 ? "" : "es"} running` : "Nothing running"}</h3> : err && <h3>Processes</h3>}
      {err && <p className="warn" role="alert"><Icon name="warning" />{err}</p>}
      {!procs && !err && <ProcBones />}
      {!!procs?.length && (
        <>
          <div className="stats" data-motion="fade" aria-label="Totals. Select one to sort the processes by it, highest first">
            {totals.map(([key, label, value]) => (
              <button key={key} type="button" className="stat" aria-pressed={order === key} title={`Sort by ${label.toLowerCase()}, highest first`} onClick={() => setOrder(key)}>
                <b>{value}</b>
                <span>{label}{order === key && <Icon name="down" />}</span>
              </button>
            ))}
          </div>
          <ul className="ptiles" data-motion="fade">
            {sortProcs(procs, order).slice(0, SHOWN).map((p) => (
              <li key={p.pid} className="ptile" title={p.command}>
                <div className="ptile-head">
                  <b>{p.name || p.command.split(" ")[0]}</b>
                  <span>pid {p.pid}</span>
                </div>
                <dl className="pfacts">
                  <div><dt>CPU</dt><dd>{p.cpu.toFixed(1)}%</dd></div>
                  <div><dt>Memory</dt><dd>{bytes(p.mem)}</dd></div>
                  <div><dt>Disk read / written</dt><dd>{bytes(p.read)} / {bytes(p.written)}</dd></div>
                  <div><dt>Network in / out</dt><dd>{bytes(p.netIn)} / {bytes(p.netOut)}</dd></div>
                </dl>
              </li>
            ))}
          </ul>
          {procs.length > SHOWN && <p className="meta"><span>and {procs.length - SHOWN} more</span></p>}
        </>
      )}
    </section>
  );
}
