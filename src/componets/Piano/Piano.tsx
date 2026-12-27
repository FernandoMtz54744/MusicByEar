
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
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

const NOTE_NAMES = [
  "C", "C#", "D", "D#", "E", "F",
  "F#", "G", "G#", "A", "A#", "B",
];

const KEYBOARD_TO_NOTE: Record<string, string> = {
  // Octava 3
  KeyZ: "C3",
  KeyS: "C#3",
  KeyX: "D3",
  KeyD: "D#3",
  KeyC: "E3",
  KeyV: "F3",
  KeyG: "F#3",
  KeyB: "G3",
  KeyH: "G#3",
  KeyN: "A3",
  KeyJ: "A#3",
  KeyM: "B3",

  // Octava 4
  KeyQ: "C4",
  Digit2: "C#4",
  KeyW: "D4",
  Digit3: "D#4",
  KeyE: "E4",
  KeyR: "F4",
  Digit5: "F#4",
  KeyT: "G4",
  Digit6: "G#4",
  KeyY: "A4",
  Digit7: "A#4",
  KeyU: "B4",

  // Octava 5
  KeyI: "C5",
  Digit9: "C#5",
  KeyO: "D5",
  Digit0: "D#5",
  KeyP: "E5",
  BracketLeft: "F5",
  Equal: "F#5",
  BracketRight: "G5",
  Minus: "G#5",
  Backslash: "A5",
  Comma: "A#5",
  Period: "B5",
};

const KEY_LABELS: Record<string, string> = {
  KeyZ: "Z",
  KeyS: "S",
  KeyX: "X",
  KeyD: "D",
  KeyC: "C",
  KeyV: "V",
  KeyG: "G",
  KeyB: "B",
  KeyH: "H",
  KeyN: "N",
  KeyJ: "J",
  KeyM: "M",

  KeyQ: "Q",
  Digit2: "2",
  KeyW: "W",
  Digit3: "3",
  KeyE: "E",
  KeyR: "R",
  Digit5: "5",
  KeyT: "T",
  Digit6: "6",
  KeyY: "Y",
  Digit7: "7",
  KeyU: "U",

  KeyI: "I",
  Digit9: "9",
  KeyO: "O",
  Digit0: "0",
  KeyP: "P",
  BracketLeft: "[",
  Equal: "=",
  BracketRight: "]",
  Minus: "-",
  Backslash: "\\",
  Comma: ",",
  Period: ".",
};

type MidiNavigator = Navigator & {
  requestMIDIAccess?: () => Promise<MIDIAccess>;
};

function noteToMidi(note: string): number {
  const match = note.match(/^([A-G]#?)(-?\d+)$/);
  if (!match) return -1;

  const noteName = match[1];
  const octave = Number(match[2]);
  const noteIndex = NOTE_NAMES.indexOf(noteName);

  if (noteIndex === -1) return -1;

  return (octave + 1) * 12 + noteIndex;
}

function midiToNote(midi: number): string | null {
  if (!Number.isFinite(midi) || midi < 0 || midi > 127) {
    return null;
  }

  const octave = Math.floor(midi / 12) - 1;
  const noteName = NOTE_NAMES[midi % 12];

  return `${noteName}${octave}`;
}

function shiftNote(note: string, octaveShift: number): string | null {
  const midi = noteToMidi(note);

  if (midi < 0) return null;

  return midiToNote(midi + octaveShift * 12);
}

export default function Piano() {
  const sampler = useRef<Tone.Sampler | null>(null);

  // Nota visual -> nota que realmente suena.
  const sourceNotes = useRef<Map<string, Map<string, string>>>(
    new Map()
  );

  const midiHeldNotes = useRef<Map<string, Set<string>>>(new Map());
  const midiSustain = useRef<Map<string, boolean>>(new Map());

  const pcHeldKeys = useRef<Map<string, string>>(new Map());

  const midiAccessRef = useRef<MIDIAccess | null>(null);

  // Entradas MIDI actualmente registradas.
  const midiInputsRef = useRef<Map<string, MIDIInput>>(new Map());

  // Listeners asociados a cada entrada.
  const midiMessageHandlersRef = useRef<
    Map<string, EventListener>
  >(new Map());

  // Listener global de cambios de conexión.
  const midiStateHandlerRef = useRef<EventListener | null>(null);

  const loadedRef = useRef(false);

  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [loadAttempt, setLoadAttempt] = useState(0);

  const [pressedNotes, setPressedNotes] = useState<string[]>([]);
  const [showKeyLabels, setShowKeyLabels] = useState(true);
  const [octaveShift, setOctaveShift] = useState(0);

  const [midiStatus, setMidiStatus] = useState("MIDI no conectado");
  const [midiDeviceName, setMidiDeviceName] = useState("");
  const [midiConnecting, setMidiConnecting] = useState(false);

  const noteToKey = useMemo(() => {
    const map: Record<string, string> = {};

    for (const [code, note] of Object.entries(KEYBOARD_TO_NOTE)) {
      map[note] = KEY_LABELS[code] ?? code;
    }

    return map;
  }, []);

  // Obtiene las notas visuales pulsadas.
  const getAllActiveNotes = useCallback(() => {
    const notes = new Set<string>();

    sourceNotes.current.forEach((sourceMap) => {
      sourceMap.forEach((_, visualNote) => {
        notes.add(visualNote);
      });
    });

    return notes;
  }, []);

  // Comprueba si una nota de sonido está siendo utilizada.
  const isSoundNoteActive = useCallback((soundNote: string) => {
    for (const sourceMap of sourceNotes.current.values()) {
      for (const activeSoundNote of sourceMap.values()) {
        if (activeSoundNote === soundNote) {
          return true;
        }
      }
    }

    return false;
  }, []);

  const syncPressedNotes = useCallback(() => {
    setPressedNotes(Array.from(getAllActiveNotes()));
  }, [getAllActiveNotes]);

  // Control centralizado de notas.
  const setSourceNote = useCallback(
    async (
      source: string,
      visualNote: string,
      isPressed: boolean,
      soundNote: string = visualNote,
      velocity = 1
    ) => {
      if (!loadedRef.current) return;

      let sourceMap = sourceNotes.current.get(source);

      if (isPressed) {
        if (!sourceMap) {
          sourceMap = new Map<string, string>();
          sourceNotes.current.set(source, sourceMap);
        }

        if (sourceMap.has(visualNote)) return;

        const wasSoundActive = isSoundNoteActive(soundNote);

        sourceMap.set(visualNote, soundNote);

        syncPressedNotes();

        if (!wasSoundActive) {
          await Tone.start();

          // Evita reproducir una nota que ya fue liberada.
          if (
            loadedRef.current &&
            isSoundNoteActive(soundNote)
          ) {
            sampler.current?.triggerAttack(
              soundNote,
              undefined,
              Math.max(0.01, Math.min(1, velocity))
            );
          }
        }

        return;
      }

      // Liberación: no crear mapas nuevos.
      if (!sourceMap) return;

      const storedSoundNote = sourceMap.get(visualNote);

      if (!storedSoundNote) return;

      sourceMap.delete(visualNote);

      if (sourceMap.size === 0) {
        sourceNotes.current.delete(source);
      }

      syncPressedNotes();

      if (!isSoundNoteActive(storedSoundNote)) {
        sampler.current?.triggerRelease(storedSoundNote);
      }
    },
    [isSoundNoteActive, syncPressedNotes]
  );

  const releaseSource = useCallback(
    (source: string) => {
      const sourceMap = sourceNotes.current.get(source);
      if (!sourceMap) return;

      const visualNotes = Array.from(sourceMap.keys());

      visualNotes.forEach((visualNote) => {
        void setSourceNote(source, visualNote, false);
      });
    },
    [setSourceNote]
  );

  // Carga del sampler.
  useEffect(() => {
    let cancelled = false;

    loadedRef.current = false;
    setLoaded(false);
    setLoadError("");

    sourceNotes.current.clear();
    midiHeldNotes.current.clear();
    midiSustain.current.clear();
    pcHeldKeys.current.clear();

    setPressedNotes([]);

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
        if (cancelled) return;

        loadedRef.current = true;
        setLoaded(true);
        setLoadError("");
      },
    }).toDestination();

    sampler.current = piano;

    Tone.loaded()
      .then(() => {
        if (cancelled) return;

        loadedRef.current = true;
        setLoaded(true);
        setLoadError("");
      })
      .catch(() => {
        if (cancelled) return;

        loadedRef.current = false;
        setLoaded(false);

        setLoadError(
          "No se pudieron cargar las muestras. Verifica la carpeta public/sounds/piano."
        );
      });

    return () => {
      cancelled = true;
      loadedRef.current = false;

      sourceNotes.current.clear();
      midiHeldNotes.current.clear();
      midiSustain.current.clear();

      piano.dispose();
      sampler.current = null;
    };
  }, [loadAttempt]);

  // Teclado de PC.
  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if (e.repeat) return;
      if (e.ctrlKey || e.altKey || e.metaKey) return;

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

      const visualNote = KEYBOARD_TO_NOTE[e.code];
      if (!visualNote) return;

      const soundNote = shiftNote(visualNote, octaveShift);
      if (!soundNote) return;

      e.preventDefault();

      pcHeldKeys.current.set(e.code, visualNote);

      void setSourceNote("pc", visualNote, true, soundNote);
    }

    function handleKeyUp(e: KeyboardEvent) {
      const visualNote = pcHeldKeys.current.get(e.code);
      if (!visualNote) return;

      pcHeldKeys.current.delete(e.code);

      void setSourceNote("pc", visualNote, false);
    }

    function handleWindowBlur() {
      pcHeldKeys.current.clear();
      releaseSource("pc");

      Array.from(sourceNotes.current.keys()).forEach((source) => {
        if (source.startsWith("pointer:")) {
          releaseSource(source);
        }
      });
    }

    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("keyup", handleKeyUp);
    window.addEventListener("blur", handleWindowBlur);

    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("keyup", handleKeyUp);
      window.removeEventListener("blur", handleWindowBlur);
    };
  }, [octaveShift, releaseSource, setSourceNote]);

  // Limpia una entrada MIDI concreta.
  const cleanupMidiInput = useCallback(
    (inputId: string) => {
      const input = midiInputsRef.current.get(inputId);
      const handler = midiMessageHandlersRef.current.get(inputId);

      // Quita primero el listener para evitar mensajes nuevos.
      if (input && handler) {
        input.removeEventListener("midimessage", handler);
      }

      midiInputsRef.current.delete(inputId);
      midiMessageHandlersRef.current.delete(inputId);

      // Libera las notas de todos los canales de esa entrada.
      const prefix = `midi:${inputId}:`;

      const sources = new Set<string>();

      sourceNotes.current.forEach((_, source) => {
        if (source.startsWith(prefix)) {
          sources.add(source);
        }
      });

      midiHeldNotes.current.forEach((_, source) => {
        if (source.startsWith(prefix)) {
          sources.add(source);
        }
      });

      midiSustain.current.forEach((_, source) => {
        if (source.startsWith(prefix)) {
          sources.add(source);
        }
      });

      sources.forEach((source) => {
        releaseSource(source);
        midiHeldNotes.current.delete(source);
        midiSustain.current.delete(source);
      });

      setMidiDeviceName(
        Array.from(midiInputsRef.current.values())
          .map((item) => item.name || "Teclado MIDI")
          .join(", ")
      );

      setMidiStatus(
        midiInputsRef.current.size > 0
          ? "MIDI conectado"
          : "No se detectaron teclados MIDI"
      );
    },
    [releaseSource]
  );

  // Procesamiento de mensajes MIDI.
  const handleMidiMessage = useCallback(
    (input: MIDIInput, event: MIDIMessageEvent) => {
      // Ignora mensajes de entradas que ya no están registradas.
      if (midiInputsRef.current.get(input.id) !== input) return;

      const data = event.data;

      if (!data || data.length < 2) return;

      const status = data[0] & 0xf0;
      const channel = data[0] & 0x0f;

      const midiNumber = data[1];
      const velocity = data.length >= 3 ? data[2] : 0;

      const source = `midi:${input.id}:${channel}`;

      // Control Change.
      if (status === 0xb0) {
        const controller = midiNumber;
        const value = velocity;

        // CC64: sustain.
        if (controller === 64) {
          const pedalPressed = value >= 64;
          const wasPressed =
            midiSustain.current.get(source) ?? false;

          midiSustain.current.set(source, pedalPressed);

          if (wasPressed && !pedalPressed) {
            const held =
              midiHeldNotes.current.get(source) ??
              new Set<string>();

            const active =
              sourceNotes.current.get(source) ??
              new Map<string, string>();

            Array.from(active.keys()).forEach((note) => {
              if (!held.has(note)) {
                void setSourceNote(source, note, false);
              }
            });
          }

          return;
        }

        // CC120: All Sound Off.
        // CC123: All Notes Off.
        if (controller === 120 || controller === 123) {
          midiHeldNotes.current.delete(source);
          midiSustain.current.set(source, false);
          releaseSource(source);
          return;
        }
      }

      const note = midiToNote(midiNumber);
      if (!note) return;

      let held = midiHeldNotes.current.get(source);

      if (!held) {
        held = new Set<string>();
        midiHeldNotes.current.set(source, held);
      }

      // Note On.
      if (status === 0x90 && velocity > 0) {
        held.add(note);

        void setSourceNote(
          source,
          note,
          true,
          note,
          velocity / 127
        );

        return;
      }

      // Note Off o Note On con velocidad cero.
      if (status === 0x80 || (status === 0x90 && velocity === 0)) {
        held.delete(note);

        if (held.size === 0) {
          midiHeldNotes.current.delete(source);
        }

        const pedalPressed =
          midiSustain.current.get(source) ?? false;

        if (!pedalPressed) {
          void setSourceNote(source, note, false);
        }
      }
    },
    [releaseSource, setSourceNote]
  );

  // Registra una entrada MIDI.
  const registerMidiInput = useCallback(
    (input: MIDIInput) => {
      if (input.state !== "connected") return;

      // Evita registrar dos veces el mismo dispositivo.
      if (midiInputsRef.current.get(input.id) === input) return;

      // Si existía otra instancia con el mismo ID, limpiarla.
      if (midiInputsRef.current.has(input.id)) {
        cleanupMidiInput(input.id);
      }

      const handler: EventListener = (event) => {
        handleMidiMessage(input, event as MIDIMessageEvent);
      };

      midiInputsRef.current.set(input.id, input);
      midiMessageHandlersRef.current.set(input.id, handler);

      input.addEventListener("midimessage", handler);

      setMidiDeviceName(
        Array.from(midiInputsRef.current.values())
          .map((item) => item.name || "Teclado MIDI")
          .join(", ")
      );

      setMidiStatus("MIDI conectado");
    },
    [cleanupMidiInput, handleMidiMessage]
  );

  // Conexión MIDI manual.
  const connectMidi = useCallback(async () => {
    const midiNavigator = navigator as MidiNavigator;

    if (!midiNavigator.requestMIDIAccess) {
      setMidiStatus("Este navegador no soporta Web MIDI");
      return;
    }

    if (midiConnecting) return;

    setMidiConnecting(true);
    setMidiStatus("Solicitando acceso MIDI...");

    try {
      const access = await midiNavigator.requestMIDIAccess();

      // Elimina un listener anterior si estamos reutilizando la conexión.
      const previousAccess = midiAccessRef.current;
      const previousHandler = midiStateHandlerRef.current;

      if (previousAccess && previousHandler) {
        previousAccess.removeEventListener(
          "statechange",
          previousHandler
        );
      }

      midiAccessRef.current = access;

      // Registra las entradas que ya están conectadas.
      for (const input of access.inputs.values()) {
        registerMidiInput(input);
      }

      // Procesa únicamente el puerto que cambió de estado.
      const stateHandler: EventListener = (event) => {
        const connectionEvent = event as MIDIConnectionEvent;
        const port = connectionEvent.port;

        if (!port || port.type !== "input") return;

        const input = port as MIDIInput;

        if (port.state === "disconnected") {
          cleanupMidiInput(port.id);
          return;
        }

        if (port.state === "connected") {
          registerMidiInput(input);
        }
      };

      midiStateHandlerRef.current = stateHandler;

      access.addEventListener("statechange", stateHandler);

      // Actualiza el estado inicial.
      if (midiInputsRef.current.size === 0) {
        setMidiStatus("No se detectaron teclados MIDI");
        setMidiDeviceName("");
      }
    } catch (error) {
      console.error("Error al conectar MIDI:", error);

      setMidiStatus("Permiso MIDI denegado o error de conexión");
      setMidiDeviceName("");
    } finally {
      setMidiConnecting(false);
    }
  }, [
    midiConnecting,
    cleanupMidiInput,
    registerMidiInput,
  ]);

  // Limpieza completa al desmontar.
  useEffect(() => {
    return () => {
      const access = midiAccessRef.current;
      const stateHandler = midiStateHandlerRef.current;

      if (access && stateHandler) {
        access.removeEventListener("statechange", stateHandler);
      }

      midiInputsRef.current.forEach((input, id) => {
        const handler = midiMessageHandlersRef.current.get(id);

        if (handler) {
          input.removeEventListener("midimessage", handler);
        }
      });

      midiInputsRef.current.clear();
      midiMessageHandlersRef.current.clear();

      midiHeldNotes.current.clear();
      midiSustain.current.clear();

      midiAccessRef.current = null;
      midiStateHandlerRef.current = null;
    };
  }, []);

  const pressedSet = new Set(pressedNotes);

  return (
    <div className="piano-container">
      <div className="piano-header">
        <div className="piano-title">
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

          <span className={`piano-status ${loaded ? "ready" : "loading"}`}>
            {loaded ? "● Piano listo" : "● Cargando muestras..."}
          </span>
        </div>
      </div>

      {loadError && (
        <div className="piano-error">
          <span>{loadError}</span>

          <button
            type="button"
            onClick={() => setLoadAttempt((prev) => prev + 1)}
          >
            Reintentar
          </button>
        </div>
      )}

      <div className="piano-input-controls">
        <div className="piano-input-info">
          <span className="piano-input-icon">⌨</span>

          <div>
            <strong>Teclado de PC</strong>
            <span>
              Octava:{" "}
              {octaveShift === 0
                ? "Original"
                : octaveShift > 0
                  ? `+${octaveShift}`
                  : octaveShift}
            </span>
          </div>
        </div>

        <div className="piano-octave-controls">
          <button
            type="button"
            onClick={() =>
              setOctaveShift((prev) => Math.max(-2, prev - 1))
            }
            disabled={octaveShift <= -2}
            aria-label="Bajar octava"
          >
            −
          </button>

          <button
            type="button"
            onClick={() => setOctaveShift(0)}
            disabled={octaveShift === 0}
            aria-label="Restablecer octava"
          >
            Reset
          </button>

          <button
            type="button"
            onClick={() =>
              setOctaveShift((prev) => Math.min(2, prev + 1))
            }
            disabled={octaveShift >= 2}
            aria-label="Subir octava"
          >
            +
          </button>
        </div>

        <div className="piano-midi-info">
          <span className="piano-input-icon">♫</span>

          <div>
            <strong>{midiStatus}</strong>
            <span>{midiDeviceName || "Conecta un teclado MIDI"}</span>
          </div>

          <button
            type="button"
            className="midi-connect-button"
            onClick={connectMidi}
            disabled={midiConnecting}
          >
            {midiConnecting ? "Conectando..." : "Conectar MIDI"}
          </button>
        </div>
      </div>

      <div className="piano-scroll">
        <div className="piano-keyboard">
          {whiteKeys.map(({ note }) => (
            <button
              key={note}
              className={`piano-key white-key ${
                pressedSet.has(note) ? "is-active active" : ""
              }`}
              type="button"
              aria-label={note}
              aria-pressed={pressedSet.has(note)}
              disabled={!loaded}
              onPointerDown={(e) => {
                e.preventDefault();

                e.currentTarget.setPointerCapture(e.pointerId);

                const soundNote = shiftNote(note, octaveShift);
                if (!soundNote) return;

                void setSourceNote(
                  `pointer:${e.pointerId}`,
                  note,
                  true,
                  soundNote
                );
              }}
              onPointerUp={(e) => {
                void setSourceNote(
                  `pointer:${e.pointerId}`,
                  note,
                  false
                );
              }}
              onPointerCancel={(e) => {
                void setSourceNote(
                  `pointer:${e.pointerId}`,
                  note,
                  false
                );
              }}
              onLostPointerCapture={(e) => {
                void setSourceNote(
                  `pointer:${e.pointerId}`,
                  note,
                  false
                );
              }}
            >
              {showKeyLabels && noteToKey[note] && (
                <span className="key-label">{noteToKey[note]}</span>
              )}
            </button>
          ))}

          {blackKeys.map(({ note, position }) => (
            <button
              key={note}
              className={`piano-key black-key ${
                pressedSet.has(note) ? "is-active active" : ""
              }`}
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

                const soundNote = shiftNote(note, octaveShift);
                if (!soundNote) return;

                void setSourceNote(
                  `pointer:${e.pointerId}`,
                  note,
                  true,
                  soundNote
                );
              }}
              onPointerUp={(e) => {
                void setSourceNote(
                  `pointer:${e.pointerId}`,
                  note,
                  false
                );
              }}
              onPointerCancel={(e) => {
                void setSourceNote(
                  `pointer:${e.pointerId}`,
                  note,
                  false
                );
              }}
              onLostPointerCapture={(e) => {
                void setSourceNote(
                  `pointer:${e.pointerId}`,
                  note,
                  false
                );
              }}
            >
              {showKeyLabels && noteToKey[note] && (
                <span className="key-label">{noteToKey[note]}</span>
              )}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
