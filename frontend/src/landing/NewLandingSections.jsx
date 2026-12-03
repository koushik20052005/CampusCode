import { useEffect, useRef, useState } from 'react';
import { Volume2, VolumeX } from 'lucide-react';
// Ported: video lives in the real app at public/videos/ (already there).
const campuscodeVideo = '/videos/what-is-campuscode.mp4';
import AvatarConvergenceSequence from './AvatarConvergenceSequence';

/* ------------------------------------------------------------------ */
/* 2. GREAT IDEAS NEED BUILDERS — VERBATIM from resource 2's repo     */
/*    (bilalhydercodes/campus-code-hackathon-2,                        */
/*    src/components/landing/SectionMission.tsx).                       */
/*    Only adaptations: TSX -> JSX (types stripped), and the section   */
/*    id is kept as "builders" so the header nav anchor (#builders)    */
/*    keeps working. No copy, colours, layout, or animation changed.   */
/*    The three lines are <div>s with explicit Tailwind font sizes —   */
/*    that is also what fixes the old ~13px bug (the old version used  */
/*    <p> tags, which the clone's global `.app-shell :is(p, li)         */
/*    { font-size: 13px !important; }` rule crushed).                   */
/* ------------------------------------------------------------------ */

export function BuildersSection() {
  const leftTextRef = useRef(null);
  const rightTextRef = useRef(null);

  return (
    <section id="builders" className="relative w-full bg-[#F7F7F4] py-16 md:py-24 overflow-visible">
      <div className="relative z-10 mx-auto max-w-[1320px] px-6 lg:px-11">
        {/* Horizontal Layout: Left Text - Center Animation - Right Text */}
        <div className="flex flex-col lg:flex-row items-center justify-between gap-8 lg:gap-4 w-full">
          {/* Left Column: Heading with editorial serif italic 'builders' */}
          <div
            ref={leftTextRef}
            className="flex-1 flex justify-center lg:justify-start w-full lg:w-auto relative z-10 will-change-transform transition-none"
          >
            <h2 className="font-inter text-[clamp(29.75px,3.325vw,45.5px)] font-normal leading-[1.14] tracking-[-0.01em] text-[#111111] text-center lg:text-left">
              Great ideas
              <br />
              need{' '}
              <span className="font-serif italic font-normal text-[#7665FF] text-[0.927em]">
                builders
              </span>
            </h2>
          </div>

          {/* Center Column: Avatar Convergence Sequence (Forms Circle & Floats Down to Highlighted Place) */}
          <div className="shrink-0 flex justify-center w-full lg:w-auto overflow-visible">
            <AvatarConvergenceSequence leftTextRef={leftTextRef} rightTextRef={rightTextRef} />
          </div>

          {/* Right Column: Three Statements */}
          <div
            ref={rightTextRef}
            className="flex-1 flex justify-center lg:justify-end w-full lg:w-auto relative z-10 will-change-transform transition-none"
          >
            <div className="flex flex-col justify-center space-y-3.5 font-inter text-[clamp(17.5px,1.925vw,26.25px)] font-normal text-[#111111] text-center lg:text-left">
              <div>
                Build with{' '}
                <span className="font-semibold text-[#7665FF]">developers.</span>
              </div>
              <div>
                Think with{' '}
                <span className="font-semibold text-[#82B91A]">designers.</span>
              </div>
              <div>
                Compete with{' '}
                <span className="relative inline-block font-bold text-[#111111]">
                  builders.
                  <span
                    className="absolute left-0 bottom-0.5 h-[3px] w-full rounded-full bg-[#A8E62E]"
                    aria-hidden="true"
                  />
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* 7. VIDEO — walkthrough, autoplay muted loop with sound toggle       */
/* ------------------------------------------------------------------ */

export function VideoSection() {
  const [isMuted, setIsMuted] = useState(true);
  const videoRef = useRef(null);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    video.muted = isMuted;
    void video.play().catch(() => {});
  }, [isMuted]);

  return (
    <section className="video-section section-wrap" id="watch" aria-labelledby="watch-heading">
      <div className="section-heading centered reveal">
        <p className="eyebrow">WATCH — WHAT IS CAMPUSCODE?</p>
        <h2 id="watch-heading">See it in motion.</h2>
        <p>A quick walkthrough of the platform — what it does, and how it fits into a hackathon.</p>
      </div>
      <div className="video-frame reveal">
        <video
          ref={videoRef}
          className="video-media"
          autoPlay
          muted={isMuted}
          loop
          playsInline
          preload="metadata"
          aria-label="CampusCode walkthrough"
        >
          <source src={campuscodeVideo} type="video/mp4" />
        </video>
        <button
          type="button"
          className="preview-sound-toggle"
          onClick={() => setIsMuted((muted) => !muted)}
          aria-label={isMuted ? 'Turn video sound on' : 'Turn video sound off'}
        >
          {isMuted ? <VolumeX size={15} aria-hidden="true" /> : <Volume2 size={15} aria-hidden="true" />}
          <span>{isMuted ? 'Sound off' : 'Sound on'}</span>
        </button>
      </div>
    </section>
  );
}
