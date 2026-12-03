import { useEffect, useRef } from 'react';
import { openSiteModal } from './SiteModals.jsx';
import './r4-footer.css';

const LINK_COLUMNS = [
  [
    { label: 'About', href: '#about' },
    { label: 'Hackathons', href: '#hackathons' },
    { label: 'How it works', href: '#how-it-works' },
    { label: 'Rules', modal: 'rules' },
  ],
  [
    { label: 'FAQ', modal: 'faq' },
    { label: 'Support', modal: 'contact' },
    { label: 'Contact', modal: 'contact' },
    { label: 'Terms', modal: 'terms' },
    { label: 'Privacy', modal: 'privacy' },
  ],
];

const ACCENT_COLORS = ['#7665ff', '#a8e62e'];

function ParticleWordmark() {
  const canvasRef = useRef(null);
  const containerRef = useRef(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;

    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    let particles = [];
    let animationId = null;
    let isVisible = false;
    let width = 0;
    let height = 0;
    const pointer = { x: -9999, y: -9999, active: false };

    const buildParticles = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const rect = container.getBoundingClientRect();
      width = Math.max(300, Math.floor(rect.width));
      height = Math.max(110, Math.floor(rect.height));

      canvas.width = width * dpr;
      canvas.height = height * dpr;
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;

      // Draw wordmark offscreen to sample particle positions
      const offscreen = document.createElement('canvas');
      offscreen.width = width;
      offscreen.height = height;
      const octx = offscreen.getContext('2d');

      const fontSize = Math.min(width * 0.165, height * 0.82) * 0.875;
      octx.clearRect(0, 0, width, height);
      octx.fillStyle = '#111111';
      octx.font = `900 ${fontSize}px Inter, ui-sans-serif, system-ui, sans-serif`;
      octx.textAlign = 'center';
      octx.textBaseline = 'middle';
      octx.fillText('CampusCode', width / 2, height / 2);

      const imageData = octx.getImageData(0, 0, width, height).data;
      const gap = width < 640 ? 4 : 6;
      const radius = width < 640 ? 1.4 : 2.0;

      particles = [];
      for (let y = 0; y < height; y += gap) {
        for (let x = 0; x < width; x += gap) {
          const alpha = imageData[(y * width + x) * 4 + 3];
          if (alpha > 128) {
            particles.push({
              x,
              y,
              originX: x,
              originY: y,
              vx: 0,
              vy: 0,
              size: radius,
              accent: ACCENT_COLORS[(x + y) % 2],
              energy: 0,
            });
          }
        }
      }
    };

    const render = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);

      const repelRadius = width < 640 ? 65 : 105;
      const repelRadiusSq = repelRadius * repelRadius;

      for (let i = 0; i < particles.length; i++) {
        const p = particles[i];

        if (!reduceMotion && pointer.active) {
          const dx = p.x - pointer.x;
          const dy = p.y - pointer.y;
          const distSq = dx * dx + dy * dy;

          if (distSq < repelRadiusSq && distSq > 0.01) {
            const dist = Math.sqrt(distSq);
            const force = (repelRadius - dist) / repelRadius;
            const angle = Math.atan2(dy, dx);
            p.vx += Math.cos(angle) * force * 4.2;
            p.vy += Math.sin(angle) * force * 4.2;
            p.energy = Math.min(1, p.energy + force * 0.35);
          }
        }

        // Spring back to origin
        p.vx += (p.originX - p.x) * 0.08;
        p.vy += (p.originY - p.y) * 0.08;
        p.vx *= 0.82;
        p.vy *= 0.82;
        p.x += p.vx;
        p.y += p.vy;
        p.energy *= 0.94;

        if (p.energy > 0.08) {
          ctx.fillStyle = p.accent;
          ctx.globalAlpha = 0.35 + p.energy * 0.65;
        } else {
          ctx.fillStyle = '#111111';
          ctx.globalAlpha = 0.16;
        }

        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size + p.energy * 0.9, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.globalAlpha = 1;

      if (!reduceMotion && isVisible) {
        animationId = requestAnimationFrame(render);
      }
    };

    const startLoop = () => {
      if (reduceMotion) {
        render();
        return;
      }
      if (!animationId && isVisible) {
        animationId = requestAnimationFrame(render);
      }
    };

    const stopLoop = () => {
      if (animationId) {
        cancelAnimationFrame(animationId);
        animationId = null;
      }
    };

    const handlePointerMove = (e) => {
      const rect = canvas.getBoundingClientRect();
      pointer.x = e.clientX - rect.left;
      pointer.y = e.clientY - rect.top;
      pointer.active = true;
    };

    const handlePointerLeave = () => {
      pointer.active = false;
    };

    const handleResize = () => {
      buildParticles();
      if (reduceMotion) render();
    };

    buildParticles();

    const observer = new IntersectionObserver(([entry]) => {
      isVisible = entry.isIntersecting;
      if (isVisible) {
        startLoop();
      } else {
        stopLoop();
      }
    });

    observer.observe(container);
    canvas.addEventListener('pointermove', handlePointerMove);
    canvas.addEventListener('pointerleave', handlePointerLeave);
    window.addEventListener('resize', handleResize);

    return () => {
      stopLoop();
      observer.disconnect();
      canvas.removeEventListener('pointermove', handlePointerMove);
      canvas.removeEventListener('pointerleave', handlePointerLeave);
      window.removeEventListener('resize', handleResize);
    };
  }, []);

  return (
    <div ref={containerRef} className="footer-wordmark-wrap" aria-hidden="true">
      <canvas ref={canvasRef} className="footer-wordmark-canvas" />
    </div>
  );
}

/** Redesigned CampusCode footer with simplified links and interactive particle wordmark. */
export default function Footer({ homePrefix = '' }) {
  return (
    <footer className="footer" id="footer">
      <div className="footer-main">
        <div className="footer-brand">
          <a href={homePrefix ? '/' : '#top'} className="footer-logo">
            <span className="footer-logo-mark">
              <span></span>
              <span></span>
              <span></span>
            </span>
            <span className="footer-logo-content">
              <span className="footer-logo-text">CAMPUSCODE</span>
              <span className="footer-logo-subtext">HACKATHON ARENA</span>
            </span>
          </a>

          <p className="footer-description">
            The student hackathon arena.
            <br />
            You build the idea, we run the competition.
          </p>

          <div className="footer-status">
            <span className="status-dot"></span>
            <span>ALL SYSTEMS OPERATIONAL</span>
          </div>
        </div>

        <nav className="footer-links-grid" aria-label="Footer navigation">
          {LINK_COLUMNS.map((col, idx) => (
            <div className="footer-column" key={idx}>
              {col.map((link) =>
                link.modal ? (
                  <button
                    type="button"
                    key={link.label}
                    className="footer-link-item"
                    onClick={() => openSiteModal(link.modal)}
                  >
                    <span>{link.label}</span>
                    <span className="footer-link-dot" aria-hidden="true"></span>
                  </button>
                ) : (
                  <a
                    href={`${homePrefix}${link.href}`}
                    key={link.label}
                    className="footer-link-item"
                  >
                    <span>{link.label}</span>
                    <span className="footer-link-dot" aria-hidden="true"></span>
                  </a>
                )
              )}
            </div>
          ))}
        </nav>
      </div>

      <ParticleWordmark />

      <div className="footer-bottom">
        <p>© 2026 CAMPUSCODE</p>
        <div className="footer-legal-links">
          <span>LEARN</span>
          <span>·</span>
          <span>BUILD</span>
          <span>·</span>
          <span>COMPETE</span>
          <span>·</span>
          <span>SHIP</span>
        </div>
        <span className="footer-location">CHENNAI · INDIA</span>
      </div>
    </footer>
  );
}
