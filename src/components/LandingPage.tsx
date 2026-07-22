import { useEffect, useRef, useState } from "react";
import { useReducedMotion } from "framer-motion";

const githubUrl = "https://github.com/prantikmedhi/Tessyr";

const scenes = [
  {
    id: "identity",
    clip: "/scroll-earth/vid/identity.mp4",
    poster: "/scroll-earth/posters/identity.jpg",
    eyebrow: "Tessyr / local authority gateway",
    title: "Check the action before the tool runs.",
    body: "Tessyr sits in front of an agent tool call. It checks the active grant and the requested payment before anything reaches the provider.",
    tags: ["Agent tool calls", "Local policy gateway"]
  },
  {
    id: "context",
    clip: "/scroll-earth/vid/context.mp4",
    poster: "/scroll-earth/posters/context.jpg",
    eyebrow: "01 / request context",
    title: "Start with the agent and its grant.",
    body: "Each request is tied to one agent, one active grant, and the parameters it wants to send. That context is what policy evaluates.",
    tags: ["Agent identity", "Active grant"]
  },
  {
    id: "decision",
    clip: "/scroll-earth/vid/decision.mp4",
    poster: "/scroll-earth/posters/decision.jpg",
    eyebrow: "02 / policy result",
    title: "Policy returns a clear outcome.",
    body: "Routine payments can proceed. Higher amounts wait for a finance approval, and disallowed requests never call the provider.",
    tags: ["Allow", "Approval required", "Deny"]
  },
  {
    id: "receipt",
    clip: "/scroll-earth/vid/receipt.mp4",
    poster: "/scroll-earth/posters/receipt.jpg",
    eyebrow: "03 / recorded receipt",
    title: "Every decision leaves a receipt.",
    body: "Tessyr records the request, the policy decision, and the execution result in an append-only evidence chain.",
    tags: ["Action hash", "Execution record"]
  },
  {
    id: "outcome",
    clip: "/scroll-earth/vid/outcome.mp4",
    poster: "/scroll-earth/posters/outcome.jpg",
    eyebrow: "Tessyr / try the flow",
    title: "Run the same flow in the console.",
    body: "Submit a payment, approve or reject the exact request, then inspect the receipt that comes back. The demo uses a simulator or Stripe test mode.",
    tags: ["Built-in simulator", "Stripe test mode"]
  }
];

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function ArrowIcon({ external = false }: { external?: boolean }): React.JSX.Element {
  return <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    {external ? <><path d="M7 17 17 7" /><path d="M8 7h9v9" /></> : <><path d="M5 12h14" /><path d="m13 6 6 6-6 6" /></>}
  </svg>;
}

export function LandingPage(): React.JSX.Element {
  const trackRef = useRef<HTMLDivElement>(null);
  const videoRefs = useRef<(HTMLVideoElement | null)[]>([]);
  const [progress, setProgress] = useState(0);
  const reduceMotion = useReducedMotion();
  const scaledProgress = Math.min(progress * scenes.length, scenes.length - Number.EPSILON);
  const activeScene = Math.floor(scaledProgress);
  const sceneProgress = scaledProgress - activeScene;

  useEffect(() => {
    if (reduceMotion) return;

    let frame = 0;
    let previousProgress = -1;

    const syncToScroll = () => {
      frame = 0;
      const track = trackRef.current;
      if (!track) return;

      const scrollRange = track.offsetHeight - window.innerHeight;
      const nextProgress = clamp((-track.getBoundingClientRect().top) / scrollRange, 0, 1);
      const scaled = Math.min(nextProgress * scenes.length, scenes.length - Number.EPSILON);
      const currentIndex = Math.floor(scaled);
      const currentProgress = scaled - currentIndex;
      const seek = (index: number, clipProgress: number) => {
        const video = videoRefs.current[index];
        if (!video || !Number.isFinite(video.duration) || video.seeking) return;
        const targetTime = Math.min(video.duration * 0.995, video.duration * clipProgress);
        if (Math.abs(video.currentTime - targetTime) > 0.025) video.currentTime = targetTime;
      };

      seek(currentIndex, currentProgress);
      if (currentProgress > 0.9 && currentIndex < scenes.length - 1) {
        seek(currentIndex + 1, (currentProgress - 0.9) * 0.6);
      }
      if (Math.abs(nextProgress - previousProgress) > 0.001) {
        previousProgress = nextProgress;
        setProgress(nextProgress);
      }
    };

    const requestSync = () => {
      if (!frame) frame = window.requestAnimationFrame(syncToScroll);
    };

    requestSync();
    window.addEventListener("scroll", requestSync, { passive: true });
    window.addEventListener("resize", requestSync);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener("scroll", requestSync);
      window.removeEventListener("resize", requestSync);
    };
  }, [reduceMotion]);

  return <main id="top" className="scroll-earth">
    <a className="skip-link scroll-earth-skip-link" href="#landing-content">Skip to content</a>

    <div className="scroll-earth-track" ref={trackRef}>
      <div className="scroll-earth-pinned">
        {scenes.map((scene, index) => {
          const isCurrent = index === activeScene;
          const isIncoming = index === activeScene + 1 && sceneProgress > 0.9;
          const opacity = isCurrent ? 1 : isIncoming ? (sceneProgress - 0.9) * 10 : 0;
          return <video
            className="scroll-earth-video"
            key={scene.id}
            muted
            playsInline
            preload={index < 2 ? "auto" : "metadata"}
            poster={scene.poster}
            ref={(element) => { videoRefs.current[index] = element; }}
            style={{ opacity, zIndex: isIncoming ? -3 : -4 }}
            aria-hidden="true"
          >
            <source src={scene.clip} type="video/mp4" />
          </video>;
        })}
        <div className="scroll-earth-vignette" aria-hidden="true" />
        <div className="scroll-earth-grain" aria-hidden="true" />

        <header className="scroll-earth-header">
          <a className="scroll-earth-brand" href="#top" aria-label="Tessyr home">
            <span aria-hidden="true">T</span>
            <strong>Tessyr</strong>
          </a>
          <p><span aria-hidden="true" />Local demo</p>
        </header>

        <section id="landing-content" className="scroll-earth-content" aria-live="polite">
          {scenes.map((scene, index) => <article className={`scroll-earth-scene ${activeScene === index ? "scroll-earth-scene--active" : ""}`} aria-hidden={activeScene !== index} key={scene.id}>
            <p className="scroll-earth-kicker">{scene.eyebrow}</p>
            {index === 0 ? <h1>{scene.title}</h1> : <h2>{scene.title}</h2>}
            <p className="scroll-earth-summary">{scene.body}</p>
            {index === 0 && <div className="scroll-earth-actions">
              <a className="scroll-earth-cta scroll-earth-cta--primary" href="#console">
                <span>Open demo console</span>
                <ArrowIcon />
              </a>
              <a className="scroll-earth-cta scroll-earth-cta--secondary" href={githubUrl} target="_blank" rel="noreferrer">
                <span>View source on GitHub</span>
                <ArrowIcon external />
              </a>
            </div>}
            {index === scenes.length - 1 && <div className="scroll-earth-actions scroll-earth-actions--final">
              <a className="scroll-earth-cta scroll-earth-cta--primary" href="#console"><span>Open demo console</span><ArrowIcon /></a>
              <a className="scroll-earth-cta scroll-earth-cta--secondary" href={githubUrl} target="_blank" rel="noreferrer"><span>View source on GitHub</span><ArrowIcon external /></a>
            </div>}
            <ul className="scroll-earth-tags" aria-label="Scene details">
              {scene.tags.map((tag) => <li key={tag}>{tag}</li>)}
            </ul>
          </article>)}
        </section>

        <div className="scroll-earth-route" aria-hidden="true">
          {scenes.map((scene, index) => <span className={activeScene === index ? "scroll-earth-route--active" : ""} key={scene.eyebrow}><i />{String(index + 1).padStart(2, "0")}</span>)}
        </div>

        <footer className="scroll-earth-footer">
          <span>{reduceMotion ? "Motion paused" : "Scroll to scrub the video"}</span>
          <span>Grant / decision / receipt</span>
        </footer>
      </div>
    </div>
  </main>;
}
