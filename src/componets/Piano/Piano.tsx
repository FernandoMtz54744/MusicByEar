
import { useEffect, useRef, useState } from "react";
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

export default function Piano() {
  const sampler = useRef<Tone.Sampler | null>(null);
  const activeNotes = useRef(new Set<string>());

  const [loaded, setLoaded] = useState(false);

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
      onload: () => setLoaded(true),
    }).toDestination();

    sampler.current = piano;

    return () => {
      activeNotes.current.clear();
      piano.dispose();
      sampler.current = null;
    };
  }, []);

  async function playNote(note: string) {
    if (!loaded || activeNotes.current.has(note)) return;

    activeNotes.current.add(note);

    await Tone.start();

    if (activeNotes.current.has(note)) {
      sampler.current?.triggerAttack(note);
    }
  }

  function stopNote(note: string) {
    if (!activeNotes.current.has(note)) return;

    activeNotes.current.delete(note);
    sampler.current?.triggerRelease(note);
  }

  return (
    <div className="piano-container">
      <div className="piano-header">
        <div>
          <h2>Virtual Piano</h2>
          <p>3 octavas · 36 teclas</p>
        </div>

        <span className="piano-status">
          {loaded ? "● Piano listo" : "● Cargando muestras..."}
        </span>
      </div>

      <div className="piano-scroll">
        <div className="piano-keyboard">
          {whiteKeys.map(({ note }) => (
            <button
              key={note}
              className="piano-key white-key"
              type="button"
              aria-label={note}
              disabled={!loaded}
              onPointerDown={(e) => {
                e.preventDefault();
                e.currentTarget.setPointerCapture(e.pointerId);
                playNote(note);
              }}
              onPointerUp={() => stopNote(note)}
              onPointerCancel={() => stopNote(note)}
              onLostPointerCapture={() => stopNote(note)}
            />
          ))}

          {blackKeys.map(({ note, position }) => (
            <button
              key={note}
              className="piano-key black-key"
              type="button"
              aria-label={note}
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
            />
          ))}
        </div>
      </div>
    </div>
  );
}
