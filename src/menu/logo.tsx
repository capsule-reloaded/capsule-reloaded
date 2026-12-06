// The Capsule Reloaded logo of the new menus, drawn in SVG: the red and yellow capsule of the app icon and the TV
// banner (tools/brand), and the name in the menus' display font, CAPSULE in the red of the original's logo,
// RELOADED in its yellow, both with a dark outline and a shine. The capsule rocks gently (CSS, .logo-cap): a picture
// of its own under the name's, turned by the graphics card, so that nothing is drawn again while it rocks.

import type { JSX } from 'preact';

const W = 820;
const H = 250;

export function Logo(props: { class?: string }): JSX.Element {
  const word = { 'font-family': "'Lilita One', system-ui, sans-serif", stroke: '#060a2c', 'paint-order': 'stroke', 'stroke-linejoin': 'round' } as const;
  return (
    <div class={`logo ${props.class ?? ''}`} role="img" aria-label="Capsule Reloaded">
      <div class="logo-cap">
        <svg viewBox={`0 0 ${W} ${H}`} aria-hidden="true">
          <defs>
            <linearGradient id="lg-cap-red" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stop-color="#ff6a60" />
              <stop offset="0.5" stop-color="#e9141c" />
              <stop offset="1" stop-color="#8f0010" />
            </linearGradient>
            <linearGradient id="lg-cap-yellow" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stop-color="#fff27a" />
              <stop offset="0.5" stop-color="#ffd400" />
              <stop offset="1" stop-color="#b98300" />
            </linearGradient>
            <clipPath id="lg-body">
              <rect x="-85" y="-37" width="170" height="74" rx="37" />
            </clipPath>
          </defs>
          <g transform="translate(122 128)">
            <g transform="rotate(-32)">
              <rect x="-88" y="-28" width="176" height="82" rx="41" fill="#000" opacity="0.35" />
              <rect x="-92" y="-44" width="184" height="88" rx="44" fill="#060a2c" />
              <g clip-path="url(#lg-body)">
                <rect x="-85" y="-37" width="85" height="74" fill="url(#lg-cap-red)" />
                <rect x="0" y="-37" width="85" height="74" fill="url(#lg-cap-yellow)" />
                <rect x="-2.5" y="-37" width="5" height="74" fill="#060a2c" opacity="0.55" />
                <rect x="-69" y="-28" width="58" height="15" rx="7.5" fill="#fff" opacity="0.5" />
                <rect x="11" y="-28" width="56" height="15" rx="7.5" fill="#fff" opacity="0.6" />
              </g>
            </g>
          </g>
        </svg>
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} aria-hidden="true">
        <defs>
          <linearGradient id="lg-red" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stop-color="#ff8a7a" />
            <stop offset="0.45" stop-color="#f0222a" />
            <stop offset="1" stop-color="#9a0614" />
          </linearGradient>
          <linearGradient id="lg-yellow" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stop-color="#fff7b0" />
            <stop offset="0.5" stop-color="#ffd400" />
            <stop offset="1" stop-color="#d08a00" />
          </linearGradient>
        </defs>
        <text x="250" y="128" font-size="142" letter-spacing="2" fill="url(#lg-red)" stroke-width="18" {...word}>
          CAPSULE
        </text>
        <text x="256" y="218" font-size="78" letter-spacing="15" fill="url(#lg-yellow)" stroke-width="14" {...word}>
          RELOADED
        </text>
      </svg>
    </div>
  );
}

/**
 * The logo's capsule alone (the Play button of the main menu): red and yellow halves, a dark outline and a shine,
 * lying at `angle` degrees. Its own gradient names, so that it can be on the page with the logo.
 */
export function CapsuleMark(props: { class?: string; angle?: number }): JSX.Element {
  return (
    <svg class={props.class ?? 'cap-mark'} viewBox="-100 -60 200 120" aria-hidden="true">
      <defs>
        <linearGradient id="cm-red" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stop-color="#ff6a60" />
          <stop offset="0.5" stop-color="#e9141c" />
          <stop offset="1" stop-color="#8f0010" />
        </linearGradient>
        <linearGradient id="cm-yellow" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stop-color="#fff27a" />
          <stop offset="0.5" stop-color="#ffd400" />
          <stop offset="1" stop-color="#b98300" />
        </linearGradient>
        <clipPath id="cm-body">
          <rect x="-85" y="-37" width="170" height="74" rx="37" />
        </clipPath>
      </defs>
      <g transform={`rotate(${props.angle ?? 0})`}>
        <rect x="-92" y="-44" width="184" height="88" rx="44" fill="#2a1200" />
        <g clip-path="url(#cm-body)">
          <rect x="-85" y="-37" width="85" height="74" fill="url(#cm-red)" />
          <rect x="0" y="-37" width="85" height="74" fill="url(#cm-yellow)" />
          <rect x="-2.5" y="-37" width="5" height="74" fill="#2a1200" opacity="0.55" />
          <rect x="-69" y="-28" width="58" height="15" rx="7.5" fill="#fff" opacity="0.5" />
          <rect x="11" y="-28" width="56" height="15" rx="7.5" fill="#fff" opacity="0.6" />
        </g>
      </g>
    </svg>
  );
}
