export function TombolaArt() {
  return (
    <div className="home-tombola-art" aria-hidden>
      <svg viewBox="0 0 260 330" role="presentation" focusable="false">
        <defs>
          <radialGradient id="tb-glass" cx="38%" cy="30%" r="75%">
            <stop offset="0%" stopColor="#9fe4ff" stopOpacity="0.55" />
            <stop offset="45%" stopColor="#3d6dff" stopOpacity="0.22" />
            <stop offset="100%" stopColor="#0b1456" stopOpacity="0.9" />
          </radialGradient>
          <linearGradient id="tb-rim" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#ffe680" />
            <stop offset="45%" stopColor="#ffb21f" />
            <stop offset="100%" stopColor="#b56b00" />
          </linearGradient>
          <linearGradient id="tb-base" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#263b9c" />
            <stop offset="55%" stopColor="#101c63" />
            <stop offset="100%" stopColor="#070d36" />
          </linearGradient>
          <radialGradient id="tb-ball-blue" cx="35%" cy="28%" r="75%">
            <stop offset="0%" stopColor="#8fdcff" />
            <stop offset="45%" stopColor="#2977ff" />
            <stop offset="100%" stopColor="#0a258f" />
          </radialGradient>
          <radialGradient id="tb-ball-gold" cx="35%" cy="28%" r="75%">
            <stop offset="0%" stopColor="#fff3a6" />
            <stop offset="45%" stopColor="#ffbd23" />
            <stop offset="100%" stopColor="#b95e00" />
          </radialGradient>
          <radialGradient id="tb-ball-red" cx="35%" cy="28%" r="75%">
            <stop offset="0%" stopColor="#ffb1a8" />
            <stop offset="45%" stopColor="#f0483e" />
            <stop offset="100%" stopColor="#8f1414" />
          </radialGradient>
          <radialGradient id="tb-ball-purple" cx="35%" cy="28%" r="75%">
            <stop offset="0%" stopColor="#e0b3ff" />
            <stop offset="45%" stopColor="#8a45ff" />
            <stop offset="100%" stopColor="#39128f" />
          </radialGradient>
          <radialGradient id="tb-ball-green" cx="35%" cy="28%" r="75%">
            <stop offset="0%" stopColor="#c0ffb8" />
            <stop offset="45%" stopColor="#2bc75a" />
            <stop offset="100%" stopColor="#0c6b2d" />
          </radialGradient>
          <clipPath id="tb-sphere-clip">
            <circle cx="130" cy="143" r="83" />
          </clipPath>
          <filter id="tb-glow" x="-40%" y="-40%" width="180%" height="180%">
            <feGaussianBlur stdDeviation="6" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>

        <ellipse cx="130" cy="302" rx="104" ry="17" fill="#060b2a" opacity="0.75" />
        <ellipse cx="130" cy="294" rx="122" ry="20" fill="none" stroke="#3d6bff" strokeOpacity="0.55" strokeWidth="3" />
        <ellipse cx="130" cy="294" rx="96" ry="14" fill="none" stroke="#ffcf3d" strokeOpacity="0.5" strokeWidth="1.5" />

        {/* crown */}
        <g filter="url(#tb-glow)">
          <path
            d="M92 62 L105 30 L121 52 L130 20 L139 52 L155 30 L168 62 Z"
            fill="url(#tb-rim)"
            stroke="#fff2a8"
            strokeWidth="2"
            strokeLinejoin="round"
          />
          <rect x="94" y="59" width="72" height="11" rx="5" fill="url(#tb-rim)" stroke="#fff2a8" strokeWidth="1.5" />
          <circle cx="130" cy="18" r="5" fill="#fff3a6" />
          <circle cx="105" cy="28" r="4" fill="#ff8b7e" />
          <circle cx="155" cy="28" r="4" fill="#7fe0ff" />
        </g>

        {/* globe */}
        <circle cx="130" cy="143" r="94" fill="#2d55ff" opacity="0.22" />
        <circle cx="130" cy="143" r="86" fill="url(#tb-glass)" stroke="#a5c8ff" strokeOpacity="0.85" strokeWidth="3" />
        <g clipPath="url(#tb-sphere-clip)">
          <circle cx="84" cy="176" r="27" fill="url(#tb-ball-red)" />
          <circle cx="84" cy="176" r="17" fill="#fff6ef" />
          <text x="84" y="182" textAnchor="middle" fontSize="17" fontWeight="900" fill="#b71c1c">14</text>

          <circle cx="150" cy="190" r="28" fill="url(#tb-ball-blue)" />
          <circle cx="150" cy="190" r="18" fill="#f4f8ff" />
          <text x="150" y="196" textAnchor="middle" fontSize="17" fontWeight="900" fill="#15339a">25</text>

          <circle cx="118" cy="126" r="27" fill="url(#tb-ball-gold)" />
          <circle cx="118" cy="126" r="17" fill="#fffaf0" />
          <text x="118" y="132" textAnchor="middle" fontSize="17" fontWeight="900" fill="#8a4b00">7</text>

          <circle cx="174" cy="138" r="27" fill="url(#tb-ball-purple)" />
          <circle cx="174" cy="138" r="17" fill="#fbf5ff" />
          <text x="174" y="144" textAnchor="middle" fontSize="17" fontWeight="900" fill="#4a1b9c">31</text>

          <circle cx="111" cy="190" r="28" fill="url(#tb-ball-green)" />
          <circle cx="111" cy="190" r="18" fill="#f4fff4" />
          <text x="111" y="196" textAnchor="middle" fontSize="17" fontWeight="900" fill="#116b2c">35</text>

          <circle cx="177" cy="90" r="21" fill="url(#tb-ball-blue)" />
          <circle cx="177" cy="90" r="13" fill="#f4f8ff" />
          <text x="177" y="95" textAnchor="middle" fontSize="13" fontWeight="900" fill="#15339a">3</text>

          <circle cx="75" cy="116" r="18" fill="url(#tb-ball-purple)" />
          <circle cx="75" cy="116" r="11" fill="#fbf5ff" />
          <text x="75" y="120" textAnchor="middle" fontSize="11" fontWeight="900" fill="#4a1b9c">18</text>
        </g>

        {/* glass highlights */}
        <path
          d="M72 97 C88 67 125 52 159 60"
          fill="none"
          stroke="#e6f5ff"
          strokeOpacity="0.85"
          strokeWidth="7"
          strokeLinecap="round"
        />
        <path
          d="M62 124 C63 117 64 111 66 105"
          fill="none"
          stroke="#ffffff"
          strokeOpacity="0.65"
          strokeWidth="4"
          strokeLinecap="round"
        />
        <circle cx="130" cy="143" r="86" fill="none" stroke="#d5e8ff" strokeOpacity="0.55" strokeWidth="1.5" />

        {/* neck + base */}
        <path d="M92 228 L168 228 L188 252 L72 252 Z" fill="url(#tb-rim)" />
        <rect x="72" y="250" width="116" height="12" rx="5" fill="#ffe07a" stroke="#fff6c9" strokeWidth="1.5" />
        <path d="M62 262 L198 262 L212 300 C212 307 192 313 130 313 C68 313 48 307 48 300 Z" fill="url(#tb-base)" stroke="#6f8dff" strokeOpacity="0.7" strokeWidth="2" />
        <ellipse cx="130" cy="263" rx="68" ry="7" fill="#3c58c9" opacity="0.85" />
        <text
          x="130"
          y="291"
          textAnchor="middle"
          fontSize="24"
          fontWeight="900"
          fontStyle="italic"
          fill="#ffffff"
          letterSpacing="1"
        >
          Wolt
        </text>

        {/* sparkles */}
        <g fill="#ffe680">
          <circle cx="38" cy="86" r="3" />
          <circle cx="222" cy="108" r="3" />
          <circle cx="226" cy="194" r="2.5" />
          <circle cx="34" cy="204" r="2.5" />
          <path d="M216 54 l4 9 9 4 -9 4 -4 9 -4 -9 -9 -4 9 -4 z" opacity="0.9" />
          <path d="M44 244 l3 7 7 3 -7 3 -3 7 -3 -7 -7 -3 7 -3 z" opacity="0.75" />
        </g>
      </svg>
    </div>
  );
}
