const backgroundVideo = "https://res.cloudinary.com/davvolc19/video/upload/v1784484423/Woman_developer_using_glowing_la__202607192325_rglnte.mp4";

export function LandingPage(): React.JSX.Element {
  return <main className="landing">
    <a className="skip-link landing-skip-link" href="#landing-content">Skip to content</a>
    <video className="landing-video" autoPlay loop muted playsInline preload="metadata" aria-hidden="true">
      <source src={backgroundVideo} type="video/mp4" />
    </video>
    <div className="landing-shade" aria-hidden="true" />

    <header className="landing-header">
      <a className="landing-brand" href="#top" aria-label="Tessyr home">
        <span aria-hidden="true">T</span>
        <strong>Tessyr</strong>
      </a>
      <p><span aria-hidden="true" />Policy active</p>
    </header>

    <section id="landing-content" className="landing-content">
      <p className="landing-kicker">Identity authority suite</p>
      <h1>Tessyr</h1>
      <p className="landing-claim">Every action has a reason.</p>
      <p className="landing-summary">Policy-bound access for the agents your business trusts.</p>
      <a className="landing-cta" href="#console">
        <span>Open authority console</span>
        <span aria-hidden="true">-&gt;</span>
      </a>
    </section>

    <footer className="landing-footer">
      <span>Scoped access</span>
      <span>Audit-ready decisions</span>
    </footer>
  </main>;
}
