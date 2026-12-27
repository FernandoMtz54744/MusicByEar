import { useEffect, useMemo, useRef, useState } from "react";
import * as Tone from "tone";
import "./Piano.css";

const OCTAVES = [3, 4, 5];

const WHITE_NOTES = ["C", "D", "E", "F", "G", "A", "B"];

const BLACK_NOTES = [
  { name: "C#", position: 0 },
  { name: "D#", position: 1 },
  { name: "F#", position: 3 },
  { name: "G#", position: 4 },
  { name: "A#", position: 5 },
];

const whiteKeys = OCTAVES.flatMap((octave) =>
  WHITE_NOTES.map((note) => ({ note: `${note}${octave}` }))
);

const blackKeys = OCTAVES.flatMap((octave, octaveIndex) =>
  BLACK_NOTES.map((note) => ({
    note: `${note.name}${octave}`,
    position: octaveIndex * 7 + note.position,
  }))
);

const KEYBOARD_TO_NOTE: Record<string, string> = {
  // Octava 3
  z: "C3",
  s: "C#3",
  x: "D3",
  d: "D#3",
  c: "E3",
  v: "F3",
  g: "F#3",
  b: "G3",
  h: "G#3",
  n: "A3",
  j: "A#3",
  m: "B3",

  // Octava 4
  q: "C4",
  "2": "C#4",
  w: "D4",
  "3": "D#4",
  e: "E4",
  r: "F4",
  "5": "F#4",
  t: "G4",
  "6": "G#4",
  y: "A4",
  "7": "A#4",
  u: "B4",

  // Octava 5
  i: "C5",
  "9": "C#5",
  o: "D5",
  "0": "D#5",
  p: "E5",
};

const NOTE_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];

function midiToNote(midi: number): string | null {
  const octave = Math.floor(midi / 12) - 1;
  if (!OCTAVES.includes(octave)) return null;
  return `${NOTE_NAMES[midi % 12]}${octave}`;
}

export default function Piano() {
  const sampler = useRef<Tone.Sampler | null>(null);
  const activeNotes = useRef(new Set<string>());
  const loadedRef = useRef(false);

  const [loaded, setLoaded] = useState(false);
  const [pressedNotes, setPressedNotes] = useState<string[]>([]);
  const [showKeyLabels, setShowKeyLabels] = useState(true);

  const noteToKey = useMemo(() => {
    const map: Record<string, string> = {};
    for (const [key, note] of Object.entries(KEYBOARD_TO_NOTE)) {
      if (!map[note]) {
        map[note] = key.toUpperCase();
      }
    }
    return map;
  }, []);

  function syncPressedNotes() {
    setPressedNotes(Array.from(activeNotes.current));
  }

  useEffect(() => {
    const piano = new Tone.Sampler({
      urls: {
        C3: "C3.mp3",
        "D#3": "Ds3.mp3",
        "F#3": "Fs3.mp3",
        A3: "A3.mp3",
        C4: "C4.mp3",
        "D#4": "Ds4.mp3",
        "F#4": "Fs4.mp3",
        A4: "A4.mp3",
        C5: "C5.mp3",
        "D#5": "Ds5.mp3",
        "F#5": "Fs5.mp3",
        A5: "A5.mp3",
      },
      release: 1,
      baseUrl: "/sounds/piano/",
      onload: () => {
        loadedRef.current = true;
        setLoaded(true);
      },
    }).toDestination();

    sampler.current = piano;

    return () => {
      loadedRef.current = false;
      activeNotes.current.clear();
      setPressedNotes([]);
      piano.dispose();
      sampler.current = null;
    };
  }, []);

  async function playNote(note: string, velocity = 1) {
    if (!loadedRef.current || activeNotes.current.has(note)) return;

    activeNotes.current.add(note);
    syncPressedNotes();

    await Tone.start();

    if (activeNotes.current.has(note)) {
      sampler.current?.triggerAttack(note, undefined, velocity);
    }
  }

  function stopNote(note: string) {
    if (!activeNotes.current.has(note)) return;

    activeNotes.current.delete(note);
    syncPressedNotes();
    sampler.current?.triggerRelease(note);
  }

  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if (e.repeat) return;

      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }

      const note = KEYBOARD_TO_NOTE[e.key.toLowerCase()];
      if (!note) return;

      e.preventDefault();
      void playNote(note);
    }

    function handleKeyUp(e: KeyboardEvent) {
      const note = KEYBOARD_TO_NOTE[e.key.toLowerCase()];
      if (!note) return;

      stopNote(note);
    }

    function handleWindowBlur() {
      for (const note of Array.from(activeNotes.current)) {
        stopNote(note);
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("keyup", handleKeyUp);
    window.addEventListener("blur", handleWindowBlur);

    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("keyup", handleKeyUp);
      window.removeEventListener("blur", handleWindowBlur);
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    let midiAccess: MIDIAccess | null = null;
    const attachedInputs = new Set<MIDIInput>();

    function handleMidiMessage(event: MIDIMessageEvent) {
      const data = event.data;
      if (!data || data.length < 2) return;

      const status = data[0] & 0xf0;
      const midiNote = data[1];
      const velocityByte = data.length >= 3 ? data[2] : 0;

      const note = midiToNote(midiNote);
      if (!note) return;

      if (status === 0x90 && velocityByte > 0) {
        void playNote(note, velocityByte / 127);
      } else if (status === 0x80 || (status === 0x90 && velocityByte === 0)) {
        stopNote(note);
      } else if (status === 0xb0 && (midiNote === 123 || midiNote === 120)) {
        for (const active of Array.from(activeNotes.current)) {
          stopNote(active);
        }
      }
    }

    function syncInputs(access: MIDIAccess) {
      const currentIds = new Set<string>();

      access.inputs.forEach((input) => {
        currentIds.add(input.id);
        if (!attachedInputs.has(input)) {
          input.onmidimessage = handleMidiMessage;
          attachedInputs.add(input);
        }
      });

      attachedInputs.forEach((input) => {
        if (!currentIds.has(input.id)) {
          input.onmidimessage = null;
          attachedInputs.delete(input);
        }
      });
    }

    if (typeof navigator !== "undefined" && "requestMIDIAccess" in navigator) {
      navigator
        .requestMIDIAccess()
        .then((access) => {
          if (cancelled) return;
          midiAccess = access;
          syncInputs(access);
          access.onstatechange = () => syncInputs(access);
        })
        .catch(() => {
          // Sin soporte o permiso MIDI denegado
        });
    }

    return () => {
      cancelled = true;
      attachedInputs.forEach((input) => {
        input.onmidimessage = null;
      });
      attachedInputs.clear();
      if (midiAccess) {
        midiAccess.onstatechange = null;
      }
    };
  }, []);

  const pressedSet = new Set(pressedNotes);

  return (
    <div className="piano-container">
      <div className="piano-header">
        <div>
          <h2>Virtual Piano</h2>
        </div>

        <div className="piano-controls">
            <button
                type="button"
                className="piano-toggle-keys"
                onClick={() => setShowKeyLabels((prev) => !prev)}
                aria-pressed={showKeyLabels}
            >
                {showKeyLabels ? "Ocultar teclas" : "Mostrar teclas"}
            </button>

            <span className="piano-status">
                {loaded ? "● Piano listo" : "● Cargando muestras..."}
            </span>
            </div>
      </div>

      <div className="piano-scroll">
        <div className="piano-keyboard">
          {whiteKeys.map(({ note }) => (
            <button
              key={note}
              className={`piano-key white-key${pressedSet.has(note) ? " is-active active" : ""}`}
              type="button"
              aria-label={note}
              aria-pressed={pressedSet.has(note)}
              disabled={!loaded}
              onPointerDown={(e) => {
                e.preventDefault();
                e.currentTarget.setPointerCapture(e.pointerId);
                playNote(note);
              }}
              onPointerUp={() => stopNote(note)}
              onPointerCancel={() => stopNote(note)}
              onLostPointerCapture={() => stopNote(note)}
            >
              {showKeyLabels && noteToKey[note] ? (
                <span className="key-label">{noteToKey[note]}</span>
              ) : null}
            </button>
          ))}

          {blackKeys.map(({ note, position }) => (
            <button
              key={note}
              className={`piano-key black-key${pressedSet.has(note) ? " is-active active" : ""}`}
              type="button"
              aria-label={note}
              aria-pressed={pressedSet.has(note)}
              disabled={!loaded}
              style={{
                left: `calc(${position + 1} * var(--white-key-width) - var(--black-key-width) / 2)`,
              }}
              onPointerDown={(e) => {
                e.preventDefault();
                e.currentTarget.setPointerCapture(e.pointerId);
                playNote(note);
              }}
              onPointerUp={() => stopNote(note)}
              onPointerCancel={() => stopNote(note)}
              onLostPointerCapture={() => stopNote(note)}
            >
              {showKeyLabels && noteToKey[note] ? (
                <span className="key-label">{noteToKey[note]}</span>
              ) : null}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
