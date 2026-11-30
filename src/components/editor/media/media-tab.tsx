"use client";

import { Images, Upload } from "lucide-react";
import { useCallback, useEffect, useId, useRef, useState, type DragEvent, type FormEvent, type HTMLAttributes } from "react";
import { useShallow } from "zustand/react/shallow";
import { Button } from "@/components/ui/button";
import { linkButtonClass } from "@/components/ui/button-class";
import { cx } from "@/components/ui/cx";
import { Dialog } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Segmented } from "@/components/ui/segmented";
import { TextInput } from "@/components/ui/text-input";
import { carriesFiles } from "@/lib/editor/media-drop";
import { LIMITS } from "@/lib/limits";
import type { MediaFailure, MediaResult } from "@/lib/media/api";
import { visibleAssets } from "@/lib/media/library-store";
import { MEDIA_MESSAGES } from "@/lib/media/messages";
import { STORAGE_MESSAGES, type StorageCard, storageCard, storageSettingsPath } from "@/lib/storage/messages";
import { isLocalFile, type AssetKind, type AssetView, type UploadItem } from "@/lib/media/types";
import { useEditor, useEditorStore } from "../context";
import { LeaveLink } from "../leave-link";
import { AssetTile, type AssetAction, type WatchView } from "./asset-tile";
import { SourceMonitor } from "./source-monitor";
import { StockDialog } from "./stock-dialog";
import { canPickFolder, pickFolder } from "./folder-memory";
import { type StorageSetup, keepsLocalFolder, useLibrary, useLocalFolder, useMedia, useMediaDropState, useMediaSpace } from "./media-context";
import { UploadRow } from "./upload-row";
import { RecordButtons } from "./voiceover-button";

const ACCEPT = ".mp4,.m4v,.mov,.webm,.jpg,.jpeg,.png,.webp,.mp3,.m4a,.wav,.aac";

const KINDS: { value: AssetKind | "all"; label: string }[] = [
  { value: "all", label: "All" },
  { value: "video", label: "Video" },
  { value: "image", label: "Images" },
  { value: "audio", label: "Audio" },
];

// A finished upload with nothing to say is not shown. The queue keeps it; nothing dismisses it.
const shownUpload = (item: UploadItem) => item.stage !== "done" || item.message !== null;

// What a change the server did not make reads as, in the server's words when it gave some.
function refusalOf(answer: MediaFailure): string {
  if (answer.message !== "") return answer.message;
  return answer.kind === "network" ? MEDIA_MESSAGES.noAnswer : MEDIA_MESSAGES.tryAgain;
}

// Whether a drag carries files from the computer, and not text or a clip of this page.
const draggingFiles = (event: DragEvent) => carriesFiles([...(event.dataTransfer?.types ?? [])]);

// One IntersectionObserver for the rows of the tab's scrolling panel, so that a row reads its still picture only
// once it has been scrolled into view. Without one, every row counts as in view.
function useRowsInView() {
  const scroller = useRef<HTMLDivElement>(null);
  const watched = useRef(new Map<Element, (inView: boolean) => void>());
  const observer = useRef<IntersectionObserver | null>(null);

  useEffect(() => {
    if (typeof IntersectionObserver === "undefined") return;
    const rows = watched.current;
    const seen = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) rows.get(entry.target)?.(entry.isIntersecting);
      },
      { root: scroller.current },
    );
    observer.current = seen;
    for (const row of rows.keys()) seen.observe(row); // rows that came before the observer
    return () => {
      seen.disconnect();
      observer.current = null;
    };
  }, []);

  const watch = useCallback<WatchView>((element, onChange) => {
    if (typeof IntersectionObserver === "undefined") {
      onChange(true);
      return () => {};
    }
    watched.current.set(element, onChange);
    observer.current?.observe(element);
    return () => {
      watched.current.delete(element);
      observer.current?.unobserve(element);
    };
  }, []);

  return { scroller, watch };
}

export type PanelProps = Pick<HTMLAttributes<HTMLDivElement>, "id" | "role" | "aria-labelledby">;

type MediaTabProps = {
  panel: PanelProps; // the tab panel's id, role and label, from the left panel
  onAdd?: (asset: AssetView) => void; // a row's click
};

// The Media tab of the left panel: upload, the uploads under way, search and the library. The whole tab takes
// dropped files.
export function MediaTab({ panel, onAdd }: MediaTabProps) {
  const { library, queue, local } = useMedia();
  const { spaceId, storageReady, storageProblem, storageSetup, stock } = useMediaSpace();
  const [stockOpen, setStockOpen] = useState(false);
  const store = useEditorStore();
  const canEdit = useEditor((s) => s.canEdit);
  const { loaded, setUp, problem, query, kind, uploadEvent } = useLibrary(
    useShallow((s) => ({ loaded: s.loaded, setUp: s.setUp, problem: s.problem, query: s.query, kind: s.kind, uploadEvent: s.uploadEvent })),
  );
  const uploads = useLibrary(useShallow((s) => s.uploads.filter(shownUpload)));
  const assets = useLibrary(useShallow(visibleAssets));
  const hasAny = useLibrary((s) => Object.values(s.assets).some((asset) => asset.status === "ready" && !asset.removed));
  // A team whose Google connection broke still lists and plays what its reader can read; only uploads stop. A personal
  // space's broken connection is the only way to read its Drive, so there the card stands alone.
  const readsWhileBroken = !storageReady && storageProblem === "broken" && storageSetup?.kind === "team";
  // A media folder on this computer is storage of its own: with one open, files are taken and the library is listed
  // whatever the space's Drive is. Only a Personal space has one: in a team it is not offered, and a folder that is
  // somehow open counts for nothing.
  const folderAllowed = keepsLocalFolder(storageSetup?.kind);
  const { state: folderState } = useLocalFolder();
  const localReady = folderAllowed && folderState === "ready";
  const listed = storageReady || readsWhileBroken || localReady;
  const canUpload = canEdit && ((setUp && storageReady) || localReady);
  // Stock is fetched and stored by the server, so it goes into the space's Drive only, never a folder on this computer.
  const canAddStock = canEdit && setUp && storageReady && spaceId !== null;
  const picker = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  // Over this tab, or a file from the computer anywhere over the window.
  const incomingFiles = useMediaDropState((s) => s.incoming === "files", false);
  const highlighted = canUpload && (dragging || incomingFiles);
  const [editing, setEditing] = useState<{ action: AssetAction; asset: AssetView } | null>(null);
  const { scroller, watch } = useRowsInView();
  const eventLabelId = useId();
  const search = useRef<HTMLInputElement>(null);

  // The library is fetched when the tab opens, and again after each refused edit while it is open: an asset that a
  // teammate removed is then gone from the list, so a second click cannot repeat the refusal.
  useEffect(() => {
    if (!listed) return; // no storage to read, no library to fetch
    const refresh = () => void library.getState().refresh("tab").catch(() => {});
    refresh();
    return store.subscribe((state, before) => {
      if (state.notice && state.notice.tone === "error" && state.notice.id !== before.notice?.id) refresh();
    });
  }, [library, store, listed]);

  const onAction = useCallback((action: AssetAction, asset: AssetView) => setEditing({ action, asset }), []);

  // What to focus once the dialog has closed: focus cannot leave a modal dialog that is open. Dialog's own effect,
  // which closes it, runs before this one.
  const afterClose = useRef<(() => void) | null>(null);
  useEffect(() => {
    if (editing !== null) return;
    const run = afterClose.current;
    afterClose.current = null;
    run?.();
  }, [editing]);

  // A removed asset's row goes, and with it the More button that had focus: focus goes to the next row, else the one
  // before, else the search field.
  function onRemoved(removed: AssetView) {
    // A file kept on this computer goes from its folder with its entry.
    if (isLocalFile(removed.originalFileId)) void local.remove(removed);
    const at = assets.findIndex((asset) => asset.id === removed.id);
    const near = at === -1 ? [] : [assets[at + 1], assets[at - 1]].flatMap((asset) => (asset ? [asset.id] : []));
    afterClose.current = () => {
      const buttons = [...(scroller.current?.querySelectorAll<HTMLElement>("[data-asset-id]") ?? [])];
      const button = near.map((id) => buttons.find((b) => b.dataset.assetId === id)).find((b) => b !== undefined);
      (button ?? search.current)?.focus();
    };
  }

  function onDragOver(event: DragEvent<HTMLDivElement>) {
    if (!draggingFiles(event)) return;
    event.preventDefault(); // a file dropped here never opens in the window
    event.dataTransfer.dropEffect = canUpload ? "copy" : "none";
    if (canUpload) setDragging(true);
  }

  function onDragLeave(event: DragEvent<HTMLDivElement>) {
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false);
  }

  function onDrop(event: DragEvent<HTMLDivElement>) {
    if (!draggingFiles(event)) return;
    event.preventDefault();
    setDragging(false);
    const files = [...event.dataTransfer.files];
    if (canUpload && files.length > 0) queue.add(files);
  }

  // A space with no storage says so, in place of everything else: no upload, no drop target. This wins over setUp
  // being false, which is for a Drive that should work but is not set up.
  // Its admins get the way to set storage up, or to reconnect it (storageCard). A team's broken connection shows the
  // card above the library instead, with no upload.
  const card = storageReady
    ? null
    : storageCard({
        problem: storageProblem === "broken" ? "broken" : "none",
        kind: storageSetup?.kind ?? "team",
        isAdmin: storageSetup?.isAdmin === true,
        block: storageSetup?.block ?? null,
        isOwner: storageSetup?.ownsConnection === true,
        ownerEmail: storageSetup?.ownerEmail ?? null,
      });
  if (card && !listed) {
    return (
      <div {...panel} className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-3">
        <StorageNotice card={card} setup={storageSetup} />
        {canEdit && folderAllowed && <LocalFolderPanel hasDrive={false} />}
      </div>
    );
  }

  return (
    <div
      {...panel}
      className={cx("relative min-h-0 flex-1", highlighted && "outline-2 -outline-offset-2 outline-ed-accent")}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
    >
      <div ref={scroller} className="flex h-full flex-col gap-3 overflow-y-auto p-3">
        {card && !localReady ? (
          <StorageNotice card={card} setup={storageSetup} />
        ) : (
          <div className="flex flex-col gap-2">
            <Button variant="primary" data-edit-control disabled={!canUpload} className="w-full" onClick={() => picker.current?.click()}>
              <Upload />
              Upload
            </Button>
            {canUpload && <p className="text-[13px] leading-5 text-ed-muted">You can also drag files here, onto the timeline or onto the preview.</p>}
            {stock && (
              <Button data-edit-control disabled={!canAddStock} className="w-full" onClick={() => setStockOpen(true)}>
                <Images />
                Stock library
              </Button>
            )}
            {stock && spaceId && (
              <StockDialog open={stockOpen && canAddStock} spaceId={spaceId} onClose={() => setStockOpen(false)} onAdded={(asset) => library.getState().put(asset)} />
            )}
            <RecordButtons canUpload={canUpload} />
            <input
              ref={picker}
              type="file"
              multiple
              accept={ACCEPT}
              hidden
              tabIndex={-1}
              disabled={!canUpload}
              onChange={(event) => {
                const files = [...(event.currentTarget.files ?? [])];
                event.currentTarget.value = ""; // so that the same file can be chosen again
                if (canUpload && files.length > 0) queue.add(files);
              }}
            />
            {/* Field's look, with the label's text naming the field outright: in Edge the wrapping label alone left the
                placeholder as its name. */}
            <label className="flex min-w-0 flex-col gap-1">
              <span id={eventLabelId} className="text-xs font-medium text-ed-muted">
                Event for new uploads
              </span>
              <TextInput
                aria-labelledby={eventLabelId}
                data-edit-control
                disabled={!canUpload}
                placeholder="Qualifier 2026-11-08"
                maxLength={LIMITS.mediaEventChars}
                value={uploadEvent}
                onChange={(event) => library.getState().setUploadEvent(event.target.value)}
              />
            </label>
            {!setUp && !localReady && <p className="text-[13px] leading-5 text-ed-muted">{MEDIA_MESSAGES.notSetUp}</p>}
            {canEdit && folderAllowed && <LocalFolderPanel hasDrive={storageReady && setUp} />}
          </div>
        )}

        {uploads.length > 0 && (
          <ul aria-label="Uploads" className="flex flex-col gap-1">
            {uploads.map((item) => (
              <UploadRow
                key={item.key}
                item={item}
                canEdit={canEdit}
                onCancel={(key) => queue.cancel(key)}
                onRetry={(key) => queue.retry(key)}
                onDismiss={(key) => queue.dismiss(key)}
              />
            ))}
          </ul>
        )}

        <div className="flex flex-col gap-2">
          <TextInput ref={search} type="search" aria-label="Search media" placeholder="Search" value={query} onChange={(event) => library.getState().setQuery(event.target.value)} />
          {/* Each choice as wide as its word and the rest shared out, with tighter padding than the shared control's,
              so "Images" is not cut short at the panel's default width (equal quarters leave it a pixel short). */}
          <Segmented label="Kind" className="[&>button]:flex-auto [&>button]:px-1" value={kind} options={KINDS} onChange={(value) => library.getState().setKind(value)} />
        </div>

        {problem === "signed-out" ? (
          <p className="text-[13px] leading-5 text-ed-muted">{MEDIA_MESSAGES.signedOutLibrary}</p>
        ) : problem !== null ? (
          <div className="flex flex-col items-start gap-2">
            <p className="text-[13px] leading-5 text-ed-muted">{MEDIA_MESSAGES.loadFailed}</p>
            <Button size="sm" onClick={() => void library.getState().refresh("tab").catch(() => {})}>
              Try again
            </Button>
          </div>
        ) : null}

        {!loaded ? (
          problem === null && <p className="text-[13px] leading-5 text-ed-muted">{MEDIA_MESSAGES.loading}</p>
        ) : !hasAny ? (
          <p className="text-[13px] leading-5 text-ed-muted">{canEdit ? MEDIA_MESSAGES.emptyEditor : MEDIA_MESSAGES.emptyViewer}</p>
        ) : assets.length === 0 ? (
          <p className="text-[13px] leading-5 text-ed-muted">{MEDIA_MESSAGES.noMatch}</p>
        ) : (
          <ul aria-label="Media" className="-mx-1 flex flex-col">
            {assets.map((asset) => (
              <AssetTile key={asset.id} asset={asset} canEdit={canEdit} watch={watch} onAdd={onAdd} onAction={onAction} />
            ))}
          </ul>
        )}
      </div>

      {highlighted && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-ed-bg/80">
          <p className="text-sm font-medium text-ed-text">Drop to upload</p>
        </div>
      )}

      {editing?.action === "monitor" ? (
        <SourceMonitor key={editing.asset.id} asset={editing.asset} onClose={() => setEditing(null)} />
      ) : (
        <AssetDialog editing={editing} onRemoved={onRemoved} onClose={() => setEditing(null)} />
      )}
    </div>
  );
}

// Where a Personal space's new media goes: Google Drive, or a folder on this computer the person picks. With a folder
// open, files are copied into it and only this computer has them; the person's other devices see the entry and can open
// a folder of their own that holds the same files. hasDrive: the space's Drive works, so there is something to go back to.
export function LocalFolderPanel({ hasDrive }: { hasDrive: boolean }) {
  const { folder, state, name } = useLocalFolder();
  const [supported] = useState(canPickFolder);
  const [busy, setBusy] = useState(false);
  const run = (work: () => Promise<unknown>) => {
    setBusy(true);
    void work().finally(() => setBusy(false));
  };
  const MUTED = "text-[13px] leading-5 text-ed-muted";
  if (state === "none" && !supported) return hasDrive ? null : <p className={MUTED}>{MEDIA_MESSAGES.folderNeedsChrome}</p>;
  return (
    <div role="group" aria-label="Media folder" className="flex flex-col gap-1.5 rounded-md border border-ed-line p-2">
      {state === "none" && (
        <>
          <p className={MUTED}>{hasDrive ? MEDIA_MESSAGES.folderOfferWithDrive : MEDIA_MESSAGES.folderOffer}</p>
          {/* The name is longer than the panel at its starting width, so it may take two lines. */}
          <Button data-edit-control disabled={busy} className="h-auto! min-h-7 py-1 whitespace-normal!" onClick={() => run(() => folder.choose(pickFolder))}>
            Use a folder on this computer
          </Button>
        </>
      )}
      {state === "locked" && (
        <>
          <p className={MUTED}>{MEDIA_MESSAGES.folderLocked(name ?? "your folder")}</p>
          <div className="flex flex-wrap gap-2">
            <Button variant="primary" data-edit-control disabled={busy} onClick={() => run(() => folder.unlock())}>
              Open folder
            </Button>
            <Button variant="ghost" data-edit-control disabled={busy} onClick={() => run(() => folder.forget())}>
              {hasDrive ? "Use Google Drive" : "Stop using it"}
            </Button>
          </div>
        </>
      )}
      {state === "ready" && (
        <>
          <p className={MUTED}>{MEDIA_MESSAGES.folderReady(name ?? "your folder")}</p>
          <div className="flex flex-wrap gap-2">
            {supported && (
              <Button data-edit-control disabled={busy} onClick={() => run(() => folder.choose(pickFolder))}>
                Change folder
              </Button>
            )}
            <Button variant="ghost" data-edit-control disabled={busy} onClick={() => run(() => folder.forget())}>
              {hasDrive ? "Use Google Drive" : "Stop using it"}
            </Button>
          </div>
        </>
      )}
    </div>
  );
}

// What the Media tab says of a space's storage problem, and the way to fix it for those who can (storageCard).
function StorageNotice({ card, setup, className }: { card: StorageCard; setup: StorageSetup | null; className?: string }) {
  return (
    <div className={cx("flex flex-col items-start gap-2", className)}>
      <h3 className="text-sm font-semibold">{card.title}</h3>
      <p className="text-[13px] leading-5 text-ed-muted">{card.text}</p>
      {card.note && <p className="text-[13px] leading-5 text-ed-muted">{card.note}</p>}
      {card.action && setup && (
        <LeaveLink href={storageSettingsPath(setup.slug)} className={linkButtonClass("primary", "mt-1")}>
          {card.action === "choose" ? STORAGE_MESSAGES.chooseAccount : STORAGE_MESSAGES.reconnect}
        </LeaveLink>
      )}
    </div>
  );
}

const TITLES: Record<AssetAction, (name: string) => string> = {
  monitor: (name) => `Source: ${name}`, // the source monitor draws its own dialog
  rename: () => "Rename",
  event: () => "Set event",
  remove: (name) => `Remove "${name}"?`,
};

type AssetDialogProps = { editing: { action: AssetAction; asset: AssetView } | null; onRemoved(asset: AssetView): void; onClose(): void };

// Rename, Set event and Remove. Each changes the asset through the library store; a refusal is shown in the dialog.
function AssetDialog({ editing, onRemoved, onClose }: AssetDialogProps) {
  const { library } = useMedia();
  return (
    <Dialog title={editing ? TITLES[editing.action](editing.asset.name) : ""} open={editing !== null} onClose={onClose}>
      {editing?.action === "rename" && (
        <ValueForm
          key={editing.asset.id}
          label="Name"
          initial={editing.asset.name}
          maxLength={LIMITS.mediaNameChars}
          save={(name) => library.getState().rename(editing.asset.id, name)}
          onClose={onClose}
        />
      )}
      {editing?.action === "event" && (
        <ValueForm
          key={editing.asset.id}
          label="Event"
          initial={editing.asset.event ?? ""}
          maxLength={LIMITS.mediaEventChars}
          save={(event) => library.getState().setEvent(editing.asset.id, event.trim() === "" ? null : event)}
          onClose={onClose}
        />
      )}
      {editing?.action === "remove" && (
        <RemoveForm
          key={editing.asset.id}
          remove={() => library.getState().remove(editing.asset.id)}
          onRemoved={() => onRemoved(editing.asset)}
          onClose={onClose}
        />
      )}
    </Dialog>
  );
}

// Whether the form is still shown. An answer that comes after Cancel finds it gone, and must not close the dialog
// opened since.
function useStillShown() {
  const shown = useRef(true);
  useEffect(() => {
    shown.current = true;
    return () => {
      shown.current = false;
    };
  }, []);
  return shown;
}

type ValueFormProps = { label: string; initial: string; maxLength: number; save(value: string): Promise<MediaResult<unknown>>; onClose(): void };

// One field, Save and Cancel. Save closes the dialog once the server has taken the change.
function ValueForm({ label, initial, maxLength, save, onClose }: ValueFormProps) {
  const [value, setValue] = useState(initial);
  const [refusal, setRefusal] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const shown = useStillShown();

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    const answer = await save(value);
    if (!shown.current) return;
    setSaving(false);
    if (answer.ok) onClose();
    else setRefusal(refusalOf(answer));
  }

  return (
    <form className="flex flex-col gap-3" onSubmit={onSubmit}>
      <Field label={label}>
        <TextInput data-autofocus value={value} maxLength={maxLength} onChange={(event) => setValue(event.target.value)} />
      </Field>
      {refusal && (
        <p role="alert" className="text-ed-danger">
          {refusal}
        </p>
      )}
      <div className="flex justify-end gap-2">
        <Button onClick={onClose}>Cancel</Button>
        <Button type="submit" variant="primary" disabled={saving}>
          Save
        </Button>
      </div>
    </form>
  );
}

// Remove asks first. A refusal (the asset is in use) takes the place of the question, and only Close is left.
function RemoveForm({ remove, onRemoved, onClose }: { remove(): Promise<MediaResult<object>>; onRemoved(): void; onClose(): void }) {
  const [refusal, setRefusal] = useState<string | null>(null);
  const [removing, setRemoving] = useState(false);
  const shown = useStillShown();

  async function onRemove() {
    if (removing) return;
    setRemoving(true);
    const answer = await remove();
    if (!shown.current) return;
    setRemoving(false);
    if (answer.ok) {
      onRemoved();
      onClose();
    } else setRefusal(refusalOf(answer));
  }

  if (refusal !== null) {
    return (
      <div className="flex flex-col gap-3">
        <p role="alert">{refusal}</p>
        <div className="flex justify-end">
          <Button onClick={onClose}>Close</Button>
        </div>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-3">
      <p>The file moves to the Drive trash for 30 days.</p>
      <div className="flex justify-end gap-2">
        <Button onClick={onClose}>Cancel</Button>
        <Button variant="danger" disabled={removing} onClick={onRemove}>
          Remove
        </Button>
      </div>
    </div>
  );
}
