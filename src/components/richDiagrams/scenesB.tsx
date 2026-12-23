import type { Language } from '../../types/studio';

interface SceneProps {
  language: Language;
  dark: boolean;
}

export function SolarSystemScene({ language, dark }: SceneProps) {
  const bn = language === 'bn';
  const ink = dark ? '#E2E8F0' : '#1E293B';
  const orbit = dark ? 'rgba(148,163,184,0.28)' : 'rgba(71,85,105,0.25)';

  return (
    <g>
      <defs>
        <radialGradient id="sunGlow" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#FEF08A" />
          <stop offset="55%" stopColor="#F59E0B" />
          <stop offset="100%" stopColor="#D97706" stopOpacity="0" />
        </radialGradient>
      </defs>
      <text x="450" y="36" textAnchor="middle" fill={dark ? '#94A3B8' : '#475569'} fontSize="13" fontWeight="700">
        {bn ? 'সৌরজগৎ: সূর্য ও গ্রহগুলোর উপবৃত্তাকার কক্ষপথ' : 'Solar System: Sun & Elliptical Planetary Orbits'}
      </text>

      {/* Elliptical Orbits */}
      {[
        { rx: 112, ry: 46 },
        { rx: 162, ry: 68 },
        { rx: 222, ry: 92 },
        { rx: 286, ry: 118 },
        { rx: 356, ry: 146 },
      ].map((o, i) => (
        <ellipse key={i} cx="450" cy="252" rx={o.rx} ry={o.ry} fill="none" stroke={orbit} strokeWidth="1.6" strokeDasharray="5 4" />
      ))}

      {/* Sun */}
      <circle cx="450" cy="252" r="56" fill="url(#sunGlow)" />
      <circle cx="450" cy="252" r="32" fill="#FBBF24" stroke="#EA580C" strokeWidth="1.8" />
      <text x="450" y="257" textAnchor="middle" fill="#7C2D12" fontSize="12" fontWeight="800">
        {bn ? 'সূর্য' : 'Sun'}
      </text>

      {/* Mercury */}
      <circle cx="562" cy="252" r="7" fill="#94A3B8" />
      <text x="562" y="238" textAnchor="middle" fill={ink} fontSize="11" fontWeight="600">{bn ? 'বুধ' : 'Mercury'}</text>

      {/* Venus */}
      <circle cx="316" cy="216" r="10" fill="#FDBA74" />
      <text x="316" y="199" textAnchor="middle" fill={ink} fontSize="11" fontWeight="600">{bn ? 'শুক্র' : 'Venus'}</text>

      {/* Earth */}
      <circle cx="634" cy="198" r="13" fill="#2563EB" stroke="#60A5FA" strokeWidth="1.5" />
      <circle cx="630" cy="196" r="4" fill="#22C55E" />
      <text x="634" y="176" textAnchor="middle" fill={ink} fontSize="11.5" fontWeight="700">{bn ? 'পৃথিবী' : 'Earth'}</text>

      {/* Mars */}
      <circle cx="242" cy="336" r="10.5" fill="#DC2626" />
      <text x="242" y="360" textAnchor="middle" fill={ink} fontSize="11" fontWeight="600">{bn ? 'মঙ্গল' : 'Mars'}</text>

      {/* Jupiter */}
      <circle cx="752" cy="322" r="22" fill="#D97706" stroke="#FDE68A" strokeWidth="1.5" />
      <path d="M 732 316 Q 752 322 772 316" stroke="#FEF3C7" strokeWidth="2.5" fill="none" opacity="0.7" />
      <text x="752" y="360" textAnchor="middle" fill={ink} fontSize="11.5" fontWeight="700">{bn ? 'বৃহস্পতি' : 'Jupiter'}</text>

      {/* Saturn */}
      <ellipse cx="138" cy="188" rx="34" ry="9" fill="none" stroke="#FCD34D" strokeWidth="4" transform="rotate(-18 138 188)" />
      <circle cx="138" cy="188" r="16" fill="#EAB308" />
      <text x="138" y="220" textAnchor="middle" fill={ink} fontSize="11.5" fontWeight="700">{bn ? 'শনি' : 'Saturn'}</text>
    </g>
  );
}

export function PendulumMotionScene({ language, dark }: SceneProps) {
  const bn = language === 'bn';
  const ink = dark ? '#E2E8F0' : '#1E293B';
  const labelBg = dark ? '#1C1917' : '#FFFFFF';
  const labelBorder = dark ? '#3F3A36' : '#CBD5E1';

  return (
    <g>
      <text x="450" y="36" textAnchor="middle" fill={dark ? '#94A3B8' : '#475569'} fontSize="13" fontWeight="700">
        {bn ? 'সরল দোলকের গতি ও প্রত্যায়নী বল (Restoring Force)' : 'Simple Pendulum Motion & Restoring Force'}
      </text>

      {/* Ceiling beam */}
      <rect x="330" y="72" width="240" height="14" rx="4" fill={dark ? '#57534E' : '#475569'} />
      <circle cx="450" cy="86" r="6" fill="#F59E0B" />

      {/* Equilibrium vertical line */}
      <line x1="450" y1="86" x2="450" y2="394" stroke={dark ? '#64748B' : '#94A3B8'} strokeWidth="2" strokeDasharray="6 6" />

      {/* Curved oscillation arc */}
      <path d="M 300 326 Q 450 404 600 326" fill="none" stroke="#38BDF8" strokeWidth="2.4" strokeDasharray="6 5" />

      {/* Ghost equilibrium bob */}
      <circle cx="450" cy="364" r="24" fill="none" stroke={dark ? '#64748B' : '#94A3B8'} strokeWidth="2" strokeDasharray="4 4" />

      {/* Active angled pendulum string & bob */}
      <line x1="450" y1="86" x2="586" y2="328" stroke={ink} strokeWidth="3" />
      <circle cx="586" cy="328" r="26" fill="#3B82F6" stroke="#1D4ED8" strokeWidth="2.5" />

      {/* Angle arc */}
      <path d="M 450 162 A 76 76 0 0 0 486 152" fill="none" stroke="#F59E0B" strokeWidth="2.4" />
      <text x="478" y="182" fill="#F59E0B" fontSize="14" fontWeight="700">θ</text>

      {/* Tension T arrow */}
      <line x1="572" y1="306" x2="526" y2="222" stroke="#10B981" strokeWidth="3.2" />
      <polygon points="524,218 525,230 536,225" fill="#10B981" />

      {/* Weight mg arrow */}
      <line x1="586" y1="354" x2="586" y2="424" stroke="#EF4444" strokeWidth="3.2" />
      <polygon points="586,428 578,412 594,412" fill="#EF4444" />

      {/* Restoring force arrow */}
      <line x1="564" y1="340" x2="500" y2="372" stroke="#EC4899" strokeWidth="3.2" />
      <polygon points="496,374 512,374 506,362" fill="#EC4899" />

      {/* Labels */}
      <rect x="612" y="400" width="124" height="26" rx="6" fill={labelBg} stroke="#EF4444" strokeWidth="1.2" />
      <text x="674" y="417" textAnchor="middle" fill="#EF4444" fontSize="11.5" fontWeight="700">
        {bn ? 'ওজন (mg)' : 'Weight (mg)'}
      </text>

      <rect x="280" y="388" width="186" height="28" rx="6" fill={labelBg} stroke="#EC4899" strokeWidth="1.2" />
      <text x="373" y="406" textAnchor="middle" fill="#EC4899" fontSize="11.5" fontWeight="700">
        {bn ? 'প্রত্যায়নী বল (mg sin θ)' : 'Restoring Force (mg sin θ)'}
      </text>

      <rect x="572" y="218" width="144" height="26" rx="6" fill={labelBg} stroke="#10B981" strokeWidth="1.2" />
      <text x="644" y="235" textAnchor="middle" fill="#10B981" fontSize="11.5" fontWeight="700">
        {bn ? 'টান বল (Tension T)' : 'Tension (T)'}
      </text>

      <rect x="190" y="206" width="180" height="28" rx="6" fill={labelBg} stroke={labelBorder} />
      <text x="280" y="224" textAnchor="middle" fill={ink} fontSize="11.5" fontWeight="600">
        {bn ? 'দোলনকাল: T = 2π√(L/g)' : 'Period: T = 2π√(L/g)'}
      </text>
    </g>
  );
}

export function HumanHeartScene({ language, dark }: SceneProps) {
  const bn = language === 'bn';
  const ink = dark ? '#E2E8F0' : '#1E293B';
  const labelBg = dark ? '#1C1917' : '#FFFFFF';
  const labelBorder = dark ? '#3F3A36' : '#CBD5E1';

  return (
    <g>
      <text x="450" y="36" textAnchor="middle" fill={dark ? '#94A3B8' : '#475569'} fontSize="13" fontWeight="700">
        {bn ? 'মানব হৃৎপিণ্ডের চারটি প্রকোষ্ঠ ও রক্ত সঞ্চালন' : 'Human Heart: Four Chambers & Blood Circulation'}
      </text>

      {/* Aorta arch */}
      <path d="M 438 148 C 438 86, 514 82, 520 156" fill="none" stroke="#DC2626" strokeWidth="26" strokeLinecap="round" />
      {/* Vena cava */}
      <path d="M 382 96 L 382 178" stroke="#2563EB" strokeWidth="22" strokeLinecap="round" />

      {/* Main heart body silhouette */}
      <path
        d="M 450 144 C 350 112, 294 218, 344 316 C 378 384, 434 416, 456 426 C 484 412, 542 368, 566 296 C 602 192, 536 116, 450 144 Z"
        fill={dark ? 'rgba(220,38,38,0.22)' : '#FEE2E2'}
        stroke="#B91C1C"
        strokeWidth="3.2"
      />
      {/* Septum vertical divider */}
      <path d="M 448 164 Q 444 282 456 410" fill="none" stroke="#991B1B" strokeWidth="4" />
      {/* Chamber horizontal divider */}
      <path d="M 342 238 Q 448 250 562 232" fill="none" stroke="#991B1B" strokeWidth="2.8" strokeDasharray="6 5" />

      {/* Deoxygenated (blue) & Oxygenated (red) chambers shading */}
      <ellipse cx="394" cy="204" rx="34" ry="26" fill="#3B82F6" opacity="0.28" />
      <ellipse cx="398" cy="308" rx="38" ry="48" fill="#2563EB" opacity="0.26" />
      <ellipse cx="502" cy="200" rx="34" ry="26" fill="#EF4444" opacity="0.28" />
      <ellipse cx="504" cy="306" rx="40" ry="48" fill="#DC2626" opacity="0.28" />

      {/* Leader Labels */}
      <g>
        <line x1="258" y1="196" x2="352" y2="202" stroke="#2563EB" strokeWidth="1.8" />
        <rect x="86" y="182" width="172" height="28" rx="6" fill={labelBg} stroke="#2563EB" strokeWidth="1.2" />
        <text x="172" y="200" textAnchor="middle" fill={ink} fontSize="11.5" fontWeight="600">
          {bn ? 'ডান অলিন্দ (CO₂ রক্ত)' : 'Right Atrium (Deoxy.)'}
        </text>
      </g>
      <g>
        <line x1="258" y1="308" x2="354" y2="310" stroke="#2563EB" strokeWidth="1.8" />
        <rect x="86" y="294" width="172" height="28" rx="6" fill={labelBg} stroke="#2563EB" strokeWidth="1.2" />
        <text x="172" y="312" textAnchor="middle" fill={ink} fontSize="11.5" fontWeight="600">
          {bn ? 'ডান নিলয় (ফুসফুসে যায়)' : 'Right Ventricle'}
        </text>
      </g>
      <g>
        <line x1="636" y1="194" x2="544" y2="198" stroke="#DC2626" strokeWidth="1.8" />
        <rect x="636" y="180" width="176" height="28" rx="6" fill={labelBg} stroke="#DC2626" strokeWidth="1.2" />
        <text x="724" y="198" textAnchor="middle" fill={ink} fontSize="11.5" fontWeight="600">
          {bn ? 'বাম অলিন্দ (O₂ রক্ত)' : 'Left Atrium (Oxy.)'}
        </text>
      </g>
      <g>
        <line x1="636" y1="306" x2="552" y2="306" stroke="#DC2626" strokeWidth="1.8" />
        <rect x="636" y="292" width="176" height="28" rx="6" fill={labelBg} stroke="#DC2626" strokeWidth="1.2" />
        <text x="724" y="310" textAnchor="middle" fill={ink} fontSize="11.5" fontWeight="600">
          {bn ? 'বাম নিলয় (সারা দেহে যায়)' : 'Left Ventricle'}
        </text>
      </g>
      <rect x="526" y="74" width="166" height="26" rx="6" fill={labelBg} stroke={labelBorder} />
      <text x="609" y="91" textAnchor="middle" fill="#DC2626" fontSize="11.5" fontWeight="700">
        {bn ? 'মহাধমনি (Aorta)' : 'Aorta'}
      </text>
    </g>
  );
}

export function WaterCycleScene({ language, dark }: SceneProps) {
  const bn = language === 'bn';
  const ink = dark ? '#E2E8F0' : '#1E293B';
  const labelBg = dark ? '#1C1917' : '#FFFFFF';
  const labelBorder = dark ? '#3F3A36' : '#CBD5E1';

  return (
    <g>
      <text x="450" y="36" textAnchor="middle" fill={dark ? '#94A3B8' : '#475569'} fontSize="13" fontWeight="700">
        {bn ? 'পানিচক্র ও বৃষ্টি হওয়ার ধাপসমূহ' : 'Water Cycle: Evaporation, Condensation & Rain'}
      </text>

      {/* Sun */}
      <circle cx="164" cy="128" r="34" fill="#FBBF24" stroke="#EA580C" strokeWidth="2" />
      <text x="164" y="133" textAnchor="middle" fill="#7C2D12" fontSize="12" fontWeight="800">{bn ? 'সূর্য' : 'Sun'}</text>

      {/* Fluffy Cloud */}
      <g transform="translate(566, 128)">
        <circle cx="-58" cy="10" r="28" fill={dark ? '#475569' : '#CBD5E1'} />
        <circle cx="-18" cy="-10" r="38" fill={dark ? '#64748B' : '#E2E8F0'} />
        <circle cx="28" cy="-4" r="32" fill={dark ? '#64748B' : '#E2E8F0'} />
        <circle cx="62" cy="12" r="26" fill={dark ? '#475569' : '#CBD5E1'} />
        <rect x="-66" y="8" width="134" height="28" rx="14" fill={dark ? '#475569' : '#CBD5E1'} />
      </g>

      {/* Rain drops */}
      {[-34, -10, 14, 38, 62].map((dx, i) => (
        <line key={i} x1={566 + dx} y1={174 + (i % 2) * 14} x2={558 + dx} y2={212 + (i % 2) * 14} stroke="#38BDF8" strokeWidth="3" strokeLinecap="round" />
      ))}

      {/* Ocean & Mountains */}
      <path d="M 52 384 Q 164 366 280 384 Q 388 400 470 384 L 470 436 L 52 436 Z" fill="#0284C7" opacity="0.82" />
      <path d="M 442 436 L 548 270 L 634 338 L 722 252 L 848 436 Z" fill={dark ? '#14532D' : '#22C55E'} opacity="0.85" />

      {/* Evaporation wavy arrows */}
      {[184, 248, 312].map((x) => (
        <path key={x} d={`M ${x} 358 Q ${x - 16} 302 ${x + 12} 252 Q ${x - 8} 214 ${x + 28} 184`} fill="none" stroke="#F59E0B" strokeWidth="2.8" />
      ))}

      {/* Runoff arrow */}
      <path d="M 590 368 Q 500 374 446 392" fill="none" stroke="#38BDF8" strokeWidth="3.5" />
      <polygon points="442,394 456,396 452,384" fill="#38BDF8" />

      {/* Labels */}
      <rect x="200" y="254" width="150" height="28" rx="6" fill={labelBg} stroke="#F59E0B" strokeWidth="1.2" />
      <text x="275" y="272" textAnchor="middle" fill="#F59E0B" fontSize="11.5" fontWeight="700">
        {bn ? 'বাষ্পীভবন ↑' : 'Evaporation ↑'}
      </text>
      <rect x="492" y="64" width="148" height="26" rx="6" fill={labelBg} stroke={labelBorder} />
      <text x="566" y="81" textAnchor="middle" fill={ink} fontSize="11.5" fontWeight="700">
        {bn ? 'ঘনীভবন (মেঘ)' : 'Condensation'}
      </text>
      <rect x="646" y="206" width="132" height="26" rx="6" fill={labelBg} stroke="#38BDF8" strokeWidth="1.2" />
      <text x="712" y="223" textAnchor="middle" fill="#38BDF8" fontSize="11.5" fontWeight="700">
        {bn ? 'বৃষ্টিপাত ↓' : 'Precipitation ↓'}
      </text>
      <rect x="128" y="396" width="160" height="26" rx="6" fill={labelBg} stroke={labelBorder} />
      <text x="208" y="413" textAnchor="middle" fill={ink} fontSize="11.5" fontWeight="600">
        {bn ? 'সাগর ও নদী' : 'Ocean & River'}
      </text>
    </g>
  );
}

export function AtomBohrScene({ language, dark }: SceneProps) {
  const bn = language === 'bn';
  const ink = dark ? '#E2E8F0' : '#1E293B';
  const labelBg = dark ? '#1C1917' : '#FFFFFF';
  const labelBorder = dark ? '#3F3A36' : '#CBD5E1';

  return (
    <g>
      <text x="450" y="36" textAnchor="middle" fill={dark ? '#94A3B8' : '#475569'} fontSize="13" fontWeight="700">
        {bn ? 'বোর পরমাণু মডেল: নিউক্লিয়াস ও শক্তিস্তর (K, L, M)' : 'Bohr Atom Model: Nucleus & Energy Shells (K, L, M)'}
      </text>

      {/* Concentric Energy Shells */}
      <circle cx="450" cy="248" r="68" fill="none" stroke="#38BDF8" strokeWidth="2.2" strokeDasharray="6 4" />
      <circle cx="450" cy="248" r="118" fill="none" stroke="#818CF8" strokeWidth="2.2" strokeDasharray="6 4" />
      <circle cx="450" cy="248" r="168" fill="none" stroke="#C084FC" strokeWidth="2.2" strokeDasharray="6 4" />

      {/* Nucleus cluster */}
      {[
        { dx: -10, dy: -6, c: '#EF4444' },
        { dx: 10, dy: -8, c: '#64748B' },
        { dx: -6, dy: 10, c: '#64748B' },
        { dx: 10, dy: 10, c: '#EF4444' },
        { dx: 0, dy: 0, c: '#DC2626' },
      ].map((n, i) => (
        <circle key={i} cx={450 + n.dx} cy={248 + n.dy} r="11" fill={n.c} stroke="#FFFFFF" strokeWidth="1.2" />
      ))}

      {/* Electrons */}
      {[
        [450, 180], [450, 316],
        [332, 248], [568, 248], [450, 130], [450, 366],
        [618, 248], [282, 248],
      ].map(([ex, ey], i) => (
        <circle key={i} cx={ex} cy={ey} r="8" fill="#10B981" stroke="#FFFFFF" strokeWidth="1.6" />
      ))}

      {/* Labels */}
      <g>
        <line x1="250" y1="158" x2="424" y2="236" stroke="#EF4444" strokeWidth="1.8" />
        <rect x="92" y="144" width="158" height="28" rx="6" fill={labelBg} stroke="#EF4444" strokeWidth="1.2" />
        <text x="171" y="162" textAnchor="middle" fill="#EF4444" fontSize="11.5" fontWeight="700">
          {bn ? 'নিউক্লিয়াস (p⁺ ও n⁰)' : 'Nucleus (p⁺ & n⁰)'}
        </text>
      </g>
      <g>
        <line x1="654" y1="148" x2="554" y2="188" stroke="#10B981" strokeWidth="1.8" />
        <rect x="654" y="134" width="160" height="28" rx="6" fill={labelBg} stroke="#10B981" strokeWidth="1.2" />
        <text x="734" y="152" textAnchor="middle" fill="#10B981" fontSize="11.5" fontWeight="700">
          {bn ? 'ইলেকট্রন (e⁻)' : 'Electrons (e⁻)'}
        </text>
      </g>
      <rect x="646" y="346" width="170" height="28" rx="6" fill={labelBg} stroke={labelBorder} />
      <text x="731" y="364" textAnchor="middle" fill={ink} fontSize="11.5" fontWeight="600">
        {bn ? 'শক্তিস্তর: K (n=1), L (n=2), M (n=3)' : 'Shells: K (1), L (2), M (3)'}
      </text>
    </g>
  );
}
