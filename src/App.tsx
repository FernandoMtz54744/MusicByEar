
import "./App.css";
import Piano from "./componets/Piano/Piano";
import AudioPlayer from "./componets/AudioPlayer/AudioPlayer";

function App() {
  return (
    <main className="app">
      <header className="app-header">
        <div>
          <h1>Music By Ear</h1>
        </div>
      </header>

      <section className="workspace">
        <AudioPlayer />
        <Piano />
      </section>
    </main>
  );
}

export default App;
