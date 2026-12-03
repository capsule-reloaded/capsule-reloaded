// Best scores: the game's own tables of Settings.dat, as the original's BEST SCORES screen shows them: the ten
// best scores of NORMAL with the level reached, and the ten best times of TIME CHALLENGE for each level.

import type { JSX } from 'preact';
import { useState } from 'preact/hooks';
import { useMenu } from './ctx.ts';
import { Hints, Panel, PixelText, Stepper, TopBar } from './ui.tsx';
import { NAME_SIZE } from '../game/settings.ts';
import { LEVEL_MAX } from '../input/lineup.ts';

/** No time yet: the value the original fills its tables with (an hour). */
const NO_TIME = 3600000;

export function Scores(): JSX.Element {
  const ctx = useMenu();
  const { t, game, app } = ctx;
  const st = app.settings;
  const [level, setLevel] = useState(1);
  const name = (off: number) => st.str(off, NAME_SIZE) || game(44);
  const time = (ms: number) => {
    if (ms >>> 0 >= NO_TIME) return t('noTime');
    const [m, s, h] = app.splitTime(ms);
    return `${m}:${String(s).padStart(2, '0')}.${String(h).padStart(2, '0')}`;
  };
  return (
    <div class="screen scores">
      <TopBar title={t('scores')} />
      <div class="body cols-2">
        <Panel title={game(41)} class="table-panel">
          <table class="table" tabIndex={0} data-scroller="">
            <thead>
              <tr>
                <th />
                <th>{game(37)}</th>
                <th class="num">{game(38)}</th>
                <th class="num">{game(39)}</th>
              </tr>
            </thead>
            <tbody>
              {Array.from({ length: 10 }, (_, r) => (
                <tr class={r < 3 ? `top${r}` : ''}>
                  <td class="rank">
                    <PixelText text={`${r + 1}`} tone={r === 0 ? 'gold' : r < 3 ? 'white' : 'blue'} size={1.2} />
                  </td>
                  <td>{name(st.scoreNameOffset(r))}</td>
                  <td class="num">{st.u32(st.scoreOffset(r)).toLocaleString()}</td>
                  <td class="num">{st.u8(st.scoreLevelOffset(r))}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Panel>
        <Panel title={game(42)} class="table-panel" colour="yellow">
          <Stepper
            label={game(39)}
            value={level}
            options={Array.from({ length: LEVEL_MAX }, (_, i) => ({ value: i + 1, label: String(i + 1) }))}
            onChange={setLevel}
            pixel
          />
          <table class="table">
            <tbody>
              {Array.from({ length: 10 }, (_, r) => (
                <tr class={r < 3 ? `top${r}` : ''}>
                  <td class="rank">
                    <PixelText text={`${r + 1}`} tone={r === 0 ? 'gold' : r < 3 ? 'white' : 'blue'} size={1.2} />
                  </td>
                  <td>{name(st.timeNameOffset(level, r))}</td>
                  <td class="num">{time(st.u32(st.timeOffset(level, r)))}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Panel>
      </div>
      <Hints />
    </div>
  );
}
