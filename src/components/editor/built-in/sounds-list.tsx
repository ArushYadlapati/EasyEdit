"use client";

import { Play, Square } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { IconButton } from "@/components/ui/icon-button";
import { BUILT_IN_SOUNDS, SOUND_GROUPS, builtInAsset, type BuiltInSound } from "@/lib/audio/sfx-catalogue";
import { addMedia } from "@/lib/editor/actions";
import { useEditor, useEditorStore } from "../context";
import { useMedia } from "../media/media-context";
import { BuiltInSection } from "./built-in-section";

// Plays one built-in sound at a time, by itself, so it can be heard before it is added. The sound is read from the
// same file the timeline plays it from. Pressing the sound that is playing stops it; pressing another stops it and
// plays that one. Whatever is playing stops when the list goes away.
function useAudition(): { playing: string | null; toggle(id: string): void } {
  const { files } = useMedia();
  const [playing, setPlaying] = useState<string | null>(null);
  const current = useRef<string | null>(null); // the sound asked for last, playing or still on its way
  const player = useRef<{ audio: HTMLAudioElement; url: string } | null>(null);

  const stop = useCallback(() => {
    current.current = null;
    const held = player.current;
    player.current = null;
    if (held) {
      held.audio.pause();
      URL.revokeObjectURL(held.url);
    }
    setPlaying(null);
  }, []);

  const toggle = useCallback(
    (id: string) => {
      const wasThis = current.current === id;
      stop();
      if (wasThis) return;
      current.current = id;
      setPlaying(id);
      void files.get(id).then(
        (got) => {
          // Stopped, or another sound asked for, while the file was on its way.
          if (current.current !== id || player.current) return;
          if (!got.ok) return stop();
          const url = URL.createObjectURL(got.blob);
          const audio = new Audio(url);
          player.current = { audio, url };
          const done = () => {
            if (player.current?.audio === audio) stop();
          };
          audio.onended = done;
          // A browser that will not play it (no sound device, say) leaves the button as it was.
          void audio.play().catch(done);
        },
        () => {
          if (current.current === id) stop();
        },
      );
    },
    [files, stop],
  );

  useEffect(() => stop, [stop]);
  return { playing, toggle };
}

// A sound's length as it is read in the list: seconds, as short as the number is.
const lengthOf = (sound: BuiltInSound) => `${sound.seconds} s`;

// The Built-in tab's sounds: the built-in sound kit in its groups. Each sound has a button that plays it and a button
// that adds it at the playhead as an audio clip, on an audio track with room there (a new one when none has), and
// selects it. They need no upload and no storage: the editor makes each sound itself.
export function SoundsList() {
  const store = useEditorStore();
  const canEdit = useEditor((s) => s.canEdit);
  const { playing, toggle } = useAudition();
  return (
    <BuiltInSection title="Sounds">
      <p className="text-[13px] leading-5 text-ed-muted">Each one adds at the playhead, on an audio track with room. Play it first to hear it.</p>
      {SOUND_GROUPS.map((group) => (
        <div key={group.id} role="group" aria-label={group.name} className="@container flex flex-col gap-1">
          <h4 className="text-xs font-medium text-ed-muted">{group.name}</h4>
          <ul className="flex flex-col gap-1">
            {BUILT_IN_SOUNDS.filter((sound) => sound.group === group.id).map((sound) => (
              <li key={sound.id} className="flex items-center gap-1">
                <IconButton label={`${playing === sound.id ? "Stop" : "Play"} ${sound.name}`} pressed={playing === sound.id} onClick={() => toggle(sound.id)}>
                  {playing === sound.id ? <Square aria-hidden /> : <Play aria-hidden />}
                </IconButton>
                {/* The name starts at the left and is never cut for the length's sake: in a narrow panel the length is
                    left out, and it shows once the row is 12rem wide, where the longest name fits beside it. */}
                <Button
                  data-edit-control
                  disabled={!canEdit}
                  aria-label={`Add ${sound.name}`}
                  className="min-w-0 flex-1 justify-start gap-2 px-2"
                  onClick={() => addMedia(store, builtInAsset(sound))}
                >
                  <span className="min-w-0 flex-1 truncate text-left">{sound.name}</span>
                  <span className="hidden shrink-0 text-ed-muted tabular-nums @min-[12rem]:inline">{lengthOf(sound)}</span>
                </Button>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </BuiltInSection>
  );
}
