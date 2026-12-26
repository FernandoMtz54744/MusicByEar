
import { useEffect, useRef, useState, type ChangeEvent } from "react";
import "./AudioPlayer.css";

// Tipos mínimos de la API oficial de YouTube
type YouTubePlayer = {
  playVideo: () => void;
  pauseVideo: () => void;
  seekTo: (seconds: number, allowSeekAhead: boolean) => void;
  setVolume: (volume: number) => void;
  mute: () => void;
  unMute: () => void;
  isMuted: () => boolean;
  getCurrentTime: () => number;
  getDuration: () => number;
  getPlayerState: () => number;
  destroy: () => void;
};

type YouTubeAPI = {
  Player: new (
    element: HTMLElement,
    options: {
      videoId: string;
      playerVars?: Record<string, number>;
      events?: {
        onReady?: (event: { target: YouTubePlayer }) => void;
        onStateChange?: (event: {
          target: YouTubePlayer;
          data: number;
        }) => void;
        onError?: (event: { data: number }) => void;
      };
    }
  ) => YouTubePlayer;
  PlayerState: {
    UNSTARTED: number;
    ENDED: number;
    PLAYING: number;
    PAUSED: number;
    BUFFERING: number;
    CUED: number;
  };
};

declare global {
  interface Window {
    YT?: YouTubeAPI;
    onYouTubeIframeAPIReady?: () => void;
  }
}

let youtubeApiPromise: Promise<YouTubeAPI> | null = null;

function loadYouTubeAPI(): Promise<YouTubeAPI> {
  if (window.YT) return Promise.resolve(window.YT);
  if (youtubeApiPromise) return youtubeApiPromise;

  youtubeApiPromise = new Promise((resolve, reject) => {
    const previousCallback = window.onYouTubeIframeAPIReady;

    window.onYouTubeIframeAPIReady = () => {
      previousCallback?.();

      if (window.YT) {
        resolve(window.YT);
      } else {
        reject(new Error("No se pudo inicializar la API de YouTube."));
      }
    };

    let script = document.querySelector<HTMLScriptElement>(
      'script[src="https://www.youtube.com/iframe_api"]'
    );

    if (!script) {
      script = document.createElement("script");
      script.src = "https://www.youtube.com/iframe_api";
      script.async = true;
      document.head.appendChild(script);
    }

    script.onerror = () => {
      youtubeApiPromise = null;
      reject(new Error("No se pudo cargar la API de YouTube."));
    };
  });

  return youtubeApiPromise;
}

type PlayerMode = "local" | "youtube";

function extractYouTubeId(value: string): string | null {
  try {
    const url = new URL(value);
    const host = url.hostname.replace("www.", "");

    let id: string | null = null;

    if (host === "youtu.be") {
      id = url.pathname.split("/")[1];
    } else if (
      host === "youtube.com" ||
      host === "m.youtube.com" ||
      host === "music.youtube.com"
    ) {
      if (url.pathname === "/watch") {
        id = url.searchParams.get("v");
      } else {
        const parts = url.pathname.split("/");

        if (["embed", "shorts", "live"].includes(parts[1])) {
          id = parts[2];
        }
      }
    }

    return id && /^[a-zA-Z0-9_-]{11}$/.test(id) ? id : null;
  } catch {
    return null;
  }
}

function formatTime(seconds: number) {
  if (!Number.isFinite(seconds)) return "0:00";

  const minutes = Math.floor(seconds / 60);
  const remainingSeconds = Math.floor(seconds % 60);

  return `${minutes}:${remainingSeconds.toString().padStart(2, "0")}`;
}

export default function AudioPlayer() {
  const audioRef = useRef<HTMLAudioElement>(null);
  const youtubeContainerRef = useRef<HTMLDivElement>(null);
  const youtubePlayer = useRef<YouTubePlayer | null>(null);

  const [mode, setMode] = useState<PlayerMode>("local");

  // Audio local
  const [audioUrl, setAudioUrl] = useState("");
  const [fileName, setFileName] = useState("");
  const [isPlaying, setIsPlaying] = useState(false);
  const [duration, setDuration] = useState(0);
  const [currentTime, setCurrentTime] = useState(0);
  const [speed, setSpeed] = useState(1);
  const [volume, setVolume] = useState(0.8);

  // Loop local
  const [loopA, setLoopA] = useState<number | null>(null);
  const [loopB, setLoopB] = useState<number | null>(null);
  const [loopEnabled, setLoopEnabled] = useState(false);

  // YouTube
  const [youtubeUrl, setYoutubeUrl] = useState("");
  const [youtubeId, setYoutubeId] = useState("");
  const [youtubeError, setYoutubeError] = useState("");
  const [youtubeReady, setYoutubeReady] = useState(false);
  const [youtubeVolume, setYoutubeVolume] = useState(80);
  const [youtubeMuted, setYoutubeMuted] = useState(false);
  const [youtubePlaying, setYoutubePlaying] = useState(false);
  const [youtubeCurrentTime, setYoutubeCurrentTime] = useState(0);
  const [youtubeDuration, setYoutubeDuration] = useState(0);

  // Loop YouTube
  const [youtubeLoopA, setYoutubeLoopA] = useState<number | null>(null);
  const [youtubeLoopB, setYoutubeLoopB] = useState<number | null>(null);
  const [youtubeLoopEnabled, setYoutubeLoopEnabled] = useState(false);

  // Liberar URL del archivo local
  useEffect(() => {
    return () => {
      if (audioUrl) URL.revokeObjectURL(audioUrl);
    };
  }, [audioUrl]);

  // Aplicar velocidad y volumen local
  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.playbackRate = speed;
      audioRef.current.volume = volume;
    }
  }, [speed, volume, audioUrl]);

  // Pausar el otro reproductor al cambiar de modo
  useEffect(() => {
    if (mode === "youtube") {
      audioRef.current?.pause();
      setIsPlaying(false);
    } else {
      youtubePlayer.current?.pauseVideo();
      setYoutubePlaying(false);
    }
  }, [mode]);

  // Crear el reproductor de YouTube
  useEffect(() => {
    if (mode !== "youtube" || !youtubeId) return;

    let cancelled = false;
    let createdPlayer: YouTubePlayer | null = null;

    setYoutubeReady(false);
    setYoutubePlaying(false);
    setYoutubeCurrentTime(0);
    setYoutubeDuration(0);

    async function initializePlayer() {
      try {
        const YT = await loadYouTubeAPI();

        if (cancelled || !youtubeContainerRef.current) return;

        createdPlayer = new YT.Player(youtubeContainerRef.current, {
          videoId: youtubeId,
          playerVars: {
            controls: 1,
            rel: 0,
            playsinline: 1,
          },
          events: {
            onReady: (event) => {
              if (cancelled) return;

              youtubePlayer.current = event.target;
              event.target.setVolume(youtubeVolume);

              if (youtubeMuted) {
                event.target.mute();
              }

              setYoutubeDuration(event.target.getDuration());
              setYoutubeReady(true);
            },

            onStateChange: (event) => {
              if (cancelled) return;

              const playing =
                event.data === YT.PlayerState.PLAYING;

              setYoutubePlaying(playing);

              if (playing) {
                setYoutubeDuration(event.target.getDuration());
              }

              if (event.data === YT.PlayerState.ENDED) {
                setYoutubeCurrentTime(event.target.getDuration());
              }
            },

            onError: (event) => {
              if (!cancelled) {
                setYoutubeError(
                  `YouTube no pudo reproducir este video (código ${event.data}).`
                );
              }
            },
          },
        });
      } catch (error) {
        console.error(error);

        if (!cancelled) {
          setYoutubeError("No se pudo cargar el reproductor de YouTube.");
        }
      }
    }

    initializePlayer();

    return () => {
      cancelled = true;

      createdPlayer?.destroy();

      if (youtubePlayer.current === createdPlayer) {
        youtubePlayer.current = null;
      }

      setYoutubeReady(false);
      setYoutubePlaying(false);
    };
  }, [youtubeId, mode]);

  // Aplicar volumen de YouTube
  useEffect(() => {
    const player = youtubePlayer.current;
    if (!player || !youtubeReady) return;

    player.setVolume(youtubeVolume);

    if (youtubeMuted) {
      player.mute();
    } else {
      player.unMute();
    }
  }, [youtubeVolume, youtubeMuted, youtubeReady]);

  // Actualizar tiempo y controlar Loop A-B de YouTube
  useEffect(() => {
    if (!youtubePlaying || !youtubeReady) return;

    const interval = window.setInterval(() => {
      const player = youtubePlayer.current;
      if (!player) return;

      const time = player.getCurrentTime();

      if (
        youtubeLoopEnabled &&
        youtubeLoopA !== null &&
        youtubeLoopB !== null &&
        time >= youtubeLoopB
      ) {
        player.seekTo(youtubeLoopA, true);
        setYoutubeCurrentTime(youtubeLoopA);
        return;
      }

      setYoutubeCurrentTime(time);
    }, 100);

    return () => window.clearInterval(interval);
  }, [
    youtubePlaying,
    youtubeReady,
    youtubeLoopEnabled,
    youtubeLoopA,
    youtubeLoopB,
  ]);

  // Funciones de audio local
  function loadAudio(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;

    const url = URL.createObjectURL(file);

    setAudioUrl(url);
    setFileName(file.name);
    setIsPlaying(false);
    setCurrentTime(0);
    setDuration(0);
    setLoopA(null);
    setLoopB(null);
    setLoopEnabled(false);

    event.target.value = "";
  }

  async function togglePlayback() {
    const audio = audioRef.current;
    if (!audio || !audioUrl) return;

    if (audio.paused) {
      try {
        await audio.play();
      } catch (error) {
        console.error("No se pudo reproducir el audio:", error);
        setIsPlaying(false);
      }
    } else {
      audio.pause();
    }
  }

  function handleTimeUpdate() {
    const audio = audioRef.current;
    if (!audio) return;

    if (
      loopEnabled &&
      loopA !== null &&
      loopB !== null &&
      audio.currentTime >= loopB
    ) {
      audio.currentTime = loopA;
    }

    setCurrentTime(audio.currentTime);
  }

  function setPointA() {
    const audio = audioRef.current;
    if (!audio) return;

    setLoopA(audio.currentTime);
    setLoopB(null);
    setLoopEnabled(false);
  }

  function setPointB() {
    const audio = audioRef.current;
    if (!audio || loopA === null) return;

    if (audio.currentTime <= loopA) {
      alert("El punto B debe ser posterior al punto A.");
      return;
    }

    setLoopB(audio.currentTime);
    setLoopEnabled(true);
  }

  function seek(value: number) {
    const audio = audioRef.current;
    if (!audio) return;

    audio.currentTime = value;
    setCurrentTime(value);
  }

  // Funciones de YouTube
  function loadYouTube() {
    const id = extractYouTubeId(youtubeUrl.trim());

    if (!id) {
      setYoutubeError("El enlace de YouTube no parece ser válido.");
      setYoutubeId("");
      return;
    }

    setYoutubeError("");
    setYoutubeLoopA(null);
    setYoutubeLoopB(null);
    setYoutubeLoopEnabled(false);
    setYoutubeId(id);
  }

  function markYouTubeA() {
    const player = youtubePlayer.current;
    if (!player || !youtubeReady) return;

    setYoutubeLoopA(player.getCurrentTime());
    setYoutubeLoopB(null);
    setYoutubeLoopEnabled(false);
  }

  function markYouTubeB() {
    const player = youtubePlayer.current;
    if (!player || !youtubeReady || youtubeLoopA === null) return;

    const time = player.getCurrentTime();

    if (time <= youtubeLoopA) {
      alert("El punto B debe ser posterior al punto A.");
      return;
    }

    setYoutubeLoopB(time);
    setYoutubeLoopEnabled(true);
  }

  function toggleYouTubeLoop() {
    if (youtubeLoopA === null || youtubeLoopB === null) return;

    setYoutubeLoopEnabled((previous) => !previous);
  }

  function clearYouTubeLoop() {
    setYoutubeLoopA(null);
    setYoutubeLoopB(null);
    setYoutubeLoopEnabled(false);
  }

  function toggleYouTubeMute() {
    setYoutubeMuted((previous) => !previous);
  }

  function seekYouTube(value: number) {
    const player = youtubePlayer.current;
    if (!player || !youtubeReady) return;

    player.seekTo(value, true);
    setYoutubeCurrentTime(value);
  }

  return (
    <section className="audio-player">
      <div className="audio-header">
        <div>
          <h2>Reproductor de audio</h2>
          <p>Escucha y analiza tus canciones</p>
        </div>
      </div>

      <div className="player-tabs">
        <button
          className={mode === "local" ? "player-tab active" : "player-tab"}
          onClick={() => setMode("local")}
        >
          Archivo local
        </button>

        <button
          className={mode === "youtube" ? "player-tab active" : "player-tab"}
          onClick={() => setMode("youtube")}
        >
          YouTube
        </button>
      </div>

      {mode === "local" && (
        <>
          <div className="audio-header">
            <div className="audio-file">
              <span className="audio-icon">♫</span>
              <div className="audio-file-info">
                <strong>{fileName || "Ninguna canción cargada"}</strong>
                <span>
                  {audioUrl
                    ? "Archivo listo para reproducir"
                    : "Selecciona un archivo de audio"}
                </span>
              </div>
            </div>

            <label className="upload-button">
              <input type="file" accept="audio/*" onChange={loadAudio} />
              <span>＋ Cargar canción</span>
            </label>
          </div>

          <audio
            ref={audioRef}
            src={audioUrl || undefined}
            onLoadedMetadata={() => {
              if (audioRef.current) {
                setDuration(audioRef.current.duration);
              }
            }}
            onTimeUpdate={handleTimeUpdate}
            onEnded={() => setIsPlaying(false)}
            onPause={() => setIsPlaying(false)}
            onPlay={() => setIsPlaying(true)}
          />

          <div className="audio-progress">
            <input
              type="range"
              min="0"
              max={duration || 0}
              step="0.1"
              value={Math.min(currentTime, duration || 0)}
              disabled={!audioUrl}
              onChange={(e) => seek(Number(e.target.value))}
            />

            <div className="audio-time">
              <span>{formatTime(currentTime)}</span>
              <span>{formatTime(duration)}</span>
            </div>
          </div>

          <div className="audio-main-controls">
            <button
              className="play-button"
              onClick={togglePlayback}
              disabled={!audioUrl}
            >
              {isPlaying ? "Ⅱ" : "▶"}
            </button>

            <div className="speed-control">
              <div className="speed-header">
                <label>Velocidad</label>
                <strong>{Math.round(speed * 100)}%</strong>
                <button
                  className="speed-reset"
                  onClick={() => setSpeed(1)}
                  disabled={!audioUrl || speed === 1}
                >
                  Restablecer
                </button>
              </div>

              <input
                type="range"
                min="0.1"
                max="1.2"
                step="0.01"
                value={speed}
                onChange={(e) => setSpeed(Number(e.target.value))}
                disabled={!audioUrl}
              />
            </div>

            <div className="volume-control">
              <label>Volumen</label>
              <input
                type="range"
                min="0"
                max="1"
                step="0.05"
                value={volume}
                onChange={(e) => setVolume(Number(e.target.value))}
                disabled={!audioUrl}
              />
            </div>
          </div>

          <div className="loop-section">
            <div className="loop-header">
              <strong>Repetir fragmento (Loop A-B)</strong>

              <button
                className={loopEnabled ? "loop-toggle active" : "loop-toggle"}
                onClick={() => {
                  if (loopA !== null && loopB !== null) {
                    setLoopEnabled((previous) => !previous);
                  }
                }}
                disabled={loopA === null || loopB === null}
              >
                {loopEnabled ? "Loop activado" : "Loop desactivado"}
              </button>
            </div>

            <div className="loop-controls">
              <button onClick={setPointA} disabled={!audioUrl}>
                Marcar A
                <span>{loopA !== null ? formatTime(loopA) : "--:--"}</span>
              </button>

              <button onClick={setPointB} disabled={!audioUrl || loopA === null}>
                Marcar B
                <span>{loopB !== null ? formatTime(loopB) : "--:--"}</span>
              </button>

              <button
                className="reset-loop"
                onClick={() => {
                  setLoopA(null);
                  setLoopB(null);
                  setLoopEnabled(false);
                }}
                disabled={loopA === null && loopB === null}
              >
                Limpiar
              </button>
            </div>
          </div>
        </>
      )}

      {mode === "youtube" && (
        <div className="youtube-section">
          <h3>Reproducir desde YouTube</h3>
          <p>Pega el enlace de la canción que quieres analizar.</p>

          <div className="youtube-input-row">
            <input
              type="url"
              placeholder="https://www.youtube.com/watch?v=..."
              value={youtubeUrl}
              onChange={(e) => setYoutubeUrl(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") loadYouTube();
              }}
            />

            <button onClick={loadYouTube}>Cargar</button>
          </div>

          {youtubeError && (
            <p className="youtube-error">{youtubeError}</p>
          )}

          {youtubeId && (
            <>
              <div className="youtube-video">
                <div
                  ref={youtubeContainerRef}
                  className="youtube-player-container"
                />
              </div>

              {!youtubeReady && (
                <p className="youtube-loading">Cargando reproductor...</p>
              )}

              <div className="youtube-progress">
                <input
                  type="range"
                  min="0"
                  max={youtubeDuration || 0}
                  step="0.1"
                  value={Math.min(
                    youtubeCurrentTime,
                    youtubeDuration || 0
                  )}
                  disabled={!youtubeReady || !youtubeDuration}
                  onChange={(e) => seekYouTube(Number(e.target.value))}
                />

                <div className="audio-time">
                  <span>{formatTime(youtubeCurrentTime)}</span>
                  <span>{formatTime(youtubeDuration)}</span>
                </div>
              </div>

              <div className="youtube-volume">
                <div className="youtube-volume-header">
                  <label>Volumen de YouTube</label>
                  <strong>{youtubeMuted ? "Silenciado" : `${youtubeVolume}%`}</strong>
                </div>

                <div className="youtube-volume-controls">
                  <button
                    className="youtube-mute"
                    onClick={toggleYouTubeMute}
                    disabled={!youtubeReady}
                  >
                    {youtubeMuted ? "Activar sonido" : "Silenciar"}
                  </button>

                  <input
                    type="range"
                    min="0"
                    max="100"
                    step="1"
                    value={youtubeVolume}
                    onChange={(e) => {
                      setYoutubeVolume(Number(e.target.value));
                      if (Number(e.target.value) > 0) {
                        setYoutubeMuted(false);
                      }
                    }}
                    disabled={!youtubeReady}
                  />
                </div>
              </div>

              <div className="loop-section">
                <div className="loop-header">
                  <strong>Repetir fragmento (Loop A-B)</strong>

                  <button
                    className={
                      youtubeLoopEnabled
                        ? "loop-toggle active"
                        : "loop-toggle"
                    }
                    onClick={toggleYouTubeLoop}
                    disabled={
                      !youtubeReady ||
                      youtubeLoopA === null ||
                      youtubeLoopB === null
                    }
                  >
                    {youtubeLoopEnabled
                      ? "Loop activado"
                      : "Loop desactivado"}
                  </button>
                </div>

                <div className="loop-controls">
                  <button
                    onClick={markYouTubeA}
                    disabled={!youtubeReady || !youtubePlaying}
                  >
                    Marcar A
                    <span>
                      {youtubeLoopA !== null
                        ? formatTime(youtubeLoopA)
                        : "--:--"}
                    </span>
                  </button>

                  <button
                    onClick={markYouTubeB}
                    disabled={
                      !youtubeReady ||
                      !youtubePlaying ||
                      youtubeLoopA === null
                    }
                  >
                    Marcar B
                    <span>
                      {youtubeLoopB !== null
                        ? formatTime(youtubeLoopB)
                        : "--:--"}
                    </span>
                  </button>

                  <button
                    className="reset-loop"
                    onClick={clearYouTubeLoop}
                    disabled={
                      youtubeLoopA === null && youtubeLoopB === null
                    }
                  >
                    Limpiar
                  </button>
                </div>
              </div>

              <p className="youtube-note">
                El volumen, la búsqueda y el loop se controlan desde esta
                aplicación. La precisión del loop depende del reproductor
                y de la conexión a YouTube.
              </p>
            </>
          )}
        </div>
      )}
    </section>
  );
}
