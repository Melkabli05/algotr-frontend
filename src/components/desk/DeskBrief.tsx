import { Button, InputGroup, Tag } from "@blueprintjs/core";
import { useMemo, useState } from "react";
import { useMarketClockQuery } from "../../api/queries";
import { percent, signedMoney, time } from "../../format";
import { exportJournalMarkdown, useJournalStore } from "../../shell/journal";
import { usePref } from "../../shell/prefs";
import { useSymbolDrawer } from "../../shell/symbolDrawer";
import { notifySuccess } from "../../toaster";
import { type BriefPositionInput, computeDeskBrief } from "./deskBriefModel";

interface DeskBriefProps {
  positions: BriefPositionInput[];
  equity: number | null | undefined;
  cash: number | null | undefined;
  openOrdersCount: number;
}

const SYMBOL_PREFIX = /^([A-Za-z]{1,6}(?:\/USD)?)\s*[:|-]\s*(.+)$/;

/**
 * Deterministic daily session brief + quick scratchpad journal on Desk.
 * Highlights best/worst mover, overweight holdings, and lets the user log dated desk notes.
 */
export function DeskBrief({ positions, equity, cash, openOrdersCount }: DeskBriefProps) {
  const clock = useMarketClockQuery();
  const openSymbol = useSymbolDrawer();
  const { theses, entries, addEntry, removeEntry } = useJournalStore();
  const [concentrationPct] = usePref<number>("desk-concentration-threshold", 15);
  const [draft, setDraft] = useState("");

  const brief = useMemo(
    () =>
      computeDeskBrief({
        positions,
        equity,
        cash,
        openOrdersCount,
        marketOpen: clock.data?.is_open ?? null,
        concentrationThreshold: Math.max(0.05, Math.min(0.5, concentrationPct / 100)),
      }),
    [positions, equity, cash, openOrdersCount, clock.data?.is_open, concentrationPct],
  );

  const hasSavedNotes = entries.length > 0 || Object.keys(theses).length > 0;

  const submitNote = () => {
    const trimmed = draft.trim();
    if (!trimmed) return;
    const match = SYMBOL_PREFIX.exec(trimmed);
    if (match?.[1] && match[2]) {
      addEntry(match[2], match[1]);
    } else {
      addEntry(trimmed);
    }
    setDraft("");
    void notifySuccess("Note saved to journal");
  };

  const handleExport = () => {
    const md = exportJournalMarkdown({ theses, entries });
    const blob = new Blob([md], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `algotr-journal-${new Date().toISOString().slice(0, 10)}.md`;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <section className="panel stack-sm" aria-labelledby="desk-brief-title">
      <div className="panel-head">
        <div className="row">
          <h2 className="panel-title m-0" id="desk-brief-title">
            Session brief
          </h2>
          {brief.sessionLabel !== "Session unknown" ? (
            <Tag minimal round intent={brief.sessionLabel === "Market open" ? "success" : "none"}>
              {brief.sessionLabel}
            </Tag>
          ) : null}
        </div>
        {hasSavedNotes ? (
          <Button small minimal icon="download" onClick={handleExport}>
            Export journal
          </Button>
        ) : null}
      </div>

      <p className="m-0">{brief.headline}</p>

      <div className="desk-brief-highlights">
        {brief.investedPct != null ? (
          <span className="muted num">
            Invested {percent(brief.investedPct, 0)}
            {brief.cashPct != null ? ` · Cash ${percent(brief.cashPct, 0)}` : ""}
          </span>
        ) : null}
        {brief.topWinner ? (
          <Button
            small
            minimal
            className="desk-brief-ticker"
            onClick={() => openSymbol(brief.topWinner?.symbol ?? "")}
          >
            <span className="muted">Leader</span> <strong>{brief.topWinner.symbol}</strong>{" "}
            <span className="gain num">{signedMoney(brief.topWinner.unrealized_pl)}</span>
          </Button>
        ) : null}
        {brief.largestDrag ? (
          <Button
            small
            minimal
            className="desk-brief-ticker"
            onClick={() => openSymbol(brief.largestDrag?.symbol ?? "")}
          >
            <span className="muted">Drag</span> <strong>{brief.largestDrag.symbol}</strong>{" "}
            <span className="loss num">{signedMoney(brief.largestDrag.unrealized_pl)}</span>
          </Button>
        ) : null}
        {brief.overweight.map((pos) => (
          <Button
            key={pos.symbol}
            small
            outlined
            intent="warning"
            onClick={() => openSymbol(pos.symbol)}
          >
            {pos.symbol} {percent(pos.weight, 1)} weight
          </Button>
        ))}
      </div>

      <div className="m3-rail-divider stack-xs">
        <form
          className="desk-journal-form"
          onSubmit={(event) => {
            event.preventDefault();
            submitNote();
          }}
        >
          <InputGroup
            fill
            leftIcon="annotation"
            placeholder="Log a note (e.g. SPUS: thesis or fill)"
            aria-label="Quick journal note"
            value={draft}
            onValueChange={setDraft}
          />
          <Button type="submit" outlined disabled={draft.trim().length === 0}>
            Log note
          </Button>
        </form>
        {entries.length > 0 ? (
          <ul className="desk-journal-list">
            {entries.slice(0, 4).map((entry) => (
              <li key={entry.id} className="desk-journal-item">
                <span className="num muted">{time(entry.createdAt)}</span>
                {entry.symbol ? (
                  <button
                    type="button"
                    className="desk-journal-symbol"
                    onClick={() => openSymbol(entry.symbol ?? "")}
                  >
                    {entry.symbol}
                  </button>
                ) : null}
                <span className="grow">{entry.text}</span>
                <Button
                  small
                  minimal
                  icon="cross"
                  aria-label="Delete journal note"
                  onClick={() => removeEntry(entry.id)}
                />
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    </section>
  );
}
