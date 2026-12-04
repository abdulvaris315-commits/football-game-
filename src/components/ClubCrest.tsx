import { getClubById } from '../engine/TeamsData';
import type { ClubId } from '../engine/types';

interface ClubCrestProps {
  clubId: ClubId;
  size?: number;
  className?: string;
  customPrimaryHex?: string;
  customTrimHex?: string;
  customShortCode?: string;
}

/**
 * Bespoke vector SVG club crests for all 7 Legendary Dream Squads + Dynamic Custom Squad Shields.
 * Crisp at every resolution from 18px scoreboard badges to 56px squad cards.
 */
export function ClubCrest({
  clubId,
  size = 40,
  className = '',
  customPrimaryHex,
  customTrimHex,
  customShortCode,
}: ClubCrestProps) {
  switch (clubId) {
    case 'galactico':
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 64 64"
          className={`shrink-0 ${className}`}
          aria-hidden="true"
        >
          <defs>
            <linearGradient id="galGold" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#fde68a" />
              <stop offset="50%" stopColor="#d4af37" />
              <stop offset="100%" stopColor="#926b14" />
            </linearGradient>
          </defs>
          <path
            d="M12 26 C8 38, 13 50, 26 57 M52 26 C56 38, 51 50, 38 57"
            fill="none"
            stroke="url(#galGold)"
            strokeWidth="2.6"
            strokeLinecap="round"
          />
          <path
            d="M21 16 L24 9 L32 13 L40 9 L43 16 Z"
            fill="url(#galGold)"
            stroke="#fef3c7"
            strokeWidth="1"
          />
          <circle cx="24" cy="8" r="1.6" fill="#fef3c7" />
          <circle cx="32" cy="7" r="1.8" fill="#fef3c7" />
          <circle cx="40" cy="8" r="1.6" fill="#fef3c7" />
          <path
            d="M17 18 H47 V35 C47 46 39 53 32 57 C25 53 17 46 17 35 Z"
            fill="#f8fafc"
            stroke="url(#galGold)"
            strokeWidth="3"
          />
          <path
            d="M21 22 H43 V35 C43 43 37 49 32 52 C27 49 21 43 21 35 Z"
            fill="#f1f5f9"
            stroke="#cbd5e1"
            strokeWidth="1"
          />
          <path
            d="M35 23 L25 37 H32 L29 49 L40 34 H33 Z"
            fill="url(#galGold)"
            stroke="#78530b"
            strokeWidth="1.2"
            strokeLinejoin="round"
          />
        </svg>
      );

    case 'total_control':
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 64 64"
          className={`shrink-0 ${className}`}
          aria-hidden="true"
        >
          <path
            d="M14 14 L32 9 L50 14 V34 C50 46 41 54 32 58 C23 54 14 46 14 34 Z"
            fill="#dc2626"
            stroke="#f8fafc"
            strokeWidth="2.8"
          />
          <path d="M16 27 H48" stroke="#f8fafc" strokeWidth="1.8" opacity="0.85" />
          <polygon
            points="32,13 33.7,18 39,18 34.8,21 36.4,26 32,23 27.6,26 29.2,21 25,18 30.3,18"
            fill="#ffffff"
          />
          <path
            d="M32 30 V52 M24 31 V40 C24 44 28 45 32 45 C36 45 40 44 40 40 V31"
            fill="none"
            stroke="#ffffff"
            strokeWidth="3"
            strokeLinecap="round"
          />
          <polygon points="32,27 29.5,32 34.5,32" fill="#ffffff" />
          <polygon points="24,29 21.8,33.5 26.2,33.5" fill="#ffffff" />
          <polygon points="40,29 37.8,33.5 42.2,33.5" fill="#ffffff" />
        </svg>
      );

    case 'joga_bonito':
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 64 64"
          className={`shrink-0 ${className}`}
          aria-hidden="true"
        >
          <polygon
            points="32,5 55,32 32,59 9,32"
            fill="#0f1d45"
            stroke="#facc15"
            strokeWidth="2.6"
          />
          <polygon
            points="32,11 49,32 32,53 15,32"
            fill="#1e3a8a"
            stroke="#fde047"
            strokeWidth="1.2"
          />
          <path
            d="M23 28 C23 19, 32 14, 32 14 C32 14, 41 19, 41 28 C41 37, 36 44, 32 48 C28 44, 23 37, 23 28 Z"
            fill="#facc15"
            opacity="0.92"
          />
          <circle cx="32" cy="33" r="9.5" fill="#ffffff" stroke="#0f172a" strokeWidth="1.6" />
          <polygon points="32,27.5 36.2,30.5 34.6,35.4 29.4,35.4 27.8,30.5" fill="#0f172a" />
          <path
            d="M32 23.5 V27.5 M36.2 30.5 L40.5 29 M34.6 35.4 L37.8 39.2 M29.4 35.4 L26.2 39.2 M27.8 30.5 L23.5 29"
            stroke="#0f172a"
            strokeWidth="1.2"
          />
        </svg>
      );

    case 'tiki_taka':
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 64 64"
          className={`shrink-0 ${className}`}
          aria-hidden="true"
        >
          <circle cx="32" cy="32" r="26" fill="#38bdf8" stroke="#e0f2fe" strokeWidth="2.4" />
          <circle cx="32" cy="32" r="21" fill="#7dd3fc" stroke="#881337" strokeWidth="2.2" />
          <polygon
            points="32,13 49,44 15,44"
            fill="none"
            stroke="#881337"
            strokeWidth="2.6"
            strokeLinejoin="round"
          />
          <circle cx="32" cy="13" r="2.6" fill="#881337" />
          <circle cx="49" cy="44" r="2.6" fill="#881337" />
          <circle cx="15" cy="44" r="2.6" fill="#881337" />
          <circle cx="32" cy="34" r="7.5" fill="#ffffff" stroke="#881337" strokeWidth="1.6" />
          <polygon points="32,29.5 35.2,31.8 34,35.6 30,35.6 28.8,31.8" fill="#881337" />
        </svg>
      );

    case 'twin_press':
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 64 64"
          className={`shrink-0 ${className}`}
          aria-hidden="true"
        >
          <path
            d="M14 14 L32 9 L50 14 V35 C50 47 41 54 32 58 C23 54 14 47 14 35 Z"
            fill="#1d4ed8"
            stroke="#f8fafc"
            strokeWidth="2.8"
          />
          <path
            d="M19 18 L32 14 L45 18 V35 C45 43 38 49 32 52 C26 49 19 43 19 35 Z"
            fill="#ffffff"
          />
          <path
            d="M20 46 L44 18 M44 46 L20 18"
            stroke="#1e3a8a"
            strokeWidth="5.2"
            strokeLinecap="round"
          />
          <path
            d="M20 46 L44 18 M44 46 L20 18"
            stroke="#93c5fd"
            strokeWidth="2"
            strokeLinecap="round"
          />
          <circle cx="32" cy="32" r="4" fill="#1d4ed8" stroke="#ffffff" strokeWidth="1.4" />
        </svg>
      );

    case 'box_to_box':
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 64 64"
          className={`shrink-0 ${className}`}
          aria-hidden="true"
        >
          <path
            d="M14 14 L32 9 L50 14 V35 C50 47 41 54 32 58 C23 54 14 47 14 35 Z"
            fill="#1f2937"
            stroke="#9ca3af"
            strokeWidth="2.6"
          />
          <path
            d="M18 17 L32 13 L46 17 V35 C46 44 39 50 32 53 C25 50 18 44 18 35 Z"
            fill="#7f1d1d"
          />
          <g transform="translate(32 33)">
            {[0, 45, 90, 135, 180, 225, 270, 315].map((deg) => (
              <rect
                key={deg}
                x="-3"
                y="-14.5"
                width="6"
                height="5"
                rx="1"
                fill="#ef4444"
                stroke="#111827"
                strokeWidth="1"
                transform={`rotate(${deg})`}
              />
            ))}
            <circle cx="0" cy="0" r="10.5" fill="#dc2626" stroke="#111827" strokeWidth="2" />
            <circle cx="0" cy="0" r="4.8" fill="#111827" stroke="#f87171" strokeWidth="1.4" />
          </g>
        </svg>
      );

    case 'all_out_attack':
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 64 64"
          className={`shrink-0 ${className}`}
          aria-hidden="true"
        >
          <defs>
            <linearGradient id="aoaFire" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#fde047" />
              <stop offset="50%" stopColor="#f97316" />
              <stop offset="100%" stopColor="#dc2626" />
            </linearGradient>
          </defs>
          <path
            d="M14 14 L32 9 L50 14 V35 C50 47 41 54 32 58 C23 54 14 47 14 35 Z"
            fill="#18181b"
            stroke="#f97316"
            strokeWidth="2.6"
          />
          <path
            d="M32 50 C24 44 17 36 17 24 C22 28 26 28 28 24 C27 19 30 15 32 13 C34 15 37 19 36 24 C38 28 42 28 47 24 C47 36 40 44 32 50 Z"
            fill="url(#aoaFire)"
          />
          <path
            d="M32 43 C27 38 24 33 24 27 C27 29 30 28 32 23 C34 28 37 29 40 27 C40 33 37 38 32 43 Z"
            fill="#18181b"
          />
          <path d="M32 39 L28 30 L32 26 L36 30 Z" fill="#fde047" />
        </svg>
      );

    default: {
      const club = getClubById(clubId);
      const primary = customPrimaryHex ?? club.kitColors.primaryHex;
      const trim = customTrimHex ?? club.kitColors.trimHex;
      const code = (customShortCode ?? club.shortCode).slice(0, 3).toUpperCase();
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 64 64"
          className={`shrink-0 ${className}`}
          aria-hidden="true"
        >
          <path
            d="M14 13 L32 8 L50 13 V34 C50 46 41 54 32 58 C23 54 14 46 14 34 Z"
            fill={primary}
            stroke={trim}
            strokeWidth="3"
          />
          <path
            d="M17 22 H47 V32 H17 Z"
            fill={trim}
            opacity="0.22"
          />
          <polygon
            points="32,12.5 33.4,16.5 37.6,16.5 34.2,19 35.5,23 32,20.5 28.5,23 29.8,19 26.4,16.5 30.6,16.5"
            fill={trim}
          />
          <rect
            x="17"
            y="28"
            width="30"
            height="14"
            rx="4"
            fill="#071019"
            fillOpacity="0.82"
            stroke={trim}
            strokeWidth="1.2"
          />
          <text
            x="32"
            y="38.2"
            textAnchor="middle"
            fill="#ffffff"
            fontSize="10.5"
            fontWeight="900"
            fontFamily="sans-serif"
            letterSpacing="0.8"
          >
            {code}
          </text>
        </svg>
      );
    }
  }
}

