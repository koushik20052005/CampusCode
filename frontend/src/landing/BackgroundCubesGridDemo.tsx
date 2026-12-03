"use client";

import { lazy, Suspense } from "react";
import { motion, useReducedMotion } from "motion/react";
import { MagneticButton } from "./ui/magnetic-button";

const IsometricCubes = lazy(() =>
  import("./ui/background-cubes-grid").then(({ IsometricCubes }) => ({ default: IsometricCubes })),
);

const EASE_OUT = [0.215, 0.61, 0.355, 1] as const;

export default function BackgroundCubesGridDemo() {
  const reduceMotion = useReducedMotion();
  const fadeUp = (delay: number) => ({
    initial: reduceMotion ? false : { opacity: 0, y: 12, filter: "blur(7px)" },
    animate: { opacity: 1, y: 0, filter: "blur(0px)" },
    transition: { duration: reduceMotion ? 0 : 0.7, ease: EASE_OUT, delay },
  });

  return (
    <section
      id="hero"
      aria-labelledby="campuscode-hero-heading"
      className="cube-hero relative isolate flex min-h-[46rem] w-full items-start justify-center overflow-hidden px-5 py-24 sm:px-8"
    >
      <Suspense fallback={null}>
        <IsometricCubes
          className="-z-10"
          topColor="#f7f7f4"
          leftColor="#edede8"
          rightColor="#e5e5df"
          glowColor="#7665ff"
          glow={0.40}
          idleRipples={false}
        />
      </Suspense>
      <div className="cube-hero-content relative z-10 pointer-events-none mx-auto flex max-w-[1200px] flex-col items-center text-center antialiased">
        <motion.p
          {...fadeUp(0.06)}
          className="hero-lead"
        >
        </motion.p>
        <motion.h1
          id="campuscode-hero-heading"
          {...fadeUp(0.12)}
          className="hero-stack-headline"
        >
          BUILD.
          <br />
          <span className="hero-stack-outline">COMPETE.</span>
          <br />
          SHIP.
        </motion.h1>
        <motion.p
          {...fadeUp(0.48)}
          className="mt-7 max-w-[650px] text-[clamp(13.125px,1.181vw,15.75px)] leading-[1.65] text-pretty text-neutral-500"
        >
          CampusCode is the digital hackathon arena for students who don&apos;t just have ideas. Turn concepts into production software, compete in timed arenas, and ship to the world.
        </motion.p>
        <motion.div
          {...fadeUp(0.62)}
          className="pointer-events-auto mt-14 flex flex-row flex-wrap items-center justify-center gap-2"
        >
          <MagneticButton>
            <a href="#tracks" className="button button-dark">
              Explore Hackathons <span aria-hidden="true">→</span>
            </a>
          </MagneticButton>
          <a
            href="#watch"
            className="button button-outline"
          >
            See How It Works
          </a>
        </motion.div>
      </div>
    </section>
  );
}
