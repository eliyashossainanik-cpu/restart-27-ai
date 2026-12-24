import type { Language } from '../../types/studio';

interface SceneProps {
  language: Language;
  dark: boolean;
}

export function TrainVsPlaneScene({ language, dark }: SceneProps) {
  const bn = language === 'bn';
  const ink = dark ? '#E2E8F0' : '#1E293B';
  const muted = dark ? '#94A3B8' : '#475569';
  const rail = dark ? '#64748B' : '#334155';
  const labelBg = dark ? '#1C1917' : '#FFFFFF';
  const labelBorder = dark ? '#3F3A36' : '#CBD5E1';
  const cloudFill = dark ? '#1E293B' : '#E0F2FE';

  return (
    <g>
      <defs>
        <linearGradient id="jetBody" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#F8FAFC" />
          <stop offset="100%" stopColor="#CBD5E1" />
        </linearGradient>
        <linearGradient id="jetAccent" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="#0284C7" />
          <stop offset="100%" stopColor="#10B981" />
        </linearGradient>
        <linearGradient id="bulletTrain" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#3B82F6" />
          <stop offset="100%" stopColor="#1D4ED8" />
        </linearGradient>
        <linearGradient id="winGlass" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#E0F2FE" />
          <stop offset="100%" stopColor="#38BDF8" />
        </linearGradient>
      </defs>

      <text x="450" y="30" textAnchor="middle" fill={muted} fontSize="13" fontWeight="700">
        {bn
          ? 'গতির বাস্তব তুলনা: জেট বিমান বনাম বুলেট ট্রেন'
          : 'Real Speed Comparison: Commercial Jet Plane vs Bullet Train'}
      </text>

      {/* ===== LANE 1: COMMERCIAL JET PLANE (HIGH ALTITUDE) ===== */}
      {/* Soft clouds */}
      <g fill={cloudFill} opacity={dark ? '0.65' : '0.9'}>
        <ellipse cx="145" cy="108" rx="46" ry="15" />
        <ellipse cx="178" cy="100" rx="30" ry="14" />
        <ellipse cx="760" cy="96" rx="48" ry="14" />
        <ellipse cx="792" cy="89" rx="26" ry="12" />
      </g>

      {/* Contrail streams behind engine */}
      <g stroke="#38BDF8" strokeWidth="2.4" strokeLinecap="round" opacity="0.55">
        <line x1="68" y1="138" x2="215" y2="138" strokeDasharray="10 6" />
        <line x1="108" y1="164" x2="288" y2="164" strokeDasharray="8 6" />
      </g>

      {/* Jet Velocity Vector */}
      <g>
        <line x1="362" y1="68" x2="660" y2="68" stroke="#10B981" strokeWidth="3.5" strokeLinecap="round" />
        <polygon points="664,68 646,59 646,77" fill="#10B981" />
        <rect x="410" y="47" width="198" height="22" rx="6" fill={labelBg} stroke="#10B981" strokeWidth="1.2" />
        <text x="509" y="62" textAnchor="middle" fill="#10B981" fontSize="11.5" fontWeight="700">
          {bn ? 'বেগ: ৮৫০–৯২০ কিমি/ঘণ্টা' : 'Speed: 850–920 km/h'}
        </text>
      </g>

      {/* Tail Fin */}
      <path d="M 252 126 L 222 76 L 266 76 L 308 124 Z" fill="#0284C7" stroke="#0369A1" strokeWidth="1.6" />
      {/* Far Horizontal Stabilizer */}
      <path d="M 248 134 L 228 118 L 282 124 Z" fill="#94A3B8" />

      {/* Main Fuselage */}
      <path
        d="M 248 122 L 568 122 C 622 122, 668 135, 682 146 C 674 156, 638 160, 586 160 L 298 160 C 264 160, 240 152, 232 140 Z"
        fill="url(#jetBody)"
        stroke="#64748B"
        strokeWidth="1.8"
      />
      {/* Airline Stripe */}
      <path d="M 242 142 L 664 142 C 672 144, 678 145, 681 146 L 242 149 Z" fill="url(#jetAccent)" opacity="0.88" />
      {/* Cockpit Window */}
      <path d="M 608 127 L 640 130 C 652 133, 660 137, 663 140 L 608 140 Z" fill="#0F172A" />
      {/* Cabin Windows */}
      {Array.from({ length: 13 }).map((_, i) => (
        <rect key={i} x={306 + i * 22} y="130" width="9" height="8" rx="3" fill="#0284C7" opacity="0.82" />
      ))}
      {/* Swept Wing */}
      <path d="M 380 148 L 492 148 L 418 192 L 368 192 Z" fill="#E2E8F0" stroke="#64748B" strokeWidth="1.6" />
      {/* Underwing Jet Turbine Engine */}
      <g transform="translate(426, 166)">
        <rect x="0" y="-6" width="52" height="22" rx="8" fill="#475569" stroke="#1E293B" strokeWidth="1.4" />
        <ellipse cx="51" cy="5" rx="4" ry="10" fill="#0F172A" />
        <rect x="6" y="-2" width="12" height="14" rx="2" fill="#0284C7" />
      </g>

      {/* Jet Callout Labels */}
      <g>
        <line x1="205" y1="184" x2="292" y2="160" stroke="#0EA5E9" strokeWidth="1.6" />
        <polygon points="294,159 283,157 286,166" fill="#0EA5E9" />
        <rect x="66" y="176" width="210" height="26" rx="6" fill={labelBg} stroke={labelBorder} strokeWidth="1.2" />
        <text x="171" y="193" textAnchor="middle" fill={ink} fontSize="11" fontWeight="600">
          {bn ? 'উচ্চ আকাশ · কম বায়ুচাপ ও ঘনত্ব' : 'High Altitude · Low Air Density'}
        </text>
      </g>

      <g>
        <line x1="654" y1="182" x2="486" y2="176" stroke="#10B981" strokeWidth="1.6" />
        <polygon points="484,176 494,171 494,181" fill="#10B981" />
        <rect x="620" y="172" width="218" height="26" rx="6" fill={labelBg} stroke={labelBorder} strokeWidth="1.2" />
        <text x="729" y="189" textAnchor="middle" fill={ink} fontSize="11" fontWeight="600">
          {bn ? 'শক্তিশালী জেট ইঞ্জিন (High Thrust)' : 'Powerful Jet Turbine Thrust'}
        </text>
      </g>

      {/* Lane Divider */}
      <line x1="48" y1="224" x2="852" y2="224" stroke={labelBorder} strokeWidth="1" strokeDasharray="6 6" />

      {/* ===== LANE 2: STREAMLINED BULLET TRAIN ===== */}
      {/* Speed Lines */}
      <g stroke="#3B82F6" strokeWidth="2.2" strokeLinecap="round" opacity="0.65">
        <line x1="74" y1="286" x2="150" y2="286" />
        <line x1="54" y1="308" x2="142" y2="308" />
        <line x1="88" y1="330" x2="156" y2="330" />
      </g>

      {/* Bullet Train Velocity Vector */}
      <g>
        <line x1="362" y1="252" x2="546" y2="252" stroke="#3B82F6" strokeWidth="3.5" strokeLinecap="round" />
        <polygon points="550,252 534,244 534,260" fill="#3B82F6" />
        <rect x="136" y="240" width="212" height="22" rx="6" fill={labelBg} stroke="#3B82F6" strokeWidth="1.2" />
        <text x="242" y="255" textAnchor="middle" fill="#3B82F6" fontSize="11.5" fontWeight="700">
          {bn ? 'বেগ: ৩০০–৬০০ কিমি/ঘণ্টা' : 'Speed: 300–600 km/h'}
        </text>
      </g>

      {/* Rear Coach */}
      <rect x="168" y="274" width="208" height="62" rx="8" fill="url(#bulletTrain)" stroke="#1E40AF" strokeWidth="1.8" />
      {[184, 224, 264, 304, 344].map((wx) => (
        <rect key={wx} x={wx} y="290" width="24" height="19" rx="4" fill="url(#winGlass)" opacity="0.92" />
      ))}
      <rect x="168" y="318" width="208" height="5" fill="#F8FAFC" opacity="0.88" />
      <rect x="376" y="286" width="14" height="44" fill="#334155" />

      {/* Streamlined Aerodynamic Nose */}
      <path
        d="M 390 274 L 560 274 C 618 274, 672 300, 696 324 C 700 331, 695 336, 684 336 L 390 336 Z"
        fill="url(#bulletTrain)"
        stroke="#1E40AF"
        strokeWidth="2"
      />
      <path d="M 390 318 L 689 318 C 692 320, 694 322, 696 324 L 390 324 Z" fill="#EF4444" />
      <path d="M 556 283 L 598 283 C 620 290, 636 300, 644 309 L 556 309 Z" fill="url(#winGlass)" stroke="#0284C7" strokeWidth="1.2" />
      {[412, 456, 500].map((wx) => (
        <rect key={wx} x={wx} y="290" width="26" height="19" rx="4" fill="url(#winGlass)" opacity="0.92" />
      ))}
      <ellipse cx="688" cy="328" rx="5.5" ry="3.2" fill="#FEF08A" />

      {/* Bogies & Steel Track */}
      {[204, 236, 322, 354, 434, 466, 588, 620].map((cx) => (
        <g key={cx}>
          <circle cx={cx} cy="341" r="8.5" fill="#1E293B" stroke="#94A3B8" strokeWidth="2" />
          <circle cx={cx} cy="341" r="2.8" fill="#E2E8F0" />
        </g>
      ))}
      <rect x="58" y="350" width="784" height="5" rx="2" fill={rail} />
      {Array.from({ length: 24 }).map((_, i) => (
        <rect key={i} x={70 + i * 32} y="355" width="16" height="4.5" rx="1" fill={dark ? '#57534E' : '#94A3B8'} />
      ))}

      {/* Train Callout */}
      <g>
        <line x1="712" y1="296" x2="652" y2="306" stroke="#3B82F6" strokeWidth="1.6" />
        <polygon points="650,306 660,300 661,310" fill="#3B82F6" />
        <rect x="692" y="270" width="166" height="26" rx="6" fill={labelBg} stroke={labelBorder} strokeWidth="1.2" />
        <text x="775" y="287" textAnchor="middle" fill={ink} fontSize="11" fontWeight="600">
          {bn ? 'রেললাইন · ঘর্ষণ খুবই কম' : 'Steel Rail · Low Friction'}
        </text>
      </g>

      {/* ===== BOTTOM VISUAL SPEED RATIO PANEL ===== */}
      <g transform="translate(88, 378)">
        <rect
          x="0"
          y="0"
          width="724"
          height="82"
          rx="12"
          fill={dark ? 'rgba(15,23,42,0.72)' : 'rgba(241,245,249,0.92)'}
          stroke={labelBorder}
          strokeWidth="1.2"
        />
        <text x="20" y="22" fill={muted} fontSize="11" fontWeight="700">
          {bn ? 'সর্বোচ্চ গতির সরাসরি অনুপাত (km/h)' : 'Cruising Speed Ratio Comparison (km/h)'}
        </text>

        {/* Plane Bar */}
        <text x="20" y="45" fill={ink} fontSize="11.5" fontWeight="600">
          {bn ? 'জেট বিমান' : 'Jet Plane'}
        </text>
        <rect x="118" y="34" width="440" height="14" rx="7" fill={dark ? '#1E293B' : '#E2E8F0'} />
        <rect x="118" y="34" width="415" height="14" rx="7" fill="#10B981" />
        <text x="568" y="45" fill="#10B981" fontSize="11.5" fontWeight="700">
          ~900 km/h
        </text>

        {/* Train Bar */}
        <text x="20" y="68" fill={ink} fontSize="11.5" fontWeight="600">
          {bn ? 'বুলেট ট্রেন' : 'Bullet Train'}
        </text>
        <rect x="118" y="57" width="440" height="14" rx="7" fill={dark ? '#1E293B' : '#E2E8F0'} />
        <rect x="118" y="57" width="175" height="14" rx="7" fill="#3B82F6" />
        <text x="568" y="68" fill="#3B82F6" fontSize="11.5" fontWeight="700">
          ~350 km/h
        </text>

        {/* Verdict Tag */}
        <rect
          x="640"
          y="22"
          width="68"
          height="46"
          rx="8"
          fill={dark ? 'rgba(16,185,129,0.16)' : 'rgba(16,185,129,0.12)'}
          stroke="#10B981"
          strokeWidth="1.2"
        />
        <text x="674" y="43" textAnchor="middle" fill="#10B981" fontSize="14" fontWeight="800">
          ~2.5×
        </text>
        <text x="674" y="58" textAnchor="middle" fill={muted} fontSize="9.5" fontWeight="600">
          {bn ? 'প্লেন দ্রুত' : 'faster'}
        </text>
      </g>
    </g>
  );
}

export function TrainVsBusScene({ language, dark }: SceneProps) {
  const bn = language === 'bn';
  const ink = dark ? '#E2E8F0' : '#1E293B';
  const muted = dark ? '#94A3B8' : '#475569';
  const rail = dark ? '#64748B' : '#334155';
  const road = dark ? '#292524' : '#E2E8F0';
  const labelBg = dark ? '#1C1917' : '#FFFFFF';
  const labelBorder = dark ? '#3F3A36' : '#CBD5E1';

  return (
    <g>
      <defs>
        <linearGradient id="trainBody" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#3B82F6" />
          <stop offset="100%" stopColor="#1D4ED8" />
        </linearGradient>
        <linearGradient id="busBody" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#F59E0B" />
          <stop offset="100%" stopColor="#D97706" />
        </linearGradient>
        <linearGradient id="glassWin" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#E0F2FE" />
          <stop offset="100%" stopColor="#7DD3FC" />
        </linearGradient>
      </defs>

      {/* Top Track Divider Title */}
      <text x="450" y="34" textAnchor="middle" fill={muted} fontSize="13" fontWeight="700">
        {bn ? 'গতি ও ঘর্ষণের বাস্তব তুলনা: এক্সপ্রেস ট্রেন বনাম যাত্রীবাহী বাস' : 'Speed & Friction Comparison: Express Train vs Passenger Bus'}
      </text>

      {/* ===== LANE 1: HIGH-SPEED STREAMLINED TRAIN ===== */}
      {/* Speed lines behind train */}
      <g stroke="#38BDF8" strokeWidth="2.2" strokeLinecap="round" opacity="0.75">
        <line x1="78" y1="115" x2="150" y2="115" />
        <line x1="58" y1="138" x2="142" y2="138" />
        <line x1="92" y1="162" x2="156" y2="162" />
      </g>

      {/* Rear Coach */}
      <rect x="172" y="96" width="210" height="78" rx="10" fill="url(#trainBody)" stroke="#1E40AF" strokeWidth="2" />
      {/* Coach Windows */}
      {[188, 228, 268, 308, 348].map((wx) => (
        <rect key={wx} x={wx} y="112" width="28" height="24" rx="4" fill="url(#glassWin)" opacity="0.92" />
      ))}
      <rect x="172" y="148" width="210" height="7" fill="#F8FAFC" opacity="0.85" />
      {/* Connector */}
      <rect x="382" y="112" width="16" height="52" fill="#334155" />

      {/* Streamlined Locomotive Engine */}
      <path
        d="M 398 96 L 598 96 C 646 96, 682 126, 694 156 C 698 166, 692 174, 680 174 L 398 174 Z"
        fill="url(#trainBody)"
        stroke="#1E40AF"
        strokeWidth="2.2"
      />
      {/* Aerodynamic nose stripe */}
      <path d="M 398 148 L 692 148 C 694 151, 694 154, 694 156 L 398 156 Z" fill="#EF4444" />
      {/* Cockpit windshield */}
      <path d="M 594 106 L 636 106 C 654 114, 666 126, 672 138 L 594 138 Z" fill="url(#glassWin)" stroke="#0284C7" strokeWidth="1.2" />
      {/* Passenger engine windows */}
      {[418, 462, 506, 550].map((wx) => (
        <rect key={wx} x={wx} y="112" width="30" height="24" rx="4" fill="url(#glassWin)" opacity="0.92" />
      ))}
      {/* Headlight glow */}
      <ellipse cx="688" cy="162" rx="6" ry="4" fill="#FEF08A" />
      <polygon points="694,158 760,144 760,178 694,166" fill="#FEF08A" opacity="0.18" />

      {/* Bogie wheels on steel rail */}
      {[210, 244, 326, 360, 440, 474, 594, 628].map((cx) => (
        <g key={cx}>
          <circle cx={cx} cy="180" r="10.5" fill="#1E293B" stroke="#94A3B8" strokeWidth="2.2" />
          <circle cx={cx} cy="180" r="3.5" fill="#E2E8F0" />
        </g>
      ))}
      {/* Steel rail & sleepers */}
      <rect x="60" y="191" width="780" height="5" rx="2" fill={rail} />
      {Array.from({ length: 24 }).map((_, i) => (
        <rect key={i} x={72 + i * 32} y="196" width="16" height="5" rx="1" fill={dark ? '#57534E' : '#94A3B8'} />
      ))}
      {/* Velocity vector above train */}
      <g>
        <line x1="418" y1="68" x2="640" y2="68" stroke="#10B981" strokeWidth="3.2" strokeLinecap="round" />
        <polygon points="640,68 624,60 624,76" fill="#10B981" />
        <rect x="444" y="48" width="176" height="22" rx="6" fill={labelBg} stroke="#10B981" strokeWidth="1.2" opacity="0.95" />
        <text x="532" y="63" textAnchor="middle" fill="#10B981" fontSize="11.5" fontWeight="700">
          {bn ? 'বেগ: ১২০–১৬০ কিমি/ঘণ্টা' : 'Speed: 120–160 km/h'}
        </text>
      </g>

      {/* Train Leader Labels */}
      <g>
        <line x1="210" y1="226" x2="210" y2="198" stroke="#3B82F6" strokeWidth="1.8" />
        <polygon points="210,196 205,206 215,206" fill="#3B82F6" />
        <rect x="108" y="226" width="204" height="26" rx="6" fill={labelBg} stroke={labelBorder} strokeWidth="1.2" />
        <text x="210" y="243" textAnchor="middle" fill={ink} fontSize="11.5" fontWeight="600">
          {bn ? 'লোহার রেললাইন · ঘর্ষণ খুবই কম' : 'Steel Rail · Very Low Friction'}
        </text>
      </g>
      <g>
        <line x1="720" y1="98" x2="660" y2="116" stroke="#3B82F6" strokeWidth="1.8" />
        <polygon points="658,117 669,119 666,110" fill="#3B82F6" />
        <rect x="692" y="72" width="164" height="26" rx="6" fill={labelBg} stroke={labelBorder} strokeWidth="1.2" />
        <text x="774" y="89" textAnchor="middle" fill={ink} fontSize="11.5" fontWeight="600">
          {bn ? 'স্ট্রিমলাইনড বডি (কম বাধা)' : 'Streamlined Nose (Low Drag)'}
        </text>
      </g>

      {/* Divider */}
      <line x1="48" y1="274" x2="852" y2="274" stroke={labelBorder} strokeWidth="1" strokeDasharray="6 6" />

      {/* ===== LANE 2: PASSENGER BUS ON HIGHWAY ===== */}
      {/* Asphalt road */}
      <rect x="60" y="388" width="780" height="22" rx="3" fill={road} />
      {Array.from({ length: 14 }).map((_, i) => (
        <rect key={i} x={82 + i * 54} y="397" width="28" height="3.5" rx="1.5" fill={dark ? '#A8A29E' : '#FFFFFF'} opacity="0.7" />
      ))}

      {/* Bus Body */}
      <rect x="218" y="302" width="268" height="80" rx="12" fill="url(#busBody)" stroke="#B45309" strokeWidth="2.2" />
      {/* Bus roofline stripe */}
      <rect x="220" y="306" width="264" height="9" rx="4" fill="#FEF3C7" opacity="0.7" />
      {/* Flat front windshield (creates air drag!) */}
      <path d="M 442 320 L 480 320 L 482 350 L 442 350 Z" fill="url(#glassWin)" stroke="#0284C7" strokeWidth="1.2" />
      {/* Side windows */}
      {[232, 274, 316, 358, 400].map((wx) => (
        <rect key={wx} x={wx} y="320" width="32" height="26" rx="4" fill="url(#glassWin)" opacity="0.94" />
      ))}
      {/* Red side stripe */}
      <rect x="218" y="357" width="268" height="8" fill="#B91C1C" opacity="0.85" />
      {/* Rubber tires */}
      {[286, 422].map((cx) => (
        <g key={cx}>
          <circle cx={cx} cy="382" r="17" fill="#18181B" stroke="#52525B" strokeWidth="2.2" />
          <circle cx={cx} cy="382" r="7.5" fill="#CBD5E1" />
          <circle cx={cx} cy="382" r="3" fill="#475569" />
        </g>
      ))}
      {/* Air Drag arrows pushing back against flat front */}
      <g stroke="#EF4444" strokeWidth="2.4" strokeLinecap="round">
        <line x1="570" y1="322" x2="498" y2="322" />
        <polygon points="496,322 508,316 508,328" fill="#EF4444" stroke="none" />
        <line x1="590" y1="342" x2="498" y2="342" />
        <polygon points="496,342 508,336 508,348" fill="#EF4444" stroke="none" />
        <line x1="560" y1="362" x2="498" y2="362" />
        <polygon points="496,362 508,356 508,368" fill="#EF4444" stroke="none" />
      </g>

      {/* Bus Air Drag label */}
      <g>
        <rect x="598" y="328" width="220" height="30" rx="6" fill={labelBg} stroke="#EF4444" strokeWidth="1.2" />
        <text x="708" y="347" textAnchor="middle" fill="#EF4444" fontSize="11.5" fontWeight="700">
          {bn ? 'বাতাসের বাধা (Air Drag) বেশি' : 'High Air Drag on Flat Front'}
        </text>
      </g>

      {/* Bus Speed badge */}
      <g>
        <line x1="230" y1="289" x2="364" y2="289" stroke="#F59E0B" strokeWidth="3" strokeLinecap="round" />
        <polygon points="366,289 352,282 352,296" fill="#F59E0B" />
        <text x="200" y="294" textAnchor="end" fill="#F59E0B" fontSize="11.5" fontWeight="700">
          {bn ? 'বেগ: ৬০–৯০ কিমি/ঘণ্টা' : 'Speed: 60–90 km/h'}
        </text>
      </g>

      {/* Road friction label */}
      <g>
        <line x1="354" y1="432" x2="404" y2="404" stroke="#D97706" strokeWidth="1.8" />
        <polygon points="406,403 395,404 400,412" fill="#D97706" />
        <rect x="202" y="424" width="240" height="28" rx="6" fill={labelBg} stroke={labelBorder} strokeWidth="1.2" />
        <text x="322" y="442" textAnchor="middle" fill={ink} fontSize="11.5" fontWeight="600">
          {bn ? 'রাবার টায়ার ও রাস্তা · ঘর্ষণ ও জ্যাম বেশি' : 'Rubber Tires & Traffic · Higher Friction'}
        </text>
      </g>

      {/* Key Verdict Strip */}
      <rect x="520" y="424" width="318" height="32" rx="8" fill={dark ? 'rgba(16,185,129,0.14)' : 'rgba(16,185,129,0.1)'} stroke="#10B981" strokeWidth="1.2" />
      <text x="679" y="444" textAnchor="middle" fill={dark ? '#6EE7B7' : '#047857'} fontSize="12" fontWeight="700">
        {bn ? '✓ দূরপাল্লায় নিজস্ব রেললাইনে ট্রেনই বেশি দ্রুত' : '✓ Train is faster on dedicated steel rails'}
      </text>
    </g>
  );
}

export function CricketBatBallScene({ language, dark }: SceneProps) {
  const bn = language === 'bn';
  const ink = dark ? '#E2E8F0' : '#1E293B';
  const labelBg = dark ? '#1C1917' : '#FFFFFF';
  const labelBorder = dark ? '#3F3A36' : '#CBD5E1';

  return (
    <g>
      <defs>
        <linearGradient id="willowBat" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="#F5DEB3" />
          <stop offset="50%" stopColor="#E6BE8A" />
          <stop offset="100%" stopColor="#C9975B" />
        </linearGradient>
        <radialGradient id="cricketBall" cx="35%" cy="32%" r="68%">
          <stop offset="0%" stopColor="#EF4444" />
          <stop offset="65%" stopColor="#B91C1C" />
          <stop offset="100%" stopColor="#7F1D1D" />
        </radialGradient>
      </defs>

      <text x="450" y="34" textAnchor="middle" fill={dark ? '#94A3B8' : '#475569'} fontSize="13" fontWeight="700">
        {bn ? 'ক্রিকেট ব্যাট ও বলের পদার্থবিজ্ঞান: সুইট স্পট, আঘাতবল ও সুইং' : 'Physics of Cricket Bat & Ball: Sweet Spot, Impulse & Swing'}
      </text>

      {/* Incoming trajectory arrow */}
      <path d="M 118 332 Q 252 318 396 300" fill="none" stroke="#3B82F6" strokeWidth="3" strokeDasharray="8 6" />
      <polygon points="398,300 382,294 385,309" fill="#3B82F6" />

      {/* Rebound high-energy shot arrow */}
      <path d="M 412 292 Q 280 206 116 146" fill="none" stroke="#10B981" strokeWidth="3.2" />
      <polygon points="112,144 128,142 123,157" fill="#10B981" />

      {/* Incoming Ball */}
      <g>
        <circle cx="176" cy="325" r="24" fill="url(#cricketBall)" stroke="#7F1D1D" strokeWidth="1.6" />
        <path d="M 160 307 Q 176 325 192 343" fill="none" stroke="#FEF3C7" strokeWidth="2.4" strokeDasharray="4 3" />
        <path d="M 164 316 Q 172 313 175 307" fill="none" stroke="#FCA5A5" strokeWidth="1.8" opacity="0.65" />
      </g>

      {/* Realistic Tilted Willow Cricket Bat */}
      <g transform="translate(456, 250) rotate(-14)">
        {/* Handle */}
        <rect x="-13" y="-168" width="26" height="106" rx="10" fill="#1E293B" stroke="#0F172A" strokeWidth="2" />
        {/* Grip rings */}
        {[-152, -136, -120, -104, -88, -72].map((gy) => (
          <line key={gy} x1="-12" y1={gy} x2="12" y2={gy} stroke="#DC2626" strokeWidth="2.6" />
        ))}
        {/* Curved Shoulders + Wide Willow Blade */}
        <path
          d="M -13 -64 C -36 -58, -42 -42, -42 -20 L -42 142 C -42 158, -28 166, 0 166 C 28 166, 42 158, 42 142 L 42 -20 C 42 -42, 36 -58, 13 -64 Z"
          fill="url(#willowBat)"
          stroke="#92400E"
          strokeWidth="2.4"
        />
        {/* Spine ridge shading */}
        <line x1="0" y1="-58" x2="0" y2="152" stroke="#B45309" strokeWidth="2" opacity="0.55" />
        {/* Sweet spot glowing target */}
        <ellipse cx="0" cy="54" rx="28" ry="38" fill="#10B981" fillOpacity="0.22" stroke="#10B981" strokeWidth="2" strokeDasharray="5 4" />
      </g>

      {/* Impact burst at sweet spot */}
      <g transform="translate(414, 294)">
        <circle r="18" fill="#FBBF24" opacity="0.28" />
        <path d="M-24,-6 L-12,-2 L-22,12 M-18,-22 L-8,-12" stroke="#F59E0B" strokeWidth="2.4" strokeLinecap="round" />
      </g>

      {/* Swing Ball inset on right (Magnus airflow) */}
      <g transform="translate(715, 315)">
        <rect x="-132" y="-92" width="264" height="174" rx="14" fill={dark ? 'rgba(15,23,42,0.55)' : 'rgba(241,245,249,0.85)'} stroke={labelBorder} strokeWidth="1.2" />
        <text x="0" y="-68" textAnchor="middle" fill={ink} fontSize="12" fontWeight="700">
          {bn ? 'বায়ুপ্রবাহ ও সুইং বল' : 'Airflow & Swing Effect'}
        </text>
        {/* Streamlines */}
        <path d="M -108 -18 Q -28 -58 56 -24" fill="none" stroke="#38BDF8" strokeWidth="2.2" />
        <path d="M -108 42 Q -10 24 88 46" fill="none" stroke="#F59E0B" strokeWidth="2.2" />
        {/* Seam ball */}
        <circle cx="-12" cy="10" r="24" fill="url(#cricketBall)" stroke="#7F1D1D" strokeWidth="1.5" />
        <line x1="-26" y1="-8" x2="2" y2="28" stroke="#FEF3C7" strokeWidth="2.4" strokeDasharray="4 3" />
        {/* Net lateral swing force */}
        <line x1="-12" y1="-16" x2="-12" y2="-48" stroke="#10B981" strokeWidth="2.6" />
        <polygon points="-12,-50 -17,-40 -7,-40" fill="#10B981" />
        <text x="0" y="68" textAnchor="middle" fill={dark ? '#CBD5E1' : '#475569'} fontSize="10.5" fontWeight="600">
          {bn ? 'চাপের পার্থক্য → বলের সুইং' : 'Pressure diff → Ball swings'}
        </text>
      </g>

      {/* Leader Labels */}
      <g>
        <line x1="286" y1="108" x2="404" y2="118" stroke="#DC2626" strokeWidth="1.8" />
        <polygon points="406,118 395,112 396,122" fill="#DC2626" />
        <rect x="132" y="94" width="154" height="26" rx="6" fill={labelBg} stroke={labelBorder} />
        <text x="209" y="111" textAnchor="middle" fill={ink} fontSize="11.5" fontWeight="600">
          {bn ? 'হ্যান্ডেল ও গ্রিপ' : 'Handle & Grip'}
        </text>
      </g>

      <g>
        <line x1="600" y1="162" x2="508" y2="188" stroke="#B45309" strokeWidth="1.8" />
        <polygon points="506,189 517,191 515,181" fill="#B45309" />
        <rect x="600" y="148" width="188" height="26" rx="6" fill={labelBg} stroke={labelBorder} />
        <text x="694" y="165" textAnchor="middle" fill={ink} fontSize="11.5" fontWeight="600">
          {bn ? 'উইলো ব্লেড (ভর বেশি)' : 'Willow Blade (High Mass)'}
        </text>
      </g>

      <g>
        <line x1="564" y1="408" x2="480" y2="334" stroke="#10B981" strokeWidth="1.8" />
        <polygon points="478,332 482,343 489,336" fill="#10B981" />
        <rect x="520" y="408" width="210" height="28" rx="6" fill={labelBg} stroke="#10B981" strokeWidth="1.2" />
        <text x="625" y="426" textAnchor="middle" fill="#10B981" fontSize="11.5" fontWeight="700">
          {bn ? 'সুইট স্পট · সর্বোচ্চ শক্তি স্থানান্তর' : 'Sweet Spot · Max Energy Transfer'}
        </text>
      </g>

      <g>
        <rect x="74" y="382" width="196" height="28" rx="6" fill={labelBg} stroke="#3B82F6" strokeWidth="1.2" />
        <text x="172" y="400" textAnchor="middle" fill="#3B82F6" fontSize="11.5" fontWeight="700">
          {bn ? 'আগত বলের ভরবেগ (p = mv)' : 'Incoming Ball (p = mv)'}
        </text>
      </g>
    </g>
  );
}

export function AirplaneLiftScene({ language, dark }: SceneProps) {
  const bn = language === 'bn';
  const ink = dark ? '#E2E8F0' : '#1E293B';
  const labelBg = dark ? '#1C1917' : '#FFFFFF';
  const labelBorder = dark ? '#3F3A36' : '#CBD5E1';

  return (
    <g>
      <defs>
        <linearGradient id="airfoilFill" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#60A5FA" />
          <stop offset="100%" stopColor="#1D4ED8" />
        </linearGradient>
      </defs>

      <text x="450" y="36" textAnchor="middle" fill={dark ? '#94A3B8' : '#475569'} fontSize="13" fontWeight="700">
        {bn ? 'বিমানের ডানা ও বার্নৌলির নীতি: ঊর্ধ্বমুখী লিফট বল' : 'Airplane Airfoil & Bernoulli Principle: Aerodynamic Lift'}
      </text>

      {/* Fast airflow streamlines above wing */}
      <g fill="none" stroke="#38BDF8" strokeWidth="2.4">
        <path d="M 96 196 C 240 196, 300 120, 460 132 C 620 144, 680 184, 804 198" />
        <path d="M 96 226 C 240 226, 300 146, 460 158 C 620 170, 680 206, 804 220" />
      </g>
      {/* Slower airflow below wing */}
      <g fill="none" stroke="#F59E0B" strokeWidth="2.4">
        <path d="M 96 272 C 250 278, 340 296, 480 288 C 620 280, 700 264, 804 260" />
        <path d="M 96 306 C 260 314, 380 326, 520 316 C 650 306, 720 292, 804 288" />
      </g>

      {/* Cambered NACA Airfoil cross-section */}
      <path
        d="M 210 248 C 218 192, 338 172, 486 194 C 578 208, 668 232, 706 244 C 652 256, 514 274, 358 272 C 262 271, 206 266, 210 248 Z"
        fill="url(#airfoilFill)"
        stroke="#1E3A8A"
        strokeWidth="2.6"
      />
      <circle cx="430" cy="236" r="5" fill="#FFFFFF" />

      {/* Force Arrows: Lift (Up), Weight (Down), Thrust (Right), Drag (Left) */}
      <line x1="430" y1="230" x2="430" y2="86" stroke="#10B981" strokeWidth="4" strokeLinecap="round" />
      <polygon points="430,82 420,100 440,100" fill="#10B981" />

      <line x1="430" y1="242" x2="430" y2="394" stroke="#EF4444" strokeWidth="4" strokeLinecap="round" />
      <polygon points="430,398 420,380 440,380" fill="#EF4444" />

      <line x1="436" y1="236" x2="584" y2="236" stroke="#3B82F6" strokeWidth="3.5" strokeLinecap="round" />
      <polygon points="588,236 572,228 572,244" fill="#3B82F6" />

      <line x1="424" y1="236" x2="288" y2="236" stroke="#F59E0B" strokeWidth="3.5" strokeLinecap="round" />
      <polygon points="284,236 300,228 300,244" fill="#F59E0B" />

      {/* Labels */}
      <rect x="448" y="80" width="174" height="28" rx="6" fill={labelBg} stroke="#10B981" strokeWidth="1.2" />
      <text x="535" y="98" textAnchor="middle" fill="#10B981" fontSize="12" fontWeight="700">
        {bn ? 'লিফট বল (Lift) ↑' : 'Lift Force ↑'}
      </text>

      <rect x="448" y="378" width="166" height="28" rx="6" fill={labelBg} stroke="#EF4444" strokeWidth="1.2" />
      <text x="531" y="396" textAnchor="middle" fill="#EF4444" fontSize="12" fontWeight="700">
        {bn ? 'ওজন (Weight) ↓' : 'Weight (mg) ↓'}
      </text>

      <rect x="116" y="138" width="180" height="28" rx="6" fill={labelBg} stroke="#38BDF8" strokeWidth="1.2" />
      <text x="206" y="156" textAnchor="middle" fill={ink} fontSize="11.5" fontWeight="600">
        {bn ? 'দ্রুত বায়ু · নিম্ন চাপ (Low P)' : 'Fast Air · Low Pressure'}
      </text>

      <rect x="116" y="330" width="186" height="28" rx="6" fill={labelBg} stroke="#F59E0B" strokeWidth="1.2" />
      <text x="209" y="348" textAnchor="middle" fill={ink} fontSize="11.5" fontWeight="600">
        {bn ? 'ধীর বায়ু · উচ্চ চাপ (High P)' : 'Slow Air · High Pressure'}
      </text>

      <rect x="618" y="218" width="142" height="26" rx="6" fill={labelBg} stroke={labelBorder} />
      <text x="689" y="235" textAnchor="middle" fill="#3B82F6" fontSize="11.5" fontWeight="700">
        {bn ? 'থ্রাস্ট (Thrust) →' : 'Thrust →'}
      </text>
    </g>
  );
}

export function ElectricCircuitScene({ language, dark }: SceneProps) {
  const bn = language === 'bn';
  const ink = dark ? '#E2E8F0' : '#1E293B';
  const wire = dark ? '#60A5FA' : '#1D4ED8';
  const labelBg = dark ? '#1C1917' : '#FFFFFF';
  const labelBorder = dark ? '#3F3A36' : '#CBD5E1';

  return (
    <g>
      <text x="450" y="36" textAnchor="middle" fill={dark ? '#94A3B8' : '#475569'} fontSize="13" fontWeight="700">
        {bn ? 'তড়িৎ বর্তনী ও ওহমের সূত্র (V = IR)' : 'Electric Circuit & Ohm’s Law (V = IR)'}
      </text>

      {/* Main closed rectangular circuit loop */}
      <rect x="180" y="106" width="540" height="276" rx="18" fill="none" stroke={wire} strokeWidth="4" />

      {/* Current flow arrows */}
      <polygon points="340,106 324,98 324,114" fill="#F59E0B" />
      <polygon points="580,106 564,98 564,114" fill="#F59E0B" />
      <polygon points="720,256 712,240 728,240" fill="#F59E0B" />
      <polygon points="430,382 446,374 446,390" fill="#F59E0B" />

      {/* Glowing Light Bulb on top branch */}
      <g transform="translate(450, 106)">
        <circle r="44" fill="#FBBF24" opacity="0.2" />
        <circle r="28" fill={dark ? '#332C17' : '#FEF9C3'} stroke="#D97706" strokeWidth="2.8" />
        <path d="M -10 8 Q -5 -8 0 0 Q 5 8 10 -8" fill="none" stroke="#F59E0B" strokeWidth="2.6" />
        <rect x="-11" y="24" width="22" height="12" rx="3" fill="#64748B" />
      </g>

      {/* Battery Symbol on left branch */}
      <g transform="translate(180, 244)">
        <rect x="-20" y="-32" width="40" height="64" fill={dark ? '#171412' : '#FCFBF8'} />
        <line x1="-22" y1="-16" x2="22" y2="-16" stroke="#10B981" strokeWidth="4" />
        <line x1="-11" y1="-4" x2="11" y2="-4" stroke="#EF4444" strokeWidth="5.5" />
        <line x1="-22" y1="8" x2="22" y2="8" stroke="#10B981" strokeWidth="4" />
        <line x1="-11" y1="20" x2="11" y2="20" stroke="#EF4444" strokeWidth="5.5" />
        <text x="-34" y="-12" fill="#10B981" fontSize="16" fontWeight="700">+</text>
        <text x="-32" y="26" fill="#EF4444" fontSize="16" fontWeight="700">−</text>
      </g>

      {/* Resistor Zigzag on bottom branch */}
      <g transform="translate(450, 382)">
        <rect x="-78" y="-18" width="156" height="36" fill={dark ? '#171412' : '#FCFBF8'} />
        <polyline
          points="-72,0 -58,-14 -40,14 -22,-14 -4,14 14,-14 32,14 50,-14 66,0"
          fill="none"
          stroke="#EC4899"
          strokeWidth="3.6"
          strokeLinejoin="round"
        />
      </g>

      {/* Ammeter Circle on right branch */}
      <g transform="translate(720, 244)">
        <circle r="24" fill={labelBg} stroke="#06B6D4" strokeWidth="2.8" />
        <text x="0" y="6" textAnchor="middle" fill="#06B6D4" fontSize="16" fontWeight="800">A</text>
      </g>

      {/* Labels */}
      <rect x="376" y="48" width="148" height="24" rx="6" fill={labelBg} stroke={labelBorder} />
      <text x="450" y="64" textAnchor="middle" fill={ink} fontSize="11.5" fontWeight="600">
        {bn ? 'বাল্ব (লোড / শক্তি রূপান্তর)' : 'Bulb (Electrical Load)'}
      </text>

      <rect x="28" y="228" width="122" height="32" rx="6" fill={labelBg} stroke={labelBorder} />
      <text x="89" y="248" textAnchor="middle" fill={ink} fontSize="11.5" fontWeight="600">
        {bn ? 'ব্যাটারি (বিভব V)' : 'Battery (Voltage V)'}
      </text>

      <rect x="756" y="228" width="122" height="32" rx="6" fill={labelBg} stroke={labelBorder} />
      <text x="817" y="248" textAnchor="middle" fill={ink} fontSize="11.5" fontWeight="600">
        {bn ? 'অ্যামিটার (প্রবাহ I)' : 'Ammeter (Current I)'}
      </text>

      <rect x="374" y="414" width="152" height="28" rx="6" fill={labelBg} stroke="#EC4899" strokeWidth="1.2" />
      <text x="450" y="432" textAnchor="middle" fill="#EC4899" fontSize="11.5" fontWeight="700">
        {bn ? 'রোধক (Resistor R)' : 'Resistor (R)'}
      </text>
    </g>
  );
}

export function OpticsLensScene({ language, dark }: SceneProps) {
  const bn = language === 'bn';
  const ink = dark ? '#E2E8F0' : '#1E293B';
  const axis = dark ? '#64748B' : '#475569';
  const labelBg = dark ? '#1C1917' : '#FFFFFF';
  const labelBorder = dark ? '#3F3A36' : '#CBD5E1';

  return (
    <g>
      <text x="450" y="36" textAnchor="middle" fill={dark ? '#94A3B8' : '#475569'} fontSize="13" fontWeight="700">
        {bn ? 'উত্তল লেন্সে প্রতিসরণ ও প্রতিবিম্ব গঠন' : 'Convex Lens Refraction & Image Formation'}
      </text>

      {/* Principal Axis */}
      <line x1="72" y1="260" x2="828" y2="260" stroke={axis} strokeWidth="2" strokeDasharray="6 5" />

      {/* Convex Glass Lens */}
      <path d="M 450 94 Q 492 260 450 426 Q 408 260 450 94 Z" fill="#38BDF8" fillOpacity="0.22" stroke="#0284C7" strokeWidth="2.8" />
      <line x1="450" y1="94" x2="450" y2="426" stroke="#0284C7" strokeWidth="1" strokeDasharray="4 4" opacity="0.6" />

      {/* Focal points */}
      {[
        { x: 290, label: '2F₁' },
        { x: 370, label: 'F₁' },
        { x: 530, label: 'F₂' },
        { x: 610, label: '2F₂' },
      ].map((p) => (
        <g key={p.label}>
          <circle cx={p.x} cy="260" r="4.5" fill="#F59E0B" />
          <text x={p.x} y="282" textAnchor="middle" fill={ink} fontSize="12" fontWeight="700">{p.label}</text>
        </g>
      ))}

      {/* Object Arrow (beyond 2F1) */}
      <line x1="216" y1="260" x2="216" y2="168" stroke="#10B981" strokeWidth="4" />
      <polygon points="216,162 208,178 224,178" fill="#10B981" />

      {/* Real Inverted Image (between F2 and 2F2) */}
      <line x1="582" y1="260" x2="582" y2="322" stroke="#EC4899" strokeWidth="4" />
      <polygon points="582,328 574,312 590,312" fill="#EC4899" />

      {/* Light Rays */}
      <polyline points="216,168 450,168 582,322" fill="none" stroke="#F59E0B" strokeWidth="2.4" />
      <line x1="216" y1="168" x2="582" y2="322" stroke="#EF4444" strokeWidth="2.4" />

      {/* Labels */}
      <rect x="136" y="128" width="160" height="26" rx="6" fill={labelBg} stroke="#10B981" strokeWidth="1.2" />
      <text x="216" y="145" textAnchor="middle" fill="#10B981" fontSize="11.5" fontWeight="700">
        {bn ? 'লক্ষ্যবস্তু (Object)' : 'Object'}
      </text>

      <rect x="520" y="340" width="176" height="26" rx="6" fill={labelBg} stroke="#EC4899" strokeWidth="1.2" />
      <text x="608" y="357" textAnchor="middle" fill="#EC4899" fontSize="11.5" fontWeight="700">
        {bn ? 'বাস্তব ও উল্টো প্রতিবিম্ব' : 'Real Inverted Image'}
      </text>

      <rect x="380" y="60" width="140" height="24" rx="6" fill={labelBg} stroke="#0284C7" strokeWidth="1.2" />
      <text x="450" y="76" textAnchor="middle" fill="#0284C7" fontSize="11.5" fontWeight="700">
        {bn ? 'উত্তল লেন্স (Convex)' : 'Convex Lens'}
      </text>
    </g>
  );
}
