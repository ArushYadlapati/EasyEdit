"use client";

import { Check, Pause, Play, Plus } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { IconButton } from "@/components/ui/icon-button";
import { Segmented } from "@/components/ui/segmented";
import { Select } from "@/components/ui/select";
import { TextInput } from "@/components/ui/text-input";
import type { AssetView } from "@/lib/media/types";
import { addStock, searchStock, type StockAdded, type StockSearch } from "@/lib/stock/client";
import { NO_SOURCE, SOURCE_NAMES, STOCK_MESSAGES, type StockItem, type StockKind, type StockSource } from "@/lib/stock/types";

const KINDS: { value: StockKind; label: string }[] = [
  { value: "video", label: "Videos" },
  { value: "image", label: "Photos" },
  { value: "music", label: "Music" },
  { value: "sound", label: "Sound effects" },
];
const PLACEHOLDER: Record<StockKind, string> = {
  video: "robot arm, city at night, ocean…",
  image: "mountains, workshop, team…",
  music: "upbeat, calm piano, lo-fi…",
  sound: "whoosh, click, applause…",
};
const ALL = "all";
const length = (seconds: number) => {
  const whole = Math.round(seconds);
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
};
// Where a result is from, and its licence when the source's own name is not it.
const sourceLine = (item: StockItem) => (item.license === SOURCE_NAMES[item.source] ? item.license : `${SOURCE_NAMES[item.source]} · ${item.license}`);

type Found = { items: StockItem[]; more: boolean; page: number; sources: StockSource[] };
type Getting = { state: "getting" | "added" } | { state: "failed"; message: string };
export type StockDeps = {
  search(kind: StockKind, query: string, page: number, source: StockSource | null, signal?: AbortSignal): Promise<StockSearch>;
  add(item: StockItem): Promise<StockAdded>;
};

// The stock library: free videos, photos, music and sound effects from every source this server can use, mixed
// together, or from the one picked in Source. A search shows a grid (videos and photos) or a list to listen to (music
// and sound effects); Add has the server put the file into the space's library, and the new entry is handed to
// onAdded. The dialog stays open, so several can be added. Opened, it shows what each source has until something is
// searched for. A tab whose sources this server has no key for says so.
export function StockDialog({ open, onClose, onAdded, spaceId, deps }: { open: boolean; onClose(): void; onAdded(asset: AssetView): void; spaceId: string; deps?: StockDeps }) {
  const real: StockDeps = { search: searchStock, add: (item) => addStock(spaceId, item) };
  const use = deps ?? real;
  const [kind, setKind] = useState<StockKind>("video");
  const [source, setSource] = useState<StockSource | null>(null);
  const [available, setAvailable] = useState<Partial<Record<StockKind, StockSource[]>>>({}); // each tab's sources, from its last search of all
  const [words, setWords] = useState("");
  const [asked, setAsked] = useState(""); // the words of the search on screen
  const [found, setFound] = useState<Found | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [getting, setGetting] = useState<Record<string, Getting>>({});
  const [playing, setPlaying] = useState<string | null>(null);
  const player = useRef<HTMLAudioElement | null>(null);
  const run = useRef<AbortController | null>(null);

  // A search's answer onto the screen. page 1 replaces the list; a later page adds to it.
  function show(answer: StockSearch, nextKind: StockKind, nextSource: StockSource | null, page: number) {
    setBusy(false);
    if (!answer.ok) return setProblem(answer.message);
    const { items, more, sources } = answer.result;
    if (nextSource === null) setAvailable((all) => ({ ...all, [nextKind]: sources }));
    setProblem(null);
    setFound((before) => ({
      items: page === 1 || !before ? items : [...before.items, ...items.filter((item) => !before.items.some((had) => had.id === item.id))],
      more,
      page,
      sources,
    }));
  }
  // One search at a time: a new one drops the one before it.
  function ask(nextKind: StockKind, query: string, page: number, nextSource: StockSource | null): Promise<void> {
    run.current?.abort();
    const mine = (run.current = new AbortController());
    return use.search(nextKind, query, page, nextSource, mine.signal).then((answer) => {
      if (!mine.signal.aborted) show(answer, nextKind, nextSource, page);
    });
  }
  function search(nextKind: StockKind, query: string, page: number, nextSource: StockSource | null) {
    setBusy(true);
    setProblem(null);
    void ask(nextKind, query, page, nextSource);
  }
  function stopListening() {
    player.current?.pause();
    setPlaying(null);
  }

  // Opening shows what the sources have (or the last search again). Nothing is set here before the answer comes.
  useEffect(() => {
    if (!open) return;
    void ask(kind, asked, 1, source);
    const audio = player.current;
    return () => {
      run.current?.abort();
      audio?.pause();
    };
    // Only opening asks: a change of tab or source and a sent search ask from their own handlers.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    setAsked(words.trim());
    search(kind, words.trim(), 1, source);
  }

  async function add(item: StockItem) {
    setGetting((all) => ({ ...all, [item.id]: { state: "getting" } }));
    const added = await use.add(item);
    setGetting((all) => ({ ...all, [item.id]: added.ok ? { state: "added" } : { state: "failed", message: added.message } }));
    if (added.ok) onAdded(added.asset);
  }

  function listen(item: StockItem) {
    const audio = player.current;
    if (!audio || !item.preview) return;
    if (playing === item.id) return stopListening();
    audio.src = item.preview;
    setPlaying(item.id);
    void audio.play().catch(() => setPlaying(null));
  }

  const sources = available[kind] ?? [];
  const visual = kind === "video" || kind === "image";
  // Nothing to search here: this server has no key for any source of this tab.
  const unset = found !== null && !problem && found.sources.length === 0;
  const status = problem ?? (!found ? "Searching…" : unset ? NO_SOURCE[kind] : found.items.length === 0 ? STOCK_MESSAGES.none : asked ? `Results for “${asked}”` : "Popular now");

  function addButton(item: StockItem) {
    const now = getting[item.id];
    const what = item.kind === "video" ? "video" : item.kind === "image" ? "photo" : kind === "music" ? "music" : "sound";
    return (
      <Button aria-label={`Add the ${what} “${item.title}” by ${item.by} to the library`} disabled={now?.state === "getting" || now?.state === "added"} onClick={() => void add(item)}>
        {now?.state === "added" ? <Check /> : <Plus />}
        {now?.state === "getting" ? "Adding…" : now?.state === "added" ? "Added" : now?.state === "failed" ? "Try again" : "Add"}
      </Button>
    );
  }
  const failure = (item: StockItem) => {
    const now = getting[item.id];
    return now?.state === "failed" ? (
      <p role="alert" className="text-xs text-ed-danger">
        {now.message}
      </p>
    ) : null;
  };
  const maker = (item: StockItem) =>
    item.byUrl ? (
      <a className="hover:underline" href={item.byUrl} target="_blank" rel="noreferrer noopener">
        {item.by}
      </a>
    ) : (
      item.by
    );

  return (
    <Dialog
      title="Stock library"
      open={open}
      onClose={() => {
        stopListening();
        onClose();
      }}
      size="lg"
      bar={
        <form className="flex flex-col gap-2" role="search" onSubmit={onSubmit}>
          <Segmented
            label="Kind"
            value={kind}
            options={KINDS}
            onChange={(value) => {
              stopListening();
              setKind(value);
              setSource(null);
              setFound(null);
              search(value, asked, 1, null);
            }}
          />
          <div className="flex flex-wrap items-center gap-2">
            <TextInput data-autofocus aria-label="Search the stock library" className="min-w-0 flex-1" placeholder={PLACEHOLDER[kind]} maxLength={100} value={words} onChange={(event) => setWords(event.target.value)} />
            <Select
              aria-label="Source"
              className="w-40"
              value={source ?? ALL}
              disabled={sources.length < 2}
              onChange={(event) => {
                const next = event.target.value === ALL ? null : (event.target.value as StockSource);
                setSource(next);
                setFound(null);
                search(kind, asked, 1, next);
              }}
            >
              <option value={ALL}>All sources</option>
              {sources.map((s) => (
                <option key={s} value={s}>
                  {SOURCE_NAMES[s]}
                </option>
              ))}
            </Select>
            <Button type="submit" variant="primary" disabled={busy}>
              Search
            </Button>
          </div>
        </form>
      }
      footer={
        <p className="mr-auto text-[13px] leading-5 text-ed-muted">
          Free to use. Each result says where it&apos;s from and its licence; a CC BY one needs its credit in your video&apos;s description (the
          library&apos;s name for it keeps who made it). A file you add goes into this space&apos;s library.
        </p>
      }
    >
      <div className="flex flex-col gap-3">
        <p role="status" className="text-ed-muted">
          {status}
        </p>
        {/* One player for the list's previews; it never shows. */}
        <audio ref={player} preload="none" onEnded={() => setPlaying(null)} className="hidden" />
        {found && found.items.length > 0 && visual && (
          <ul className="grid grid-cols-[repeat(auto-fill,minmax(180px,1fr))] gap-3">
            {found.items.map((item) => (
              <li key={item.id} className="flex min-w-0 flex-col gap-1">
                <div className="relative aspect-video overflow-hidden rounded-md bg-ed-bg">
                  {/* The source is told nothing about the page that shows its picture. */}
                  {/* eslint-disable-next-line @next/next/no-img-element -- a small picture on the source's own servers; next/image would fetch it through ours. */}
                  {item.thumb && <img src={item.thumb} alt="" loading="lazy" referrerPolicy="no-referrer" draggable={false} className="size-full object-cover" />}
                  {item.seconds !== null && <span className="absolute right-1 bottom-1 rounded bg-black/70 px-1 text-xs text-white tabular-nums">{length(item.seconds)}</span>}
                  <span className="absolute top-1 left-1 rounded bg-black/70 px-1 text-[11px] leading-4 text-white">{sourceLine(item)}</span>
                </div>
                <div className="flex min-w-0 items-center gap-2">
                  <span className="min-w-0 flex-1 truncate text-xs text-ed-muted">{maker(item)}</span>
                  {addButton(item)}
                </div>
                {failure(item)}
              </li>
            ))}
          </ul>
        )}
        {found && found.items.length > 0 && !visual && (
          <ul className="flex flex-col divide-y divide-ed-line">
            {found.items.map((item) => (
              <li key={item.id} className="flex min-w-0 flex-col gap-1 py-2">
                <div className="flex min-w-0 items-center gap-2">
                  {item.preview ? (
                    <IconButton label={playing === item.id ? `Stop “${item.title}”` : `Listen to “${item.title}”`} onClick={() => listen(item)}>
                      {playing === item.id ? <Pause /> : <Play />}
                    </IconButton>
                  ) : (
                    <span className="size-7 shrink-0" aria-hidden />
                  )}
                  <div className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate text-sm text-ed-text">{item.title}</span>
                    <span className="truncate text-xs text-ed-muted">
                      {maker(item)} · {sourceLine(item)}
                    </span>
                  </div>
                  {item.seconds !== null && <span className="shrink-0 text-xs text-ed-muted tabular-nums">{length(item.seconds)}</span>}
                  {addButton(item)}
                </div>
                {failure(item)}
              </li>
            ))}
          </ul>
        )}
        {found?.more && (
          <Button className="self-center" disabled={busy} onClick={() => search(kind, asked, found.page + 1, source)}>
            {busy ? "Loading…" : "Show more"}
          </Button>
        )}
      </div>
    </Dialog>
  );
}
