// Line icons of the menus (drawn here: no icon font, nothing downloaded).

import type { JSX } from 'preact';

export type IconName = 'globe' | 'pad' | 'cup' | 'gear' | 'exit' | 'keyboard' | 'remote' | 'touch' | 'link' | 'home' | 'retro' | 'users' | 'help' | 'bot' | 'calendar' | 'share' | 'play' | 'restart';

export function Icon(props: { name: IconName; class?: string }): JSX.Element {
  const p = { fill: 'none', stroke: 'currentColor', 'stroke-width': 2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' } as const;
  let body: JSX.Element;
  switch (props.name) {
    case 'globe':
      body = (
        <g {...p}>
          <circle cx="12" cy="12" r="8.5" />
          <path d="M3.5 12h17M12 3.5c2.5 2.6 3.6 5.4 3.6 8.5s-1.1 5.9-3.6 8.5M12 3.5C9.5 6.1 8.4 8.9 8.4 12s1.1 5.9 3.6 8.5" />
        </g>
      );
      break;
    case 'pad':
      body = (
        <g {...p}>
          <path d="M7.5 7h9a5 5 0 0 1 4.8 6.4l-1 3.5a2.5 2.5 0 0 1-4.2 1L14 16h-4l-2.1 1.9a2.5 2.5 0 0 1-4.2-1l-1-3.5A5 5 0 0 1 7.5 7z" />
          <path d="M8 10.5v3M6.5 12h3" />
          <circle cx="15.5" cy="11" r="0.6" fill="currentColor" />
          <circle cx="17.5" cy="13" r="0.6" fill="currentColor" />
        </g>
      );
      break;
    case 'cup':
      body = (
        <g {...p}>
          <path d="M8 4h8v5a4 4 0 0 1-8 0z" />
          <path d="M8 6H5a3 3 0 0 0 3 4M16 6h3a3 3 0 0 1-3 4M12 13v3M8.5 20h7M9.5 16.5h5l.5 3.5h-6z" />
        </g>
      );
      break;
    case 'gear':
      body = (
        <g {...p}>
          <circle cx="12" cy="12" r="3" />
          <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" />
        </g>
      );
      break;
    case 'exit':
      body = (
        <g {...p}>
          <path d="M14 4h4a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-4M10 16l-4-4 4-4M6 12h10" />
        </g>
      );
      break;
    case 'keyboard':
      body = (
        <g {...p}>
          <rect x="2.5" y="6" width="19" height="12" rx="2" />
          <path d="M6 10h.01M9 10h.01M12 10h.01M15 10h.01M18 10h.01M6 14h.01M18 14h.01M9 14h6" />
        </g>
      );
      break;
    case 'remote':
      body = (
        <g {...p}>
          <rect x="7" y="2.5" width="10" height="19" rx="5" />
          <circle cx="12" cy="9" r="2.6" />
          <path d="M10 15.5h.01M14 15.5h.01" />
        </g>
      );
      break;
    case 'touch':
      body = (
        <g {...p}>
          <rect x="6" y="2.5" width="12" height="19" rx="2.5" />
          <path d="M11 18.5h2" />
        </g>
      );
      break;
    case 'link':
      body = (
        <g {...p}>
          <path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" />
        </g>
      );
      break;
    case 'home':
      body = (
        <g {...p}>
          <path d="M4 11l8-7 8 7v8a1 1 0 0 1-1 1h-4v-6h-6v6H5a1 1 0 0 1-1-1z" />
        </g>
      );
      break;
    case 'retro':
      body = (
        <g {...p}>
          <rect x="3" y="4" width="18" height="12" rx="1.5" />
          <path d="M9 20h6M12 16v4" />
          <path d="M7 8h5v3H7z" fill="currentColor" stroke="none" />
        </g>
      );
      break;
    case 'bot':
      body = (
        <g {...p}>
          <rect x="4.5" y="8" width="15" height="11" rx="3" />
          <path d="M12 8V4.5M9.5 4.5h5M2.5 12.5v3M21.5 12.5v3" />
          <circle cx="9" cy="13" r="1.3" fill="currentColor" />
          <circle cx="15" cy="13" r="1.3" fill="currentColor" />
          <path d="M9.5 16.5h5" />
        </g>
      );
      break;
    case 'calendar':
      body = (
        <g {...p}>
          <rect x="3.5" y="5" width="17" height="15.5" rx="2.5" />
          <path d="M3.5 10h17M8 3v4M16 3v4" />
        </g>
      );
      break;
    case 'share':
      body = (
        <g {...p}>
          <path d="M12 15V3.5M7.5 8 12 3.5 16.5 8" />
          <path d="M5 12.5v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6" />
        </g>
      );
      break;
    case 'play':
      body = <path d="M8 5.5v13l10.5-6.5z" fill="currentColor" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" />;
      break;
    case 'restart':
      body = (
        <g {...p}>
          <path d="M4.5 12a7.5 7.5 0 1 0 2.2-5.3" />
          <path d="M4 4v4.5h4.5" />
        </g>
      );
      break;
    case 'help':
      body = (
        <g {...p}>
          <circle cx="12" cy="12" r="8.5" />
          <path d="M9.6 9.4a2.5 2.5 0 0 1 4.8 1c0 1.7-2.4 2.1-2.4 3.6" />
          <circle cx="12" cy="17" r="0.7" fill="currentColor" />
        </g>
      );
      break;
    default:
      body = (
        <g {...p}>
          <circle cx="9" cy="8" r="3.2" />
          <path d="M3 19a6 6 0 0 1 12 0M16 5.2a3 3 0 0 1 0 5.6M18 19a6 6 0 0 0-3-5.2" />
        </g>
      );
  }
  return (
    <svg class={props.class ?? 'ico'} viewBox="0 0 24 24" aria-hidden="true">
      {body}
    </svg>
  );
}
