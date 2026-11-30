import { LIMITS } from "@/lib/limits";
import type { FileRefusal } from "./rules";

// Why a chosen file was not taken, as the person reads it.
export const FILE_REFUSALS: Record<FileRefusal, string> = {
  empty: "This file is empty.",
  "too-large": "This file is larger than 2 GB.",
  heic: "HEIC photos aren't supported yet. Save the photo as JPEG first.",
  unsupported: "This file type isn't supported. Use MP4, MOV, WebM, JPEG, PNG, WebP, MP3, M4A, WAV or AAC.",
  unreadable: "This file couldn't be read. It may be damaged.",
};

// How many of the projects that use an asset are named when it cannot be removed.
export const NAMED_PROJECTS = 3;

// The other sentences the media library shows. Each part of the library adds its own here.
export const MEDIA_MESSAGES = {
  badName: `Enter a name up to ${LIMITS.mediaNameChars} characters.`,
  eventTooLong: `An event name can be up to ${LIMITS.mediaEventChars} characters.`,
  tooManyUnfinished: `You have ${LIMITS.mediaPendingPerMember} unfinished uploads. Finish or cancel one first.`,
  gone: "That file is no longer in the library.",
  builtIn: "A built-in sound can't be renamed or removed.",
  beingMovedHere: (name: string) => `A move is copying "${name}" into this space right now. Try again once the move is done.`,
  sessionExpired: "This upload expired. Choose the file again.",
  notFinished: "The upload is not finished.",
  wrongFolder: "That file is not in the library's folder.",
  folderOffer: "Or keep media in a folder on this computer. Files you add are copied there, not to Google Drive, and only this computer has them.",
  folderOfferWithDrive: "New media goes to Google Drive. You can keep it in a folder on this computer instead: only this computer has it then.",
  folderLocked: (name: string) => `Media is kept in "${name}" on this computer. The browser asks before it opens the folder again each visit.`,
  folderReady: (name: string) => `New media is saved to "${name}" on this computer, not to Google Drive. Your other devices need the same files in a folder of their own.`,
  folderNeedsChrome: "Keeping media in a folder on this computer needs Chrome or Edge.",
  notLocal: "That file is kept in Google Drive, not on a computer.",
  localPersonalOnly: "Media can be kept in a folder on a computer only in your Personal space. In a team, upload it to Google Drive.",
  localWriteFailed: "The file couldn't be saved to your media folder. Check that the folder is still there and has room, then try again.",
  localFolderGone: "Your media folder can't be opened. Choose it again in the Media tab.",
  tooManyIds: `Ask for up to ${LIMITS.mediaIdsPerRequest} files at a time.`,
  formerMember: "A former member", // shown as the uploader when that person's account is gone
  // Why an asset cannot be removed. names: the projects that use it, in the order to show them, of which the
  // first three are named; total: how many use it.
  usedIn(names: string[], total: number): string {
    const named = names.slice(0, NAMED_PROJECTS);
    const list = named.map((name) => `"${name}"`).join(", ");
    if (total === 1) return `Used in 1 project: ${list}. Remove it from that project first.`;
    const more = total > named.length ? ` and ${total - named.length} more` : "";
    return `Used in ${total} projects: ${list}${more}. Remove it from those projects first.`;
  },
  // The same for the templates of the space that keep it (a sting or logo that is not a slot).
  usedInTemplates(names: string[], total: number): string {
    const named = names.slice(0, NAMED_PROJECTS);
    const list = named.map((name) => `"${name}"`).join(", ");
    if (total === 1) return `Used in template ${list}. Delete that template first.`;
    const more = total > named.length ? ` and ${total - named.length} more` : "";
    return `Used in ${total} templates: ${list}${more}. Delete those templates first.`;
  },
  usedAMomentAgo: "A project was using that file a moment ago. Try again.",
  wrongFileRole: "A preview copy is for a video, and a still picture for a video or an image.",
  badFileSize: "That file is empty or too large.",
  storageDown: "Google Drive didn't answer. Try again.",
  // A space whose Google connection stopped working: the person removed EasyEdit's access, or Google ended it.
  brokenTitle: "Google Drive needs reconnecting",
  broken: "EasyEdit can't reach this space's Google Drive any more. An admin can reconnect it in storage settings.",
  // What an upload's row says when it stopped, or when it is done and has no preview copy.
  uploadStopped: "Upload stopped. Check your connection, then retry.",
  readStopped: "Couldn't read this file just now. Retry.",
  uploadExpired: "This upload expired. Retry to start it again.",
  uploadRefused: "Google Drive refused this upload. Tell an admin.",
  signedOut: "You're signed out. Sign in again, then retry.",
  lostAccess: "You no longer have edit access.",
  noPreviewHere: "No preview: this browser can't read this video. It can still be used in projects.",
  noPreview: "The preview couldn't be made. The file can still be used in projects.",
  // What the Media tab says in place of the list, or beside it.
  loading: "Loading media",
  emptyEditor: "No media yet. Upload video, images or audio to use them in projects.",
  emptyViewer: "No media yet.",
  noMatch: "Nothing matches.",
  notSetUp: 'Uploads are not set up yet. See "Set up media storage" in docs/setup.md.',
  loadFailed: "Couldn't load the library.",
  signedOutLibrary: "You're signed out. Sign in again to see media.",
  // A change to an asset that was not made, when the server gave no sentence of its own.
  noAnswer: "Couldn't reach EasyEdit. Check your connection, then try again.",
  tryAgain: "That didn't go through. Try again.",
};

// How long a video or a sound runs, in whole seconds: 12_500 → "0:12", 3_723_000 → "1:02:03".
export function formatLength(durationMs: number): string {
  const seconds = Math.floor(durationMs / 1000);
  const two = (n: number) => String(n).padStart(2, "0");
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  return hours > 0 ? `${hours}:${two(minutes)}:${two(seconds % 60)}` : `${minutes}:${two(seconds % 60)}`;
}
