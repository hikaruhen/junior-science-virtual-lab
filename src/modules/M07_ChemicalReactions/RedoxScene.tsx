import { useId } from 'react';
import type { CombustionSampleId, RedoxDemoId } from './SubExpRedoxActivity';

type Props = {
  kind: CombustionSampleId | RedoxDemoId;
  running: boolean;
  done: boolean;
  tested: boolean;
  run: () => void;
  test: () => void;
};
const paints = {
  glass: ['#608b9f66', '#ffffffdf', '#a7d4df3d', '#d3edf31a', '#4d90ab55', '#ffffffc9'],
  steel: ['#203a4d', '#7995a6', '#f0faff', '#7893a1', '#283f4c'],
  copper: ['#5a2313', '#b86436', '#ffce9e', '#c37045', '#652915'],
  water: ['#ebfdff', '#bce7f4', '#86c5de'],
  brass: ['#714a1a', '#f5d093', '#976321', '#fae3b7', '#704715'],
  heat: ['#ff8423', '#fff292', '#fffcdf', '#64c9fe', '#2978b4'],
  iron: ['#ffdb79', '#ff7722', '#b62b0a'],
  soot: ['#283342', '#111721', '#343c45'],
};
function flecks(n: number, x: number, y: number, w: number, h: number, color: string) {
  return Array.from({ length: n }, (_, i) => (
    <circle
      key={i}
      cx={x + ((i * 37.13) % w)}
      cy={y + ((i * i * 23.7) % h)}
      r={1 + (i % 4) * 0.56}
      fill={color}
      opacity={0.5 + 0.12 * (i % 5)}
    />
  ));
}
export function RedoxScene({ kind, running, done, tested, run, test }: Props) {
  const uid = useId();
  const url = (key: string) => 'url(#' + uid + key + ')';
  const bottle = kind === 'mg_co2',
    tube = kind === 'c_cuo',
    furnace = kind === 'c_fe2o3';
  const burning = !bottle && !tube && !furnace;
  const powder = kind === 'Zn' || kind === 'S';
  const changed = running || done;
  const lamp = (
    <g transform="translate(165 0)">
      <ellipse cy="270" rx="89" ry="9" fill="#22516f" opacity=".13" />
      <path
        d="M-21 202V214 C-79 229 -69 268 -43 269 H43 C69 268 79 229 21 214 V202Z"
        fill="#eaf9ff"
        stroke="#4e7e92"
        strokeWidth="2"
      />
      <path d="M-56 239Q0 245 56 239Q63 260 44 265H-44Q-63 260 -56 239" fill={url('water')} />
      <ellipse cy="239" rx="56" ry="5" fill="#cff5ff" stroke="#81bfce" />
      <path d="M0 190Q-4 235 11 262" stroke="#b9a573" strokeWidth="8" fill="none" />
      <path d="M-21 202V214 C-79 229 -69 268 -43 269 H43 C69 268 79 229 21 214 V202Z" fill={url('glass')} />
      <path d="M-27 223Q-51 236 -47 251" stroke="white" strokeWidth="7" fill="none" strokeLinecap="round" />
      <rect x="-25" y="196" width="50" height="15" rx="4" fill={url('brass')} />
      <rect x="-16" y="188" width="32" height="10" rx="3" fill={url('steel')} />
      <rect x="-5" y="177" width="10" height="12" rx="3" fill="#473632" />
      {running ? (
        <g className="rx7-fire">
          <ellipse cy="144" rx="53" ry="76" fill={url('glow')} />
          <path d="M0 185Q-30 170 -9 124Q-3 111 -3 86 C2 124 39 162 0 185" fill={url('heat')} />
          <path d="M0 182Q-16 170 0 138Q16 167 0 182" fill="#fffee1" />
          <path d="M0 182Q-9 175 0 161Q9 175 0 182" fill="#49a8ed" />
        </g>
      ) : (
        !done && (
          <circle cx="0" cy="182" r="20" fill="none" stroke="#058779" strokeDasharray="5 4" strokeWidth="2" />
        )
      )}
      <text y="301">{changed ? '酒精燈' : '點燈芯加熱'}</text>
    </g>
  );
  const flash = (
    <g className="rx7-flash">
      <circle r="104" fill={url('shine')} />
      {Array.from({ length: 18 }, (_, i) => (
        <path
          key={i}
          d={'M-5 0L0 -' + (24 + ((i * 19) % 42)) + ' 5 0Z'}
          transform={'rotate(' + i * 20 + ')'}
          fill="white"
          opacity=".89"
        />
      ))}
      <circle r="18" fill="white" />
    </g>
  );
  const effect = running ? 'rx7-product' : '';
  return (
    <div className="rx7-scene">
      <div>
        <svg
          viewBox="0 0 620 320"
          role="img"
          aria-label={
            burning
              ? '加熱樣本，觀察氧化物與石蕊試紙'
              : bottle
                ? '鎂帶在二氧化碳中燃燒'
                : tube
                  ? '碳還原氧化銅，產生的氣體通入石灰水'
                  : '高爐還原氧化鐵'
          }
        >
          <defs>
            {Object.entries(paints).map(([name, colors]) => (
              <linearGradient
                key={name}
                id={uid + name}
                x2={['water', 'heat', 'iron'].includes(name) ? 0 : 1}
                y2={['water', 'heat', 'iron'].includes(name) ? 1 : 0}
              >
                {colors.map((color, i) => (
                  <stop key={i} offset={i / (colors.length - 1)} stopColor={color} />
                ))}
              </linearGradient>
            ))}
            <radialGradient id={uid + 'glow'}>
              <stop stopColor="#ffe184" />
              <stop offset="1" stopColor="#fea41b" stopOpacity="0" />
            </radialGradient>
            <radialGradient id={uid + 'shine'}>
              <stop stopColor="white" />
              <stop offset=".24" stopColor="#fff" />
              <stop offset=".45" stopColor="#c4e3ff" stopOpacity=".92" />
              <stop offset="1" stopColor="#589af2" stopOpacity="0" />
            </radialGradient>
          </defs>
          {burning && (
            <>
              {lamp}
              <g transform="translate(165 107)">
                <path d="M4 -6 L155 -52" stroke="#31495b" strokeWidth="10" strokeLinecap="round" />
                <path d="M4 -8 L155 -54" stroke="#b5c4ca" strokeWidth="3" />
                <path d="M105 -37 L168 -56" stroke="#344b60" strokeWidth="18" strokeLinecap="round" />
                {powder ? (
                  <>
                    <path d="M-54 -9 Q0 37 54 -9Z" fill={url('steel')} stroke="#334b59" />
                    <ellipse cy="-10" rx="54" ry="9" fill="#425561" />
                    <g opacity={done ? 0 : 1}>
                      <path
                        d="M-42 -11 Q-8 -43 42 -11 Q0 -5 -42 -11"
                        fill={kind === 'Zn' ? '#8693a0' : '#efbf16'}
                      />
                      {flecks(42, -30, -22, 60, 12, kind === 'Zn' ? '#5d6871' : '#ffdb47')}
                    </g>
                    {changed && (
                      <path
                        d="M-42 -11 Q-8 -43 42 -11 Q0 -5 -42 -11"
                        className={effect}
                        fill={kind === 'Zn' ? (running ? '#fff2ac' : '#fff') : '#425561'}
                      />
                    )}
                    {running && (
                      <g className="rx7-flash">
                        {[-24, -10, 0, 14, 24].map((x, i) => (
                          <path
                            key={i}
                            className="rx7-fire"
                            transform={'translate(' + x + ' -14)'}
                            d={'M0 0 Q-18 -14 3 -' + (45 + (i % 3) * 13) + ' Q24 -10 0 0'}
                            fill={kind === 'Zn' ? '#16b395' : '#355cff'}
                            opacity=".78"
                          />
                        ))}
                      </g>
                    )}
                  </>
                ) : (
                  <>
                    <g transform="rotate(-10)">
                      <rect
                        x="-48"
                        y={kind === 'Cu' ? -28 : -19}
                        width="88"
                        height={kind === 'Cu' ? 41 : 18}
                        fill={url(kind === 'Cu' ? 'copper' : 'steel')}
                        stroke="#566473"
                      />
                      {changed && (
                        <rect
                          x="-48"
                          y={kind === 'Cu' ? -28 : -19}
                          width="88"
                          height={kind === 'Cu' ? 41 : 18}
                          fill={kind === 'Cu' ? url('soot') : '#fff'}
                          className={effect}
                          stroke="#7b9199"
                        />
                      )}
                      {kind === 'Mg' && changed && (
                        <g className={effect}>{flecks(85, -45, -17, 77, 17, '#d8e1e8')}</g>
                      )}
                    </g>
                    <path d="M17 -14L56 -30L66 -12L19 -6Z" fill={url('steel')} />
                    {running && kind === 'Mg' && flash}
                  </>
                )}
              </g>
              <text x="165" y="22">
                {done
                  ? (
                      { Mg: '白色氧化鎂', Zn: '白色氧化鋅', Cu: '黑色氧化銅', S: '無色二氧化硫' } as Record<
                        string,
                        string
                      >
                    )[kind]
                  : running
                    ? '加熱中'
                    : kind}
              </text>
              <g transform="translate(466 0)">
                <ellipse cy="270" rx="107" ry="9" fill="#255168" opacity=".1" />
                <path d="M-89 151V250Q-89 267 -75 267H75Q89 267 89 250V151Z" fill={url('water')} />
                <ellipse cy="151" rx="89" ry="9" fill="#d2f8ff" stroke="#70b7cc" />
                {tested && kind !== 'S' && flecks(130, -71, 246, 142, 15, kind === 'Cu' ? '#263445' : '#fff')}
                <path
                  d="M-107 94Q-90 102 -90 113V252Q-90 270 -72 270H72Q90 270 90 252V94Z"
                  fill={url('glass')}
                  stroke="#6e94a2"
                  strokeWidth="2"
                />
                <path
                  d="M-77 108 V244"
                  stroke="white"
                  strokeWidth="6"
                  strokeOpacity=".8"
                  strokeLinecap="round"
                />
                {[-1, 1].map((i) => (
                  <g key={i} transform={'translate(' + i * 34 + ' 0)'}>
                    <rect
                      x="-12"
                      y="63"
                      width="24"
                      height="145"
                      rx="2"
                      fill={i < 0 ? '#db4d48' : '#386ccf'}
                    />
                    <rect
                      x="-12"
                      y="152"
                      width="24"
                      height="56"
                      fill={
                        tested && kind === 'Mg'
                          ? '#386ccf'
                          : tested && kind === 'S'
                            ? '#db4d48'
                            : i < 0
                              ? '#db4d48'
                              : '#386ccf'
                      }
                      style={{ transition: 'fill .5s' }}
                    />
                    <text y="43">{i < 0 ? '紅' : '藍'}</text>
                  </g>
                ))}
                <text y="301">{tested ? '觀察浸水的部分' : done ? '點試紙測試' : '蒸餾水與石蕊試紙'}</text>
              </g>
            </>
          )}
          {bottle && (
            <>
              <ellipse cx="310" cy="272" rx="151" ry="12" fill="#38566822" />
              <path
                d="M240 68V90Q240 100 198 120Q181 130 181 157V248Q181 271 204 271H416Q439 271 439 248V157Q439 130 422 120Q380 100 380 90V68Z"
                fill={url('glass')}
                stroke="#638797"
                strokeWidth="2.5"
              />
              <ellipse cx="310" cy="67" rx="75" ry="9" fill="#d0edf766" stroke="#638797" strokeWidth="3" />
              <path d="M205 154V240" stroke="#fff" strokeWidth="11" opacity=".9" strokeLinecap="round" />
              <g transform={changed ? 'translate(310 154)' : 'translate(310 39)'}>
                <g className={running ? 'rx7-insert' : ''}>
                  <rect x="-5" y="-164" width="10" height="149" fill={url('steel')} />
                  <path
                    d="M0 -19L-12 -7L11 2L-9 15L7 22"
                    stroke={done ? '#d1d9df' : '#6b8494'}
                    strokeWidth="9"
                    fill="none"
                  />
                  {running && flash}
                </g>
              </g>
              {changed && (
                <g className={effect}>
                  <ellipse cx="310" cy="248" rx="108" ry="14" fill="#dfebf0" />
                  {flecks(200, 217, 234, 182, 23, '#fff')}
                  {flecks(73, 219, 236, 176, 17, '#18232b')}
                  {flecks(86, 195, 160, 28, 79, '#f5fcff')}
                  {flecks(35, 398, 163, 26, 72, '#21333d')}
                </g>
              )}
              <text x="310" y="307">
                {done ? '白色氧化鎂 ＋ 黑色碳粒' : '二氧化碳集氣瓶'}
              </text>
              <text x="368" y="188" fill="#30678d">
                CO₂
              </text>
            </>
          )}
          {tube && (
            <>
              {lamp}
              <path
                d="M45 267H78M62 267V47H256V88"
                fill="none"
                stroke="#38505f"
                strokeWidth="8"
                strokeLinejoin="round"
              />
              <rect x="22" y="265" width="78" height="8" rx="4" fill={url('steel')} />
              <g transform="rotate(-5 165 110)">
                <path
                  d="M324 68H118A28 28 0 0 0 118 124H324Z"
                  fill={url('glass')}
                  stroke="#568294"
                  strokeWidth="2"
                />
                <path d="M116 76H307" stroke="white" strokeWidth="5" strokeLinecap="round" />
                <rect x="242" y="65" width="23" height="62" fill={url('steel')} />
                <rect x="306" y="66" width="30" height="60" fill={url('soot')} />
                <path d="M110 118Q157 83 216 118Z" fill="#283339" />
                {changed && (
                  <g className={effect}>
                    <path d="M110 118Q157 83 216 118Z" fill={url('copper')} />
                    {flecks(40, 127, 106, 65, 10, '#e78c56')}
                  </g>
                )}
              </g>
              <path d="M298 84H449Q474 84 474 110V233" fill="none" stroke="#507788" strokeWidth="11" />
              <path d="M298 83H449Q474 83 474 110V233" fill="none" stroke="#d9f4fc" strokeWidth="6" />
              <path
                d="M411 167V249Q411 269 432 269H540Q561 269 561 249V167Z"
                fill={url('water')}
                opacity=".68"
              />
              {running &&
                [0, 1, 2, 3, 4, 5].map((i) => (
                  <circle
                    key={i}
                    className="rx7-bubble"
                    style={{ animationDelay: i * 0.12 + 's' }}
                    cx={476 + ((i % 3) - 1) * 8}
                    cy="231"
                    r={4 + (i % 3)}
                    fill="white"
                    stroke="#4d9cb0"
                  />
                ))}
              {changed && (
                <path
                  d="M411 167V249Q411 269 432 269H540Q561 269 561 249V167Z"
                  fill="#e4ecf2"
                  className={effect}
                />
              )}
              <path
                d="M398 124Q411 130 411 141V249Q411 269 432 269H540Q561 269 561 249V124"
                fill={url('glass')}
                stroke="#568294"
                strokeWidth="2"
              />
              <path d="M413 167H559" stroke="#81b4c5" strokeWidth="2" />
              <text x="487" y="301">
                {done ? '石灰水變混濁' : '澄清石灰水'}
              </text>
              <text x="190" y="30">
                {done ? '紅棕色的銅' : '碳粉 ＋ 氧化銅'}
              </text>
            </>
          )}
          {furnace && (
            <>
              <path
                d="M240 38H380L447 194L416 271H204L173 194Z"
                fill={url('steel')}
                stroke="#425b6e"
                strokeWidth="3"
              />
              <path d="M255 38H365L427 194L400 254H220L193 194Z" fill="#392e28" />
              <path d="M249 65H371L403 137H217Z" fill="#a24e32" />
              {flecks(128, 250, 68, 120, 60, '#612a19')}
              {changed && (
                <g className={effect}>
                  <path d="M217 137H403L427 194L400 254H220L193 194Z" fill={url('iron')} />
                  <path d="M212 233H404L401 253H221Z" fill="#ffdd63" />
                  <path d="M397 247H463L504 279H577" stroke="#764339" strokeWidth="24" fill="none" />
                  <path d="M397 247H463L504 279H577" stroke="#ff9d26" strokeWidth="14" fill="none" />
                  <path d="M397 244H463L504 276H577" stroke="#fff6a4" strokeWidth="5" fill="none" />
                </g>
              )}
              <text x="310" y="26">
                赤鐵礦與焦炭
              </text>
              <text x="310" y="108" fill="white">
                Fe₂O₃
              </text>
              <text x="310" y="196" fill={changed ? '#702900' : 'white'}>
                CO ↑
              </text>
              <path d="M186 199H73M435 199H546" stroke="#b55726" strokeWidth="13" />
              <text x="108" y="179">
                熱風 →
              </text>
              <text x="518" y="179">
                ← 熱風
              </text>
              <text x="310" y="302">
                {done ? '爐底流出鐵水' : '高爐剖面'}
              </text>
            </>
          )}
        </svg>
        <button
          type="button"
          aria-label={burning ? '點燈芯加熱' : bottle ? '放入鎂帶' : furnace ? '啟動爐火' : '加熱試管'}
          className="rx7-hit"
          style={{
            left: bottle || furnace ? '50%' : '26.6%',
            top: bottle ? (done ? '48%' : '12%') : furnace ? '61%' : '57%',
          }}
          disabled={running}
          onClick={run}
        />
        {burning && done && (
          <button
            type="button"
            aria-label="測試石蕊試紙"
            className="rx7-hit rx7-paper"
            disabled={tested}
            onClick={test}
          />
        )}
      </div>
    </div>
  );
}
