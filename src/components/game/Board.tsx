"use client";

import { memo, useEffect, useRef, type MouseEvent } from "react";

type CellState = "free" | "sold" | "mine" | "pending";

const Cell = memo(function Cell({
  n,
  owner,
  state,
  win,
}: {
  n: number;
  owner?: string;
  state: CellState;
  win: boolean;
}) {
  return (
    <button
      type="button"
      className="cell"
      data-cell={n}
      data-state={state}
      data-win={win || undefined}
      title={owner ? `Kare ${n} · ${owner}` : `Kare ${n}`}
      aria-label={owner ? `Kare ${n}, ${owner}` : `Kare ${n}, boş`}
    >
      <span className="cell-num">{n}</span>
      {owner && <span className="cell-owner">{owner}</span>}
    </button>
  );
});

type BoardProps = {
  /** "page": 5 columns that flow down with the page. "zoom": fixed scroll area. "fit": every square in the available space. */
  mode: "page" | "zoom" | "fit";
  /** Number of squares on this round's table (dynamic capacity, 1..capacity). */
  capacity: number;
  owners: ReadonlyMap<number, string>;
  myName: string | null;
  pending: ReadonlySet<number>;
  winningCell: number | null;
  locked: boolean;
  onPick: (cell: number) => void;
};

export const Board = memo(function Board({
  mode,
  capacity,
  owners,
  myName,
  pending,
  winningCell,
  locked,
  onPick,
}: BoardProps) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const pageRef = useRef<HTMLDivElement>(null);

  // Bring the winning square into view. The page board scrolls the page itself.
  useEffect(() => {
    const box = scrollRef.current;
    if (!winningCell) return;
    if (mode === "page") {
      const cell = pageRef.current?.querySelector<HTMLElement>(`[data-cell="${winningCell}"]`);
      cell?.scrollIntoView({ block: "center", behavior: "smooth" });
      return;
    }
    if (!box) return;
    const cell = box.querySelector<HTMLElement>(`[data-cell="${winningCell}"]`);
    if (!cell) return;
    box.scrollTo({
      left: cell.offsetLeft - box.clientWidth / 2 + cell.offsetWidth / 2,
      top: cell.offsetTop - box.clientHeight / 2 + cell.offsetHeight / 2,
      behavior: "smooth",
    });
  }, [winningCell, mode]);

  function handleClick(event: MouseEvent) {
    const target = (event.target as HTMLElement).closest<HTMLElement>("[data-cell]");
    if (target) onPick(Number(target.dataset.cell));
  }

  const cells = [];
  for (let n = 1; n <= capacity; n++) {
    const owner = owners.get(n);
    const state: CellState = owner
      ? owner === myName
        ? "mine"
        : "sold"
      : pending.has(n)
        ? "pending"
        : "free";
    cells.push(<Cell key={n} n={n} owner={owner} state={state} win={winningCell === n} />);
  }

  const grid = (
    <div className={`board board-${mode}`} data-locked={locked || undefined} onClick={handleClick}>
      {cells}
    </div>
  );

  if (mode === "page") return <div ref={pageRef}>{grid}</div>;
  if (mode === "fit") return grid;
  return (
    <div ref={scrollRef} className="relative max-h-[66vh] min-h-[340px] overflow-auto p-2">
      {grid}
    </div>
  );
});
